/**
 * Timers on the kitchen wall (run ISA burrow-wall-command-center, F8).
 *
 * TimersProvider holds the timers' state from Pat's feed (through the feed
 * bridge); TimerPills is the header's row of pills; TimersLayer is the
 * "Timer set" card, the list, the done card and the quiet notice, drawn over
 * the stage after Pat's own layer. The look is the approved timer mockup
 * (`mockups/previews/wall-timers-v1.html`, Alex's yes 2026-11-21) in the
 * wall's own tokens and type. Outside a provider (a screen with no voice feed,
 * a test) there are simply no timers.
 */
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { FeedBridge } from './bridge.ts';
import { createWallTimers, type WallTimers } from './controller.ts';
import {
  initialTimersState,
  missedWords,
  nextPillFit,
  pillPlan,
  pillShape,
  pillsFit,
  pillsShown,
  ringWords,
  timerClock,
  timerHint,
  timerLabel,
  timerListPage,
  TIMER_PILLS_MAX,
  timerSecondsLeft,
  timerShare,
  timerShortName,
  timersHoldReload,
  timerSoon,
  type PillFit,
  type PillPlan,
  type TimerMissed,
  type TimersState,
  type WallTimer,
} from './model.ts';
import { sendTimerAnnounce, sendTimerCancel, sendTimerStop } from '../timer-start/calls.ts';
import { TIMER_NAME_CHOICES } from '../timer-start/presets.ts';
import '../wall-timers.css';
import { timersFront, type TimersFront } from './front.ts';
export type { TimerFront, TimersFront } from './front.ts';

const PRESET_TIMER_NAMES: ReadonlySet<string> = new Set(TIMER_NAME_CHOICES.map(({ key }) => key));

/**
 * What the wall may send to cancel a running timer: only a preset name from
 * the fixed list, never a custom spoken name (ISC-95). Unnamed and custom
 * voice-named timers cancel by their original duration (`totalSeconds`).
 */
export function cancelAskFor(timer: Pick<WallTimer, 'name' | 'totalSeconds'>): { seconds: number; name: string | null } {
  const key = timer.name.trim().toLowerCase();
  return { seconds: Math.max(1, Math.round(timer.totalSeconds)), name: PRESET_TIMER_NAMES.has(key) ? key : null };
}

interface TimersActions {
  openList: () => void;
  closeList: () => void;
  page: (delta: 1 | -1) => void;
  touchList: () => void;
  stop: () => void;
  dismiss: () => void;
  cancel: (id: string) => void;
  leaveHome: () => void;
  startLocal: (ask: { seconds: number; name: string | null }) => void;
  /** The timers' state this instant, before React has drawn it. */
  current: () => TimersState;
}

const QUIET = initialTimersState(0);
const NO_ACTIONS: TimersActions = { openList: () => {}, closeList: () => {}, page: () => {}, touchList: () => {}, stop: () => {}, dismiss: () => {}, cancel: () => {}, leaveHome: () => {}, startLocal: () => {}, current: () => QUIET };

// Two contexts: the state changes every second while a timer runs, and only
// the pills and the layer should draw again for it; the actions never change.
const TimersStateContext = createContext<TimersState>(QUIET);
const TimersActionsContext = createContext<TimersActions>(NO_ACTIONS);

/** Show this timers state to what is inside, with no controls behind it (the provider's own inner half). */
export function TimersShow({ state, children }: { state: TimersState; children?: ReactNode }) {
  return <TimersStateContext.Provider value={state}>{children}</TimersStateContext.Provider>;
}

export function TimersProvider({ bridge, children }: { bridge: FeedBridge; children: ReactNode }) {
  const [state, setState] = useState<TimersState>(() => initialTimersState(Date.now()));
  const ref = useRef<WallTimers | null>(null);
  // The newest state, written as it changes, so the fresh-reload watch reads it between renders.
  const stateRef = useRef(state);
  const announcedAtRef = useRef<number | null>(null);

  useEffect(() => {
    const ringing = state.ringing;
    if (
      !ringing
      || ringing.timers.length === 0
      || !ringing.timers.every((t) => t.id.startsWith('local_'))
    ) {
      announcedAtRef.current = null;
      return;
    }
    if (announcedAtRef.current === ringing.startedAt) return;
    announcedAtRef.current = ringing.startedAt;
    const { name } = cancelAskFor(ringing.timers[0]!);
    void sendTimerAnnounce(name);
  }, [state.ringing]);

  useEffect(() => {
    const timers = createWallTimers({
      now: () => Date.now(),
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (handle) => window.clearTimeout(handle as number),
      onChange: (next) => {
        stateRef.current = next;
        setState(next);
      },
      send: (command) => {
        if (bridge.send(command)) return true;
        const ringing = stateRef.current.ringing;
        if (
          command === 'stop_timer_ringing'
          && ringing
          && ringing.timers.length > 0
          && ringing.timers.every((t) => t.id.startsWith('local_'))
        ) {
          void sendTimerStop();
          return true;
        }
        return false;
      },
    });
    ref.current = timers;
    const off = bridge.listen(timers.frame);
    return () => {
      off();
      timers.dispose();
      ref.current = null;
    };
  }, [bridge]);

  const actions = useMemo<TimersActions>(() => ({
    openList: () => ref.current?.openList(),
    closeList: () => ref.current?.closeList(),
    page: (delta) => ref.current?.page(delta),
    touchList: () => ref.current?.touchList(),
    stop: () => ref.current?.stop(),
    dismiss: () => ref.current?.dismiss(),
    cancel: (id) => ref.current?.cancel(id),
    leaveHome: () => ref.current?.leaveHome(),
    startLocal: (ask) => {
      const now = Date.now();
      const recent = stateRef.current.timers.some(
        (t) => t.totalSeconds === ask.seconds && Math.abs(now - (t.endsAt - t.totalSeconds * 1000)) < 500,
      );
      if (recent) return;
      ref.current?.frame(
        JSON.stringify({
          event: 'timer_ticking',
          data: {
            id: `local_${now.toString(36)}`,
            name: ask.name ?? '',
            total_seconds: ask.seconds,
            seconds_left: ask.seconds,
          },
        }),
      );
    },
    current: () => stateRef.current,
  }), []);

  return (
    <TimersActionsContext.Provider value={actions}>
      <TimersShow state={state}>{children}</TimersShow>
    </TimersActionsContext.Provider>
  );
}

/**
 * A reader of the timers this instant. The fresh-reload watch reads it rather
 * than the last render: a new build never reloads the wall while a timer runs,
 * rings or stands unanswered (ISC-124), because the page is their only record.
 */
export function useTimersNow(): () => TimersNow {
  const { current } = useContext(TimersActionsContext);
  return useMemo(() => () => timersNowOf(current()), [current]);
}

/** What the reload rule asks of the timers (reload-rule.ts). */
export interface TimersNow {
  holdsReload: boolean;
}

/** The reload rule's view of a timers state: the same mapping the page reads through useTimersNow. */
export function timersNowOf(state: TimersState): TimersNow {
  return { holdsReload: timersHoldReload(state) };
}

/** True while the header row carries anything of the timers' (a running timer or the quiet notice): the date shortens to make room. */
export function useTimersInHeader(): boolean {
  const state = useContext(TimersStateContext);
  return state.timers.length > 0 || state.missed !== null;
}

export function useTimersStartLocal(): (ask: { seconds: number; name: string | null }) => void {
  return useContext(TimersActionsContext).startLocal;
}

/** The timers as a reader outside this folder may see them: read-only, no actions, none of the model's inner state (ISC-213). */
export function useTimersFront(): TimersFront {
  return timersFront(useContext(TimersStateContext));
}

// ---------------------------------------------------------------- the pills

/** The header's pills from what the wall knows now. */
export function TimerPills() {
  const state = useContext(TimersStateContext);
  const { openList, dismiss } = useContext(TimersActionsContext);
  return <TimerPillsView state={state} onOpen={openList} onDismiss={dismiss} />;
}

/** The laid-out row: its inner width and gap, and each part's width, read from the page. */
function measureRow(row: HTMLElement): boolean {
  const style = getComputedStyle(row);
  const widths = [...row.children].map((child) => (child as HTMLElement).offsetWidth);
  return pillsFit({
    width: row.clientWidth,
    paddingLeft: Number.parseFloat(style.paddingLeft) || 0,
    paddingRight: Number.parseFloat(style.paddingRight) || 0,
    gap: Number.parseFloat(style.columnGap) || 0,
  }, widths);
}

/**
 * The header row: the quiet notice first when one stands (ISC-155), then the
 * soonest timers as pills, as many as fit whole (two at most), then "+N more"
 * (ISC-115). The row is measured in the real layout after each draw and gives
 * up one pill at a time until what is left fits; when the pills' widths change
 * (a time text gets shorter, the room grows) it tries one back, once, so a
 * hidden pill that now fits shows (ISC-188, `nextPillFit`). A new set of
 * timers, or the notice coming or going, starts again from two.
 */
export function TimerPillsView({ state, onOpen, onDismiss }: { state: TimersState; onOpen: () => void; onDismiss: () => void }) {
  const most = Math.min(TIMER_PILLS_MAX, state.timers.length);
  const notice = state.missed ? missedWords(state.missed).name : '';
  const key = `${notice}\u0002${state.timers.map((t) => `${t.id}\u0000${timerShortName(t)}`).join('\u0001')}`;
  const [fit, setFit] = useState<PillFit>({ key, shown: most, failed: null });
  const shown = pillsShown(fit, key, most);
  const [row, setRow] = useState<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!row) return;
    const next = nextPillFit(fit, { key, most, shape: pillShape(state.timers, state.now, row.clientWidth), fits: measureRow(row) });
    if (next !== fit) setFit(next);
  });

  if (state.timers.length === 0 && !state.missed) return null;
  return (
    <div className="wall-timer-pills" data-timers="pills" ref={setRow}>
      {state.missed ? missedButton(state.missed, onDismiss) : null}
      {pillButtons(pillPlan(state.timers, shown), state.now, onOpen)}
    </div>
  );
}

/**
 * The quiet notice after an alarm nobody stopped (ISC-141, ISC-155): a cream
 * tag in the header row with a still bell, the timer's name and when it rang.
 * One tap puts it away; it ends by itself an hour after it appeared. No scrim,
 * no light, nothing that moves, and no card under it.
 */
export function missedButton(missed: TimerMissed, onDismiss: () => void): ReactNode {
  const words = missedWords(missed);
  return (
    <button key="missed" type="button" className="wall-timer-missed" data-timers="missed" aria-label={`${words.name} finished, ${words.when}. Tap to put this away.`} onClick={onDismiss}>
      {bell('wall-timer-mark')}
      <span className="wall-timer-missed-words">
        {/* Only the name gives way, cut with an ellipsis; "finished" stays whole beside it (ISC-212). */}
        <span className="wall-timer-missed-name"><span className="wall-timer-missed-who">{words.name}</span><span className="wall-timer-missed-done">finished</span></span>
        <span className="wall-timer-missed-when">{`${words.when} · tap to put away`}</span>
      </span>
    </button>
  );
}

/** The pills and the "+N more" pill; each one opens the list (ISC-117). */
export function pillButtons(plan: PillPlan, now: number, onOpen: () => void): ReactNode[] {
  const buttons: ReactNode[] = plan.pills.map((timer) => {
    const left = timerSecondsLeft(timer, now);
    const soon = timerSoon(timer, now);
    return (
      <button
        key={timer.id}
        type="button"
        className="wall-timer-pill"
        data-timers="pill"
        data-soon={soon ? 'true' : undefined}
        aria-label={`${timerLabel(timer)}, ${timerClock(left)} left${soon ? ', soon' : ''}. Tap to see every timer.`}
        onClick={onOpen}
      >
        <span className="wall-timer-ring" style={{ '--p': timerShare(timer, now) } as CSSProperties} aria-hidden="true" />
        <span className="wall-timer-name">{timerShortName(timer)}</span>
        {soon ? <span className="wall-timer-soon">soon</span> : null}
        <span className="wall-timer-left">{timerClock(left)}</span>
      </button>
    );
  });
  if (plan.moreLabel) {
    buttons.push(
      <button key="more" type="button" className="wall-timer-pill wall-timer-more" data-timers="more" aria-label={`${plan.moreLabel}. Tap to see every timer.`} onClick={onOpen}>
        {plan.moreLabel}
      </button>,
    );
  }
  return buttons;
}

// ---------------------------------------------------------------- the layer

/** The bell of the approved mockup. */
function bell(className: string): ReactNode {
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden="true">
      <path d="M24 6a12 12 0 0 0-12 12v8l-4 8h32l-4-8v-8A12 12 0 0 0 24 6z" />
      <path d="M19 38a5 5 0 0 0 10 0" />
    </svg>
  );
}

export function TimersLayer({ home }: { home: boolean }) {
  const state = useContext(TimersStateContext);
  const actions = useContext(TimersActionsContext);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  // The list lives over the home board: the moment the wall shows anything else (a door, the idle return, Zone
  // Mode), an open list is closed in state, so coming home shows the board, never a list left open.
  useEffect(() => {
    if (!home) actions.leaveHome();
  }, [home, actions]);
  const handleCancel = (timer: WallTimer) => {
    if (cancellingId === timer.id) return;
    setCancellingId(timer.id);
    void sendTimerCancel(cancelAskFor(timer)).then((result) => {
      setCancellingId((cur) => (cur === timer.id ? null : cur));
      if (result.ok) actions.cancel(timer.id);
    });
  };
  return (
    <TimersLayerView
      state={state}
      home={home}
      onStop={actions.stop}
      onCloseList={actions.closeList}
      onPage={actions.page}
      onTouchList={actions.touchList}
      onCancel={handleCancel}
      cancellingId={cancellingId}
    />
  );
}

export interface TimersLayerViewProps {
  state: TimersState;
  /** The home board is showing: the list opens only over it (its pills live in the home board's header). */
  home: boolean;
  onStop: () => void;
  onCloseList: () => void;
  onPage: (delta: 1 | -1) => void;
  /** A touch anywhere on the list's card, which restarts its idle wait (ISC-159). */
  onTouchList: () => void;
  onCancel?: (timer: WallTimer) => void;
  cancellingId?: string | null;
}

/**
 * Everything the timers draw over the stage. A plain function of its props
 * with no hooks, so each piece and each tap can be checked directly. The done
 * card is the last thing drawn and sits above every layer of the stage,
 * Pat's included (ISC-125).
 */
export function TimersLayerView({ state, home, onStop, onCloseList, onPage, onTouchList, onCancel, cancellingId }: TimersLayerViewProps) {
  return (
    <div className="wall-timers" data-timers="layer">
      {home && state.list.open && !state.ringing ? listView(state, onCloseList, onPage, onTouchList, onCancel, cancellingId) : null}
      {state.pop && !state.ringing ? popView(state) : null}
      {state.ringing ? doneView(state, onStop) : null}
    </div>
  );
}

/** The card that drops in when a timer is set (ISC-112). */
function popView(state: TimersState): ReactNode {
  const timer = state.pop!.timer;
  return (
    <div className="wall-timer-pop" data-timers="pop" role="status">
      <span className="wall-timer-pop-label">Timer set</span>
      <b className="wall-timer-pop-name">{timerLabel(timer)}</b>
      <i className="wall-timer-pop-time">{timerClock(timer.totalSeconds)}</i>
    </div>
  );
}

/** Every running timer, six to a page (ISC-117, ISC-118), each with a touch Cancel button. */
function listView(
  state: TimersState,
  onClose: () => void,
  onPage: (delta: 1 | -1) => void,
  onTouch: () => void,
  onCancel?: (timer: WallTimer) => void,
  cancellingId?: string | null,
): ReactNode {
  const { rows, page, pages } = timerListPage(state);
  return (
    <div className="wall-timer-list" data-timers="list" role="dialog" aria-modal="true" aria-label="Timers">
      <button type="button" className="wall-timer-backdrop" data-timers="backdrop" data-no-press="" aria-label="Close the timers" onClick={onClose} />
      {/* Any touch on the card, a row, Back, Next or Close, restarts the list's idle wait; the backdrop closes it (ISC-159). */}
      <div className="wall-timer-list-card" data-timers="list-card" onPointerDown={onTouch}>
        <div className="wall-timer-list-head">
          <span className="wall-timer-list-title">Timers</span>
          {pages > 1 ? (
            <>
              <span className="wall-timer-list-page">{`${page + 1} of ${pages}`}</span>
              <button type="button" className="wall-timer-list-button" data-timers="back" disabled={page === 0} onClick={() => onPage(-1)}>Back</button>
              <button type="button" className="wall-timer-list-button" data-timers="next" disabled={page === pages - 1} onClick={() => onPage(1)}>Next</button>
            </>
          ) : null}
          <button type="button" className="wall-timer-list-button" data-timers="close" onClick={onClose}>Close</button>
        </div>
        <div className="wall-timer-rows">
          {rows.map((timer) => (
            <div key={timer.id} className="wall-timer-row" data-timers="row">
              <span className="wall-timer-ring wall-timer-ring-big" style={{ '--p': timerShare(timer, state.now) } as CSSProperties} aria-hidden="true" />
              <ListName label={timerLabel(timer)} />
              <i>{timerClock(timerSecondsLeft(timer, state.now))}</i>
              <em>{`of ${timerClock(timer.totalSeconds)}`}</em>
              <button
                type="button"
                className="wall-timer-row-cancel"
                data-timers="cancel"
                disabled={cancellingId === timer.id}
                aria-label={`Cancel ${timerLabel(timer)}`}
                onClick={() => onCancel?.(timer)}
              >
                {cancellingId === timer.id ? 'Cancelling…' : 'Cancel'}
              </button>
            </div>
          ))}
        </div>
        <p className="wall-timer-hint">{timerHint(state.timers)}</p>
      </div>
    </div>
  );
}

/**
 * A timer's name in the list (ISC-209): one line at the list's size, as it always was. A name that does not fit that
 * line, measured after the draw, takes two lines at a smaller size before its ellipsis. A name found too long stays
 * long, so its row never flips between the two.
 */
function ListName({ label }: { label: string }) {
  const ref = useRef<HTMLElement | null>(null);
  const [long, setLong] = useState<string | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || long === label) return;
    if (el.scrollWidth > el.clientWidth) setLong(label);
  });
  return <b ref={ref} data-long={long === label ? 'true' : undefined}>{label}</b>;
}

/** A timer is done: the whole screen until someone stops it, or the alarm rings out (ISC-120, ISC-121, ISC-123). */
function doneView(state: TimersState, onStop: () => void): ReactNode {
  const words = ringWords(state.ringing!);
  return (
    <div className="wall-timer-done" data-timers="done" role="alertdialog" aria-modal="true" aria-label={`${words.name} ${words.is}`}>
      <div className="wall-timer-done-scrim" />
      <div className="wall-timer-done-light" aria-hidden="true" />
      <div className="wall-timer-done-card">
        {bell('wall-timer-bell')}
        <b className="wall-timer-done-name" data-long={words.name.length > 18 ? 'true' : undefined}>{words.name}</b>
        <span className="wall-timer-done-is">{words.is}</span>
        <button type="button" className="wall-timer-stop" data-timers="stop" onClick={onStop}>STOP</button>
        {state.ringing!.stopOwed
          ? <p className="wall-timer-done-say" data-timers="stop-owed" role="status">Stopping as soon as Pat’s speaker answers. You can also say “Stop”.</p>
          : <p className="wall-timer-done-say">or say “Stop”</p>}
      </div>
    </div>
  );
}

