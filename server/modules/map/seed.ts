import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DB } from '../../db.ts';
import type { HAState } from './ha.ts';
import { ROOMS, type MapRoom } from './rooms.ts';
import { reprojectMapEntity } from './placement-migration.ts';

export type MapKind =
  | 'light'
  | 'switch'
  | 'media'
  | 'camera'
  | 'door'
  | 'motion'
  | 'temp';

export type HAAreas = Record<string, readonly string[]>;

export type MapSeedSource = {
  states: HAState[];
  areas: HAAreas;
};

export type MapSeedResult = {
  eligible: number;
  inserted: number;
  existing: number;
  placed: number;
  unsorted: number;
};

type SeedSourceOptions = {
  fromLive?: boolean;
  env?: Record<string, string | undefined>;
  fetch?: (
    input: string | URL | Request,
    init?: RequestInit,
  ) => Promise<Response>;
};

type Placement = {
  room: string;
  floor: 1 | 2;
  x: number;
  y: number;
};

const FIXTURE_STATES = join(import.meta.dir, 'fixtures', 'ha-states.json');
const FIXTURE_AREAS = join(import.meta.dir, 'fixtures', 'ha-areas.json');

const DOOR_CLASSES = new Set([
  'door',
  'garage_door',
  'opening',
  'window',
]);
const MOTION_CLASSES = new Set(['motion', 'occupancy']);

const AREA_ROOMS: Readonly<Record<string, string>> = {
  dads_room: 'dads-room',
  bedroom: 'dads-room',
  trader_jons: 'trader-jons',
  kitchen: 'kitchen',
  garage: 'garage',
  dads_office: 'dads-office',
  office: 'dads-office',
  dads_bathroom: 'dads-bath',
  dads_bath: 'dads-bath',
  dads_closet: 'dads-closet',
  family_room: 'family-room',
  hallway: 'hallway',
  bathroom: 'bathroom',
  guest_room: 'guest-room',
  lizzies_room: 'lizzies-room',
  nursery: 'lizzies-room',
  living_room: 'living',
  dining_room: 'dining',
};

const ROOM_BY_ID: ReadonlyMap<string, MapRoom> = new Map(
  ROOMS.map((room) => [room.id, room]),
);

export function deriveMapKind(state: HAState): MapKind | undefined {
  const domain = state.entity_id.split('.', 1)[0];
  const deviceClass = state.attributes.device_class;
  if (domain === 'light' || domain === 'switch' || domain === 'camera') {
    return domain;
  }
  if (domain === 'media_player') return 'media';
  if (domain === 'binary_sensor' && typeof deviceClass === 'string') {
    if (DOOR_CLASSES.has(deviceClass)) return 'door';
    if (MOTION_CLASSES.has(deviceClass)) return 'motion';
  }
  if (domain === 'sensor' && deviceClass === 'temperature') return 'temp';
  return undefined;
}

function normalizedArea(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '_')
    .replaceAll(/^_+|_+$/g, '');
}

function areaByEntity(areas: HAAreas): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const [areaName, entityIds] of Object.entries(areas)) {
    const area = normalizedArea(areaName);
    for (const entityId of entityIds) {
      if (!out.has(entityId) || out.get(entityId) === area) {
        out.set(entityId, area);
      } else {
        // Conflicting HA assignments are not a placement decision. Leave the
        // entity in the Keeper's unsorted drawer instead of guessing.
        out.set(entityId, null);
      }
    }
  }
  return out;
}

function cameraPlacement(entityId: string): Placement | undefined {
  const objectId = entityId.slice(entityId.indexOf('.') + 1);
  if (objectId === 'starter_porch' || objectId.startsWith('starter_porch_')) {
    return { room: 'porch', floor: 1, x: 52, y: 91 };
  }
  if (objectId === 'backyard' || objectId.startsWith('backyard_')) {
    return { room: 'porch', floor: 1, x: 80, y: 91 };
  }
  if (objectId === 'starter_kitchen' || objectId.startsWith('starter_kitchen_')) {
    return { room: 'kitchen', floor: 1, x: 38, y: 16 };
  }
  if (objectId.startsWith('starter_dining') || objectId.startsWith('dining')) {
    return { room: 'dining', floor: 1, x: 24, y: 32 };
  }
  if (objectId === 'starter_stairs' || objectId.startsWith('starter_stairs_')) {
    return { room: 'stairs1', floor: 1, x: 80, y: 59 };
  }
  if (objectId === 'starter_entry' || objectId.startsWith('starter_entry_')) {
    return { room: 'entry', floor: 1, x: 52, y: 80 };
  }
  if (objectId === 'starter_hallway' || objectId.startsWith('starter_hallway_')) {
    return { room: 'hallway', floor: 2, x: 52, y: 80 };
  }
  if (
    objectId === 'kids_room_1'
    || objectId.startsWith('kids_room_1_')
  ) {
    return { room: 'kids-1', floor: 2, x: 28, y: 48 };
  }
  if (objectId === 'playroom' || objectId.startsWith('playroom_') || objectId === 'study' || objectId.startsWith('study_')) {
    return { room: 'playroom', floor: 2, x: 34, y: 80 };
  }
  return undefined;
}

function stableHash(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193);
  }
  return hash >>> 0;
}

function stagger(entityId: string, axis: 'x' | 'y'): number {
  const hash = stableHash(`${axis}:${entityId}`);
  return ((hash % 601) - 300) / 100;
}

function bounded(value: number): number {
  return Number(Math.max(1, Math.min(99, value)).toFixed(2));
}

function areaPlacement(area: string | null | undefined, entityId: string): Placement | undefined {
  if (!area) return undefined;
  const roomId = Object.hasOwn(AREA_ROOMS, area)
    ? AREA_ROOMS[area]
    : undefined;
  if (!roomId) return undefined;
  const room = ROOM_BY_ID.get(roomId);
  if (!room) throw new Error(`map seed names unknown room ${roomId}`);
  return {
    room: room.id,
    floor: room.floor,
    x: bounded(room.cx + stagger(entityId, 'x')),
    y: bounded(room.cy + stagger(entityId, 'y')),
  };
}

/** The name the house itself would give this entity, friendly_name first. */
export function houseDisplayName(state: HAState): string {
  const friendlyName = state.attributes.friendly_name;
  if (typeof friendlyName === 'string' && friendlyName.trim()) {
    return friendlyName.trim();
  }
  const objectId = state.entity_id.slice(state.entity_id.indexOf('.') + 1);
  return objectId
    .split('_')
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(' ');
}

export function seedMapEntities(
  db: DB,
  states: readonly HAState[],
  areas: HAAreas,
  at = new Date(),
): MapSeedResult {
  const entityAreas = areaByEntity(areas);
  const updatedAt = at.toISOString();
  const insert = db.query(
    `INSERT INTO map_entities
       (entity_id, room, floor, x, y, kind, display_name, hidden,
        placed_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)
     ON CONFLICT(entity_id) DO NOTHING`,
  );
  const persistedPlacement = db.query<{ room: string | null }, [string]>(
    `SELECT room
       FROM map_entities
      WHERE entity_id = ?`,
  );
  const result: MapSeedResult = {
    eligible: 0,
    inserted: 0,
    existing: 0,
    placed: 0,
    unsorted: 0,
  };

  db.transaction(() => {
    for (const state of states) {
      const kind = deriveMapKind(state);
      if (!kind) continue;
      result.eligible += 1;
      const placement = kind === 'camera'
        ? cameraPlacement(state.entity_id)
          ?? areaPlacement(entityAreas.get(state.entity_id), state.entity_id)
        : areaPlacement(entityAreas.get(state.entity_id), state.entity_id);

      const changes = insert.run(
        state.entity_id,
        placement?.room ?? null,
        placement?.floor ?? null,
        placement?.x ?? null,
        placement?.y ?? null,
        kind,
        houseDisplayName(state),
        updatedAt,
      ).changes;
      if (changes > 0) result.inserted += 1;
      else result.existing += 1;

      const persisted = persistedPlacement.get(state.entity_id);
      if (!persisted) {
        throw new Error(`map seed could not read persisted entity ${state.entity_id}`);
      }
      if (persisted.room === null) result.unsorted += 1;
      else result.placed += 1;
    }
  })();

  return result;
}

function statesFrom(value: unknown, source: string): HAState[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${source} returned no Home Assistant states`);
  }
  for (const candidate of value) {
    if (
      !candidate
      || typeof candidate !== 'object'
      || typeof candidate.entity_id !== 'string'
      || typeof candidate.state !== 'string'
      || !candidate.attributes
      || typeof candidate.attributes !== 'object'
      || Array.isArray(candidate.attributes)
    ) {
      throw new Error(`${source} returned a malformed Home Assistant state`);
    }
  }
  return value as HAState[];
}

/** The curated area→entity map every seed and refresh places against. */
export function mapSeedAreas(): HAAreas {
  return fixtureAreas();
}

function fixtureAreas(): HAAreas {
  const parsed = JSON.parse(readFileSync(FIXTURE_AREAS, 'utf8')) as {
    areas?: unknown;
  };
  if (
    !parsed.areas
    || typeof parsed.areas !== 'object'
    || Array.isArray(parsed.areas)
    || Object.keys(parsed.areas).length === 0
  ) {
    throw new Error('map area fixture has no areas');
  }
  for (const entityIds of Object.values(parsed.areas)) {
    if (
      !Array.isArray(entityIds)
      || entityIds.some((entityId) => typeof entityId !== 'string')
    ) {
      throw new Error('map area fixture is malformed');
    }
  }
  return parsed.areas as HAAreas;
}

function fixtureStates(): HAState[] {
  return statesFrom(
    JSON.parse(readFileSync(FIXTURE_STATES, 'utf8')),
    'map state fixture',
  );
}

function isHAAreas(value: unknown): value is HAAreas {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return false;
  return entries.every(
    ([, entityIds]) =>
      Array.isArray(entityIds)
      && entityIds.every((entityId) => typeof entityId === 'string'),
  );
}

/** Query Home Assistant's template endpoint for live area→entity memberships. */
async function fetchLiveAreas(
  base: URL,
  token: string,
  fetchImpl: NonNullable<SeedSourceOptions['fetch']> = fetch,
): Promise<HAAreas | null> {
  try {
    const response = await fetchImpl(new URL('/api/template', base.origin), {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        template:
          '{% set ns = namespace(d={}) %}{% for a in areas() %}{% set ns.d = dict(ns.d, **{a: area_entities(a)}) %}{% endfor %}{{ ns.d | to_json }}',
      }),
      redirect: 'error',
    });
    if (!response.ok) return null;
    const parsed = JSON.parse(await response.text()) as unknown;
    return isHAAreas(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Fetch live Home Assistant area memberships when configured, falling back to fixtures. */
export async function liveMapSeedAreas(
  env: Record<string, string | undefined> = process.env,
  fetchImpl?: SeedSourceOptions['fetch'],
): Promise<HAAreas> {
  const baseUrl = env.BURROW_HASS_URL;
  const token = env.BURROW_HASS_TOKEN;
  if (baseUrl && token) {
    try {
      const base = new URL(baseUrl);
      if (
        (base.protocol === 'http:' || base.protocol === 'https:')
        && !base.username
        && !base.password
      ) {
        const live = await fetchLiveAreas(base, token, fetchImpl);
        if (live) return live;
      }
    } catch {
      // Fall back to fixture areas below.
    }
  }
  return fixtureAreas();
}

export async function loadMapSeedSource(
  options: SeedSourceOptions = {},
): Promise<MapSeedSource> {
  if (!options.fromLive) {
    return { states: fixtureStates(), areas: fixtureAreas() };
  }

  const env = options.env ?? process.env;
  const baseUrl = env.BURROW_HASS_URL;
  const token = env.BURROW_HASS_TOKEN;
  if (!baseUrl || !token) {
    throw new Error('Home Assistant configuration is incomplete');
  }
  const base = new URL(baseUrl);
  if (base.protocol !== 'http:' && base.protocol !== 'https:') {
    throw new Error('Home Assistant URL must use http or https');
  }
  if (base.username || base.password) {
    throw new Error('Home Assistant URL must not contain credentials');
  }
  const fetchImpl = options.fetch ?? fetch;
  const response = await fetchImpl(
    new URL('/api/states', base.origin),
    {
      headers: { authorization: `Bearer ${token}` },
      redirect: 'error',
    },
  );
  if (!response.ok) {
    throw new Error(`Home Assistant states request failed (${response.status})`);
  }
  const states = statesFrom(await response.json(), 'Home Assistant');
  const areas = (await fetchLiveAreas(base, token, fetchImpl)) ?? fixtureAreas();
  return { states, areas };
}

async function runCli(): Promise<void> {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => arg !== '--from-live');
  if (unknown.length) {
    throw new Error('usage: bun server/modules/map/seed.ts [--from-live]');
  }
  const source = await loadMapSeedSource({
    fromLive: args.includes('--from-live'),
  });
  const [{ defaultDbPath, openDb }, { allMigrations }] = await Promise.all([
    import('../../db.ts'),
    import('../index.ts'),
  ]);
  const db = openDb(defaultDbPath(), allMigrations());
  try {
    const result = seedMapEntities(db, source.states, source.areas);
    console.log(
      `Map seed: ${result.inserted} added, ${result.existing} kept, `
      + `${result.placed} placed, ${result.unsorted} unsorted.`,
    );
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  await runCli().catch((error) => {
    console.error(error instanceof Error ? error.message : 'map seed failed');
    process.exitCode = 1;
  });
}
