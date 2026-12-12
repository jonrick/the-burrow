import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, type DB } from '../server/db.ts';
import { allMigrations } from '../server/modules/index.ts';
import { assetImageResponse, wallShowsPhoto } from '../server/modules/pensieve/bytes.ts';
import { buildLocalTodayPayload, localAssetId, localAssetResponse, localPhotosDir } from '../server/modules/pensieve/local.ts';
import { statusOf, syncPensieve } from '../server/modules/pensieve/sync.ts';
import { todayView } from '../server/modules/pensieve/view.ts';

// Minimal valid JPEG header + EOI bytes for magic-byte sniffing.
const MINIMAL_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);

let tmpRoot: string;
let photosDir: string;
let db: DB;

beforeEach(() => {
  delete process.env.BURROW_IMMICH_URL;
  delete process.env.BURROW_IMMICH_KEY;
  delete process.env.BURROW_PHOTOS_DIR;

  tmpRoot = mkdtempSync(join(tmpdir(), 'burrow-photos-'));
  photosDir = join(tmpRoot, 'family-photos');
  db = openDb(join(tmpRoot, 'test.sqlite'), allMigrations());
});

afterEach(() => {
  delete process.env.BURROW_PHOTOS_DIR;
  db.close();
  rmSync(tmpRoot, { recursive: true, force: true });
});

describe('pensieve local directory provider', () => {
  test('scans dated photos, falls back cleanly when none match today, and serves image bytes', async () => {
    const fs = await import('node:fs');
    fs.mkdirSync(photosDir, { recursive: true });
    writeFileSync(join(photosDir, '2024-12-11_park.jpg'), MINIMAL_JPEG);
    writeFileSync(join(photosDir, '2025-07-04_fireworks.jpg'), MINIMAL_JPEG);

    process.env.BURROW_PHOTOS_DIR = photosDir;
    expect(localPhotosDir()).toBe(photosDir);

    const payload = buildLocalTodayPayload(photosDir, '2026-12-11', 'America/Chicago');
    expect(payload.total).toBe(1);
    expect(payload.years.map((y) => y.year)).toEqual([2024]);
    expect(payload.library).toEqual([
      { year: 2025, count: 1 },
      { year: 2024, count: 1 },
    ]);

    const id = localAssetId('2024-12-11_park.jpg');
    const res = localAssetResponse(photosDir, id, { wall: true });
    expect(res).not.toBeNull();
    expect(res?.headers.get('content-type')).toBe('image/jpeg');

    const now = Date.parse('2026-12-11T18:00:00Z');
    const syncOutcome = await syncPensieve(db, now);
    expect(syncOutcome.result).toBe('synced');
    expect(statusOf(new Date(now).toISOString(), now)).toBe('ok');

    const view = todayView(db, now, null);
    expect(view.status).toBe('ok');
    expect(view.total).toBe(1);
    expect(view.years[0]?.items[0]?.id).toBe(id);

    expect(await wallShowsPhoto(db, id)).toBe(true);
    const assetRes = await assetImageResponse(db, id, 'preview', undefined, { wall: true });
    expect(assetRes.status).toBe(200);
    expect(assetRes.headers.get('content-type')).toBe('image/jpeg');
  });
});
