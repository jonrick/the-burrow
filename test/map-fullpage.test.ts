import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAP_PLAN } from '../server/modules/map/plan.ts';
import {
  houseBox,
  houseCanvasStyle,
  mapPointToHouse,
  readMapFloor,
  writeMapFloor,
  createMapUnfoldGate,
  fitFloorWidth,
  MAP_HOUSE_BOX,
  MAP_NATIVE_CROP_WIDTH,
} from '../client/src/screens/map-house.ts';
import { keeperMapPoint } from '../client/src/screens/KeeperMap.tsx';

const source = (path: string) => readFileSync(join(import.meta.dir, '..', path), 'utf8');

describe('full page map', () => {
  test('one plan-derived crop contains every polygon with margin on all sides', () => {
    const box = houseBox(MAP_PLAN);
    const points = Object.values(MAP_PLAN.rooms).flatMap(
      (room) => room.polygon as readonly { x: number; y: number }[],
    );
    expect(points.length).toBeGreaterThan(20);
    for (const point of points) {
      expect(point.x).toBeGreaterThan(box.x);
      expect(point.x).toBeLessThan(box.x + box.w);
      expect(point.y).toBeGreaterThan(box.y);
      expect(point.y).toBeLessThan(box.y + box.h);
    }
    expect(box.w).toBeLessThan(MAP_PLAN.canvas.width);
    expect(box.h).toBeLessThan(MAP_PLAN.canvas.height);
    const minY = Math.min(...points.map((point) => point.y));
    const houseSpan = Math.max(
      Math.max(...points.map((point) => point.x)) - Math.min(...points.map((point) => point.x)),
      Math.max(...points.map((point) => point.y)) - minY,
    );
    expect(minY - box.y).toBeGreaterThan(0);
    expect(minY - box.y).toBeLessThan(houseSpan * .015);
    const changed = {
      ...MAP_PLAN,
      rooms: {
        ...MAP_PLAN.rooms,
        garage: {
          ...MAP_PLAN.rooms.garage,
          polygon: MAP_PLAN.rooms.garage.polygon.map((point) => ({ ...point, x: point.x - 600 })),
        },
      },
    };
    expect(houseBox(changed)).not.toEqual(box);
  });

  test('the single canvas transform and point conversion agree for every room centre', () => {
    const box = houseBox(MAP_PLAN);
    const style = houseCanvasStyle(MAP_PLAN.canvas, box);
    expect(style.width).toBe(`${MAP_PLAN.canvas.width / box.w * 100}%`);
    expect(style.left).toBe(`${-box.x / box.w * 100}%`);
    for (const room of Object.values(MAP_PLAN.rooms)) {
      const mapped = mapPointToHouse(room.center, box);
      expect(mapped.x).toBeGreaterThan(0);
      expect(mapped.x).toBeLessThan(100);
      expect(mapped.y).toBeGreaterThan(0);
      expect(mapped.y).toBeLessThan(100);
      const originalX = box.x + mapped.x / 100 * box.w;
      const originalY = box.y + mapped.y / 100 * box.h;
      expect(originalX).toBeCloseTo(room.center.x, 8);
      expect(originalY).toBeCloseTo(room.center.y, 8);
      const polygon = room.polygon as readonly { x: number; y: number }[];
      const projected = polygon.map((point) => mapPointToHouse(point, box));
      expect(mapped.x).toBeGreaterThanOrEqual(Math.min(...projected.map((point) => point.x)));
      expect(mapped.x).toBeLessThanOrEqual(Math.max(...projected.map((point) => point.x)));
      expect(mapped.y).toBeGreaterThanOrEqual(Math.min(...projected.map((point) => point.y)));
      expect(mapped.y).toBeLessThanOrEqual(Math.max(...projected.map((point) => point.y)));
    }
  });

  test('a worked crop transforms all four canvas edges, including vertical placement', () => {
    expect(houseCanvasStyle(
      { width: 200, height: 100 },
      { x: 25, y: 10, w: 100, h: 50 },
    )).toEqual({ width: '200%', height: '200%', left: '-25%', top: '-20%' });
  });

  test('Keeper pointer positions invert the visible crop into plan coordinates', () => {
    const box = houseBox(MAP_PLAN);
    const bounds = { left: 10, top: 20, width: 200, height: 300 };
    const centre = keeperMapPoint(bounds, 110, 170, box);
    expect(centre.x).toBeCloseTo((box.x + box.w / 2) / MAP_PLAN.canvas.width * 100, 2);
    expect(centre.y).toBeCloseTo((box.y + box.h / 2) / MAP_PLAN.canvas.height * 100, 2);
  });

  test('floor preference survives switching and storage access failures', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    };
    expect(readMapFloor(storage)).toBe(1);
    writeMapFloor(storage, 2);
    expect(readMapFloor(storage)).toBe(2);
    const throwing = {
      getItem: (): string => { throw new Error('denied'); },
      setItem: (): void => { throw new Error('denied'); },
    };
    expect(readMapFloor(throwing)).toBe(1);
    expect(() => writeMapFloor(throwing, 2)).not.toThrow();
  });

  test('unfold is claimed only once and reduced motion skips it', () => {
    const gate = createMapUnfoldGate();
    expect(gate.claim(true)).toBe(false);
    expect(gate.claim(false)).toBe(false);
    const normal = createMapUnfoldGate();
    expect(normal.claim(false)).toBe(true);
    expect(normal.claim(false)).toBe(false);
  });

  test('unfold overlay stays through panel events, then unmounts at its own animation end', () => {
    const gate = createMapUnfoldGate();
    expect(gate.claim(false)).toBe(true);
    expect(gate.finish('map-unfold-panel', false)).toBe(true);
    expect(gate.finish('map-unfold-clear', false)).toBe(true);
    expect(gate.finish('map-unfold-clear', true)).toBe(false);
    expect(gate.claim(false)).toBe(false);
  });

  test('all three floor surfaces share the crop, and live content is never inside fold panels', () => {
    const map = source('client/src/screens/Map.tsx');
    const panel = source('client/src/screens/PanelMap.tsx');
    const keeper = source('client/src/screens/KeeperMap.tsx');
    expect(map).toContain('houseCanvasStyle(');
    expect(panel).toContain('houseCanvasStyle(');
    expect(keeper).toContain('houseCanvasStyle(');
    expect(map).toContain('className="map-plan-canvas"');
    expect(map).toContain('className="map-unfold"');
    expect(map.indexOf('className="map-unfold"')).toBeGreaterThan(map.indexOf('className="map-floors"'));
    expect(map).not.toMatch(/map-seal|map-oath|press.and.hold/i);
  });

  test('the sheet escapes shell padding and the fold is short, passive, and motion-aware', () => {
    const css = source('client/src/app.css');
    const screen = css.match(/^\.map-screen\s*\{([^}]*)\}/m)?.[1];
    expect(screen).toBeDefined();
    expect(screen).toContain('min-height: 100dvh');
    expect(screen).toContain('background-color: var(--surface)');
    expect(screen).toContain('color: var(--ink)');
    expect(screen).not.toMatch(/border-radius|box-shadow|border:/);
    expect(css).toMatch(/\.main:has\(> \.map-screen\)\s*\{\s*padding:\s*0;/);
    expect(css).toMatch(/\.map-unfold\s*\{[^}]*pointer-events:\s*none;[^}]*\.9s/s);
    expect(css).toMatch(/\.map-unfold\s*\{[^}]*overflow:\s*clip;/s);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.map-unfold/s);
  });

  test('one selected floor fills the sheet at every width and switches gently', () => {
    const css = source('client/src/app.css');
    const map = source('client/src/screens/Map.tsx');
    expect(css).toMatch(/^\.map-floors\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/m);
    expect(css).not.toMatch(/^\.map-floors\s*\{[^}]*repeat\(2,/m);
    expect(css).toMatch(/^\.map-floor-switch\s*\{[^}]*display:\s*flex/m);
    expect(css).toMatch(/^\.map-floor-slot\[data-selected='false'\]\s*\{[^}]*display:\s*none/m);
    expect(css).toMatch(/^\.map-floor-slot\[data-switching='true'\]\s*\{[^}]*\.3s/m);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*\.map-floor-slot\[data-switching='true'\]\s*\{\s*animation:\s*none/);
    expect(map).toContain('data-switching={');
    expect(map).toContain('writeMapFloor(window.localStorage, floor)');
    expect(source('client/src/screens/PanelMap.tsx')).toContain('<MapPresentation');
  });

  test('the sticky switch has a parchment surface and no unintended scroll ancestor', () => {
    const css = source('client/src/app.css');
    const declaration = (selector: string) => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const block = css.match(new RegExp(`^${escaped}\\s*\\{([^}]*)\\}`, 'm'))?.[1];
      expect(block).toBeDefined();
      return block ?? '';
    };
    expect(declaration('.map-floor-switch')).toMatch(/position:\s*sticky;[^}]*top:\s*0;/);
    expect(declaration('.map-floor-switch')).toMatch(/background(?:-color)?:\s*var\(--surface\)/);
    expect(declaration('.app')).toContain('overflow-x: clip');
    for (const ancestor of ['.map-screen', '.map-parchment']) {
      expect(declaration(ancestor)).not.toMatch(/overflow(?:-[xy])?:\s*(?:auto|scroll|hidden)/);
    }
    expect(declaration('.map-panel-full')).toContain('overflow-y: auto');
  });

  test('floor views let the sheet show through and the parchment asset is present', () => {
    const css = source('client/src/app.css');
    for (const name of ['map-floor-slot', 'map-floor', 'map-plan', 'map-floor-art']) {
      const declarations = css.match(new RegExp(`^\\.${name}\\s*\\{([^}]*)\\}`, 'm'))?.[1];
      expect(declarations).toBeDefined();
      expect(declarations).not.toMatch(/background|border(?=\s*:)|box-shadow/);
    }
    expect(css).toContain("url('/map/parchment.webp')");
    expect(css).toMatch(/background-size:\s*cover/);
    const art = readFileSync(join(import.meta.dir, '..', 'client/public/map/parchment.webp'));
    expect(art.subarray(0, 4).toString()).toBe('RIFF');
    expect(art.subarray(8, 12).toString()).toBe('WEBP');
  });

  // Alex, 2026-09-30: "the map on the desktop, it's a bit much. It's a bit
  // too big when I'm on the browser. The phone is great." He picked "Fit the
  // screen": on a desktop the whole floor fits in the window.
  test('on a desktop the floor fits both the sheet width and the height under the switch', () => {
    const aspect = MAP_HOUSE_BOX.w / MAP_HOUSE_BOX.h;
    expect(MAP_NATIVE_CROP_WIDTH).toBeCloseTo(2048 * MAP_HOUSE_BOX.w / MAP_PLAN.canvas.width, 8);
    // Common desktop windows: sheet width and the height left under the
    // masthead, switch and floor title, with a gap at the bottom.
    for (const [sheet, left] of [[983, 400], [1133, 580], [1596, 760], [700, 2000], [3000, 3000]] as const) {
      const width = fitFloorWidth(sheet, left);
      expect(width).toBeLessThanOrEqual(sheet);
      expect(width).toBeLessThanOrEqual(MAP_NATIVE_CROP_WIDTH);
      expect(width / aspect, `height at ${sheet}x${left}`).toBeLessThanOrEqual(left + 1e-9);
      // The largest size that fits: one of the three limits is met.
      expect(Math.min(sheet - width, MAP_NATIVE_CROP_WIDTH - width, left - width / aspect)).toBeCloseTo(0, 8);
    }
    expect(fitFloorWidth(983, 400)).toBeCloseTo(400 * aspect, 8);
    expect(fitFloorWidth(700, 2000)).toBe(700);
    expect(fitFloorWidth(3000, 3000)).toBeCloseTo(MAP_NATIVE_CROP_WIDTH, 8);
    expect(fitFloorWidth(900, -50)).toBe(0);
  });

  test('the desktop fit lives above the phone breakpoint only, and the phone rule is untouched', () => {
    const css = source('client/src/app.css').split("/* ---------------- the Marauder's Map ---------------- */")[1] ?? '';
    expect(css.length).toBeGreaterThan(2_000);
    const block = (header: string) => {
      const at = css.indexOf(header);
      expect(at, header).toBeGreaterThanOrEqual(0);
      let depth = 0;
      for (let i = css.indexOf('{', at); i < css.length; i++) {
        if (css[i] === '{') depth++;
        else if (css[i] === '}' && --depth === 0) return css.slice(at, i + 1);
      }
      return '';
    };
    const desktop = block('@media (min-width: 981px)');
    expect(desktop).toMatch(/\.map-plan\s*\{[^}]*width:\s*min\(100%,\s*calc\(\(100dvh - var\(--map-fit-top[^)]*\) - var\(--map-fit-gap\)\) \* var\(--map-aspect\)\)\)/);
    // Phones keep the full-width floor: no plan rule at or below 980 px, and
    // the base rule has no viewport-height cap.
    const phone = block('@media (max-width: 980px)');
    expect(phone).not.toMatch(/\.map-plan[\s{,]/);
    const base = css.match(/^\.map-plan\s*\{([^}]*)\}/m)?.[1] ?? '';
    expect(base).toContain('width: 100%');
    expect(base).not.toMatch(/dvh|vh/);
    // The plan carries its aspect for the CSS, and the screen measures the
    // height above the plan in the page or in the wall panel's dialog.
    const map = source('client/src/screens/Map.tsx');
    expect(map).toContain("'--map-aspect': MAP_HOUSE_BOX.w / MAP_HOUSE_BOX.h");
    expect(map).toContain("setProperty('--map-fit-top'");
    expect(map).toContain("closest<HTMLElement>('.map-panel-full')");
  });

  // Alex, 2026-09-30, picked "Smaller title, bigger floor" for desktops.
  test('above the phone breakpoint the masthead is compact; the phone masthead is untouched', () => {
    const css = source('client/src/app.css').split("/* ---------------- the Marauder's Map ---------------- */")[1] ?? '';
    const blocks = (header: string) => {
      const found: string[] = [];
      for (let at = css.indexOf(header); at >= 0; at = css.indexOf(header, at + 1)) {
        let depth = 0;
        for (let i = css.indexOf('{', at); i < css.length; i++) {
          if (css[i] === '{') depth++;
          else if (css[i] === '}' && --depth === 0) { found.push(css.slice(at, i + 1)); break; }
        }
      }
      return found;
    };
    const desktop = blocks('@media (min-width: 981px)').join('\n');
    expect(desktop).toMatch(/\.map-subtitle\s*\{[^}]*display:\s*none/);
    expect(desktop).toMatch(/\.map-presents br\s*\{[^}]*display:\s*none/);
    expect(desktop).toMatch(/\.map-presents\s*\{[^}]*font-size:\s*11px/);
    expect(desktop).toMatch(/\.map-masthead h1\s*\{[^}]*font-size:/);
    expect(desktop).toMatch(/\.map-floor-switch\s*\{[^}]*min-height:\s*44px/);
    expect(desktop).toMatch(/\.map-floor h2\s*\{[^}]*margin:/);
    // The rules phones use are exactly as before: the base masthead and the
    // two phone blocks never mention the compact values.
    const rule = (selector: string) => css.match(new RegExp(`^${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm'))?.[1] ?? '';
    expect(rule('.map-masthead h1')).toContain('font-size: clamp(28px, 4vw, 46px)');
    expect(rule('.map-subtitle')).toContain('font-size: 15px');
    expect(rule('.map-subtitle')).not.toMatch(/(^|[;\s])display\s*:/);
    expect(rule('.map-presents')).toContain('font-size: 12px');
    expect(rule('.map-floor-switch')).toContain('min-height: 56px');
    for (const phone of [...blocks('@media (max-width: 980px)'), ...blocks('@media (max-width: 520px)')])
      expect(phone).not.toMatch(/\.map-subtitle\s*\{[^}]*display:\s*none/);
    const small = blocks('@media (max-width: 520px)').join('\n');
    expect(small).toMatch(/\.map-masthead h1\s*\{\s*font-size:\s*clamp\(23px, 6\.5vw, 27px\);\s*\}/);
    expect(small).toMatch(/\.map-subtitle\s*\{\s*font-size:\s*12px;\s*line-height:\s*1\.25;\s*\}/);
  });

  test('phone masthead saves height and clears the owl badge', () => {
    const css = source('client/src/app.css').split("/* ---------------- the Marauder's Map ---------------- */")[1] ?? '';
    expect(css.length).toBeGreaterThan(2_000);
    const phone = css.match(/@media \(max-width: 520px\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(phone).toMatch(/\.map-masthead\s*\{[^}]*padding-right:/);
    expect(phone).toMatch(/\.map-masthead h1\s*\{[^}]*font-size:/);
    expect(phone).toMatch(/\.map-presents\s*\{[^}]*font-size:/);
  });
});
