/**
 * One floor of the wall's Map, as in the approved mockup's floor panels
 * (mockups/previews/wall-map-v1.html, Alex's yes 2026-11-21; run ISA burrow-wall-map lane F).
 * The floor draws only inside its own box: a flat hand-inked map on the parchment (ISC-15, Alex
 * 2026-11-23: no painted floor, no 3D, no room glow). Its drawing is the house's own detail as
 * flat etched ink, /map/ink-f{n}.webp, traced from the painted plan so every wall stays where it
 * was (ISC-17; recipe tools/map/ink-trace.sh), placed and cropped as the painted art once was;
 * over it the plan's walls on a heavy nib ink themselves in, its furniture a hair line. Then room
 * names on small ink ribbons (with a temperature where the room has one), the marks, footprints
 * and the dogs, all small enough that the drawing reads first (Alex, 2026-11-23: "The room names
 * are way too big. The candles are way too big. The footsteps are way too big and the map doesn't
 * have enough detail"). The shell (WallMap.tsx) draws the cartouche, the headings, the spells and
 * every card or list a mark opens.
 *
 * Every mark a finger presses is an HTML <button> over the canvas (CLAUDE.md: interactive touch
 * surfaces are HTML), at least WALL_MAP_MIN_MARK_GAP from the next (marks.ts), disabled until the
 * ink rests and while its own command is out. A state is told by shape, never colour alone.
 * The component holds no state and no hooks: the same props always draw the same floor. The one
 * exception is a child, WallMapDogs, which remembers where the dogs were so they never teleport.
 */
import type { CSSProperties, ReactElement } from 'react';
import type { MapDevice } from '../../api.ts';
import { WALL_MAP_DRAW_MS, WALL_MAP_WIPE_MS, type WallMapFloorProps, type WallMapInk } from './contract.ts';
import { CandleGlyph, EyeGlyph, GramophoneGlyph, PendingRing, PrintGlyph, SwitchGlyph, type CandleState } from './glyphs.tsx';
import { RIBBON_REACH_X, RIBBON_REACH_Y, canvasTransform, labelBox, layoutFloor, markBox, meets, ribbonTailBoxes, type Box, type FloorMark, type RoomLabel } from './marks.ts';
import { PLAN_INK, type PlanInkShape } from './plan-ink.ts';
import { STILL_TONES, WAVER, strokeWidth } from './plan-still.ts';
import { WallMapDogs } from './WallMapDogs.tsx';
import './wall-map-floor.css';

export type { WallMapFloorProps, WallMapAnchor } from './contract.ts';

// ------------------------------------------------------------------ timing

/**
 * The mockup's opening (its last stroke ends at 2.34 s, its paint flood at 2.4 s), scaled to the
 * contract's WALL_MAP_DRAW_MS so the whole draw-in ends inside it; the wipe likewise inside
 * WALL_MAP_WIPE_MS. [delay, duration] in ms; a stroke's own delay is strokeTimes().
 */
export function inkTimes(): { draw: Record<string, [number, number]>; wipe: Record<string, [number, number]> } {
  const k = WALL_MAP_DRAW_MS / 2400;
  const w = WALL_MAP_WIPE_MS / 700;
  return {
    draw: {
      strokes: [(650 + 350 + 650 + 90) * k, 600 * k],
      // the traced drawing comes down the floor behind the strokes: from when the first rooms' strokes
      // are inking to when the last one lands
      etch: [1000 * k, 1250 * k],
      labels: [2010 * k, 350 * k],
      marks: [1950 * k, 450 * k],
      decor: [1900 * k, 500 * k],
    },
    wipe: {
      strokes: [300 * w, 400 * w],
      // and goes back up as the strokes wipe from the bottom
      etch: [0, 700 * w],
      fade: [0, 300 * w],
    },
  };
}

function strokeTimes(shape: PlanInkShape, i: number): { d: number; dx: number; dur: number; wipeDur: number } {
  const k = WALL_MAP_DRAW_MS / 2400;
  const w = WALL_MAP_WIPE_MS / 700;
  const height = Math.max(0, Math.min(1, shape.at / 1067));
  return {
    d: Math.round((650 + (shape.main ? 0 : 350) + height * 650 + (i % 7) * 15) * k),
    dur: Math.round(600 * k),
    dx: Math.round((1 - height) * 300 * w),
    wipeDur: Math.round(400 * w),
  };
}

// The ribbon's reach and where its tails lie are layout facts, kept beside the layout (marks.ts).
export { RIBBON_REACH_X, RIBBON_REACH_Y, ribbonTailBoxes };

// The ink's weight by tone (ISC-15) and the still layer's tones live in plan-still.ts.

/** The drawn plan by floor, ink and placement: the same elements each render, so React skips them. */
const DRAWINGS = new Map<string, ReactElement[]>();
function remember(key: string, drawing: ReactElement[]): ReactElement[] {
  if (DRAWINGS.size > 24) DRAWINGS.clear();
  DRAWINGS.set(key, drawing);
  return drawing;
}

/** One plan shape as an SVG element; `extra` is the ink class (' wmf-draw', ' wmf-wipe' or ''). */
function planShape(shape: PlanInkShape, i: number, extra: string, style?: CSSProperties): ReactElement {
  const common = {
    className: `wmf-stroke wmf-tone-${shape.tone}${shape.fill ? ' wmf-filled' : ''}${extra}`,
    pathLength: 1,
    strokeWidth: strokeWidth(shape),
    ...(shape.cap ? { strokeLinecap: shape.cap as 'square' | 'round' } : {}),
    ...(shape.transform ? { transform: shape.transform } : {}),
    ...(shape.wall ? { 'data-wall': shape.wall } : {}),
    style,
  };
  if (shape.tag === 'path') return <path key={i} {...common} d={shape.d} />;
  if (shape.tag === 'rect') return <rect key={i} {...common} x={shape.x} y={shape.y} width={shape.width} height={shape.height} rx={shape.rx} ry={shape.ry} />;
  if (shape.tag === 'circle') return <circle key={i} {...common} cx={shape.cx} cy={shape.cy} r={shape.r} />;
  return <ellipse key={i} {...common} cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} />;
}

/**
 * A hand's waver over the ink: one static turbulence (fixed seed, nothing animates) displacing the
 * strokes by under 2 px, cheap enough for the wall's Pi at 1920x1080 once the ink rests.
 */
function waver(id: string, seed: number): ReactElement {
  return (
    <filter id={id} x="-2%" y="-2%" width="104%" height="104%" filterUnits="objectBoundingBox" colorInterpolationFilters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency={WAVER.baseFrequency} numOctaves={WAVER.numOctaves} seed={seed} result="wmf-waver-noise" />
      <feDisplacementMap in="SourceGraphic" in2="wmf-waver-noise" scale={WAVER.scale} xChannelSelector="R" yChannelSelector="G" />
    </filter>
  );
}

/** Which tails a ribbon may draw: never one over a mark or over another room's name. */
export function ribbonTails(label: RoomLabel, labels: readonly RoomLabel[], marks: readonly { x: number; y: number }[]): Record<'left' | 'right', boolean> {
  const boxes = ribbonTailBoxes(label);
  const free = (b: Box) => !marks.some((m) => meets(b, markBox(m))) && !labels.some((o) => o !== label && meets(b, labelBox(o)));
  return { left: free(boxes.left), right: free(boxes.right) };
}

/** One end of a name's ribbon, a swallow-tailed fold tucked behind the body, drawn in ink. */
function ribbonEnd(side: 'left' | 'right'): ReactElement {
  return (
    <svg className={`wmf-scroll-end is-${side}`} viewBox="0 0 12 40" preserveAspectRatio="none" aria-hidden="true">
      <path className="wmf-scroll-tail" d="M12 1H1l5 19-5 19h11" vectorEffect="non-scaling-stroke" />
      <path className="wmf-scroll-fold" d="M12 32v7H6z" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const ms = (v: number) => `${Math.round(v)}ms`;
type Vars = CSSProperties & Record<`--${string}`, string | number>;

// ------------------------------------------------------------------ words

function lampWord(state: string): string {
  if (state === 'on') return 'lit';
  if (state === 'off') return 'asleep';
  if (state === 'unavailable') return 'out of reach';
  return state;
}
function switchWord(state: string): string {
  return state === 'unavailable' ? 'out of reach' : state;
}
/** The house's own word for a speaker; only standby and off read as off (review, 2026-11-23: idle is a powered speaker). */
function mediaWord(state: string): string | null {
  if (state === 'playing') return null;
  if (state === 'standby' || state === 'off') return 'off';
  if (state === 'unavailable') return 'out of reach';
  return state;
}

function markLabel(mark: FloorMark): string {
  const [device] = mark.devices as [MapDevice];
  switch (mark.kind) {
    case 'lamp': return `${device.display_name}: ${lampWord(device.state)}. Press to turn it ${device.state === 'on' ? 'off' : 'on'}`;
    case 'switch': return `${device.display_name}: ${switchWord(device.state)}. Press to turn it ${device.state === 'on' ? 'off' : 'on'}`;
    case 'camera': return `${device.display_name}${device.state === 'unavailable' ? ': out of reach' : ''}. Press to look through it`;
    case 'media': return `${device.display_name}: ${mediaWord(device.state) ?? 'playing'}. Press to open what is playing`;
  }
}

// ------------------------------------------------------------------ the floor

export function WallMapFloor(props: WallMapFloorProps): ReactElement {
  const { floor, state, busy, ink, width, height } = props;
  const orientation = props.orientation ?? 'upright';
  const layout = layoutFloor(state, floor, width, height, orientation);
  const g = layout.geometry;
  const times = inkTimes();
  const rest = ink === 'rest';
  const inkClass = (kind: WallMapInk) => (kind === 'in' ? ' wmf-draw' : kind === 'out' ? ' wmf-wipe' : '');

  // Upright, the drawing sits where it always has. Sideways (ISC-19), it is drawn at its own top left
  // inside one turned layer, whose transform is the same quarter turn marks.ts places everything by.
  const turned = orientation === 'sideways';
  const side = 1067 * g.s;
  const canvas: CSSProperties = turned ? { left: 0, top: 0, width: side, height: side } : { left: g.ox, top: g.oy, width: side, height: side };
  // inline, as the canvas's own placement is: this layer's place is a layout fact, not a look
  const turn: CSSProperties = { position: 'absolute', left: 0, top: 0, width: side, height: side, transformOrigin: '0 0', transform: canvasTransform(g) };
  const rootVars: Vars = {
    width, height,
    '--wmf-etch-d': ms(times.draw.etch![0]), '--wmf-etch-dur': ms(times.draw.etch![1]),
    '--wmf-etch-out': ms(times.wipe.etch![1]),
    '--wmf-label-dur': ms(times.draw.labels[1]),
    '--wmf-mark-dur': ms(times.draw.marks[1]),
    '--wmf-decor-d': ms(times.draw.decor[0]), '--wmf-decor-dur': ms(times.draw.decor[1]),
    '--wmf-fade-out': ms(times.wipe.fade[1]),
  };

  const { onCamera, onMedia } = props;
  // Every mark presses its own one device; the shell looks it up by id at press time (ISC-190).
  const press = (mark: FloorMark) => {
    const anchor = { x: mark.x, y: mark.y };
    const [device] = mark.devices as [MapDevice];
    if (mark.kind === 'lamp') props.onLamp(device);
    else if (mark.kind === 'switch') props.onSwitch(device);
    else if (mark.kind === 'camera') onCamera(device, anchor);
    else onMedia(device, anchor);
  };

  const markStagger = Math.min(20, 100 / Math.max(1, layout.marks.length));
  const labelStagger = Math.min(50, 140 / Math.max(1, layout.labels.length));

  // the house's drawn detail, flat etched ink on the old painting's canvas (ISC-17), never wavered, then the strokes.
  // Kept between renders: a poll, a press or a busy candle never rebuilds 600 plan shapes.
  const drawKey = `${floor}|${ink}|${side}|${canvas.left}|${canvas.top}`;
  const drawing = DRAWINGS.get(drawKey) ?? remember(drawKey, [
        // The furniture's hair lines: one picture, painted once, coming in with the
        // etch (ISC-22; Alex, 2026-11-23: "it is slow to open and it's not smooth"). plan-still.ts.
        <img key="still" className="wmf-still" src={`/map/plan-still-f${floor}.svg`} alt="" draggable={false} style={canvas} />,
        // the house's own lines (its walls and windows) ink in stroke by stroke
        <svg key="ink" className="wmf-ink wmf-ink-lines" viewBox="0 0 1067 1067" style={canvas}>
          <defs>{waver(`wmf-waver-f${floor}`, WAVER.seed(floor))}</defs>
          <g className="wmf-inkwork" filter={`url(#wmf-waver-f${floor})`}>
          {PLAN_INK[floor].map((shape, i) => {
            if (STILL_TONES.has(shape.tone)) return null;
            const t = strokeTimes(shape, i);
            return planShape(shape, i, inkClass(ink), ink === 'in' ? { '--d': ms(t.d), '--dur': ms(t.dur) } as Vars
              : ink === 'out' ? { '--dx': ms(t.dx), '--dur': ms(t.wipeDur) } as Vars
              : undefined);
          })}
          </g>
        </svg>,
  ]);

  return (
    <div className={`wmf wmf-ink-${ink}${turned ? ' is-sideways' : ''}`} data-floor={floor} data-wmf-orientation={orientation} style={rootVars}>
      <div className="wmf-paper" aria-hidden="true">
        {turned ? <div className="wmf-turn" data-wmf-turn="" style={turn}>{drawing}</div> : drawing}
      </div>

      <div className="wmf-names">
        {layout.labels.map((label, i) => {
          const tails = ribbonTails(label, layout.labels, layout.marks);
          return (
            <div key={label.room}
              className={`wmf-label wmf-label-${label.size}${label.hand ? ' is-hand' : ''}${label.rotate ? ' is-rot' : ''}`}
              data-wmf-room={label.room}
              style={{ left: label.x, top: label.y, '--d': ms(times.draw.labels[0] - 140 + i * labelStagger) } as Vars}>
              <span className={`wmf-scroll${tails.left ? '' : ' is-cut-left'}${tails.right ? '' : ' is-cut-right'}`}>
                {tails.left ? ribbonEnd('left') : null}
                <b>
                  {label.lines.map((line, n) => (n ? [<br key={`br${n}`} />, <span key={n}>{line}</span>] : <span key={n}>{line}</span>))}
                </b>
                {tails.right ? ribbonEnd('right') : null}
              </span>
              {label.temp ? <em>{label.temp}</em> : null}
            </div>
          );
        })}
      </div>

      {layout.prints.map((trail) => (
        <div key={trail.room} className="wmf-prints" data-wmf-room={trail.room} aria-hidden="true">
          {trail.prints.map((p) => (
            <span key={p.step} className="wmf-print"
              style={{ left: p.x, top: p.y, transform: `rotate(${p.angle}deg)`, '--step': p.step } as Vars}>
              <PrintGlyph />
            </span>
          ))}
        </div>
      ))}

      {/* Where the house says they are; WallMapDogs moves them there the family Map's way (ISC-347). */}
      <WallMapDogs floor={floor} spot={layout.dogs} targetSpot={layout.dogsTarget} />

      {layout.marks.map((mark, i) => {
        const [device] = mark.devices as [MapDevice];
        // a mark waits while its own command is out; its neighbours never wait on it
        const isBusy = busy.has(device.entity_id);
        const disabled = !rest || isBusy;
        const stateClass = mark.kind === 'media' ? (device.state === 'playing' ? 'is-playing' : 'is-quiet')
          : mark.kind === 'camera' ? (device.state === 'unavailable' ? 'is-na' : 'is-open')
          : device.state === 'on' ? 'is-on' : device.state === 'off' ? 'is-off' : 'is-na';
        const word = mark.kind === 'media' ? mediaWord(device.state) : null;
        return (
          <button key={mark.key} type="button"
            className={`wmf-mark wmf-${mark.kind} ${stateClass}${isBusy ? ' is-busy' : ''}`}
            style={{ left: mark.x, top: mark.y, '--d': ms(times.draw.marks[0] - 100 + i * markStagger) } as Vars}
            data-wmf-devices={device.entity_id}
            data-wmf-room={mark.room}
            data-wmf-x={mark.x}
            data-wmf-y={mark.y}
            aria-label={markLabel(mark)}
            aria-busy={isBusy || undefined}
            disabled={disabled}
            onClick={() => press(mark)}>
            {mark.kind === 'lamp' ? <CandleGlyph state={(device.state === 'on' ? 'on' : device.state === 'off' ? 'off' : 'na') as CandleState} />
              : mark.kind === 'switch' ? <SwitchGlyph on={device.state === 'on'} reachable={device.state !== 'unavailable'} />
              : mark.kind === 'camera' ? <EyeGlyph open={device.state !== 'unavailable'} />
              : <GramophoneGlyph playing={device.state === 'playing'} />}
            {word ? <span className="wmf-word" aria-hidden="true">{word}</span> : null}
            {isBusy ? <PendingRing /> : null}
          </button>
        );
      })}
    </div>
  );
}
