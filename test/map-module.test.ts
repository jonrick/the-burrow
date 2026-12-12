import {
  afterAll,
  beforeAll,
  describe,
  expect,
  test,
} from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE, hasScope, resolveActor } from '../server/auth.ts';
import { openDb, type DB } from '../server/db.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import {
  map,
  SPELL_ZONES,
} from '../server/modules/map/index.ts';
import { ROOM_ART } from '../server/modules/map/roomart.ts';
import { ROOMS } from '../server/modules/map/rooms.ts';
import { MAP_PLAN } from '../server/modules/map/plan.ts';
import {
  allMigrations,
  MODULES,
  navigation,
} from '../server/modules/index.ts';
import { FAMILY, seedUsers, userId } from '../server/seed.ts';

const M = '/api/m/map';
let tmp: string;

type App = ReturnType<typeof createApp>;

function freshDb(): DB {
  return openDb(join(tmp, `${rid('map')}.sqlite`), allMigrations());
}

function freshApp(): App {
  return createApp(join(tmp, `${rid('map-app')}.sqlite`));
}

function req(
  path: string,
  init: {
    method?: string;
    body?: unknown;
    cookie?: string;
    bearer?: string;
  } = {},
): Request {
  const headers: Record<string, string> = {
    origin: 'http://burrow.local',
    host: 'burrow.local',
  };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.cookie) headers.cookie = init.cookie;
  if (init.bearer) headers.authorization = `Bearer ${init.bearer}`;
  return new Request(`http://burrow.local${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

const call = (
  app: App,
  path: string,
  init: Parameters<typeof req>[1] = {},
) => app.fetch(req(`${M}${path}`, init));

function cookieFor(app: App, name: string): string {
  const raw = rid('map-test-session') + crypto.randomUUID().replaceAll('-', '');
  const at = new Date();
  app.db
    .query(
      `INSERT INTO sessions
         (id, user_id, created_at, expires_at, user_agent)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(
      sha256(raw),
      userId(name),
      at.toISOString(),
      new Date(at.getTime() + 60_000).toISOString(),
      'map-module-test',
    );
  return `${COOKIE}=${raw}`;
}

function bearerFor(app: App, scopes: string, boundTo: string | null = null): string {
  const raw = `map_${crypto.randomUUID().replaceAll('-', '')}`;
  app.db
    .query(
      `INSERT INTO agent_tokens
         (id, name, token_hash, scopes, user_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      rid('agent'),
      'map-test',
      sha256(raw),
      scopes,
      boundTo,
      new Date().toISOString(),
    );
  return raw;
}

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'burrow-map-module-test-'));
});

afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const EXPECTED_ROOMS = ([
  ['dads-room', "Dad's Room", 1],
  ['trader-jons', "Trader Jon's", 1],
  ['kitchen', 'Kitchen', 1],
  ['garage', 'Garage', 1],
  ['dads-office', "Dad's Office", 1],
  ['dads-bath', "Dad's Bathroom", 1],
  ['dads-closet', "Dad's Closet", 1],
  ['family-room', 'Family Room', 1],
  ['hallway', 'Hallway', 1],
  ['bathroom', 'Bathroom', 1],
  ['guest-room', 'Guest Room', 1],
  ['lizzies-room', "Lizzie's Room", 1],
  ['living', 'Living Room', 1],
  ['dining', 'Dining Room', 1],
] as const).map(([id, label, floor]) => ({ id, label, floor,
  cx: MAP_PLAN.rooms[id].center.x / MAP_PLAN.canvas.width * 100,
  cy: MAP_PLAN.rooms[id].center.y / MAP_PLAN.canvas.height * 100 }));

const EXPECTED_FLOORS = [1].map((floor) => ({
  floor,
  rooms: EXPECTED_ROOMS.filter((room) => room.floor === floor).map(
    ({ floor: _floor, ...room }) => room,
  ),
}));

describe("Marauder's Map registry contract", () => {
  test('one registered object owns every module hook, and filtering it removes all six', () => {
    const registered = MODULES.find((module) => module.id === 'map');
    expect(registered).toBe(map);
    expect(map.id).toBe('map');
    expect(map.title).toBe("The Marauder's Map");
    expect(map.nav).toEqual({
      label: "Marauder's Map",
      glyph: '🗺',
      href: '/map',
      order: 60,
    });
    expect(map.migrations.map(({ name }) => name)).toEqual([
      'map/001_map.sql',
      'map/002_hero.sql',
      'map/003_named_by.sql',
      'map/004_spells.sql',
      'map/005_dogs.sql',
      'map/006_zones.sql',
      'map/007_remote.sql',
      'map/008_drop_oath.sql',
      'map/009_house_plan',
      'map/010_roomier_plan',
      'map/011_same_walls',
      'map/012_wall_expansion',
    ]);
    expect(typeof map.widget).toBe('function');
    expect(typeof map.panel).toBe('function');
    expect(typeof map.panelApi).toBe('function');
    expect(map.exportContent(freshDb())).toEqual([
      { path: 'map/entities.json', content: '{\n  "coordinate_system": "house-plan-1067-v3",\n  "entities": []\n}\n' },
      { path: 'map/spells.json', content: '[]\n' },
      { path: 'map/dog-sightings.json', content: '[]\n' },
    ]);
    expect(map.widget({ db: freshDb(), userId: '', today: new Date() })).toEqual({
      candles: 0,
      quiet: true,
    });
    expect(map.panel?.({ db: freshDb(), userId: '', today: new Date() })).toEqual({
      floors: EXPECTED_FLOORS,
      roomArt: ROOM_ART,
      devices: [],
      spells: [],
      spellZones: SPELL_ZONES,
      dogs: { room: 'living', at: null, mode: 'den' },
    });

    expect(
      map.routes.map(({ method, path, scope, admin }) => ({
        method,
        path,
        scope,
        admin,
      })),
    ).toEqual([
      { method: 'POST', path: '/dinner', scope: 'map:write', admin: true },
      { method: 'GET', path: '/controls', scope: 'map:read', admin: undefined },
      { method: 'POST', path: '/controls/claim', scope: 'map:write', admin: undefined },
      { method: 'POST', path: '/controls/renew', scope: 'map:write', admin: undefined },
      { method: 'POST', path: '/controls/release', scope: 'map:write', admin: undefined },
      { method: 'POST', path: '/power', scope: 'map:write', admin: undefined },
      { method: 'POST', path: '/light', scope: 'map:write', admin: undefined },
      { method: 'POST', path: '/media/settings', scope: 'map:write', admin: undefined },
      { method: 'GET', path: '/artwork/:entityId', scope: 'map:read', admin: undefined },
      { method: 'GET', path: '/music/library', scope: 'map:read', admin: undefined },
      { method: 'GET', path: '/music/search', scope: 'map:read', admin: undefined },
      { method: 'POST', path: '/music/play', scope: 'map:write', admin: undefined },
      { method: 'POST', path: '/music/control', scope: 'map:write', admin: undefined },
      {
        method: 'GET',
        path: '/state',
        scope: 'map:read',
        admin: undefined,
      },
      {
        method: 'POST',
        path: '/toggle',
        scope: 'map:write',
        admin: undefined,
      },
      {
        method: 'POST',
        path: '/media',
        scope: 'map:write',
        admin: undefined,
      },
      {
        method: 'POST',
        path: '/remote',
        scope: 'map:write',
        admin: undefined,
      },
      {
        method: 'GET',
        path: '/snapshot/:entityId',
        scope: 'map:read',
        admin: undefined,
      },
      {
        method: 'GET',
        path: '/stream/:entityId',
        scope: 'map:read',
        admin: undefined,
      },
      {
        method: 'GET',
        path: '/mapping',
        scope: 'map:read',
        admin: true,
      },
      {
        method: 'POST',
        path: '/mapping',
        scope: 'map:write',
        admin: true,
      },
      {
        method: 'POST',
        path: '/mapping/refresh',
        scope: 'map:write',
        admin: true,
      },
      {
        method: 'POST',
        path: '/spells',
        scope: 'map:write',
        admin: true,
      },
      {
        method: 'POST',
        path: '/spells/cast',
        scope: 'map:write',
        admin: undefined,
      },
      {
        method: 'PATCH',
        path: '/spells/:id',
        scope: 'map:write',
        admin: true,
      },
      {
        method: 'DELETE',
        path: '/spells/:id',
        scope: 'map:write',
        admin: true,
      },
    ]);

    const without = MODULES.filter((module) => module.id !== 'map');
    const filteredDb = openDb(
      join(tmp, `${rid('without-map')}.sqlite`),
      allMigrations(without),
    );
    expect(navigation().some((entry) => entry.href === '/map')).toBe(true);
    expect(navigation(without).some((entry) => entry.href === '/map')).toBe(false);
    expect(
      allMigrations(without).some((migration) =>
        migration.name.startsWith('map/'),
      ),
    ).toBe(false);
    expect(
      filteredDb
        .query<{ name: string }, []>(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'map_%'",
        )
        .all(),
    ).toEqual([]);
    expect(without.some((module) => module.widget === map.widget)).toBe(false);
    expect(without.some((module) => module.panel === map.panel)).toBe(false);
    expect(without.some((module) => module.panelApi === map.panelApi)).toBe(false);
    expect(
      without.some((module) => module.exportContent === map.exportContent),
    ).toBe(false);
    expect(
      without
        .flatMap((module) => module.routes)
        .some((route) => map.routes.includes(route)),
    ).toBe(false);
  });

  test('schema has the exact entity columns and kind set, with no oath table', () => {
    const db = freshDb();
    seedUsers(db);
    const entityColumns = db
      .query<{ name: string }, []>('PRAGMA table_info(map_entities)')
      .all()
      .map((column) => column.name);

    expect(entityColumns).toEqual([
      'entity_id',
      'room',
      'floor',
      'x',
      'y',
      'kind',
      'display_name',
      'hidden',
      'placed_by',
      'updated_at',
      'hero',
      'room_x',
      'room_y',
      'named_by',
      'drive_by',
    ]);
    expect(
      db
        .query<{ name: string; pk: number }, []>(
          'PRAGMA table_info(map_entities)',
        )
        .all()
        .filter((column) => column.pk)
        .map(({ name, pk }) => ({ name, pk })),
    ).toEqual([{ name: 'entity_id', pk: 1 }]);
    expect(db.query('PRAGMA table_info(map_oath)').all()).toEqual([]);

    const at = '2026-07-30T12:00:00.000Z';
    for (const kind of [
      'light',
      'switch',
      'media',
      'camera',
      'door',
      'motion',
      'temp',
    ]) {
      db.query(
        `INSERT INTO map_entities
           (entity_id, kind, display_name, updated_at)
         VALUES (?, ?, ?, ?)`,
      ).run(`entity-${kind}`, kind, kind, at);
    }
    expect(() =>
      db
        .query(
          `INSERT INTO map_entities
             (entity_id, kind, display_name, updated_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run('entity-lock', 'lock', 'Lock', at),
    ).toThrow();

  });

  test('the room constant preserves the 19 frozen ids', () => {
    expect(ROOMS).toEqual(EXPECTED_ROOMS);
    expect(ROOMS.filter((room) => room.floor === 1)).toHaveLength(10);
    expect(ROOMS.filter((room) => room.floor === 2)).toHaveLength(9);
  });
});

describe("Marauder's Map state without an entrance", () => {
  test('first state carries both floors and devices without an oath key', async () => {
    const app = freshApp();
    seedUsers(app.db);
    for (const name of ['Alex', 'Nora']) {
      const response = await call(app, '/state', { cookie: cookieFor(app, name) });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        floors: EXPECTED_FLOORS,
        roomArt: ROOM_ART,
        devices: [],
        spells: [],
        spellZones: SPELL_ZONES,
        dogs: { room: 'living', at: null, mode: 'den' },
        ...(name === 'Alex' ? { dinner: { ready: false } } : {}),
      });
    }
    app.db.close();
  });

  test('all eight family actors derive map read and write scopes from registration', async () => {
    const app = freshApp();
    seedUsers(app.db);
    for (const person of FAMILY) {
      const request = req(`${M}/state`, { cookie: cookieFor(app, person.name) });
      const actor = resolveActor(app.db, request);
      expect(actor.kind).toBe('user');
      expect(hasScope(actor, 'map:read')).toBe(true);
      expect(hasScope(actor, 'map:write')).toBe(true);
      expect((await app.fetch(request)).status).toBe(200);
    }
    app.db.close();
  });

  test('the oath route is unknown for members and bound agents; agent state remains person-bound', async () => {
    const app = freshApp();
    seedUsers(app.db);
    const token = bearerFor(app, 'map:read map:write', userId('Nora'));
    const unbound = bearerFor(app, 'map:read map:write');
    const nora = encodeURIComponent(userId('Nora'));
    const maya = encodeURIComponent(userId('Maya'));
    expect((await call(app, '/state', { bearer: token })).status).toBe(200);
    expect((await call(app, `/state?user=${nora}`, { bearer: token })).status).toBe(200);
    expect((await call(app, `/state?user=${maya}`, { bearer: token })).status).toBe(403);
    expect((await call(app, `/state?user=${nora}`, { bearer: unbound })).status).toBe(403);
    expect((await call(app, '/oath', { method: 'POST', bearer: token })).status).toBe(404);
    expect((await call(app, '/oath', { method: 'POST', cookie: cookieFor(app, 'Alex') })).status).toBe(404);
    expect(app.db.query('PRAGMA table_info(map_oath)').all()).toEqual([]);
    app.db.close();
  });

  test('the next boot drops legacy oath rows once and later boots leave the migration applied', () => {
    const freshPath = join(tmp, `${rid('map-fresh-boots')}.sqlite`);
    const fresh = openDb(freshPath, allMigrations());
    const snapshot = (db: DB) => {
      const tables = db.query<{ name: string; sql: string }, []>(
        "SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name",
      ).all();
      expect(tables.length).toBeGreaterThan(0);
      return {
        tables,
        counts: tables.map(({ name }) => [name, db.query<{ n: number }, []>(
          `SELECT COUNT(*) AS n FROM "${name.replaceAll('"', '""')}"`,
        ).get()!.n]),
        migrations: db.query('SELECT * FROM _migrations ORDER BY name').all(),
      };
    };
    const before = snapshot(fresh);
    expect(before.tables.filter(table => table.name.startsWith('map_')).map(table => table.name))
      .toEqual(['map_dog_sightings', 'map_entities', 'map_spells']);
    fresh.close();
    const secondBoot = openDb(freshPath, allMigrations());
    expect(snapshot(secondBoot)).toEqual(before);
    secondBoot.close();

    const path = join(tmp, `${rid('map-legacy-oath')}.sqlite`);
    const legacyMigrations = allMigrations().filter((migration) => migration.name !== 'map/008_drop_oath.sql');
    const legacy = openDb(path, legacyMigrations);
    // The schema no longer creates the retired table, even without its drop migration.
    expect(legacy.query('PRAGMA table_info(map_oath)').all()).toEqual([]);
    legacy.exec(`CREATE TABLE map_oath (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day TEXT NOT NULL,
      sworn_at TEXT NOT NULL,
      PRIMARY KEY (user_id, day)
    )`);
    seedUsers(legacy);
    legacy.query('INSERT INTO map_oath (user_id, day, sworn_at) VALUES (?, ?, ?)').run(
      userId('Nora'), '2026-07-30', '2026-07-30T13:05:00.000Z',
    );
    expect(legacy.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM map_oath').get()?.n).toBe(1);
    legacy.close();
    for (let boot = 0; boot < 2; boot++) {
      const db = openDb(path, allMigrations());
      expect(db.query('PRAGMA table_info(map_oath)').all()).toEqual([]);
      expect(db.query<{ n: number }, []>(
        "SELECT COUNT(*) AS n FROM _migrations WHERE name = 'map/008_drop_oath.sql'",
      ).get()?.n).toBe(1);
      db.close();
    }
  });
});
