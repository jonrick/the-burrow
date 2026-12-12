import type { ReactNode } from 'react';
import { WALL_DOCK, type WallDoor } from '../contract.ts';

const ICONS: Record<WallDoor, ReactNode> = {
  day: <svg viewBox="0 0 48 48" aria-hidden="true"><rect x="7" y="10" width="34" height="31" rx="4" /><path d="M7 19h34M16 6v8M32 6v8M15 27h6M27 27h6M15 34h6" /></svg>,
  family: <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 40S7 30 7 18a9 9 0 0 1 17-4 9 9 0 0 1 17 4c0 12-17 22-17 22z" /><path d="M17 22l5 5 9-10" /></svg>,
  house: <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M6 23L24 8l18 15M11 20v20h26V20M20 40V29h8v11" /><path d="M33 12V8" /></svg>,
};

/**
 * The dock: four big doors, left to right, each with a word label (ISC-28).
 * The third is Pat's own button, which the pat lane draws; the dock gives it
 * its slot and its wider share of the row.
 */
export function Dock({ onDoor, pat }: { onDoor: (door: WallDoor) => void; pat: ReactNode }) {
  return (
    <nav className="wall-dock" data-wall-card="dock" aria-label="The wall's doors">
      {WALL_DOCK.map((door) => door.id === 'pat'
        ? (pat ? <div key={door.id} className="wall-door-slot wall-door-slot-pat">{pat}</div> : null)
        : (
          <div key={door.id} className="wall-door-slot">
            <button type="button" className="wall-door" data-wall-door={door.id} onClick={() => onDoor(door.id)}>
              {ICONS[door.id]}
              <span className="wall-door-words"><b>{door.label}</b><span>{door.sub}</span></span>
            </button>
          </div>
        ))}
    </nav>
  );
}
