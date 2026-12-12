/**
 * The seam between the wall's lanes (run ISA burrow-wall-command-center, pass 1).
 * board owns the shell and the home board, views owns what the doors open,
 * pat owns her presence. Every lane carries this file word for word.
 */
import type { api, MapDevice } from '../api.ts';

export const WALL_W = 1920;
export const WALL_H = 1080;

/**
 * What the stage is showing. `memories` is the photo viewer (run ISA
 * burrow-wall-memories): a layer the shell draws over the home board or THE
 * DAY, never a door. It counts as a view so the idle return closes it and the
 * wall never reloads itself under it. `note` is the family's note board full
 * screen (run ISA wall-kit F6, lane E): a view with no door,
 * opened from the note on the home board, so the wall never reloads under a
 * hand that is writing.
 */
export type WallView = 'home' | 'day' | 'family' | 'house' | 'memories' | 'note';
/** The three doors the dock opens, named, so a new view is never a door by accident. */
export type WallDoor = 'day' | 'family' | 'house';

/** What GET /api/panel answers. */
export type WallPanel = Awaited<ReturnType<typeof api.panel>>;

/** The dock, left to right (ISC-28). pat is her button, not a view. */
export const WALL_DOCK = [
  { id: 'day', label: 'THE DAY', sub: 'calendar · photos' },
  { id: 'family', label: 'FAMILY', sub: 'tasks · quotes' },
  { id: 'pat', label: 'PAT', sub: 'say "Hey Pat" or tap' },
  { id: 'house', label: 'THE HOUSE', sub: 'the Map · lights · spells' },
] as const;

/** Where each /api/panel block is shown: the home board, a door, or both (ISC-13). */
export const WALL_BLOCK_PLACES: Record<string, readonly WallView[]> = {
  calendar: ['home', 'day'],
  pensieve: ['home', 'day'],
  // The home board carries tonight's dinner (grocery) once its lane is on (F10).
  grocery: ['home', 'day'],
  // The Owlery's approved position is behind THE DAY (test/owlery.test.ts pins this line); the home board
  // also carries the family's note from this block (F6, lane E), which moved that pin with this line.
  owlery: ['home', 'day'],
  tasks: ['home', 'family'],
  scriptorium: ['home', 'family'],
  map: ['home', 'house'],
};

/** Pat, as the page sees her. */
export type PatPhase = 'idle' | 'listening' | 'thinking' | 'speaking' | 'message';

export interface PatApi {
  phase: PatPhase;
  /** True from her wake until her card is gone. The idle return waits while it is true (ISC-31). */
  active: boolean;
  /** True when this screen has a voice service answering on its own loopback. */
  available: boolean;
  /** True when the feed says the microphone is muted (ISC-98). */
  muted: boolean;
  /** What she heard, what she is saying, and a plain line when she cannot answer. */
  heard: string;
  answer: string;
  message: string;
  /** The PAT button: start her listening, or stop her when she is active (ISC-42, ISC-43). */
  toggle: () => void;
}

/** The voice service's feed on the wall's own Pi, and when a page may open it. */
export const PAT_FEED_URL = 'ws://127.0.0.1:6055';
export function patFeedWanted(search: string): boolean {
  return new URLSearchParams(search).get('voice') === '1';
}

/** What the shell hands the view behind a door, or the note board. */
export interface WallViewHostProps {
  view: WallDoor | 'note';
  panel: WallPanel | null;
  /**
   * When the read that brought `panel` was asked, on the page's answer-order
   * count (answer-order.ts), so a view that also reads the same state itself
   * shows the panel's copy only when it is the newer. Absent counts as asked
   * before everything: the view's own reads always win.
   */
  panelAsked?: number;
  /**
   * The newest answer to a command the home board sent (the Music card's play
   * or pause): the device as the house answered, numbered on the page's
   * answer-order count as it arrived, so THE HOUSE shows it over any read of
   * its own asked before it (ISC-196).
   */
  houseAnswer?: { device: MapDevice; at: number } | null;
  /** Read /api/panel again now; resolves once the shell holds the answer. Call it after every tick. */
  reload: () => Promise<void>;
  onHome: () => void;
  /** A girl's user id when she tapped her ring on the home board: open at her PIN (ISC-21). */
  focusPerson: string | null;
  /** Open the memories viewer on the Pensieve photo at this address (THE DAY's photo pane). */
  onMemories?: (src: string) => void;
  /** True while the memories viewer covers this view: it stays mounted, hidden and inert. */
  under?: boolean;
}

/** The shell calls useWallAutoView with this on every render: the idle return (ISC-31) and the Zone Mode takeover (ISC-85). */
export interface WallAutoViewArgs {
  view: WallView;
  setView: (view: WallView, focusPerson?: string | null) => void;
  patActive: boolean;
}

/**
 * The Daily Burrow's one mount (run ISA wall-kit F5, lane F).
 * A layer over the home board, never a view: the reload rule reloads only on
 * home (reload-rule.ts), so a build reaches the wall while the front page is
 * up (ISC-111). The shell draws it only on home with the memories viewer
 * closed; the front page decides for itself when to show, and a touch takes it down.
 */
export interface WallFrontPageProps {
  panel: WallPanel | null;
  now: Date;
  /** The header's words when the wall has lost the house, else null (ISC-110). */
  lost: string | null;
  /** True from Pat's wake until her card is gone: her turn ending restarts the idle count (ISC-109). */
  patActive: boolean;
  /** Open the memories viewer on the Pensieve photo at this address (ISC-46). */
  openPhoto: (src: string) => void;
}

/**
 * The busy hold: a sheet over the home board that holds work in progress says
 * so here, and the wall does not reload itself under it (the reload rule takes
 * `held()` as an input). `hold` returns its own release; releasing twice
 * releases once. A hold lapses by itself WALL_HOLD_MS after it was taken or
 * last touched (hold.ts), so a sheet that forgets to release can never keep
 * the wall on an old build.
 */
export interface WallHold {
  hold: (reason: string) => WallHoldRelease;
  held: () => boolean;
  subscribe: (listener: () => void) => () => void;
}

/** A hold's release, which is also how its holder says "still here": `touch()` restarts its lapse. */
export type WallHoldRelease = (() => void) & { touch: () => void };
