/**
 * Google Photos Shared Album provider for Pensieve (`BURROW_GOOGLE_PHOTOS_ALBUM_URL`).
 *
 * Fetches a public/shared Google Photos album page (`https://photos.app.goo.gl/...`
 * or `https://photos.google.com/share/...`), extracts photo URLs and timestamps
 * without requiring API keys or OAuth, and serves proxied/cached image bytes
 * through the standard Pensieve UUID routes.
 */

import { dayOf, tz } from '../calendar/time.ts';
import { cacheKey, cacheRead, cacheWrite, imageType } from './cache.ts';
import { type StoredItem } from './items.ts';
import { localAssetId } from './local.ts';
import type { LibraryYear, StoredYear, TodayPayload } from './sync.ts';
import type { DB } from '../../db.ts';

export type GooglePhotoEntry = {
  id: string;
  baseUrl: string;
  day: string;
  year: number;
  takenAt: string;
  item: StoredItem;
};

type CachedAlbum = {
  url: string;
  fetchedAt: number;
  entries: GooglePhotoEntry[];
  byId: Map<string, GooglePhotoEntry>;
};

const ALBUM_CACHE_MS = 10 * 60 * 1000;
let albumCache: CachedAlbum | null = null;

export function googlePhotosAlbumUrl(): string | null {
  const raw = process.env.BURROW_GOOGLE_PHOTOS_ALBUM_URL?.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

/**
 * Extract photo base URLs and optional timestamps from Google Photos shared
 * album HTML (`AF_initDataCallback` payload or embedded `lh3.googleusercontent.com` URLs).
 */
export function parseGooglePhotosHtml(html: string, zone = tz()): GooglePhotoEntry[] {
  const seen = new Set<string>();
  const entries: GooglePhotoEntry[] = [];

  // Match Google Photos image base URLs (e.g. https://lh3.googleusercontent.com/pw/...)
  // followed optionally by dimensions and a 13-digit millisecond timestamp in the JSON array.
  const urlRe = /"(https:\/\/lh3\.googleusercontent\.com\/(?:pw\/)?[A-Za-z0-9_-]{20,})"(?:,\s*\d+,\s*\d+(?:,\s*null)*,\s*(\d{13}))?/g;
  let match: RegExpExecArray | null;
  while ((match = urlRe.exec(html)) !== null) {
    const baseUrl = match[1]!;
    if (seen.has(baseUrl)) continue;
    // Skip tiny UI/avatar/icon URLs that lack /pw/ or are clearly non-photo
    if (!baseUrl.includes('/pw/') && baseUrl.length < 60) continue;
    seen.add(baseUrl);

    const ms = match[2] ? Number(match[2]) : Date.now();
    const d = Number.isFinite(ms) && ms > 946684800000 ? new Date(ms) : new Date();
    const takenAt = d.toISOString();
    const day = dayOf(d.getTime(), zone);
    const year = Number(day.slice(0, 4));
    const id = localAssetId(`gphotos:${baseUrl}`);

    entries.push({
      id,
      baseUrl,
      day,
      year,
      takenAt,
      item: {
        id,
        year,
        takenAt,
        place: null,
        kind: 'image',
        durationSec: null,
        w: 1600,
        h: 1200,
        people: [],
      },
    });
  }

  return entries;
}

export async function fetchGooglePhotosAlbum(
  albumUrl: string,
  signal?: AbortSignal,
): Promise<GooglePhotoEntry[]> {
  if (
    albumCache &&
    albumCache.url === albumUrl &&
    Date.now() - albumCache.fetchedAt < ALBUM_CACHE_MS
  ) {
    return albumCache.entries;
  }

  const res = await fetch(albumUrl, {
    redirect: 'follow',
    signal,
    headers: {
      'user-agent': 'Mozilla/5.0 (compatible; TheBurrow/1.0)',
      accept: 'text/html,application/xhtml+xml',
    },
  });
  if (!res.ok) {
    throw new Error(`Google Photos album returned HTTP ${res.status}`);
  }
  const html = await res.text();
  const entries = parseGooglePhotosHtml(html);
  const byId = new Map(entries.map((e) => [e.id, e]));
  albumCache = { url: albumUrl, fetchedAt: Date.now(), entries, byId };
  return entries;
}

export function findGooglePhotoEntry(id: string): GooglePhotoEntry | null {
  return albumCache?.byId.get(id) ?? null;
}

export async function buildGooglePhotosTodayPayload(
  albumUrl: string,
  day: string,
  signal?: AbortSignal,
): Promise<TodayPayload> {
  const entries = await fetchGooglePhotosAlbum(albumUrl, signal);
  const thisYear = Number(day.slice(0, 4));
  const mmdd = day.slice(5, 10);

  const byYear = new Map<number, GooglePhotoEntry[]>();
  const libraryCounts = new Map<number, number>();
  for (const e of entries) {
    libraryCounts.set(e.year, (libraryCounts.get(e.year) ?? 0) + 1);
    if (e.day.slice(5, 10) === mmdd && e.year < thisYear) {
      const list = byYear.get(e.year) ?? [];
      list.push(e);
      byYear.set(e.year, list);
    }
  }

  // If no photos match today's exact month-day, surface the album photos so the wall stays populated.
  if (byYear.size === 0 && entries.length > 0) {
    for (const e of entries) {
      const list = byYear.get(e.year) ?? [];
      list.push(e);
      byYear.set(e.year, list);
    }
  }

  const seededShuffle = <T,>(arr: readonly T[], seedStr: string): T[] => {
    const out = [...arr];
    let h = 2166136261;
    for (let i = 0; i < seedStr.length; i++) {
      h ^= seedStr.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    for (let i = out.length - 1; i > 0; i--) {
      h ^= h << 13; h ^= h >>> 17; h ^= h << 5;
      const j = (h >>> 0) % (i + 1);
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  };

  const years: StoredYear[] = [...byYear.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, list]) => ({
      year,
      count: list.length,
      videos: 0,
      items: seededShuffle(list.map((e) => e.item), `${day}:${year}`).slice(0, 24),
    }));

  const library: LibraryYear[] = [...libraryCounts.entries()]
    .map(([year, count]) => ({ year, count }))
    .sort((a, b) => b.year - a.year);

  return {
    total: years.reduce((sum, y) => sum + y.count, 0),
    years,
    library,
  };
}

export async function googlePhotoAssetResponse(
  db: DB,
  albumUrl: string,
  id: string,
  size: 'thumbnail' | 'preview',
  signal?: AbortSignal,
): Promise<Response | null> {
  let entry = findGooglePhotoEntry(id);
  if (!entry) {
    await fetchGooglePhotosAlbum(albumUrl, signal);
    entry = findGooglePhotoEntry(id);
  }
  if (!entry) return null;

  const key = cacheKey(size === 'thumbnail' ? 'thumb' : 'preview', id);
  const hit = cacheRead(db, key);
  if (hit) {
    return new Response(hit.bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        'content-type': hit.type,
        'cache-control': 'private, max-age=86400',
        'x-content-type-options': 'nosniff',
      },
    });
  }

  const suffix = size === 'thumbnail' ? '=w480-h480-c' : '=w1600-h1200';
  const res = await fetch(`${entry.baseUrl}${suffix}`, { signal });
  if (!res.ok) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  const type = imageType(bytes);
  if (!type) return null;
  cacheWrite(db, key, bytes, type);
  return new Response(bytes as unknown as BodyInit, {
    status: 200,
    headers: {
      'content-type': type,
      'cache-control': 'private, max-age=86400',
      'x-content-type-options': 'nosniff',
    },
  });
}
