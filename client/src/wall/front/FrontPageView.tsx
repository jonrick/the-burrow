/**
 * The Daily Burrow as drawn (run ISA wall-kit F5; approved
 * mockup beats-3-daily-burrow.html): a plain function of what the front page
 * knows, with no clock and no timer of its own, so a test renders every state.
 * FrontPage.tsx holds the state and hands it in.
 *
 * A sheet of newsprint on the wall's ground. The head: the weather ear, the
 * family's masthead, the clock ear with the edition. The dateline: volume and
 * number, the date, the edition. The lead story: its headline (or STOP PRESS
 * while a timer runs, ISC-108), the lead photograph (LeadPhoto.tsx) and its
 * caption. The news (ISC-43): the day ahead with each event's faces, tonight's
 * supper, the nearest countdown, the family's note, and the chore report of
 * the girls' rings, each as a short item in words. The foot says what a touch
 * does.
 *
 * A story the wall cannot vouch for is not printed stale (ISC-110): when the
 * wall has lost the house, or the calendar is not today's or not in step, the
 * item says so in words in a ruled box, and the dateline counts what is held.
 *
 * The paper is the same in every look (its own --news tokens); a look changes
 * only the ground round it and the red or teal of the kickers. Every word is
 * 20 px or more; no state is told by colour alone (a finished girl's ring has
 * a tick and "All done!", the next event is set in bold and marked "next").
 */
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { CalendarCountdown } from '../../api.ts';
import type { WallPanel } from '../contract.ts';
import { houseDay } from '../home/header.ts';
import { taskRings, tasksPartLine } from '../home/tasks.ts';
import { EventPeople } from '../people/EventPeople.tsx';
import { PersonMark } from '../people/PersonMark.tsx';
import { useWallPeople } from '../people/faces.tsx';
import { workOf } from '../people/match.ts';
import { dinnerOn } from '../dinner/dinner.ts';
import { comingCountdowns } from '../countdowns/countdowns.ts';
import { currentWeather, forecastFor } from '../weather/sky.ts';
import { readNote } from '../note/ink.ts';
import { NoteSheet } from '../note/NoteSheet.tsx';
import { KitPicture } from '../kit/KitPicture.tsx';
import type { KitLists } from '../kit/kit.ts';
import type { TimerFront } from '../timers/Timers.tsx';
import { useFrontTimersRunning } from './timers-read.ts';
import { LeadPhoto, type LeadEntry } from './LeadPhoto.tsx';
import { Masthead } from './Masthead.tsx';
import {
  aheadHeadline, calendarHeard, captionPeople, countWords, dayAhead, frontClock, frontDate, frontEdition, frontIssue,
  heardAt, leadCaption, leadHeadline,
} from './front.ts';
import './wall-front.css';

export type FrontPageViewProps = {
  panel: WallPanel | null;
  now: Date;
  /** The header's words when the wall has lost the house, else null. */
  lost: string | null;
  /** The lead photograph, and the one the page is turning to; null when today has no photograph. */
  lead: { shown: LeadEntry; coming: LeadEntry | null } | null;
  /**
   * The running timers, soonest first, as the timers' own front view gives them; left out, the page reads them
   * live in one small leaf (StopOrHeadline), so only STOP PRESS draws again each second.
   */
  timers?: readonly TimerFront[];
  /** A touch is taking the page down: it fades and still catches the finger. */
  leaving?: boolean;
  /** Pat is up: a moving lead photograph holds still until she is gone (ISC-114). */
  motionHeld?: boolean;
  onOpen: (src: string) => void;
  onClipFailed?: (src: string) => void;
  kit?: KitLists;
};

/**
 * Steps a line's type down until it fits on one line, then lets it take two
 * lines at the smallest step (the approved mockups' fitTitle), never one line
 * cut short; an ellipsis only past `lines`. Measured after layout and again
 * once the fonts are in.
 */
function useFit(ref: RefObject<HTMLElement | null>, sizes: readonly number[], key: string, lines = 2) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const fit = () => {
      element.removeAttribute('data-lines');
      element.removeAttribute('data-cut');
      element.style.removeProperty('-webkit-line-clamp');
      for (const size of sizes) {
        element.style.fontSize = `${size}px`;
        if (element.scrollWidth <= element.clientWidth) return;
      }
      // On two lines (or more, where a place allows), stepping on down to the wall's 20 px floor before anything is cut.
      element.setAttribute('data-lines', String(lines));
      const floor = sizes[sizes.length - 1]!;
      const wrapSizes = lines > 1 ? [floor, ...[22, 20].filter((size) => size < floor)] : [floor, ...[22].filter((size) => size < floor)];
      for (const size of wrapSizes) {
        element.style.fontSize = `${size}px`;
        const line = Number.parseFloat(getComputedStyle(element).lineHeight) || size * 1.2;
        if (element.scrollHeight <= line * lines + 2 && element.scrollWidth <= element.clientWidth) return;
      }
      // Past the floor and still too long: the whole lines it has, then an ellipsis (a backstop no made-up day reaches).
      element.style.setProperty('-webkit-line-clamp', String(lines));
      element.setAttribute('data-cut', 'true');
    };
    fit();
    let live = true;
    void document.fonts?.ready.then(() => { if (live) fit(); });
    return () => { live = false; };
  }, [ref, sizes, key, lines]);
}

function Fitted({ as: Tag = 'span', className, sizes, text, lines = 2 }: { as?: 'span' | 'b' | 'div'; className: string; sizes: readonly number[]; text: string; lines?: number }) {
  const ref = useRef<HTMLElement>(null);
  useFit(ref, sizes, text, lines);
  return <Tag ref={ref as never} className={className} data-front-fit="">{text}</Tag>;
}

const TITLE_SIZES = [32, 30, 28, 26, 24] as const;
const H2_SIZES = [37, 35, 33, 31, 29, 27] as const;
const WHO_SIZES = [30, 28, 26, 24] as const;
const STOP_SIZES = [34, 32, 30, 28, 26] as const;
const COUNT_NAME_SIZES = [28, 26, 24, 22] as const;
const GIRL_SIZES = [32, 30, 28, 26, 24, 22] as const;

/**
 * The day ahead keeps whole events only: when two-line titles leave the column too little room, the last events
 * go (the headline still counts every one), measured after the titles are fitted, never one cut through.
 */
function useWholeRows(ref: RefObject<HTMLElement | null>, key: string) {
  useLayoutEffect(() => {
    const column = ref.current;
    if (!column) return;
    const fit = () => {
      const rows = [...column.querySelectorAll<HTMLElement>('[data-front-event]')];
      for (const row of rows) { row.style.removeProperty('display'); row.removeAttribute('data-front-dropped'); }
      for (let shown = rows.length; shown > 1 && column.scrollHeight > column.clientHeight + 1; shown--) {
        rows[shown - 1]!.style.setProperty('display', 'none');
        rows[shown - 1]!.setAttribute('data-front-dropped', '');
      }
    };
    fit();
    let live = true;
    void document.fonts?.ready.then(() => { if (live) fit(); });
    return () => { live = false; };
  }, [ref, key]);
}

/** The girls' names share one size, the smallest any of them needed, so the chore report reads as one row. */
function useOneSize(ref: RefObject<HTMLElement | null>, key: string) {
  useLayoutEffect(() => {
    const row = ref.current;
    if (!row) return;
    const even = () => {
      const names = [...row.querySelectorAll<HTMLElement>('.wall-front-gname')];
      const size = Math.min(...names.map((name) => Number.parseFloat(name.style.fontSize) || 32));
      if (Number.isFinite(size)) for (const name of names) name.style.fontSize = `${size}px`;
    };
    even();
    let live = true;
    void document.fonts?.ready.then(() => { if (live) even(); });
    return () => { live = false; };
  }, [ref, key]);
}

/** A held story: the wall will not print it stale, and says so. */
function Held({ head, lines, when }: { head: string; lines: string[]; when: string | null }) {
  return (
    <div className="wall-front-heldbox" data-front-held="">
      <div className="wall-front-h2">{head}</div>
      {lines.map((line) => <p key={line}>{line}</p>)}
      {when ? <div className="wall-front-when">{when}</div> : null}
    </div>
  );
}

function Countdown({ countdown }: { countdown: CalendarCountdown }) {
  const days = countdown.days_left;
  return (
    <div className="wall-front-count" data-front-countdown={countdown.id} aria-label={`${countdown.label}: ${countdown.words}`}>
      {days >= 1 ? <b aria-hidden="true">{days}</b> : <b className="wall-front-count-today" aria-hidden="true">{countdown.words}</b>}
      <span aria-hidden="true">
        {days >= 1 ? <>{days === 1 ? 'day' : 'days'} until</> : null}
        <Fitted as="b" className="wall-front-count-name" sizes={COUNT_NAME_SIZES} text={countdown.label} />
      </span>
    </div>
  );
}

/**
 * STOP PRESS (ISC-108): the soonest running timer takes the headline's place, its words and its clock straight
 * from the timers' view (nothing counted here), and how many more run; with none, the lead's headline.
 */
function StopOrHeadline({ running, headline, kit }: { running: readonly TimerFront[]; headline: ReactNode; kit?: KitLists }) {
  const timer = running[0];
  if (!timer) return <>{headline}</>;
  return (
    <div className="wall-front-stop" data-front-timer={timer.id}>
      <span className="wall-front-sp">STOP PRESS</span>
      <KitPicture place="mark" name="timer" on="ground" size={44} kit={kit} />
      <Fitted className="wall-front-what" sizes={STOP_SIZES} text={timer.label} lines={1} />
      <span className="wall-front-bar" aria-hidden="true"><i style={{ '--p': timer.share } as CSSProperties} /></span>
      <span className="wall-front-left">{timer.clock}<small>left</small></span>
      {running.length > 1 ? <span className="wall-front-more">{`+${running.length - 1} more`}</span> : null}
    </div>
  );
}

/** The leaf that reads the timers live, so the rest of the page is not drawn again every second a timer runs. */
function LiveStopOrHeadline({ headline, kit }: { headline: ReactNode; kit?: KitLists }) {
  return <StopOrHeadline running={useFrontTimersRunning()} headline={headline} kit={kit} />;
}

export function FrontPageView({ panel, now, lost, lead, timers, leaving = false, motionHeld = false, onOpen, onClipFailed, kit }: FrontPageViewProps) {
  const blocks = panel?.blocks;
  const people = useWallPeople();
  const day = houseDay(now);
  const clock = frontClock(now);
  const edition = frontEdition(now);

  // The head's ears: the weather, held while the wall has lost the house; the clock and the edition.
  const sky = lost ? null : currentWeather(blocks?.map?.weather, now);
  const today = lost ? null : forecastFor(blocks?.map?.weather, day, now);
  const weatherHeld = sky === null;

  // The day ahead, held unless the calendar is today's and in step.
  const calendar = blocks?.calendar;
  const calendarHeld = lost !== null || !calendarHeard(calendar, now);
  const ahead = calendarHeld ? { rows: [], more: 0 } : dayAhead(calendar, now);
  const lastHeard = heardAt(calendar);

  const held = (weatherHeld && lost !== null ? 1 : 0) + (calendarHeld ? 1 : 0);
  const dish = dinnerOn(blocks?.grocery?.dinner, day);
  const countdown = comingCountdowns(blocks?.calendar?.countdowns, day)[0] ?? null;
  const strokes = readNote(blocks?.owlery?.note)?.strokes ?? [];
  const board = blocks?.tasks;
  const rings = board ? taskRings(board) : [];
  const headline = (
    <div className="wall-front-hl">
      <span className="wall-front-headline">{lead ? leadHeadline(lead.shown.slide.year, now) : 'No Live Photos Today'}</span>
      {lead ? <span className="wall-front-byline">from the family album</span> : null}
    </div>
  );
  const aheadRef = useRef<HTMLDivElement>(null);
  const girlsRef = useRef<HTMLDivElement>(null);
  useOneSize(girlsRef, rings.map((ring) => ring.name).join('|'));
  useWholeRows(aheadRef, ahead.rows.map((row) => `${row.id}:${row.title}`).join('|'));

  const caption = lead ? leadCaption(lead.shown.slide, now) : null;
  const faces = lead ? captionPeople(lead.shown.slide, people) : [];

  const dailyTitle = panel?.branding?.dailyTitle ?? 'The Daily Burrow';

  return (
    <div className="wall-front" data-front="layer" data-front-leaving={leaving ? 'true' : undefined} role="region" aria-label={dailyTitle}>
      <div className="wall-front-paper">
        <div className="wall-front-head">
          {weatherHeld ? (
            <div className="wall-front-ear wall-front-ear-held" data-front-ear="weather" data-front-held="">
              <div className="wall-front-k">Weather</div>
              <div className="wall-front-big">Not printed</div>
              <div className="wall-front-s">{lost ? 'The house has not answered' : 'No reading from the house'}</div>
            </div>
          ) : (
            <div className="wall-front-ear" data-front-ear="weather">
              <div className="wall-front-k">Weather</div>
              <div className="wall-front-wxrow">
                <KitPicture place="wx" name={sky.mark} on="card" size={54} kit={kit} />
                {sky.temperature ? <b>{sky.temperature}</b> : null}
              </div>
              <div className="wall-front-s">{sky.kind === 'old' ? `${sky.word}, ${sky.age}` : sky.word}</div>
              {today?.high || today?.low ? <div className="wall-front-s">{[today.high ? `High ${today.high}` : null, today.low ? `Low ${today.low}` : null].filter(Boolean).join(' · ')}</div> : null}
            </div>
          )}
          <Masthead kit={kit} dailyTitle={dailyTitle} />
          <div className="wall-front-ear" data-front-ear="clock">
            <div className="wall-front-k">{edition}</div>
            <div className="wall-front-tm">{clock.time}</div>
            <div className="wall-front-s wall-front-half">{clock.half}</div>
          </div>
        </div>

        <div className="wall-front-dline">
          <span className="wall-front-dl">{frontIssue(now)}</span>
          <b className="wall-front-dc">{frontDate(now)}</b>
          <span className="wall-front-dr" data-front-held={held ? '' : undefined}>
            {held ? `${countWords(held)[0]!.toUpperCase()}${countWords(held).slice(1)} ${held === 1 ? 'story' : 'stories'} held · see within` : `${edition} edition`}
          </span>
        </div>

        <div className="wall-front-body">
          <div className="wall-front-story">
            {timers ? <StopOrHeadline running={timers} headline={headline} kit={kit} /> : <LiveStopOrHeadline headline={headline} kit={kit} />}

            {lead ? (
              <LeadPhoto shown={lead.shown} coming={lead.coming} held={motionHeld} onOpen={onOpen} onClipFailed={onClipFailed} />
            ) : (
              <div className="wall-front-nophoto" data-front-nophoto="">
                <p>No Live Photos from this day in earlier years</p>
              </div>
            )}

            {caption ? (
              <div className="wall-front-cap" key={lead!.shown.slide.src}>
                {faces.length ? (
                  <span className="wall-front-faces">{faces.slice(0, 3).map((person) => <PersonMark key={person.id} shape="event" id={person.id} size="event" />)}</span>
                ) : null}
                <span className="wall-front-t">
                  {caption.who ? <Fitted className="wall-front-who" sizes={WHO_SIZES} text={caption.who} /> : null}
                  <span className="wall-front-capwhen">{caption.when}</span>
                </span>
              </div>
            ) : null}
          </div>

          <div className="wall-front-news">
            <div className="wall-front-col" data-front-col="ahead" ref={aheadRef}>
              <div className="wall-front-item" data-front-item="ahead">
                <div className="wall-front-kick">The day ahead</div>
                {calendarHeld ? (
                  <Held
                    head="The Calendar Has Not Called In"
                    lines={[
                      lost ? 'The wall has lost the house, so the day’s events are not printed.' : `The family calendar has not reached the Burrow${lastHeard ? ` since ${lastHeard}` : ' today'}.`,
                      'Nothing older is printed in their place.',
                    ]}
                    when={lost ?? (lastHeard ? `Last heard from at ${lastHeard}` : null)}
                  />
                ) : (
                  <>
                    <Fitted as="div" className="wall-front-h2" sizes={H2_SIZES} text={aheadHeadline(ahead.rows.length + ahead.more)} />
                    {ahead.rows.length ? (
                      <div className="wall-front-evs">
                        {ahead.rows.map((row) => (
                          <div key={row.id} className="wall-front-e" data-front-event={row.kind}>
                            <div className="wall-front-etop">
                              <time>{row.time}{row.kind === 'next' ? <span className="wall-front-soon">{row.flag === 'Happening now' ? 'now' : 'next'}</span> : null}</time>
                              <EventPeople title={row.title} past={false} work={workOf(calendar, row.id)} />
                            </div>
                            <Fitted className="wall-front-et" sizes={TITLE_SIZES} text={row.title} />
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>

            <div className="wall-front-col" data-front-col="side">
              {dish ? (
                <div className="wall-front-item" data-front-item="dinner">
                  <div className="wall-front-kick"><KitPicture place="mark" name="dinner" on="card" size={34} kit={kit} />Tonight’s supper</div>
                  <Fitted as="div" className="wall-front-h2" sizes={H2_SIZES} text={dish} />
                </div>
              ) : null}
              {countdown ? (
                <div className="wall-front-item" data-front-item="countdown">
                  <div className="wall-front-kick"><KitPicture place="mark" name="countdown" on="card" size={34} kit={kit} />Counting down</div>
                  <Countdown countdown={countdown} />
                </div>
              ) : null}
              {strokes.length ? (
                <div className="wall-front-item" data-front-item="note">
                  <div className="wall-front-kick"><KitPicture place="mark" name="note" on="card" size={34} kit={kit} />Notice</div>
                  <div className="wall-front-notice" role="img" aria-label="The family’s note"><i className="wall-front-pin" /><NoteSheet strokes={strokes} className="wall-front-ink" /></div>
                </div>
              ) : null}
              {!dish && !countdown && !strokes.length ? (
                <div className="wall-front-item" data-front-item="quiet">
                  <div className="wall-front-kick">At home</div>
                  <div className="wall-front-sub">No supper, countdown or note on the board yet</div>
                </div>
              ) : null}
            </div>

            <div className="wall-front-chores" data-front-item="chores">
              <div className="wall-front-kick">The chore report {board ? <em>{`${tasksPartLine(board)}, as of ${clock.time} ${clock.half}`}</em> : null}</div>
              {rings.length ? (
                <div className="wall-front-girls" data-count={rings.length} ref={girlsRef}>
                  {rings.map((ring) => (
                    <div key={ring.id} className="wall-front-girl" data-done={ring.finished ? 'true' : 'false'}>
                      <span className="wall-ring" style={{ '--p': ring.finished ? 100 : ring.pct } as CSSProperties}>
                        <PersonMark shape="ring" id={ring.id} initial={ring.initial} />
                        {ring.finished ? <s className="wall-front-tick" aria-hidden="true" /> : null}
                      </span>
                      <Fitted as="b" className="wall-front-gname" sizes={GIRL_SIZES} text={ring.name} lines={1} />
                      <span className="wall-front-gcount">{ring.words}</span>
                    </div>
                  ))}
                </div>
              ) : <div className="wall-front-sub">{board ? 'No task lists today' : 'No task lists are on the wall today'}</div>}
            </div>
          </div>
        </div>

        <div className="wall-front-foot">
          <span>{lead ? 'Touch the photograph to open the album at this picture' : 'The family album has no Live Photos for today'}</span>
          <span className="wall-front-mid">{dailyTitle} · Page one</span>
          <span>Touch anywhere else for the board</span>
        </div>
      </div>
    </div>
  );
}
