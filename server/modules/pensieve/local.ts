/**
 * Local directory photo/video provider for Pensieve (`BURROW_PHOTOS_DIR`).
 *
 * Scans a local folder on disk for photos and videos without requiring Immich.
 * Each file gets a deterministic UUID derived from its relative path so every
 * existing Pensieve route and wall contract works unchanged.
 */

import { existsSync, openSync, readdirSync, readFileSync, readSync, closeSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { dayOf, tz } from '../calendar/time.ts';
import { imageType } from './cache.ts';
import { rankYear, type StoredItem } from './items.ts';
import type { LibraryYear, StoredYear, TodayPayload } from './sync.ts';

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v']);

export type LocalEntry = {
  id: string;
  absPath: string;
  relPath: string;
  kind: 'image' | 'video';
  day: string;
  year: number;
  takenAt: string;
  item: StoredItem;
};

export function localPhotosDir(): string | null {
  const raw = process.env.BURROW_PHOTOS_DIR?.trim();
  return raw ? resolve(raw) : null;
}

/** Deterministic UUIDv4-shaped ID from a relative path so `uuid()` accepts it. */
export function localAssetId(relPath: string): string {
  const hex = new Bun.CryptoHasher('sha256').update(relPath.replace(/\\/g, '/')).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function parseDateFromName(name: string): { day: string; takenAt: string } | null {
  const m = /(?:^|[^\d])(19\d{2}|20\d{2})[-_]?([01]\d)[-_]?([0-3]\d)(?:[^\d]|$)/.exec(name);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  const isoDay = `${m[1]}-${m[2]}-${m[3]}`;
  return { day: isoDay, takenAt: `${isoDay}T12:00:00.000Z` };
}

function sniffLocalImageType(bytes: Uint8Array): string | null {
  const base = imageType(bytes);
  if (base) return base;
  if (bytes.length >= 6) {
    const hdr = String.fromCharCode(...bytes.subarray(0, 6));
    if (hdr === 'GIF87a' || hdr === 'GIF89a') return 'image/gif';
  }
  return null;
}

function sniffLocalVideoType(absPath: string, ext: string): string | null {
  let fd: number | null = null;
  try {
    fd = openSync(absPath, 'r');
    const buf = new Uint8Array(12);
    const n = readSync(fd, buf, 0, 12, 0);
    if (n >= 8 && String.fromCharCode(...buf.subarray(4, 8)) === 'ftyp') {
      return ext === '.mov' ? 'video/quicktime' : 'video/mp4';
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

function walkDir(root: string, current: string, out: LocalEntry[], zone: string): void {
  let entries;
  try {
    entries = readdirSync(current, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const absPath = join(current, entry.name);
    if (entry.isDirectory()) {
      walkDir(root, absPath, out, zone);
      continue;
    }
    if (!entry.isFile()) continue;
    const ext = extname(entry.name).toLowerCase();
    const kind = IMAGE_EXTS.has(ext) ? 'image' : VIDEO_EXTS.has(ext) ? 'video' : null;
    if (!kind) continue;

    let mtimeMs = Date.now();
    try {
      mtimeMs = statSync(absPath).mtimeMs;
    } catch {
      continue;
    }
    const relPath = relative(root, absPath).replace(/\\/g, '/');
    const parsed = parseDateFromName(relPath);
    const day = parsed?.day ?? dayOf(mtimeMs, zone);
    const takenAt = parsed?.takenAt ?? new Date(mtimeMs).toISOString();
    const year = Number(day.slice(0, 4));
    const id = localAssetId(relPath);

    out.push({
      id,
      absPath,
      relPath,
      kind,
      day,
      year,
      takenAt,
      item: {
        id,
        kind,
        year,
        takenAt,
        people: [],
        place: null,
        durationSec: null,
        w: 1600,
        h: 1200,
      },
    });
  }
}

export function scanLocalPhotos(dir: string, zone = tz()): LocalEntry[] {
  if (!existsSync(dir)) return [];
  const out: LocalEntry[] = [];
  walkDir(dir, dir, out, zone);
  out.sort((a, b) => b.takenAt.localeCompare(a.takenAt) || a.relPath.localeCompare(b.relPath));
  return out;
}

function buildYears(entries: readonly LocalEntry[]): StoredYear[] {
  const byYear = new Map<number, StoredItem[]>();
  for (const entry of entries) {
    let list = byYear.get(entry.year);
    if (!list) {
      list = [];
      byYear.set(entry.year, list);
    }
    list.push(entry.item);
  }
  return [...byYear.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, items]) => ({
      year,
      count: items.length,
      videos: items.filter((i) => i.kind === 'video').length,
      items: rankYear(items),
    }));
}

export function buildLocalTodayPayload(dir: string, todayDay: string, zone = tz()): TodayPayload {
  const all = scanLocalPhotos(dir, zone);
  const thisYear = Number(todayDay.slice(0, 4));
  const mmdd = todayDay.slice(4);

  const onThisDay = all.filter((e) => e.year < thisYear && e.day.slice(4) === mmdd);
  const chosen = onThisDay.length > 0 ? onThisDay : all;
  const years = buildYears(chosen);

  const libCounts = new Map<number, number>();
  for (const entry of all) {
    if (entry.year > 1900 && entry.year <= thisYear) {
      libCounts.set(entry.year, (libCounts.get(entry.year) ?? 0) + 1);
    }
  }
  const library: LibraryYear[] = [...libCounts.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, count]) => ({ year, count }));

  return {
    total: years.reduce((sum, y) => sum + y.count, 0),
    years,
    library,
  };
}

export function localYearItems(dir: string, year: number, zone = tz()): StoredItem[] {
  return scanLocalPhotos(dir, zone)
    .filter((e) => e.year === year)
    .map((e) => e.item);
}

export function localDayItems(dir: string, year: number, day: string, zone = tz()): StoredItem[] {
  const mmdd = day.slice(4);
  const all = scanLocalPhotos(dir, zone).filter((e) => e.year === year);
  const exact = all.filter((e) => e.day.slice(4) === mmdd);
  return (exact.length > 0 ? exact : all).map((e) => e.item);
}

export function findLocalEntry(dir: string, id: string, zone = tz()): LocalEntry | null {
  return scanLocalPhotos(dir, zone).find((e) => e.id === id) ?? null;
}

export function localAssetResponse(
  dir: string,
  id: string,
  opts: { wall?: boolean } = {},
): Response | null {
  const entry = findLocalEntry(dir, id);
  if (!entry || entry.kind !== 'image') return null;
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(entry.absPath));
  } catch {
    return null;
  }
  const type = sniffLocalImageType(bytes);
  if (!type) return null;
  const maxAge = opts.wall ? 300 : 86400;
  return new Response(bytes as unknown as BodyInit, {
    headers: {
      'content-type': type,
      'content-length': String(bytes.byteLength),
      'cache-control': `private, max-age=${maxAge}`,
      'x-content-type-options': 'nosniff',
    },
  });
}

export function localVideoResponse(dir: string, id: string, req: Request): Response | null {
  const entry = findLocalEntry(dir, id);
  if (!entry || entry.kind !== 'video') return null;
  const ext = extname(entry.absPath).toLowerCase();
  const type = sniffLocalVideoType(entry.absPath, ext);
  if (!type) return null;

  let size: number;
  try {
    size = statSync(entry.absPath).size;
  } catch {
    return null;
  }

  const rangeHeader = req.headers.get('range');
  const rangeMatch = rangeHeader ? /^bytes=(\d+)-(\d*)$/.exec(rangeHeader.trim()) : null;
  const file = Bun.file(entry.absPath);

  if (rangeMatch) {
    const start = Number(rangeMatch[1]);
    const end = rangeMatch[2] ? Math.min(size - 1, Number(rangeMatch[2])) : size - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
      return new Response(null, {
        status: 416,
        headers: { 'content-range': `bytes */${size}` },
      });
    }
    return new Response(file.slice(start, end + 1), {
      status: 206,
      headers: {
        'content-type': type,
        'content-length': String(end - start + 1),
        'content-range': `bytes ${start}-${end}/${size}`,
        'accept-ranges': 'bytes',
        'cache-control': 'private, max-age=3600',
        'x-content-type-options': 'nosniff',
      },
    });
  }

  return new Response(file, {
    status: 200,
    headers: {
      'content-type': type,
      'content-length': String(size),
      'accept-ranges': 'bytes',
      'cache-control': 'private, max-age=3600',
      'x-content-type-options': 'nosniff',
    },
  });
}
