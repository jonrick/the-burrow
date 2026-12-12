import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, type DB } from '../server/db.ts';
import { allMigrations } from '../server/modules/index.ts';
import { feedConfig, liveFeeds, seedFeeds } from '../server/modules/calendar/feeds.ts';
import { resetCalendarFetch, setCalendarFetch } from '../server/modules/calendar/google.ts';
import { parseIcs } from '../server/modules/calendar/ics.ts';
import { syncFeed, syncWindow } from '../server/modules/calendar/sync.ts';
import { dayView } from '../server/modules/calendar/view.ts';

const NOW = Date.parse('2026-12-11T18:00:00Z');
const ICS_URL = 'https://calendar.google.com/calendar/ical/rickmoor-test/public/basic.ics';

const ENV_KEYS = [
  'BURROW_CAL_FAMILY_ICS_URL',
  'BURROW_CAL_WORK_ICS_URL',
  'BURROW_CAL_FAMILY_REFRESH_TOKEN',
  'BURROW_CAL_FAMILY_CALENDAR_ID',
] as const;

let dir: string;
let db: DB;

function clearCalEnv(): void {
  for (const key of ENV_KEYS) delete process.env[key];
}

beforeEach(() => {
  clearCalEnv();
  dir = mkdtempSync(join(tmpdir(), 'burrow-ics-'));
  db = openDb(join(dir, 'test.sqlite'), allMigrations());
  seedFeeds(db, NOW);
});

afterEach(() => {
  resetCalendarFetch();
  clearCalEnv();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('calendar .ics feed parser', () => {
  test('parses all-day, timed UTC, folded summaries, cancelled skips, and weekly RRULE', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:allday-1@google.com',
      'SUMMARY:Family Movie',
      ' Night',
      'LOCATION:Living\\, Room',
      'DTSTART;VALUE=DATE:20261211',
      'DTEND;VALUE=DATE:20261212',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:timed-1@google.com',
      'SUMMARY:Piano Lesson',
      'DTSTART:20261211T200000Z',
      'DTEND:20261211T210000Z',
      'BEGIN:VALARM',
      'TRIGGER:-PT15M',
      'SUMMARY:Reminder should not overwrite event summary',
      'END:VALARM',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:cancelled-1@google.com',
      'SUMMARY:Cancelled Event',
      'STATUS:CANCELLED',
      'DTSTART:20261211T160000Z',
      'DTEND:20261211T170000Z',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:weekly-1@google.com',
      'SUMMARY:Library Storytime',
      'DTSTART:20261204T160000Z',
      'DTEND:20261204T170000Z',
      'RRULE:FREQ=WEEKLY;COUNT=3',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const window = syncWindow(NOW, 'America/Chicago');
    const parsed = parseIcs(ics, window, 'America/Chicago');

    const movie = parsed.find((e) => e.id === 'allday-1@google.com');
    expect(movie).toBeDefined();
    expect(movie?.summary).toBe('Family MovieNight');
    expect(movie?.location).toBe('Living, Room');
    expect(movie?.start).toEqual({ date: '2026-12-11' });
    expect(movie?.end).toEqual({ date: '2026-12-12' });

    const piano = parsed.find((e) => e.id === 'timed-1@google.com');
    expect(piano?.summary).toBe('Piano Lesson');
    expect(piano?.start?.dateTime).toBe('2026-12-11T20:00:00.000Z');

    expect(parsed.some((e) => e.id === 'cancelled-1@google.com')).toBe(false);

    const storytimes = parsed.filter((e) => e.recurringEventId === 'weekly-1@google.com');
    expect(storytimes).toHaveLength(3);
  });
});

describe('calendar .ics feed sync', () => {
  test('marks family feed configured and syncs events from mocked ICS response', async () => {
    process.env.BURROW_CAL_FAMILY_ICS_URL = ICS_URL;
    expect(feedConfig('family').configured).toBe(true);
    expect(liveFeeds().map((f) => f.id)).toEqual(['family']);

    const body = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:rickmoor-1',
      'SUMMARY:Rickmoor Dinner',
      'DTSTART;VALUE=DATE:20261211',
      'DTEND;VALUE=DATE:20261212',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    setCalendarFetch(async (input) => {
      expect(String(input)).toBe(ICS_URL);
      return new Response(body, { status: 200, headers: { 'content-type': 'text/calendar' } });
    });

    const outcome = await syncFeed(db, 'family', NOW);
    expect(outcome).toEqual({ feed: 'family', result: 'synced', events: 1 });

    const view = dayView(db, '2026-12-11', NOW, null);
    expect(view.events.map((e) => e.title)).toEqual(['Rickmoor Dinner']);
  });
});
