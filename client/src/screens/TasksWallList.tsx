/**
 * Her open list at the kitchen wall (run ISA wall-kit F8: ISC-70, ISC-73, ISC-74,
 * ISC-120; the approved mockup beats-6-tasks). Drawn inside OpenWallList when it is hosted on the wall
 * (`paged`); the phone and /panel/tasks keep the rows they had.
 *
 *   her card, left    her ring with every tick a notch, "6 of 12 done", and when she earns her Burrow
 *                     Koin: the coin, her balance (or "owes N" in words), what she earned today, and the
 *                     door to the shop.
 *   the list, right   one part of the day at a time: the current part first, under its word and its
 *                     picture, with the other parts one tap away as word buttons (wallListPages). Each
 *                     task is a row: its painted picture, its words, what it pays, and a tick box.
 *   the youngest      (her list is read aloud to her) big tiles instead: the picture at 250 px, or 128
 *                     px when two rows of tiles share the page, never under 96 (ISC-74).
 *
 * Nothing scrolls: rows that do not fit go to the next page behind a word button (useFitRows), tiles
 * six to a page. Every state is said in words or drawn as a shape, never by colour alone. Touch
 * surfaces are HTML; the part pictures are presentation only.
 *
 *   the tick moment   (the mockup's state=tick) when her save answers with a task that pays done, its
 *                     coins rise off the row and drop into her purse, and once they land the purse number
 *                     counts up to the balance the board's next read brings from the ledger. Nothing here
 *                     adds Koin: every number shown is one the server sent. A task that pays nothing just
 *                     ticks; when the screen asks for still motion the new number shows at once.
 *   all done          her ring turns gold under a drawn crown, "All done!" in words, and a banner over the
 *                     list says so (a drawn shape and words, never an emoji).
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { TaskItem, TaskPart, TasksKoinBoard, TasksToday } from '../api.ts';
import { TASK_PART_LABEL, taskKey, taskPays, wallListPages, type TaskPerson, type WallListPage } from '../tasks-client.ts';
import { tapPoint, type TapPoint } from '../tick.ts';
import { fitPageWords, useFitRows, type FitSelectors } from '../wall/views/fit-rows.ts';
import { KitPicture } from '../wall/kit/KitPicture.tsx';
import { TaskPersonMark, TaskPictureMark } from './TaskMarks.tsx';
import './tasks-wall-list.css';

export type TasksWallListProps = {
  person: TaskPerson;
  today: TasksToday;
  /** Her Burrow Koin from the board; null or absent when she does not earn. */
  koin?: TasksKoinBoard | null;
  coinName?: string;
  /** How many things in the shop she can get now, from her list's own read; null or absent when it did not say. */
  canGet?: number | null;
  saving: (item: TaskItem, step?: string) => boolean;
  onMark: (item: TaskItem, step?: string, at?: TapPoint) => void;
  onHear: (item: TaskItem) => void;
  /** Her shop, one of her pages. */
  onShop?: () => void;
};

/** The youngest's tiles on one page. */
export const WALL_TILES_PER_PAGE = 6;

/**
 * The youngest's pages of tiles, in order: six to a page (two rows), but one row of three on a page that holds a
 * tile with steps or a send-back line, which is too tall for two rows. On an all-done day the banner takes one
 * tile's place on every page.
 */
export function youngPages(items: readonly TaskItem[], all: boolean): TaskItem[][] {
  const tall = (item: TaskItem) => (item.steps.length > 0 && !keptItem(item)) || item.state === 'sent_back';
  const room = (page: readonly TaskItem[]) => (page.some(tall) ? 3 : WALL_TILES_PER_PAGE) - (all ? 1 : 0);
  const pages: TaskItem[][] = [];
  for (const item of items) {
    const last = pages.at(-1);
    if (last && last.length < room([...last, item])) last.push(item);
    else pages.push([item]);
  }
  return pages;
}
/** A tile's picture: one row of tiles, and two rows sharing the page (ISC-74: never under 96). */
export const WALL_TILE_PICTURE = { one: 250, two: 128 } as const;
/** A row's picture on an older girl's list. */
export const WALL_ROW_PICTURE = 112;

/** The rows a page holds: whole rows only, a task's steps paged with it. */
const ROWS_FIT: FitSelectors = { item: '.twl-row', label: '.twl-row-heading', group: '.twl-rows-group', part: '.twl-step' };
const WHEN_WORD = { now: 'now', earlier: 'earlier', later: 'later' } as const;

/** The part of the day as a small painting in the wall's line style: presentation only. */
export function PartPicture({ part, size }: { part: TaskPart; size: number }) {
  return (
    <svg className="twl-part-pic" data-part={part} viewBox="0 0 84 84" width={size} height={size} aria-hidden="true" focusable="false">
      {part === 'morning' ? <>
        <path className="fill" d="M24 58a18 18 0 0 1 36 0z" />
        <g className="line"><path d="M14 58h56" /><path d="M24 58a18 18 0 0 1 36 0" /><path d="M42 22v8M20 34l6 5M64 34l-6 5M10 48h7M67 48h7" /><path d="M30 68h24" /></g>
      </> : part === 'evening' ? <>
        <path className="fill" d="M52 14a28 28 0 1 0 18 44a24 24 0 0 1-18-44z" />
        <g className="line"><path d="M52 14a28 28 0 1 0 18 44a24 24 0 0 1-18-44z" /><path d="M64 18l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" /></g>
      </> : part === 'afternoon' ? <>
        <circle className="fill" cx="42" cy="42" r="15" />
        <g className="line"><circle cx="42" cy="42" r="15" /><path d="M42 10v9M42 65v9M10 42h9M65 42h9M19 19l6 6M59 59l6 6M65 19l-6 6M25 59l-6 6" /></g>
      </> : <>
        <circle className="fill" cx="42" cy="42" r="26" />
        <g className="line"><circle cx="42" cy="42" r="26" /><path d="M42 26v16l11 8" /></g>
      </>}
    </svg>
  );
}

/** "2 of 5 done", "all 5 done", "done" for one. */
function doneWords(page: Pick<WallListPage, 'done' | 'total'>): string {
  if (page.done < page.total) return `${page.done} of ${page.total} done`;
  return page.total === 1 ? 'done' : `all ${page.total} done`;
}
/** A task's second line: what a girl needs to know beside its name, in words. */
function rowWords(item: TaskItem): string {
  if (item.state === 'sent_back') return item.note ? `Have another look: ${item.note}` : 'Have another look';
  const words: string[] = [];
  if (item.your_turn) words.push('your turn');
  if (item.habit && item.streak !== null && item.streak > 0) words.push(`${item.streak} ${item.streak === 1 ? 'day' : 'days'} in a row`);
  if (item.part === 'anytime') words.push('any time today');
  if (typeof item.href === 'string') words.push('ticks itself');
  return words.join(' · ');
}
const keptItem = (item: TaskItem) => typeof item.href === 'string';

/** Her whole day is done: every task on her list today ticked. */
export function allDone(today: TasksToday): boolean {
  return today.items.length > 0 && today.items.every((item) => item.done);
}
/** The shop door's words: the count her list's read gave ("4 things you can get"), or the plain door when it gave none. */
export function shopDoorWords(canGet: number | null | undefined): { big: string; small: string } {
  if (typeof canGet !== 'number') return { big: 'The shop', small: 'see what you can get' };
  if (canGet === 0) return { big: 'Nothing you can get yet', small: 'in the shop' };
  return { big: canGet === 1 ? '1 thing you can get' : `${canGet} things you can get`, small: 'in the shop' };
}

/** The crown over her ring on an all-done day: a drawn shape, presentation only. */
function Crown() {
  return (
    <svg className="twl-crown" viewBox="0 0 120 72" width="120" height="72" aria-hidden="true" focusable="false">
      <path className="body" d="M10 62 L4 18 L32 38 L60 6 L88 38 L116 18 L110 62 Z" />
      <circle className="gem" cx="60" cy="40" r="7" /><circle className="gem is-side" cx="30" cy="50" r="5" /><circle className="gem is-side" cx="90" cy="50" r="5" />
    </svg>
  );
}

/** The banner over her list on an all-done day: drawn stars and the words. It paints the jewel ground, so --on-*. */
function Hooray({ name }: { name: string }) {
  return (
    <div className="twl-hooray" role="status">
      <span className="twl-hooray-stars" aria-hidden="true"><i /><i /><i /></span>
      <b>All done!</b>
      <span className="twl-hooray-words">Every task today, {name}. Your ring is gold.</span>
    </div>
  );
}

/**
 * Her card: her ring, her count, and her Burrow Koin when she earns. `shown` is the purse number on screen (counting up
 * to the balance); `celebrate` draws the all-done day (the gold ring and the crown), held while a tick's coins still fly.
 */
function HerCard({ person, today, koin, coinName = 'Burrow Koin', canGet, onShop, shown, purse, celebrate }: Pick<TasksWallListProps, 'person' | 'today' | 'koin' | 'coinName' | 'canGet' | 'onShop'> & { shown: number | null; purse: RefObject<HTMLSpanElement | null>; celebrate: boolean }) {
  const total = today.items.length, done = today.items.filter((item) => item.done).length, all = allDone(today);
  const door = shopDoorWords(canGet);
  // The ring: a circle of radius 141 (300 px across, an 18 px stroke), its fill as long as the share done.
  const around = 2 * Math.PI * 141, share = total ? done / total : 0;
  const earned = today.items.reduce((sum, item) => sum + (item.done ? taskPays(item) ?? 0 : 0), 0);
  const now = TASK_PART_LABEL[today.current_part];
  return (
    <section className="card twl-her" data-all-done={celebrate ? 'true' : undefined} aria-label={`${person.name} today`}>
      <p className="label twl-label">Today <em>{today.current_part === 'anytime' ? 'any time' : `it’s the ${now.toLowerCase()}`}</em></p>
      <div className="twl-bigring" data-share={Math.round(share * 100)}>
        <svg viewBox="0 0 300 300" width="300" height="300" aria-hidden="true" focusable="false">
          <circle className="twl-ring-track" cx="150" cy="150" r="141" />
          <circle className="twl-ring-fill" cx="150" cy="150" r="141" strokeDasharray={`${(all ? 1 : share) * around} ${around}`} transform="rotate(-90 150 150)" />
          {total > 1 ? Array.from({ length: total - 1 }, (_, i) => <line key={i} className="twl-notch" x1="150" y1="0" x2="150" y2="20" transform={`rotate(${((i + 1) * 360) / total} 150 150)`} />) : null}
        </svg>
        <TaskPersonMark id={person.id} name={person.name} size={236} />
        {celebrate ? <Crown /> : null}
      </div>
      <p className="twl-count" role="status">{all ? 'All done!' : <>{done} of {total} <small>done</small></>}</p>
      {koin ? <>
        <div className="twl-rule" />
        <p className="label twl-label">My {coinName} <em>only mine</em></p>
        <div className="twl-purse" role="img" aria-label={koin.balance < 0 ? `${person.name} owes ${-koin.balance} ${coinName}` : `${person.name} has ${koin.balance} ${coinName} to spend`}>
          <span className="twl-purse-coin" data-picture="koin" ref={purse}><KitPicture place="root" name="koin" on="card" size={118} /></span>
          {koin.balance < 0
            ? <span className="twl-owes"><small>owes</small><b>{-koin.balance}</b></span>
            : <b className="twl-balance" data-counting={shown !== null && shown !== koin.balance ? '' : undefined}>{shown ?? koin.balance}</b>}
          <span className="twl-purse-word"><b>Koin</b>{koin.balance < 0 ? 'to earn back' : 'to spend'}</span>
        </div>
        <p className="twl-earned">earned today <b>{earned}</b></p>
        {onShop ? (
          <button type="button" className="btn btn-quiet twl-teaser" onClick={onShop}>
            <span className="twl-teaser-pics" aria-hidden="true">
              {['ice-cream', 'dice', 'moon'].map((key) => <span key={key} className="twl-teaser-pic"><KitPicture place="shop" name={key} on="card" size={78} /></span>)}
            </span>
            <span className="twl-teaser-words"><b>{door.big}</b><span>{door.small}</span></span>
            <span className="twl-go" aria-hidden="true" />
          </button>
        ) : null}
      </> : null}
    </section>
  );
}

/** The tick box: a shape, filled with a tick when done, and its state in words for a reader. */
function TickBox({ item, saving, onMark, size }: { item: TaskItem; saving: boolean; onMark: TasksWallListProps['onMark']; size: 'row' | 'tile' }) {
  const label = `${item.name} · ${item.done ? 'done' : 'not done yet'}`;
  // The tick is an element of its own, drawn only when done: the box is then never an empty control, so it takes the
  // press like every other button (test/smooth-press.test.ts) and its tick scales with it.
  const mark = <span className="twl-tick-mark" aria-hidden="true" />;
  if (keptItem(item)) return <span className={`twl-tick is-${size}`} data-tick={item.done ? '' : undefined} role="img" aria-label={`${label} · ticks itself`}>{mark}</span>;
  return (
    <button type="button" className={`btn btn-quiet twl-tick is-${size}`} data-tick={item.done ? '' : undefined} aria-pressed={item.done}
      aria-label={`${item.done ? 'Untick' : 'Tick'} ${item.name} · ${TASK_PART_LABEL[item.part]}`} data-saving={saving ? '' : undefined}
      onClick={(event) => onMark(item, undefined, tapPoint(event))}>{mark}</button>
  );
}

/** The picture: a button that reads the task aloud when her list is read to her, else the picture alone. */
function RowPicture({ item, size, readAloud, onHear }: { item: TaskItem; size: number; readAloud: boolean; onHear: TasksWallListProps['onHear'] }) {
  const picture = <TaskPictureMark picture={item.picture} name={item.name} size={size} />;
  return readAloud && !keptItem(item)
    ? <button type="button" className="btn btn-quiet twl-pic" aria-label={`Hear ${item.name} in Daddy’s voice`} onClick={() => onHear(item)}>{picture}</button>
    : <span className="twl-pic">{picture}</span>;
}

/** What a task pays her, or earned: the coin and the number, with the word. */
function Pays({ item, size }: { item: TaskItem; size: number }) {
  const pays = taskPays(item);
  if (pays === null) return null;
  return (
    <span className="twl-pays" aria-label={`${item.done ? 'earned' : 'pays'} ${pays} Burrow Koin`}>
      <small>{item.done ? 'earned' : 'pays'}</small>
      <span className="twl-pays-coin" data-picture="koin" aria-hidden="true"><KitPicture place="root" name="koin" on="card" size={size} /></span>
      <b>{pays}</b>
    </span>
  );
}

/** A task's steps as tick chips, each its own tap (a task that ticks itself has none to tap). */
function Steps({ item, saving, onMark }: { item: TaskItem; saving: TasksWallListProps['saving']; onMark: TasksWallListProps['onMark'] }) {
  if (!item.steps.length || keptItem(item)) return null;
  return (
    <span className="twl-steps">
      {item.steps.map((step) => (
        <button key={step.id} type="button" className={`btn btn-quiet twl-step${step.done ? ' is-done' : ''}`} aria-pressed={step.done}
          data-saving={saving(item, step.id) ? '' : undefined} onClick={(event) => onMark(item, step.id, tapPoint(event))}>
          <span className="twl-step-box" data-tick={step.done ? '' : undefined} aria-hidden="true" />{step.name}<span className="tasks-sr">{step.done ? 'Done' : 'To do'}</span>
        </button>
      ))}
    </span>
  );
}

function Row({ item, saving, onMark, onHear, readAloud, just }: { item: TaskItem; saving: TasksWallListProps['saving']; onMark: TasksWallListProps['onMark']; onHear: TasksWallListProps['onHear']; readAloud: boolean; just: boolean }) {
  const words = rowWords(item), pays = taskPays(item);
  return (
    <div className={`twl-row${item.done ? ' is-done' : ''}`} data-task={taskKey(item)} data-sent-back={item.state === 'sent_back' ? '' : undefined}>
      <RowPicture item={item} size={WALL_ROW_PICTURE} readAloud={readAloud} onHear={onHear} />
      <div className="twl-words">
        <b className="twl-name">{item.name}</b>
        {words ? <span className="twl-sub">{words}</span> : null}
        <Steps item={item} saving={saving} onMark={onMark} />
      </div>
      <Pays item={item} size={40} />
      <TickBox item={item} saving={saving(item)} onMark={onMark} size="row" />
      {just && pays !== null ? <span className="twl-earnword" aria-hidden="true">+{pays}<small>Koin</small></span> : null}
    </div>
  );
}

function Tile({ item, saving, onMark, onHear, readAloud, picture, just }: { item: TaskItem; saving: TasksWallListProps['saving']; onMark: TasksWallListProps['onMark']; onHear: TasksWallListProps['onHear']; readAloud: boolean; picture: number; just: boolean }) {
  const pays = taskPays(item);
  return (
    <div className={`twl-tile${item.done ? ' is-done' : ''}`} data-task={taskKey(item)} data-picture-size={picture}>
      {item.done ? <span className="twl-sticker" aria-hidden="true" /> : null}
      <RowPicture item={item} size={picture} readAloud={readAloud} onHear={onHear} />
      <b className="twl-name">{item.name}</b>
      <Steps item={item} saving={saving} onMark={onMark} />
      <span className="twl-tile-foot">
        {pays !== null ? (
          <span className="twl-coins" aria-label={`${item.done ? 'earned' : 'pays'} ${pays} Burrow Koin`}>
            {Array.from({ length: Math.min(pays, 5) }, (_, i) => <span key={i} className="twl-coin" aria-hidden="true"><KitPicture place="root" name="koin-small" on="card" size={44} /></span>)}
            <b>{pays}</b>
          </span>
        ) : null}
        <TickBox item={item} saving={saving(item)} onMark={onMark} size="tile" />
      </span>
      {item.state === 'sent_back' ? <span className="twl-sub">{rowWords(item)}</span> : null}
      {just && pays !== null ? <span className="twl-earnword" aria-hidden="true">+{pays}<small>Koin</small></span> : null}
    </div>
  );
}

/** How long "+N Koin" rises over a row she has just ticked (the mockup's 2.6 s). */
const EARN_MS = 2600;

/**
 * The coins' flight from the ticked row to her purse (the mockup's tick moment): five coins, each 750 ms,
 * leaving 70 ms apart after a 60 ms beat. The purse number counts up once the first has landed, over COUNT_MS.
 */
export const TICK_FLIGHT = { coins: 5, ms: 750, apart: 70, lead: 60, size: 64, rise: 230 } as const;
const FIRST_LANDS = TICK_FLIGHT.lead + TICK_FLIGHT.ms;
const LAST_LANDS = TICK_FLIGHT.lead + (TICK_FLIGHT.coins - 1) * TICK_FLIGHT.apart + TICK_FLIGHT.ms;
const COUNT_MS = 600;
/** A balance that grows within this long of her paying tick landing is that tick's earn, so it counts up; any other is shown at once. */
const EARN_WINDOW_MS = 8000;

/**
 * Whether the purse counts up from the number on screen to a new balance, or shows it at once: it counts only when
 * the balance grew while her paying tick's earn is fresh, from a number she does not owe, and the screen moves.
 */
export function purseCounts(from: number | null, to: number | null, earning: boolean, still: boolean): boolean {
  return from !== null && to !== null && to > from && from >= 0 && earning && !still;
}
/** The number the purse shows `k` of the way (0 to 1) through counting from one balance to the next: whole Koin only. */
export function purseAt(from: number, to: number, k: number): number {
  return Math.round(from + (to - from) * Math.min(1, Math.max(0, k)));
}

/** The screen asks for still motion: the new number shows at once and nothing travels. */
function stillMotion(): boolean {
  return typeof window === 'undefined' || typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** One coin of the flight: an outer box that moves across, an inner one that rises and drops (two animations, as the mockup). */
function FlyingCoin({ at }: { at: (el: HTMLSpanElement | null) => void }) {
  return <span className="twl-fly" ref={at} aria-hidden="true"><span className="twl-fly-coin"><KitPicture place="root" name="koin-small" on="card" size={TICK_FLIGHT.size} /></span></span>;
}

/**
 * Animate the flight from the coin on the ticked row to the purse's coin, measured in the list's own box (its
 * scale on screen undone). Returns what to cancel; null when either end is not drawn (no purse, a row paged away).
 */
export function flyCoins(root: HTMLElement, key: string, coins: (HTMLSpanElement | null)[], purse: HTMLElement | null): Animation[] | null {
  const row = [...root.querySelectorAll<HTMLElement>('[data-task]')].find((el) => el.dataset?.task === key && !el.closest('[hidden]'));
  const from = row?.querySelector<HTMLElement>('.twl-pays-coin, .twl-coin');
  if (!from || !purse || !from.getClientRects().length || !purse.getClientRects().length) return null;
  const box = root.getBoundingClientRect(), scale = root.offsetWidth ? box.width / root.offsetWidth : 1;
  const f = from.getBoundingClientRect(), t = purse.getBoundingClientRect(), half = TICK_FLIGHT.size / 2;
  const x0 = (f.left + f.width / 2 - box.left) / scale - half, y0 = (f.top + f.height / 2 - box.top) / scale - half - 8;
  const x1 = (t.left + t.width / 2 - box.left) / scale - half, dy = (t.top + t.height / 2 - box.top) / scale - half - y0;
  const done: Animation[] = [];
  coins.forEach((coin, i) => {
    const inner = coin?.firstElementChild as HTMLElement | null | undefined;
    if (!coin || typeof inner?.animate !== 'function') return;
    const timing = { duration: TICK_FLIGHT.ms, delay: TICK_FLIGHT.lead + i * TICK_FLIGHT.apart, fill: 'both' as const };
    const start = x0 + i * 6 - 12;
    done.push(coin.animate([{ transform: `translate(${start}px, ${y0}px)` }, { transform: `translate(${x1}px, ${y0}px)` }], { ...timing, easing: 'cubic-bezier(.45, 0, .55, 1)' }));
    done.push(inner.animate([
      { transform: 'translateY(0) rotate(0deg) scale(.9)', opacity: 1, easing: 'cubic-bezier(.2, .7, .4, 1)' },
      { offset: 0.45, transform: `translateY(${dy * 0.3 - TICK_FLIGHT.rise}px) rotate(160deg) scale(1.15)`, opacity: 1, easing: 'cubic-bezier(.6, 0, .8, .4)' },
      { offset: 0.94, transform: `translateY(${dy * 0.95}px) rotate(330deg) scale(.64)`, opacity: 1 },
      { transform: `translateY(${dy}px) rotate(340deg) scale(.6)`, opacity: 0 },
    ], timing));
  });
  // The purse takes the coins in: a gulp as the first lands.
  done.push(purse.animate([{ transform: 'scale(1)' }, { offset: 0.4, transform: 'scale(1.18) rotate(-8deg)' }, { transform: 'scale(1)' }], { duration: 500, delay: FIRST_LANDS - 150, easing: 'cubic-bezier(.2, 1.6, .4, 1)' }));
  return done;
}

export function TasksWallList({ person, today, koin, coinName = 'Burrow Koin', canGet, saving, onMark, onHear, onShop }: TasksWallListProps) {
  const { first, pages } = useMemo(() => wallListPages(today), [today]);
  const [chosen, setChosen] = useState<TaskPart | null>(null);
  const shown = pages.find((page) => page.part === chosen) ?? pages.find((page) => page.part === first) ?? null;
  const young = today.read_aloud;
  const [rowPage, setRowPage] = useState(0);
  const rows = useRef<HTMLDivElement>(null);
  const fit = useFitRows(rows, ROWS_FIT, !young && shown !== null, rowPage);
  // "+N Koin" over the row she ticked, once the save has answered with it done; its coins fly to her purse.
  const [just, setJust] = useState<{ key: string; seq: number }[]>([]);
  const pendingTaps = useRef(new Map<string, Set<string>>());
  const prevDone = useRef<Map<string, boolean> | null>(null);
  const justTimers = useRef(new Map<number, number>());
  const [flightQueue, setFlightQueue] = useState<{ key: string; seq: number }[]>([]);
  const flight = flightQueue[0] ?? null;
  // The all-done day is drawn once the last tick's coins are in her purse (the mockup holds it 1.4 s), at once when nothing flies.
  const all = allDone(today) && flightQueue.length === 0;
  const tilePages = shown && young ? youngPages(shown.items, all) : [];
  const pageCount = young ? Math.max(1, tilePages.length) : fit.pages;
  const onPage = Math.min(rowPage, pageCount - 1);
  const flights = useRef(0);
  const earns = useRef(0);
  // When her last paying tick's coins land (performance.now()), and when it landed: a balance that grows soon after counts up.
  const landsAt = useRef(0), earnedAt = useRef(-Infinity);
  useEffect(() => () => {
    for (const timer of justTimers.current.values()) window.clearTimeout(timer);
    justTimers.current.clear();
  }, []);
  useEffect(() => {
    if (prevDone.current === null) {
      prevDone.current = new Map(today.items.map((entry) => [taskKey(entry), entry.done]));
      return;
    }
    const earnedKeys: string[] = [];
    for (const entry of today.items) {
      const key = taskKey(entry);
      const wasDone = prevDone.current.get(key) ?? false;
      if (!wasDone && entry.done) {
        const tapped = pendingTaps.current.get(key);
        if (tapped && tapped.size > 0 && taskPays(entry) !== null) earnedKeys.push(key);
        pendingTaps.current.delete(key);
      } else if (!entry.done) {
        const tapped = pendingTaps.current.get(key);
        if (tapped) {
          for (const step of entry.steps) {
            if (step.done) tapped.delete(step.id);
          }
          if (tapped.size === 0) pendingTaps.current.delete(key);
        }
      }
    }
    prevDone.current = new Map(today.items.map((entry) => [taskKey(entry), entry.done]));
    if (!earnedKeys.length) return;
    const now = performance.now(), still = stillMotion();
    earnedAt.current = now;
    landsAt.current = still || !koin ? now : now + FIRST_LANDS;
    const addedJust = earnedKeys.map((key) => {
      const seq = ++earns.current;
      const timer = window.setTimeout(() => {
        justTimers.current.delete(seq);
        setJust((current) => current.filter((item) => item.seq !== seq));
      }, EARN_MS);
      justTimers.current.set(seq, timer);
      return { key, seq };
    });
    setJust((current) => [...current, ...addedJust]);
    if (!still && koin) {
      const addedFlights = earnedKeys.map((key) => ({ key, seq: ++flights.current }));
      setFlightQueue((current) => [...current, ...addedFlights]);
    }
  }, [today]);
  // The flight itself, measured after layout so both ends are where she sees them.
  const root = useRef<HTMLDivElement>(null), purse = useRef<HTMLSpanElement>(null), coins = useRef<(HTMLSpanElement | null)[]>([]);
  useLayoutEffect(() => {
    if (!flight || !root.current) return;
    const running = flyCoins(root.current, flight.key, coins.current, purse.current);
    const end = window.setTimeout(() => setFlightQueue((now) => now.filter((f) => f.seq !== flight.seq)), running ? LAST_LANDS + 100 : 0);
    return () => { window.clearTimeout(end); for (const animation of running ?? []) animation.cancel(); };
  }, [flight]);
  // The purse number: the board's balance (the ledger's sum), counted up from the number on screen when her tick earned it.
  const balance = koin ? koin.balance : null;
  const [purseShown, setPurseShown] = useState<number | null>(balance);
  const purseNow = useRef(purseShown);
  purseNow.current = purseShown;
  useEffect(() => {
    const from = purseNow.current, to = balance;
    if (!purseCounts(from, to, performance.now() - earnedAt.current < EARN_WINDOW_MS, stillMotion()) || from === null || to === null) { setPurseShown(to); return; }
    let frame = 0;
    const count = () => {
      const began = performance.now();
      const step = () => {
        const k = (performance.now() - began) / COUNT_MS;
        setPurseShown(purseAt(from, to, k));
        if (k < 1) frame = window.requestAnimationFrame(step);
      };
      frame = window.requestAnimationFrame(step);
    };
    const wait = window.setTimeout(count, Math.max(0, landsAt.current - performance.now()));
    // A newer balance, or leaving, stops this count; the next one starts from the number then on screen.
    return () => { window.clearTimeout(wait); window.cancelAnimationFrame(frame); };
  }, [balance]);
  // The shop door's count follows her list's read, but holds while her coins fly and her purse counts, so the door
  // never says what the new balance buys before the purse shows that balance.
  const holding = !!flight || (balance !== null && purseShown !== null && purseShown !== balance);
  const [doorCount, setDoorCount] = useState<number | null | undefined>(canGet);
  useEffect(() => { if (!holding) setDoorCount(canGet); }, [canGet, holding]);
  const mark: TasksWallListProps['onMark'] = (item, step, at) => {
    const key = taskKey(item);
    if (item.done) {
      pendingTaps.current.delete(key);
    } else if (!step) {
      const set = pendingTaps.current.get(key) ?? new Set<string>();
      set.add('__whole__');
      pendingTaps.current.set(key, set);
    } else if (item.steps.some((s) => s.id === step && !s.done)) {
      const set = pendingTaps.current.get(key) ?? new Set<string>();
      set.add(step);
      pendingTaps.current.set(key, set);
    }
    onMark(item, step, at);
  };
  const choose = (part: TaskPart) => { setChosen(part); setRowPage(0); };
  const tiles = tilePages[onPage] ?? [];
  const slots = tiles.length + (all ? 1 : 0);
  // A tile's step chips take the room of the big picture: a page with steps draws the smaller one (still over 96 px).
  const stepped = tiles.some((item) => item.steps.length > 0 && !keptItem(item));
  const tilePicture = slots > 3 || stepped ? WALL_TILE_PICTURE.two : WALL_TILE_PICTURE.one;
  return (
    <div className="twl" data-young={young ? 'true' : undefined} data-all-done={all ? 'true' : undefined} ref={root}>
      <HerCard person={person} today={today} koin={koin} coinName={coinName} canGet={doorCount} onShop={onShop} shown={purseShown} purse={purse} celebrate={all} />
      <section className="card twl-list tasks-open-sheet" data-wall-list="" aria-label={`${person.name}’s list`}>
        {shown ? <>
          <header className="twl-head">
            <PartPicture part={shown.part} size={84} />
            <div className="twl-head-words">
              <h2 className="twl-part-word">{shown.part === 'anytime' ? 'Any time' : TASK_PART_LABEL[shown.part]}</h2>
              <p className="twl-part-sub"><b>{WHEN_WORD[shown.when]}</b> {doneWords(shown)}</p>
            </div>
            <nav className="twl-others" aria-label="The other parts of the day">
              {pages.filter((page) => page !== shown).map((page) => (
                <button key={page.part} type="button" className="btn btn-quiet twl-other" data-part={page.part} onClick={() => choose(page.part)}>
                  <PartPicture part={page.part} size={56} />
                  <span className="twl-other-words"><b>{page.part === 'anytime' ? 'Any time' : TASK_PART_LABEL[page.part]}</b>
                    <span>{page.when === 'now' ? 'now · ' : ''}{page.done === page.total ? <><i className="twl-done-mark" aria-hidden="true" />all done</> : `${page.total - page.done} to do`}</span></span>
                </button>
              ))}
            </nav>
          </header>
          <div className="twl-rule" />
          {young ? (
            <div className="twl-tiles" data-rows={slots > 3 ? 2 : 1}>
              {tiles.map((item) => <Tile key={taskKey(item)} item={item} saving={saving} onMark={mark} onHear={onHear} readAloud={today.read_aloud} picture={tilePicture} just={just.some((entry) => entry.key === taskKey(item))} />)}
              {all ? <Hooray name={person.name} /> : null}
            </div>
          ) : <>
            {all ? <Hooray name={person.name} /> : null}
            <div className="twl-rows" ref={rows}>
              <div className="twl-rows-group">
                {shown.items.map((item) => <Row key={taskKey(item)} item={item} saving={saving} onMark={mark} onHear={onHear} readAloud={today.read_aloud} just={just.some((entry) => entry.key === taskKey(item))} />)}
              </div>
            </div>
          </>}
          {pageCount > 1 ? <button type="button" className="btn btn-quiet tasks-list-more twl-more" data-wall-list-more="" onClick={() => setRowPage((onPage + 1) % pageCount)}>{fitPageWords(onPage, pageCount)}</button> : null}
        </> : <h2 className="twl-empty">Nothing on your list today.</h2>}
      </section>
      {flight ? (
        <div className="twl-flight" key={flight.seq} aria-hidden="true">
          {Array.from({ length: TICK_FLIGHT.coins }, (_, i) => <FlyingCoin key={i} at={(el) => { coins.current[i] = el; }} />)}
        </div>
      ) : null}
    </div>
  );
}
