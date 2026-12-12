import { useEffect, useState } from 'react';
import type { PensievePanelBlock } from '../../api.ts';
import { NO_PHOTO_FAILURES, photoCard, photoShows, PHOTO_RETRY_MS, stillWaiting, withFailure, type PhotoFailures, type PhotoView } from './photo.ts';

/**
 * The tilted photo card: one of the family's Pensieve photos with its year and
 * how long ago (ISC-22). A photo that will not load, or a day with none, shows
 * a designed fallback in words, never a broken image or an empty frame
 * (ISC-24). A photo that would not load is tried again after PHOTO_RETRY_MS.
 *
 * While it shows a photo the whole card is one control: a tap opens the
 * memories viewer on that photo (run ISA burrow-wall-memories, ISC-1). The
 * fallback is not a control and opens nothing (ISC-4).
 */
export function PhotoCard({ block, index, houseName = 'The Burrow', onOpen }: {
  block: PensievePanelBlock | null | undefined;
  index: number;
  houseName?: string;
  /** Open the memories viewer on the photo at this address. */
  onOpen?: (src: string) => void;
}) {
  // Each failed photo with its own retry deadline (photo.ts): one failing never moves another's.
  const [failures, setFailures] = useState<PhotoFailures>(NO_PHOTO_FAILURES);
  useEffect(() => {
    if (failures.size === 0) return;
    // When the soonest wait is over, drop the waits that are over and draw
    // again, so a one-slide day brings its photo back. A failed photo's <img>
    // left the page with its fallback, so it returns as a fresh <img> that asks again.
    const due = Math.min(...failures.values()) + PHOTO_RETRY_MS - Date.now();
    const timer = window.setTimeout(() => {
      const now = Date.now();
      setFailures((current) => stillWaiting(current, now));
    }, Math.max(0, due));
    return () => window.clearTimeout(timer);
  }, [failures]);
  const view = photoCard(block, index);
  const showing = view.kind === 'photo' && photoShows(view.src, failures, Date.now());
  const failed = (src: string) => {
    // Read the address and the time now, never inside the updater (CLAUDE.md, React event lifetime).
    const at = Date.now();
    setFailures((current) => withFailure(current, src, at));
  };
  return (
    <section className="wall-card wall-photo" data-wall-card="photo" aria-label="A family photo">
      {showing ? (
        // One photo per address: a new address is a new image, which has not loaded yet.
        <Photo key={view.src} view={view} onOpen={onOpen} onError={() => failed(view.src)} />
      ) : (
        <>
          <div className="wall-pic wall-pic-none" data-photo-fallback="">
            <span className="wall-pic-seal" aria-hidden="true" />
            <p>{view.kind === 'empty' ? view.line : 'That photo would not open.'}</p>
          </div>
          <div className="wall-cap"><b>{houseName}</b><span>on this day</span></div>
        </>
      )}
    </section>
  );
}

/**
 * One photo on the card. The card opens it only once this image has loaded: a
 * photo still on its way is drawn, but its control is switched off and its
 * Open word hidden (wall.css), so a tap never opens the viewer on a photo the
 * card is not showing.
 */
function Photo({ view, onOpen, onError }: {
  view: Extract<PhotoView, { kind: 'photo' }>;
  onOpen: ((src: string) => void) | undefined;
  onError: () => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const photo = (
    <>
      <span className="wall-pic">
        <img src={view.src} alt="" decoding="async" draggable={false} onLoad={() => setLoaded(true)} onError={onError} />
      </span>
      <span className="wall-cap"><b>{view.caption}</b><span>{view.ago}</span></span>
      {/* The same word THE DAY's photo carries: this card opens. Only on the card that is a control. */}
      {onOpen ? <span className="wall-photo-word">Open</span> : null}
    </>
  );
  if (!onOpen) return photo;
  return (
    <button type="button" className="wall-photo-open" data-photo-open="" aria-label={`${view.caption}, ${view.ago}. Open the photos from this day.`} disabled={!loaded} onClick={() => onOpen(view.src)}>
      {photo}
    </button>
  );
}
