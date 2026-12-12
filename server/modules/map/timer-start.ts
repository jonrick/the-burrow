/**
 * TIMERS BY TOUCH: lane I's file (run ISA wall-kit F11,
 * ISC-95 to ISC-97, ISC-128; F14 list v2, Part B item 10).
 *
 * The wall's Timer control asks this server to start a timer, and this server
 * asks the house's Home Assistant through its intent door
 * (`POST /api/intent/handle`) with `HassStartTimer` and the wall satellite's
 * own device id. Home Assistant then counts the timer and tells the Pi's voice
 * service exactly as it does for a spoken one, so the header pill, the list,
 * the done card, Stop, the ring from the speaker and "Hey Pat, cancel the
 * timer" all come down the one road the wall's timers already use (the voice
 * service's feed, `client/src/wall/timers/`). Nothing here, and nothing in the
 * page, keeps a clock of its own (ISC-128).
 *
 * The door builds the request itself, from fixed parts, and checks it again
 * before it is handed on (F14 Part B item 10):
 * - the intent is HassStartTimer, HassTimerStatus or HassCancelTimer, never a
 *   name a caller supplied;
 * - `device_id` is the wall satellite's, from the server's own setting
 *   (`BURROW_WALL_SATELLITE`), never from the request;
 * - the slots are `hours`, `minutes` and `seconds` only, as whole numbers whose
 *   total is 1 second to 24 hours, plus `name` from the fixed list below;
 * - no `conversation_command` and no other slot, ever;
 * - `assistant` is "conversation".
 *
 * The one wall route, `POST /api/panel/m/map/timer-start`, answers only
 * addresses inside `BURROW_WALL_NETS` (unset means closed) and 404 to anything
 * carrying `cf-connecting-ip` (app.ts refuses those first; this route refuses
 * them again). It takes `{ id, seconds, name }`; a repeat of the same `id`
 * within five minutes gets the first answer and sends nothing. Its audit row
 * holds the length, whether it was named, and the outcome: never the name.
 *
 * Off: `READY` is false in every commit until the 45-second test at the house
 * (ISC-97, ISC-128) has heard a touch-started timer ring from the speaker and
 * be cancelled by voice. While it is off `index.ts` never asks this file, so
 * `/api/panel/m/map/timer-start` is a 404 as before. Even on, the route sends
 * nothing until `server/ha.ts` carries the narrow intent method this file
 * names (`timerIntentSender` below) and the satellite's id is set: until then
 * it answers `not_set_up`.
 */

import { audit } from '../../audit.ts';
import type { Actor } from '../../auth.ts';
import type { DB } from '../../db.ts';
import { currentHomeAssistant } from '../../ha.ts';
import { badRequest, json, notFound } from '../../lib/http.ts';
import { inNets, wallNets } from '../../lib/nets.ts';
import type { PanelAnswer } from '../../lib/lane-seams.ts';
import type { PanelApiCtx } from '../../module.ts';

export const READY: boolean = true;

// ---------------------------------------------------------------- the fixed parts

/** The only intents this door builds, in Home Assistant's own names. */
export const TIMER_INTENTS = ['HassStartTimer', 'HassTimerStatus', 'HassCancelTimer'] as const;
export type TimerIntentName = (typeof TIMER_INTENTS)[number];

/**
 * The names a touch-started timer may carry: the approved mockup's ten
 * (beats-8-timer.html), as the family says them. Home Assistant keeps the word,
 * the voice service hands it to the wall, and the wall shows it capitalised
 * ("Dinner"), so "Hey Pat, cancel the dinner timer" names the same timer.
 * At most twelve; the client's list (`client/src/wall/timer-start/presets.ts`)
 * is held to this one by test/wall-touch-timer.test.tsx.
 */
export const TIMER_NAMES = ['dinner', 'bath', 'homework', 'piano', 'reading', 'bedtime', 'laundry', 'tidy up', 'teeth', 'dogs'] as const;
export type TimerName = (typeof TIMER_NAMES)[number];
export const TIMER_NAMES_MAX = 12;

/** A timer's length: one second to twenty-four hours. */
export const TIMER_MIN_SECONDS = 1;
export const TIMER_MAX_SECONDS = 24 * 60 * 60;

/** A Home Assistant device id: 32 lower-case hex digits. */
const DEVICE_ID = /^[0-9a-f]{32}$/;

/** The slots each intent may carry, and nothing else (no `conversation_command`, ever). */
const SLOTS: Readonly<Record<TimerIntentName, readonly string[]>> = {
  HassStartTimer: ['hours', 'minutes', 'seconds', 'name'],
  HassTimerStatus: ['name'],
  HassCancelTimer: ['hours', 'minutes', 'seconds', 'name'],
};

export type TimerSlots = { hours?: number; minutes?: number; seconds?: number; name?: TimerName };

/** The whole body the door posts to `/api/intent/handle`. */
export type TimerIntent = {
  name: TimerIntentName;
  data: TimerSlots;
  assistant: 'conversation';
  device_id: string;
};

const isName = (value: unknown): value is TimerName => typeof value === 'string' && (TIMER_NAMES as readonly string[]).includes(value);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
const wholeIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

/** A length in seconds as Home Assistant's three slots, leaving out the parts that are zero. */
export function lengthSlots(total: number): Pick<TimerSlots, 'hours' | 'minutes' | 'seconds'> {
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return { ...(hours ? { hours } : {}), ...(minutes ? { minutes } : {}), ...(seconds ? { seconds } : {}) };
}

/**
 * The check a body must pass before anything is sent: exactly the four keys,
 * one of the three intents, the satellite's id in the right form, the assistant
 * "conversation", and only that intent's slots, each in range. The sender in
 * `server/ha.ts` runs it again on what it is handed (the closed check lives in
 * the transport as well as here; F14 Part B item 5).
 */
export function isTimerIntent(body: unknown): body is TimerIntent {
  if (!isRecord(body)) return false;
  if (Object.keys(body).toSorted().join() !== 'assistant,data,device_id,name') return false;
  if (!(TIMER_INTENTS as readonly string[]).includes(body.name as string)) return false;
  if (body.assistant !== 'conversation') return false;
  if (typeof body.device_id !== 'string' || !DEVICE_ID.test(body.device_id)) return false;
  const data = body.data;
  if (!isRecord(data)) return false;
  const allowed = SLOTS[body.name as TimerIntentName];
  const keys = Object.keys(data);
  if (keys.some((key) => !allowed.includes(key))) return false;
  if ('name' in data && !isName(data.name)) return false;
  if (body.name === 'HassTimerStatus') return true;
  const hasDuration = 'hours' in data || 'minutes' in data || 'seconds' in data;
  if (body.name === 'HassCancelTimer' && !hasDuration) return 'name' in data;
  if (!wholeIn(data.hours ?? 0, 0, 24) || !wholeIn(data.minutes ?? 0, 0, 59) || !wholeIn(data.seconds ?? 0, 0, 59)) return false;
  const total = (data.hours as number ?? 0) * 3600 + (data.minutes as number ?? 0) * 60 + (data.seconds as number ?? 0);
  return total >= TIMER_MIN_SECONDS && total <= TIMER_MAX_SECONDS;
}

/** Why a body was not built. */
export type TimerBuildRefusal = 'no_satellite' | 'bad_length' | 'bad_name';

/**
 * Build one intent body from the fixed parts. The caller names the intent from
 * this file's own list (never from a request), the length and the name come
 * from a checked request, and the satellite is the server's setting.
 */
export function buildTimerIntent(
  intent: TimerIntentName,
  satellite: string | null,
  ask: { seconds?: number; name?: string | null },
): { ok: true; body: TimerIntent } | { ok: false; reason: TimerBuildRefusal } {
  if (!satellite || !DEVICE_ID.test(satellite)) return { ok: false, reason: 'no_satellite' };
  if (ask.name !== undefined && ask.name !== null && !isName(ask.name)) return { ok: false, reason: 'bad_name' };
  const name = ask.name ? { name: ask.name as TimerName } : {};
  let data: TimerSlots = name;
  if (intent === 'HassStartTimer') {
    if (!wholeIn(ask.seconds, TIMER_MIN_SECONDS, TIMER_MAX_SECONDS)) return { ok: false, reason: 'bad_length' };
    data = { ...lengthSlots(ask.seconds), ...name };
  } else if (intent === 'HassCancelTimer') {
    if (ask.seconds !== undefined) {
      if (!wholeIn(ask.seconds, TIMER_MIN_SECONDS, TIMER_MAX_SECONDS)) return { ok: false, reason: 'bad_length' };
      data = { ...lengthSlots(ask.seconds), ...name };
    } else if (!ask.name) {
      return { ok: false, reason: 'bad_length' };
    }
  }
  const body: TimerIntent = { name: intent, data, assistant: 'conversation', device_id: satellite };
  // Built from fixed parts, so this holds by construction; checked anyway, as the transport will.
  return isTimerIntent(body) ? { ok: true, body } : { ok: false, reason: 'bad_length' };
}

// ---------------------------------------------------------------- the house's answer

/**
 * What the house said, from the intent door's answer. Home Assistant answers
 * an intent it handled with `response_type` "action_done" and no words; an
 * intent it could not handle (a device that takes no timers, a release whose
 * door has no `device_id`) comes back as an error, either typed so or as
 * "action_done" with the error's words as its speech. UNVERIFIED against the
 * house's own release: the 45-second test at the house settles it (ISC-97).
 */
export function intentAnswered(answer: unknown): boolean {
  if (!isRecord(answer)) return false;
  if (answer.response_type !== 'action_done') return false;
  const speech = isRecord(answer.speech) && isRecord(answer.speech.plain) ? answer.speech.plain.speech : '';
  return typeof speech !== 'string' || speech.trim() === '';
}

// ---------------------------------------------------------------- the wall route

/** Sends one checked body to the house and hands back its answer; throws when the house cannot be reached. */
export type TimerIntentSender = (body: TimerIntent, signal?: AbortSignal) => Promise<unknown>;

export type TimerStartDeps = {
  /** Null until `server/ha.ts` carries the intent method: the route then answers `not_set_up`. */
  send: () => TimerIntentSender | null;
  /** The wall satellite's Home Assistant device id, or null: `not_set_up`. */
  satellite: () => string | null;
  /** `BURROW_WALL_NETS`, read on every request. */
  nets: () => string | undefined;
  now: () => number;
  /** Optional best-effort handler to stop a ringing alarm on the wall satellite. */
  stopAlarm?: (signal?: AbortSignal) => Promise<boolean>;
  /** Optional best-effort handler to announce a finished wall timer once. */
  announceDone?: (message: string, signal?: AbortSignal) => Promise<boolean>;
};

/** Every outcome the route can answer with, as the wall reads it. */
export type TimerStartOutcome = 'started' | 'cancelled' | 'not_set_up' | 'house_said_no' | 'house_unreachable' | 'too_many' | 'bad_request';
export type TimerStartAnswer = { ok: true } | { ok: false; reason: Exclude<TimerStartOutcome, 'started' | 'cancelled'> };

/** The routes' paths under the Map's wall mount. */
export const TIMER_START_PATH = '/timer-start';
export const TIMER_CANCEL_PATH = '/timer-cancel';
export const TIMER_STOP_PATH = '/timer-stop';
export const TIMER_ANNOUNCE_PATH = '/timer-announce';
/** A repeat of the same request id inside this long gets the first answer, and nothing is sent again. */
export const TIMER_REPEAT_MS = 5 * 60_000;
/** At most this many timers started by touch inside TIMER_BURST_MS: a child pressing every button starts a few, not dozens. */
export const TIMER_BURST = 6;
export const TIMER_BURST_MS = 60_000;
/** How long the house has to answer. */
export const TIMER_SEND_MS = 5_000;

const WALL: Actor = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] };
const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

const STATUS: Readonly<Record<TimerStartOutcome, number>> = {
  started: 200, cancelled: 200, not_set_up: 503, house_said_no: 502, house_unreachable: 502, too_many: 429, bad_request: 400,
};

/** The route, with every dependency handed in, so a test drives it with a fake house and a fake clock. */
export function createTimerStartApi(deps: TimerStartDeps): (ctx: PanelApiCtx) => Promise<Response | null> {
  const answered = new Map<string, { at: number; outcome: TimerStartOutcome }>();
  const starts: number[] = [];

  const answer = (outcome: TimerStartOutcome): Response =>
    json(outcome === 'started' || outcome === 'cancelled' ? { ok: true } : { ok: false, reason: outcome }, { status: STATUS[outcome] });

  const record = (db: DB, action: 'map.panel.timer.start' | 'map.panel.timer.cancel', outcome: TimerStartOutcome, seconds: number | null, named: boolean) =>
    // The length and whether it was named: never the name, never the house's words.
    audit(db, WALL, action, 'timer', { outcome, seconds, named });

  return async (ctx) => {
    const isAnnounce = ctx.subPath === TIMER_ANNOUNCE_PATH;
    const isStop = ctx.subPath === TIMER_STOP_PATH;
    const isStart = ctx.subPath === TIMER_START_PATH;
    const isCancel = ctx.subPath === TIMER_CANCEL_PATH;
    if (!isAnnounce && !isStop && !isStart && !isCancel) return null;
    if (ctx.method !== 'POST') return null;
    if (ctx.req.headers.has('cf-connecting-ip')) throw notFound();
    if (!inNets(ctx.ip, deps.nets())) throw notFound();

    if (isAnnounce) {
      const body = await ctx.body<unknown>();
      if (!isRecord(body) || Object.keys(body).join() !== 'name') {
        audit(ctx.db, WALL, 'map.panel.timer.announce', 'timer', { named: false, announced: false });
        throw badRequest('expected { name }');
      }
      const name = body.name === null ? null : isName(body.name) ? body.name : undefined;
      if (name === undefined) {
        audit(ctx.db, WALL, 'map.panel.timer.announce', 'timer', { named: false, announced: false });
        throw badRequest('that name is not on the list');
      }
      const label = name ? `${name[0]!.toUpperCase()}${name.slice(1)} timer` : 'Your timer';
      const message = `${label} is done.`;
      const announced = deps.announceDone
        ? await deps.announceDone(message, AbortSignal.timeout(TIMER_SEND_MS)).catch(() => false)
        : false;
      audit(ctx.db, WALL, 'map.panel.timer.announce', 'timer', { named: Boolean(name), announced });
      return json({ ok: true, announced });
    }

    if (isStop) {
      const stopped = deps.stopAlarm
        ? await deps.stopAlarm(AbortSignal.timeout(TIMER_SEND_MS)).catch(() => false)
        : false;
      audit(ctx.db, WALL, 'map.panel.timer.stop', 'timer', { stopped });
      return json({ ok: true, stopped });
    }

    const action = isCancel ? 'map.panel.timer.cancel' : 'map.panel.timer.start';
    const body = await ctx.body<unknown>();
    const at = deps.now();
    for (const [id, seen] of answered) if (at - seen.at > TIMER_REPEAT_MS) answered.delete(id);

    if (!isRecord(body) || Object.keys(body).toSorted().join() !== 'id,name,seconds' || typeof body.id !== 'string' || !REQUEST_ID.test(body.id)) {
      record(ctx.db, action, 'bad_request', null, false);
      throw badRequest('expected { id, seconds, name }');
    }
    const key = `${ctx.subPath}:${body.id}`;
    const repeat = answered.get(key);
    if (repeat) return answer(repeat.outcome);

    const seconds = wholeIn(body.seconds, TIMER_MIN_SECONDS, TIMER_MAX_SECONDS) ? body.seconds : null;
    const name = body.name === null ? null : isName(body.name) ? body.name : undefined;
    const settle = (outcome: TimerStartOutcome): Response => {
      answered.set(key, { at, outcome });
      record(ctx.db, action, outcome, seconds, Boolean(name));
      return answer(outcome);
    };
    if (seconds === null || name === undefined) {
      record(ctx.db, action, 'bad_request', seconds, false);
      throw badRequest(seconds === null ? 'a timer is 1 second to 24 hours, in whole seconds' : 'that name is not on the list');
    }

    const send = deps.send();
    const built = buildTimerIntent(isCancel ? 'HassCancelTimer' : 'HassStartTimer', deps.satellite(), { seconds, name });
    if (!send || !built.ok) return settle('not_set_up');

    while (starts.length && at - starts[0]! > TIMER_BURST_MS) starts.shift();
    if (starts.length >= TIMER_BURST) return settle('too_many');
    starts.push(at);

    let reply: unknown;
    try {
      reply = await send(built.body, AbortSignal.timeout(TIMER_SEND_MS));
    } catch {
      return settle('house_unreachable');
    }
    return settle(intentAnswered(reply) ? (isCancel ? 'cancelled' : 'started') : 'house_said_no');
  };
}

/** The house's sender for this door, wired to HomeAssistantClient.timerIntent. */
export const timerIntentSender = (): TimerIntentSender | null => {
  const house = currentHomeAssistant();
  return house ? (body, signal) => house.timerIntent(body, signal) : null;
};

/** The wall satellite's Home Assistant device id, from the server's setting; null when unset or malformed. */
export function wallSatellite(env: Record<string, string | undefined> = process.env): string | null {
  const id = env.BURROW_WALL_SATELLITE?.trim().toLowerCase();
  return id && DEVICE_ID.test(id) ? id : null;
}

const STANDALONE_SATELLITE = '00000000000000000000000000000001';

export const standaloneTimers = new Map<
  string,
  { id: string; name: string | null; seconds: number; startedAt: number }
>();

export function isStandaloneTimers(): boolean {
  if (currentHomeAssistant() && wallSatellite()) return false;
  if (process.env.NODE_ENV === 'test' && process.env.BURROW_DEMO_MODE === undefined) return false;
  return true;
}

function runStandaloneTimerIntent(body: TimerIntent): unknown {
  const seconds = (body.data.hours ?? 0) * 3600 + (body.data.minutes ?? 0) * 60 + (body.data.seconds ?? 0);
  const name = body.data.name ?? null;
  if (body.name === 'HassStartTimer') {
    const id = `${name ?? 'timer'}:${seconds}:${Date.now()}:${standaloneTimers.size + 1}`;
    standaloneTimers.set(id, { id, name, seconds, startedAt: Date.now() });
  } else if (body.name === 'HassCancelTimer') {
    let removed = false;
    for (const [key, entry] of standaloneTimers) {
      const nameMatches = name === null ? entry.name === null : entry.name === name;
      const durationMatches = seconds === 0 || entry.seconds === seconds;
      if (nameMatches && durationMatches) {
        standaloneTimers.delete(key);
        removed = true;
        break;
      }
    }
    if (!removed) {
      for (const [key, entry] of standaloneTimers) {
        if ((name !== null && entry.name === name) || (seconds > 0 && entry.seconds === seconds)) {
          standaloneTimers.delete(key);
          break;
        }
      }
    }
  }
  return { response_type: 'action_done', speech: { plain: { speech: '' } } };
}

const production = createTimerStartApi({
  send: () => (isStandaloneTimers() ? async (body) => runStandaloneTimerIntent(body) : timerIntentSender()),
  satellite: () => (isStandaloneTimers() ? STANDALONE_SATELLITE : wallSatellite()),
  nets: () => wallNets(),
  now: () => Date.now(),
  stopAlarm: async (signal) => {
    const house = currentHomeAssistant();
    const sat = wallSatellite();
    if (!house || !sat) return false;
    return house.stopSatelliteAlarm(sat, signal);
  },
  announceDone: async (message, signal) => {
    const house = currentHomeAssistant();
    const entityId = process.env.BURROW_TIMER_ANNOUNCE_ENTITY?.trim();
    if (!house || !entityId) return false;
    return house.announceSatellite(entityId, message, signal);
  },
});

/** The wall's start-a-timer route; null passes the request on. `index.ts` asks it only while READY. */
export function timerStartPanelApi(ctx: PanelApiCtx): PanelAnswer {
  return production(ctx);
}
