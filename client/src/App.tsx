import type { ReactNode } from 'react';
import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { flushSync } from 'react-dom';
import {
  api,
  type HouseBranding,
  type NavItem,
  type Perch as PerchState,
  type PerchChannel,
  type Person,
  type SessionPayload,
} from './api.ts';
import { Icon } from './icons.tsx';
import { identify, currentVisit, onRefusedCopy } from './kept.ts';
import { install, push, popped, ownReturn, back, restamp, showingAlready } from './navigation.ts';
import { regionRef, PageMark, EarlierCopyLine } from './page-region.tsx';
import {
  BAR_LABELS,
  MOBILE_PINNED_HREFS,
  groupNavigation,
  navIcon,
  navLabel,
  type NavGroup,
} from './nav.ts';
import { SignIn } from './screens/SignIn.tsx';
import { Home } from './screens/Home.tsx';
import { Owlery } from './screens/Owlery.tsx';
import { Review } from './screens/Review.tsx';
import { makeSessionReader } from './live-session.ts';
import { Family } from './screens/Family.tsx';
import { Profile } from './screens/Profile.tsx';
import { Panel } from './screens/Panel.tsx';
import { Shelf } from './screens/Shelf.tsx';
import { DeckBrowser } from './screens/DeckBrowser.tsx';
import { Stats } from './screens/Stats.tsx';
import { Admin } from './screens/Admin.tsx';
import { RemembrallRouter } from './screens/remembrall/Router.tsx';
import { oldRemembrallPath, remembrallDoor, switchedRemembrall } from './screens/remembrall/door.ts';
import { Illuminator } from './screens/Illuminator.tsx';
import { Map } from './screens/Map.tsx';
import { Tasks } from './screens/Tasks.tsx';
import { TasksKeeperArea } from './screens/TasksKeeper.tsx';
import { TasksFamily } from './screens/TasksFamily.tsx';
import { TasksWall } from './screens/TasksWall.tsx';
import { Grocery } from './screens/Grocery.tsx';
import { Calendar } from './screens/Calendar.tsx';
import { CalendarKeeper, canOpenCalendarKeeper } from './screens/CalendarKeeper.tsx';
import { WallSettings } from './screens/wall-settings/WallSettings.tsx';
import { wallSettingsPage } from './screens/wall-settings/sections.ts';
import { Music } from './screens/Music.tsx';
import { Pensieve } from './screens/Pensieve.tsx';
import './grocery.css';
import './calendar.css';
import { BASE_SEASON, SEASON_THEMES, type SeasonPayload, type SeasonTheme } from '../../shared/christmas.ts';

export function seasonFromDocument(): SeasonPayload {
  if (typeof document === 'undefined') return BASE_SEASON;
  const raw = document.documentElement.dataset.theme;
  if (raw && (SEASON_THEMES as readonly string[]).includes(raw)) {
    const theme = raw as SeasonTheme;
    return { name: theme === 'base' ? 'base' : 'christmas', theme };
  }
  return BASE_SEASON;
}

export function usePaintedSeason(season: SeasonPayload | null): void {
  useEffect(() => {
    if (!season || typeof document === 'undefined') return;
    document.documentElement.dataset.theme = season.theme;
  }, [season?.theme]);
}

type LegacyLocation = Pick<Location, 'pathname' | 'search' | 'hash'>;

export { MOBILE_PINNED_HREFS };

export function remembrallUsesAnki(path: string, me: Pick<Person, 'anki' | 'role' | 'remembrall'>): boolean {
  if (switchedRemembrall(me)) return false;
  return me.role !== 'guest' && me.anki !== undefined && (path === '/review' || path === '/remembrall' || path.startsWith('/remembrall/') || path.startsWith('/decks/'));
}

export function perchChannelsToMark(_data: PerchState | null): PerchChannel[] {
  return [];
}

export function navHrefIsActive(href: string, path: string): boolean {
  return (
    href === path ||
    (href === '/family' && path.startsWith('/family/')) ||
    (href === '/remembrall' &&
      (path.startsWith('/decks/') ||
        path.startsWith('/remembrall/') ||
        path === '/illuminator')) ||
    (['/calendar', '/tasks', '/wall-settings'].includes(href) && path.startsWith(`${href}/`))
  );
}

export function doorwayNeedsHardNavigation(href: string): boolean {
  return href.startsWith('http://')
    || href.startsWith('https://')
    || href === '/panel'
    || href.startsWith('/panel/')
    || href.startsWith('/panel?');
}

/**
 * The phone bar: four pinned places and More, the same five slots for everyone.
 * A place this person cannot see is simply not pinned.
 */
export function mobileNavigationModel(nav: NavItem[]) {
  const byHref = new globalThis.Map(nav.map((item) => [item.href, item]));
  const pinned = MOBILE_PINNED_HREFS.flatMap((href) => {
    const item = byHref.get(href);
    if (!item) return [];
    return [{ ...item, barLabel: BAR_LABELS[href] }];
  });
  const pinnedHrefSet = new globalThis.Set<string>(MOBILE_PINNED_HREFS);
  return {
    pinned,
    sheet: nav,
    sheetOnly: nav.filter((item) => !pinnedHrefSet.has(item.href)),
  };
}

type ScrollLockStyles = Pick<CSSStyleDeclaration, 'position' | 'top' | 'left' | 'right' | 'width'>;

export function lockBodyScroll(
  body: { style: ScrollLockStyles },
  scrollY: number,
  restoreScroll: (top: number) => void,
): () => void {
  const previous: ScrollLockStyles = {
    position: body.style.position,
    top: body.style.top,
    left: body.style.left,
    right: body.style.right,
    width: body.style.width,
  };
  body.style.position = 'fixed';
  body.style.top = `-${scrollY}px`;
  body.style.left = '0px';
  body.style.right = '0px';
  body.style.width = '100%';

  return () => {
    body.style.position = previous.position;
    body.style.top = previous.top;
    body.style.left = previous.left;
    body.style.right = previous.right;
    body.style.width = previous.width;
    restoreScroll(scrollY);
  };
}

export function revealActiveDoor(list: HTMLElement | null): void {
  const door = list?.querySelector<HTMLElement>('a.on');
  if (!list || !door) return;
  const box = list.getBoundingClientRect();
  const row = door.getBoundingClientRect();
  const room = row.height;
  if (row.top < box.top + room) list.scrollTop -= box.top + room - row.top;
  else if (row.bottom > box.bottom - room) list.scrollTop += row.bottom + room - box.bottom;
}

export function familyMoreDialogKey(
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
  const active = dialog.ownerDocument.activeElement;
  if (event.shiftKey && (active === first || active === dialog)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

/** Keep old bookmarks alive without treating similarly named paths as ours. */
export function remembrallRedirect(location: LegacyLocation): string | null {
  const { pathname, search, hash } = location;
  if (pathname !== '/scriptorium' && !pathname.startsWith('/scriptorium/')) return null;
  return `/remembrall${pathname.slice('/scriptorium'.length)}${search}${hash}`;
}

function routedPath(): string {
  const redirect = remembrallRedirect(window.location);
  if (redirect) window.history.replaceState(window.history.state, '', redirect);
  return window.location.pathname;
}

export function ImpersonationBanner({
  as,
  onExit,
}: {
  as: NonNullable<SessionPayload['impersonating']>['as'];
  onExit: () => void;
}) {
  return (
    <div className="impersonation-banner" role="status">
      You're seeing the Burrow as <b>{as.name}</b> ·{' '}
      <button
        className="cta quiet"
        type="button"
        style={{ minHeight: 44, width: 'auto' }}
        onClick={onExit}
      >
        Back to yourself
      </button>
    </div>
  );
}

export function afterSignOut(request: Promise<unknown>, signedOutInPlace: () => void, stillSignedIn: () => void): void {
  request.then(() => signedOutInPlace(), () => stillSignedIn());
}

export function HomeDoor({ path, land, children }: { path: string; land: () => void; children: ReactNode }) {
  const landRef = useRef(land);
  landRef.current = land;
  useEffect(() => {
    if (path !== '/') landRef.current();
    restamp();
  }, [path]);
  return <>{children}</>;
}

export function App() {
  const [path, setPath] = useState(routedPath);
  const [me, setMe] = useState<Person | null | undefined>(undefined);
  const [nav, setNav] = useState<NavItem[]>([]);
  const [branding, setBranding] = useState<HouseBranding | undefined>(undefined);
  const [impersonating, setImpersonating] = useState<SessionPayload['impersonating']>(undefined);
  const [perch, setPerch] = useState<PerchState | null>(null);
  const [perchOpen, setPerchOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [season, setSeason] = useState<SeasonPayload>(() => seasonFromDocument());
  const [seasonHeard, setSeasonHeard] = useState(false);
  const [sessionReader] = useState(() => makeSessionReader(() => api.session(), s => {
    identify(s.user ? { person: s.impersonating?.real.id ?? s.user.id, viewedAs: s.impersonating?.as.id ?? null, role: s.user.role } : null);
    setMe(s.user); setNav(s.nav ?? []); setImpersonating(s.impersonating); setBranding(s.branding);
    if (s.user) { setSeason(s.season ?? BASE_SEASON); setSeasonHeard(true); }
  }));
  const [screenGen, setScreenGen] = useState(0);
  const [signOutFailed, setSignOutFailed] = useState(false);

  const wallPage = path === '/panel' || path.startsWith('/panel/');
  usePaintedSeason(wallPage || !seasonHeard ? null : season);

  function go(next: string) {
    if (showingAlready(next)) return;
    if (doorwayNeedsHardNavigation(next)) {
      window.location.assign(next);
      return;
    }
    push(next, () => { setPath(window.location.pathname); setScreenGen((n) => n + 1); });
  }

  function loadSession() {
    return sessionReader.refresh()
      .catch(() => { if (me === undefined) setMe(null); });
  }

  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      if (ownReturn()) return;
      popped(event, () => { setPath(routedPath()); setScreenGen((n) => n + 1); });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => setMoreOpen(false), [path]);
  useEffect(() => setSignOutFailed(false), [path]);

  const sideDoors = useRef<HTMLElement | null>(null);
  useEffect(() => revealActiveDoor(sideDoors.current), [path, nav, me]);

  useEffect(() => {
    if (!moreOpen) return;
    const scrollY = window.scrollY;
    return lockBodyScroll(document.body, scrollY, (top) => window.scrollTo(0, top));
  }, [moreOpen]);

  useEffect(() => {
    let active = true;
    api.branding().then((b) => {
      if (active) setBranding((cur) => cur ?? b);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!wallPage) document.title = branding?.houseName ?? 'The Burrow';
  }, [wallPage, branding?.houseName]);

  useEffect(() => {
    const refresh = () => { void loadSession(); };
    refresh();
    window.addEventListener('focus', refresh);
    const inRemembrall = !switchedRemembrall(me) && (path === '/review' || path === '/remembrall' || path.startsWith('/remembrall/') || path.startsWith('/decks/'));
    const timer = inRemembrall ? setInterval(refresh, 5000) : undefined;
    return () => { sessionReader.invalidate(); clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [path, me?.id]);

  useEffect(() => {
    if (path !== '/admin' || !me || me.role === 'admin') return;
    window.history.replaceState({}, '', '/');
    restamp();
    setPath('/');
  }, [me, path]);

  useEffect(() => {
    if (path !== '/illuminator' || !me || me.role === 'admin') return;
    window.history.replaceState({}, '', '/');
    restamp();
    setPath('/');
  }, [me, path]);

  useEffect(() => {
    const to = me ? remembrallDoor(path, window.location.search, me)?.replace : null;
    if (!to) return;
    window.history.replaceState({}, '', to);
    restamp();
    setPath(to);
  }, [me, path]);

  useEffect(() => {
    if (path !== '/calendar/keeper' || !me || canOpenCalendarKeeper(me.role)) return;
    window.history.replaceState({}, '', '/');
    restamp();
    setPath('/');
  }, [me, path]);

  useEffect(() => {
    if (!me) {
      setPerch(null);
      setPerchOpen(false);
      return;
    }
    let mounted = true;
    setPerchOpen(false);
    const refresh = () => {
      api
        .perch()
        .then((next) => { if (mounted) setPerch(next); })
        .catch(() => undefined);
    };
    refresh();
    const timer = window.setInterval(refresh, 120_000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, [me?.id, path]);

  useEffect(() => onRefusedCopy(() => flushSync(() => setScreenGen((n) => n + 1))), []);

  useEffect(() => install({ go }), []);

  function togglePerch() {
    setPerchOpen((current) => !current);
  }

  async function exitImpersonation() {
    await api.endImpersonation();
    await loadSession();
    go('/');
  }

  function signOut() {
    setSignOutFailed(false);
    afterSignOut(api.signOut(), signedOutInPlace, () => { setSignOutFailed(true); void loadSession(); });
  }

  function signedOutInPlace() {
    identify(null);
    sessionReader.invalidate();
    push('/', () => {
      setPath('/');
      setMe(null);
      setSeason((was) => ({ name: was.name, theme: was.name }));
      setMoreOpen(false);
    });
  }

  if (path === '/panel') return <Panel />;
  if (path === '/panel/tasks') return <TasksWall />;

  if (me === undefined) {
    return <div className="app"><div className="weave" /></div>;
  }

  if (me === null) {
    return <SignIn onDone={loadSession} houseName={branding?.houseName} />;
  }

  const door = oldRemembrallPath(path) ? remembrallDoor(path, window.location.search, me) : null;

  if (!door && path === '/review') return <Review onLeave={() => go('/')} />;

  const deckSlug = path.startsWith('/decks/') ? path.slice('/decks/'.length) : null;
  const familySlug = path.startsWith('/family/') ? safeSegment(path.slice('/family/'.length)) : null;

  const active = (href: string) => navHrefIsActive(href, path);
  const wallSettings = wallSettingsPage(path, me.role);
  const visibleNav = nav;
  const { groups: navGroups, keeper: keeperNav } = groupNavigation(visibleNav);

  const routed = (door ? (
    <RemembrallRouter me={me} path={door.path} search={door.search} go={go} />
  ) : null) ?? (
    path === '/family' ? (
      <Family me={me} go={go} seenAs={!!impersonating} />
    ) : familySlug ? (
      <Profile me={me} slug={familySlug} go={go} />
    ) : path === '/owlery' ? (
      <Owlery me={me} />
    ) : path === '/map' ? (
      <Map />
    ) : path === '/music' && me.role !== 'guest' ? (
      <Music key={me.id} me={me} go={go} />
    ) : path === '/pensieve' && me.role !== 'guest' ? (
      <Pensieve key={me.id} />
    ) : path === '/tasks/family' && me.role === 'admin' ? (
      <TasksFamily key={me.id} go={go} />
    ) : path === '/tasks/keeper' && me.role === 'admin' ? (
      <TasksKeeperArea key={new URLSearchParams(window.location.search).get('user') ?? ''} initialUser={new URLSearchParams(window.location.search).get('user') ?? ''} onLeave={() => back('/tasks/family', go)} />
    ) : wallSettings !== null ? (
      <WallSettings key={me.id} me={me} page={wallSettings} go={go} />
    ) : path === '/tasks' && me.role !== 'guest' ? (
      <Tasks me={me} go={go} />
    ) : path === '/grocery' ? (
      <Grocery me={me} />
    ) : path === '/calendar/keeper' && canOpenCalendarKeeper(me.role) ? (
      <CalendarKeeper />
    ) : path === '/calendar' ? (
      <Calendar me={me} go={go} />
    ) : path === '/remembrall/stats' ? (
      <Stats me={me} />
    ) : deckSlug ? (
      <DeckBrowser slug={deckSlug} me={me} go={go} />
    ) : path === '/remembrall' ? (
      <Shelf go={go} me={me} />
    ) : path === '/illuminator' && me.role === 'admin' ? (
      <Illuminator go={go} />
    ) : path === '/admin' && me.role === 'admin' ? (
      <Admin remembrall={me.remembrall} />
    ) : null);

  const screen = routed ?? (
    <HomeDoor path={path} land={() => { window.history.replaceState({}, '', '/'); setPath('/'); }}>
      <Home key={`${me.id}:${me.anki ?? 'off'}`} me={me} go={go} />
    </HomeDoor>
  );
  const screenKey = `${me.id}|${impersonating?.real.id ?? '-'}|${impersonating?.as.id ?? '-'}|${me.role}|${screenGen}`;
  const houseName = branding?.houseName ?? 'The Burrow';

  return (
    <div className="app">
      <div className="weave" />
      {impersonating ? (
        <ImpersonationBanner as={impersonating.as} onExit={exitImpersonation} />
      ) : null}
      <div className="shell">
        <aside className="side desk-only">
          <p className="wordmark">
            {houseName === 'The Burrow' ? <>The <span className="drop">Burrow</span></> : houseName}
          </p>
          <nav aria-label={houseName} ref={sideDoors}>
            {navGroups.map((group) => (
              <SideGroup key={group.id} group={group} active={active} go={go} />
            ))}
          </nav>
          <PerchBell
            data={perch}
            open={perchOpen}
            onToggle={togglePerch}
            onLetters={() => { setPerchOpen(false); go('/owlery'); }}
            className="perch-desk desk-only"
          />
          <div className="side-foot">
            {keeperNav ? (
              <nav aria-label="For the Keepers">
                <SideLink item={keeperNav} active={active} go={go} />
              </nav>
            ) : null}
            <div className="side-who">
              <span className="side-me" aria-hidden="true">{me.name.slice(0, 1).toLocaleUpperCase()}</span>
              <div className="grow">
                <div className="side-name">{me.name}</div>
                <button className="signout" type="button" onClick={signOut}>Sign out</button>
              </div>
            </div>
          </div>
        </aside>

        <div className="main perch-clearance" ref={regionRef}><Fragment key={screenKey}>{screen}</Fragment></div>
        <PageMark visit={currentVisit()} />
      </div>

      <PerchBell
        data={perch}
        open={perchOpen}
        onToggle={togglePerch}
        onLetters={() => { setPerchOpen(false); go('/owlery'); }}
        className="perch-touch touch-only"
      />

      <MobileNavigation
        nav={visibleNav}
        path={path}
        open={moreOpen}
        onOpenChange={setMoreOpen}
        onNavigate={(next) => {
          setMoreOpen(false);
          go(next);
        }}
      />
      <EarlierCopyLine />
      {signOutFailed ? <p className="signout-failed" role="alert">The Burrow couldn't sign you out. You're still signed in.</p> : null}
    </div>
  );
}

export function SideLink({
  item,
  active,
  go,
}: {
  item: NavItem;
  active: (href: string) => boolean;
  go: (href: string) => void;
}) {
  const on = active(item.href);
  return (
    <a
      href={item.href}
      className={on ? 'on' : ''}
      aria-current={on ? 'page' : undefined}
      onClick={(e) => { e.preventDefault(); go(item.href); }}
    >
      <Icon name={navIcon(item.href)} className="i ico" /> {navLabel(item)}
    </a>
  );
}

export function SideGroup({
  group,
  active,
  go,
}: {
  group: NavGroup;
  active: (href: string) => boolean;
  go: (href: string) => void;
}) {
  return (
    <div className="navgroup" role="group" aria-label={group.title ?? 'Today'}>
      {group.title ? <p className="navgroup-title" aria-hidden="true">{group.title}</p> : null}
      {group.items.map((item) => (
        <SideLink key={item.href} item={item} active={active} go={go} />
      ))}
    </div>
  );
}

export function MobileNavigation({
  nav,
  path,
  open,
  onOpenChange,
  onNavigate,
}: {
  nav: NavItem[];
  path: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigate: (href: string) => void;
}) {
  const model = mobileNavigationModel(nav);
  const sheet = groupNavigation(model.sheet);
  const swipeStart = useRef<number | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);
  const moreTriggerRef = useRef<HTMLButtonElement | null>(null);
  const wasMoreOpen = useRef(false);
  const moreActive = model.sheetOnly.some((item) => navHrefIsActive(item.href, path));

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => sheetRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (wasMoreOpen.current && !open) {
      const frame = window.requestAnimationFrame(() => moreTriggerRef.current?.focus());
      wasMoreOpen.current = open;
      return () => window.cancelAnimationFrame(frame);
    }
    wasMoreOpen.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const media = window.matchMedia('(min-width: 1100px)');
    const closeForDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) onOpenChange(false);
    };
    if (media.matches) onOpenChange(false);
    media.addEventListener('change', closeForDesktop);
    return () => media.removeEventListener('change', closeForDesktop);
  }, [onOpenChange, open]);

  function startSwipe(event: PointerEvent<HTMLButtonElement>) {
    const startY = event.clientY;
    swipeStart.current = startY;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function finishSwipe(event: PointerEvent<HTMLButtonElement>) {
    const startY = swipeStart.current;
    const endY = event.clientY;
    swipeStart.current = null;
    if (startY !== null && endY - startY >= 48) onOpenChange(false);
  }

  return (
    <>
      <nav className="navbar family-mobile-nav touch-only" aria-label="The Burrow on this device">
        {model.pinned.map((item) => {
          const isActive = navHrefIsActive(item.href, path);
          return (
            <a
              key={item.href}
              href={item.href}
              className={`family-mobile-nav-item${isActive ? ' on' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={(event) => {
                event.preventDefault();
                onNavigate(item.href);
              }}
            >
              <Icon name={navIcon(item.href)} className="i ico" />
              <span className="nm">{item.barLabel}</span>
            </a>
          );
        })}
        <button
          ref={moreTriggerRef}
          className={`family-mobile-nav-item family-mobile-more-trigger${moreActive ? ' on' : ''}`}
          type="button"
          aria-controls="family-more-sheet"
          aria-expanded={open}
          aria-haspopup="dialog"
          data-active={moreActive ? 'true' : 'false'}
          onClick={() => onOpenChange(!open)}
        >
          <Icon name="menu" className="i ico" />
          <span className="nm">More</span>
        </button>
      </nav>

      {open ? (
        <div className="family-more-layer touch-only">
          <button
            className="family-more-backdrop"
            type="button"
            tabIndex={-1}
            aria-label="Close the More menu"
            onClick={() => onOpenChange(false)}
          />
          <section
            ref={sheetRef}
            className="family-more-sheet"
            id="family-more-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="family-more-title"
            tabIndex={-1}
            onKeyDown={(event) => familyMoreDialogKey(event, () => onOpenChange(false))}
          >
            <button
              className="family-more-handle"
              type="button"
              aria-label="Swipe down or tap to close the More menu"
              onClick={() => onOpenChange(false)}
              onPointerDown={startSwipe}
              onPointerUp={finishSwipe}
              onPointerCancel={() => { swipeStart.current = null; }}
            >
              <span aria-hidden="true" />
            </button>
            <h2 id="family-more-title">All around The Burrow</h2>
            <nav className="family-more-nav" aria-label="Every place in The Burrow">
              {[...sheet.groups, ...(sheet.keeper ? [{ id: 'keeper', title: 'Keeper', items: [sheet.keeper] }] : [])].map((group) => (
                <div className="family-more-group" key={group.id}>
                  {group.title ? <p className="family-more-group-title">{group.title}</p> : null}
                  <div className="family-more-list">
                    {group.items.map((item) => {
                      const isActive = navHrefIsActive(item.href, path);
                      return (
                        <a
                          key={item.href}
                          href={item.href}
                          className={isActive ? 'on' : ''}
                          aria-current={isActive ? 'page' : undefined}
                          onClick={(event) => {
                            event.preventDefault();
                            onNavigate(item.href);
                          }}
                        >
                          <Icon name={navIcon(item.href)} className="i ico" />
                          <span>{navLabel(item)}</span>
                        </a>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>
          </section>
        </div>
      ) : null}
    </>
  );
}

function PerchBell({
  data,
  open,
  onToggle,
  onLetters,
  className,
}: {
  data: PerchState | null;
  open: boolean;
  onToggle: () => void;
  onLetters: () => void;
  className: string;
}) {
  const letters = data?.letters ?? 0;
  const waiting = letters > 0;
  return (
    <div className={`perch-shell ${className} ${waiting ? 'perch-waiting' : 'perch-quiet'}`}>
      <button
        className="perch-trigger"
        type="button"
        aria-label={waiting ? 'Open The Perch; something waits' : 'Open The Perch; all is well'}
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="perch-branch" aria-hidden="true">
          {waiting ? <Icon name="owl" className="i perch-owl" /> : null}
        </span>
      </button>
      {open ? (
        <div className="perch-popover">
          {letters > 0 ? (
            <button className="perch-line perch-letter-line" type="button" onClick={onLetters}>
              {letters === 1
                ? '1 letter waits in the Owlery'
                : `${letters} letters wait in the Owlery`}
            </button>
          ) : (
            <p className="perch-line">Nothing waits. All is well.</p>
          )}
        </div>
      ) : null}
    </div>
  );
}

function safeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
