#!/usr/bin/env bun
/**
 * Apply an exported floorplan JSON (default: data/map-plan.json) to all
 * Rickmoor map files:
 *   - server/modules/map/plan.ts
 *   - server/modules/map/rooms.ts
 *   - client/src/wall/map/plan-ink.ts
 *   - client/public/map/plan/floor-1.svg
 *   - client/public/map/plan/rooms/<id>.svg
 *   - client/public/map/plan-still-f1.svg & plan-still-f2.svg
 *
 * Usage:
 *   bun tools/apply-map-plan.ts
 *   bun tools/apply-map-plan.ts C:\Users\Mega\Downloads\map-plan.json
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

type Point = { x: number; y: number };
type PlanRoom = {
  id: string;
  label: string;
  floor: 1 | 2;
  polygon: Point[];
  center: Point;
  crop: { x: number; y: number; w: number; h: number };
};
type PlanWall = { id: string; x1: number; y1: number; x2: number; y2: number };
type PlanDoor = {
  id: string;
  hx: number;
  hy: number;
  lx: number;
  ly: number;
  sx: number;
  sy: number;
  sweep: 0 | 1;
};
type PlanFurniture = {
  tag: 'path' | 'rect' | 'circle' | 'ellipse';
  d?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rx?: number;
  ry?: number;
  cx?: number;
  cy?: number;
  r?: number;
  transform?: string;
  tone?: string;
  w?: number;
  fill?: true;
  cap?: string;
  at?: number;
};
type MapOpening = {
  id: string;
  kind: string;
  x: number;
  z: number;
  w: number;
  yaw: number;
  wall: string;
};
type CanonicalMapPlan = {
  version: number;
  canvas: { width: number; height: number; scale: number; minX: number; minZ: number };
  rooms: PlanRoom[];
  walls: PlanWall[];
  doors: PlanDoor[];
  furniture: PlanFurniture[];
  openings?: MapOpening[];
};

const ROOT = resolve(import.meta.dir, '..');
const DEFAULT_JSON = join(ROOT, 'data', 'map-plan.json');
const srcArg = process.argv[2] ? resolve(process.argv[2]) : DEFAULT_JSON;

if (!existsSync(srcArg)) {
  console.error(`File not found: ${srcArg}`);
  process.exit(1);
}

const rawText = readFileSync(srcArg, 'utf8');
const data = JSON.parse(rawText) as CanonicalMapPlan;

if (!Array.isArray(data.rooms) || data.rooms.length === 0) {
  console.error('Invalid map-plan.json: "rooms" must be a non-empty array.');
  process.exit(1);
}

// Persist canonical copy into data/map-plan.json when applied from another path (e.g. Downloads)
if (resolve(srcArg) !== resolve(DEFAULT_JSON)) {
  writeFileSync(DEFAULT_JSON, JSON.stringify(data, null, 2) + '\n');
}

const canvas = data.canvas ?? { width: 1067, height: 1067, scale: 40, minX: -13.35, minZ: -13.35 };

// 1. server/modules/map/plan.ts
const roomsObj: Record<string, { floor: 1 | 2; polygon: Point[]; center: Point; crop: { x: number; y: number; w: number; h: number } }> = {};
const sourceRoomMap1: Record<string, string> = {};
for (const r of data.rooms) {
  roomsObj[r.id] = {
    floor: r.floor ?? 1,
    polygon: r.polygon,
    center: r.center,
    crop: r.crop,
  };
  if ((r.floor ?? 1) === 1) sourceRoomMap1[r.id] = r.id;
}

// Keep openings aligned with front_door / garage_doorway when present in doors
const toWorld = (px: number, py: number) => ({
  x: Number((px / canvas.scale + canvas.minX).toFixed(3)),
  z: Number((py / canvas.scale + canvas.minZ).toFixed(3)),
});
const openings1: MapOpening[] = (data.openings ?? []).map((o) => {
  const door = data.doors.find((d) => d.id === o.id);
  if (!door) return o;
  const w = toWorld((door.hx + door.sx) / 2, (door.hy + door.sy) / 2);
  return { ...o, x: w.x, z: w.z };
});

const mapPlanObj = {
  canvas,
  floors: {
    '1': { image: '/map/plan/floor-1.svg' },
    '2': { image: '/map/flat-f2.webp' },
  },
  rooms: roomsObj,
  openings: {
    '1': openings1,
    '2': [],
  },
  stairOpening: { '1': [], '2': [] },
  furniture: { '1': [], '2': [] },
  sourceRoomMap: {
    '1': sourceRoomMap1,
    '2': {},
  },
  garage: { x: 5.65, z: -9.85, w: 3.75, d: 11 },
  porch: { x: -0.6, z: 6.9, w: 6.25, d: 1.5 },
};

writeFileSync(
  join(ROOT, 'server/modules/map/plan.ts'),
  `/** Generated 1-floor Rickmoor house plan (${data.rooms.length} rooms). */\nexport const MAP_PLAN = ${JSON.stringify(mapPlanObj, null, 2)} as const;\n`,
);

// 2. server/modules/map/rooms.ts
const roomLabelsCode = data.rooms
  .map((r) => `  [${JSON.stringify(r.id)}, ${JSON.stringify(r.label)}],`)
  .join('\n');

const roomsTs = `import { MAP_PLAN } from './plan.ts';

export type MapRoom = {
  id: string;
  label: string;
  floor: 1 | 2;
  cx: number;
  cy: number;
};

const ROOM_LABELS = [
${roomLabelsCode}
] as const;

export const ROOMS: readonly MapRoom[] = ROOM_LABELS.map(([id, label]) => {
  const geometry = MAP_PLAN.rooms[id as keyof typeof MAP_PLAN.rooms];
  if (!geometry) throw new Error(\`No generated Map room: \${id}\`);
  return { id, label, floor: geometry.floor,
    cx: geometry.center.x / MAP_PLAN.canvas.width * 100,
    cy: geometry.center.y / MAP_PLAN.canvas.height * 100 };
});

export const ROOM_BY_ID: ReadonlyMap<string, MapRoom> = new Map(
  ROOMS.map((room) => [room.id, room]),
);

export type MapArea = {
  id: string;
  label: string;
};

// Zones a spell can apply to that are bigger than one room but smaller than
// the whole house. Ids share a namespace with ROOMS ids and must not collide.
export const AREAS = [
  { id: 'downstairs', label: 'Downstairs' },
  { id: 'upstairs', label: 'Upstairs' },
  { id: 'outside', label: 'Outside' },
] as const satisfies readonly MapArea[];
`;
writeFileSync(join(ROOT, 'server/modules/map/rooms.ts'), roomsTs);

// 3. client/src/wall/map/plan-ink.ts
const floor1Shapes: Record<string, unknown>[] = [];
for (const w of data.walls) {
  floor1Shapes.push({
    tag: 'path',
    d: `M${w.x1} ${w.y1}L${w.x2} ${w.y2}`,
    tone: 'wall',
    w: 5,
    cap: 'square',
    wall: w.id,
    main: true,
    at: Math.min(w.y1, w.y2),
  });
}
for (const d of data.doors) {
  const r = Math.round(Math.hypot(d.lx - d.hx, d.ly - d.hy) * 100) / 100;
  const at = Math.min(d.hy, d.ly, d.sy);
  floor1Shapes.push(
    { tag: 'path', d: `M${d.hx} ${d.hy}L${d.lx} ${d.ly}`, tone: 'window', w: 2.083, at },
    { tag: 'path', d: `M${d.sx} ${d.sy}A${r} ${r} 0 0 ${d.sweep} ${d.lx} ${d.ly}`, tone: 'window', w: 0.917, at },
    { tag: 'circle', cx: d.hx, cy: d.hy, r: 1.417, tone: 'window', w: 1.25, fill: true, at },
  );
}
for (const f of data.furniture) {
  const at = f.at ?? f.y ?? (f.cy !== undefined && f.r !== undefined ? f.cy - f.r : 0);
  floor1Shapes.push({
    ...f,
    tone: 'furniture',
    w: f.w ?? 1.25,
    at,
  });
}

const planInkTs = `/**
 * The plan ink for the wall's Map: every visible stroke of Rickmoor's Floor 1 plan,
 * so the floor can draw them one by one.
 */
export type PlanInkTone = 'wall' | 'rail' | 'window' | 'furniture' | 'faint';
export type PlanInkShape = {
  tag: 'path' | 'rect' | 'circle' | 'ellipse';
  d?: string; x?: number; y?: number; width?: number; height?: number;
  rx?: number; ry?: number; cx?: number; cy?: number; r?: number;
  transform?: string;
  tone: PlanInkTone;
  /** stroke-width in canvas units */
  w: number;
  fill?: true;
  cap?: string;
  wall?: string;
  main?: true;
  at: number;
};

export const PLAN_INK: Record<1 | 2, readonly PlanInkShape[]> = {
  1: [
${floor1Shapes.map((s) => '    ' + JSON.stringify(s)).join(',\n')}
  ],
  2: [],
};
`;
writeFileSync(join(ROOT, 'client/src/wall/map/plan-ink.ts'), planInkTs);

// 4. client/public/map/plan/floor-1.svg & rooms/*.svg
const esc = (v: string | number) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

const furnSvg = data.furniture.map((f) => {
  if (f.tag === 'path') return `  <path d="${esc(f.d ?? '')}"/>`;
  if (f.tag === 'rect') {
    const rx = f.rx !== undefined ? ` rx="${f.rx}"` : '';
    const ry = f.ry !== undefined ? ` ry="${f.ry}"` : '';
    return `  <rect x="${f.x}" y="${f.y}" width="${f.width}" height="${f.height}"${rx}${ry}/>`;
  }
  if (f.tag === 'circle') return `  <circle cx="${f.cx}" cy="${f.cy}" r="${f.r}"/>`;
  return `  <ellipse cx="${f.cx}" cy="${f.cy}" rx="${f.rx}" ry="${f.ry}"/>`;
}).join('\n');

const wallsSvg = data.walls
  .map((w) => `  <path data-wall="${esc(w.id)}" d="M${w.x1} ${w.y1}L${w.x2} ${w.y2}"/>`)
  .join('\n');

const doorsSvg = data.doors.map((d) => {
  const r = Math.round(Math.hypot(d.lx - d.hx, d.ly - d.hy) * 100) / 100;
  return `<g data-opening="${esc(d.id)}" data-kind="door">
  <path data-door-leaf="${esc(d.id)}" d="M${d.hx} ${d.hy}L${d.lx} ${d.ly}" stroke-width="2.083"/>
  <path data-door-swing="${esc(d.id)}" d="M${d.sx} ${d.sy}A${r} ${r} 0 0 ${d.sweep} ${d.lx} ${d.ly}" stroke-width="0.917"/>
  <circle cx="${d.hx}" cy="${d.hy}" r="1.417" fill="#625647"/>
</g>`;
}).join('\n');

const innerLayers = `<rect x="0" y="0" width="${canvas.width}" height="${canvas.height}" fill="#f7f1e6"/>
<g fill="none" stroke="#625647" stroke-width="1.25" opacity="0.72">
${furnSvg}
</g>
<g fill="none" stroke="#2d2923" stroke-width="5" stroke-linecap="square">
${wallsSvg}
</g>
<g fill="none" stroke="#625647" stroke-width="1.667">
${doorsSvg}
</g>`;

const planDir = join(ROOT, 'client/public/map/plan');
const roomsDir = join(planDir, 'rooms');
mkdirSync(roomsDir, { recursive: true });

writeFileSync(
  join(planDir, 'floor-1.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" pointer-events="none">\n${innerLayers}\n</svg>\n`,
);

for (const file of readdirSync(roomsDir)) {
  if (file.endsWith('.svg')) unlinkSync(join(roomsDir, file));
}
for (const r of data.rooms) {
  const { x, y, w, h } = r.crop;
  writeFileSync(
    join(roomsDir, `${r.id}.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}" pointer-events="none">\n${innerLayers}\n</svg>\n`,
  );
}

// 5. Regenerate plan-still-f1.svg and plan-still-f2.svg using fresh inkTokens + floor1Shapes
const tokensCss = readFileSync(join(ROOT, 'design/tokens.css'), 'utf8');
const { inkTokens } = await import('../client/src/wall/map/plan-still.ts');
const ink = inkTokens(tokensCss);

const NIB: Record<string, number> = { wall: 1.2, window: 0.75, rail: 0.8, furniture: 0.45, faint: 0.4 };
const STILL_TONES = new Set(['furniture', 'faint', 'rail']);
const WAVER = { baseFrequency: '0.022', numOctaves: 2, scale: 3.2, seed: (f: 1 | 2) => f * 7 + 3 };

function renderStill(floor: 1 | 2, shapesList: Record<string, unknown>[]) {
  const shapes = shapesList
    .filter((s) => STILL_TONES.has(String(s.tone)))
    .map((s) => {
      const tone = String(s.tone);
      const sw = Math.round(Number(s.w ?? 1.25) * (NIB[tone] ?? 0.45) * 1000) / 1000;
      const style = tone === 'rail'
        ? `stroke="${ink.ink}" fill="${s.fill ? ink.ink : 'none'}"`
        : `stroke="${ink.fine}" stroke-opacity="${tone === 'faint' ? '.3' : '.4'}" fill="none"`;
      const attrs = [`${style} stroke-width="${sw}"`];
      if (s.cap) attrs.push(`stroke-linecap="${esc(String(s.cap))}"`);
      if (s.transform) attrs.push(`transform="${esc(String(s.transform))}"`);
      const at = attrs.join(' ');
      if (s.tag === 'path') return `<path ${at} d="${esc(String(s.d ?? ''))}"/>`;
      if (s.tag === 'rect') return `<rect ${at} x="${s.x}" y="${s.y}" width="${s.width}" height="${s.height}"${s.rx !== undefined ? ` rx="${s.rx}"` : ''}${s.ry !== undefined ? ` ry="${s.ry}"` : ''}/>`;
      if (s.tag === 'circle') return `<circle ${at} cx="${s.cx}" cy="${s.cy}" r="${s.r}"/>`;
      return `<ellipse ${at} cx="${s.cx}" cy="${s.cy}" rx="${s.rx}" ry="${s.ry}"/>`;
    });
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1067 1067" width="1067" height="1067">`,
    `<defs><filter id="w" x="-2%" y="-2%" width="104%" height="104%" filterUnits="objectBoundingBox" color-interpolation-filters="sRGB">`,
    `<feTurbulence type="fractalNoise" baseFrequency="${WAVER.baseFrequency}" numOctaves="${WAVER.numOctaves}" seed="${WAVER.seed(floor)}" result="n"/>`,
    `<feDisplacementMap in="SourceGraphic" in2="n" scale="${WAVER.scale}" xChannelSelector="R" yChannelSelector="G"/>`,
    `</filter></defs>`,
    `<g filter="url(#w)" stroke-linejoin="round">`,
    ...shapes,
    `</g></svg>`,
    '',
  ].join('\n');
}

writeFileSync(join(ROOT, 'client/public/map/plan-still-f1.svg'), renderStill(1, floor1Shapes));
writeFileSync(join(ROOT, 'client/public/map/plan-still-f2.svg'), renderStill(2, []));

console.log(`Applied ${srcArg} -> updated plan.ts, rooms.ts, plan-ink.ts, floor-1.svg, ${data.rooms.length} room SVGs, and plan-still-f{1,2}.svg.`);
