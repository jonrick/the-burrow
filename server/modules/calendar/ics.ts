/**
 * Pure RFC 5545 iCalendar (`.ics`) parser.
 */

import type { GoogleEvent } from './google.ts';
import type { SyncWindow } from './sync.ts';
import { dayOf, shiftDay, startOfDay, tz } from './time.ts';

const MAX_INSTANCES_PER_EVENT = 500;

const WEEKDAY_INDEX: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

type ParsedDate =
  | { kind: 'date'; day: string }
  | { kind: 'dateTime'; ms: number; iso: string };

type RawEvent = {
  uid: string;
  summary?: string;
  location?: string;
  status?: string;
  updated?: string;
  dtstart?: { raw: string; params: Record<string, string> };
  dtend?: { raw: string; params: Record<string, string> };
  duration?: string;
  rrule?: string;
  exdates: string[];
};

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function unfoldLines(text: string): string[] {
  return text
    .replace(/\r\n[ \t]/g, '')
    .replace(/\n[ \t]/g, '')
    .split(/\r?\n/);
}

function parseLine(line: string): { name: string; params: Record<string, string>; value: string } | null {
  const colon = line.indexOf(':');
  if (colon <= 0) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const parts = head.split(';');
  const name = parts[0]!.trim().toUpperCase();
  const params: Record<string, string> = {};
  for (let i = 1; i < parts.length; i++) {
    const eq = parts[i]!.indexOf('=');
    if (eq <= 0) continue;
    const k = parts[i]!.slice(0, eq).trim().toUpperCase();
    const v = parts[i]!.slice(eq + 1).trim().replace(/^"(.*)"$/, '$1');
    params[k] = v;
  }
  return { name, params, value };
}

function formatDay(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Convert a wall-clock YYYY-MM-DD HH:MM:SS in an IANA zone into UTC ms. */
function zonedWallMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  zone: string,
): number {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(new Date(utcGuess));
    const map = Object.fromEntries(parts.map((p) => [p.type, Number(p.value)]));
    const asUtc = Date.UTC(
      map.year!,
      map.month! - 1,
      map.day!,
      map.hour! === 24 ? 0 : map.hour!,
      map.minute!,
      map.second!,
    );
    const offset = asUtc - utcGuess;
    return utcGuess - offset;
  } catch {
    return utcGuess;
  }
}

function parseIcsDate(raw: string, params: Record<string, string>, fallbackZone: string): ParsedDate | null {
  const value = raw.trim();
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (dateOnly || params.VALUE?.toUpperCase() === 'DATE') {
    const m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(value);
    if (!m) return null;
    return { kind: 'date', day: `${m[1]}-${m[2]}-${m[3]}` };
  }

  const dtMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/i.exec(value);
  if (!dtMatch) return null;
  const year = Number(dtMatch[1]);
  const month = Number(dtMatch[2]);
  const day = Number(dtMatch[3]);
  const hour = Number(dtMatch[4]);
  const minute = Number(dtMatch[5]);
  const second = Number(dtMatch[6]);
  const isUtc = dtMatch[7]!.toUpperCase() === 'Z';

  const ms = isUtc
    ? Date.UTC(year, month - 1, day, hour, minute, second)
    : zonedWallMs(year, month, day, hour, minute, second, params.TZID || fallbackZone);

  return { kind: 'dateTime', ms, iso: new Date(ms).toISOString() };
}

function parseDurationMs(raw: string | undefined): number | null {
  if (!raw) return null;
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(raw.trim());
  if (!m) return null;
  const sign = m[1] === '-' ? -1 : 1;
  const weeks = Number(m[2] ?? 0);
  const days = Number(m[3] ?? 0);
  const hours = Number(m[4] ?? 0);
  const minutes = Number(m[5] ?? 0);
  const seconds = Number(m[6] ?? 0);
  return sign * (((weeks * 7 + days) * 24 + hours) * 3600 + minutes * 60 + seconds) * 1000;
}

function parseRrule(raw: string): {
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  interval: number;
  count?: number;
  untilMs?: number;
  byDay?: number[];
} | null {
  const parts = new Map<string, string>();
  for (const token of raw.split(';')) {
    const eq = token.indexOf('=');
    if (eq <= 0) continue;
    parts.set(token.slice(0, eq).trim().toUpperCase(), token.slice(eq + 1).trim().toUpperCase());
  }
  const freq = parts.get('FREQ');
  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY' && freq !== 'YEARLY') return null;

  const intervalRaw = Number(parts.get('INTERVAL') ?? 1);
  const interval = Number.isInteger(intervalRaw) && intervalRaw > 0 ? intervalRaw : 1;

  const countRaw = parts.get('COUNT');
  const count = countRaw && Number.isInteger(Number(countRaw)) && Number(countRaw) > 0
    ? Number(countRaw)
    : undefined;

  let untilMs: number | undefined;
  const untilRaw = parts.get('UNTIL');
  if (untilRaw) {
    const parsed = parseIcsDate(untilRaw, {}, tz());
    if (parsed?.kind === 'date') {
      untilMs = startOfDay(shiftDay(parsed.day, 1), tz()) - 1;
    } else if (parsed?.kind === 'dateTime') {
      untilMs = parsed.ms;
    }
  }

  let byDay: number[] | undefined;
  const byDayRaw = parts.get('BYDAY');
  if (byDayRaw) {
    const days = byDayRaw
      .split(',')
      .map((item) => WEEKDAY_INDEX[item.slice(-2)])
      .filter((d): d is number => d !== undefined);
    if (days.length > 0) byDay = [...new Set(days)].sort((a, b) => a - b);
  }

  return { freq, interval, count, untilMs, byDay };
}

function addMonthsUtc(ms: number, months: number): number {
  const d = new Date(ms);
  const targetDay = d.getUTCDate();
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()));
  const daysInMonth = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(targetDay, daysInMonth));
  return next.getTime();
}

function addYearsUtc(ms: number, years: number): number {
  const d = new Date(ms);
  const targetDay = d.getUTCDate();
  const next = new Date(Date.UTC(d.getUTCFullYear() + years, d.getUTCMonth(), 1, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()));
  const daysInMonth = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(targetDay, daysInMonth));
  return next.getTime();
}

function overlapsWindow(start: ParsedDate, end: ParsedDate, window: SyncWindow, zone: string): boolean {
  if (start.kind === 'date') {
    const endDay = end.kind === 'date' ? end.day : shiftDay(dayOf(end.ms, zone), 1);
    return endDay > window.fromDay && start.day <= window.toDay;
  }
  const winMin = Date.parse(window.timeMin);
  const winMax = Date.parse(window.timeMax);
  const endMs = end.kind === 'dateTime' ? end.ms : start.ms + 1;
  return endMs > winMin && start.ms < winMax;
}

function buildGoogleEvent(
  id: string,
  ev: RawEvent,
  start: ParsedDate,
  end: ParsedDate,
  recurringEventId?: string,
): GoogleEvent {
  return {
    id,
    status: ev.status?.toLowerCase() === 'cancelled' ? 'cancelled' : 'confirmed',
    summary: ev.summary,
    location: ev.location,
    updated: ev.updated,
    ...(recurringEventId ? { recurringEventId } : {}),
    start: start.kind === 'date' ? { date: start.day } : { dateTime: start.iso },
    end: end.kind === 'date' ? { date: end.day } : { dateTime: end.iso },
  };
}

function expandEvent(ev: RawEvent, window: SyncWindow, zone: string): GoogleEvent[] {
  if (ev.status?.toUpperCase() === 'CANCELLED') return [];
  if (!ev.dtstart) return [];
  const start = parseIcsDate(ev.dtstart.raw, ev.dtstart.params, zone);
  if (!start) return [];

  let end: ParsedDate | null = ev.dtend ? parseIcsDate(ev.dtend.raw, ev.dtend.params, zone) : null;
  if (!end) {
    const durMs = parseDurationMs(ev.duration);
    if (start.kind === 'date') {
      const days = durMs ? Math.max(1, Math.round(durMs / 86_400_000)) : 1;
      end = { kind: 'date', day: shiftDay(start.day, days) };
    } else {
      const ms = start.ms + (durMs ?? 3_600_000);
      end = { kind: 'dateTime', ms, iso: new Date(ms).toISOString() };
    }
  }

  const exdateSet = new Set(
    ev.exdates
      .map((raw) => parseIcsDate(raw, ev.dtstart!.params, zone))
      .filter((d): d is ParsedDate => d !== null)
      .map((d) => (d.kind === 'date' ? d.day : d.iso)),
  );

  if (!ev.rrule) {
    if (!overlapsWindow(start, end, window, zone)) return [];
    return [buildGoogleEvent(ev.uid, ev, start, end)];
  }

  const rule = parseRrule(ev.rrule);
  if (!rule) {
    return overlapsWindow(start, end, window, zone)
      ? [buildGoogleEvent(ev.uid, ev, start, end)]
      : [];
  }

  const winMaxMs = Date.parse(window.timeMax);
  const hardEndMs = rule.untilMs !== undefined ? Math.min(rule.untilMs, winMaxMs) : winMaxMs;

  const startMs = start.kind === 'date'
    ? Date.UTC(Number(start.day.slice(0, 4)), Number(start.day.slice(5, 7)) - 1, Number(start.day.slice(8, 10)))
    : start.ms;
  const spanMs = start.kind === 'date'
    ? (end.kind === 'date'
      ? Math.max(86_400_000, Date.UTC(Number(end.day.slice(0, 4)), Number(end.day.slice(5, 7)) - 1, Number(end.day.slice(8, 10))) - startMs)
      : 86_400_000)
    : Math.max(0, (end.kind === 'dateTime' ? end.ms : startMs) - startMs);

  const out: GoogleEvent[] = [];
  let emitted = 0;

  const pushOccurrence = (occMs: number) => {
    if (occMs < startMs || occMs > hardEndMs) return false;
    if (rule.count !== undefined && emitted >= rule.count) return false;
    emitted++;

    const occStart: ParsedDate = start.kind === 'date'
      ? (() => {
          const d = new Date(occMs);
          return { kind: 'date', day: formatDay(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()) };
        })()
      : { kind: 'dateTime', ms: occMs, iso: new Date(occMs).toISOString() };

    const occKey = occStart.kind === 'date' ? occStart.day : occStart.iso;
    if (exdateSet.has(occKey)) return true;

    const occEnd: ParsedDate = start.kind === 'date'
      ? (() => {
          const d = new Date(occMs + spanMs);
          return { kind: 'date', day: formatDay(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()) };
        })()
      : { kind: 'dateTime', ms: occMs + spanMs, iso: new Date(occMs + spanMs).toISOString() };

    if (overlapsWindow(occStart, occEnd, window, zone)) {
      out.push(buildGoogleEvent(`${ev.uid}_${occKey}`, ev, occStart, occEnd, ev.uid));
    }
    return true;
  };

  if (rule.freq === 'WEEKLY' && rule.byDay && rule.byDay.length > 0) {
    const startWeekday = new Date(startMs).getUTCDay();
    const weekStartMs = startMs - startWeekday * 86_400_000;
    for (let week = 0; week < MAX_INSTANCES_PER_EVENT; week++) {
      const baseWeek = weekStartMs + week * rule.interval * 7 * 86_400_000;
      if (baseWeek > hardEndMs) break;
      for (const wd of rule.byDay) {
        const occMs = baseWeek + wd * 86_400_000;
        if (occMs < startMs) continue;
        if (!pushOccurrence(occMs) || out.length >= MAX_INSTANCES_PER_EVENT) break;
      }
      if (rule.count !== undefined && emitted >= rule.count) break;
      if (out.length >= MAX_INSTANCES_PER_EVENT) break;
    }
    return out;
  }

  let cursor = startMs;
  for (let i = 0; i < MAX_INSTANCES_PER_EVENT; i++) {
    if (cursor > hardEndMs) break;
    if (rule.count !== undefined && emitted >= rule.count) break;
    pushOccurrence(cursor);
    if (rule.freq === 'DAILY') cursor += rule.interval * 86_400_000;
    else if (rule.freq === 'WEEKLY') cursor += rule.interval * 7 * 86_400_000;
    else if (rule.freq === 'MONTHLY') cursor = addMonthsUtc(startMs, (i + 1) * rule.interval);
    else cursor = addYearsUtc(startMs, (i + 1) * rule.interval);
  }
  return out;
}

/** Parse an `.ics` calendar document into GoogleEvent-compatible records within `window`. */
export function parseIcs(text: string, window: SyncWindow, zone = tz()): GoogleEvent[] {
  const lines = unfoldLines(text);
  const events: GoogleEvent[] = [];
  let current: RawEvent | null = null;
  let subDepth = 0;
  let seq = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const upper = line.toUpperCase();
    if (upper === 'BEGIN:VEVENT') {
      seq++;
      current = { uid: `ics-${seq}`, exdates: [] };
      subDepth = 0;
      continue;
    }
    if (upper === 'END:VEVENT') {
      if (current) events.push(...expandEvent(current, window, zone));
      current = null;
      subDepth = 0;
      continue;
    }
    if (!current) continue;
    if (upper.startsWith('BEGIN:')) {
      subDepth++;
      continue;
    }
    if (upper.startsWith('END:')) {
      subDepth = Math.max(0, subDepth - 1);
      continue;
    }
    if (subDepth > 0) continue;

    const parsed = parseLine(line);
    if (!parsed) continue;
    const { name, params, value } = parsed;
    if (name === 'UID' && value.trim()) current.uid = value.trim();
    else if (name === 'SUMMARY') current.summary = unescapeIcsText(value);
    else if (name === 'LOCATION') current.location = unescapeIcsText(value);
    else if (name === 'STATUS') current.status = value.trim();
    else if (name === 'LAST-MODIFIED' || (name === 'DTSTAMP' && !current.updated)) {
      const d = parseIcsDate(value, params, zone);
      if (d) current.updated = d.kind === 'date' ? `${d.day}T00:00:00.000Z` : d.iso;
    } else if (name === 'DTSTART') {
      current.dtstart = { raw: value, params };
    } else if (name === 'DTEND') {
      current.dtend = { raw: value, params };
    } else if (name === 'DURATION') {
      current.duration = value.trim();
    } else if (name === 'RRULE') {
      current.rrule = value.trim();
    } else if (name === 'EXDATE') {
      for (const item of value.split(',')) {
        if (item.trim()) current.exdates.push(item.trim());
      }
    }
  }

  return events;
}
