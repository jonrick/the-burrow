/**
 * The Daily Burrow's masthead (run ISA wall-kit F5, ISC-40):
 * lane F's file. The family's own title, painted in the kit (lane B's root
 * picture `masthead`, 1800 by 250), drawn 1400 wide as the approved mockup
 * shows it, so its smallest lettering stays over 20 px. It is no photograph:
 * test/wall-memories.test.tsx names this file among the wall's pictures that
 * are not memories. When the kit holds no masthead, or its file will not load,
 * the title is set in the wall's own serif instead, never an empty box.
 */
import { useState } from 'react';
import { kitPicture, type KitLists } from '../kit/kit.ts';

/** The masthead's size on the page, in CSS px: the kit's 1800 by 250 at 1400 wide. */
export const MASTHEAD_PX = { width: 1400, height: 194 } as const;

export function Masthead({ kit, dailyTitle = 'The Daily Burrow' }: { kit?: KitLists; dailyTitle?: string }) {
  const picture = kitPicture('root', 'masthead', 'card', kit);
  const [failed, setFailed] = useState<string | null>(null);
  if (dailyTitle !== 'The Daily Burrow' || !picture || failed === picture.src) {
    return <h1 className="wall-front-title">{dailyTitle}</h1>;
  }
  return (
    <h1 className="wall-front-title">
      <img className="wall-front-masthead" src={picture.src} alt={dailyTitle} width={MASTHEAD_PX.width} height={MASTHEAD_PX.height} draggable={false} onError={() => setFailed(picture.src)} />
    </h1>
  );
}
