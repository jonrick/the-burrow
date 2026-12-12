/**
 * The Daily Burrow's rules (run ISA wall-kit F5, lane F):
 * when the front page is up, and what it says. Pure, with no DOM and no React,
 * so every rule is proven with a fake clock (test/wall-front-page.test.tsx);
 * FrontPage.tsx is the thin hook around it and FrontPageView.tsx draws it.
 *
 * WHEN IT IS UP (`frontStep`):
 * - Five minutes with no touch and no voice bring it up (ISC-40). Anything
 *   that holds the wall holds the count and starts it again when it ends: Pat
 *   from her wake until her card is gone (ISC-109), a sheet over the board in
 *   use (the busy hold, hold.ts), a timer ringing, and the night hours (ISC-48,
 *   ISC-49). A door or the memories viewer open, and Zone Mode's takeover
 *   (which moves the wall to FAMILY), all leave the home board, and the shell
 *   mounts the front page only on the home board with the viewer closed.
 * - Once up it stays up (ISC-112) until a touch, a voice, or something coming
 *   through: Pat waking, a timer starting or ringing (ISC-47). The night hours
 *   beginning take it down too, so it never stands lit all night.
 * - A touch anywhere but the lead photograph begins to take it down at once
 *   and the touch reaches nothing under it (ISC-46): the layer keeps catching
 *   the finger until it lets go, then is gone. A touch on the photograph opens
 *   the memories viewer on it (the shell closes the front page by opening it).
 *
 * WHAT IT SAYS: the masthead's date and edition, the lead photograph's
 * headline and caption (year, how long ago, who, where), and the day's news.
 */
import type { CalendarDayView, PensieveFront, PensieveSlide, WallPerson } from '../../api.ts';
import { pensieveSrc } from '../../pensieve.ts';
import { HOUSE_TZ, houseDay } from '../home/header.ts';
import { todayCard, type TodayRow } from '../home/today.ts';
import { clipMayTry, clipWanted, refusedClips } from './clip.ts';

/** Five quiet minutes bring the front page up (ISC-40). */
export const FRONT_IDLE_MS = 5 * 60_000;
/** How often the page asks whether it is time: a clock read each time, so a late timer never makes it late. */
export const FRONT_CHECK_MS = 1_000;
/** A touch that never became a tap (a drag, a cancelled touch) still lets the board back this soon after the finger lifts. */
export const FRONT_LET_GO_MS = 120;
/** The lead photograph turns to the next this often (ISC-45). */
export const LEAD_TURN_MS = 45_000;
/** The page turn itself, as the approved mockup draws it. */
export const TURN_MS = 1_700;
/** The night hours nobody has set yet: 9 PM to 6 AM (ISC-49), the same as the server's. */
export const REST_DEFAULT = { from: '21:00', to: '06:00' } as const;
/** The most of today's events the front page sets as news. */
export const AHEAD_MOST = 3;

// ---------------------------------------------------------------- when it is up

/** What holds the wall from the front page this instant. */
export type FrontHolds = { pat: boolean; held: boolean; ringing: boolean; night: boolean };
export const NO_HOLDS: FrontHolds = { pat: false, held: false, ringing: false, night: false };

/** `board`: the home board shows; `front`: the front page; `leaving`: a touch is taking it down. */
export type FrontPhase = 'board' | 'front' | 'leaving';
export type FrontState = { phase: FrontPhase; quietSince: number };

export type FrontInput =
  /** The clock, with what holds the wall now. */
  | { kind: 'tick'; at: number; holds: FrontHolds }
  /** A finger down (or a key) anywhere on the wall; `onLead` when it is on the lead photograph. */
  | { kind: 'touch'; at: number; onLead: boolean }
  /** The finger that began taking the front page down has let go. */
  | { kind: 'let-go'; at: number }
  /** Something came through the front page: a timer started. Pat and a ring come in as holds. */
  | { kind: 'arrival'; at: number };

export function frontStart(at: number): FrontState {
  return { phase: 'board', quietSince: at };
}

/** Anything holds the wall from the front page this instant. */
export const anyHold = (holds: FrontHolds) => holds.pat || holds.held || holds.ringing || holds.night;

export function frontStep(state: FrontState, input: FrontInput): FrontState {
  switch (input.kind) {
    case 'tick':
      // Anything holding the wall takes the front page down and starts the quiet over when it ends.
      if (anyHold(input.holds)) return { phase: 'board', quietSince: input.at };
      if (state.phase === 'board' && input.at - state.quietSince >= FRONT_IDLE_MS) return { phase: 'front', quietSince: state.quietSince };
      return state;
    case 'touch':
      if (state.phase === 'front' && !input.onLead) return { phase: 'leaving', quietSince: input.at };
      return { phase: state.phase, quietSince: input.at };
    case 'let-go':
      return state.phase === 'leaving' ? { phase: 'board', quietSince: input.at } : state;
    case 'arrival':
      return { phase: 'board', quietSince: input.at };
  }
}

/** Whether the layer is drawn: up, or still catching the finger that is taking it down. */
export const frontDrawn = (state: FrontState) => state.phase !== 'board';

// ---------------------------------------------------------------- the night hours

const HOUR_MINUTE = new Intl.DateTimeFormat('en-US', { timeZone: HOUSE_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Minutes since the house's midnight at `now`. */
export function houseMinutes(now: Date): number {
  const parts = HOUR_MINUTE.formatToParts(now);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0) % 24;
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? 0);
  return hour * 60 + minute;
}

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** The night hours the panel names, or the default when it names none or names them wrongly. */
export function restHours(front: PensieveFront | undefined): { from: string; to: string } {
  const rest = front?.rest;
  if (rest && TIME.test(rest.from) && TIME.test(rest.to) && rest.from !== rest.to) return { from: rest.from, to: rest.to };
  return { ...REST_DEFAULT };
}

/** True from `from` until `to`, house time, over midnight when `from` is the later (ISC-49). */
export function inNightHours(now: Date, rest: { from: string; to: string }): boolean {
  const at = houseMinutes(now);
  const from = minutesOf(rest.from);
  const to = minutesOf(rest.to);
  return from < to ? at >= from && at < to : at >= from || at < to;
}

// ---------------------------------------------------------------- the masthead

const DATE = new Intl.DateTimeFormat('en-US', { timeZone: HOUSE_TZ, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const CLOCK = new Intl.DateTimeFormat('en-US', { timeZone: HOUSE_TZ, hour: 'numeric', minute: '2-digit' });

/** "Sunday, November 22, 2026" in the house's zone. */
export const frontDate = (now: Date) => DATE.format(now);

/** The clock in the masthead's ear: "3:42" and "PM". */
export function frontClock(now: Date): { time: string; half: string } {
  const [time = '', half = ''] = CLOCK.format(now).split(/\s+/);
  return { time, half };
}

/** The edition the hour makes: morning until noon, afternoon until five, then evening. */
export function frontEdition(now: Date): 'Morning' | 'Afternoon' | 'Evening' {
  const at = houseMinutes(now);
  return at < 12 * 60 ? 'Morning' : at < 17 * 60 ? 'Afternoon' : 'Evening';
}

const ROMAN: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
export function roman(value: number): string {
  let left = Math.max(1, Math.floor(value));
  let out = '';
  for (const [size, letters] of ROMAN) while (left >= size) { out += letters; left -= size; }
  return out;
}

/** The year the Burrow began: Vol. I. Each January 1 in the house starts the next volume (2026-11-23: "Vol. I, from 2026"). */
export const FIRST_VOLUME_YEAR = 2026;

/** The paper's volume and number, both read from the house day: a volume a year from 2026, and the day of the year. */
export function frontIssue(now: Date): string {
  const day = houseDay(now);
  const year = Number(day.slice(0, 4));
  const ofYear = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.UTC(year, 0, 1)) / 86_400_000) + 1;
  return `Vol. ${roman(year - FIRST_VOLUME_YEAR + 1)} · No. ${ofYear}`;
}

// ---------------------------------------------------------------- the lead photograph

const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** A count in words, as a newspaper sets it: "eight", "twenty-one". Past 99 it is the number. */
export function countWords(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value > 99) return String(value);
  if (value < 20) return UNITS[value]!;
  const unit = value % 10;
  return `${TENS[Math.floor(value / 10)]}${unit ? `-${UNITS[unit]}` : ''}`;
}

const title = (words: string) => words.replace(/(^|[\s-])([a-z])/g, (_, gap: string, letter: string) => `${gap}${letter.toUpperCase()}`);

/** How long ago a year of this day was, in words: "eight years ago", "a year ago". */
export function agoWords(year: number, now: Date): string {
  const years = Number(houseDay(now).slice(0, 4)) - year;
  if (years <= 0) return 'earlier this year';
  return years === 1 ? 'a year ago' : `${countWords(years)} years ago`;
}

/** The lead's headline: "Eight Years Ago Today". */
export function leadHeadline(year: number, now: Date): string {
  const years = Number(houseDay(now).slice(0, 4)) - year;
  if (years <= 0) return 'Earlier This Year';
  return years === 1 ? 'One Year Ago Today' : `${title(countWords(years))} Years Ago Today`;
}

/** Names as a sentence: "Cora", "Mama and Cora", "Papa, Mama and Cora". */
export function inWords(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

const MONTH_DAY = new Intl.DateTimeFormat('en-US', { timeZone: HOUSE_TZ, month: 'long', day: 'numeric' });
const LONG_DATE = new Intl.DateTimeFormat('en-US', { timeZone: HOUSE_TZ, month: 'long', day: 'numeric', year: 'numeric' });

/**
 * The caption under the lead (ISC-44, ISC-130): who is in it, as the Pensieve's
 * one name rule already gave the slide's names (a family member as the family
 * names them, anyone else by first name only, `wallPeople` on the server), and
 * the day, how long ago and the place. Nothing is added to the slide's names.
 */
export function leadCaption(slide: PensieveSlide, now: Date): { who: string | null; when: string } {
  const who = slide.people.length ? inWords(slide.people) : null;
  const takenMs = slide.takenAt ? Date.parse(slide.takenAt) : NaN;
  const datePart = Number.isFinite(takenMs)
    ? LONG_DATE.format(new Date(takenMs))
    : `${MONTH_DAY.format(now)}, ${slide.year}`;
  const agoPart = Number(houseDay(now).slice(0, 4)) > slide.year ? agoWords(slide.year, now) : null;
  const when = [datePart, agoPart, slide.place].filter(Boolean).join(' · ');
  return { who, when };
}

/** The family members a caption's names are, for their faces: matched by the name the wall calls them. */
export function captionPeople(slide: PensieveSlide, people: readonly WallPerson[]): WallPerson[] {
  const fold = (name: string) => name.normalize('NFC').toLocaleLowerCase('en-US');
  const found: WallPerson[] = [];
  for (const name of slide.people) {
    const wanted = fold(name);
    const person = people.find((entry) => fold(entry.name) === wanted || entry.names.some((other) => fold(other) === wanted));
    if (person && !found.includes(person)) found.push(person);
  }
  return found;
}

export type LeadOrderOptions = { now?: number };

/**
 * The lead photographs in the order the page turns through them: Live Photos
 * from `front.live` whose motion clip is not in cooldown first, and otherwise
 * still `slides` that resolve to a valid panel Pensieve address so albums
 * without motion clips (e.g. Google Photos) still appear on The Daily.
 * Under system `prefers-reduced-motion`, `LeadClip` suppresses `<video>`
 * playback while keeping the Live Photo's keyframe, headline, and caption.
 */
export function leadOrder(
  slides: readonly PensieveSlide[],
  front: PensieveFront | undefined,
  options: LeadOrderOptions = {},
): { slide: PensieveSlide; motion: string | null }[] {
  const now = options.now ?? Date.now();
  const bySrc = new Map(slides.map((slide) => [slide.src, slide]));
  const out: { slide: PensieveSlide; motion: string | null }[] = [];
  const seen = new Set<string>();
  for (const entry of front?.live ?? []) {
    const motion = entry.motion;
    if (!motion || !motion.startsWith('/api/panel/m/pensieve/motion/')) continue;
    if (!clipWanted(motion, false) || !clipMayTry(refusedClips.get(motion), now)) continue;
    const slide = bySrc.get(entry.src) ?? entry.slide;
    if (!slide || slide.src !== entry.src) continue;
    if (!pensieveSrc(slide.src)?.startsWith('/api/panel/m/pensieve/')) continue;
    if (seen.has(slide.src)) continue;
    seen.add(slide.src);
    out.push({ slide, motion });
  }
  if (out.length === 0) {
    for (const slide of slides) {
      if (!pensieveSrc(slide.src)?.startsWith('/api/panel/m/pensieve/')) continue;
      if (seen.has(slide.src)) continue;
      seen.add(slide.src);
      out.push({ slide, motion: null });
    }
  }
  return out;
}

// ---------------------------------------------------------------- the news

export type AheadRow = Pick<TodayRow, 'id' | 'kind' | 'time' | 'title' | 'flag'>;

/**
 * The day ahead: today's events not yet over, next first, then all-day ones,
 * at most AHEAD_MOST, from the Today card's own rules (today.ts), so the front
 * page and the board never disagree. A calendar held from another day lists
 * nothing (todayCard), and the shell's day rule has already withheld it.
 */
export function dayAhead(calendar: CalendarDayView | null | undefined, now: Date): { rows: AheadRow[]; more: number } {
  if (!calendar) return { rows: [], more: 0 };
  const card = todayCard(calendar, now, Number.MAX_SAFE_INTEGER);
  const ahead = [...card.rows.filter((row) => row.kind === 'next' || row.kind === 'later'), ...card.rows.filter((row) => row.kind === 'allday')];
  return { rows: ahead.slice(0, AHEAD_MOST), more: Math.max(0, ahead.length - AHEAD_MOST) };
}

/** The day ahead's headline: "Three More Things Today". */
export function aheadHeadline(count: number): string {
  if (count === 0) return 'Nothing More on the Calendar Today';
  return count === 1 ? 'One More Thing Today' : `${title(countWords(count))} More Things Today`;
}

/** Whether the calendar's news can be printed as today's: it is here, it is today's, and every wired feed is in step. */
export function calendarHeard(calendar: CalendarDayView | null | undefined, now: Date): boolean {
  if (!calendar || calendar.date !== houseDay(now)) return false;
  const wired = (calendar.feeds ?? []).filter((feed) => feed.state !== 'not_connected');
  return wired.length > 0 && wired.every((feed) => feed.state === 'connected' && !feed.stale);
}

/** When the calendar was last heard from, in the house's clock, or null. */
export function heardAt(calendar: CalendarDayView | null | undefined): string | null {
  const at = calendar?.synced_at ? Date.parse(calendar.synced_at) : NaN;
  return Number.isFinite(at) ? CLOCK.format(at) : null;
}
