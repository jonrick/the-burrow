import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type ComponentProps,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react';
import {
  api,
  isMapSpeakerCandidate,
  mapCameraSnapshotUrl,
  readMapCameraStream,
  type MapDevice,
  type MapLiveState,
  type MapRemote,
  type MapRemoteCommand,
  type MapRoomCrop,
  type MapSpell,
  type MapSpellVerb,
  type MapSpellZone,
  type MapState,
} from '../api.ts';
import {
  fanMapPins,
  fitMapPins,
  MAP_FLOOR_PIN_GAP,
  roomPinGap,
  type MapPinOffset,
  type MapPinBounds,
} from './map-pins.ts';
import { MapMusicModal } from './MapMusic.tsx';
import { MapDinner } from './MapDinner.tsx';
import { MAP_PLAN } from '../../../server/modules/map/plan.ts';
import {
  MAP_HOUSE_BOX,
  houseCanvasStyle,
  mapUnfoldGate,
  readMapFloor,
  writeMapFloor,
} from './map-house.ts';

const canvas = MAP_PLAN.canvas;

/* The Map's parchment is character. Measure its canvas without resizing art;
   only the HTML device buttons receive responsive offsets. */
function useMapPinBounds(cropped = false) {
  const ref = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState<MapPinBounds | null>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const rect = node.getBoundingClientRect();
      const visible = cropped ? node.parentElement!.getBoundingClientRect() : rect;
      const style = getComputedStyle(node);
      const borderLeft = parseFloat(style.borderLeftWidth) || 0;
      const borderTop = parseFloat(style.borderTopWidth) || 0;
      const borderX = borderLeft + (parseFloat(style.borderRightWidth) || 0);
      const borderY = borderTop + (parseFloat(style.borderBottomWidth) || 0);
      const outerWidth = parseFloat(style.width) + (style.boxSizing === 'border-box' ? 0 :
        borderX + (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0));
      const outerHeight = parseFloat(style.height) + (style.boxSizing === 'border-box' ? 0 :
        borderY + (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0));
      // Absolute percentages resolve against the padding box, inside borders.
      const width = outerWidth - borderX;
      const height = outerHeight - borderY;
      if (width < 44 || height < 44 || rect.width === 0 || rect.height === 0) return;
      // Floor-switch animation scales the painted rect, not CSS layout.
      // Offsets are CSS pixels and must survive the animation finishing.
      const scaleX = rect.width / outerWidth;
      const scaleY = rect.height / outerHeight;
      const originX = rect.left + borderLeft * scaleX;
      const originY = rect.top + borderTop * scaleY;
      const next = {
        width, height,
        // Candle artwork may grow with its room; pin collisions use one tap target.
        targetSize: 44,
        left: Math.max(0, (Math.max(0, visible.left) - originX) / scaleX),
        top: Math.max(0, (visible.top - originY) / scaleY),
        right: Math.min(width, (Math.min(document.documentElement.clientWidth, visible.right) - originX) / scaleX),
        bottom: Math.min(height, (visible.bottom - originY) / scaleY),
      };
      setBounds((current) => current && Object.keys(next).every((key) =>
        current[key as keyof MapPinBounds] === next[key as keyof MapPinBounds]) ? current : next);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    if (cropped && node.parentElement) observer.observe(node.parentElement);
    const observedButtons = new Set<Element>();
    const syncButtons = () => {
      const buttons = new Set(node.querySelectorAll('.map-device-button'));
      for (const button of observedButtons) if (!buttons.has(button)) { observer.unobserve(button); observedButtons.delete(button); }
      for (const button of buttons) if (!observedButtons.has(button)) { observer.observe(button); observedButtons.add(button); }
      measure();
    };
    // Polls can change the device inventory without resizing the painted canvas.
    const inventoryObserver = new MutationObserver(syncButtons);
    inventoryObserver.observe(node, { childList: true, subtree: true });
    window.addEventListener('resize', measure);
    syncButtons();
    return () => { inventoryObserver.disconnect(); observer.disconnect(); window.removeEventListener('resize', measure); };
  }, [cropped]);
  return { ref, bounds };
}
// Both floor paintings are 2048px wide; cap the shared house crop at those native pixels.
const MAP_NATIVE_ART_WIDTH = 2048;
const mapPixelX = (percent: number) => percent * canvas.width / 100;
const mapPixelY = (percent: number) => percent * canvas.height / 100;
const mapPercentX = (pixel: number) => pixel / canvas.width * 100;
const mapPercentY = (pixel: number) => pixel / canvas.height * 100;

export const MAP_POLL_MS = 4_000;
export const MAP_CAMERA_SNAPSHOT_REFRESH_MS = 2_000;
export const MAP_DOG_FLOOR_TRANSFER_MS = 3_600;

export function mapPollDelay(
  visibilityState: DocumentVisibilityState,
): number | null {
  return visibilityState === 'visible' ? MAP_POLL_MS : null;
}

type MapViewProps = {
  state: MapState;
  still?: boolean;
  problem: string;
  busyDevices?: ReadonlySet<string>;
  activeMediaId?: string | null;
  snapshotCard?: MapSnapshotCard | null;
  openRoomId?: string | null;
  onToggle?: (device: MapDevice) => void;
  onCameraOpen?: (device: MapDevice) => void;
  onMediaOpen?: (device: MapDevice) => void;
  onMediaAction?: (device: MapDevice, action: 'play' | 'pause') => void;
  onRemoteOpen?: (device: MapDevice) => void;
  onRoomOpen?: (roomId: string) => void;
  onRoomClose?: () => void;
  onCloseCard?: () => void;
  busySpell?: string | null;
  spellProblem?: string;
  onSpellCast?: (spell: MapSpell, verb: MapSpellVerb) => void;
};

export type MapPresentationProps = {
  state: MapLiveState;
  still?: boolean;
  problem: string;
  titleId?: string;
  title?: string;
  renderLabelsAsHtml?: boolean;
  assetSources?: Partial<Record<1 | 2, string>>;
  busyDevices?: ReadonlySet<string>;
  activeMediaId?: string | null;
  /** Phase-5 PanelMap compatibility; clusters are no longer rendered. */
  activeClusterIds?: readonly string[] | null;
  snapshotCard?: MapSnapshotCard | null;
  openRoomId?: string | null;
  onToggle?: (device: MapDevice) => void;
  onCameraOpen?: (device: MapDevice) => void;
  onMediaOpen?: (device: MapDevice) => void;
  onRemoteOpen?: (device: MapDevice) => void;
  /** Phase-5 PanelMap compatibility; clusters are no longer rendered. */
  onClusterOpen?: (devices: readonly MapDevice[]) => void;
  onMediaAction?: (device: MapDevice, action: 'play' | 'pause') => void;
  onRoomOpen?: (roomId: string) => void;
  onRoomClose?: () => void;
  onCloseCard?: () => void;
  spellStrip?: ReactNode;
  dinnerControl?: ReactNode;
  /**
   * The family Map's Christmas hiding places (masthead, parchment, legend).
   * Only `MapView`, the family screen, passes them: the wall's and the
   * Keeper's maps never host a sticker (ISC-49).
   */
  stickerSpots?: { masthead: ReactNode; parchment: ReactNode; legend: ReactNode };
};

type MapPosition = CSSProperties & {
  '--map-x': number;
  '--map-y': number;
  '--map-fan-x'?: string;
  '--map-fan-y'?: string;
};
type MapLabelPosition = MapPosition & {
  '--map-rotate': string;
};
type RoomLabelPosition = MapPosition & {
  '--map-label-rotate': string;
};
type MapRegionPosition = MapPosition & {
  '--map-width': number;
  '--map-height': number;
};
type MapFootprintPosition = MapPosition & {
  '--map-rotate': string;
  '--map-step': number;
};
type MapFloorView = MapState['floors'][number] & { devices: MapDevice[] };
type MapRoomCoordinates = { x: number; y: number };
export type MapDogTarget = MapRoomCoordinates & {
  room: string;
  roomLabel: string;
  floor: 1 | 2;
  mode: NonNullable<MapLiveState['dogs']>['mode'];
  sleeping: boolean;
};
export type MapDogFloorTransfer = {
  phase: 'absent' | 'present' | 'departing' | 'waiting' | 'arriving';
  shown: MapDogTarget | null;
  pending: MapDogTarget | null;
};
export type MapDogFloorTransferEvent =
  | { type: 'target'; target: MapDogTarget | null; floor: 1 | 2 }
  | { type: 'departed' }
  | { type: 'arrived' };
export type MapScribble = {
  text: string;
  x: number;
  y: number;
  rotate?: number;
  onParch?: boolean;
};
export type MapSnapshotCard = {
  entityId: string;
  name: string;
  src: string | null;
  loading: boolean;
  problem: string;
};

export function mapSpellVerb(entityId: string): MapSpellVerb | null {
  const domain = entityId.slice(0, entityId.indexOf('.'));
  if (domain === 'scene') return 'scene.turn_on';
  if (domain === 'script') return 'script.turn_on';
  if (domain === 'automation') return 'automation.trigger';
  return null;
}

export function resolveMapDogTarget(
  dogs: MapLiveState['dogs'],
  floors: MapLiveState['floors'],
  roomArt: MapLiveState['roomArt'],
): MapDogTarget | null {
  if (!dogs) return null;
  const roomId = dogs.mode === 'den' ? 'living' : dogs.room;
  for (const floor of floors) {
    const room = floor.rooms.find((candidate) => candidate.id === roomId);
    const crop = roomArt[roomId]?.crop;
    if (room && crop) {
      const den = dogs.mode === 'den';
      const candidates = den
        ? [{ xFraction: .76, yFraction: .74 }]
        : [
            { xFraction: .24, yFraction: .30 },
            { xFraction: .76, yFraction: .30 },
            { xFraction: .24, yFraction: .72 },
            { xFraction: .76, yFraction: .72 },
          ];
      const position = candidates
        .map(({ xFraction, yFraction }) => ({
          x: mapPercentX(crop.x + crop.w * xFraction),
          y: mapPercentY(crop.y + crop.h * yFraction),
        }))
        .reduce((farthest, candidate) => (
          Math.hypot(candidate.x - room.cx, candidate.y - room.cy)
            > Math.hypot(farthest.x - room.cx, farthest.y - room.cy)
            ? candidate
            : farthest
        ));
      return {
        room: room.id,
        roomLabel: room.label,
        floor: floor.floor,
        ...position,
        mode: dogs.mode,
        sleeping: dogs.mode !== 'awake',
      };
    }
  }
  return null;
}

export function initialMapDogFloorTransfer(
  target: MapDogTarget | null,
  floor: 1 | 2,
): MapDogFloorTransfer {
  return target?.floor === floor
    ? { phase: 'present', shown: target, pending: null }
    : { phase: 'absent', shown: null, pending: null };
}

export function reduceMapDogFloorTransfer(
  current: MapDogFloorTransfer,
  event: MapDogFloorTransferEvent,
): MapDogFloorTransfer {
  if (event.type === 'departed') {
    return current.phase === 'departing'
      ? { phase: 'absent', shown: null, pending: null }
      : current;
  }
  if (event.type === 'arrived') {
    return current.phase === 'waiting' && current.pending
      ? { phase: 'arriving', shown: current.pending, pending: null }
      : current;
  }

  if (event.target?.floor === event.floor) {
    if (current.shown) {
      return { phase: 'present', shown: event.target, pending: null };
    }
    return { phase: 'waiting', shown: null, pending: event.target };
  }
  if (current.shown) {
    return { phase: 'departing', shown: current.shown, pending: null };
  }
  return { phase: 'absent', shown: null, pending: null };
}

/**
 * The dogs' floor transfer for one floor's drawing (ISC-347), shared by every
 * map that draws them (this Map, the panel, the wall's Map): a new room on the
 * same floor keeps the pair shown so its drawing can drift there; a move to the
 * other floor leaves this one for MAP_DOG_FLOOR_TRANSFER_MS before the other
 * floor's drawing arrives. `target` is where the house says the dogs are, in
 * whatever units the caller draws in; only its floor and identity matter here.
 */
export function useMapDogFloorTransfer(
  target: MapDogTarget | null,
  floor: 1 | 2,
): MapDogFloorTransfer {
  const [transfer, dispatchTransfer] = useReducer(
    reduceMapDogFloorTransfer,
    { target, floor },
    ({ target: initialTarget, floor: initialFloor }) => (
      initialMapDogFloorTransfer(initialTarget, initialFloor)
    ),
  );
  useEffect(() => {
    dispatchTransfer({ type: 'target', target, floor });
  }, [
    floor,
    target?.floor,
    target?.mode,
    target?.room,
    target?.sleeping,
    target?.x,
    target?.y,
  ]);
  useEffect(() => {
    if (transfer.phase !== 'departing' && transfer.phase !== 'waiting') return;
    const event: MapDogFloorTransferEvent = transfer.phase === 'departing'
      ? { type: 'departed' }
      : { type: 'arrived' };
    const timer = window.setTimeout(() => {
      dispatchTransfer(event);
    }, MAP_DOG_FLOOR_TRANSFER_MS);
    return () => window.clearTimeout(timer);
  }, [transfer.phase]);
  return transfer;
}

export function MapDogPair({
  dogs,
  floors,
  roomArt,
  floor,
  compact = false,
}: {
  dogs: MapLiveState['dogs'];
  floors: MapLiveState['floors'];
  roomArt: MapLiveState['roomArt'];
  floor: 1 | 2;
  compact?: boolean;
}): ReactElement | null {
  if (!dogs) return null;
  const target = resolveMapDogTarget(dogs, floors, roomArt);
  const transfer = useMapDogFloorTransfer(target, floor);

  const shown = transfer.shown;
  const mode = shown?.sleeping ? 'sleeping' : 'awake';
  return (
    <span
      className={[
        'map-dog-pair',
        'map-dog-pair-drift',
        `map-dog-transfer-${transfer.phase}`,
        shown ? `map-dog-pair-${shown.mode}` : '',
        shown ? `map-dog-pair-${mode}` : '',
        compact ? 'map-dog-pair-compact' : '',
      ].filter(Boolean).join(' ')}
      style={shown ? position(shown.x, shown.y) : undefined}
      data-map-dog-floor-wrapper={floor}
      data-map-dogs-room={shown?.room}
      data-map-dogs-floor={shown?.floor}
      role={shown ? 'img' : undefined}
      aria-hidden={shown ? undefined : true}
      aria-label={shown
        ? `Biscuit and Pip are ${shown.sleeping ? 'sleeping' : 'awake'} in ${shown.roomLabel}`
        : undefined}
    >
      {shown ? (
        <>
          <span className="map-dog-silhouette map-dog-silhouette-first" aria-hidden="true">
            <i className="map-dog-body" />
            <i className="map-dog-head" />
            <i className="map-dog-legs" />
            <i className="map-dog-tail" />
          </span>
          <span className="map-dog-silhouette map-dog-silhouette-second" aria-hidden="true">
            <i className="map-dog-body" />
            <i className="map-dog-head" />
            <i className="map-dog-legs" />
            <i className="map-dog-tail" />
          </span>
        </>
      ) : null}
    </span>
  );
}

export type MapSpellGroup = {
  id: string;
  label: string;
  house: boolean;
  spells: MapSpell[];
};

// The whole house rides on top (issue #50), then areas, then
// rooms in the registry's order. A spell whose zone the registry no longer
// knows falls back to the house group — grouping must never hide a spell.
export function groupMapSpells(
  spells: readonly MapSpell[],
  zones: readonly MapSpellZone[],
): MapSpellGroup[] {
  const known = new Set(zones.map((zone) => zone.id));
  const house = spells.filter(
    (spell) => spell.zone === null || !known.has(spell.zone),
  );
  const groups: MapSpellGroup[] = house.length
    ? [{ id: 'house', label: 'The whole house', house: true, spells: house }]
    : [];
  for (const zone of zones) {
    const inZone = spells.filter((spell) => spell.zone === zone.id);
    if (inZone.length) {
      groups.push({ id: zone.id, label: zone.label, house: false, spells: inZone });
    }
  }
  return groups;
}

export function MapSpellsStrip({
  spells,
  zones = [],
  busyEntityId = null,
  problem = '',
  onCast,
}: {
  spells: readonly MapSpell[];
  zones?: readonly MapSpellZone[];
  busyEntityId?: string | null;
  problem?: string;
  onCast: (spell: MapSpell, verb: MapSpellVerb) => void;
}): ReactElement | null {
  if (!spells.length) return null;
  const groups = groupMapSpells(spells, zones);
  return (
    <section className="map-spells-strip" aria-label="House spells">
      <p className="map-spells-title">Spells</p>
      {groups.map((group) => (
        <div
          key={group.id}
          className={group.house ? 'map-spell-group map-spell-group-house' : 'map-spell-group'}
        >
          <p className="map-spells-group-label">{group.label}</p>
          <div className="map-spells-list">
            {group.spells.map((spell) => {
              const verb = mapSpellVerb(spell.entity_id);
              if (!verb) return null;
              return (
                <button
                  key={spell.id}
                  type="button"
                  className="map-spell-button"
                  aria-label={`Cast ${spell.display_name}`}
                  aria-busy={busyEntityId === spell.entity_id}
                  disabled={busyEntityId !== null}
                  onClick={() => onCast(spell, verb)}
                >
                  <span className="map-spell-glyph" aria-hidden="true">{spell.glyph}</span>
                  <span>{spell.display_name}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {problem ? <p className="map-spell-problem" role="alert">{problem}</p> : null}
    </section>
  );
}

type MapCameraSnapshotRefreshOptions = {
  schedule: (callback: () => void, delay: number) => unknown;
  cancel: (handle: unknown) => void;
  onRefresh: () => void;
};

export function startMapCameraSnapshotRefresh({
  schedule,
  cancel,
  onRefresh,
}: MapCameraSnapshotRefreshOptions): () => void {
  let stopped = false;
  let handle: unknown;
  const refresh = () => {
    if (stopped) return;
    onRefresh();
    handle = schedule(refresh, MAP_CAMERA_SNAPSHOT_REFRESH_MS);
  };
  handle = schedule(refresh, MAP_CAMERA_SNAPSHOT_REFRESH_MS);
  return () => {
    stopped = true;
    cancel(handle);
  };
}

type MapCameraStreamSessionOptions = {
  read: (
    onFrame: (frame: Blob) => void,
    signal: AbortSignal,
  ) => Promise<void>;
  createObjectUrl: (frame: Blob) => string;
  revokeObjectUrl: (url: string) => void;
  onFrameUrl: (url: string) => void;
  onFallback: () => void;
};

export function startMapCameraStreamSession({
  read,
  createObjectUrl,
  revokeObjectUrl,
  onFrameUrl,
  onFallback,
}: MapCameraStreamSessionOptions): () => void {
  const controller = new AbortController();
  let active = true;
  let frameUrl: string | null = null;
  const fallback = () => {
    if (active) onFallback();
  };

  void read((frame) => {
    if (!active) return;
    const nextUrl = createObjectUrl(frame);
    const previousUrl = frameUrl;
    frameUrl = nextUrl;
    onFrameUrl(nextUrl);
    if (previousUrl) revokeObjectUrl(previousUrl);
  }, controller.signal).then(fallback, fallback);

  return () => {
    active = false;
    controller.abort();
    if (frameUrl) revokeObjectUrl(frameUrl);
  };
}
const scribbleAt = (x: number, z: number) => ({
  x: (x - canvas.minX) * canvas.scale,
  y: (z - canvas.minZ) * canvas.scale,
});
const scribbleOpening = (floor: 1 | 2, id: string, dx = 0, dz = 0) => {
  const opening = MAP_PLAN.openings[floor].find((item) => item.id === id);
  if (!opening) throw new Error(`Missing Map scribble opening: ${id}`);
  return scribbleAt(opening.x + dx, opening.z + dz);
};
// dx/dz shift a scribble from its room's center in metres; the text starts at
// its anchor and runs right, so a room name shifts left to sit centred.
const scribbleRoom = (id: keyof typeof MAP_PLAN.rooms, dx = 0, dz = 0) => ({
  x: MAP_PLAN.rooms[id].center.x + dx * canvas.scale,
  y: MAP_PLAN.rooms[id].center.y + dz * canvas.scale,
});

export const MAP_SCRIBBLES: Record<1 | 2, readonly MapScribble[]> = {
  1: [
    { text: 'front door', ...scribbleOpening(1, 'front_door', -0.5, -0.3) },
    { text: 'garage door', ...scribbleOpening(1, 'garage_doorway', -0.45, 0.4), onParch: true },
    { text: 'hallway', ...scribbleRoom('hallway', -0.6, -0.15), rotate: -2 },
  ],
  2: [],
};

// Painted-floor label positions. These move only the printed names; room
// polygons, device coordinates, crops, and touch regions stay on the plan.
export const MAP_ROOM_LABEL_OVERRIDES: Record<string, { x: number; y: number; rotate?: number; size?: 'tight' | 'tiny'; lines?: readonly string[] }> = {
  'dads-room': { ...MAP_PLAN.rooms['dads-room'].center, lines: ["Dad's", 'Room'] },
  'trader-jons': { ...MAP_PLAN.rooms['trader-jons'].center, lines: ['Trader', "Jon's"] },
  kitchen: { ...MAP_PLAN.rooms.kitchen.center },
  garage: { ...MAP_PLAN.rooms.garage.center },
  'dads-office': { ...MAP_PLAN.rooms['dads-office'].center, size: 'tiny', lines: ["Dad's", 'Office'] },
  'dads-bath': { ...MAP_PLAN.rooms['dads-bath'].center, size: 'tiny', lines: ["Dad's", 'Bath'] },
  'dads-closet': { ...MAP_PLAN.rooms['dads-closet'].center, size: 'tiny', lines: ["Dad's", 'Closet'] },
  'family-room': { ...MAP_PLAN.rooms['family-room'].center, lines: ['Family', 'Room'] },
  bathroom: { ...MAP_PLAN.rooms.bathroom.center, size: 'tiny' },
  'guest-room': { ...MAP_PLAN.rooms['guest-room'].center, lines: ['Guest', 'Room'] },
  'lizzies-room': { ...MAP_PLAN.rooms['lizzies-room'].center, lines: ["Lizzie's", 'Room'] },
  living: { ...MAP_PLAN.rooms.living.center, size: 'tight', lines: ['Living', 'Room'] },
  dining: { ...MAP_PLAN.rooms.dining.center, size: 'tight', lines: ['Dining', 'Room'] },
};

const position = (x: number, y: number): MapPosition => ({
  '--map-x': x,
  '--map-y': y,
});

function deviceState(device: MapDevice): string {
  if (device.kind === 'door') {
    return device.extra?.open ? 'open' : 'closed';
  }
  if (device.state === 'unavailable') return 'quiet';
  return device.state;
}

export function isMapTopDevice(device: Pick<MapDevice, 'hero' | 'kind'>): boolean {
  return (
    device.kind === 'door'
    || (
      device.hero === 1
      && (
        device.kind === 'light'
        || device.kind === 'switch'
        || device.kind === 'camera'
        || device.kind === 'media'
      )
    )
  );
}

export function isMapPinInteractive(
  device: Pick<MapDevice, 'kind'>,
): boolean {
  return (
    device.kind === 'light'
    || device.kind === 'switch'
    || device.kind === 'camera'
    || device.kind === 'media'
  );
}

export function optimisticMapToggle<T extends MapLiveState>(
  current: T,
  entityId: string,
): T {
  return {
    ...current,
    devices: current.devices.map((device) => {
      if (
        device.entity_id !== entityId
        || (device.kind !== 'light' && device.kind !== 'switch')
      ) {
        return device;
      }
      return {
        ...device,
        state: device.state === 'on' ? 'off' : 'on',
      };
    }),
  } as T;
}

export function patchMapDeviceState<T extends MapLiveState>(
  current: T,
  entityId: string,
  nextState: string,
): T {
  return {
    ...current,
    devices: current.devices.map((device) => (
      device.entity_id === entityId
        ? { ...device, state: nextState }
        : device
    )),
  } as T;
}

export function applyConfirmedMapEntity<T extends MapLiveState>(
  current: T,
  confirmedEntity: MapDevice,
): T {
  if (!current.devices.some((device) => (
    device.entity_id === confirmedEntity.entity_id
  ))) {
    return current;
  }
  return {
    ...current,
    devices: current.devices.map((device) => (
      device.entity_id === confirmedEntity.entity_id ? confirmedEntity : device
    )),
  } as T;
}

type MapDeviceControlProps = {
  device: MapDevice;
  busy?: boolean;
  expanded?: boolean;
  coordinates?: MapRoomCoordinates;
  fan?: MapPinOffset;
  roomView?: boolean;
  onToggle?: (device: MapDevice) => void;
  onCameraOpen?: (device: MapDevice) => void;
  onMediaOpen?: (device: MapDevice) => void;
  onRemoteOpen?: (device: MapDevice) => void;
};

export function MapDeviceGlyph({
  kind,
}: {
  kind: MapDevice['kind'];
}): ReactElement {
  return (
    <>
      {kind === 'light' ? (
        <>
          <span className="map-candle-halo" />
          <span className="map-candle-stick" />
          <span className="map-candle-wick" />
          <span className="map-candle-flame" />
        </>
      ) : kind === 'switch' ? (
        <svg className="map-lever" viewBox="0 0 24 24" aria-hidden="true">
          <path className="map-lever-line" d="M6 20 L18 20" />
          <path className="map-lever-line" d="M9 20 L9 16.5 L15 16.5 L15 20" />
          <g className="map-lever-arm">
            <path className="map-lever-line" d="M12 16 L12 6" />
            <circle className="map-lever-knob" cx="12" cy="5" r="2.2" />
          </g>
        </svg>
      ) : kind === 'camera' ? (
        <svg viewBox="0 0 22 22" aria-hidden="true">
          <path className="map-eye-lid" d="M2,11 Q11,3 20,11 Q11,19 2,11 Z" />
          <circle className="map-eye-iris" cx="11" cy="11" r="3.4" />
        </svg>
      ) : kind === 'media' ? (
        <span className="map-gramophone">
          <svg viewBox="0 0 34 34" aria-hidden="true">
            <rect className="map-gramophone-line" x="7" y="22" width="16" height="8" rx="1.5" />
            <circle className="map-gramophone-line" cx="12" cy="26" r="1.2" />
            <path className="map-gramophone-line" d="M16 22 L16 14 Q16 8 22 7 Q28 6 29 10 Q30 14 25 15 Q21 16 20 13" />
            <ellipse className="map-gramophone-line" cx="25.5" cy="10.5" rx="4.5" ry="3.6" transform="rotate(-18 25.5 10.5)" />
          </svg>
          <span className="map-gramophone-notes" aria-hidden="true">
            <span className="map-gramophone-note">♪</span>
            <span className="map-gramophone-note">♩</span>
            <span className="map-gramophone-note">♪</span>
          </span>
        </span>
      ) : kind === 'door' ? (
        <span className="map-door-leaf" />
      ) : kind === 'motion' ? (
        <svg className="map-motion-mark" viewBox="0 0 22 22" aria-hidden="true">
          <path d="M7 3c2 0 3 1.8 3 4 0 1.8-1 3-1.8 3.8-.5.5-.8 1-.8 1.7H6.6c0-.7-.3-1.2-.8-1.7C5 10 4 8.8 4 7c0-2.2 1-4 3-4zm7 7c2 0 3 1.8 3 4 0 1.8-1 3-1.8 3.8-.5.5-.8 1-.8 1.7h-.8c0-.7-.3-1.2-.8-1.7C12 17 11 15.8 11 14c0-2.2 1-4 3-4z" />
        </svg>
      ) : (
        <span className="map-temp-mark">°</span>
      )}
    </>
  );
}

export function MapDeviceControl({
  device,
  busy = false,
  expanded = false,
  coordinates,
  fan,
  roomView = false,
  onToggle,
  onCameraOpen,
  onMediaOpen,
  onRemoteOpen,
}: MapDeviceControlProps): ReactElement | null {
  const devicePosition = coordinates ?? (
    device.x !== null && device.y !== null
      ? { x: device.x, y: device.y }
      : null
  );
  if (
    (!roomView && (device.kind === 'temp' || device.kind === 'motion'))
    || devicePosition === null
  ) return null;
  const active =
    device.state === 'on' ||
    device.state === 'playing' ||
    device.extra?.open === true;
  const className = [
    'map-device',
    `map-device-${device.kind}`,
    active ? 'map-device-active' : '',
  ].filter(Boolean).join(' ');
  const isToggle = device.kind === 'light' || device.kind === 'switch';
  const interactive = isMapPinInteractive(device);
  const hasRemote = device.kind === 'media'
    && !!device.extra?.remote
    && !!onRemoteOpen;
  const content = <MapDeviceGlyph kind={device.kind} />;
  const deviceStyle: MapPosition = fan
    ? {
      ...position(devicePosition.x, devicePosition.y),
      '--map-fan-x': `${fan.x}px`,
      '--map-fan-y': `${fan.y}px`,
    }
    : position(devicePosition.x, devicePosition.y);

  if (!interactive) {
    return (
      <span
        className={className}
        style={deviceStyle}
        data-entity-id={device.entity_id}
        data-map-room-device={roomView ? device.entity_id : undefined}
        role="img"
        aria-label={`${device.display_name}: ${deviceState(device)}`}
        title={`${device.display_name} · ${deviceState(device)}`}
      >
        {content}
      </span>
    );
  }

  const actionLabel = hasRemote
    ? `Open the remote for ${device.display_name}`
    : isToggle
      ? `${device.display_name}: ${deviceState(device)}. Turn ${active ? 'off' : 'on'}`
      : device.kind === 'camera'
        ? `Look through ${device.display_name}`
        : `Open now playing for ${device.display_name}`;

  return (
    <button
      type="button"
      className={`${className} map-device-button${
        device.kind === 'media' && device.state === 'playing'
          ? ' map-device-playing'
          : ''
      }`}
      style={deviceStyle}
      data-entity-id={device.entity_id}
      data-map-room-device={roomView ? device.entity_id : undefined}
      aria-label={actionLabel}
      aria-pressed={isToggle ? active : undefined}
      aria-expanded={!isToggle ? expanded : undefined}
      title={`${device.display_name} · ${deviceState(device)}`}
      disabled={busy}
      onClick={() => {
        if (isToggle) onToggle?.(device);
        if (device.kind === 'camera') onCameraOpen?.(device);
        if (device.kind === 'media') {
          if (hasRemote) onRemoteOpen?.(device);
          else onMediaOpen?.(device);
        }
      }}
    >
      {content}
      {hasRemote ? (
        <span className="map-device-remote-badge" aria-hidden="true">🎛</span>
      ) : null}
    </button>
  );
}

export const MAP_FOOTPRINT_PATH = 'M4.5 0.8c1.8 0 3 1.7 3 3.9 0 1.7-.9 2.8-1.6 3.4-.5.5-.9 1-.9 1.9h-1c0-.9-.4-1.4-.9-1.9C2.4 7.5 1.5 6.4 1.5 4.7c0-2.2 1.2-3.9 3-3.9zM3.4 11.2h2.2c.5 0 .9.4.9 1s-.6 2-2 2-2-1.4-2-2 .4-1 .9-1z';

const clampRoomCoordinate = (value: number): number => (
  Math.max(2, Math.min(98, value))
);

export function roomDeviceCoords(
  device: Pick<MapDevice, 'room' | 'x' | 'y' | 'room_x' | 'room_y'>,
  crop: MapRoomCrop,
): MapRoomCoordinates | null {
  if (device.room === null || device.x === null || device.y === null) return null;
  const derivedX = (mapPixelX(device.x) - crop.x) / crop.w * 100;
  const derivedY = (mapPixelY(device.y) - crop.y) / crop.h * 100;
  return {
    x: clampRoomCoordinate(device.room_x ?? derivedX),
    y: clampRoomCoordinate(device.room_y ?? derivedY),
  };
}

type OpenMapRoomDeviceHandlers = {
  onRoomOpen?: (roomId: string) => void;
  onCameraOpen?: (device: MapDevice) => void;
  onMediaOpen?: (device: MapDevice) => void;
};

export function openMapRoomDevice(
  device: MapDevice,
  handlers: OpenMapRoomDeviceHandlers,
): void {
  if (device.kind === 'camera') {
    handlers.onCameraOpen?.(device);
    return;
  }
  if (device.room === null) return;
  handlers.onRoomOpen?.(device.room);
  if (device.kind === 'media') handlers.onMediaOpen?.(device);
}

export function mapRoomRegion(crop: MapRoomCrop): MapRegionPosition {
  return {
    ...position(mapPercentX(crop.x + crop.w / 2), mapPercentY(crop.y + crop.h / 2)),
    '--map-width': mapPercentX(crop.w),
    '--map-height': mapPercentY(crop.h),
  };
}

function footprintPosition(crop: MapRoomCrop, index: number): MapFootprintPosition {
  const xProgress = .24 + index * .105 + (index % 2 === 0 ? -.018 : .018);
  const yProgress = .20 + index * .12;
  return {
    ...position(
      mapPercentX(crop.x + crop.w * xProgress),
      mapPercentY(crop.y + crop.h * yProgress),
    ),
    '--map-rotate': `${148 + index * 11}deg`,
    '--map-step': index,
  };
}

function ResponsiveFloorPlan(props: ComponentProps<typeof FloorPlan>) {
  const pinCanvas = useMapPinBounds(true);
  return <FloorPlan {...props} pinBounds={pinCanvas.bounds} pinRef={pinCanvas.ref} />;
}

export function FloorPlan({
  floor,
  dogs,
  floors,
  roomArt,
  assetSources,
  renderLabelsAsHtml,
  busyDevices,
  activeMediaId,
  snapshotEntityId,
  onToggle,
  onCameraOpen,
  onMediaOpen,
  onRemoteOpen,
  onRoomOpen,
  pinBounds,
  pinRef,
}: {
  floor: MapFloorView;
  dogs: MapLiveState['dogs'];
  floors: MapLiveState['floors'];
  roomArt: MapLiveState['roomArt'];
  assetSources?: Partial<Record<1 | 2, string>>;
  renderLabelsAsHtml: boolean;
  busyDevices: ReadonlySet<string>;
  activeMediaId: string | null;
  snapshotEntityId: string | null;
  onToggle?: (device: MapDevice) => void;
  onCameraOpen?: (device: MapDevice) => void;
  onMediaOpen?: (device: MapDevice) => void;
  onRemoteOpen?: (device: MapDevice) => void;
  onRoomOpen?: (roomId: string) => void;
  pinBounds?: MapPinBounds | null;
  pinRef?: Ref<HTMLDivElement>;
}) {
  const topDevices = floor.devices.filter(isMapTopDevice);
  const pins = topDevices.map((device) => {
    const crop = device.room ? roomArt[device.room]?.crop : undefined;
    return {
      id: device.entity_id,
      x: device.x!,
      y: device.y!,
      interactive: isMapPinInteractive(device),
      box: crop ? {
        left: mapPercentX(crop.x),
        top: mapPercentY(crop.y),
        right: mapPercentX(crop.x + crop.w),
        bottom: mapPercentY(crop.y + crop.h),
      } : undefined,
    };
  });
  const fans = (pinBounds ? fitMapPins(pins, pinBounds) : null) ?? fanMapPins(pins, MAP_FLOOR_PIN_GAP);
  const roomLabels = floor.rooms.filter(
    (room) => room.id !== 'entry' && room.id !== 'hallway',
  );

  return (
    <section className="map-floor">
      <h2>{floor.floor === 1 ? 'The First Floor' : 'The Second Floor'}</h2>
      <div className={`map-plan map-plan-f${floor.floor}`} style={{
        aspectRatio: `${MAP_HOUSE_BOX.w} / ${MAP_HOUSE_BOX.h}`,
        maxWidth: `${MAP_NATIVE_ART_WIDTH * MAP_HOUSE_BOX.w / canvas.width}px`,
        '--map-aspect': MAP_HOUSE_BOX.w / MAP_HOUSE_BOX.h,
      } as CSSProperties}>
        <div ref={pinRef} className="map-plan-canvas" style={houseCanvasStyle(canvas)}>
        <img
          className="map-floor-art"
          src={assetSources?.[floor.floor] ?? MAP_PLAN.floors[floor.floor].image}
          alt={`Illustrated ${floor.floor === 1 ? 'first' : 'second'} floor plan. Rooms: ${floor.rooms.map((room) => room.label).join(', ')}.`}
          width={canvas.width}
          height={canvas.height}
        />
        {floor.rooms.flatMap((room) => {
          const crop = roomArt[room.id]?.crop;
          if (!crop) return [];
          const lit = floor.devices.some((device) => (
            device.kind === 'light'
            && device.room === room.id
            && device.state === 'on'
          ));
          return [(
            <span
              key={`wash:${room.id}`}
              className={`map-room-wash${lit ? ' map-room-wash-active' : ''}`}
              data-map-wash-room={room.id}
              data-map-crop={`${crop.x} ${crop.y} ${crop.w} ${crop.h}`}
              style={mapRoomRegion(crop)}
              aria-hidden="true"
            />
          )];
        })}
        {/* Before the label layer on purpose: the dust must never paint over a
            room's own printed name. */}
        {renderLabelsAsHtml ? (
          <div className="map-label-layer map-html-label-layer" aria-hidden="true">
            {roomLabels.map((room) => {
              const label = MAP_ROOM_LABEL_OVERRIDES[room.id];
              return (
                <span
                  key={room.id}
                  className={[
                    'map-room-label',
                    room.label.length > 9 ? 'map-room-label-small' : '',
                    label?.size ? `map-room-label-${label.size}` : '',
                    room.id === 'porch' ? 'map-on-parch' : '',
                  ].filter(Boolean).join(' ')}
                  style={{
                    ...position(label ? mapPercentX(label.x) : room.cx, label ? mapPercentY(label.y) : room.cy),
                    '--map-label-rotate': `${label?.rotate ?? 0}deg`,
                  } as RoomLabelPosition}
                >
                  {label?.lines
                    ? label.lines.map((line) => <span key={line} className="map-room-label-line">{line}</span>)
                    : room.label}
                </span>
              );
            })}
            {MAP_SCRIBBLES[floor.floor].map((scribble) => (
              <span
                key={scribble.text}
                className={`map-scribble${scribble.onParch ? ' map-on-parch' : ''}`}
                style={{
                  ...position(mapPercentX(scribble.x), mapPercentY(scribble.y)),
                  '--map-rotate': `${scribble.rotate ?? 0}deg`,
                } as MapLabelPosition}
              >
                {scribble.text}
              </span>
            ))}
          </div>
        ) : (
          <svg
            className="map-label-layer"
            viewBox={`0 0 ${canvas.width} ${canvas.height}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {roomLabels.map((room) => {
              const label = MAP_ROOM_LABEL_OVERRIDES[room.id];
              const x = label?.x ?? mapPixelX(room.cx);
              const y = label?.y ?? mapPixelY(room.cy);
              return (
                <text
                  key={room.id}
                  className={[
                    'map-room-label',
                    room.label.length > 9 ? 'map-room-label-small' : '',
                    label?.size ? `map-room-label-${label.size}` : '',
                    room.id === 'porch' ? 'map-on-parch' : '',
                  ].filter(Boolean).join(' ')}
                  x={x}
                  y={y}
                  transform={label?.rotate ? `rotate(${label.rotate} ${x} ${y})` : undefined}
                  textAnchor="middle"
                  dominantBaseline="middle"
                >
                  {label?.lines
                    ? label.lines.map((line, index) => (
                      <tspan key={line} x={x} dy={index === 0 ? '-0.55em' : '1.1em'}>{line}</tspan>
                    ))
                    : room.label}
                </text>
              );
            })}
            {MAP_SCRIBBLES[floor.floor].map((scribble) => (
              <text
                key={scribble.text}
                className={`map-scribble${scribble.onParch ? ' map-on-parch' : ''}`}
                x={scribble.x}
                y={scribble.y}
                transform={scribble.rotate
                  ? `rotate(${scribble.rotate} ${scribble.x} ${scribble.y})`
                  : undefined}
              >
                {scribble.text}
              </text>
            ))}
          </svg>
        )}

        {floor.rooms.flatMap((room) => {
          const crop = roomArt[room.id]?.crop;
          if (!crop) return [];
          return [(
            <button
              key={`hotspot:${room.id}`}
              type="button"
              className="map-room-hotspot"
              data-map-room-hotspot={room.id}
              data-map-crop={`${crop.x} ${crop.y} ${crop.w} ${crop.h}`}
              style={mapRoomRegion(crop)}
              aria-label={`Step into ${room.label}`}
              onClick={() => onRoomOpen?.(room.id)}
            />
          )];
        })}

        {floor.rooms
          .flatMap((room) => {
            const crop = roomArt[room.id]?.crop;
            if (!crop) return [];
            const active = floor.devices.some((device) => (
              device.kind === 'motion'
              && device.room === room.id
              && device.state === 'on'
            ));
            if (!active && !room.motionRecent) return [];
            return [(
              <span
                key={`motion:${room.id}`}
                className={[
                  'map-footprints',
                  active
                    ? 'map-footprints-active'
                    : 'map-footprints-recent',
                ].join(' ')}
                data-map-footprints-room={room.id}
                data-map-crop={`${crop.x} ${crop.y} ${crop.w} ${crop.h}`}
                aria-hidden="true"
              >
                {Array.from({ length: 6 }, (_, index) => (
                  <span
                    key={index}
                    className="map-footprint"
                    style={footprintPosition(crop, index)}
                  >
                    <svg viewBox="0 0 9 15"><path d={MAP_FOOTPRINT_PATH} /></svg>
                  </span>
                ))}
              </span>
            )];
          })}

        {floor.rooms
          .filter((room) => room.temp !== undefined)
          .flatMap((room) => {
            const crop = roomArt[room.id]?.crop;
            if (!crop) return [];
            const temperature = Math.round(room.temp!);
            return [(
              <span
                key={room.id}
                className="map-temp-region"
                data-map-temperature-room={room.id}
                data-map-crop={`${crop.x} ${crop.y} ${crop.w} ${crop.h}`}
                style={mapRoomRegion(crop)}
                role="img"
                aria-label={`${room.label} temperature: ${temperature} degrees`}
              >
                <span className="map-temp-chip" aria-hidden="true">
                  {temperature}°
                </span>
              </span>
            )];
          })}

        <MapDogPair
          dogs={dogs}
          floors={floors}
          roomArt={roomArt}
          floor={floor.floor}
        />

        {topDevices.map((device) => (
          <MapDeviceControl
            key={device.entity_id}
            device={device}
            fan={fans.get(device.entity_id)}
            busy={busyDevices.has(device.entity_id)}
            expanded={
              activeMediaId === device.entity_id
              || snapshotEntityId === device.entity_id
            }
            onToggle={onToggle}
            onCameraOpen={onCameraOpen}
            onRemoteOpen={onRemoteOpen}
            onMediaOpen={(selected) => openMapRoomDevice(selected, {
              onRoomOpen,
              onMediaOpen,
            })}
          />
        ))}
        </div>
      </div>
    </section>
  );
}

export function mapRoomFlapKey(
  event: KeyboardEvent<HTMLElement>,
  onClose: () => void,
): void {
  if (event.defaultPrevented) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    onClose();
    return;
  }
  if (event.key !== 'Tab') return;

  const dialog = event.currentTarget;
  const focusable = [...dialog.querySelectorAll<HTMLElement>(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )];
  if (focusable.length === 0) {
    event.preventDefault();
    dialog.focus();
    return;
  }

  const first = focusable[0]!;
  const last = focusable[focusable.length - 1]!;
  if (
    event.shiftKey
    && (document.activeElement === first || document.activeElement === dialog)
  ) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

type MapCameraModalViewProps = {
  device: MapDevice;
  roomLabel: string | null;
  liveFrameUrl: string | null;
  usingSnapshot: boolean;
  snapshotRevision: number;
  dialogRef?: Ref<HTMLElement>;
  onStreamError: () => void;
  onClose: () => void;
  onRoomOpen?: () => void;
};

export function MapCameraModalView({
  device,
  roomLabel,
  liveFrameUrl,
  usingSnapshot,
  snapshotRevision,
  dialogRef,
  onStreamError,
  onClose,
  onRoomOpen,
}: MapCameraModalViewProps): ReactElement {
  const unavailable = device.state === 'unavailable';
  const source = usingSnapshot
    ? mapCameraSnapshotUrl(device.entity_id, snapshotRevision)
    : liveFrameUrl;

  return (
    <div
      className="map-camera-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className="map-camera-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="map-camera-modal-title"
        tabIndex={-1}
        onKeyDown={(event) => mapRoomFlapKey(event, onClose)}
      >
        <button
          className="map-camera-modal-close"
          type="button"
          aria-label={`Close ${device.display_name}`}
          onClick={onClose}
        >
          Close ×
        </button>
        <p className="map-camera-modal-kicker">something watches</p>
        <h2 id="map-camera-modal-title">{device.display_name}</h2>
        {unavailable ? (
          <p className="map-camera-modal-unavailable" role="status">
            This camera is unavailable right now.
          </p>
        ) : source ? (
          <img
            className="map-camera-modal-feed"
            src={source}
            alt={`${usingSnapshot ? 'Refreshing view' : 'Live stream'} from ${device.display_name}`}
            onError={usingSnapshot ? undefined : onStreamError}
          />
        ) : (
          <p className="map-camera-modal-unavailable" role="status">
            Opening the live view…
          </p>
        )}
        {usingSnapshot && !unavailable ? (
          <p className="map-camera-modal-status" role="status">
            The live view paused. Refreshing still images instead.
          </p>
        ) : null}
        {roomLabel && onRoomOpen ? (
          <button
            className="map-camera-modal-room"
            type="button"
            onClick={onRoomOpen}
          >
            Open the {roomLabel} room
          </button>
        ) : null}
      </section>
    </div>
  );
}

function MapCameraModal({
  device,
  roomLabel,
  onClose,
  onRoomOpen,
}: {
  device: MapDevice;
  roomLabel: string | null;
  onClose: () => void;
  onRoomOpen?: () => void;
}): ReactElement {
  const [fallbackEntityId, setFallbackEntityId] = useState<string | null>(null);
  const [liveFrameUrl, setLiveFrameUrl] = useState<string | null>(null);
  const [snapshotRevision, setSnapshotRevision] = useState(0);
  const dialogRef = useRef<HTMLElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const usingSnapshot = fallbackEntityId === device.entity_id;
  const activateSnapshotFallback = useCallback(() => {
    setSnapshotRevision(Date.now());
    setFallbackEntityId(device.entity_id);
  }, [device.entity_id]);

  useEffect(() => {
    openerRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const frame = window.requestAnimationFrame(() => dialogRef.current?.focus());
    return () => {
      window.cancelAnimationFrame(frame);
      const opener = openerRef.current;
      openerRef.current = null;
      window.requestAnimationFrame(() => {
        if (opener?.isConnected) opener.focus();
      });
    };
  }, []);

  useEffect(() => {
    if (usingSnapshot || device.state === 'unavailable') return;
    return startMapCameraStreamSession({
      read: (onFrame, signal) => readMapCameraStream(
        device.entity_id,
        onFrame,
        signal,
      ),
      createObjectUrl: (frame) => URL.createObjectURL(frame),
      revokeObjectUrl: (url) => URL.revokeObjectURL(url),
      onFrameUrl: setLiveFrameUrl,
      onFallback: activateSnapshotFallback,
    });
  }, [activateSnapshotFallback, device.entity_id, device.state, usingSnapshot]);

  useEffect(() => {
    if (!usingSnapshot || device.state === 'unavailable') return;
    return startMapCameraSnapshotRefresh({
      schedule: (callback, delay) => window.setTimeout(callback, delay),
      cancel: (handle) => window.clearTimeout(handle as number),
      onRefresh: () => setSnapshotRevision((current) => current + 1),
    });
  }, [device.entity_id, device.state, usingSnapshot]);

  return (
    <MapCameraModalView
      device={device}
      roomLabel={roomLabel}
      liveFrameUrl={liveFrameUrl}
      usingSnapshot={usingSnapshot}
      snapshotRevision={snapshotRevision}
      dialogRef={dialogRef}
      onStreamError={activateSnapshotFallback}
      onClose={onClose}
      onRoomOpen={onRoomOpen}
    />
  );
}

export function MapRoomFlapShell({
  roomLabel,
  art,
  still = false,
  planClassName = '',
  planFineTuneId,
  closeLabel = 'Fold the room',
  planChildren,
  planRef,
  children,
  onClose,
}: {
  roomLabel: string;
  art: string;
  still?: boolean;
  planClassName?: string;
  planFineTuneId?: string;
  closeLabel?: string;
  planChildren?: ReactNode;
  planRef?: Ref<HTMLDivElement>;
  children?: ReactNode;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    openerRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    return () => {
      const opener = openerRef.current;
      openerRef.current = null;
      window.requestAnimationFrame(() => {
        if (opener?.isConnected) opener.focus();
      });
    };
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => dialogRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [art]);

  return (
    <div
      className={`map-room-flap-backdrop${still ? ' map-room-flap-still' : ''}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className="map-room-flap"
        role="dialog"
        aria-modal="true"
        aria-labelledby="map-room-flap-title"
        tabIndex={-1}
        onKeyDown={(event) => mapRoomFlapKey(event, onClose)}
      >
        <button
          className="map-room-flap-fold"
          type="button"
          aria-label={closeLabel}
          onClick={onClose}
        >
          Fold ×
        </button>
        <h2 id="map-room-flap-title">The {roomLabel}</h2>
        <div
          ref={planRef}
          className={`map-room-flap-plan${planClassName ? ` ${planClassName}` : ''}`}
          data-map-room-art={art}
          data-map-room-fine-tune={planFineTuneId}
        >
          <img src={art} alt={`Illustrated plan of ${roomLabel}`} />
          {planChildren}
        </div>
        {children}
      </section>
    </div>
  );
}

type MapRemotePadCommand = Extract<
  MapRemoteCommand,
  'up' | 'down' | 'left' | 'right' | 'select'
>;

const MAP_REMOTE_PAD: readonly (MapRemotePadCommand | null)[] = [
  null,
  'up',
  null,
  'left',
  'select',
  'right',
  null,
  'down',
  null,
];

const MAP_REMOTE_GLYPHS: Record<MapRemotePadCommand, string> = {
  up: '▲',
  down: '▼',
  left: '◀',
  right: '▶',
  select: '●',
};

export function MapRemoteCard({
  remote,
  busy,
  problem,
  onCommand,
}: {
  remote: MapRemote;
  busy: boolean;
  problem?: string;
  onCommand: (command: MapRemoteCommand) => void;
}) {
  const locked = !remote.may_drive;
  const disabled = busy || locked;
  const nowPlaying = remote.now_playing;
  return (
    <div className={[
      'map-remote',
      locked ? 'map-remote-locked' : '',
      busy ? 'map-remote-busy' : '',
    ].filter(Boolean).join(' ')}>
      <div className="map-remote-playing" aria-live="polite">
        <p className="map-now-playing">
          {nowPlaying?.title || 'Nothing named is playing'}
        </p>
        <div className="map-remote-playing-meta">
          {nowPlaying?.artist ? (
            <p className="map-now-playing-artist">by {nowPlaying.artist}</p>
          ) : null}
          {nowPlaying ? (
            <span className="map-remote-state">{nowPlaying.state}</span>
          ) : null}
        </div>
      </div>
      <div className="map-remote-pad" role="group" aria-label="Directional remote controls">
        {MAP_REMOTE_PAD.map((command, index) => (
          command ? (
            <button
              key={command}
              className="map-media-action"
              type="button"
              data-map-remote-cell={index + 1}
              aria-label={`Remote ${command}`}
              aria-describedby={locked ? 'map-remote-permission-note' : undefined}
              disabled={disabled}
              onClick={() => onCommand(command)}
            >
              {MAP_REMOTE_GLYPHS[command]}
            </button>
          ) : (
            <span
              key={`space-${index}`}
              className="map-remote-space"
              data-map-remote-cell={index + 1}
              aria-hidden="true"
            />
          )
        ))}
      </div>
      <div className="map-remote-actions" role="group" aria-label="Remote controls">
        <button
          className="map-media-action"
          type="button"
          aria-describedby={locked ? 'map-remote-permission-note' : undefined}
          disabled={disabled}
          onClick={() => onCommand('menu')}
        >
          Menu
        </button>
        <button
          className="map-media-action"
          type="button"
          aria-describedby={locked ? 'map-remote-permission-note' : undefined}
          disabled={disabled}
          onClick={() => onCommand('home')}
        >
          Home
        </button>
        <button
          className="map-media-action"
          type="button"
          aria-label="Play or pause"
          aria-describedby={locked ? 'map-remote-permission-note' : undefined}
          disabled={disabled}
          onClick={() => onCommand('play_pause')}
        >
          ⏯
        </button>
      </div>
      {locked ? (
        <p className="map-remote-note" id="map-remote-permission-note">
          Ask the Keeper to let you drive the TV
        </p>
      ) : null}
      {problem ? <p className="map-remote-problem" role="alert">{problem}</p> : null}
    </div>
  );
}

type MapRemoteModalViewProps = {
  device: MapDevice;
  remote: MapRemote;
  busy: boolean;
  problem?: string;
  dialogRef?: Ref<HTMLElement>;
  onCommand: (command: MapRemoteCommand) => void;
  onClose: () => void;
};

export function MapRemoteModalView({
  device,
  remote,
  busy,
  problem,
  dialogRef,
  onCommand,
  onClose,
}: MapRemoteModalViewProps): ReactElement {
  return (
    <div
      className="map-remote-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className="map-remote-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="map-remote-modal-title"
        tabIndex={-1}
        onKeyDown={(event) => mapRoomFlapKey(event, onClose)}
      >
        <button
          className="map-remote-modal-close"
          type="button"
          aria-label={`Close the remote for ${device.display_name}`}
          onClick={onClose}
        >
          Close ×
        </button>
        <p className="map-remote-modal-kicker">the remote</p>
        <h2 id="map-remote-modal-title">{device.display_name}</h2>
        <MapRemoteCard remote={remote} busy={busy} problem={problem} onCommand={onCommand} />
      </section>
    </div>
  );
}

function MapRemoteModal({
  device,
  busy,
  problem,
  onCommand,
  onClose,
}: {
  device: MapDevice;
  busy: boolean;
  problem?: string;
  onCommand: (command: MapRemoteCommand) => void;
  onClose: () => void;
}): ReactElement | null {
  const dialogRef = useRef<HTMLElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    openerRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const frame = window.requestAnimationFrame(() => dialogRef.current?.focus());
    return () => {
      window.cancelAnimationFrame(frame);
      const opener = openerRef.current;
      openerRef.current = null;
      window.requestAnimationFrame(() => {
        if (opener?.isConnected) opener.focus();
      });
    };
  }, []);

  const remote = device.extra?.remote;
  if (!remote) return null;

  return (
    <MapRemoteModalView
      device={device}
      remote={remote}
      busy={busy}
      problem={problem}
      dialogRef={dialogRef}
      onCommand={onCommand}
      onClose={onClose}
    />
  );
}

function ResponsiveMapRoomFlap(props: ComponentProps<typeof MapRoomFlap>) {
  const pinCanvas = useMapPinBounds();
  return <MapRoomFlap {...props} pinBounds={pinCanvas.bounds} pinRef={pinCanvas.ref} />;
}

export function MapRoomFlap({
  state,
  roomId,
  still,
  activeMediaId,
  snapshotCard,
  busyDevices,
  onToggle,
  onCameraOpen,
  onMediaOpen,
  onMediaAction,
  onRemoteOpen,
  onClose,
  pinBounds,
  pinRef,
}: {
  state: MapLiveState;
  roomId: string;
  still: boolean;
  activeMediaId: string | null;
  snapshotCard: MapSnapshotCard | null;
  busyDevices: ReadonlySet<string>;
  onToggle?: (device: MapDevice) => void;
  onCameraOpen?: (device: MapDevice) => void;
  onMediaOpen?: (device: MapDevice) => void;
  onMediaAction?: (device: MapDevice, action: 'play' | 'pause') => void;
  onRemoteOpen?: (device: MapDevice) => void;
  onClose: () => void;
  pinBounds?: MapPinBounds | null;
  pinRef?: Ref<HTMLDivElement>;
}) {
  const room = state.floors
    .flatMap((floor) => floor.rooms)
    .find((candidate) => candidate.id === roomId);
  const roomArt = state.roomArt[roomId];
  const mediaDevice = activeMediaId
    ? state.devices.find((device) => (
      device.entity_id === activeMediaId && device.room === roomId
    ))
    : undefined;
  const mediaRemote = onRemoteOpen && mediaDevice?.extra?.remote
    ? mediaDevice
    : undefined;
  const snapshotDevice = snapshotCard
    ? state.devices.find((device) => (
      device.entity_id === snapshotCard.entityId && device.room === roomId
    ))
    : undefined;
  const visibleSnapshot = snapshotDevice ? snapshotCard : null;
  const inventory = roomArt
    ? state.devices.flatMap((device) => {
      if (device.room !== roomId) return [];
      const coordinates = roomDeviceCoords(device, roomArt.crop);
      return coordinates ? [{ device, coordinates }] : [];
    })
    : [];
  const pins = inventory.map(({ device, coordinates }) => ({
    id: device.entity_id,
    x: coordinates.x,
    y: coordinates.y,
    interactive: isMapPinInteractive(device),
  }));
  const fans = (pinBounds ? fitMapPins(pins, pinBounds) : null)
    ?? fanMapPins(pins, roomArt ? roomPinGap(roomArt.crop) : MAP_FLOOR_PIN_GAP);

  if (!room || !roomArt) return null;

  return (
    <MapRoomFlapShell
      roomLabel={room.label}
      art={roomArt.art}
      still={still}
      onClose={onClose}
      planRef={pinRef}
      planChildren={inventory.map(({ device, coordinates }) => (
            <MapDeviceControl
              key={device.entity_id}
              device={device}
              coordinates={coordinates}
              fan={fans.get(device.entity_id)}
              roomView
              busy={busyDevices.has(device.entity_id)}
              expanded={
                activeMediaId === device.entity_id
                || snapshotCard?.entityId === device.entity_id
              }
              onToggle={onToggle}
              onCameraOpen={onCameraOpen}
              onRemoteOpen={onRemoteOpen ? (selected) => {
                onRemoteOpen(selected);
                onMediaOpen?.(selected);
              } : undefined}
              onMediaOpen={(selected) => openMapRoomDevice(selected, {
                onMediaOpen,
              })}
            />
          ))}
    >
      {visibleSnapshot ? (
          <section className="map-room-flap-card" aria-live="polite">
            <div className="map-room-flap-card-copy">
              <p className="map-room-flap-card-kicker">something watches</p>
              <h3>{visibleSnapshot.name}</h3>
              {visibleSnapshot.loading ? (
                <p className="map-room-flap-card-note" role="status">the eye is opening…</p>
              ) : visibleSnapshot.problem ? (
                <p className="map-room-flap-card-note" role="alert">
                  {visibleSnapshot.problem}
                </p>
              ) : null}
            </div>
            {visibleSnapshot.src ? (
              <img
                className="map-room-flap-snapshot"
                src={visibleSnapshot.src}
                alt={`A live look through ${visibleSnapshot.name}`}
              />
            ) : null}
          </section>
        ) : mediaDevice ? (
          <section className="map-room-flap-card">
            <div className="map-room-flap-card-copy">
              <p className="map-room-flap-card-kicker">music lives here</p>
              <h3>{mediaDevice.display_name}</h3>
              <p className="map-now-playing">
                {mediaDevice.extra?.title || 'Nothing named is playing'}
              </p>
              {mediaDevice.extra?.artist ? (
                <p className="map-now-playing-artist">by {mediaDevice.extra.artist}</p>
              ) : null}
            </div>
            {mediaRemote ? (
              <button
                className="map-media-action map-room-flap-remote"
                type="button"
                onClick={() => onRemoteOpen?.(mediaRemote)}
              >
                🎛 Remote
              </button>
            ) : (
              <button
                className="map-media-action"
                type="button"
                disabled={busyDevices.has(mediaDevice.entity_id)}
                onClick={() => onMediaAction?.(
                  mediaDevice,
                  mediaDevice.state === 'playing' ? 'pause' : 'play',
                )}
              >
                {mediaDevice.state === 'playing' ? 'Pause the music' : 'Play the music'}
              </button>
            )}
          </section>
        ) : null}
    </MapRoomFlapShell>
  );
}

export function MapView({
  state,
  still = false,
  problem,
  busyDevices = new Set<string>(),
  activeMediaId = null,
  snapshotCard = null,
  openRoomId,
  onToggle,
  onCameraOpen,
  onMediaOpen,
  onMediaAction,
  onRemoteOpen,
  onRoomOpen,
  onRoomClose,
  onCloseCard,
  busySpell = null,
  spellProblem = '',
  onSpellCast,
}: MapViewProps) {
  return (
    <MapPresentation
      state={state}
      still={still}
      problem={problem}
      busyDevices={busyDevices}
      activeMediaId={activeMediaId}
      snapshotCard={snapshotCard}
      openRoomId={openRoomId}
      onToggle={onToggle}
      onCameraOpen={onCameraOpen}
      onMediaOpen={onMediaOpen}
      onMediaAction={onMediaAction}
      onRemoteOpen={onRemoteOpen}
      onRoomOpen={onRoomOpen}
      onRoomClose={onRoomClose}
      onCloseCard={onCloseCard}
      dinnerControl={state.dinner ? <MapDinner ready={state.dinner.ready} /> : null}
      spellStrip={onSpellCast ? (
        <MapSpellsStrip
          spells={state.spells}
          zones={state.spellZones}
          busyEntityId={busySpell}
          problem={spellProblem}
          onCast={onSpellCast}
        />
      ) : null}
    />
  );
}

export function MapPresentation({
  state,
  still = false,
  problem,
  titleId,
  title = 'The Family Map',
  renderLabelsAsHtml = false,
  assetSources,
  busyDevices = new Set<string>(),
  activeMediaId = null,
  snapshotCard = null,
  openRoomId,
  onToggle,
  onCameraOpen,
  onMediaOpen,
  onMediaAction,
  onRemoteOpen,
  onRoomOpen,
  onRoomClose,
  onCloseCard,
  spellStrip,
  dinnerControl,
  stickerSpots,
}: MapPresentationProps) {
  const [localRoomId, setLocalRoomId] = useState<string | null>(null);
  const [selectedFloor, setSelectedFloor] = useState<1 | 2>(() => {
    try { return readMapFloor(window.localStorage); } catch { return 1; }
  });
  const [hasSwitched, setHasSwitched] = useState(false);
  const floorSwitchRef = useRef<HTMLDivElement>(null);
  const floorsRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLElement>(null);
  // Desktop fit (app.css, above 980px): the floor may use the viewport height
  // below what sits above it. Measure that from the top of the page, or of
  // the wall panel's dialog, which is its own scroller.
  useLayoutEffect(() => {
    const screen = screenRef.current;
    if (!screen) return;
    let live = true;
    const measure = () => {
      if (!live) return;
      const plan = screen.querySelector<HTMLElement>('.map-floor-slot[data-selected="true"] .map-plan');
      if (!plan) return;
      const scroller = screen.closest<HTMLElement>('.map-panel-full');
      const origin = scroller ? scroller.getBoundingClientRect().top - scroller.scrollTop : -window.scrollY;
      screen.style.setProperty('--map-fit-top', `${Math.round(plan.getBoundingClientRect().top - origin)}px`);
    };
    measure();
    window.addEventListener('resize', measure);
    void document.fonts?.ready.then(measure);
    return () => {
      live = false;
      window.removeEventListener('resize', measure);
    };
  }, []);
  const [unfold, setUnfold] = useState(false);
  const unfoldClaimed = useRef(false);
  useLayoutEffect(() => {
    if (unfoldClaimed.current) return;
    unfoldClaimed.current = true;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    setUnfold(mapUnfoldGate.claim(reducedMotion));
  }, []);
  const chooseFloor = (floor: 1 | 2) => {
    if (floor === selectedFloor) return;
    const switchBottom = floorSwitchRef.current?.getBoundingClientRect().bottom ?? -Infinity;
    const floorTop = floorsRef.current?.getBoundingClientRect().top ?? Infinity;
    const floorIsBehindSwitch = floorTop < switchBottom;
    setHasSwitched(true);
    setSelectedFloor(floor);
    try { writeMapFloor(window.localStorage, floor); } catch { /* storage unavailable */ }
    if (floorIsBehindSwitch) floorsRef.current?.scrollIntoView({ block: 'start' });
  };
  const floors = state.floors.map((floor) => ({
    ...floor,
    devices: state.devices.filter((device) => device.floor === floor.floor),
  }));
  const cardRoomId = state.devices.find((device) => (
    device.entity_id === (snapshotCard?.entityId ?? activeMediaId)
  ))?.room ?? null;
  const activeRoomId = openRoomId === undefined
    ? localRoomId ?? cardRoomId
    : openRoomId;
  const openRoom = (roomId: string) => {
    if (openRoomId === undefined) setLocalRoomId(roomId);
    onRoomOpen?.(roomId);
  };
  const closeRoom = () => {
    if (openRoomId === undefined) setLocalRoomId(null);
    (onRoomClose ?? onCloseCard)?.();
  };

  return (
    <main ref={screenRef} className={[
      'map-screen',
      still ? 'map-still' : '',
    ].filter(Boolean).join(' ')}>
      <header className="map-masthead">
        <p className="map-presents">
          Messrs. Moony · Wormtail · Padfoot · Prongs{' '}
          <br />
          present
        </p>
        <h1 id={titleId}>{title}</h1>
        <p className="map-subtitle">
          being a true &amp; faithful survey of the house, its candles &amp; its comforts
        </p>
        {stickerSpots?.masthead}
      </header>

      <div className="map-parchment">
        {stickerSpots?.parchment}
        {dinnerControl}
        {floors.length > 1 ? (
          <div ref={floorSwitchRef} className="map-floor-switch" role="group" aria-label="Map floor">
            <button type="button" aria-pressed={selectedFloor === 1} onClick={() => chooseFloor(1)}>First floor</button>
            <span aria-hidden="true">·</span>
            <button type="button" aria-pressed={selectedFloor === 2} onClick={() => chooseFloor(2)}>Second floor</button>
          </div>
        ) : null}
        <div ref={floorsRef} className="map-floors">
          {floors.map((floor) => (
            <div
              key={floor.floor}
              className="map-floor-slot"
              data-selected={selectedFloor === floor.floor}
              data-switching={hasSwitched && selectedFloor === floor.floor}
            >
              <ResponsiveFloorPlan
                floor={floor}
                dogs={state.dogs}
                floors={state.floors}
                roomArt={state.roomArt}
                assetSources={assetSources}
                renderLabelsAsHtml={renderLabelsAsHtml}
                busyDevices={busyDevices}
                activeMediaId={activeMediaId}
                snapshotEntityId={snapshotCard?.entityId ?? null}
                onToggle={onToggle}
                onCameraOpen={onCameraOpen}
                onMediaOpen={onMediaOpen}
                onRemoteOpen={onRemoteOpen}
                onRoomOpen={openRoom}
              />
            </div>
          ))}
        </div>
        {spellStrip}
        <div className="map-legend" aria-label="Map symbols">
          <span><i className="map-legend-candle-lit" aria-hidden="true" />a candle burns</span>
          <span><i className="map-legend-candle-sleeping" aria-hidden="true" />a candle sleeps</span>
          <span><i className="map-legend-eye" aria-hidden="true" />something watches</span>
          <span><i className="map-legend-gramophone" aria-hidden="true" />music lives here</span>
          <span><i className="map-legend-footprint" aria-hidden="true" />someone is about</span>
        </div>
        {stickerSpots?.legend}
      </div>
      {unfold ? <div
        className="map-unfold"
        aria-hidden="true"
        onAnimationEnd={(event) => {
          const isOverlay = event.target === event.currentTarget;
          setUnfold(mapUnfoldGate.finish(event.animationName, isOverlay));
        }}
      >
        {Array.from({ length: 4 }, (_, index) => <span key={index} />)}
      </div> : null}

      {problem ? (
        <p className="map-problem map-live-problem" role="alert">{problem}</p>
      ) : null}

      {activeRoomId ? (
        <ResponsiveMapRoomFlap
          state={state}
          roomId={activeRoomId}
          still={still}
          activeMediaId={activeMediaId}
          snapshotCard={snapshotCard}
          busyDevices={busyDevices}
          onToggle={onToggle}
          onCameraOpen={onCameraOpen}
          onMediaOpen={onMediaOpen}
          onMediaAction={onMediaAction}
          onRemoteOpen={onRemoteOpen}
          onClose={closeRoom}
        />
      ) : null}
    </main>
  );
}

export function Map() {
  const still = typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).has('still');
  const [state, setState] = useState<MapState | null>(null);
  const [problem, setProblem] = useState('');
  const [remoteProblem, setRemoteProblem] = useState('');
  const [busyDevices, setBusyDevices] = useState<Set<string>>(new Set());
  const [activeMediaId, setActiveMediaId] = useState<string | null>(null);
  const [activeMusic, setActiveMusic] = useState<MapDevice | null>(null);
  const [activeCamera, setActiveCamera] = useState<MapDevice | null>(null);
  const [activeRemoteId, setActiveRemoteId] = useState<string | null>(null);
  const [openRoomId, setOpenRoomId] = useState<string | null>(null);
  const [busySpell, setBusySpell] = useState<string | null>(null);
  const [spellProblem, setSpellProblem] = useState('');
  const mounted = useRef(false);
  const refreshState = useCallback(async () => {
    const next = await api.mapState();
    if (mounted.current) setState(next);
    return next;
  }, []);

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    void refreshState()
      .catch((error: unknown) => {
        if (cancelled) return;
        setProblem(error instanceof Error ? error.message : 'The map would not open.');
      });
    return () => {
      cancelled = true;
      mounted.current = false;
    };
  }, [refreshState]);

  useEffect(() => {
    let stopped = false;
    let timer: number | null = null;
    const reportRefreshFailure = (error: unknown) => {
      if (!stopped) {
        setProblem(error instanceof Error ? error.message : 'The map lost the house.');
      }
    };
    const clearPoll = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
    };
    const schedulePoll = () => {
      const delay = mapPollDelay(document.visibilityState);
      if (stopped || delay === null || timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        void refreshState()
          .catch(reportRefreshFailure)
          .finally(schedulePoll);
      }, delay);
    };
    const refreshWhenVisible = () => {
      clearPoll();
      if (mapPollDelay(document.visibilityState) === null) return;
      void refreshState()
        .catch(reportRefreshFailure)
        .finally(schedulePoll);
    };
    schedulePoll();
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      stopped = true;
      clearPoll();
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [refreshState]);

  function markBusy(entityId: string, busy: boolean) {
    setBusyDevices((current) => {
      const next = new Set(current);
      if (busy) next.add(entityId);
      else next.delete(entityId);
      return next;
    });
  }

  async function refreshAfterAction() {
    try {
      await refreshState();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The map lost the house.');
    }
  }

  async function toggleDevice(device: MapDevice) {
    const entityId = device.entity_id;
    const previousState = device.state;
    setProblem('');
    setState((current) => current ? optimisticMapToggle(current, entityId) : current);
    markBusy(entityId, true);
    try {
      const result = await api.mapDeviceToggle(entityId);
      if (!result.ok) {
        // A refusal (cooldown, budget) arrives as HTTP 200 — the candle must
        // step back and the house's own words must reach the person.
        if (mounted.current) {
          setState((current) => (
            current
              ? patchMapDeviceState(current, entityId, previousState)
              : current
          ));
          setProblem(result.message || 'That candle would not answer.');
        }
      } else {
        const confirmedEntity = result.entity;
        if (confirmedEntity && mounted.current) {
          setState((current) => (
            current ? applyConfirmedMapEntity(current, confirmedEntity) : current
          ));
        }
      }
    } catch (error) {
      setState((current) => (
        current
          ? patchMapDeviceState(current, entityId, previousState)
          : current
      ));
      setProblem(error instanceof Error ? error.message : 'That candle would not answer.');
    } finally {
      await refreshAfterAction();
      if (mounted.current) markBusy(entityId, false);
    }
  }

  async function controlMedia(device: MapDevice, action: 'play' | 'pause') {
    if (isMapSpeakerCandidate(device.entity_id)) { setActiveMusic(device); return; }
    const entityId = device.entity_id;
    setProblem('');
    markBusy(entityId, true);
    try {
      const result = await api.controlMapMedia(entityId, action);
      if (!result.ok) {
        if (mounted.current) setProblem(result.message || 'The music would not answer.');
      } else {
        const confirmedEntity = result.entity;
        if (confirmedEntity && mounted.current) {
          setState((current) => (
            current ? applyConfirmedMapEntity(current, confirmedEntity) : current
          ));
        }
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The music would not answer.');
    } finally {
      await refreshAfterAction();
      if (mounted.current) markBusy(entityId, false);
    }
  }

  async function controlRemote(device: MapDevice, command: MapRemoteCommand) {
    const entityId = device.entity_id;
    setProblem('');
    setRemoteProblem('');
    markBusy(entityId, true);
    try {
      const result = await api.controlMapRemote(entityId, command);
      if (!result.ok) {
        if (mounted.current) {
          setRemoteProblem(result.message || 'The remote would not answer.');
        }
      } else {
        const confirmedEntity = result.entity;
        if (confirmedEntity && mounted.current) {
          setState((current) => (
            current ? applyConfirmedMapEntity(current, confirmedEntity) : current
          ));
        }
      }
    } catch (error) {
      setRemoteProblem(error instanceof Error ? error.message : 'The remote would not answer.');
    } finally {
      await refreshAfterAction();
      if (mounted.current) markBusy(entityId, false);
    }
  }

  async function castMapSpell(spell: MapSpell, verb: MapSpellVerb) {
    setSpellProblem('');
    setBusySpell(spell.entity_id);
    try {
      await api.castMapSpell(spell.entity_id, verb);
    } catch (error) {
      setSpellProblem(
        error instanceof Error ? error.message : 'That spell would not answer.',
      );
    } finally {
      if (mounted.current) setBusySpell(null);
    }
  }

  function openCamera(device: MapDevice) {
    setActiveMediaId(null);
    setActiveCamera(device);
  }

  function openRemote(device: MapDevice) {
    setActiveCamera(null);
    setRemoteProblem('');
    setActiveRemoteId(device.entity_id);
  }

  function clearRoomActivity() {
    setActiveCamera(null);
    setActiveRemoteId(null);
    setActiveMediaId(null);
    setRemoteProblem('');
  }

  function closeRoomFlap() {
    clearRoomActivity();
    setOpenRoomId(null);
  }

  if (!state) {
    return (
      <div className="map-loading" role={problem ? 'alert' : 'status'}>
        {problem || 'Loading the house…'}
      </div>
    );
  }

  const activeRemote = activeRemoteId
    ? state.devices.find((d) => (
      d.entity_id === activeRemoteId && d.extra?.remote
    )) ?? null
    : null;

  const activeCameraRoom = activeCamera?.room
    ? state.floors
      .flatMap((floor) => floor.rooms)
      .find((room) => room.id === activeCamera.room)
    : undefined;

  return (
    <>
      <MapView
        state={state}
        still={still}
        problem={problem}
        busySpell={busySpell}
        spellProblem={spellProblem}
        onSpellCast={(spell, verb) => void castMapSpell(spell, verb)}
        busyDevices={busyDevices}
        activeMediaId={activeMediaId}
        openRoomId={activeCamera ? null : openRoomId}
        onToggle={(device) => void toggleDevice(device)}
        onCameraOpen={openCamera}
        onMediaOpen={(device) => {
          if (isMapSpeakerCandidate(device.entity_id)) { setActiveMusic(device); return; }
          setActiveCamera(null);
          setRemoteProblem('');
          setActiveMediaId(device.entity_id);
        }}
        onMediaAction={(device, action) => void controlMedia(device, action)}
        onRemoteOpen={openRemote}
        onRoomOpen={setOpenRoomId}
        onRoomClose={closeRoomFlap}
        onCloseCard={clearRoomActivity}
      />
      {activeCamera ? (
        <MapCameraModal
          key={activeCamera.entity_id}
          device={activeCamera}
          roomLabel={activeCameraRoom?.label ?? null}
          onClose={() => setActiveCamera(null)}
          onRoomOpen={activeCamera.room ? () => {
              setActiveCamera(null);
              setOpenRoomId(activeCamera.room);
            } : undefined}
        />
      ) : null}
      {activeMusic ? <MapMusicModal key={activeMusic.entity_id} device={activeMusic} onClose={() => setActiveMusic(null)} /> : null}
      {activeRemote ? (
        <MapRemoteModal
          key={activeRemote.entity_id}
          device={activeRemote}
          busy={busyDevices.has(activeRemote.entity_id)}
          problem={remoteProblem}
          onCommand={(command) => void controlRemote(activeRemote, command)}
          onClose={() => {
            setActiveRemoteId(null);
            setRemoteProblem('');
          }}
        />
      ) : null}
    </>
  );
}
