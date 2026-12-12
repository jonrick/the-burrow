import type { PensievePanelBlock } from '../../api.ts';
import { statusLine } from '../../pensieve.ts';
import { PENSIEVE_TURN_MS, wallSlides } from '../../screens/PensieveWall.tsx';
import { HOUSE_TZ, houseDay } from './header.ts';

const SHORT_DATE = new Intl.DateTimeFormat('en-US', {
  timeZone: HOUSE_TZ,
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

/** The photo card turns on the Pensieve's own interval (ISC-23). */
export const PHOTO_TURN_MS = PENSIEVE_TURN_MS;

export type PhotoView =
  | { kind: 'photo'; src: string; caption: string; ago: string }
  | { kind: 'empty'; line: string };

/**
 * One of the family's Pensieve photos, drawn only from the panel's own
 * Pensieve routes (ISC-22), or a designed fallback in words when there is
 * none (ISC-24). `index` counts turns and wraps.
 */
export function photoCard(block: PensievePanelBlock | null | undefined, index: number): PhotoView {
  if (!block) return { kind: 'empty', line: 'The family photos are not on the wall.' };
  const slides = wallSlides(block);
  if (slides.length === 0) return { kind: 'empty', line: statusLine(block.status, false) ?? 'No photos from this day yet.' };
  const at = ((index % slides.length) + slides.length) % slides.length;
  const slide = slides[at]!;
  const takenMs = slide.takenAt ? Date.parse(slide.takenAt) : NaN;
  const today = houseDay(new Date());
  const thisYear = Number(today.slice(0, 4));
  if (Number.isFinite(takenMs)) {
    const takenDate = new Date(takenMs);
    const takenDay = houseDay(takenDate);
    if (takenDay.slice(5, 10) === today.slice(5, 10) && slide.year < thisYear) {
      return { kind: 'photo', src: slide.src, caption: `On this day, ${slide.year}`, ago: slide.ago };
    }
    return {
      kind: 'photo',
      src: slide.src,
      caption: SHORT_DATE.format(takenDate),
      ago: slide.place ?? (slide.ago && slide.ago !== 'this year' ? slide.ago : 'Family Album'),
    };
  }
  if (slide.ago === 'this year') {
    return { kind: 'photo', src: slide.src, caption: 'Family Album', ago: String(slide.year) };
  }
  return { kind: 'photo', src: slide.src, caption: `On this day, ${slide.year}`, ago: slide.ago };
}

/** A photo that would not open is tried again this long after it failed. */
export const PHOTO_RETRY_MS = 60_000;

/**
 * The photos that failed to load: each photo's address, and when it failed.
 * A wait belongs to the photo, wherever a panel refresh moves it in the
 * slides. Each photo keeps its own retry deadline, so a second photo failing
 * never moves the first one's. Only waits not yet over are kept
 * (stillWaiting), so it holds at most the photos tried in the last
 * PHOTO_RETRY_MS: one per turn of PHOTO_TURN_MS, a handful, never a day's worth.
 */
export type PhotoFailures = ReadonlyMap<string, number>;
export const NO_PHOTO_FAILURES: PhotoFailures = new Map();

/** The failures whose retry wait is not over at `now`. */
export function stillWaiting(failures: PhotoFailures, now: number): PhotoFailures {
  return new Map([...failures].filter(([, at]) => now - at < PHOTO_RETRY_MS));
}

/** The failures once the photo at `src` fails at `at`: its wait starts over, every other photo's stands. */
export function withFailure(failures: PhotoFailures, src: string, at: number): PhotoFailures {
  return new Map(stillWaiting(failures, at)).set(src, at);
}

/**
 * Whether the card draws the photo at `src` now. A failure keeps its fallback
 * up only for PHOTO_RETRY_MS, so a photo that failed in a short outage comes
 * back even when the day has only that one slide (ISC-24).
 */
export function photoShows(src: string, failures: PhotoFailures, now: number): boolean {
  const at = failures.get(src);
  return at === undefined || now - at >= PHOTO_RETRY_MS;
}
