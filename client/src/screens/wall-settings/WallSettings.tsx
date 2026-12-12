/**
 * The parents' wall settings page (run ISA wall-kit, build
 * plan A-R2; approved mockup beats-9-parents.html): the hub lists the
 * sections that are on, and a section's address draws that section alone.
 * App.tsx routes here only while wallSettingsPage says the address is a page.
 */
import type { MouseEvent } from 'react';
import type { Person } from '../../api.ts';
import { WALL_SETTINGS_PATH, WALL_SETTINGS_SECTIONS, type WallSettingsSection } from './sections.ts';
import './wall-settings.css';

const SECTION_DESCRIPTIONS: Readonly<Record<string, string>> = {
  dinner: "Plan tonight's supper and upcoming family meals",
  countdowns: 'Set shared countdowns shown on the kitchen wall',
  note: 'Manage or clear the finger-drawn wall note board',
  night: 'Choose quiet hours when The Daily screensaver rests',
  faces: 'Pick family photos and names shown on the wall',
  calendar: 'Control adding calendar events directly from the wall',
  asks: 'Approve or decline coin reward requests from the wall',
  give: 'Award bonus coins or deduct spent coins',
  pay: 'Set how many coins each household task pays',
  shop: 'Configure rewards kids can spend their coins on',
  earners: 'Choose who participates in household coins',
};

const DISPLAY_ORDER = ['dinner', 'countdowns', 'night', 'faces', 'calendar', 'note'] as const;

export function WallSettings({ me, page, go }: { me: Person; page: string; go: (href: string) => void }) {
  const on = WALL_SETTINGS_SECTIONS.filter((section) => section.ready);
  const open = page === 'hub' ? null : on.find((section) => section.id === page);
  if (open) return <open.Section me={me} go={go} />;

  const displaySections = on
    .filter((section) => section.lane !== 'G')
    .sort((a, b) => {
      const ia = DISPLAY_ORDER.indexOf(a.id as (typeof DISPLAY_ORDER)[number]);
      const ib = DISPLAY_ORDER.indexOf(b.id as (typeof DISPLAY_ORDER)[number]);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    });
  const coinSections = on.filter((section) => section.lane === 'G');

  const groups: { title: string; sections: WallSettingsSection[] }[] = [
    { title: 'Wall Display & Daily Board', sections: displaySections },
    { title: 'Coins & Rewards', sections: coinSections },
  ].filter((group) => group.sections.length > 0);

  const openSection = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (
      event.defaultPrevented
      || event.button !== 0
      || event.metaKey
      || event.ctrlKey
      || event.shiftKey
      || event.altKey
    ) {
      return;
    }
    event.preventDefault();
    go(href);
  };

  return (
    <section className="wall-settings" aria-label="The kitchen wall">
      <header className="wall-settings-head">
        <div>
          <h1>The kitchen wall</h1>
          <p className="wall-settings-sub">Configure what appears on the kitchen wall display and manage household rewards</p>
        </div>
        <a className="wall-settings-open" href="/panel">Open wall ↗</a>
      </header>
      {groups.map((group) => (
        <div key={group.title} className="wall-settings-group">
          <h2 className="wall-settings-kicker">{group.title}</h2>
          <ul className="wall-settings-list">
            {group.sections.map((section) => {
              const href = `${WALL_SETTINGS_PATH}/${section.id}`;
              const description = SECTION_DESCRIPTIONS[section.id];
              return (
                <li key={section.id}>
                  <a
                    className="wall-settings-row"
                    href={href}
                    data-wall-setting={section.id}
                    onClick={(event) => openSection(event, href)}
                  >
                    <span className="wall-settings-row-text">
                      <span className="wall-settings-row-label">{section.label}</span>
                      {description ? <span className="wall-settings-row-desc">{description}</span> : null}
                    </span>
                    <span className="wall-settings-chevron" aria-hidden="true">›</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
