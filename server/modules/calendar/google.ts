/**
 * THE ONLY FILE IN THIS MODULE THAT READS GOOGLE — and it can only read.
 * `write/writer.ts` is the only file that writes (the wall's own key, run ISA
 * wall-kit F7); it reaches the network through
 * `googleFetch()` below and through nothing else.
 *
 * Read-only is a property of the CODE here, not of a promise in a comment:
 *
 *   1. there is exactly one non-GET request in this file, the refresh-token
 *      POST to `oauth2.googleapis.com/token`, and nothing else in the module
 *      but `write/writer.ts` names `googleapis` or calls a fetch at all;
 *   2. every calendar request is a GET against a URL built from `EVENTS_URL` or
 *      `PRIMARY_URL`, so there is no reachable path to `events.insert`,
 *      `events.update`, `events.patch`, `events.delete`, `events.move`,
 *      `events.import` or `quickAdd`;
 *   3. the grant itself is checked on every token refresh: the response must
 *      name `calendar.readonly` and must NOT name `calendar` or
 *      `calendar.events`, and a token that could write flips the feed to
 *      `disconnected` instead of syncing.
 *
 * `test/calendar-readonly.test.ts` re-probes all three against the real files.
 */

export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
export const EVENTS_URL = `${CALENDAR_API}/calendars`;
export const PRIMARY_URL = `${CALENDAR_API}/calendars/primary`;

/** The one scope this module is allowed to hold. */
export const READONLY_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
/** Scopes whose presence means the grant could write. Compared as whole tokens. */
export const WRITE_SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/calendar.events',
];

/** Google's own page ceiling for `events.list`. */
export const MAX_RESULTS = 2500;
/** A runaway `nextPageToken` loop is a bug, not a big calendar. */
const MAX_PAGES = 40;

/** How long ONE call to Google may take, headers and body together. */
export const REQUEST_TIMEOUT_MS = 20_000;
let requestTimeout = REQUEST_TIMEOUT_MS;

/** Tests shorten the budget so a hang is a fast red rather than a slow one. */
export function setCalendarTimeout(ms: number): void {
  requestTimeout = ms;
}

export function resetCalendarTimeout(): void {
  requestTimeout = REQUEST_TIMEOUT_MS;
}

export type CalendarFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

const defaultCalendarFetch: CalendarFetch = globalThis.fetch.bind(globalThis);
let calendarFetch: CalendarFetch = defaultCalendarFetch;

/** Tests hand in fixtures here; nothing in the suite ever reaches the network. */
export function setCalendarFetch(next: CalendarFetch): void {
  calendarFetch = next;
}

export function resetCalendarFetch(): void {
  calendarFetch = defaultCalendarFetch;
}

/** The one transport, for `write/writer.ts`: whatever a test handed in, else the real fetch. */
export function googleFetch(): CalendarFetch {
  return calendarFetch;
}

export type OAuthClient = { clientId: string; clientSecret: string };

/**
 * Why a call failed, in the only three flavours the sync loop treats differently.
 *
 * `auth`  — the grant is gone or wrong. Stop; a human must re-mint.
 * `scope` — the grant is write-capable. Stop, loudly; this is a safety refusal.
 * `retry` — Google was busy. Back off and come back.
 */
export type GoogleFailureKind = 'auth' | 'scope' | 'retry' | 'other';

export class GoogleError extends Error {
  constructor(
    readonly kind: GoogleFailureKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'GoogleError';
  }
}

/** One instance as Google's `events.list` sends it. */
export type GoogleEvent = {
  id?: string;
  status?: string;
  summary?: string;
  location?: string;
  updated?: string;
  recurringEventId?: string;
  start?: { date?: string; dateTime?: string; timeZone?: string };
  end?: { date?: string; dateTime?: string; timeZone?: string };
};

/** A reply, already read. Nothing outside this file ever holds a live body. */
export type GoogleReply = {
  ok: boolean;
  status: number;
  body: Record<string, unknown>;
};

/** Named so the `AbortError` branch below recognises a deadline of our own. */
class DeadlineError extends Error {
  constructor() {
    super('the deadline passed');
    this.name = 'AbortError';
  }
}

/**
 * Bound a promise by a deadline.
 *
 * A real fetch's own signal cancels the body stream, but a stalled peer that
 * has already sent its headers is exactly the case where waiting on the SIGNAL
 * is waiting forever — and a Response whose `json()` simply never settles is
 * reachable in tests too. So the deadline is enforced here, on the clock, and
 * `onExpire` aborts the underlying request as well.
 */
function withDeadline<T>(work: Promise<T>, ms: number, onExpire: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      onExpire();
      reject(new DeadlineError());
    }, ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * One call to Google, headers AND body, inside ONE budget.
 *
 * Reading the body outside the timeout is how a feed wedges: `response.json()`
 * on a half-open connection never settles, so `runSync` never settles, its
 * `inFlight` entry is never cleared, and every later tick and Keeper action for
 * that feed joins the same dead promise until the service is restarted.
 */
async function request(url: string, init: RequestInit): Promise<GoogleReply> {
  const controller = new AbortController();
  const budget = requestTimeout;
  const started = Date.now();
  try {
    const response = await withDeadline(
      calendarFetch(url, { ...init, signal: controller.signal }),
      budget,
      () => controller.abort(),
    );
    const body = await withDeadline(
      readJson(response),
      Math.max(1, budget - (Date.now() - started)),
      () => controller.abort(),
    );
    return { ok: response.ok, status: response.status, body };
  } catch (error) {
    throw new GoogleError(
      'retry',
      error instanceof Error && error.name === 'AbortError'
        ? 'Google did not answer in time'
        : 'could not reach Google',
    );
  }
}

/** A body that is not a JSON object is `{}` — malformed is not a crash. */
async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const body = (await response.json()) as unknown;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return {};
    return body as Record<string, unknown>;
  } catch {
    return {};
  }
}

function retryable(status: number): boolean {
  return status === 429 || status >= 500;
}

/**
 * Prove a grant is EXACTLY `calendar.readonly`, or refuse it.
 *
 * `calendar.readonly` CONTAINS `calendar` as a substring, so this compares
 * whole space-separated tokens; a substring test here would reject every valid
 * grant and pass nothing useful.
 *
 * The set must be exactly `{READONLY_SCOPE}` — an ALLOWLIST, not a denylist.
 * Naming the two writable calendar scopes and waving everything else through
 * left `calendar.acls`, `calendar.events.owned`, `calendar.calendarlist`,
 * `drive`, `gmail.readonly` — every scope nobody thought of — riding along
 * unexamined. `tools/calendar-auth.ts` asks for one scope and one only, so a
 * grant that comes back holding more is not a token this module minted, and the
 * safe reading of an unexpected grant is refusal.
 *
 * The write scopes keep their own message because "this can WRITE to your
 * calendar" is a different alarm from "this holds more than it should".
 */
export function assertReadOnlyScope(scope: unknown): string {
  if (typeof scope !== 'string' || scope.trim() === '') {
    throw new GoogleError(
      'scope',
      'Google did not say which scopes this token holds, so it cannot be proven read-only',
    );
  }
  const granted = new Set(scope.split(/\s+/).filter(Boolean));
  const writable = WRITE_SCOPES.filter((s) => granted.has(s));
  if (writable.length > 0) {
    throw new GoogleError(
      'scope',
      `this token can WRITE to Google Calendar (${writable.join(', ')}) — The Calendar is a read-only mirror; re-mint it with ${READONLY_SCOPE} alone`,
    );
  }
  if (!granted.has(READONLY_SCOPE)) {
    throw new GoogleError(
      'scope',
      `this token does not hold ${READONLY_SCOPE}`,
    );
  }
  const extra = [...granted].filter((s) => s !== READONLY_SCOPE);
  if (extra.length > 0) {
    throw new GoogleError(
      'scope',
      `this token holds more than The Calendar asked for (${extra.join(', ')}) — it mints ${READONLY_SCOPE} alone; re-mint it with tools/calendar-auth.ts`,
    );
  }
  return scope;
}

export type AccessGrant = { token: string; scope: string };

/**
 * Exchange a refresh token for an access token — the module's ONE non-GET
 * request, and the place the read-only guarantee is enforced.
 */
export async function accessToken(
  client: OAuthClient,
  refreshToken: string,
): Promise<AccessGrant> {
  const { ok, status, body } = await request(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: client.clientId,
      client_secret: client.clientSecret,
    }).toString(),
  });

  if (!ok) {
    if (retryable(status)) {
      throw new GoogleError('retry', `Google is busy (${status})`, status);
    }
    const detail = typeof body.error === 'string' ? body.error : `http ${status}`;
    throw new GoogleError(
      'auth',
      `Google refused this refresh token (${detail}) — mint a new one with tools/calendar-auth.ts`,
      status,
    );
  }

  const token = body.access_token;
  if (typeof token !== 'string' || token === '') {
    throw new GoogleError('other', 'Google returned no access token');
  }
  return { token, scope: assertReadOnlyScope(body.scope) };
}

/** The signed-in account's own address, used only to show WHICH account a feed is. */
export async function accountEmail(token: string): Promise<string | null> {
  const { ok, status, body } = await request(PRIMARY_URL, {
    method: 'GET',
    headers: { authorization: `Bearer ${token}` },
  });
  if (!ok) {
    if (retryable(status)) {
      throw new GoogleError('retry', `Google is busy (${status})`, status);
    }
    if (status === 401 || status === 403) {
      throw new GoogleError('auth', `Google refused this token (${status})`, status);
    }
    return null;
  }
  return typeof body.id === 'string' && body.id !== '' ? body.id : null;
}

/**
 * One event by id, read with a READ key: the sync's check on an event the wall
 * added that the list left out (run ISA wall-kit F7). A GET.
 * `event` is the body on a 200; the status says the rest (404, 410).
 */
export async function getEvent(
  token: string,
  calendarId: string,
  eventId: string,
): Promise<{ status: number; event: GoogleEvent | null }> {
  const { ok, status, body } = await request(
    `${EVENTS_URL}/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
    { method: 'GET', headers: { authorization: `Bearer ${token}` } },
  );
  return { status, event: ok ? (body as GoogleEvent) : null };
}

export type EventWindow = { timeMin: string; timeMax: string };

/**
 * Every instance in the window, expanded, deletions included.
 *
 * `singleEvents=true` turns a weekly recurrence into one row per occurrence —
 * which is why a repeating event lands on every one of its days rather than
 * only the first. `showDeleted=true` is what lets a cancelled instance be
 * recognised and dropped rather than lingering because it simply stopped
 * appearing.
 */
export async function listEvents(
  token: string,
  calendarId: string,
  window: EventWindow,
): Promise<GoogleEvent[]> {
  const base = `${EVENTS_URL}/${encodeURIComponent(calendarId)}/events`;
  const out: GoogleEvent[] = [];
  let pageToken: string | null = null;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params = new URLSearchParams({
      singleEvents: 'true',
      orderBy: 'startTime',
      showDeleted: 'true',
      timeMin: window.timeMin,
      timeMax: window.timeMax,
      maxResults: String(MAX_RESULTS),
    });
    if (pageToken) params.set('pageToken', pageToken);

    const { ok, status, body } = await request(`${base}?${params.toString()}`, {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
    });
    if (!ok) {
      if (retryable(status)) {
        throw new GoogleError('retry', `Google is busy (${status})`, status);
      }
      if (status === 401 || status === 403) {
        throw new GoogleError(
          'auth',
          `Google refused this token for that calendar (${status})`,
          status,
        );
      }
      if (status === 404) {
        throw new GoogleError('auth', 'no such calendar on this account', 404);
      }
      throw new GoogleError('other', `Google answered ${status}`, status);
    }

    const items = Array.isArray(body.items) ? (body.items as GoogleEvent[]) : [];
    out.push(...items);
    const next = body.nextPageToken;
    if (typeof next !== 'string' || next === '') return out;
    pageToken = next;
  }

  throw new GoogleError('other', 'Google kept paging past the page ceiling');
}

/** Fetch a read-only iCalendar (`.ics`) document using the module's single GET transport. */
export async function fetchIcsText(url: string): Promise<string> {
  const controller = new AbortController();
  const budget = requestTimeout;
  const started = Date.now();
  let response: Response;
  try {
    response = await withDeadline(
      calendarFetch(url, {
        method: 'GET',
        headers: { accept: 'text/calendar, text/plain;q=0.9, */*;q=0.1' },
        signal: controller.signal,
      }),
      budget,
      () => controller.abort(),
    );
  } catch (error) {
    throw new GoogleError(
      'retry',
      error instanceof Error && error.name === 'AbortError'
        ? 'iCal feed did not answer in time'
        : 'could not reach iCal feed',
    );
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403 || response.status === 404) {
      throw new GoogleError('auth', `iCal feed returned HTTP ${response.status}`, response.status);
    }
    throw new GoogleError('retry', `iCal feed returned HTTP ${response.status}`, response.status);
  }

  try {
    return await withDeadline(
      response.text(),
      Math.max(1, budget - (Date.now() - started)),
      () => controller.abort(),
    );
  } catch (error) {
    throw new GoogleError(
      'retry',
      error instanceof Error && error.name === 'AbortError'
        ? 'iCal feed did not answer in time'
        : 'could not read iCal feed',
    );
  }
}
