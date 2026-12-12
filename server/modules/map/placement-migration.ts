import type { DB } from '../../db.ts';
import { MAP_PLAN } from './plan.ts';
import { MAP_PLAN_V1 } from './plan-v1.ts';
import { MAP_PLAN_V2 } from './plan-v2.ts';
import { ROOM_CROPS as LEGACY_CROPS } from './legacy-roomart.ts';
import { clampToPolygon, pointInPolygon } from './geometry.ts';

// New exports carry this marker. Exports without it use the pre-house-plan
// coordinates and must be projected when restored into a migrated database.
export const MAP_LAYOUT_VERSION_V1 = 'house-plan-1067-v1';
export const MAP_LAYOUT_VERSION_V2 = 'house-plan-1067-v2';
export const MAP_LAYOUT_VERSION = 'house-plan-1067-v3';

export type LegacyPlacedEntity = { entity_id: string; room: string | null; floor?: number | null; x: number | null; y: number | null; room_x?: number | null; room_y?: number | null };

/** Project from the old floor crop to the accepted house crop, then keep pins inside the room. */
export function reprojectMapEntity<T extends LegacyPlacedEntity>(row: T): T {
  if (!row.room || row.x === null || row.y === null) return row;
  const old = LEGACY_CROPS[row.room];
  const next = MAP_PLAN_V1.rooms[row.room as keyof typeof MAP_PLAN_V1.rooms];
  if (!old || !next) return row;
  const relativeX = row.room_x ?? ((row.x * 10 - old.x) / old.w * 100);
  const relativeY = row.room_y ?? ((row.y * 6.4 - old.y) / old.h * 100);
  const projected = { x: next.crop.x + next.crop.w * relativeX / 100,
    y: next.crop.y + next.crop.h * relativeY / 100 };
  const clamped = clampToPolygon(projected, next.polygon, next.center);
  if (!pointInPolygon(clamped, next.polygon)) throw new Error(`Migration left ${row.entity_id} outside ${row.room}`);
  return { ...row, x: clamped.x / MAP_PLAN_V1.canvas.width * 100,
    y: clamped.y / MAP_PLAN_V1.canvas.height * 100 };
}

/** Move a pin from the frozen 1067-v1 room box to the frozen v2 room box. */
export function reprojectV1MapEntity<T extends LegacyPlacedEntity>(row: T): T {
  if (!row.room || row.x === null || row.y === null) return row;
  const old = MAP_PLAN_V1.rooms[row.room as keyof typeof MAP_PLAN_V1.rooms];
  const next = MAP_PLAN_V2.rooms[row.room as keyof typeof MAP_PLAN_V2.rooms];
  if (!old || !next) return row;
  const oldX = row.x * MAP_PLAN_V1.canvas.width / 100;
  const oldY = row.y * MAP_PLAN_V1.canvas.height / 100;
  const projected = { x: next.crop.x + (oldX - old.crop.x) / old.crop.w * next.crop.w,
    y: next.crop.y + (oldY - old.crop.y) / old.crop.h * next.crop.h };
  const clamped = clampToPolygon(projected, next.polygon, next.center);
  if (!pointInPolygon(clamped, next.polygon)) throw new Error(`Migration left ${row.entity_id} outside ${row.room}`);
  return { ...row, x: clamped.x / MAP_PLAN_V2.canvas.width * 100, y: clamped.y / MAP_PLAN_V2.canvas.height * 100 };
}

/** Preserve relative position in the v2 room box, then clamp into v3 geometry. */
export function reprojectV2MapEntity<T extends LegacyPlacedEntity>(row: T): T {
  if (!row.room || row.x === null || row.y === null || (row.floor !== undefined && row.floor !== 2)) return row;
  const old = MAP_PLAN_V2.rooms[row.room as keyof typeof MAP_PLAN_V2.rooms];
  const next = MAP_PLAN.rooms[row.room as keyof typeof MAP_PLAN.rooms];
  if (!old || !next || Number(old.floor) !== 2 || Number(next.floor) !== 2) return row;
  const oldX = row.x * MAP_PLAN_V2.canvas.width / 100;
  const oldY = row.y * MAP_PLAN_V2.canvas.height / 100;
  const projected = {
    x: next.crop.x + (oldX - old.crop.x) / old.crop.w * next.crop.w,
    y: next.crop.y + (oldY - old.crop.y) / old.crop.h * next.crop.h,
  };
  const clamped = clampToPolygon(projected, next.polygon, next.center);
  if (!pointInPolygon(clamped, next.polygon)) throw new Error(`Migration left ${row.entity_id} outside ${row.room}`);
  return { ...row, x: clamped.x / MAP_PLAN.canvas.width * 100, y: clamped.y / MAP_PLAN.canvas.height * 100 };
}

/** Called once by map/009 migration, inside the schema ledger transaction. */
export function migrateMapPlacements(db: DB): void {
  const columns = db.query<{ name: string }, []>('PRAGMA table_info(map_entities)').all();
  const hasRoomX = columns.some(column => column.name === 'room_x');
  const hasRoomY = columns.some(column => column.name === 'room_y');
  const rows = db.query<LegacyPlacedEntity, []>(
    `SELECT entity_id, room, x, y, ${hasRoomX ? 'room_x' : 'NULL AS room_x'}, ${hasRoomY ? 'room_y' : 'NULL AS room_y'} FROM map_entities WHERE room IS NOT NULL AND x IS NOT NULL AND y IS NOT NULL ORDER BY entity_id`,
  ).all();
  for (const row of rows) {
    const next = reprojectMapEntity(row);
    db.query('UPDATE map_entities SET x = ?, y = ? WHERE entity_id = ?').run(next.x, next.y, row.entity_id);
  }
}

/** Called once by map/010 after the unchanged v1 projection. */
export function migrateRoomierMapPlacements(db: DB): void {
  const rows = db.query<LegacyPlacedEntity, []>(
    'SELECT entity_id,room,x,y FROM map_entities WHERE room IS NOT NULL AND x IS NOT NULL AND y IS NOT NULL ORDER BY entity_id',
  ).all();
  for (const row of rows) {
    const next = reprojectV1MapEntity(row);
    db.query('UPDATE map_entities SET x = ?, y = ? WHERE entity_id = ?').run(next.x, next.y, row.entity_id);
  }
}

/** Called once by map/011 after v2, in the same schema-ledger transaction. */
export function migrateSameWallsMapPlacements(db: DB): void {
  const rows = db.query<LegacyPlacedEntity, []>(
    'SELECT entity_id,room,floor,x,y FROM map_entities WHERE floor = 2 AND room IS NOT NULL AND x IS NOT NULL AND y IS NOT NULL ORDER BY entity_id',
  ).all();
  for (const row of rows) {
    const next = reprojectV2MapEntity(row);
    if (next === row) continue;
    db.query('UPDATE map_entities SET x = ?, y = ? WHERE entity_id = ?').run(next.x, next.y, row.entity_id);
  }
}

/**
 * Frozen coordinates for map/012_wall_expansion across the generic 2-floor sample house.
 * Every point lies strictly inside its room's polygon and spaces >= 64 px apart on the 1920x1080 wall.
 */
export const WALL_EXPANSION_PLACEMENTS: readonly (readonly [string, string, 1 | 2, number, number])[] = [
  ['light.dads_room_main', 'dads-room', 1, 17.3, 24.8],
  ['light.trader_jons_main', 'trader-jons', 1, 43.1, 24.8],
  ['light.kitchen_main', 'kitchen', 1, 64.2, 34.7],
  ['light.starter_garage', 'garage', 1, 78.3, 33.7],
  ['light.dads_office_overhead', 'dads-office', 1, 91.4, 37.5],
  ['light.dads_bath_vanity', 'dads-bath', 1, 10.3, 42.4],
  ['light.dads_closet_ceiling', 'dads-closet', 1, 24.8, 46.4],
  ['light.family_room_main', 'family-room', 1, 43.1, 46.4],
  ['light.hallway_main', 'hallway', 1, 18.7, 59.0],
  ['light.bathroom_vanity', 'bathroom', 1, 10.3, 55.1],
  ['light.guest_room_main', 'guest-room', 1, 16.4, 74.0],
  ['light.lizzies_room_main', 'lizzies-room', 1, 37.5, 74.0],
  ['light.living_room_main', 'living', 1, 53.6, 66.1],
  ['light.dining_room_chandelier', 'dining', 1, 65.4, 66.1],
];

/** Called once by map/012_wall_expansion, inside the schema ledger transaction. */
export function migrateWallExpansionPlacements(db: DB): void {
  const place = db.query(
    'UPDATE map_entities SET room = ?, floor = ?, x = ?, y = ?, hidden = 0 WHERE entity_id = ? AND room IS NULL',
  );
  for (const [entityId, room, floor, x, y] of WALL_EXPANSION_PLACEMENTS) {
    place.run(room, floor, x, y, entityId);
  }
}
