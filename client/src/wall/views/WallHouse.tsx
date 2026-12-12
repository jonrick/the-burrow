/**
 * THE HOUSE (ISC-29): the family's Map of the Burrow at the wall's own
 * size (F6; WallMap.tsx draws it), with every lamp, speaker, camera eye and
 * spell working exactly as the old wall's opened map did. This file is its
 * controller, carried over from the old page: the map's own login-free reads,
 * a light that asks for the on or off its control names (ISC-190), shows it at
 * once and is put right by the next read, play and pause, and the camera
 * snapshot card. It draws THE HOUSE's bar too, so Home wipes the ink before the
 * board comes back (ISC-2).
 *
 * Four kinds of answer write the one map state: the periodic poll, the read
 * after a command, a light's own change shown at the tap, and a newer
 * /api/panel answer. They share one answer order (answer-order.ts): whatever order they
 * land in, an answer asked for before a newer state was shown never replaces it.
 *
 * Two problem lines, never one: the house not answering reads ("The map lost
 * the house.", cleared by the next good read) and the house's reason for a
 * refused command, held six seconds on its own clock (ISC-10), so a poll that
 * lands a moment later cannot wipe it before anyone reads it.
 */
import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { api, type MapDevice, type MapMediaAction, type MapPanelBlock, type MapRemoteCommand, type MapRoom, type MapSpell, type MapSpellVerb } from '../../api.ts';
import { createAnswerOrder, type AnswerOrder } from '../../answer-order.ts';
import type { MapSnapshotCard } from '../../screens/Map.tsx';
import {
  houseTook,
  panelMapStateFromBlock,
  runPanelMapToggle,
  startPanelMapPolling,
} from '../../screens/PanelMap.tsx';
import type { WallPanel, WallViewHostProps } from '../contract.ts';
import { WallMap, WALL_MAP_CAST_MS, WALL_MAP_REFUSAL_MS, useWallMapInk, type WallMapAnchor, type WallMapCardPlace, type WallMapCast } from '../map/WallMap.tsx';
import { WallMapRemoteCard } from '../map/WallMapRemote.tsx';
import { WallViewBar } from './WallViewBar.tsx';

/** The line a failed read leaves; any other problem text is the house refusing a command. */
export const WALL_HOUSE_LOST = 'The map lost the house.';

export type WallHouseMapDeps = {
  read: () => Promise<MapPanelBlock>;
  setState: Dispatch<SetStateAction<MapPanelBlock | null>>;
  setProblem: Dispatch<SetStateAction<string>>;
  setBusy: (entityId: string, busy: boolean) => void;
  /** False once THE HOUSE has closed: a late answer writes nothing. */
  live: () => boolean;
};

export type WallHouseMap = {
  /** The order the periodic poll shares (startPanelMapPolling). */
  order: AnswerOrder;
  /** A read of the whole house the order let through goes on screen (the poll's `apply`). */
  applyRead: (next: MapPanelBlock) => void;
  /** A /api/panel answer asked at `asked` (the page's answer-order count) carries the map too. */
  fromPanel: (block: MapPanelBlock | undefined, asked: number) => void;
  /** Read the map now; `clearProblem` false keeps a command's problem line. */
  refresh: (clearProblem?: boolean) => Promise<void>;
  /** `command` sends the state the control names, on or off (ISC-190). */
  toggle: (run: { device: MapDevice; command: (state: 'on' | 'off') => Promise<unknown> }) => Promise<void>;
  /** Play or pause, or a TV remote key; `fallback` is the words when the house sends none. */
  media: (run: { device: MapDevice; command: () => Promise<unknown>; fallback?: string }) => Promise<void>;
  /**
   * A command sent from elsewhere on the wall (the home board's Music card)
   * came back with this device as the house now holds it, numbered `at` on the
   * page's count as it arrived: the one device is shown unless the map already
   * shows a read asked after it, and no read asked before it is shown after it
   * (ISC-196).
   */
  answered: (device: MapDevice, at: number) => void;
};

/**
 * THE HOUSE's map state and every answer that writes it, in order. The map
 * starts from the /api/panel read asked at `panelAsked`. A toggle's change on
 * screen, its undo, and a command the house accepted each mark the order, so
 * no read already out (a poll, an earlier refresh, a /api/panel read) can put
 * the state from before them back.
 */
export function createWallHouseMap(deps: WallHouseMapDeps, panelAsked: number): WallHouseMap {
  // Not a private counter: every order numbers its requests from the page's one
  // shared count (answer-order.ts), the same count the panel reader numbers its
  // reads from, so `panelAsked` and a panel answer's `asked` compare directly
  // with this map's own reads, however often the map polls.
  const order = createAnswerOrder();
  order.show(panelAsked);
  // Each light command still out, and whether the house has spoken for that light since its tap.
  // Only two things speak for it: a read of the whole house shown after the tap (a poll, a refresh,
  // a /api/panel answer), or an answer for that same light. Another light's tap or answer marks the
  // map's one order too, but it says nothing about this light, so it never counts.
  const out = new Set<{ entityId: string; heard: boolean }>();
  // Every answer shown passed order.show, which only an answer asked after everything on screen
  // passes, and each tap marked the order when its change went on screen: so a read shown while a
  // command is out was asked after that command's tap.
  const heardRead = () => { for (const command of out) command.heard = true; };
  // Every read of the whole house that goes on screen (the poll, a refresh, the read after a refused
  // or accepted command or cast, a /api/panel answer) says the house answers: the lost-house line
  // comes down, so who is about is drawn again. A command's reason is not that line and stays.
  const applyRead = (next: MapPanelBlock) => {
    deps.setState(next);
    heardRead();
    deps.setProblem((current) => (current === WALL_HOUSE_LOST ? '' : current));
  };
  const refresh = async (clearProblem = true) => {
    const asked = order.ask();
    try {
      const next = await deps.read();
      if (!deps.live() || !order.show(asked)) return;
      applyRead(next);
      if (clearProblem) deps.setProblem('');
    } catch {
      // A failure takes its place in the order like an answer: an older read landing after it is not shown.
      if (deps.live() && order.show(asked)) deps.setProblem((current) => current || WALL_HOUSE_LOST);
    }
  };
  return {
    order,
    applyRead,
    fromPanel(block, asked) {
      const next = panelMapStateFromBlock(block);
      if (next && order.show(asked)) applyRead(next);
    },
    refresh,
    async toggle({ device, command }) {
      const mine = { entityId: device.entity_id, heard: false };
      let succeeded = false;
      try {
        succeeded = await runPanelMapToggle({
          device,
          // The optimistic change and its undo are both newer than any read already out.
          setState: (update) => {
            order.mark();
            deps.setState(update);
          },
          // Starting a command clears nothing: only a good read takes the lost-house line down.
          setProblem: (action) => { if (action !== '') deps.setProblem(action); },
          setBusy: deps.setBusy,
          command: (state) => {
            out.add(mine);
            return houseTook(() => command(state));
          },
          // A read of the house, or this light's own answer, shown since the tap says what it holds now.
          newerShown: () => mine.heard,
        });
      } finally {
        out.delete(mine);
      }
      if (succeeded) order.mark();
      await refresh(succeeded);
    },
    async media({ device, command, fallback }) {
      deps.setBusy(device.entity_id, true);
      let succeeded = false;
      try {
        await houseTook(command);
        succeeded = true;
        order.mark();
      } catch (error) {
        if (deps.live()) deps.setProblem(error instanceof Error ? error.message : fallback ?? 'The music would not answer.');
      } finally {
        await refresh(succeeded);
        if (deps.live()) deps.setBusy(device.entity_id, false);
      }
    },
    answered(device, at) {
      if (!order.show(at)) return;
      for (const command of out) if (command.entityId === device.entity_id) command.heard = true;
      deps.setState((current) => current && {
        ...current,
        devices: current.devices.map((shown) => (shown.entity_id === device.entity_id ? device : shown)),
      });
    },
  };
}

/**
 * An open card is modal (review, 2026-11-23): everything of THE HOUSE beside it, from the card up to
 * `top` (THE HOUSE's own view root, which holds its bar), is made `inert`, so no control behind the
 * card can be pressed or focused. Each sibling on the way up is held, never the card's own ancestors.
 * An element that already carries `inert` (React's, or the page's) is left as it was. Returns the
 * release, which takes off exactly what it put on.
 */
export function holdBehind(card: Element, top: Element): () => void {
  const held: Element[] = [];
  if (card === top || !top.contains(card)) return () => {};
  for (let node: Element = card; node !== top && node.parentElement; node = node.parentElement) {
    for (const sibling of Array.from(node.parentElement.children)) {
      if (sibling === node || sibling.hasAttribute('inert')) continue;
      sibling.setAttribute('inert', '');
      held.push(sibling);
    }
    if (node.parentElement === top) break;
  }
  return () => { for (const el of held) el.removeAttribute('inert'); };
}

/** The state the floors draw: while the house is lost, nobody is shown about (footprints never outlive the house). */
export function withoutSomeone(state: MapPanelBlock): MapPanelBlock {
  return {
    ...state,
    floors: state.floors.map((floor) => ({
      ...floor,
      rooms: floor.rooms.map((room) => {
        const { someone: _gone, ...rest } = room as MapRoom & { someone?: boolean };
        return rest;
      }),
    })),
  };
}

/** The speaker card's first sentence: what the house says, in the same words as the floor's mediaWord. */
function speakerSays(state: string): string {
  if (state === 'playing') return 'Music is playing.';
  if (state === 'paused') return 'The music is paused.';
  if (state === 'standby' || state === 'off') return 'The speaker is off.';
  if (state === 'unavailable') return 'The speaker is out of reach.';
  return `The speaker is ${state}.`;
}

const SPEAKER_DOWN = (
  <svg className="wall-map-ctrl-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M3 9v6h4l5 4V5L7 9H3z" />
    <path d="M15 12h6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
);
const SPEAKER_UP = (
  <svg className="wall-map-ctrl-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M3 9v6h4l5 4V5L7 9H3z" />
    <path d="M15 12h6M18 9v6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
);
const NEXT_TRACK = (
  <svg className="wall-map-ctrl-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M15.5 5H18v14h-2.5zM4 5l10.5 7L4 19z" />
  </svg>
);

export function WallHouse({ panel, panelAsked, answer, onHome }: { panel: WallPanel; panelAsked: number; answer?: WallViewHostProps['houseAnswer']; onHome: () => void }) {
  const [state, setState] = useState<MapPanelBlock | null>(() => panelMapStateFromBlock(panel.blocks.map) ?? null);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [lost, setLost] = useState('');
  const [refusal, setRefusal] = useState('');
  // The card that was open when the refusal came: it says the reason too, since the Map's line is inert behind it.
  const [refusalCard, setRefusalCard] = useState<string | null>(null);
  const [activeMediaId, setActiveMediaId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<MapSnapshotCard | null>(null);
  const [cardPlace, setCardPlace] = useState<WallMapCardPlace | null>(null);
  const [spellBusy, setSpellBusy] = useState<string | null>(null);
  const mounted = useRef(true);
  const snapshotUrl = useRef<string | null>(null);
  const snapshotRequest = useRef(0);
  // What is on screen at the moment of a press: every handler looks its device up here by id (ISC-190).
  const shown = useRef(state);
  shown.current = state;
  const busyNow = useRef(new Set<string>());
  const lostNow = useRef('');
  const refusalTimer = useRef<number | null>(null);
  const casting = useRef(false);
  // Set the moment Home or Escape starts the wipe: from then no command is sent and no card opens (review, 2026-11-23).
  const leavingNow = useRef(false);
  const [castShown, setCastShown] = useState<WallMapCast | null>(null);
  const castTimer = useRef<number | null>(null);
  const { ink, round, replay, leave } = useWallMapInk(onHome);
  const [map] = useState(() => createWallHouseMap({
    read: api.panelMapState,
    setState,
    setProblem,
    setBusy: markBusy,
    live: () => mounted.current,
  }, panelAsked));

  // A /api/panel answer carries the map too; it is shown only when it was
  // asked after the map on screen.
  useEffect(() => {
    map.fromPanel(panel.blocks.map, panelAsked);
  }, [map, panel.blocks.map, panelAsked]);

  // A command the home board sent came back (ISC-196). One that came back
  // before THE HOUSE opened is already in the panel it opened from, so taking
  // it again changes nothing; a read asked after it still wins.
  useEffect(() => {
    if (answer) map.answered(answer.device, answer.at);
  }, [map, answer]);

  useEffect(() => startPanelMapPolling({
    visibility: () => document.visibilityState,
    schedule: (run, delay) => window.setTimeout(run, delay),
    cancel: (timer) => window.clearTimeout(timer),
    subscribe: (listener) => {
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
    order: map.order,
    load: api.panelMapState,
    apply: map.applyRead,
    onSuccess: () => setProblem(''),
    onFailure: () => setProblem('The map lost the house.'),
  }), [map]);

  // The map's own first read as THE HOUSE opens, so what it shows (who is about) is the house now,
  // not the home board's copy; the poll's first read is 4 s away.
  useEffect(() => {
    void map.refresh();
  }, [map]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      snapshotRequest.current += 1;
      if (snapshotUrl.current) URL.revokeObjectURL(snapshotUrl.current);
      snapshotUrl.current = null;
      if (refusalTimer.current !== null) window.clearTimeout(refusalTimer.current);
      refusalTimer.current = null;
      if (castTimer.current !== null) window.clearTimeout(castTimer.current);
      castTimer.current = null;
    };
  }, []);

  // An open card is modal: the focus goes into it, THE HOUSE behind it is inert while it is open,
  // and on Close, Escape or Home the focus goes back to the mark that opened it. Run after every
  // commit, so whatever THE HOUSE draws while a card is open (a line, a cast) is held too.
  const cardRef = useRef<HTMLElement | null>(null);
  const houseRef = useRef<HTMLDivElement | null>(null);
  const heldFor = useRef<string | null>(null);
  const openFor = activeMediaId && current(activeMediaId)
    ? activeMediaId
    : snapshot && current(snapshot.entityId)
      ? snapshot.entityId
      : null;
  const openNow = useRef(openFor);
  openNow.current = openFor;

  // When a speaker or camera disappears from the wall (e.g. hidden in the Keeper), clear the open
  // card state so un-hiding it later never reopens the card unasked.
  useEffect(() => {
    if (!state) return;
    const has = (entityId: string) => state.devices.some((device) => device.entity_id === entityId);
    if (activeMediaId && !has(activeMediaId)) setActiveMediaId(null);
    if (snapshot && !has(snapshot.entityId)) {
      snapshotRequest.current += 1;
      if (snapshotUrl.current) URL.revokeObjectURL(snapshotUrl.current);
      snapshotUrl.current = null;
      setSnapshot(null);
    }
  }, [state, activeMediaId, snapshot]);
  useLayoutEffect(() => {
    const card = openFor ? cardRef.current : null;
    const top = houseRef.current?.parentElement ?? null;
    const release = card && top ? holdBehind(card, top) : () => {};
    if (card && heldFor.current !== openFor) card.focus({ preventScroll: true });
    else if (!card && heldFor.current && top) {
      const opener = Array.from(top.querySelectorAll<HTMLElement>('button[data-wmf-devices]'))
        .find((mark) => mark.getAttribute('data-wmf-devices') === heldFor.current);
      opener?.focus({ preventScroll: true });
    }
    heldFor.current = card ? openFor : null;
    return release;
  });

  // Escape closes an open card, else leaves the way Home does (with the wipe).
  const escape = useRef(() => {});
  escape.current = () => {
    if (snapshot || activeMediaId) closeCard();
    else leaveHome();
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== 'Escape') return;
      event.preventDefault();
      escape.current();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  function markBusy(entityId: string, on: boolean) {
    if (on) busyNow.current.add(entityId);
    else busyNow.current.delete(entityId);
    setBusy((current) => {
      const next = new Set(current);
      if (on) next.add(entityId);
      else next.delete(entityId);
      return next;
    });
  }

  /** The house's reason for a refusal: on screen WALL_MAP_REFUSAL_MS, replaced only by a newer one. */
  function showRefusal(text: string) {
    if (!mounted.current) return;
    if (refusalTimer.current !== null) window.clearTimeout(refusalTimer.current);
    setRefusal(text);
    setRefusalCard(openNow.current);
    refusalTimer.current = window.setTimeout(() => {
      refusalTimer.current = null;
      if (mounted.current) setRefusal('');
    }, WALL_MAP_REFUSAL_MS);
  }

  /** A cast the house accepted: shown WALL_MAP_CAST_MS, and a newer cast starts it over. */
  function showCast(name: string) {
    if (!mounted.current) return;
    if (castTimer.current !== null) window.clearTimeout(castTimer.current);
    setCastShown((current) => ({ name, n: (current?.n ?? 0) + 1 }));
    castTimer.current = window.setTimeout(() => {
      castTimer.current = null;
      if (mounted.current) setCastShown(null);
    }, WALL_MAP_CAST_MS);
  }

  /**
   * The one problem setter the controller and the poll are given, split in two:
   * '' and the lost-house line go to the lost-house line (a good read clears it);
   * any other words are the house refusing a command, and hold on their own clock.
   * The function form (a failed read keeps a line already up) reads the lost-house line.
   */
  function setProblem(action: SetStateAction<string>) {
    const next = typeof action === 'function' ? action(lostNow.current) : action;
    if (next === '' || next === WALL_HOUSE_LOST) {
      lostNow.current = next;
      setLost(next);
      return;
    }
    showRefusal(next);
  }

  /** The device as it is on screen now, by id: a mark or an opened card may hold an older copy. */
  function current(entityId: string): MapDevice | null {
    return shown.current?.devices.find((device) => device.entity_id === entityId) ?? null;
  }

  /** A lamp or a switch: sends the state its control names, from the device as it is now. */
  function power(pressed: MapDevice) {
    const device = current(pressed.entity_id);
    if (leavingNow.current || !device || busyNow.current.has(device.entity_id)) return;
    void map.toggle({ device, command: (state) => api.panelMapPower(device.entity_id, state) });
  }

  async function cast(spell: MapSpell, verb: MapSpellVerb) {
    if (leavingNow.current || casting.current) return;
    casting.current = true;
    setSpellBusy(spell.entity_id);
    try {
      await houseTook(() => api.panelCastMapSpell(spell.entity_id, verb));
      // The house took it: the cast's moment, its name in words, for WALL_MAP_CAST_MS.
      showCast(spell.display_name);
    } catch (error) {
      showRefusal(error instanceof Error ? error.message : 'That spell would not answer.');
    } finally {
      // The house shows what the spell did (and clears any stale lost-house line if the link
      // recovered) without clobbering the refusal line.
      void map.refresh(false);
      casting.current = false;
      if (mounted.current) setSpellBusy(null);
    }
  }

  function closeSnapshot() {
    snapshotRequest.current += 1;
    if (snapshotUrl.current) URL.revokeObjectURL(snapshotUrl.current);
    snapshotUrl.current = null;
    setSnapshot(null);
  }

  function closeCard() {
    closeSnapshot();
    setActiveMediaId(null);
  }

  async function openSnapshot(device: MapDevice) {
    if (leavingNow.current) return;
    const request = snapshotRequest.current + 1;
    snapshotRequest.current = request;
    if (snapshotUrl.current) URL.revokeObjectURL(snapshotUrl.current);
    snapshotUrl.current = null;
    setActiveMediaId(null);
    setSnapshot({ entityId: device.entity_id, name: device.display_name, src: null, loading: true, problem: '' });
    markBusy(device.entity_id, true);
    try {
      const blob = await api.panelMapSnapshot(device.entity_id);
      if (!mounted.current || snapshotRequest.current !== request) return;
      const src = URL.createObjectURL(blob);
      snapshotUrl.current = src;
      setSnapshot({ entityId: device.entity_id, name: device.display_name, src, loading: false, problem: '' });
    } catch (error) {
      if (!mounted.current || snapshotRequest.current !== request) return;
      setSnapshot({
        entityId: device.entity_id,
        name: device.display_name,
        src: null,
        loading: false,
        problem: error instanceof Error ? error.message : 'That eye could not see.',
      });
    } finally {
      if (mounted.current) markBusy(device.entity_id, false);
    }
  }

  // Leaving closes any open card first, so nothing stands over the ink while it wipes, and refuses every press after it.
  function leaveHome() {
    leavingNow.current = true;
    closeCard();
    leave();
  }

  const bar = <WallViewBar door="house" onHome={leaveHome} />;
  if (!state) {
    // With no map to show, a read that failed is the news: the house could not be reached, not that the Map is absent.
    return (
      <>
        {bar}
        <div className="wall-view-body wall-house">
          {lost ? <p className="wall-pane-empty" role="status" data-wall-house-lost="">{lost}</p> : <p className="wall-pane-empty">The Map is not on the wall today.</p>}
        </div>
      </>
    );
  }

  const place = (device: MapDevice | null, anchor?: WallMapAnchor): WallMapCardPlace => ({ floor: device?.floor === 2 ? 2 : 1, ...(anchor ? { anchor } : {}) });
  const closeButton = <button type="button" className="wall-map-card-close" onClick={closeCard}>Close</button>;
  // A lamp opens no card: its own candle presses its own state (ISC-16).
  let card = null;
  if (activeMediaId) {
    const music = current(activeMediaId);
    const tvRemote = music?.kind === 'media' ? music.extra?.remote : undefined;
    if (music && tvRemote) {
      // A screen with a remote opens the remote (Map run ISA ISC-23); a speaker keeps the music card (ISC-26).
      card = (
        <WallMapRemoteCard
          device={music}
          remote={tvRemote}
          busy={busy.has(music.entity_id)}
          refusal={refusal && refusalCard === music.entity_id ? refusal : ''}
          cardRef={cardRef}
          closeButton={closeButton}
          onCommand={(command: MapRemoteCommand) => {
            const device = current(music.entity_id);
            if (leavingNow.current || !device || busyNow.current.has(device.entity_id)) return;
            void map.media({ device, command: () => api.panelMapRemote(device.entity_id, command), fallback: 'The remote would not answer.' });
          }}
        />
      );
    } else if (music) {
      const playing = music.state === 'playing';
      const sendMedia = (action: MapMediaAction) => {
        const device = current(music.entity_id);
        if (leavingNow.current || !device || busyNow.current.has(device.entity_id)) return;
        const runMedia = api.panelMapMedia as (entity_id: string, action: MapMediaAction) => ReturnType<typeof api.panelMapMedia>;
        void map.media({ device, command: () => runMedia(device.entity_id, action) });
      };
      card = (
        <section ref={cardRef} tabIndex={-1} className="wall-map-card" role="dialog" aria-modal="true" aria-label={music.display_name} data-wall-map-card="media">
          <b>{music.display_name}</b>
          <p className="wall-map-card-says">{speakerSays(music.state)}{music.extra?.title ? ` ${music.extra.title}${music.extra.artist ? `, by ${music.extra.artist}` : ''}.` : ''}</p>
          <button
            type="button"
            className="wall-map-card-action"
            disabled={busy.has(music.entity_id)}
            data-wall-map-media={music.entity_id}
            onClick={() => {
              const device = current(music.entity_id);
              if (leavingNow.current || !device || busyNow.current.has(device.entity_id)) return;
              const action = device.state === 'playing' ? 'pause' : 'play';
              void map.media({ device, command: () => api.panelMapMedia(device.entity_id, action) });
            }}
          >
            {playing ? 'Pause the music' : 'Play the music'}
          </button>
          <div className="wall-map-card-controls" role="group" aria-label="Speaker controls">
            <button
              type="button"
              className="wall-map-card-ctrl"
              aria-label="Quieter"
              disabled={busy.has(music.entity_id)}
              data-wall-map-media-action="volume_down"
              onClick={() => sendMedia('volume_down')}
            >
              {SPEAKER_DOWN}
            </button>
            <button
              type="button"
              className="wall-map-card-ctrl"
              aria-label="Louder"
              disabled={busy.has(music.entity_id)}
              data-wall-map-media-action="volume_up"
              onClick={() => sendMedia('volume_up')}
            >
              {SPEAKER_UP}
            </button>
            <button
              type="button"
              className="wall-map-card-ctrl wall-map-card-ctrl-next"
              aria-label="Next song"
              disabled={busy.has(music.entity_id)}
              data-wall-map-media-action="next"
              onClick={() => sendMedia('next')}
            >
              {NEXT_TRACK}
              <span>Next</span>
            </button>
          </div>
          {refusal && refusalCard === music.entity_id ? <p className="wall-map-card-refusal" role="alert" data-wall-map-card-refusal="">{refusal}</p> : null}
          {closeButton}
        </section>
      );
    }
  } else if (snapshot && current(snapshot.entityId)) {
    card = (
      <section ref={cardRef} tabIndex={-1} className="wall-map-card" role="dialog" aria-modal="true" aria-label={snapshot.name} data-wall-map-card="camera">
        <b>{snapshot.name}</b>
        <div className="wall-map-card-shot">
          {snapshot.src ? <img src={snapshot.src} alt={`A live look through ${snapshot.name}`} />
            : snapshot.loading ? <p role="status">the eye is opening…</p>
              : <p role="alert">{snapshot.problem || 'That eye could not see.'}</p>}
        </div>
        {refusal && refusalCard === snapshot.entityId ? <p className="wall-map-card-refusal" role="alert" data-wall-map-card-refusal="">{refusal}</p> : null}
        {closeButton}
      </section>
    );
  }

  return (
    <>
      {bar}
      <div className="wall-view-body wall-house" ref={houseRef}>
        <WallMap
          state={lost ? withoutSomeone(state) : state}
          houseName={panel.branding?.houseName}
          busy={busy}
          ink={ink}
          round={round}
          onReplay={replay}
          spellBusy={spellBusy}
          onCast={(spell, verb) => void cast(spell, verb)}
          onLamp={power}
          onSwitch={power}
          onMedia={(device, anchor) => {
            if (leavingNow.current) return;
            closeSnapshot();
            setActiveMediaId(device.entity_id);
            setCardPlace(place(device, anchor));
          }}
          onCamera={(device, anchor) => {
            if (leavingNow.current) return;
            setCardPlace(place(device, anchor));
            void openSnapshot(device);
          }}
          card={card}
          cardPlace={card ? cardPlace : null}
          onCloseCard={closeCard}
          lostLine={lost}
          refusalLine={refusal}
          cast={castShown}
        />
      </div>
    </>
  );
}
