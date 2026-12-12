import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { audit } from '../../audit.ts';
import { agentPerson, isAdmin } from '../../actor.ts';
import type { Actor } from '../../auth.ts';
import type { DB } from '../../db.ts';
import { badRequest, forbidden, json, notFound } from '../../lib/http.ts';
import { now } from '../../lib/ids.ts';
import { inNets, wallNets } from '../../lib/nets.ts';
import { exactKeys, fileText, jsonArray, validIso } from '../../lib/restore.ts';
import type {
  BurrowModule,
  Ctx,
  ExportFile,
  PanelApiCtx,
  ViewCtx,
} from '../../module.ts';
import {
  configureHomeAssistant,
  type HomeAssistantClient,
  type HACommandRefusal,
  type HACommandResult,
  type HAState,
} from '../../ha.ts';
import {
  currentMapHomeAssistant as currentHomeAssistant,
  demoMapEntities,
  demoMapSpells,
  isMapDemo,
  sharedMapHomeAssistant as homeAssistant,
} from '../../demo/index.ts';
import { ROOM_ART } from './roomart.ts';
import {
  MAP_LAYOUT_VERSION,
  MAP_LAYOUT_VERSION_V1,
  MAP_LAYOUT_VERSION_V2,
  migrateMapPlacements,
  migrateRoomierMapPlacements,
  migrateSameWallsMapPlacements,
  migrateWallExpansionPlacements,
  reprojectMapEntity,
  reprojectV1MapEntity,
  reprojectV2MapEntity,
} from './placement-migration.ts';
import { firstPanelAnswer, withLaneFields } from '../../lib/lane-seams.ts';
import * as timerStart from './timer-start.ts';
import * as weather from './weather.ts';
import { houseControlRoutes } from './controls.ts';
import { dinnerControl, dinnerRoute, isDinnerScript } from './dinner.ts';
import { sonosMembers } from './music.ts';
import {
  authorizeDeviceCommand,
  authorizeUnknownDeviceCommand,
  type DeviceControlIdentity,
} from './ownership.ts';
import { roomsWithSomeone } from './presence.ts';
import { AREAS, ROOMS } from './rooms.ts';
import {
  houseDisplayName,
  liveMapSeedAreas,
  mapSeedAreas,
  seedMapEntities,
} from './seed.ts';

const FLOORS = ([1, 2] as const).map((floor) => ({
  floor,
  rooms: ROOMS.filter((room) => room.floor === floor).map(
    ({ floor: _floor, ...room }) => room,
  ),
})).filter((f) => f.rooms.length > 0);

const MOTION_RECENT_MS = 30_000;
const DOG_RESTING_MS = 20 * 60 * 1_000;
export const DOG_SENSOR_ROOMS = {
  dining: 'dining',
  dining2: 'dining',
  front_door: 'living',
  backyard: null,
  hallway_1: 'hallway',
  hallway_2: 'hallway',
  lizzies_room: 'lizzies-room',
  guest_room: 'guest-room',
  kitchen: 'kitchen',
  family_room: 'family-room',
  dads_office: 'dads-office',
} as const satisfies Record<string, string | null>;
const PANEL_ACTOR = {
  kind: 'agent',
  id: 'panel',
  name: 'Kitchen panel',
  scopes: [],
} as const satisfies Actor;

type MapKind = 'light' | 'switch' | 'media' | 'camera' | 'door' | 'motion' | 'temp';
type MapEntityRow = {
  entity_id: string;
  room: string | null;
  floor: number | null;
  x: number | null;
  y: number | null;
  kind: MapKind;
  display_name: string;
  hidden: number;
  placed_by: string | null;
  updated_at: string;
  hero: number;
  room_x: number | null;
  room_y: number | null;
  named_by: string | null;
  drive_by: 'adults' | 'all';
};
type MapMappingEntity = Omit<MapEntityRow, 'hidden'> & { hidden: boolean };
type MapDevice = ReturnType<typeof mapDevice>;
type MapCommandResult =
  | { ok: true; entity?: MapDevice }
  | HACommandRefusal;
type MapRefreshReport = {
  inserted: number;
  existing: number;
  renamed: number;
  missing: string[];
};
type MapSpellDomain = 'scene' | 'script' | 'automation';
type MapSpellVerb = 'scene.turn_on' | 'script.turn_on' | 'automation.trigger';
type MapSpellRow = {
  id: number;
  entity_id: string;
  display_name: string;
  glyph: string;
  sort: number;
  cast_by: 'adults' | 'all';
  zone: string | null;
};
type MapSpellCandidate = {
  entity_id: string;
  display_name: string;
  domain: MapSpellDomain;
};
type MapDogSightingRow = {
  room: string;
  at: string;
};
type MapMappingChange = Partial<
  Pick<
    MapMappingEntity,
    | 'room'
    | 'floor'
    | 'x'
    | 'y'
    | 'hidden'
    | 'display_name'
    | 'hero'
    | 'room_x'
    | 'room_y'
    | 'drive_by'
  >
>;

// `server/ha.ts` owns the shared Home Assistant instance.
export { configureHomeAssistant as configureMapHomeAssistant };

function warmHomeAssistant(): void {
  void homeAssistant().catch(() => {
    // The synchronous panel payload remains available while HA reconnects.
  });
}

function mine(ctx: Ctx): string {
  if (ctx.actor.kind === 'user') return ctx.actor.user.id;
  // ISC-532. This took `?user=` at face value. The `isAdmin` calls elsewhere in
  // this module are a separate Keeper-controls FLAG on the payload, never a
  // widening of WHOSE state is read — so there is nothing here for the agent
  // lane to mirror, and a bound token acts strictly as its own person.
  return agentPerson(ctx.db, ctx.actor, ctx.url.searchParams.get('user'));
}

function mapEntities(db: DB, visibleOnly = false): MapEntityRow[] {
  const rows = db
    .query<MapEntityRow, []>(
      `SELECT entity_id, room, floor, x, y, kind, display_name,
              hidden, placed_by, updated_at, hero, room_x, room_y, named_by,
              drive_by
         FROM map_entities
        ${visibleOnly
          ? 'WHERE hidden = 0 AND room IS NOT NULL AND floor IS NOT NULL AND x IS NOT NULL AND y IS NOT NULL'
          : ''}
        ORDER BY floor, room, display_name, entity_id`,
    )
    .all();
  if (rows.length === 0 && isMapDemo()) {
    const anyRow = db.query<{ one: number }, []>('SELECT 1 AS one FROM map_entities LIMIT 1').get();
    if (!anyRow) return demoMapEntities(visibleOnly) as MapEntityRow[];
  }
  return rows;
}

const SPELL_ENTITY_ID = /^(scene|script|automation)\.[a-z0-9_]+$/;

// The closed registry of zones a spell may claim, in the order the strip
// groups them: areas first, then rooms by floor then label. The whole house
// is not a zone — it is the absence of one (zone NULL), pinned above these.
export const SPELL_ZONES: readonly { id: string; label: string; kind: 'area' | 'room' }[] = [
  ...AREAS.map((area) => ({ id: area.id, label: area.label, kind: 'area' as const })),
  ...[...ROOMS]
    .sort((a, b) => a.floor - b.floor || a.label.localeCompare(b.label))
    .map((room) => ({ id: room.id, label: room.label, kind: 'room' as const })),
];

const SPELL_ZONE_IDS = new Set(SPELL_ZONES.map((zone) => zone.id));

function spellZone(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value === 'string' && SPELL_ZONE_IDS.has(value)) return value;
  throw badRequest('that is not a room or area of this house');
}

function mapSpells(db: DB): MapSpellRow[] {
  const rows = db
    .query<MapSpellRow, []>(
      `SELECT id, entity_id, display_name, glyph, sort, cast_by, zone
         FROM map_spells
        ORDER BY sort, id`,
    )
    .all();
  if (rows.length === 0 && isMapDemo()) {
    return demoMapSpells();
  }
  return rows;
}

function visibleMapSpells(db: DB, includeAdults: boolean): MapSpellRow[] {
  return mapSpells(db).filter((spell) => !isDinnerScript(spell.entity_id)
    && (includeAdults || spell.cast_by === 'all'));
}

function spellCandidates(
  client: HomeAssistantClient | undefined,
): MapSpellCandidate[] {
  if (!client) return [];
  return client
    .getStates()
    .flatMap((candidate) => {
      const match = SPELL_ENTITY_ID.exec(candidate.entity_id);
      if (!match || isDinnerScript(candidate.entity_id)) return [];
      return [{
        entity_id: candidate.entity_id,
        display_name: houseDisplayName(candidate),
        domain: match[1] as MapSpellDomain,
      }];
    })
    .toSorted((left, right) => left.entity_id.localeCompare(right.entity_id));
}

function exportMap(db: DB): ExportFile[] {
  const entities = db
    .query<MapEntityRow, []>(
      `SELECT entity_id, room, floor, x, y, kind, display_name,
              hidden, placed_by, updated_at, hero, room_x, room_y, named_by,
              drive_by
         FROM map_entities
        ORDER BY entity_id`,
    )
    .all();
  const spells = db
    .query<MapSpellRow, []>(
      `SELECT id, entity_id, display_name, glyph, sort, cast_by, zone
         FROM map_spells
        ORDER BY sort, id`,
    )
    .all();
  const dogSightings = db
    .query<MapDogSightingRow, []>(
      `SELECT room, at
         FROM map_dog_sightings
        ORDER BY room`,
    )
    .all();
  return [
    {
      path: 'map/entities.json',
      content: JSON.stringify({ coordinate_system: MAP_LAYOUT_VERSION, entities }, null, 2) + '\n',
    },
    {
      path: 'map/spells.json',
      content: JSON.stringify(spells, null, 2) + '\n',
    },
    {
      path: 'map/dog-sightings.json',
      content: JSON.stringify(dogSightings, null, 2) + '\n',
    },
  ];
}

/**
 * The reader of `exportMap`, and of every older Map export: a bare
 * `entities.json` array (with or without the separate `map/layout.json`
 * marker the current exporter no longer writes), a v2 envelope, and rows
 * from before `drive_by`. Older placements come back through the layout
 * version chain, so every row lands in today's coordinates.
 */
function restoreMap(db: DB, files: readonly ExportFile[]): void {
  const KNOWN = new Set<string>([MAP_LAYOUT_VERSION_V1, MAP_LAYOUT_VERSION_V2, MAP_LAYOUT_VERSION]);
  // The envelope format arrived with v2, so only v2 exports (main's writer
  // before the same-walls layout) and today's v3 exports can carry one.
  const ENVELOPED = new Set<string>([MAP_LAYOUT_VERSION_V2, MAP_LAYOUT_VERSION]);
  const layoutPath = 'map/layout.json';
  const entitiesPath = 'map/entities.json';
  const spellsPath = 'map/spells.json';
  const dogSightingsPath = 'map/dog-sightings.json';
  const has = (path: string) => files.some((file) => file.path === path);
  const read = (path: string): string => {
    const content = fileText(files, path);
    if (content === undefined) throw new Error(`${path} is not a plain file`);
    return content;
  };
  const hasEntities = has(entitiesPath);
  const hasLayout = has(layoutPath);
  const hasSpells = has(spellsPath);
  const hasDogSightings = has(dogSightingsPath);
  if (
    (hasLayout && !hasEntities)
    || (hasSpells && !hasEntities)
    || (hasDogSightings && (!hasEntities || !hasSpells))
  ) {
    throw new Error(
      'map export is incomplete: entities.json is the base; spells.json is required before dog-sightings.json',
    );
  }
  if (!hasEntities) return;
  let layoutVersion: string | null = null;
  const parsedEntities: unknown = JSON.parse(read(entitiesPath));
  let entities: unknown[];
  if (Array.isArray(parsedEntities)) {
    entities = parsedEntities;
  } else {
    if (!parsedEntities || typeof parsedEntities !== 'object'
      || !exactKeys(parsedEntities as Record<string, unknown>, ['coordinate_system', 'entities'])) {
      throw new Error('map/entities.json must contain an array or a coordinate_system/entities object');
    }
    const envelope = parsedEntities as Record<string, unknown>;
    if (!KNOWN.has(envelope.coordinate_system as string)) {
      throw new Error('map/entities.json has an unknown coordinate system');
    }
    if (!ENVELOPED.has(envelope.coordinate_system as string)) {
      throw new Error('map/entities.json envelope requires a v2 or v3 coordinate system');
    }
    if (!Array.isArray(envelope.entities)) {
      throw new Error('map/entities.json entities must contain an array');
    }
    layoutVersion = envelope.coordinate_system as string;
    entities = envelope.entities;
  }
  // Only legacy arrays use the separate marker. An interrupted export may leave
  // any old layout.json beside a new envelope; its coordinates carry their own marker.
  if (Array.isArray(parsedEntities) && hasLayout) {
    const layout: unknown = JSON.parse(read(layoutPath));
    if (!layout || typeof layout !== 'object' || Array.isArray(layout)
      || !exactKeys(layout as Record<string, unknown>, ['coordinate_system'])
      || !KNOWN.has((layout as Record<string, unknown>).coordinate_system as string)) {
      throw new Error('map/layout.json has an unknown coordinate system');
    }
    layoutVersion=(layout as {coordinate_system:string}).coordinate_system;
  }
  const spells = hasSpells ? jsonArray(read(spellsPath), 'map/spells.json') : [];
  const dogSightings = hasDogSightings
    ? jsonArray(read(dogSightingsPath), 'map/dog-sightings.json')
    : [];
  const kinds = new Set([
    'light',
    'switch',
    'media',
    'camera',
    'door',
    'motion',
    'temp',
  ]);
  const roomFloors = new Map<string, 1 | 2>(
    ROOMS.map(({ id, floor }) => [id, floor] as const),
  );
  const nullableString = (value: unknown) =>
    value === null || (typeof value === 'string' && value.length > 0);
  const nullableCoordinate = (value: unknown) =>
    value === null
    || (
      typeof value === 'number'
      && Number.isFinite(value)
      && value >= 0
      && value <= 100
    );
  db.transaction(() => {
    for (const [i, value] of entities.entries()) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`map/entities.json row ${i} is malformed`);
      }
      const row = value as Record<string, unknown>;
      const hasDriveBy = Object.hasOwn(row, 'drive_by');
      const driveBy = hasDriveBy ? row.drive_by : 'adults';
      const roomFloorMatches =
        row.room === null
          ? row.floor === null
          : typeof row.room === 'string'
            && roomFloors.get(row.room) === row.floor;
      if (
        !exactKeys(row, [
          'display_name',
          ...(hasDriveBy ? ['drive_by'] : []),
          'entity_id',
          'floor',
          'hero',
          'hidden',
          'kind',
          'named_by',
          'placed_by',
          'room',
          'room_x',
          'room_y',
          'updated_at',
          'x',
          'y',
        ])
        || typeof row.entity_id !== 'string'
        || !row.entity_id
        || !nullableString(row.room)
        || (row.floor !== null && row.floor !== 1 && row.floor !== 2)
        || !roomFloorMatches
        || !nullableCoordinate(row.x)
        || !nullableCoordinate(row.y)
        || typeof row.kind !== 'string'
        || !kinds.has(row.kind)
        || typeof row.display_name !== 'string'
        || !row.display_name.trim()
        || (driveBy !== 'adults' && driveBy !== 'all')
        || (row.hero !== 0 && row.hero !== 1)
        || (row.hidden !== 0 && row.hidden !== 1)
        || !nullableCoordinate(row.room_x)
        || !nullableCoordinate(row.room_y)
        || !nullableString(row.placed_by)
        || !nullableString(row.named_by)
        || !validIso(row.updated_at)
      ) {
        throw new Error(`map/entities.json row ${i} is malformed`);
      }
      const entity = { ...row, drive_by: driveBy } as {
        entity_id: string;
        room: string | null;
        floor: 1 | 2 | null;
        x: number | null;
        y: number | null;
        kind: string;
        display_name: string;
        hero: 0 | 1;
        hidden: 0 | 1;
        room_x: number | null;
        room_y: number | null;
        placed_by: string | null;
        named_by: string | null;
        drive_by: 'adults' | 'all';
        updated_at: string;
      };
      const placed = layoutVersion===MAP_LAYOUT_VERSION ? entity
        : reprojectV2MapEntity(layoutVersion===MAP_LAYOUT_VERSION_V2 ? entity
          : reprojectV1MapEntity(layoutVersion===MAP_LAYOUT_VERSION_V1 ? entity : reprojectMapEntity(entity)));
      db.query(
        `INSERT INTO map_entities
           (entity_id, room, floor, x, y, kind, display_name, hidden,
            placed_by, updated_at, hero, room_x, room_y, named_by, drive_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        entity.entity_id,
        entity.room,
        entity.floor,
        placed.x,
        placed.y,
        entity.kind,
        entity.display_name,
        entity.hidden,
        entity.placed_by,
        entity.updated_at,
        entity.hero,
        entity.room_x,
        entity.room_y,
        entity.named_by,
        entity.drive_by,
      );
    }

    const spellIds = new Set<number>();
    const spellEntities = new Set<string>();
    const spellZoneIds = new Set<string>([
      ...AREAS.map((area) => area.id),
      ...ROOMS.map((room) => room.id),
    ]);
    for (const [i, value] of spells.entries()) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`map/spells.json row ${i} is malformed`);
      }
      const row = value as Record<string, unknown>;
      if (
        !exactKeys(row, [
          'cast_by',
          'display_name',
          'entity_id',
          'glyph',
          'id',
          'sort',
          'zone',
        ])
        || typeof row.id !== 'number'
        || !Number.isSafeInteger(row.id)
        || row.id < 1
        || spellIds.has(row.id)
        || typeof row.entity_id !== 'string'
        || !/^(scene|script|automation)\.[a-z0-9_]+$/.test(row.entity_id)
        || spellEntities.has(row.entity_id)
        || typeof row.display_name !== 'string'
        || !row.display_name.trim()
        || typeof row.glyph !== 'string'
        || !row.glyph.trim()
        || typeof row.sort !== 'number'
        || !Number.isSafeInteger(row.sort)
        || row.sort < 0
        || (row.cast_by !== 'adults' && row.cast_by !== 'all')
        || (row.zone !== null
          && (typeof row.zone !== 'string' || !spellZoneIds.has(row.zone)))
      ) {
        throw new Error(`map/spells.json row ${i} is malformed`);
      }
      const spell = row as {
        id: number;
        entity_id: string;
        display_name: string;
        glyph: string;
        sort: number;
        cast_by: 'adults' | 'all';
        zone: string | null;
      };
      spellIds.add(spell.id);
      spellEntities.add(spell.entity_id);
      db.query(
        `INSERT INTO map_spells
           (id, entity_id, display_name, glyph, sort, cast_by, zone)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        spell.id,
        spell.entity_id,
        spell.display_name,
        spell.glyph,
        spell.sort,
        spell.cast_by,
        spell.zone,
      );
    }

    const dogRooms = new Set<string>();
    for (const [i, value] of dogSightings.entries()) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`map/dog-sightings.json row ${i} is malformed`);
      }
      const row = value as Record<string, unknown>;
      if (
        !exactKeys(row, ['at', 'room'])
        || typeof row.room !== 'string'
        || !roomFloors.has(row.room)
        || dogRooms.has(row.room)
        || !validIso(row.at)
      ) {
        throw new Error(`map/dog-sightings.json row ${i} is malformed`);
      }
      dogRooms.add(row.room);
      db.query(
        'INSERT INTO map_dog_sightings (room, at) VALUES (?, ?)',
      ).run(row.room, row.at);
    }
  }).immediate();
}

const dogsEnabled = (): boolean =>
  process.env.BURROW_MAP_DOGS === '1' || process.env.BURROW_MAP_DOGS === 'true';

function dogPresence(
  db: DB,
  client: HomeAssistantClient | undefined,
  at: Date,
): { room: string; at: string | null; mode: 'awake' | 'resting' | 'den' } | null {
  if (!dogsEnabled()) return null;
  const seenAt = at.toISOString();
  const activeRooms = new Set(
    Object.entries(DOG_SENSOR_ROOMS).flatMap(([camera, room]) =>
      room !== null
        && Number(client?.getState(`sensor.${camera}_dog_active_count`)?.state) > 0
        ? [room]
        : []
    ),
  );
  if (activeRooms.size > 0) {
    if (isMapDemo()) {
      return { room: [...activeRooms][0]!, at: seenAt, mode: 'awake' };
    }
    const upsert = db.query(
      `INSERT INTO map_dog_sightings (room, at)
       VALUES (?, ?)
       ON CONFLICT(room) DO UPDATE SET at = excluded.at`,
    );
    db.transaction(() => {
      for (const room of activeRooms) {
        upsert.run(room, seenAt);
      }
    })();
  }

  const latest = db
    .query<MapDogSightingRow, []>(
      `SELECT room, at
         FROM map_dog_sightings
        ORDER BY at DESC, room
        LIMIT 1`,
    )
    .get();
  if (!latest) return { room: 'living', at: null, mode: 'den' };
  return {
    room: latest.room,
    at: latest.at,
    mode: at.getTime() - Date.parse(latest.at) >= DOG_RESTING_MS
      ? 'resting'
      : 'awake',
  };
}

function motionRecent(state: HAState | undefined, at: Date): boolean {
  if (!state) return false;
  if (state.state === 'on') return true;
  const changed = state.last_changed ?? state.last_updated;
  if (!changed) return false;
  const elapsed = at.getTime() - Date.parse(changed);
  return Number.isFinite(elapsed) && elapsed >= 0 && elapsed <= MOTION_RECENT_MS;
}

function remoteEntityId(entity: MapEntityRow): string | undefined {
  if (entity.kind !== 'media' || !entity.entity_id.startsWith('media_player.')) {
    return undefined;
  }
  return `remote.${entity.entity_id.slice('media_player.'.length)}`;
}

function mediaExtra(
  entity: MapEntityRow,
  state: HAState | undefined,
  client: HomeAssistantClient | undefined,
  includeAdults: boolean,
): {
  title?: string;
  artist?: string;
  remote?: {
    entity_id: string;
    drive_by: MapEntityRow['drive_by'];
    may_drive: boolean;
    now_playing: {
      title: string;
      artist: string;
      state: string;
    } | null;
  };
} | undefined {
  const title = state?.attributes.media_title;
  const artist = state?.attributes.media_artist;
  const siblingId = remoteEntityId(entity);
  const sibling = siblingId ? client?.getState(siblingId) : undefined;
  const extra = {
    ...(typeof title === 'string' && title ? { title } : {}),
    ...(typeof artist === 'string' && artist ? { artist } : {}),
    ...(siblingId && sibling
      ? {
          remote: {
            entity_id: siblingId,
            drive_by: entity.drive_by,
            may_drive: includeAdults || entity.drive_by === 'all',
            now_playing: typeof title === 'string' && title
              ? {
                  title,
                  artist: typeof artist === 'string' ? artist : '',
                  state: state?.state ?? 'unavailable',
                }
              : null,
          },
        }
      : {}),
  };
  return Object.keys(extra).length ? extra : undefined;
}

function mapDevice(
  entity: MapEntityRow,
  haState: HAState | undefined,
  client?: HomeAssistantClient,
  includeAdults = false,
) {
  const extra = entity.kind === 'media'
    ? mediaExtra(entity, haState, client, includeAdults)
    : entity.kind === 'door'
      ? { open: haState?.state === 'on' || haState?.state === 'open' }
      : undefined;
  return {
    entity_id: entity.entity_id,
    kind: entity.kind,
    room: entity.room,
    floor: entity.floor,
    x: entity.x,
    y: entity.y,
    display_name: entity.display_name,
    hero: entity.hero,
    room_x: entity.room_x,
    room_y: entity.room_y,
    state: haState?.state ?? 'unavailable',
    ...(extra ? { extra } : {}),
  };
}

function mapCommandResult(
  entity: MapEntityRow,
  result: HACommandResult,
): MapCommandResult {
  if (!result.ok || !result.state) return result;
  return { ok: true, entity: mapDevice(entity, result.state) };
}

function state(
  db: DB,
  client: HomeAssistantClient | undefined,
  at = new Date(),
  includeAdultSpells = false,
) {
  const entities = mapEntities(db, true);
  const byRoom = new Map<string, MapEntityRow[]>();
  for (const entity of entities) {
    const roomEntities = byRoom.get(entity.room!) ?? [];
    roomEntities.push(entity);
    byRoom.set(entity.room!, roomEntities);
  }

  const floors = FLOORS.map(({ floor, rooms }) => ({
    floor,
    rooms: rooms.map((room) => {
      const roomEntities = byRoom.get(room.id) ?? [];
      const temperature = roomEntities
        .filter((entity) => entity.kind === 'temp')
        .map((entity) => Number(client?.getState(entity.entity_id)?.state))
        .find(Number.isFinite);
      const hasRecentMotion = roomEntities
        .filter((entity) => entity.kind === 'motion')
        .some((entity) => motionRecent(client?.getState(entity.entity_id), at));
      return {
        ...room,
        ...(temperature !== undefined ? { temp: temperature } : {}),
        ...(hasRecentMotion ? { motionRecent: true } : {}),
      };
    }),
  }));

  return {
    floors,
    roomArt: ROOM_ART,
    devices: entities.map((entity) => mapDevice(
      entity,
      client?.getState(entity.entity_id),
      client,
      includeAdultSpells,
    )),
    spells: visibleMapSpells(db, includeAdultSpells),
    spellZones: SPELL_ZONES,
    dogs: dogPresence(db, client, at),
  };
}

/**
 * The two login-free panel reads (the map block in GET /api/panel and GET
 * /api/panel/m/map/state) and only they add footprints: `someone: true` on a
 * room someone is in, the key absent otherwise. `state()` is shared with the
 * signed-in Map, so footprints never enter it (wall map ISC-6).
 */
function anonymousPanelState(
  db: DB,
  client: HomeAssistantClient | undefined,
  at = new Date(),
) {
  const shown = state(db, client, at);
  const someone = roomsWithSomeone(
    mapEntities(db, true).filter((entity) => entity.kind === 'motion'),
    client,
  );
  return {
    ...shown,
    floors: shown.floors.map((floor) => ({
      ...floor,
      rooms: floor.rooms.map((room) => (someone.has(room.id) ? { ...room, someone: true as const } : room)),
    })),
  };
}

function mapping(db: DB, client: HomeAssistantClient | undefined) {
  return {
    floors: FLOORS,
    roomArt: ROOM_ART,
    devices: mapEntities(db).map((entity) => ({
      ...entity,
      hidden: entity.hidden === 1,
    })),
    spells: mapSpells(db).filter(spell => !isDinnerScript(spell.entity_id)),
    spellZones: SPELL_ZONES,
    spellEntities: spellCandidates(client),
  };
}

function spellId(value: unknown): number {
  const parsed = typeof value === 'string' && /^\d+$/.test(value)
    ? Number(value)
    : Number.NaN;
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw badRequest('invalid spell id');
  return parsed;
}

function mapSpell(db: DB, id: number): MapSpellRow {
  const row = db
    .query<MapSpellRow, [number]>(
      `SELECT id, entity_id, display_name, glyph, sort, cast_by, zone
         FROM map_spells
        WHERE id = ?`,
    )
    .get(id);
  if (row) return row;
  if (isMapDemo() && !db.query<{ one: number }, []>('SELECT 1 AS one FROM map_spells LIMIT 1').get()) {
    const demo = demoMapSpells().find((s) => s.id === id);
    if (demo) return demo;
  }
  throw notFound('no such spell');
}

function mapSpellByEntity(db: DB, entityId: string): MapSpellRow {
  const row = db
    .query<MapSpellRow, [string]>(
      `SELECT id, entity_id, display_name, glyph, sort, cast_by, zone
         FROM map_spells
        WHERE entity_id = ?`,
    )
    .get(entityId);
  if (row) return row;
  if (isMapDemo() && !db.query<{ one: number }, []>('SELECT 1 AS one FROM map_spells LIMIT 1').get()) {
    const demo = demoMapSpells().find((s) => s.entity_id === entityId);
    if (demo) return demo;
  }
  throw notFound('no such spell');
}

const SPELL_VERB_BY_DOMAIN = {
  scene: 'scene.turn_on',
  script: 'script.turn_on',
  automation: 'automation.trigger',
} as const satisfies Record<MapSpellDomain, MapSpellVerb>;

function spellCastInput(
  db: DB,
  input: unknown,
  includeAdults: boolean,
): { spell: MapSpellRow; verb: MapSpellVerb; domain: MapSpellDomain; service: string } {
  if (
    !input
    || typeof input !== 'object'
    || Array.isArray(input)
    || Object.getPrototypeOf(input) !== Object.prototype
  ) {
    throw badRequest('expected a spell cast object');
  }
  const body = input as Record<string, unknown>;
  const keys = Object.keys(body);
  if (!keys.includes('entity_id') || !keys.includes('verb')
    || keys.some(key => !['entity_id', 'verb', 'client_id', 'control_token'].includes(key))) {
    throw badRequest('a spell cast requires entity_id and verb');
  }
  if (typeof body.entity_id !== 'string') throw badRequest('entity_id is required');
  if (isDinnerScript(body.entity_id)) throw forbidden('dinner call uses its own parent control');

  // Registry membership is intentionally resolved before verb and audience gates.
  const spell = mapSpellByEntity(db, body.entity_id);
  const domain = spell.entity_id.slice(0, spell.entity_id.indexOf('.')) as MapSpellDomain;
  const expectedVerb = SPELL_VERB_BY_DOMAIN[domain];
  if (body.verb !== expectedVerb) throw badRequest('that verb does not cast this spell');
  if (!includeAdults && spell.cast_by === 'adults') {
    throw forbidden('that spell is for grown-ups');
  }
  const service = expectedVerb.slice(expectedVerb.indexOf('.') + 1);
  return { spell, verb: expectedVerb, domain, service };
}

async function castSpell(
  db: DB,
  actor: string,
  input: unknown,
  includeAdults: boolean,
  ownership: DeviceControlIdentity = { personId: actor },
): Promise<{
  spell: MapSpellRow;
  verb: MapSpellVerb;
  result: HACommandResult;
}> {
  const { spell, verb, domain, service } = spellCastInput(
    db,
    input,
    includeAdults,
  );
  authorizeUnknownDeviceCommand(db, ownership);
  const result = await (await requiredHomeAssistant()).callService(
    actor,
    spell.entity_id,
    domain,
    service,
  );
  return { spell, verb, result };
}

function spellText(
  value: unknown,
  field: 'display_name' | 'glyph',
  maximum: number,
): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw badRequest(`${field} is required`);
  }
  const trimmed = value.trim();
  if ([...trimmed].length > maximum) throw badRequest(`${field} is too long`);
  return trimmed;
}

function spellAudience(value: unknown): MapSpellRow['cast_by'] {
  if (value !== 'adults' && value !== 'all') {
    throw badRequest('cast_by must be adults or all');
  }
  return value;
}

function spellInput(
  input: unknown,
  allowed: readonly string[],
): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw badRequest('expected a spell object');
  }
  const body = input as Record<string, unknown>;
  const unknown = Object.keys(body).find((key) => !allowed.includes(key));
  if (unknown) throw badRequest(`${unknown} cannot be changed here`);
  return body;
}

async function addSpell(db: DB, input: unknown): Promise<MapSpellRow> {
  const body = spellInput(
    input,
    ['entity_id', 'display_name', 'glyph', 'cast_by', 'zone'],
  );
  if (typeof body.entity_id !== 'string' || !SPELL_ENTITY_ID.test(body.entity_id)) {
    throw badRequest('entity_id must be a scene, script, or automation');
  }
  if (isDinnerScript(body.entity_id)) throw badRequest('dinner call uses its own parent control');
  const client = await requiredHomeAssistant();
  const candidate = client.getState(body.entity_id);
  if (!candidate) throw badRequest('that spell is not in the house');
  if (db.query<{ id: number }, [string]>(
    'SELECT id FROM map_spells WHERE entity_id = ?',
  ).get(body.entity_id)) {
    throw badRequest('that spell is already in the book');
  }
  const displayName = body.display_name === undefined
    ? houseDisplayName(candidate)
    : spellText(body.display_name, 'display_name', 80);
  const glyph = body.glyph === undefined
    ? '✦'
    : spellText(body.glyph, 'glyph', 8);
  const castBy = body.cast_by === undefined
    ? 'adults'
    : spellAudience(body.cast_by);
  const zone = body.zone === undefined ? null : spellZone(body.zone);
  const sort = db
    .query<{ sort: number }, []>(
      'SELECT COALESCE(MAX(sort), -1) + 1 AS sort FROM map_spells',
    )
    .get()!.sort;
  const result = db.query(
    `INSERT INTO map_spells (entity_id, display_name, glyph, sort, cast_by, zone)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(body.entity_id, displayName, glyph, sort, castBy, zone);
  return mapSpell(db, Number(result.lastInsertRowid));
}

function editSpell(
  db: DB,
  id: number,
  input: unknown,
): { spell: MapSpellRow; changed: Record<string, unknown> } {
  const body = spellInput(input, ['display_name', 'glyph', 'cast_by', 'sort', 'zone']);
  const current = mapSpell(db, id);
  if (isDinnerScript(current.entity_id)) throw badRequest('dinner call uses its own parent control');
  const changed: Record<string, unknown> = {};
  const next = {
    display_name: current.display_name,
    glyph: current.glyph,
    cast_by: current.cast_by,
    zone: current.zone,
  };
  if ('display_name' in body) {
    next.display_name = spellText(body.display_name, 'display_name', 80);
    if (next.display_name !== current.display_name) changed.display_name = next.display_name;
  }
  if ('glyph' in body) {
    next.glyph = spellText(body.glyph, 'glyph', 8);
    if (next.glyph !== current.glyph) changed.glyph = next.glyph;
  }
  if ('cast_by' in body) {
    next.cast_by = spellAudience(body.cast_by);
    if (next.cast_by !== current.cast_by) changed.cast_by = next.cast_by;
  }
  if ('zone' in body) {
    next.zone = spellZone(body.zone);
    if (next.zone !== current.zone) changed.zone = next.zone;
  }
  let requestedSort: number | undefined;
  if ('sort' in body) {
    if (
      typeof body.sort !== 'number'
      || !Number.isInteger(body.sort)
      || body.sort < 0
    ) throw badRequest('sort must be a zero-based position');
    requestedSort = body.sort;
  }
  if (!Object.keys(body).length) throw badRequest('say what should change');

  db.transaction(() => {
    db.query(
      `UPDATE map_spells
          SET display_name = ?, glyph = ?, cast_by = ?, zone = ?
        WHERE id = ?`,
    ).run(next.display_name, next.glyph, next.cast_by, next.zone, id);
    if (requestedSort === undefined) return;
    const ordered = mapSpells(db).filter((spell) => spell.id !== id);
    const position = Math.min(requestedSort, ordered.length);
    ordered.splice(position, 0, { ...current, ...next });
    const updateSort = db.query('UPDATE map_spells SET sort = ? WHERE id = ?');
    ordered.forEach((spell, index) => updateSort.run(index, spell.id));
    if (position !== current.sort) changed.sort = position;
  }).immediate();

  return { spell: mapSpell(db, id), changed };
}

function removeSpell(db: DB, id: number): MapSpellRow {
  const current = mapSpell(db, id);
  db.transaction(() => {
    db.query('DELETE FROM map_spells WHERE id = ?').run(id);
    const updateSort = db.query('UPDATE map_spells SET sort = ? WHERE id = ?');
    mapSpells(db).forEach((spell, index) => updateSort.run(index, spell.id));
  }).immediate();
  return current;
}

function entity(db: DB, entityId: unknown): MapEntityRow {
  if (typeof entityId !== 'string' || !entityId) throw badRequest('entity_id is required');
  const row = db
    .query<MapEntityRow, [string]>(
      `SELECT entity_id, room, floor, x, y, kind, display_name,
              hidden, placed_by, updated_at, hero, room_x, room_y, named_by,
              drive_by
         FROM map_entities
        WHERE entity_id = ?`,
    )
    .get(entityId);
  if (row) return row;
  if (isMapDemo() && !db.query<{ one: number }, []>('SELECT 1 AS one FROM map_entities LIMIT 1').get()) {
    const demo = demoMapEntities(false).find((e) => e.entity_id === entityId);
    if (demo) return demo as MapEntityRow;
  }
  throw notFound('no such map device');
}

async function requiredHomeAssistant(): Promise<HomeAssistantClient> {
  const client = await homeAssistant();
  if (!client) throw badRequest('the house is not connected');
  return client;
}

function actorKey(actor: Actor): string {
  if (actor.kind === 'user') return `user:${actor.user.id}`;
  if (actor.kind === 'agent') return `agent:${actor.id}`;
  return 'anon';
}

async function toggle(
  db: DB,
  actor: string,
  entityId: unknown,
  ownership: DeviceControlIdentity = { personId: actor },
  state?: 'on' | 'off',
): Promise<MapCommandResult> {
  const row = entity(db, entityId);
  if (row.kind !== 'light' && row.kind !== 'switch') {
    throw badRequest('only candles and switches can toggle');
  }
  authorizeDeviceCommand(db, ownership, [row.entity_id]);
  const result = await (await requiredHomeAssistant()).callService(
    actor,
    row.entity_id,
    row.kind,
    state ? `turn_${state}` : 'toggle',
    state ? { desiredState: state } : undefined,
  );
  return mapCommandResult(row, result);
}

const MEDIA_REQUIRED_FEATURE = {
  play: 16384,
  pause: 1,
  next: 32,
  volume_up: 4,
  volume_down: 4,
} as const;

async function media(
  db: DB,
  actor: string,
  entityId: unknown,
  action: unknown,
  ownership: DeviceControlIdentity = { personId: actor },
): Promise<MapCommandResult> {
  const row = entity(db, entityId);
  if (row.kind !== 'media') throw badRequest('that is not a media player');
  if (
    action !== 'play'
    && action !== 'pause'
    && action !== 'next'
    && action !== 'volume_up'
    && action !== 'volume_down'
  ) {
    throw badRequest('action must be play, pause, next, volume_up, or volume_down');
  }
  const ha = await requiredHomeAssistant();
  const current = ha.getState(row.entity_id);
  const rawMembers = current?.attributes.group_members;
  const targets = rawMembers === undefined ? [row.entity_id] : sonosMembers(current);
  if (!targets) throw badRequest('that speaker group is not available');
  authorizeDeviceCommand(db, ownership, targets);
  const supported = current?.attributes.supported_features;
  const requiredBit = MEDIA_REQUIRED_FEATURE[action];
  if (
    typeof supported === 'number'
    && Number.isFinite(supported)
    && (supported & requiredBit) === 0
  ) {
    return {
      ok: false,
      reason: 'not_allowed',
      message: 'That command is not available.',
    };
  }
  let result: HACommandResult;
  if (action === 'play' || action === 'pause') {
    result = await ha.callService(
      actor,
      row.entity_id,
      'media_player',
      action === 'play' ? 'media_play' : 'media_pause',
    );
  } else if (action === 'next') {
    result = await ha.callService(
      actor,
      row.entity_id,
      'media_player',
      'media_next_track',
      { momentary: true },
    );
  } else {
    const currentVol = typeof current?.attributes.volume_level === 'number'
      && Number.isFinite(current.attributes.volume_level)
      ? current.attributes.volume_level
      : 0.25;
    const nextVol = Math.round(
      Math.min(1, Math.max(0, currentVol + (action === 'volume_up' ? 0.05 : -0.05))) * 100,
    ) / 100;
    result = await ha.callService(
      actor,
      row.entity_id,
      'media_player',
      'volume_set',
      { data: { volume_level: nextVol } },
    );
  }
  return mapCommandResult(row, result);
}

const MAP_REMOTE_COMMANDS = new Set([
  'up',
  'down',
  'left',
  'right',
  'select',
  'menu',
  'home',
  'play_pause',
] as const);
type MapRemoteCommand =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'select'
  | 'menu'
  | 'home'
  | 'play_pause';

function mapRemoteCommand(value: unknown): MapRemoteCommand {
  if (typeof value !== 'string' || !MAP_REMOTE_COMMANDS.has(value as MapRemoteCommand)) {
    throw badRequest('command is not available');
  }
  return value as MapRemoteCommand;
}

function mapRemoteCommandResult(
  entity: MapEntityRow,
  command: MapRemoteCommand,
  result: HACommandResult,
): MapCommandResult {
  if (!result.ok || command === 'play_pause') {
    return mapCommandResult(entity, result);
  }
  return { ok: true };
}

async function remote(
  db: DB,
  actor: string,
  includeAdults: boolean,
  entityId: unknown,
  command: MapRemoteCommand,
  ownership: DeviceControlIdentity = { personId: actor },
): Promise<{
  remoteId: string;
  result: HACommandResult;
  response: MapCommandResult;
}> {
  const row = entity(db, entityId);
  const client = await requiredHomeAssistant();
  const remoteId = remoteEntityId(row);
  if (!remoteId || !client.getState(remoteId)) {
    throw badRequest('that screen has no remote');
  }
  if (!includeAdults && row.drive_by === 'adults') {
    throw forbidden('that remote is for grown-ups');
  }
  authorizeDeviceCommand(db, ownership, [row.entity_id]);
  const result = command === 'play_pause'
    ? await client.callService(
        actor,
        row.entity_id,
        'media_player',
        'media_play_pause',
      )
    : await client.callService(
        actor,
        remoteId,
        'remote',
        'send_command',
        { data: { command }, momentary: true },
      );
  return {
    remoteId,
    result,
    response: mapRemoteCommandResult(row, command, result),
  };
}

async function snapshot(db: DB, entityId: unknown): Promise<Response> {
  const row = entity(db, entityId);
  if (row.kind !== 'camera') throw badRequest('that is not a camera');
  return (await requiredHomeAssistant()).snapshot(row.entity_id);
}

async function stream(db: DB, entityId: unknown): Promise<Response> {
  const row = entity(db, entityId);
  if (row.kind !== 'camera') throw badRequest('that is not a camera');
  return (await requiredHomeAssistant()).stream(row.entity_id);
}

function placedBy(actor: Actor): string | null {
  if (actor.kind === 'user') return actor.user.id;
  if (actor.kind === 'agent') return actor.id;
  return null;
}

function mappingValue(
  db: DB,
  actor: Actor,
  input: Record<string, unknown>,
): { entity: MapMappingEntity; changed: MapMappingChange } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw badRequest('say what should change');
  }
  const current = entity(db, input.entity_id);
  const allowed = new Set([
    'entity_id',
    'room',
    'floor',
    'x',
    'y',
    'hidden',
    'display_name',
    'hero',
    'room_x',
    'room_y',
    'drive_by',
  ]);
  const unknown = Object.keys(input).find((key) => !allowed.has(key));
  if (unknown) throw badRequest(`${unknown} cannot be changed here`);

  const next: MapMappingChange = {};
  const nextRoom = 'room' in input ? input.room : current.room;
  const nextFloor = 'floor' in input ? input.floor : current.floor;
  const roomDefinition = typeof nextRoom === 'string'
    ? ROOMS.find((room) => room.id === nextRoom)
    : undefined;

  if ('room' in input) {
    if (
      input.room !== null
      && (typeof input.room !== 'string' || !roomDefinition)
    ) {
      throw badRequest('room must be a map room or null');
    }
    next.room = input.room;
  }

  if ('floor' in input) {
    if (input.floor !== null && input.floor !== 1 && input.floor !== 2) {
      throw badRequest('floor must be 1, 2, or null');
    }
    if (roomDefinition && input.floor !== roomDefinition.floor) {
      throw badRequest(`${roomDefinition.label} belongs on floor ${roomDefinition.floor}`);
    }
    next.floor = input.floor;
  } else if (roomDefinition && nextFloor !== roomDefinition.floor) {
    next.floor = roomDefinition.floor;
  }

  for (const coordinate of ['x', 'y', 'room_x', 'room_y'] as const) {
    if (!(coordinate in input)) continue;
    const value = input[coordinate];
    if (
      value !== null
      && (
        typeof value !== 'number'
        || !Number.isFinite(value)
        || value < 0
        || value > 100
      )
    ) {
      throw badRequest(`${coordinate} must be between 0 and 100, or null`);
    }
    next[coordinate] = value;
  }

  if ('hidden' in input) {
    if (typeof input.hidden !== 'boolean') throw badRequest('hidden must be true or false');
    next.hidden = input.hidden;
  }

  if ('display_name' in input) {
    if (typeof input.display_name !== 'string' || !input.display_name.trim()) {
      throw badRequest('display_name is required');
    }
    const displayName = input.display_name.trim();
    next.display_name = displayName;
  }

  if ('hero' in input) {
    if (input.hero !== 0 && input.hero !== 1) {
      throw badRequest('hero must be 0 or 1');
    }
    next.hero = input.hero;
  }

  if ('drive_by' in input) {
    if (current.kind !== 'media') {
      throw badRequest('only media marks have a remote');
    }
    if (input.drive_by !== 'adults' && input.drive_by !== 'all') {
      throw badRequest('drive_by must be adults or all');
    }
    next.drive_by = input.drive_by;
  }

  const supplied = Object.keys(next) as (keyof MapMappingChange)[];
  if (!supplied.length) throw badRequest('say what should change');

  const currentMapping: MapMappingEntity = {
    ...current,
    hidden: current.hidden === 1,
  };
  const changed: MapMappingChange = {};
  for (const key of supplied) {
    if (next[key] !== currentMapping[key]) {
      (changed as Record<string, unknown>)[key] = next[key];
    }
  }

  const changedKeys = Object.keys(changed) as (keyof MapMappingChange)[];
  if (changedKeys.length) {
    const assignments = changedKeys.map((key) => `${key} = ?`);
    const values = changedKeys.map((key) =>
      key === 'hidden' ? (changed.hidden ? 1 : 0) : changed[key] ?? null
    ) as Array<string | number | null>;
    if (
      changedKeys.some((key) =>
        ['room', 'floor', 'x', 'y', 'room_x', 'room_y'].includes(key)
      )
    ) {
      assignments.push('placed_by = ?');
      values.push(placedBy(actor));
    }
    if (changedKeys.includes('display_name')) {
      // A Keeper-chosen name is owned: the house's refresh never overwrites it.
      assignments.push('named_by = ?');
      values.push(placedBy(actor));
    }
    assignments.push('updated_at = ?');
    values.push(now());
    db.query(
      `UPDATE map_entities SET ${assignments.join(', ')} WHERE entity_id = ?`,
    ).run(...values, current.entity_id);
  }

  const updated = entity(db, current.entity_id);
  return {
    entity: {
      ...updated,
      hidden: updated.hidden === 1,
    },
    changed,
  };
}

/**
 * Ask the running Home Assistant client for every state the house knows:
 * insert the new eligible entities (existing rows byte-untouched), correct
 * display names ONLY where no Keeper has ever named the mark, and report the
 * marks the house no longer answers for. Nothing is ever deleted or re-placed.
 */
async function refreshMapping(db: DB): Promise<MapRefreshReport> {
  const client = await requiredHomeAssistant();
  const states = client.getStates();
  if (!states.length) throw badRequest('the house has nothing to report');

  const areas = isMapDemo() ? mapSeedAreas() : await liveMapSeedAreas();
  const seeded = seedMapEntities(db, states, areas);
  const byId = new Map(states.map((state) => [state.entity_id, state]));
  const rows = db
    .query<{ entity_id: string; display_name: string; named_by: string | null }, []>(
      `SELECT entity_id, display_name, named_by
         FROM map_entities
        ORDER BY entity_id`,
    )
    .all();
  const rename = db.query(
    `UPDATE map_entities SET display_name = ?, updated_at = ? WHERE entity_id = ?`,
  );

  let renamed = 0;
  const missing: string[] = [];
  const at = now();
  db.transaction(() => {
    for (const row of rows) {
      const state = byId.get(row.entity_id);
      if (!state) {
        missing.push(row.entity_id);
        continue;
      }
      if (row.named_by !== null) continue;
      const houseName = houseDisplayName(state);
      if (houseName !== row.display_name) {
        rename.run(houseName, at, row.entity_id);
        renamed += 1;
      }
    }
  })();

  return {
    inserted: seeded.inserted,
    existing: seeded.existing,
    renamed,
    missing,
  };
}

function auditPanel(
  db: DB,
  action: string,
  target: string,
  meta: Record<string, unknown>,
): void {
  audit(db, PANEL_ACTOR, action, target, meta);
}

async function panelBody(ctx: PanelApiCtx): Promise<Record<string, unknown>> {
  const value = await ctx.body();
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw badRequest('expected a JSON object');
  }
  return value as Record<string, unknown>;
}

/**
 * The login-free panel commands only what its own state shows. A row the Map
 * hides, or one not yet placed on it, is no device to that route: it is not
 * found, the house hears nothing and nothing is audited. The rule is the one
 * the panel's state is built from (mapEntities' visible rows), so the two can
 * never disagree about what is on the wall.
 */
function panelDevice(db: DB, entityId: unknown): void {
  const row = entity(db, entityId);
  if (!mapEntities(db, true).some(shown => shown.entity_id === row.entity_id)) {
    throw notFound('no such map device');
  }
}

async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method === 'GET' && ctx.subPath === '/state') {
    const client = await homeAssistant();
    return json(anonymousPanelState(ctx.db, client));
  }

  if (ctx.method === 'POST' && ctx.subPath === '/toggle') {
    const nets = wallNets() ?? '127.0.0.1,::1';
    if (!inNets(ctx.ip || '127.0.0.1', nets)) throw notFound();
    const body = await panelBody(ctx);
    // The wall asks for the state its control names (ISC-190). A body with no
    // state still toggles: after a deploy the wall runs the previous build's
    // page, which sends none, for up to five minutes.
    if (body.state !== undefined && body.state !== 'on' && body.state !== 'off') {
      throw badRequest('state must be on or off');
    }
    panelDevice(ctx.db, body.entity_id);
    const result = await toggle(ctx.db, 'panel', body.entity_id, {
      personId: 'panel', clientId: body.client_id, controlToken: body.control_token,
    }, body.state);
    auditPanel(ctx.db, 'map.panel.toggle', String(body.entity_id), { ...result });
    return json(result);
  }

  if (ctx.method === 'POST' && ctx.subPath === '/media') {
    const nets = wallNets() ?? '127.0.0.1,::1';
    if (!inNets(ctx.ip || '127.0.0.1', nets)) throw notFound();
    const body = await panelBody(ctx);
    panelDevice(ctx.db, body.entity_id);
    const result = await media(ctx.db, 'panel', body.entity_id, body.action, {
      personId: 'panel', clientId: body.client_id, controlToken: body.control_token,
    });
    auditPanel(ctx.db, 'map.panel.media', String(body.entity_id), {
      action: body.action,
      ...result,
    });
    return json(result);
  }

  // The wall's TV remote (run ISA burrow-wall-map ISC-23 to 25): the phone's
  // command at kid level. A screen a parent kept for grown-ups is refused here
  // exactly as it is for a child signed in on a phone, before the house hears it.
  if (ctx.method === 'POST' && ctx.subPath === '/remote') {
    const nets = wallNets() ?? '127.0.0.1,::1';
    if (!inNets(ctx.ip || '127.0.0.1', nets)) throw notFound();
    const body = await panelBody(ctx);
    const command = mapRemoteCommand(body.command);
    panelDevice(ctx.db, body.entity_id);
    const controlled = await remote(ctx.db, 'panel', false, body.entity_id, command, {
      personId: 'panel', clientId: body.client_id, controlToken: body.control_token,
    });
    auditPanel(ctx.db, 'map.panel.remote', controlled.remoteId, {
      command,
      ...controlled.result,
    });
    return json(controlled.response);
  }

  if (ctx.method === 'POST' && ctx.subPath === '/spells/cast') {
    const nets = wallNets() ?? '127.0.0.1,::1';
    if (!inNets(ctx.ip || '127.0.0.1', nets)) throw notFound();
    const body = await panelBody(ctx);
    const cast = await castSpell(ctx.db, 'panel', body, false, {
      personId: 'panel', clientId: body.client_id, controlToken: body.control_token,
    });
    auditPanel(
      ctx.db,
      'map.panel.spell.cast',
      cast.spell.entity_id,
      { verb: cast.verb, ...cast.result },
    );
    return json(cast.result);
  }

  if (ctx.method === 'GET' && ctx.subPath.startsWith('/snapshot/')) {
    const entityId = decodeURIComponent(ctx.subPath.slice('/snapshot/'.length));
    panelDevice(ctx.db, entityId);
    return snapshot(ctx.db, entityId);
  }

  // The lanes' wall routes, each only while its lane is on (wall beats Skylight, foundation A-R1).
  return firstPanelAnswer(ctx, () => null, [[timerStart, timerStart.timerStartPanelApi]]);
}

export const map: BurrowModule = {
  id: 'map',
  title: "The Marauder's Map",
  nav: {
    label: "Marauder's Map",
    glyph: '🗺',
    href: '/map',
    order: 60,
  },

  migrations: [
    {
      name: 'map/001_map.sql',
      sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8'),
    },
    {
      name: 'map/002_hero.sql',
      sql: readFileSync(join(import.meta.dir, 'migrations', '002_hero.sql'), 'utf8'),
    },
    {
      name: 'map/003_named_by.sql',
      sql: readFileSync(
        join(import.meta.dir, 'migrations', '003_named_by.sql'),
        'utf8',
      ),
    },
    {
      name: 'map/004_spells.sql',
      sql: readFileSync(
        join(import.meta.dir, 'migrations', '004_spells.sql'),
        'utf8',
      ),
    },
    {
      name: 'map/005_dogs.sql',
      sql: readFileSync(
        join(import.meta.dir, 'migrations', '005_dogs.sql'),
        'utf8',
      ),
    },
    {
      name: 'map/006_zones.sql',
      sql: readFileSync(
        join(import.meta.dir, 'migrations', '006_zones.sql'),
        'utf8',
      ),
    },
    {
      name: 'map/007_remote.sql',
      sql: readFileSync(
        join(import.meta.dir, 'migrations', '007_remote.sql'),
        'utf8',
      ),
    },
    {
      name: 'map/008_drop_oath.sql',
      sql: readFileSync(join(import.meta.dir, 'migrations', '008_drop_oath.sql'), 'utf8'),
    },
    {
      name: 'map/009_house_plan',
      sql: 'SELECT 1;', // Projection runs in the same ledger transaction below.
      run: migrateMapPlacements,
    },
    {
      name: 'map/010_roomier_plan',
      sql: 'SELECT 1;', // V1 to V2 placement runs in this ledger transaction.
      run: migrateRoomierMapPlacements,
    },
    {
      name: 'map/011_same_walls',
      sql: 'SELECT 1;', // V2 to V3 placement runs in this ledger transaction.
      run: migrateSameWallsMapPlacements,
    },
    {
      name: 'map/012_wall_expansion',
      sql: 'SELECT 1;', // Wall expansion placement runs in this ledger transaction.
      run: migrateWallExpansionPlacements,
    },
  ],

  routes: [
    dinnerRoute,
    ...houseControlRoutes({ homeAssistant, current: currentHomeAssistant, person: mine,
      actor: ctx => actorKey(ctx.actor), spells: visibleMapSpells,
      devices: (db, client, adults) => mapEntities(db, true).map(row => mapDevice(row, client?.getState(row.entity_id), client, adults)),
    }),
    {
      method: 'GET',
      path: '/state',
      scope: 'map:read',
      handler: async (ctx) => {
        mine(ctx);
        const house = await homeAssistant();
        const dinner = dinnerControl(ctx, house);
        return { ...state(ctx.db, house, new Date(), isAdmin(ctx.actor)), ...(dinner ? { dinner } : {}) };
      },
    },
    {
      method: 'POST',
      path: '/toggle',
      scope: 'map:write',
      handler: async (ctx) => {
        const body = await ctx.body<Record<string, unknown>>();
        const result = await toggle(ctx.db, actorKey(ctx.actor), body?.entity_id, {
          personId: mine(ctx), clientId: body?.client_id, controlToken: body?.control_token,
        });
        audit(ctx.db, ctx.actor, 'map.toggle', String(body?.entity_id), { ...result });
        return result;
      },
    },
    {
      method: 'POST',
      path: '/media',
      scope: 'map:write',
      handler: async (ctx) => {
        const body = await ctx.body<Record<string, unknown>>();
        const result = await media(
          ctx.db,
          actorKey(ctx.actor),
          body?.entity_id,
          body?.action,
          { personId: mine(ctx), clientId: body?.client_id, controlToken: body?.control_token },
        );
        audit(ctx.db, ctx.actor, 'map.media', String(body?.entity_id), {
          action: body?.action,
          ...result,
        });
        return result;
      },
    },
    {
      method: 'POST',
      path: '/remote',
      scope: 'map:write',
      handler: async (ctx) => {
        const body = await ctx.body<Record<string, unknown>>();
        const command = mapRemoteCommand(body?.command);
        const controlled = await remote(
          ctx.db,
          actorKey(ctx.actor),
          isAdmin(ctx.actor),
          body?.entity_id,
          command,
          { personId: mine(ctx), clientId: body?.client_id, controlToken: body?.control_token },
        );
        audit(ctx.db, ctx.actor, 'map.remote', controlled.remoteId, {
          command,
          ...controlled.result,
        });
        return controlled.response;
      },
    },
    {
      method: 'GET',
      path: '/snapshot/:entityId',
      scope: 'map:read',
      handler: (ctx) => snapshot(ctx.db, ctx.params.entityId),
    },
    {
      method: 'GET',
      path: '/stream/:entityId',
      scope: 'map:read',
      handler: (ctx) => stream(ctx.db, ctx.params.entityId),
    },
    {
      method: 'GET',
      path: '/mapping',
      scope: 'map:read',
      admin: true,
      handler: async (ctx) => mapping(ctx.db, await homeAssistant()),
    },
    {
      method: 'POST',
      path: '/mapping',
      scope: 'map:write',
      admin: true,
      handler: async (ctx) => {
        const body = await ctx.body<Record<string, unknown>>();
        const updated = mappingValue(ctx.db, ctx.actor, body);
        audit(
          ctx.db,
          ctx.actor,
          'map.mapping',
          updated.entity.entity_id,
          updated.changed,
        );
        return updated.entity;
      },
    },
    {
      method: 'POST',
      path: '/mapping/refresh',
      scope: 'map:write',
      admin: true,
      handler: async (ctx) => {
        const report = await refreshMapping(ctx.db);
        audit(ctx.db, ctx.actor, 'map.refresh', null, {
          inserted: report.inserted,
          renamed: report.renamed,
          missing: report.missing.length,
        });
        return report;
      },
    },
    {
      method: 'POST',
      path: '/spells',
      scope: 'map:write',
      admin: true,
      handler: async (ctx) => {
        const spell = await addSpell(ctx.db, await ctx.body<unknown>());
        audit(ctx.db, ctx.actor, 'map.spell.add', spell.entity_id, {
          id: spell.id,
          cast_by: spell.cast_by,
        });
        return spell;
      },
    },
    {
      method: 'POST',
      path: '/spells/cast',
      scope: 'map:write',
      handler: async (ctx) => {
        const body = await ctx.body<Record<string, unknown>>();
        const cast = await castSpell(
          ctx.db,
          actorKey(ctx.actor),
          body,
          isAdmin(ctx.actor),
          { personId: mine(ctx), clientId: body?.client_id, controlToken: body?.control_token },
        );
        audit(ctx.db, ctx.actor, 'map.spell.cast', cast.spell.entity_id, {
          verb: cast.verb,
          ...cast.result,
        });
        return cast.result;
      },
    },
    {
      method: 'PATCH',
      path: '/spells/:id',
      scope: 'map:write',
      admin: true,
      handler: async (ctx) => {
        const updated = editSpell(
          ctx.db,
          spellId(ctx.params.id),
          await ctx.body<unknown>(),
        );
        audit(
          ctx.db,
          ctx.actor,
          'map.spell.edit',
          updated.spell.entity_id,
          updated.changed,
        );
        return updated.spell;
      },
    },
    {
      method: 'DELETE',
      path: '/spells/:id',
      scope: 'map:write',
      admin: true,
      handler: (ctx) => {
        const removed = removeSpell(ctx.db, spellId(ctx.params.id));
        audit(ctx.db, ctx.actor, 'map.spell.remove', removed.entity_id, {
          id: removed.id,
        });
        return { ok: true };
      },
    },
  ],

  widget: (_ctx: ViewCtx) => ({ candles: 0, quiet: true }),

  panel: (ctx: ViewCtx) => {
    warmHomeAssistant();
    const client = currentHomeAssistant();
    // The weather is lane D3's (`weather.ts`); while it is off the block is the house state alone.
    return withLaneFields(anonymousPanelState(
      ctx.db,
      client,
      ctx.today,
    ), [['weather', weather, () => weather.panelWeather(ctx.db, client, ctx.today)]]);
  },

  panelApi,

  exportContent: exportMap,
  restore: restoreMap,
};
