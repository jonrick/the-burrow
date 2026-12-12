/**
 * On this day, kept current.
 *
 * The start hook (and nothing else, C13) polls the house Immich every
 * BURROW_PENSIEVE_POLL_MS: the named people, and every year's assets on
 * today's America/Chicago date (D1: years from `/timeline/buckets`, each year
 * asked with that local day's UTC window through `/search/metadata`). A good
 * sync replaces the stored set; a failed one leaves the last good set serving
 * with its `asOf` (C14), and it reads as `stale` once that is 45 minutes old.
 *
 * Reads never reach Immich from here. The home row, the wall and `/today`
 * render the stored set, so a slow or absent Immich cannot slow them down.
 */

import type { DB } from '../../db.ts';
import { dayOf, shiftDay, startOfDay, tz } from '../calendar/time.ts';
import { ImmichError, immichConfig, listPeople, searchMetadataAll, timelineBuckets, type ImmichConfig, type TimelineBucket } from './immich.ts';
import { assetPeople, rankImages, rankYear, storedItems, type PensieveStatus, type StoredItem, type StoredPerson } from './items.ts';
import { sweepOrphans } from './cache.ts';
import { isPensieveDemo } from '../../demo/index.ts';
import { buildLocalTodayPayload, localPhotosDir } from './local.ts';
import { buildGooglePhotosTodayPayload, googlePhotosAlbumUrl } from './google-photos.ts';

const syncListeners: Array<(db: DB) => void> = [];

/** Register a background listener invoked whenever `startPensieve` records a good `today` sync. */
export function onPensieveSynced(fn: (db: DB) => void): void {
  syncListeners.push(fn);
}

export const STALE_AFTER_MS = 45 * 60 * 1000;
export const DEFAULT_POLL_MS = 900_000;
export const MIN_POLL_MS = 300_000;

export function pollMs(): number {
  const raw = Number(process.env.BURROW_PENSIEVE_POLL_MS);
  if (!process.env.BURROW_PENSIEVE_POLL_MS || !Number.isFinite(raw) || raw <= 0) return DEFAULT_POLL_MS;
  return Math.max(MIN_POLL_MS, Math.round(raw));
}

/** One day's year: every visible asset counted, `videos` of them videos, up to twelve kept to show, plus ranked Live Photos. */
export type StoredYear = { year: number; count: number; videos: number; items: StoredItem[]; live?: StoredItem[] };
/** One year of the whole library, from Immich's month buckets (C42). */
export type LibraryYear = { year: number; count: number };
/**
 * A good sync: today's memories, and every year the library holds, newest
 * first. `library` rides with the day because the same bucket read finds
 * both; a set stored before it existed reads as an empty library.
 */
export type TodayPayload = { total: number; years: StoredYear[]; library?: LibraryYear[] };

type SyncRow = {
  kind: 'today' | 'people';
  day: string | null;
  as_of: string | null;
  attempted_at: string | null;
  error: string | null;
  payload: string | null;
};

function syncRow(db: DB, kind: SyncRow['kind']): SyncRow | null {
  return db.query<SyncRow, [string]>('SELECT * FROM pensieve_sync WHERE kind = ?').get(kind) ?? null;
}

/** The last good on-this-day set, or null when there has never been one. */
export function storedToday(db: DB): { day: string; asOf: string; payload: TodayPayload } | null {
  const row = syncRow(db, 'today');
  if (!row?.payload || !row.as_of || !row.day) return null;
  try {
    return { day: row.day, asOf: row.as_of, payload: JSON.parse(row.payload) as TodayPayload };
  } catch {
    return null;
  }
}

/** The last good list of named, unhidden people, or null. */
export function storedPeople(db: DB): { asOf: string; people: StoredPerson[] } | null {
  const row = syncRow(db, 'people');
  if (!row?.payload || !row.as_of) return null;
  try {
    return { asOf: row.as_of, people: JSON.parse(row.payload) as StoredPerson[] };
  } catch {
    return null;
  }
}

/** The contract's status in one place, so every surface answers the same. */
export function statusOf(asOf: string | null, at: number): PensieveStatus {
  if (!immichConfig() && !localPhotosDir() && !googlePhotosAlbumUrl() && !isPensieveDemo()) return 'not_connected';
  if (!asOf) return 'offline';
  const stamp = Date.parse(asOf);
  return Number.isNaN(stamp) || at - stamp > STALE_AFTER_MS ? 'stale' : 'ok';
}

function recordGood(db: DB, kind: SyncRow['kind'], day: string | null, payload: unknown, at: number): void {
  const stamp = new Date(at).toISOString();
  db.query(
    `INSERT INTO pensieve_sync (kind, day, as_of, attempted_at, error, payload) VALUES (?, ?, ?, ?, NULL, ?)
     ON CONFLICT(kind) DO UPDATE SET day = excluded.day, as_of = excluded.as_of,
       attempted_at = excluded.attempted_at, error = NULL, payload = excluded.payload`,
  ).run(kind, day, stamp, stamp, JSON.stringify(payload));
}

/** A failure keeps the last good payload and its asOf; it records only when and why. */
function recordFailure(db: DB, kind: SyncRow['kind'], message: string, at: number): void {
  const stamp = new Date(at).toISOString();
  db.query(
    `INSERT INTO pensieve_sync (kind, attempted_at, error) VALUES (?, ?, ?)
     ON CONFLICT(kind) DO UPDATE SET attempted_at = excluded.attempted_at, error = excluded.error`,
  ).run(kind, stamp, message);
}

function failureText(error: unknown): string {
  return error instanceof ImmichError ? error.message : 'Pensieve could not read Immich';
}

/** `2016-02-29` exists; `2017-02-29` does not, and that year simply has no such day. */
export function realDay(key: string): boolean {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Run `work` over `items`, `width` at a time. */
async function pooled<T, R>(items: readonly T[], width: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      out[index] = await work(items[index]!);
    }
  }));
  return out;
}

/** A local calendar day as the UTC window Immich searches: its first instant to the last before the next day. */
export function dayWindow(key: string, zone = tz()): { takenAfter: string; takenBefore: string } {
  return {
    takenAfter: new Date(startOfDay(key, zone)).toISOString(),
    takenBefore: new Date(startOfDay(shiftDay(key, 1), zone) - 1).toISOString(),
  };
}

/** A local calendar year as the same kind of window: 1 January to the last instant of 31 December. */
export function yearWindow(year: number, zone = tz()): { takenAfter: string; takenBefore: string } {
  return {
    takenAfter: new Date(startOfDay(`${year}-01-01`, zone)).toISOString(),
    takenBefore: new Date(startOfDay(`${year + 1}-01-01`, zone) - 1).toISOString(),
  };
}

/** The most one day of one year can hold in a single ask; the sync and "+N more" share it. */
export const DAY_SIZE = 1000;

/**
 * Every asset of one year on `day`'s date, visible ones only, in the order
 * Immich keeps them: every page Immich has, so a day of more than one page
 * is counted and ranked whole (review fix: pagination).
 */
export async function pullDay(cfg: ImmichConfig, year: number, day: string, zone = tz(), signal?: AbortSignal): Promise<StoredItem[]> {
  const key = `${year}${day.slice(4)}`;
  if (!realDay(key)) return [];
  return storedItems(await searchMetadataAll(cfg, {
    ...dayWindow(key, zone), size: DAY_SIZE, withExif: true, withPeople: true, order: 'asc',
  }, signal));
}

/** The year a bucket is in, when it is a believable one: after 1900 and not after `thisYear`. */
function bucketYear(bucket: TimelineBucket, thisYear: number): number | null {
  const year = Number(bucket.timeBucket.slice(0, 4));
  return bucket.count > 0 && Number.isInteger(year) && year > 1900 && year <= thisYear ? year : null;
}

/** Every year the library holds, newest first, with how many assets Immich counts in it. */
export function libraryYears(buckets: readonly TimelineBucket[], thisYear: number): LibraryYear[] {
  const counts = new Map<number, number>();
  for (const bucket of buckets) {
    const year = bucketYear(bucket, thisYear);
    if (year !== null) counts.set(year, (counts.get(year) ?? 0) + bucket.count);
  }
  return [...counts].map(([year, count]) => ({ year, count })).sort((a, b) => b.year - a.year);
}

/**
 * Every earlier year's assets on `day` (a local date), as D1 decided, and the
 * library's whole year list from the same bucket read (C42).
 *
 * The current year is not a memory, so it is left out of the day. A month
 * bucket in Immich is keyed by the asset's local date, which is the date this
 * asks for.
 */
export async function pullToday(cfg: ImmichConfig, day: string, zone = tz(), signal?: AbortSignal): Promise<TodayPayload> {
  const thisYear = Number(day.slice(0, 4));
  const month = day.slice(5, 7);
  const buckets = await timelineBuckets(cfg, signal);
  const years = [...new Set(buckets
    .filter((bucket) => bucket.timeBucket.slice(5, 7) === month)
    .map((bucket) => bucketYear(bucket, thisYear))
    .filter((year): year is number => year !== null && year < thisYear))]
    .sort((a, b) => b - a);
  const found = await pooled(years, 4, async (year): Promise<StoredYear | null> => {
    const items = await pullDay(cfg, year, day, zone, signal);
    if (!items.length) return null;
    const videos = items.filter((item) => item.kind === 'video').length;
    const live = rankImages(items.filter((item) => item.kind === 'image' && Boolean(item.livePhotoVideoId))).slice(0, 24);
    return { year, count: items.length, videos, items: rankYear(items), ...(live.length ? { live } : {}) };
  });
  const kept = found.filter((year): year is StoredYear => year !== null);
  return { total: kept.reduce((sum, year) => sum + year.count, 0), years: kept, library: libraryYears(buckets, thisYear) };
}

/** Named, unhidden people, in Immich's own order. */
export async function pullPeople(cfg: ImmichConfig, signal?: AbortSignal): Promise<StoredPerson[]> {
  return assetPeople(await listPeople(cfg, signal));
}

export type SyncOutcome = { result: 'dormant' | 'synced' | 'failed'; day?: string; years?: number; total?: number; people?: number; error?: string };

type Runtime = { timer?: ReturnType<typeof setInterval>; flight?: Promise<SyncOutcome> };
const runtimes = new WeakMap<DB, Runtime>();
function runtime(db: DB): Runtime {
  let rt = runtimes.get(db);
  if (!rt) { rt = {}; runtimes.set(db, rt); }
  return rt;
}

/**
 * One poll: the people, then today's set. Each half keeps its own last good
 * copy, so a failed people read never throws away a good on-this-day set.
 * Concurrent calls share one flight.
 */
export function syncPensieve(db: DB, at = Date.now()): Promise<SyncOutcome> {
  const rt = runtime(db);
  if (rt.flight) return rt.flight;
  const flight = (async (): Promise<SyncOutcome> => {
    const cfg = immichConfig();
    const localDir = localPhotosDir();
    const gphotosUrl = googlePhotosAlbumUrl();
    if (!cfg && !localDir && !gphotosUrl) return { result: 'dormant' };
    const day = dayOf(at, tz());
    if (!cfg && localDir) {
      const people: StoredPerson[] = [];
      recordGood(db, 'people', null, people, at);
      const payload = buildLocalTodayPayload(localDir, day);
      recordGood(db, 'today', day, payload, at);
      return { result: 'synced', day, years: payload.years.length, total: payload.total, people: 0 };
    }
    if (!cfg && gphotosUrl) {
      try {
        const people: StoredPerson[] = [];
        recordGood(db, 'people', null, people, at);
        const payload = await buildGooglePhotosTodayPayload(gphotosUrl, day);
        recordGood(db, 'today', day, payload, at);
        return { result: 'synced', day, years: payload.years.length, total: payload.total, people: 0 };
      } catch (e) {
        const message = e instanceof Error ? e.message : 'Pensieve could not read Google Photos album';
        recordFailure(db, 'today', message, at);
        return { result: 'failed', day, error: message };
      }
    }
    if (!cfg) return { result: 'dormant' };
    let people: StoredPerson[] | null = null;
    let error: string | undefined;
    try {
      people = await pullPeople(cfg);
      recordGood(db, 'people', null, people, at);
    } catch (e) {
      error = failureText(e);
      recordFailure(db, 'people', error, at);
    }
    try {
      const payload = await pullToday(cfg, day);
      recordGood(db, 'today', day, payload, at);
      return error
        ? { result: 'failed', day, years: payload.years.length, total: payload.total, error }
        : { result: 'synced', day, years: payload.years.length, total: payload.total, people: people?.length ?? 0 };
    } catch (e) {
      const message = failureText(e);
      recordFailure(db, 'today', message, at);
      return { result: 'failed', day, error: message };
    }
  })();
  rt.flight = flight;
  void flight.finally(() => { if (rt.flight === flight) rt.flight = undefined; });
  return flight;
}

function logOutcome(outcome: SyncOutcome): void {
  if (outcome.result === 'synced') {
    console.log(`Pensieve · ${outcome.day}: ${outcome.total} memories across ${outcome.years} years, ${outcome.people} named people`);
  } else if (outcome.result === 'failed' && outcome.years !== undefined) {
    console.log(`Pensieve · ${outcome.day}: ${outcome.total} memories across ${outcome.years} years; people sync failed, keeping the last good list: ${outcome.error}`);
  } else if (outcome.result === 'failed') {
    console.log(`Pensieve · sync failed, keeping the last good set: ${outcome.error}`);
  }
}

/**
 * The background lane, started by the SERVER ENTRY POINT alone.
 *
 * Unconfigured is a normal, supported state (C11): one line, no timer, no
 * request, and every surface answers `not_connected`. Configured, the first
 * poll runs at once and then every pollMs(); a poll after local midnight
 * finds the new date, so the set rolls within one poll (C13).
 */
export function startPensieve(db: DB): void {
  const cfg = immichConfig();
  const localDir = localPhotosDir();
  const gphotosUrl = googlePhotosAlbumUrl();
  if (!cfg && !localDir && !gphotosUrl) {
    console.log('Pensieve is dormant: BURROW_IMMICH_URL/KEY, BURROW_PHOTOS_DIR, and BURROW_GOOGLE_PHOTOS_ALBUM_URL are not set');
    return;
  }
  const rt = runtime(db);
  if (rt.timer) return;
  sweepOrphans(db);
  const run = () => {
    void syncPensieve(db, Date.now())
      .then((outcome) => {
        logOutcome(outcome);
        if (outcome.result === 'synced' || outcome.years !== undefined) {
          for (const fn of syncListeners) {
            try {
              fn(db);
            } catch {
              console.warn('Pensieve sync listener failed');
            }
          }
        }
      })
      .catch(() => console.error('Pensieve poll failed'));
  };
  run();
  rt.timer = setInterval(run, pollMs());
  (rt.timer as unknown as { unref?: () => void }).unref?.();
  console.log(
    cfg
      ? `Pensieve is reading the house Immich every ${Math.round(pollMs() / 1000)}s`
      : localDir
        ? `Pensieve is reading local photos in ${localDir} every ${Math.round(pollMs() / 1000)}s`
        : `Pensieve is reading Google Photos album every ${Math.round(pollMs() / 1000)}s`,
  );
}

/** Tests only: stop the lane a test started. */
export function stopPensieve(db: DB): void {
  const rt = runtime(db);
  if (rt.timer) clearInterval(rt.timer);
  rt.timer = undefined;
}
