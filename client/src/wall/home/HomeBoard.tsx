import type { ReactNode } from 'react';
import type { WallDoor, WallPanel } from '../contract.ts';
import { usePensieveTurn, wallSlides } from '../../screens/PensieveWall.tsx';
import { WallHeader } from './WallHeader.tsx';
import { TodayCard } from './TodayCard.tsx';
import { MusicCard } from './MusicCard.tsx';
import { TasksCard } from './TasksCard.tsx';
import { PhotoCard } from './PhotoCard.tsx';
import { VerseCard } from './VerseCard.tsx';
import { Dock } from './Dock.tsx';
import { wallPlacesOn, wallPlacesToday, WallPlacesShown, type WallPlaceId } from './places.ts';
import { NoteSlip } from '../note/NoteSlip.tsx';
import { DinnerLine } from '../dinner/DinnerLine.tsx';
import { houseDay } from './header.ts';
import '../wall-places.css';

/**
 * The home board: the approved mockup (design/wall-home-mockup.html) carrying
 * the family's live GET /api/panel answer. Header, Today, Music, Tasks, the
 * photo, This week, and the dock, each in the mockup's
 * place and size on the 1920 by 1080 stage. Nothing on it scrolls.
 *
 * The board's new places (places.ts, run ISA wall-kit): the
 * weather and the Timer control in the header, the faces and the dinner on
 * Today, the balances and a countdown on Tasks, and the family's note pinned
 * beside the photo. Each is drawn only while its lane is on, and the dinner
 * only on a day that has one, the faces only once a face is chosen, the
 * countdown only on a day with one to come (wallPlacesToday); the shell names those that are
 * in the stage's `data-places`, and wall-places.css makes room for them only
 * then. The Today card reads them from WallPlacesShown.
 */
export function HomeBoard({
  panel,
  now,
  lost,
  music,
  onDoor,
  onRing,
  onMemories,
  onNote,
  under = false,
  pat,
  places = wallPlacesOn(),
}: {
  panel: WallPanel | null;
  now: Date;
  lost: string | null;
  music: { busy: boolean; problem: string; onMedia: (entityId: string, action: 'play' | 'pause') => void };
  onDoor: (door: WallDoor) => void;
  onRing: (id: string) => void;
  /** Open the memories viewer on the photo at this address. */
  onMemories?: (src: string) => void;
  /** Open the family's note board full screen (the note place). */
  onNote?: () => void;
  /** True while the memories viewer covers the board: it stays mounted, hidden and inert. */
  under?: boolean;
  pat: ReactNode;
  /** The places that are on: every lane's switch, unless a test names them. */
  places?: readonly WallPlaceId[];
}) {
  const blocks = panel?.blocks;
  const turn = usePensieveTurn(wallSlides(blocks?.pensieve).length);
  const day = houseDay(now);
  const shown = wallPlacesToday(places, blocks?.grocery?.dinner, day, blocks?.map?.weather, now, blocks?.pensieve?.people, blocks?.calendar?.countdowns);
  return (
    <WallPlacesShown.Provider value={shown}>
    <div className="wall-home" inert={under}>
      <WallHeader now={now} lost={lost} houseName={panel?.branding?.houseName} weather={blocks?.map?.weather} places={shown} />
      <TodayCard calendar={blocks?.calendar} now={now} />
      {shown.includes('dinner') ? <div className="wall-place" data-place="dinner"><DinnerLine dinner={blocks?.grocery?.dinner} day={day} /></div> : null}
      <MusicCard map={blocks?.map} busy={music.busy} problem={music.problem} onMedia={music.onMedia} />
      <TasksCard board={blocks?.tasks} onRing={onRing} countdowns={blocks?.calendar?.countdowns} now={now} places={shown} />
      {shown.includes('note') ? <div className="wall-place" data-place="note"><NoteSlip note={blocks?.owlery?.note} onOpen={() => onNote?.()} /></div> : null}
      <PhotoCard block={blocks?.pensieve} index={turn} houseName={panel?.branding?.houseName} onOpen={onMemories} />
      <VerseCard verse={blocks?.scriptorium?.verse} bread={blocks?.devotions} />
      <Dock onDoor={onDoor} pat={pat} />
    </div>
    </WallPlacesShown.Provider>
  );
}
