import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseSections } from '../../seed.ts';

export type WeeklyQuote = { reference: string; text: string };

const PIN_RE = /^(?:★\s*|\[pin\]\s*)/i;
const REPO_ROOT = resolve(import.meta.dir, '../../..');

/**
 * Picks the weekly quote from `data/family-quotes.local.md` (preferred) or
 * `data/family-quotes.md`. Prefix any heading with `★ ` or `[pin] ` to pin
 * that quote; otherwise it rotates deterministically each week.
 */
export function quoteOfTheWeek(today: Date): WeeklyQuote | null {
  const localPath = join(REPO_ROOT, 'data', 'family-quotes.local.md');
  const defaultPath = join(REPO_ROOT, 'data', 'family-quotes.md');
  const filePath = existsSync(localPath) ? localPath : existsSync(defaultPath) ? defaultPath : null;
  if (!filePath) return null;

  let raw: string;
  try {
    raw = readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }

  const sections = parseSections(raw).filter((s) => s.heading.trim() && s.body.trim());
  if (sections.length === 0) return null;

  const pinned = sections.find((s) => PIN_RE.test(s.heading.trim()));
  if (pinned) {
    return {
      reference: pinned.heading.trim().replace(PIN_RE, '').trim(),
      text: pinned.body.trim(),
    };
  }

  const weekIndex = Math.max(0, Math.floor(today.getTime() / (7 * 86_400_000)));
  const chosen = sections[weekIndex % sections.length]!;
  return {
    reference: chosen.heading.trim(),
    text: chosen.body.trim(),
  };
}
