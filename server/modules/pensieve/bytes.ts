/**
 * Pictures, faces and video, proxied from the house Immich (C21-C24).
 *
 * The browser only ever sees Burrow URLs; the key stays on the server. Every
 * byte route takes exactly a UUID, and an asset streams only after Immich's
 * own asset info says it is not archived, not trashed and in the timeline.
 * That answer is remembered for five minutes per asset, so a page of
 * thumbnails is not a page of extra round trips; when Immich cannot be
 * reached, the last answer stands, so a stale set keeps its pictures, and an
 * asset with no answer at all shows nothing. An asset Immich hides has its
 * cached files removed the moment that is seen.
 *
 * The kitchen wall's login-free route is stricter on three points (`wall`):
 * a video's poster frame is never served as a photo; a browser may keep the
 * bytes only for what is left of the answer they came with, five minutes at
 * most, so its copy lapses when the answer does and the network, day and
 * visibility checks are made again; and when Immich cannot be reached the last
 * answer stands for one hour from when Immich gave it and no longer, after
 * which the photo is withheld until Immich answers again.
 */

import type { DB } from '../../db.ts';
import { notFound } from '../../lib/http.ts';
import { cacheForget, cacheKey, cacheRead, cacheWrite, imageType } from './cache.ts';
import { assetImage, assetInfo, immichConfig, personFace, videoPlayback, type ImmichConfig } from './immich.ts';
import { uuid, visible } from './items.ts';
import { findLocalEntry, localAssetResponse, localPhotosDir, localVideoResponse } from './local.ts';
import { findGooglePhotoEntry, googlePhotoAssetResponse, googlePhotosAlbumUrl } from './google-photos.ts';
import { knownPerson } from './view.ts';

export const VERDICT_MS = 5 * 60 * 1000;
/** On the wall's login-free route, how long the last answer stands, from when Immich gave it, while Immich cannot be asked. */
export const WALL_VERDICT_GRACE_MS = 60 * 60 * 1000;
/** How long a browser may keep a photo for the signed-in family: a day. On the wall it is what is left of the answer (`leftMs`). */
const FAMILY_MAX_AGE_S = 86400;
const MAX_VERDICTS = 5000;

type Verdict = { show: boolean; video: boolean; at: number };
/** An answer as it is used now: `leftMs` is how much longer it stands before Immich must be asked again or it lapses. */
type StandingVerdict = Verdict & { leftMs: number };
const verdicts = new WeakMap<DB, Map<string, Verdict>>();

function verdictMap(db: DB): Map<string, Verdict> {
  let map = verdicts.get(db);
  if (!map) { map = new Map(); verdicts.set(db, map); }
  return map;
}

/** Tests only: forget every remembered answer, as if five minutes had passed. */
export function forgetVerdicts(db: DB): void {
  verdicts.delete(db);
}

/** `graceMs`: when Immich cannot be asked, how long the last answer stands from when Immich gave it; without it, it stands. */
async function verdictFor(db: DB, cfg: ImmichConfig, id: string, signal?: AbortSignal, graceMs?: number): Promise<StandingVerdict | null> {
  const map = verdictMap(db);
  const known = map.get(id);
  const now = Date.now();
  if (known && now - known.at < VERDICT_MS) return { ...known, leftMs: known.at + VERDICT_MS - now };
  let info: unknown;
  try {
    info = await assetInfo(cfg, id, signal);
  } catch {
    if (!known) return null;
    if (graceMs === undefined) return { ...known, leftMs: VERDICT_MS };
    const left = known.at + graceMs - now;
    return left > 0 ? { ...known, leftMs: Math.min(VERDICT_MS, left) } : null;
  }
  const asset = info as { id?: unknown; type?: unknown } | null;
  const fresh: Verdict = {
    show: !!asset && uuid(asset.id) === id && visible(asset),
    video: asset?.type === 'VIDEO',
    at: now,
  };
  if (map.size >= MAX_VERDICTS) map.clear();
  map.set(id, fresh);
  if (!fresh.show) cacheForget(db, id);
  return { ...fresh, leftMs: VERDICT_MS };
}

function imageHeaders(type: string, length: number, maxAge: number): Record<string, string> {
  return {
    'content-type': type,
    'content-length': String(length),
    'cache-control': `private, max-age=${maxAge}`,
    'x-content-type-options': 'nosniff',
  };
}

function imageOut(bytes: Uint8Array, type: string, maxAge = FAMILY_MAX_AGE_S): Response {
  return new Response(bytes as unknown as BodyInit, { headers: imageHeaders(type, bytes.byteLength, maxAge) });
}

/**
 * A visible asset's thumbnail or preview, from the cache or from Immich.
 * `wall` applies the kitchen wall's login-free rules (the three at the top
 * of this file): photos only, five minutes in a browser, and a last answer
 * that stands one hour when Immich cannot be reached.
 */
export async function assetImageResponse(
  db: DB, rawId: unknown, size: 'thumbnail' | 'preview', signal?: AbortSignal, opts: { wall?: boolean } = {},
): Promise<Response> {
  const id = uuid(rawId);
  const cfg = immichConfig();
  const localDir = !cfg ? localPhotosDir() : null;
  if (id && localDir) {
    const localRes = localAssetResponse(localDir, id, opts);
    if (localRes) return localRes;
    throw notFound('no such photo');
  }
  const gphotosUrl = !cfg ? googlePhotosAlbumUrl() : null;
  if (id && gphotosUrl) {
    const gRes = await googlePhotoAssetResponse(db, gphotosUrl, id, size, signal);
    if (gRes) return gRes;
    throw notFound('no such photo');
  }
  if (!id || !cfg) throw notFound('no such photo');
  const verdict = await verdictFor(db, cfg, id, signal, opts.wall ? WALL_VERDICT_GRACE_MS : undefined);
  if (!verdict?.show || (opts.wall && verdict.video)) throw notFound('no such photo');
  const maxAge = opts.wall ? Math.max(0, Math.floor(verdict.leftMs / 1000)) : FAMILY_MAX_AGE_S;
  const key = cacheKey(size === 'thumbnail' ? 'thumb' : 'preview', id);
  const hit = cacheRead(db, key);
  if (hit) return imageOut(hit.bytes, hit.type, maxAge);
  let bytes: Uint8Array | null = null;
  try {
    bytes = await assetImage(cfg, id, size, signal);
  } catch {
    bytes = null;
  }
  const type = bytes ? imageType(bytes) : null;
  if (!bytes || !type) throw notFound('no such photo');
  cacheWrite(db, key, bytes, type);
  return imageOut(bytes, type, maxAge);
}

/**
 * Whether the wall's login-free route may show this asset as a photo now, by
 * the same answer its preview stands on: visible, not a video, and a last
 * answer no older than the hour's grace while Immich cannot be asked. The
 * motion read (`motion.ts`) serves a Live Photo's clip only while this holds.
 */
export async function wallShowsPhoto(db: DB, id: string, signal?: AbortSignal): Promise<boolean> {
  const cfg = immichConfig();
  if (!cfg) {
    const localDir = localPhotosDir();
    if (localDir) {
      const entry = findLocalEntry(localDir, id);
      return !!entry && entry.kind === 'image';
    }
    const gphotosUrl = googlePhotosAlbumUrl();
    if (gphotosUrl) {
      return !!findGooglePhotoEntry(id);
    }
    return false;
  }
  const verdict = await verdictFor(db, cfg, id, signal, WALL_VERDICT_GRACE_MS);
  return !!verdict?.show && !verdict.video;
}

/** A named, unhidden person's face. */
export async function faceResponse(db: DB, rawId: unknown, signal?: AbortSignal): Promise<Response> {
  const person = knownPerson(db, rawId, null);
  const cfg = immichConfig();
  if (!person || !cfg) throw notFound('no such person');
  const key = cacheKey('face', person.id);
  const hit = cacheRead(db, key);
  if (hit) return imageOut(hit.bytes, hit.type);
  let bytes: Uint8Array | null = null;
  try {
    bytes = await personFace(cfg, person.id, signal);
  } catch {
    bytes = null;
  }
  const type = bytes ? imageType(bytes) : null;
  if (!bytes || !type) throw notFound('no such person');
  cacheWrite(db, key, bytes, type);
  return imageOut(bytes, type);
}

/** One plain byte range, the only kind a video element asks for. */
function rangeOf(value: string | null): string | null {
  return value && /^bytes=(\d+-\d*|-\d+)$/.test(value.trim()) ? value.trim() : null;
}

/**
 * A visible video, streamed from Immich with the caller's Range forwarded,
 * so the answer is Immich's own 206 with Content-Range and Accept-Ranges
 * (C23). Videos are never cached on disk.
 */
export async function videoResponse(db: DB, rawId: unknown, req: Request): Promise<Response> {
  const id = uuid(rawId);
  const cfg = immichConfig();
  const localDir = !cfg ? localPhotosDir() : null;
  if (id && localDir) {
    const localRes = localVideoResponse(localDir, id, req);
    if (localRes) return localRes;
    throw notFound('no such video');
  }
  if (!id || !cfg) throw notFound('no such video');
  const verdict = await verdictFor(db, cfg, id, req.signal);
  if (!verdict?.show || !verdict.video) throw notFound('no such video');
  let upstream: Response;
  try {
    upstream = await videoPlayback(cfg, id, rangeOf(req.headers.get('range')), req.signal);
  } catch {
    throw notFound('no such video');
  }
  if (upstream.status !== 200 && upstream.status !== 206 && upstream.status !== 416) {
    await upstream.body?.cancel().catch(() => {});
    throw notFound('no such video');
  }
  const type = upstream.headers.get('content-type') ?? '';
  const headers: Record<string, string> = {
    'content-type': /^video\/[a-z0-9.+-]+$/i.test(type) ? type : 'application/octet-stream',
    'accept-ranges': upstream.headers.get('accept-ranges') ?? 'bytes',
    'cache-control': 'private, max-age=3600',
    'x-content-type-options': 'nosniff',
  };
  for (const name of ['content-length', 'content-range']) {
    const value = upstream.headers.get(name);
    if (value) headers[name] = value;
  }
  return new Response(upstream.status === 416 ? null : upstream.body, { status: upstream.status, headers });
}
