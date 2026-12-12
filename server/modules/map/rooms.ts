import { MAP_PLAN } from './plan.ts';

export type MapRoom = {
  id: string;
  label: string;
  floor: 1 | 2;
  cx: number;
  cy: number;
};

const ROOM_LABELS = [
  ["dads-room", "Dad's Room"],
  ["trader-jons", "Trader Jon's"],
  ["kitchen", "Kitchen"],
  ["garage", "Garage"],
  ["dads-office", "Dad's Office"],
  ["dads-bath", "Dad's Bathroom"],
  ["dads-closet", "Dad's Closet"],
  ["family-room", "Family Room"],
  ["hallway", "Hallway"],
  ["bathroom", "Bathroom"],
  ["guest-room", "Guest Room"],
  ["lizzies-room", "Lizzie's Room"],
  ["living", "Living Room"],
  ["dining", "Dining Room"],
] as const;

export const ROOMS: readonly MapRoom[] = ROOM_LABELS.map(([id, label]) => {
  const geometry = MAP_PLAN.rooms[id as keyof typeof MAP_PLAN.rooms];
  if (!geometry) throw new Error(`No generated Map room: ${id}`);
  return { id, label, floor: geometry.floor,
    cx: geometry.center.x / MAP_PLAN.canvas.width * 100,
    cy: geometry.center.y / MAP_PLAN.canvas.height * 100 };
});

export const ROOM_BY_ID: ReadonlyMap<string, MapRoom> = new Map(
  ROOMS.map((room) => [room.id, room]),
);

export type MapArea = {
  id: string;
  label: string;
};

// Zones a spell can apply to that are bigger than one room but smaller than
// the whole house. Ids share a namespace with ROOMS ids and must not collide.
export const AREAS = [
  { id: 'downstairs', label: 'Downstairs' },
  { id: 'upstairs', label: 'Upstairs' },
  { id: 'outside', label: 'Outside' },
] as const satisfies readonly MapArea[];
