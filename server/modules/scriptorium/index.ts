import { readFileSync } from 'node:fs';
import { quoteOfTheWeek } from './quotes.ts';
import { anyoneInAnki, isAnkiOwner, deleteAnkiVerse } from './anki-delete.ts';
import { studyRoutes } from './study/routes.ts';
import { ANKI_REFUSAL, ankiDeletionRefusal, ankiMark, requireOldScheduler, usesOldScheduler, oldSchedulerSql, installAnkiFreeze } from './anki-state.ts';
import { escapeExportText, FAMILY, parseSections, readExportText, userId } from '../../seed.ts';
import { hasLineBreak, normalizeLine, singleLine, TextNormalization } from '../../lib/text.ts';
import { join } from 'node:path';
import {
  aiImageUsage,
  imageModelAvailability,
  requestImage,
  requestQuestions,
  type ImageModel,
  normalizeImageModel,
  type Question,
} from '../../ai.ts';
import type { DB } from '../../db.ts';
import type { BurrowModule, Ctx, ExportFile, RestorePeople, ViewCtx } from '../../module.ts';
import { audit } from '../../audit.ts';
import { badRequest, forbidden, HttpError, json, notFound } from '../../lib/http.ts';
import { did, now, rid, slugify } from '../../lib/ids.ts';
import { decodeMarkerText, encodeMarkerText } from '../../lib/marker.ts';
import { fileText, folderEntries, jsonArray } from '../../lib/restore.ts';
import { maskGuest, nameFor, namePeople } from '../../lib/guests.ts';
import { discardUnreferencedMediaRow, storeMedia } from '../../media.ts';
import { actorPerson, actorRef, agentPerson, getUser, isAdmin } from '../../actor.ts';
import type { Actor } from '../../auth.ts';
import {
  chooseMasks,
  chooseMasksV1,
  clozeOrdinals,
  isNoteKind,
  parseVerseMasks,
  parseVerseExtras,
  renderCard,
  templatesFor,
  type NoteKind,
  type NoteMedia,
  type NoteRow,
} from './content.ts';
import { emptyState, GRADES, State, type Grade } from './scheduler.ts';
import {
  actOnCard,
  actOnVerse,
  dueCount,
  ensureStates,
  ensureVerseStates,
  getQueue,
  getQueueDetail,
  gradeCard,
  gradeVerse,
  ladderFor,
  masteredCount,
  planDay,
  stuckCards,
  undoLast,
  VERSE_ACTIONS,
  type CardAction,
  type VerseAction,
} from './queue.ts';
import { DEFAULT_PREFS, prefsFor, setPrefs, type DayLoad } from './prefs.ts';
import {
  guidedCurrent,
  guidedStart,
  guidedReveal,
  guidedAnswer,
  guidedFinish,
  guidedContinue,
} from './guided/store.ts';
import { editGuidedPassage, guidedBeforeEdit, invalidateGuidedTask } from './guided/lifecycle.ts';
import { exportGuided, parseGuidedRecords, restoreGuided, retiredCardId } from './guided/records.ts';
import { generateVerseNote as legacyGenerateVerseNote } from './generate-v1.ts';
import { deriveVerseStates, migrateScrambleLadders } from './verse-derive.ts';
import { effort, statsFor } from './stats.ts';
import { dayKey } from './day.ts';
import { deckIdentity } from './deck-identity.ts';
import { restoreNoteIdentities, restoreReviewIdentities } from './restore-identities.ts';
import { exportStudy } from './study/export.ts';
import { restoreStudy } from './study/restore.ts';
import { REMEMBRALL_HREF, remembrallHabits, remembrallWaiting } from './study/habit.ts';
import { studySwitched } from './study/state.ts';
import { retireAfterSwitch } from './study/retired.ts';
import { installRecordFreeze } from './study/switch.ts';
import { studyPanel, studyVerseOfTheWeek } from './study/wall.ts';
import { tz as familyZone } from '../calendar/time.ts';
import {
  findExistingPassage,
  resolvePassage,
  type ResolvedPassage,
} from './esv.ts';
import {
  generateVerseNote,
  mergeLadder,
  type GeneratedVerseNote,
  type VerseExtras,
} from './generate.ts';

/**
 * Re-exported rather than moved-and-forgotten.
 *
 * The daily loop grew past what one file should hold, so it now lives in
 * `queue.ts` (what a day's work is, and what answering does), `prefs.ts` (per
 * person settings), `stats.ts` (whether any of it works) and `day.ts` (the
 * family's day boundary). Splitting a file should not break every import that
 * pointed at it.
 */
export { dayKey } from './day.ts';
export { NEW_PER_DAY, MAX_REVIEWS_PER_DAY, prefsFor, setPrefs } from './prefs.ts';
export {
  actOnCard,
  actOnVerse,
  dueCount,
  ensureStates,
  ensureVerseStates,
  getQueue,
  getQueueDetail,
  gradeCard,
  gradeVerse,
  ladderFor,
  masteredCount,
  planDay,
  stuckCards,
  undoLast,
  VERSE_ACTIONS,
} from './queue.ts';
export type {
  DayPlan,
  LadderPassage,
  LadderRung,
  QueueCard,
  StuckCard,
  VerseAction,
  VerseGradeResult,
} from './queue.ts';
export { forecast, retention, shelf, statsFor } from './stats.ts';

// ── authoring ────────────────────────────────────────────────────────────────

export type NoteInput = {
  reference?: string | null;
  text: string;
  prompt?: string | null;
  kind?: NoteKind;
  tags?: string | null;
  media?: NoteMedia | null;
  source?: string | null;
  sort?: number;
};

function assertNoteHeadingLines(input: Pick<NoteInput, 'prompt' | 'reference'>): void {
  for (const field of ['prompt', 'reference'] as const) {
    singleLine(input[field] ?? '', field);
  }
}

function assertTags(tags: string | null | undefined): void {
  if (tags && (tags.includes('-->') || hasLineBreak(tags))) {
    throw badRequest('tags cannot contain a line break or -->');
  }
}

type PreviewNoteInput = Partial<NoteInput> & {
  masks?: unknown;
  extras?: unknown;
};

function isPreviewMasks(value: unknown): value is number[][] {
  return (
    Array.isArray(value) &&
    value.every(
      (mask) =>
        Array.isArray(mask) &&
        mask.every(
          (index) =>
            typeof index === 'number' &&
            Number.isInteger(index) &&
            index >= 0,
        ),
    )
  );
}

/**
 * Build the same transient note shape the save path would render, without
 * assigning an identity or touching the database.
 *
 * Prepared verse masks/extras are carried only when the editor sends them.
 * Otherwise the legacy verse masks are derived exactly as saveNote derives
 * them, keeping content.ts the one card-rendering implementation.
 */
function previewNote(input: PreviewNoteInput): NoteRow {
  const draft = validateNote(input);
  if (input.masks !== undefined && !isPreviewMasks(input.masks)) {
    throw badRequest('preview masks must be arrays of word indexes');
  }
  const masks =
    draft.kind === 'verse'
      ? JSON.stringify(
          isPreviewMasks(input.masks)
            ? input.masks
            : chooseMasks(draft.text),
        )
      : draft.kind === 'cloze'
        ? JSON.stringify(clozeOrdinals(draft.text))
        : null;
  const extras =
    draft.kind === 'verse' && input.extras !== undefined && input.extras !== null
      ? typeof input.extras === 'string'
        ? input.extras
        : JSON.stringify(input.extras)
      : null;

  return {
    id: 'preview',
    deck_id: 'preview',
    kind: draft.kind,
    reference: draft.reference ?? null,
    text: draft.text,
    prompt: draft.prompt ?? null,
    masks,
    tags: draft.tags ?? null,
    media: draft.media ? JSON.stringify(draft.media) : null,
    extras,
    source: draft.source ?? null,
    sort: draft.sort ?? 0,
  };
}

/**
 * Save one shared note and reconcile the cards it produces.
 *
 * Reconciliation is the whole point and the only delicate part. On every save
 * the desired card set is recomputed from the note, then compared with what
 * exists: missing templates are inserted, templates that no longer apply are
 * deleted (taking their per-person review state with them by cascade), and
 * **every surviving card is left completely alone**. Deleting a `{{c3::…}}`
 * must not cost anybody their history on c1 and c2. (ISC-76)
 *
 * `opts.id` is how the seed stays idempotent — it passes a deterministic id
 * derived from (deck, reference), so a second run updates in place instead of
 * creating a duplicate. Authored notes get a random id.
 */
export function saveNote(
  db: DB,
  deckId: string,
  input: NoteInput,
  opts: {
    id?: string;
    createdBy?: string | null;
    prepared?: { masks: number[][]; extras: VerseExtras | null };
  } = {},
): string {
  assertNoteHeadingLines(input);
  assertTags(input.tags);
  input = { ...input, prompt: input.prompt?.trim() ?? null, reference: input.reference?.trim() ?? null };
  const kind: NoteKind = input.kind ?? 'verse';
  const noteId = opts.id ?? rid('note');
  const ts = now();
  const reference = input.reference ?? null;
  const hasExtrasColumn = !!db
    .query<{ yes: number }, []>(
      "SELECT 1 AS yes FROM pragma_table_info('notes') WHERE name = 'extras'",
    )
    .get();
  if (opts.prepared && !hasExtrasColumn) {
    throw new Error('prepared verse notes require migration 004');
  }
  const prior = opts.id
    ? db
        .query<
          {
            kind: NoteKind;
            reference: string | null;
            text: string;
            masks: string | null;
            extras: string | null;
          },
          [string]
        >(
          `SELECT kind, reference, text, masks, ${
            hasExtrasColumn ? 'extras' : 'NULL AS extras'
          } FROM notes WHERE id = ?`,
        )
        .get(opts.id)
    : null;
  const keepPrepared =
    kind === 'verse' &&
    !opts.prepared &&
    prior?.extras !== null &&
    prior?.extras !== undefined &&
    prior.reference === reference &&
    prior.text === input.text;
  const priorMasks =
    kind === 'verse' && !opts.prepared && !keepPrepared && prior?.kind === 'verse'
      ? parseVerseMasks(prior.masks)
      : [];

  // `masks` means different things per type: word indices for an auto-blanked
  // verse, the authored ordinals for a cloze, nothing for the rest.
  const masks =
    kind === 'verse'
      ? opts.prepared
        ? JSON.stringify(opts.prepared.masks)
        : keepPrepared
          ? prior.masks
          : JSON.stringify(mergeLadder(priorMasks, chooseMasks(input.text)))
      : kind === 'cloze'
        ? JSON.stringify(clozeOrdinals(input.text))
        : null;
  const extras =
    kind === 'verse'
      ? opts.prepared
        ? opts.prepared.extras === null
          ? null
          : JSON.stringify(opts.prepared.extras)
        : keepPrepared
          ? prior.extras
          : null
      : null;
  const media = input.media ? JSON.stringify(input.media) : null;

  db.transaction(() => {
    const guidedBefore = prior?.kind === 'verse' && prior.text !== input.text ? guidedBeforeEdit(db, noteId) : new Map();
    const extrasColumn = hasExtrasColumn ? ', extras' : '';
    const extrasValue = hasExtrasColumn ? ', ?' : '';
    const extrasUpdate = hasExtrasColumn
      ? ', extras = excluded.extras'
      : '';
    const values = [
      noteId,
      deckId,
      kind,
      reference,
      input.text,
      input.prompt ?? null,
      masks,
      input.tags ?? null,
      media,
      ...(hasExtrasColumn ? [extras] : []),
      input.source ?? null,
      input.sort ?? 0,
      opts.createdBy ?? null,
      ts,
      ts,
    ];
    db.query(
      `INSERT INTO notes
         (id, deck_id, kind, reference, text, prompt, masks, tags, media${extrasColumn},
          source, visibility, sort, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?${extrasValue}, ?, 'family', ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         kind = excluded.kind, text = excluded.text, prompt = excluded.prompt,
         masks = excluded.masks, reference = excluded.reference, tags = excluded.tags,
         media = excluded.media${extrasUpdate}, source = excluded.source,
         sort = excluded.sort, updated_at = excluded.updated_at`,
    ).run(...values);

    const desired = templatesFor({
      kind,
      masks,
      text: input.text,
      reference,
      media,
      extras: hasExtrasColumn ? extras : null,
    });
    const existing = db
      .query<{ template: string }, [string]>('SELECT template FROM cards WHERE note_id = ?')
      .all(noteId)
      .map((r) => r.template);

    for (const [i, template] of desired.entries()) {
      db.query(
        `INSERT INTO cards (id, note_id, template, ord, created_at)
         VALUES (?, ?, ?, ?, ?) ON CONFLICT(note_id, template) DO UPDATE SET ord = excluded.ord`,
      ).run(did('card', noteId, template), noteId, template, i, ts);
    }
    for (const gone of existing.filter((t) => !desired.includes(t))) {
      const frozen = db.query(`SELECT 1 FROM review_state rs JOIN cards c ON c.id=rs.card_id WHERE c.note_id=? AND c.template=? AND NOT (${oldSchedulerSql(db, 'rs.user_id')}) LIMIT 1`).get(noteId, gone);
      if (frozen) {
        // Preserve the FK identity for frozen history. Negative ord is a
        // retained card, never a prompt minted or served by the old planner.
        db.query(`DELETE FROM review_state WHERE card_id IN (SELECT id FROM cards WHERE note_id=? AND template=?) AND ${oldSchedulerSql(db, 'review_state.user_id')}`).run(noteId, gone);
        db.query('UPDATE cards SET ord=-1 WHERE note_id=? AND template=?').run(noteId, gone);
      } else db.query('DELETE FROM cards WHERE note_id = ? AND template = ?').run(noteId, gone);
    }
    if (prior?.kind === 'verse') editGuidedPassage(db, noteId, prior.text, input.text, guidedBefore);
  })();

  return noteId;
}

/** The seed's door: a deterministic id keyed on the deck and the reference. */
/**
 * A card's picture or sound is FAMILY CONTENT (ISC-533).
 *
 * This module's verdict at the core media door is deliberately "yes, as far as
 * I am concerned": a deck's media is shared by construction, the same way its
 * notes are. It still has to VOTE rather than stay silent, because the door
 * takes the strictest verdict of every module that references a hash — so when
 * the same bytes are also a child's narration or a voice letter, the private
 * module's refusal is what decides, and this module's openness cannot erase it.
 *
 * The second card store answers the same way for every id in its
 * own list of what each note names (`scriptorium_note_media`), read once the
 * switch marker exists, exactly as `referencedMedia` reads it.
 *
 * Returns `null` when no card references the id, which is how a module abstains.
 */
export function maySeeCardMedia(db: DB, _actor: Actor, mediaId: string): boolean | null {
  if (
    studySwitched(db) &&
    db.query('SELECT 1 FROM scriptorium_note_media WHERE media_id = ? LIMIT 1').get(mediaId) != null
  ) {
    return true;
  }
  const rows = db
    .query<{ media: string }, []>('SELECT media FROM notes WHERE media IS NOT NULL')
    .all();
  for (const row of rows) {
    try {
      const slots = JSON.parse(row.media) as Record<string, { image?: string; audio?: string }>;
      for (const slot of Object.values(slots)) {
        if (slot?.image === mediaId || slot?.audio === mediaId) return true;
      }
    } catch {
      // A malformed row must not take the door down; it simply carries no claim.
    }
  }
  return null;
}

export function upsertNote(db: DB, deckId: string, input: NoteInput): string {
  const key = input.reference ?? input.prompt ?? input.text.slice(0, 60);
  return saveNote(db, deckId, input, { id: did('note', deckId, key) });
}

/**
 * Any active admin parent (or a bound agent acting for one) edits or deletes a
 * shared card. A parent viewing as a child may not.
 */
export function canChangeNotes(actor: Actor, db?: DB): boolean {
  if (actor.kind === 'user') return !actor.via && actor.user.role === 'admin' && !actor.user.disabled_at;
  if (actor.kind === 'agent' && actor.user_id) {
    if (db) {
      const bound = getUser(db, actor.user_id);
      return !!bound && !bound.disabled_at && bound.role === 'admin';
    }
    const admins = new Set(FAMILY.filter((f) => f.role === 'admin').map((f) => userId(f.name)));
    return admins.has(actor.user_id);
  }
  return false;
}

export function deleteNote(db: DB, noteId: string): boolean {
  // cards cascade from notes, and review_state cascades from cards, so one
  // delete takes the whole subtree and nothing outside it. (ISC-77)
  try { return db.transaction(() => {
    invalidateGuidedTask(db, noteId);
    const res = db.query('DELETE FROM notes WHERE id = ?').run(noteId);
    return res.changes > 0;
  })(); } catch (error) {
    if (error instanceof Error && error.message === ANKI_REFUSAL && 'code' in error && error.code === 'SQLITE_CONSTRAINT_TRIGGER') {
      const note = db.query<{ kind: string }, [string]>('SELECT kind FROM notes WHERE id=?').get(noteId);
      throw ankiDeletionRefusal(note?.kind ?? 'unknown');
    }
    throw error;
  }
}

export { deckIdentity };

function deckHolding(db: DB, id: string): { name: string } | null {
  return db.query<{ name: string }, [string]>('SELECT name FROM decks WHERE id = ?').get(id);
}

/**
 * Insert a deck, or update the one with this exact name (the seed's re-run).
 * A DIFFERENT name that derives the same id throws: the update would rename
 * that deck, overwrite its description and merge the two decks' notes.
 */
export function upsertDeck(db: DB, name: string, description = '', createdBy?: string | null): string {
  name = singleLine(name, 'name');
  const { slug, id } = deckIdentity(name);
  const held = deckHolding(db, id);
  if (held && held.name !== name) {
    throw conflict(`There's already a deck called ${held.name}; a deck called ${name} would replace it.`);
  }
  db.query(
    `INSERT INTO decks (id, slug, name, description, visibility, created_by, created_at)
     VALUES (?, ?, ?, ?, 'family', ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description`,
  ).run(id, slug, name, description, createdBy ?? null, now());
  return id;
}

/**
 * A new deck, never an existing one: a taken id is refused even under the
 * same name, which would otherwise wipe that deck's description. Joining a
 * deck that exists has its own route (`/decks/:slug/study`).
 */
export function createDeck(db: DB, name: string, description = '', createdBy?: string | null): string {
  name = singleLine(name, 'name');
  const held = deckHolding(db, deckIdentity(name).id);
  if (held) throw conflict(`There's already a deck called ${held.name}.`);
  return upsertDeck(db, name, description, createdBy);
}

export function addMember(db: DB, deckId: string, userId: string): void {
  db.query(
    'INSERT INTO deck_members (deck_id, user_id, added_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
  ).run(deckId, userId, now());
}

/**
 * Stop studying a deck.
 *
 * Leaves `review_state` in place, so opting back in returns you to your own
 * schedule rather than starting you over. `ensureStates` only ever inserts.
 */
export function removeMember(db: DB, deckId: string, userId: string): void {
  db.transaction(() => {
    const notes = db.query<{ id: string }, [string]>('SELECT id FROM notes WHERE deck_id = ?').all(deckId);
    for (const note of notes) invalidateGuidedTask(db, note.id, userId);
    db.query('DELETE FROM deck_members WHERE deck_id = ? AND user_id = ?').run(deckId, userId);
  })();
}

// ── the module ───────────────────────────────────────────────────────────────

/**
 * Whose shelf is this request about?
 *
 * For a person: your own, unless you are a grown-up and asked for someone
 * else's. For an agent there is no "own" — its authority is the scope on its
 * token, which the router has already checked, so naming a user is allowed.
 */
type DeckRow = { id: string; slug: string; name: string; description: string | null };

function deckBySlug(db: DB, slug: string): DeckRow {
  const deck = db
    .query<DeckRow, [string]>('SELECT id, slug, name, description FROM decks WHERE slug = ?')
    .get(slug);
  if (!deck) throw notFound('no such deck');
  return deck;
}

function noteById(db: DB, id: string): NoteRow & { deck_id: string; created_by: string | null } {
  const note = db.query<NoteRow & { deck_id: string; created_by: string | null }, [string]>('SELECT * FROM notes WHERE id = ?').get(id);
  if (!note) throw notFound('no such note');
  return note;
}

function safeMedia(raw: string | null | undefined): NoteMedia | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as NoteMedia;
  } catch {
    return null;
  }
}

/**
 * What a well-formed note of each type needs.
 *
 * Type-specific, because "text is required" is true for all four but useless
 * for three of them — a cloze with no `{{c1::…}}` produces zero cards and would
 * otherwise save silently as a note nobody can ever study.
 */
function validateNote(b: Partial<NoteInput> | null): NoteInput & { kind: NoteKind } {
  if (!b) throw badRequest('nothing to save');
  assertNoteHeadingLines(b);
  assertTags(b.tags);
  const kind: NoteKind = isNoteKind(b.kind) ? b.kind : 'basic';
  const text = (b.text ?? '').trim();
  const prompt = (b.prompt ?? '')?.toString().trim() || null;

  if (!text) throw badRequest(kind === 'cloze' ? 'the cloze text is empty' : 'the back of the card is empty');
  if ((kind === 'basic' || kind === 'basic_reversed') && !prompt) {
    throw badRequest('the front of the card is empty');
  }
  if (kind === 'cloze' && clozeOrdinals(text).length === 0) {
    throw badRequest('a cloze card needs at least one {{c1::blank}}');
  }
  if (kind === 'verse' && !b.reference?.trim()) {
    throw badRequest('a verse needs a reference');
  }

  return {
    kind,
    text,
    prompt,
    reference: b.reference?.trim() || null,
    tags: b.tags?.trim() || null,
    media: b.media ?? null,
    sort: b.sort,
    source: b.source ?? null,
  };
}

/**
 * Who is acting (ISC-530 — the MED-4 hardening, carried whole from the Daily
 * Bread's `mine()` and the Training Grounds).
 *
 * This used to take `?user=` from an agent AT FACE VALUE, which meant any token
 * holding `scriptorium:read`/`write` could read — and grade — any child's
 * shelf. A person-bound token acts ONLY as its own person, and an unbound token
 * is refused: an agent is not a person, so it has no shelf of its own to fall
 * back to.
 */
function targetUser(ctx: Ctx): string {
  const user = targetUserId(ctx);
  requireOldScheduler(ctx.db, user);
  return user;
}
function targetUserId(ctx: Ctx): string {
  const asked = ctx.url.searchParams.get('user');
  if (ctx.actor.kind === 'user') {
    const me = ctx.actor.user.id;
    if (!asked) return me;
    if (asked !== me && !isAdmin(ctx.actor)) throw forbidden("that's not your shelf");
    return asked;
  }
  if (ctx.actor.kind === 'agent') {
    const bound = ctx.actor.user_id;
    if (!bound) throw forbidden('this token is not bound to a person');
    // A Keeper's agent reaches the whole family, exactly as a Keeper does.
    if (asked && asked !== bound && !boundIsKeeper(ctx)) {
      throw forbidden('a bound token acts only as its own person');
    }
    return asked ?? bound;
  }
  throw forbidden('sign in first');
}

/** Is this agent's bound person an enabled Keeper, RIGHT NOW? */
function boundIsKeeper(ctx: Ctx): boolean {
  if (ctx.actor.kind !== 'agent' || !ctx.actor.user_id) return false;
  const bound = getUser(ctx.db, ctx.actor.user_id);
  return !!bound && !bound.disabled_at && bound.role === 'admin';
}

/**
 * May this actor see the WHOLE family's shelf? A user may when they are a
 * Keeper — and an agent when the person it is bound to is one. Before ISC-530
 * this read `ctx.actor.kind !== 'user'`, so EVERY agent, including a child's,
 * was handed the family-wide ladder and stuck list the moment it omitted
 * `?user=`.
 */
function familyWide(ctx: Ctx): boolean {
  if (ctx.actor.kind === 'user') return isAdmin(ctx.actor);
  return boundIsKeeper(ctx);
}

const IMAGE_MODELS: ImageModel[] = ['nano-banana-2', 'gpt-image-2.6-sunburst'];

function illustrateInput(input: unknown): {
  prompt: string;
  model: ImageModel;
  raw: boolean;
} {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw badRequest('prompt and model are required');
  }
  const body = { ...(input as Record<string, unknown>) };
  body.model = normalizeImageModel(body.model);
  if (typeof body.prompt !== 'string' || !body.prompt.trim()) {
    throw badRequest('prompt is required');
  }
  if (
    typeof body.model !== 'string' ||
    !IMAGE_MODELS.includes(body.model as ImageModel)
  ) {
    throw badRequest(`model must be one of ${IMAGE_MODELS.join(', ')}`);
  }
  if (body.raw !== undefined && typeof body.raw !== 'boolean') {
    throw badRequest('raw must be true or false');
  }
  return {
    prompt: body.prompt.trim(),
    model: body.model as ImageModel,
    raw: body.raw === true,
  };
}

// ── The Illuminator: one reviewable draft before one deliberate approval ────

const DEFAULT_IMAGE_MODEL: ImageModel = 'nano-banana-2';
const COMPONENT_KINDS = [
  'recite',
  'ladder',
  'first-letters',
  'chain',
  'scramble',
  'illumination',
  'question',
] as const;
type DraftComponentKind = (typeof COMPONENT_KINDS)[number];
type DraftAiStatus = 'ok' | 'unavailable' | 'declined' | 'failed' | 'cap';

export type IlluminatorComponent = {
  id: string;
  kind: DraftComponentKind;
  template: string;
  prompt: string;
  answer: string;
  /** The eventual note text. For questions this is kept equal to `answer`. */
  text: string;
  caption: string;
  set_aside: boolean;
  edited: boolean;
};

export type IlluminatorLearner = {
  id: string;
  name: string;
  glyph: string;
  member: boolean;
  checked: boolean;
};

export type IlluminatorDraftPayload = {
  version: 1;
  passage: {
    canonical: string;
    verses: { n: number; text: string }[];
  };
  verse: GeneratedVerseNote;
  components: IlluminatorComponent[];
  learners: IlluminatorLearner[];
  question_status: DraftAiStatus;
  art_status: DraftAiStatus;
  illustration_media_id: string | null;
  image_model: ImageModel;
  /** The admin's own painting subject from the last repaint, for prefill. */
  custom_prompt?: string | null;
};

type DraftRow = {
  id: string;
  reference: string;
  payload: string;
  status: 'draft' | 'approved';
  created_by: string;
  created_at: string;
  updated_at: string;
};

const conflict = (message: string): HttpError =>
  new HttpError(409, message, 'conflict');

/**
 * Prefix a question with the passage it belongs to — unless the model (or an
 * edit) already names it, so nothing ever reads "John 1:12 — In John 1:12…".
 */
function withReference(canonical: string, prompt: string): string {
  return prompt.includes(canonical) ? prompt : `${canonical} — ${prompt}`;
}

function componentKind(template: string): DraftComponentKind {
  if (template === 'ref2text' || template === 'text2ref') return 'recite';
  if (template.startsWith('cloze:')) return 'ladder';
  if (template.startsWith('fl:')) return 'first-letters';
  if (template.startsWith('chain:')) return 'chain';
  if (template.startsWith('scr:')) return 'scramble';
  return 'illumination';
}

function draftNote(
  generated: GeneratedVerseNote,
  mediaId: string | null,
): NoteRow {
  return {
    id: 'illuminator-preview',
    deck_id: 'illuminator-preview',
    kind: 'verse',
    reference: generated.reference,
    text: generated.text,
    prompt: null,
    masks: JSON.stringify(generated.masks),
    tags: null,
    media: mediaId
      ? JSON.stringify({ front: { image: mediaId } } satisfies NoteMedia)
      : null,
    extras: JSON.stringify(generated.extras),
    source: 'illuminator-preview',
    sort: 0,
  };
}

function draftComponents(
  passage: ResolvedPassage,
  questions: Question[],
  mediaId: string | null,
): { generated: GeneratedVerseNote; components: IlluminatorComponent[] } {
  const generated = generateVerseNote(passage, mediaId !== null);
  const note = draftNote(generated, mediaId);
  const verse = templatesFor(note).map((template) => {
    const rendered = renderCard(note, template);
    return {
      id: `verse:${template}`,
      kind: componentKind(template),
      template,
      prompt: rendered.prompt,
      answer: rendered.answer,
      text: generated.text,
      caption: rendered.caption,
      set_aside: false,
      edited: false,
    } satisfies IlluminatorComponent;
  });
  // A question that says "the verse" is unanswerable once it's shuffled into
  // a queue with other passages (Alex's catch, 2026-07-28) — every question
  // names its verse in the prompt itself, so the card is self-contained
  // everywhere it appears, not just where the caption renders.
  const questionComponents = questions.map((question, index) => ({
    id: `question:${index + 1}`,
    kind: 'question' as const,
    template: 'basic',
    prompt: withReference(passage.canonical, question.prompt.trim()),
    answer: question.answer.trim(),
    text: question.answer.trim(),
    caption: passage.canonical,
    set_aside: false,
    edited: false,
  }));
  return { generated, components: [...verse, ...questionComponents] };
}

function validDraftPayload(value: unknown): value is IlluminatorDraftPayload {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const payload = value as Partial<IlluminatorDraftPayload>;
  const statuses: DraftAiStatus[] = [
    'ok',
    'unavailable',
    'declined',
    'failed',
    'cap',
  ];
  if (
    payload.version !== 1 ||
    !payload.passage ||
    typeof payload.passage.canonical !== 'string' ||
    !Array.isArray(payload.passage.verses) ||
    !payload.passage.verses.every(
      (verse) =>
        Number.isInteger(verse?.n) &&
        verse.n > 0 &&
        typeof verse.text === 'string' &&
        verse.text.length > 0,
    ) ||
    !payload.verse ||
    payload.verse.kind !== 'verse' ||
    typeof payload.verse.reference !== 'string' ||
    typeof payload.verse.text !== 'string' ||
    !Array.isArray(payload.verse.masks) ||
    !payload.verse.extras ||
    !Array.isArray(payload.components) ||
    !payload.components.every(
      (component) =>
        component &&
        typeof component.id === 'string' &&
        (COMPONENT_KINDS as readonly string[]).includes(component.kind) &&
        typeof component.template === 'string' &&
        typeof component.prompt === 'string' &&
        typeof component.answer === 'string' &&
        typeof component.text === 'string' &&
        typeof component.caption === 'string' &&
        typeof component.set_aside === 'boolean' &&
        typeof component.edited === 'boolean',
    ) ||
    new Set(payload.components.map((component) => component.id)).size !==
      payload.components.length ||
    payload.components.some(
      (component) =>
        component.kind === 'question' &&
        (!/^question:\d+$/.test(component.id) ||
          component.template !== 'basic'),
    ) ||
    !Array.isArray(payload.learners) ||
    !payload.learners.every(
      (learner) =>
        learner &&
        typeof learner.id === 'string' &&
        typeof learner.name === 'string' &&
        typeof learner.glyph === 'string' &&
        typeof learner.member === 'boolean' &&
        typeof learner.checked === 'boolean',
    ) ||
    new Set(payload.learners.map((learner) => learner.id)).size !==
      payload.learners.length ||
    !statuses.includes(payload.question_status as DraftAiStatus) ||
    !statuses.includes(payload.art_status as DraftAiStatus) ||
    (payload.illustration_media_id !== null &&
      typeof payload.illustration_media_id !== 'string') ||
    !IMAGE_MODELS.includes(payload.image_model as ImageModel)
  ) {
    return false;
  }
  return true;
}

function parseDraftPayload(row: DraftRow): IlluminatorDraftPayload {
  try {
    const value: unknown = JSON.parse(row.payload);
    // Drafts saved before 2026-11-11 name the retired GPT Image 2 id (ISC-722).
    if (value && typeof value === 'object' && 'image_model' in value) {
      const held = value as { image_model: unknown };
      held.image_model = normalizeImageModel(held.image_model);
    }
    if (!validDraftPayload(value)) throw new Error('shape');
    if (
      value.passage.canonical !== row.reference ||
      value.verse.reference !== row.reference
    ) {
      throw new Error('reference');
    }
    return value;
  } catch {
    throw conflict('this draft is damaged and cannot be used');
  }
}

function draftById(db: DB, id: string): DraftRow {
  const row = db
    .query<DraftRow, [string]>('SELECT * FROM draft_sets WHERE id = ?')
    .get(id);
  if (!row) throw notFound('no such draft');
  return row;
}

function draftResponse(row: DraftRow): Omit<DraftRow, 'payload'> & {
  payload: IlluminatorDraftPayload;
} {
  return { ...row, payload: parseDraftPayload(row) };
}

function saveDraftPayload(
  db: DB,
  row: DraftRow,
  payload: IlluminatorDraftPayload,
): DraftRow {
  const encoded = JSON.stringify(payload);
  const updatedAt = now();
  const changed = db
    .query(
      `UPDATE draft_sets
          SET payload = ?, updated_at = ?
        WHERE id = ? AND status = 'draft' AND payload = ?`,
    )
    .run(encoded, updatedAt, row.id, row.payload).changes;
  if (changed !== 1) {
    throw conflict('this draft changed while you were working — reload it');
  }
  return { ...row, payload: encoded, updated_at: updatedAt };
}

function draftPassage(row: DraftRow): ResolvedPassage {
  const passage = resolvePassage(row.reference);
  if (passage.kind === 'error') {
    throw conflict('the family Bible can no longer resolve this draft');
  }
  return passage;
}

function learnersFor(db: DB, deckId: string): IlluminatorLearner[] {
  return db
    .query<
      { id: string; name: string; glyph: string; member: number },
      [string]
    >(
      `SELECT u.id, u.name, u.glyph,
              EXISTS (
                SELECT 1 FROM deck_members dm
                 WHERE dm.deck_id = ? AND dm.user_id = u.id
              ) AS member
         FROM users u
        WHERE u.role <> 'guest'
        ORDER BY u.sort, u.name`,
    )
    .all(deckId)
    .map((learner) => ({
      id: learner.id,
      name: learner.name,
      glyph: learner.glyph,
      member: learner.member === 1,
      checked: learner.member === 1,
    }));
}

/**
 * A draft's stored learner list is a snapshot; membership and the roster move
 * under it (and drafts stored before adults joined the list lack them
 * entirely). Serve every draft against the CURRENT roster: stored checked
 * choices win where they exist, newly visible members default to checked,
 * non-members are always unchecked.
 */
function reconcileLearners(
  db: DB,
  payload: IlluminatorDraftPayload,
): IlluminatorDraftPayload {
  const deck = deckBySlug(db, 'family-verses');
  const stored = new Map(
    payload.learners.map((learner) => [learner.id, learner.checked]),
  );
  const learners = learnersFor(db, deck.id).map((learner) => ({
    ...learner,
    checked: learner.member && (stored.get(learner.id) ?? learner.checked),
  }));
  return { ...payload, learners };
}

function isDeckMember(db: DB, deckId: string, userId: string): boolean {
  return !!db
    .query(
      'SELECT 1 FROM deck_members WHERE deck_id = ? AND user_id = ?',
    )
    .get(deckId, userId);
}

/**
 * A question card is a front and a back, answered aloud. A prompt that tells
 * the child to arrange, unscramble or fill something in promises pieces the
 * card does not have, and reads as a broken ordering rung (Romans 10:17,
 * 2026-09-19). Only the ladder builds those prompts, from the verse's own
 * slips and masks.
 */
const EXERCISE_WORDING =
  /\b(?:put|place|arrange|sort)\b[^?.!]*\bin(?:to)? (?:the )?(?:right |correct |proper )?order\b|\bunscramble\b|\bfill in the blanks?\b/i;

function uniqueQuestions(questions: Question[]): Question[] {
  const used = new Set<string>();
  return questions.map((question) => {
    const base = question.prompt.trim().replace(/\s+/g, ' ');
    let prompt = base;
    let suffix = 2;
    while (used.has(prompt.toLowerCase())) {
      prompt = `${base} (${suffix++})`;
    }
    used.add(prompt.toLowerCase());
    return { prompt, answer: question.answer.trim() };
  });
}

async function questionsForDraft(
  ctx: Ctx,
  passage: ResolvedPassage,
): Promise<{ status: DraftAiStatus; questions: Question[] }> {
  const outcome = await requestQuestions(ctx.db, ctx.actor, {
    prompt:
      `Write 2 to 4 clear comprehension questions for a child about ` +
      `${passage.canonical}. Use the supplied ESV text as source truth; do not ` +
      `rewrite it. Each question is a plain flip card answered aloud from ` +
      `memory: never ask the child to put anything in order, unscramble, or ` +
      `fill in blanks. Passage: ${passage.verses.map((verse) => verse.text).join(' ')}`,
  });
  if (outcome.kind !== 'ok') return { status: outcome.kind, questions: [] };
  const questions = uniqueQuestions(
    outcome.questions
      .map((question) => ({
        prompt: question.prompt.trim(),
        answer: question.answer.trim(),
      }))
      .filter((question) => question.prompt && question.answer)
      .filter((question) => !hasLineBreak(question.prompt))
      .filter((question) => !EXERCISE_WORDING.test(question.prompt))
      .slice(0, 4),
  );
  return questions.length >= 2
    ? { status: 'ok', questions }
    : { status: 'failed', questions: [] };
}

async function illustrationForDraft(
  ctx: Ctx,
  passage: ResolvedPassage,
  model: ImageModel,
  customSubject?: string,
): Promise<{ status: DraftAiStatus; mediaId: string | null }> {
  // A custom prompt is the admin taking the brush: their words go to the
  // painter VERBATIM — no house-style wrapper. The illumination's job is a
  // memory hook, and a memorable image is whatever Alex says it is, not
  // another fresco (his call, 2026-07-28). The auto scene keeps the wrapper
  // so unprompted plates still read as one book.
  const outcome = await requestImage(ctx.db, ctx.actor, {
    model,
    prompt:
      customSubject ??
      `the scene of ${passage.canonical}: ` +
        passage.verses.map((verse) => verse.text).join(' '),
    raw: customSubject !== undefined,
  });
  if (outcome.kind !== 'ok') {
    return {
      status:
        outcome.kind === 'failed' && outcome.reason === 'cap'
          ? 'cap'
          : outcome.kind,
      mediaId: null,
    };
  }
  const file = new File(
    [Uint8Array.from(outcome.bytes)],
    `illuminator-${model}.png`,
    { type: outcome.mimeType },
  );
  const stored = await storeMedia(
    ctx.db,
    file,
    // 2026-09-06: the uploader is a person, or the person the agent acts for.
    actorPerson(ctx.actor),
  );
  return { status: 'ok', mediaId: stored.id };
}

function imageModel(value: unknown, fallback: unknown = DEFAULT_IMAGE_MODEL): ImageModel {
  value = normalizeImageModel(value);
  if (value === undefined) value = normalizeImageModel(fallback);
  if (
    typeof value !== 'string' ||
    !IMAGE_MODELS.includes(value as ImageModel)
  ) {
    throw badRequest(`model must be one of ${IMAGE_MODELS.join(', ')}`);
  }
  return value as ImageModel;
}

function mergeRegeneratedComponents(
  previous: IlluminatorComponent[],
  fresh: IlluminatorComponent[],
): IlluminatorComponent[] {
  const protectedComponents = new Map(
    previous
      .filter((component) => component.edited || component.set_aside)
      .map((component) => [component.id, component]),
  );
  const merged = fresh.map(
    (component) => protectedComponents.get(component.id) ?? component,
  );
  const included = new Set(merged.map((component) => component.id));
  for (const component of previous) {
    if (
      (component.edited || component.set_aside) &&
      !included.has(component.id)
    ) {
      merged.push(component);
    }
  }
  return merged;
}

function assertDraftInventory(
  payload: IlluminatorDraftPayload,
  passage: ResolvedPassage,
): void {
  const expected = draftComponents(
    passage,
    [],
    payload.illustration_media_id,
  ).components;
  const expectedById = new Map(
    expected.map((component) => [component.id, component.template]),
  );
  const actualVerse = payload.components.filter(
    (component) => component.kind !== 'question',
  );
  if (
    actualVerse.length !== expected.length ||
    actualVerse.some(
      (component) => expectedById.get(component.id) !== component.template,
    )
  ) {
    throw conflict('this draft has an invalid card inventory');
  }
}

export const scriptorium: BurrowModule = {
  // FROZEN FOREVER: this id and the migration name strings below must
  // never be renamed. `migrate()` snapshots applied names into a Set before
  // the loop (`db.ts:59–63`), so renaming them re-runs `002`/`003` on the
  // family's live database and the ALTER TABLEs kill the process at boot. A
  // fresh clone hides this because all three apply legitimately.
  id: 'scriptorium',
  title: 'The Remembrall',
  nav: { label: 'Remembrall', glyph: '📖', href: '/remembrall', order: 20 },

  // FROZEN FOREVER: this id and the migration name strings below must
  // never be renamed. `migrate()` snapshots applied names into a Set before
  // the loop (`db.ts:59–63`), so renaming them re-runs `002`/`003` on the
  // family's live database and the ALTER TABLEs kill the process at boot. A
  // fresh clone hides this because all three apply legitimately.
  migrations: [
    {
      name: 'scriptorium/001_schema.sql',
      sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8'),
    },
    {
      name: 'scriptorium/002_authoring.sql',
      sql: readFileSync(join(import.meta.dir, '002_authoring.sql'), 'utf8'),
    },
    {
      name: 'scriptorium/003_scheduler.sql',
      sql: readFileSync(join(import.meta.dir, '003_scheduler.sql'), 'utf8'),
    },
    {
      name: 'scriptorium/004_illuminator.sql',
      sql: readFileSync(join(import.meta.dir, '004_illuminator.sql'), 'utf8'),
    },
    {
      name: 'scriptorium/005_ladder.sql',
      sql: readFileSync(join(import.meta.dir, '005_ladder.sql'), 'utf8'),
    },
    {
      name: 'scriptorium/006_verse_state.sql',
      sql: readFileSync(join(import.meta.dir, '006_verse_state.sql'), 'utf8'),
    },
    {
      name: 'scriptorium/007_learn_in_order.sql',
      sql: readFileSync(join(import.meta.dir, '007_learn_in_order.sql'), 'utf8'),
    },
    {
      name: 'scriptorium/008_guided.sql',
      sql: readFileSync(join(import.meta.dir, '008_guided.sql'), 'utf8'),
    },
    {
      name: 'scriptorium/009_guided_barriers.sql',
      sql: readFileSync(join(import.meta.dir, '009_guided_barriers.sql'), 'utf8'),
    },
    {
      name: 'scriptorium/010_guided_indexes.sql',
      sql: readFileSync(join(import.meta.dir, '010_guided_indexes.sql'), 'utf8'),
    },
    {
      name: 'scriptorium/011_anki_switch.sql',
      sql: readFileSync(join(import.meta.dir, '011_anki_switch.sql'), 'utf8'),
      afterTables: true,
      afterSchema: installAnkiFreeze,
    },
    { name: 'scriptorium/012_anki_publication.sql', sql: readFileSync(join(import.meta.dir, '012_anki_publication.sql'), 'utf8'), afterTables: true },
    { name: 'scriptorium/013_anki_deleted_notes.sql', sql: readFileSync(join(import.meta.dir, '013_anki_deleted_notes.sql'), 'utf8'), afterTables: true },
    // The second card store : new scriptorium_* tables only, dormant until study/state.ts studySwitched.
    { name: 'scriptorium/014_study.sql', sql: readFileSync(join(import.meta.dir, '014_study.sql'), 'utf8'), afterTables: true },
  ],

  // After the switch each route study/retired.ts names answers 410 before its handler runs (P10b, ISC-124).
  routes: retireAfterSwitch([
    // The new Remembrall's study routes (P5): each answers 409 not_switched until the switch marker exists.
    ...studyRoutes,
    {
      method: 'POST',
      path: '/illustrate',
      scope: 'scriptorium:write',
      admin: true,
      handler: async (ctx) => {
        const input = illustrateInput(await ctx.body<unknown>());
        const outcome = await requestImage(ctx.db, ctx.actor, input);
        if (outcome.kind === 'unavailable') {
          return { outcome: 'unavailable' };
        }
        if (outcome.kind !== 'ok') {
          return {
            outcome:
              outcome.kind === 'failed' && outcome.reason === 'cap'
                ? 'cap'
                : 'failed',
          };
        }

        const file = new File(
          [Uint8Array.from(outcome.bytes)],
          `illuminator-${input.model}.png`,
          { type: outcome.mimeType },
        );
        const row = await storeMedia(
          ctx.db,
          file,
          // 2026-09-06: the uploader is a person, or the person the agent acts for.
          actorPerson(ctx.actor),
        );
        audit(ctx.db, ctx.actor, 'scriptorium.illustrate', row.id, {
          model: input.model,
          raw: input.raw,
        });
        return { media_id: row.id };
      },
    },
    {
      method: 'GET',
      path: '/ai-status',
      scope: 'scriptorium:read',
      admin: true,
      handler: (ctx) => {
        const usage = aiImageUsage(ctx.db, ctx.actor);
        return {
          models: imageModelAvailability(),
          remaining_today: usage.remaining,
          cap: usage.cap,
        };
      },
    },
    {
      method: 'GET',
      path: '/passage',
      scope: 'scriptorium:read',
      admin: true,
      handler: (ctx) => {
        const passage = resolvePassage(ctx.url.searchParams.get('ref') ?? '');
        if (passage.kind === 'error') throw notFound(passage.message);
        return {
          canonical: passage.canonical,
          verses: passage.verses,
          existing: findExistingPassage(ctx.db, passage),
        };
      },
    },
    {
      method: 'POST',
      path: '/generate-set',
      scope: 'scriptorium:write',
      admin: true,
      handler: async (ctx) => {
        const body = await ctx.body<{ ref?: unknown }>();
        if (typeof body?.ref !== 'string' || !body.ref.trim()) {
          throw badRequest('ref is required');
        }
        const passage = resolvePassage(body.ref);
        if (passage.kind === 'error') throw notFound(passage.message);
        const existing = findExistingPassage(ctx.db, passage);
        if (existing) {
          throw conflict(
            `that passage already exists as ${existing.reference || passage.canonical}`,
          );
        }
        const deck = deckBySlug(ctx.db, 'family-verses');
        const [questionResult, artResult] = await Promise.all([
          questionsForDraft(ctx, passage),
          illustrationForDraft(ctx, passage, DEFAULT_IMAGE_MODEL),
        ]);
        const built = draftComponents(
          passage,
          questionResult.questions,
          artResult.mediaId,
        );
        const payload: IlluminatorDraftPayload = {
          version: 1,
          passage: {
            canonical: passage.canonical,
            verses: passage.verses,
          },
          verse: built.generated,
          components: built.components,
          learners: learnersFor(ctx.db, deck.id),
          question_status: questionResult.status,
          art_status: artResult.status,
          illustration_media_id: artResult.mediaId,
          image_model: DEFAULT_IMAGE_MODEL,
        };
        const id = rid('draft');
        const timestamp = now();
        const row: DraftRow = {
          id,
          reference: passage.canonical,
          payload: JSON.stringify(payload),
          status: 'draft',
          created_by:
            ctx.actor.kind === 'user' ? ctx.actor.user.id : actorRef(ctx.actor),
          created_at: timestamp,
          updated_at: timestamp,
        };
        ctx.db
          .query(
            `INSERT INTO draft_sets
               (id, reference, payload, status, created_by, created_at, updated_at)
             VALUES (?, ?, ?, 'draft', ?, ?, ?)`,
          )
          .run(
            row.id,
            row.reference,
            row.payload,
            row.created_by,
            row.created_at,
            row.updated_at,
          );
        audit(ctx.db, ctx.actor, 'scriptorium.illuminator.generate', row.id, {
          reference: row.reference,
          questions: payload.question_status,
          art: payload.art_status,
        });
        return draftResponse(row);
      },
    },
    {
      method: 'PATCH',
      path: '/draft/:id',
      scope: 'scriptorium:write',
      admin: true,
      handler: async (ctx) => {
        const row = draftById(ctx.db, ctx.params.id!);
        if (row.status !== 'draft') throw conflict('that draft is already approved');
        const previous = reconcileLearners(ctx.db, parseDraftPayload(row));
        const passage = draftPassage(row);
        const body = await ctx.body<Record<string, unknown>>();
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          throw badRequest('say what should change');
        }
        if (
          body.action !== undefined &&
          body.action !== 'regenerate' &&
          body.action !== 'illustrate'
        ) {
          throw badRequest('action must be regenerate or illustrate');
        }

        let next: IlluminatorDraftPayload;
        let action: string;
        if (body.action === 'regenerate') {
          const questions = await questionsForDraft(ctx, passage);
          const fresh = draftComponents(
            passage,
            questions.questions,
            previous.illustration_media_id,
          );
          next = {
            ...previous,
            verse: fresh.generated,
            components: mergeRegeneratedComponents(
              previous.components,
              fresh.components,
            ),
            question_status: questions.status,
          };
          action = 'regenerate';
        } else if (body.action === 'illustrate') {
          const model = imageModel(body.model, previous.image_model);
          let customSubject: string | undefined;
          if (body.prompt !== undefined) {
            if (typeof body.prompt !== 'string') {
              throw badRequest('prompt must be text');
            }
            const trimmed = body.prompt.trim();
            if (trimmed.length > 300) {
              throw badRequest('keep the painting prompt under 300 characters');
            }
            customSubject = trimmed.length ? trimmed : undefined;
          }
          const painted = await illustrationForDraft(
            ctx,
            passage,
            model,
            customSubject,
          );
          if (painted.mediaId) {
            const fresh = draftComponents(passage, [], painted.mediaId);
            const oldVerse = previous.components.filter(
              (component) => component.kind !== 'question',
            );
            const questions = previous.components.filter(
              (component) => component.kind === 'question',
            );
            next = {
              ...previous,
              verse: fresh.generated,
              components: [
                ...mergeRegeneratedComponents(oldVerse, fresh.components),
                ...questions,
              ],
              illustration_media_id: painted.mediaId,
              art_status: painted.status,
              image_model: model,
              custom_prompt: customSubject ?? null,
            };
          } else {
            // A failed repaint never destroys the plate already approved in the
            // draft. The failed attempt is still visible and already audited.
            next = {
              ...previous,
              art_status: painted.status,
              image_model: model,
              custom_prompt: customSubject ?? null,
            };
          }
          action = 'illustrate';
        } else if (typeof body.component_id === 'string') {
          const index = previous.components.findIndex(
            (component) => component.id === body.component_id,
          );
          if (index < 0) throw notFound('no such draft component');
          const component = previous.components[index]!;
          let changed = component;
          if (body.set_aside !== undefined) {
            if (typeof body.set_aside !== 'boolean') {
              throw badRequest('set_aside must be true or false');
            }
            changed = { ...changed, set_aside: body.set_aside };
          }
          const editing =
            body.prompt !== undefined ||
            body.answer !== undefined ||
            body.text !== undefined;
          if (editing) {
            if (component.kind !== 'question') {
              throw badRequest(
                'scripture cards stay word-perfect; only questions are edited',
              );
            }
            const prompt =
              body.prompt === undefined ? changed.prompt : body.prompt;
            const answer =
              body.answer === undefined
                ? body.text === undefined
                  ? changed.answer
                  : body.text
                : body.answer;
            if (typeof prompt !== 'string' || !prompt.trim()) {
              throw badRequest('the question prompt cannot be empty');
            }
            assertNoteHeadingLines({ prompt });
            if (typeof answer !== 'string' || !answer.trim()) {
              throw badRequest('the question answer cannot be empty');
            }
            changed = {
              ...changed,
              prompt: prompt.trim(),
              answer: answer.trim(),
              text: answer.trim(),
              edited: true,
            };
          }
          if (changed === component) throw badRequest('say what should change');
          const components = [...previous.components];
          components[index] = changed;
          next = { ...previous, components };
          action = editing ? 'edit' : body.set_aside ? 'set-aside' : 'restore';
        } else if (typeof body.user_id === 'string') {
          if (typeof body.checked !== 'boolean') {
            throw badRequest('checked must be true or false');
          }
          const learnerIndex = previous.learners.findIndex(
            (learner) => learner.id === body.user_id,
          );
          if (learnerIndex < 0) throw notFound('no such learner in this draft');
          const deck = deckBySlug(ctx.db, 'family-verses');
          if (!isDeckMember(ctx.db, deck.id, body.user_id)) {
            throw badRequest(
              'that learner is not studying the family verse deck yet',
            );
          }
          const learners = [...previous.learners];
          learners[learnerIndex] = {
            ...learners[learnerIndex]!,
            member: true,
            checked: body.checked,
          };
          next = { ...previous, learners };
          action = 'learner';
        } else {
          throw badRequest('say what should change');
        }

        let saved: DraftRow;
        try {
          saved = saveDraftPayload(ctx.db, row, next);
        } catch (error) {
          if (action === 'illustrate') {
            discardUnreferencedMediaRow(
              ctx.db,
              next.illustration_media_id,
            );
          }
          throw error;
        }
        if (
          previous.illustration_media_id !== next.illustration_media_id
        ) {
          discardUnreferencedMediaRow(
            ctx.db,
            previous.illustration_media_id,
          );
        }
        audit(
          ctx.db,
          ctx.actor,
          `scriptorium.illuminator.${action}`,
          row.id,
          action === 'learner'
            ? { user: body.user_id, checked: body.checked }
            : action === 'edit' ||
                action === 'set-aside' ||
                action === 'restore'
              ? { component: body.component_id }
              : {},
        );
        return draftResponse(saved);
      },
    },
    {
      method: 'POST',
      path: '/draft/:id/approve',
      scope: 'scriptorium:write',
      admin: true,
      handler: async (ctx) => {
        const row = draftById(ctx.db, ctx.params.id!);
        if (row.status !== 'draft') throw conflict('that draft is already approved');
        const payload = parseDraftPayload(row);
        const passage = draftPassage(row);
        assertDraftInventory(payload, passage);
        const deck = deckBySlug(ctx.db, 'family-verses');
        const body = await ctx.body<{ user_ids?: unknown }>();
        if (
          !Array.isArray(body?.user_ids) ||
          !body.user_ids.length ||
          !body.user_ids.every(
            (id): id is string => typeof id === 'string' && id.length > 0,
          ) ||
          new Set(body.user_ids).size !== body.user_ids.length
        ) {
          throw badRequest('user_ids must name at least one learner once');
        }
        const selectedIds = new Set(body.user_ids);
        const currentMembers = learnersFor(ctx.db, deck.id).filter(
          (learner) => learner.member,
        );
        const memberIds = new Set(
          currentMembers.map((learner) => learner.id),
        );
        if (body.user_ids.some((id) => !memberIds.has(id))) {
          throw badRequest(
            'every selected learner must already study the family verse deck',
          );
        }
        const checked = currentMembers.filter((learner) =>
          selectedIds.has(learner.id),
        );
        const activeQuestions = payload.components.filter(
          (component) =>
            component.kind === 'question' && !component.set_aside,
        );
        const verseComponents = payload.components.filter(
          (component) => component.kind !== 'question',
        );
        const activeVerse = verseComponents.filter(
          (component) => !component.set_aside,
        );
        if (!activeVerse.length && !activeQuestions.length) {
          throw badRequest('set at least one card back on the desk before approving');
        }
        for (const question of activeQuestions) {
          if (!question.prompt.trim() || !question.answer.trim()) {
            throw badRequest('a question is missing its prompt or answer');
          }
        }
        if (
          new Set(
            activeQuestions.map((question) =>
              question.prompt.trim().replace(/\s+/g, ' ').toLowerCase(),
            ),
          ).size !== activeQuestions.length
        ) {
          throw badRequest('question prompts must be unique');
        }

        const result = ctx.db.transaction(() => {
          const existing = findExistingPassage(ctx.db, passage);
          if (existing) {
            throw conflict(
              `that passage already exists as ${existing.reference || passage.canonical}`,
            );
          }
          const timestamp = now();
          const claimed = ctx.db
            .query(
              `UPDATE draft_sets
                  SET status = 'approved', updated_at = ?
                WHERE id = ? AND status = 'draft'`,
            )
            .run(timestamp, row.id).changes;
          if (claimed !== 1) throw conflict('that draft is already approved');

          // 2026-09-06: a note's `created_by` names a person; an agent records
          // the person it is bound to, not nobody.
          const createdBy = actorPerson(ctx.actor);
          let nextSort =
            ctx.db
              .query<{ n: number }, [string]>(
                'SELECT COALESCE(MAX(sort), -1) + 1 AS n FROM notes WHERE deck_id = ?',
              )
              .get(deck.id)?.n ?? 0;
          const noteIds: string[] = [];

          if (activeVerse.length) {
            const illuminationActive = activeVerse.some(
              (component) => component.template === 'illum',
            );
            const generated = generateVerseNote(
              passage,
              illuminationActive &&
                payload.illustration_media_id !== null,
            );
            const omitted = verseComponents
              .filter(
                (component) =>
                  component.set_aside && component.template !== 'illum',
              )
              .map((component) => component.template);
            const extras: VerseExtras = {
              ...generated.extras,
              ...(omitted.length ? { omit: omitted } : {}),
            };
            if (!parseVerseExtras(extras, passage, generated.masks.length)) {
              throw conflict('the approved card selection is invalid');
            }
            const media: NoteMedia | null =
              illuminationActive && payload.illustration_media_id
                ? {
                    front: {
                      image: payload.illustration_media_id,
                    },
                  }
                : null;
            const id = saveNote(
              ctx.db,
              deck.id,
              {
                kind: 'verse',
                reference: passage.canonical,
                text: generated.text,
                media,
                source: `illuminator:${row.id}`,
                sort: nextSort++,
              },
              {
                createdBy,
                prepared: { masks: generated.masks, extras },
              },
            );
            noteIds.push(id);
          }

          for (const question of activeQuestions) {
            noteIds.push(
              saveNote(
                ctx.db,
                deck.id,
                {
                  kind: 'basic',
                  reference: passage.canonical,
                  prompt: question.prompt,
                  text: question.answer,
                  source: `illuminator:${row.id}`,
                  sort: nextSort++,
                },
                { createdBy },
              ),
            );
          }

          const cardIds = noteIds.flatMap((noteId) =>
            ctx.db
              .query<{ id: string }, [string]>(
                'SELECT id FROM cards WHERE note_id = ? ORDER BY ord',
              )
              .all(noteId)
              .map((card) => card.id),
          );
          // A verse's rungs get NO per-card schedule since tracked issue — its one
          // schedule is the ladder written below. The cards themselves are of
          // course still made; they are what each rung renders.
          const scheduledCardIds = noteIds.flatMap((noteId) =>
            ctx.db
              .query<{ id: string }, [string]>(
                `SELECT c.id FROM cards c JOIN notes n ON n.id = c.note_id
                  WHERE c.note_id = ? AND n.kind <> 'verse' ORDER BY c.ord`,
              )
              .all(noteId)
              .map((card) => card.id),
          );
          // The VERSE the desk just prepared, which is what "unchecked" is
          // really about: a child nobody ticked must not find a new passage in
          // her queue tomorrow morning. Since tracked issue that is one row on the
          // verse rather than a suspended flag on each of its nine rungs, and
          // writing only the card rows left the ladder wide open.
          const verseNoteIds = noteIds.filter(
            (noteId) =>
              ctx.db
                .query<{ kind: string }, [string]>(
                  'SELECT kind FROM notes WHERE id = ?',
                )
                .get(noteId)?.kind === 'verse',
          );
          const blank = emptyState('', '', new Date(timestamp));
          for (const learner of currentMembers) {
            if (!usesOldScheduler(ctx.db, learner.id)) continue;
            const suspended = selectedIds.has(learner.id) ? 0 : 1;
            for (const cardId of scheduledCardIds) {
              ctx.db
                .query(
                  `INSERT INTO review_state
                     (card_id, user_id, due, suspended)
                   VALUES (?, ?, ?, ?)`,
                )
                .run(cardId, learner.id, timestamp, suspended);
            }
            for (const noteId of verseNoteIds) {
              ctx.db
                .query(
                  `INSERT INTO verse_state (note_id, user_id, due, suspended)
                   VALUES (?, ?, ?, ?)
                   ON CONFLICT(note_id, user_id) DO UPDATE SET
                     suspended = excluded.suspended`,
                )
                .run(noteId, learner.id, blank.due, suspended);
            }
          }
          audit(
            ctx.db,
            ctx.actor,
            'scriptorium.illuminator.approve',
            row.id,
            {
              reference: passage.canonical,
              notes: noteIds.length,
              cards: cardIds.length,
              learners: checked.map((learner) => learner.id),
            },
          );
          return {
            id: row.id,
            status: 'approved' as const,
            notes: noteIds,
            cards: cardIds.length,
            learners: checked.map((learner) => learner.id),
          };
        })();
        return result;
      },
    },
    {
      method: 'DELETE',
      path: '/draft/:id',
      scope: 'scriptorium:write',
      admin: true,
      handler: (ctx) => {
        const row = draftById(ctx.db, ctx.params.id!);
        if (row.status !== 'draft') {
          throw conflict('an approved draft is part of the record');
        }
        const mediaId = parseDraftPayload(row).illustration_media_id;
        ctx.db.query('DELETE FROM draft_sets WHERE id = ?').run(row.id);
        discardUnreferencedMediaRow(ctx.db, mediaId);
        audit(ctx.db, ctx.actor, 'scriptorium.illuminator.delete', row.id, {
          reference: row.reference,
        });
        return { ok: true };
      },
    },
    {
      method: 'GET',
      path: '/queue',
      scope: 'scriptorium:read',
      handler: (ctx) => {
        const user = targetUser(ctx);
        const limit = Math.min(Number(ctx.url.searchParams.get('limit') ?? 40), 200);
        const deckId = ctx.url.searchParams.get('deck')?.trim() || undefined;
        // `day` rides along so the screen can say what is happening — how much
        // is waiting behind the ceiling, how much was held back so a passage is
        // not read to you and then tested on. Silence about either reads as a
        // bug in the count.
        return { user, ...getQueueDetail(ctx.db, user, limit, new Date(), deckId) };
      },
    },
    {
      method: 'GET',
      path: '/guided/current',
      scope: 'scriptorium:read',
      handler: (ctx) => {
        const user = targetUser(ctx);
        const result = guidedCurrent(ctx.db, user, ctx.url.searchParams.get('deck')?.trim() || undefined);
        return json(result.body, { status: result.status });
      },
    },
    {
      method: 'POST',
      path: '/guided/start',
      scope: 'scriptorium:write',
      handler: (ctx) => {
        const user = targetUser(ctx);
        return ctx.db.transaction(() => {
          const result = guidedStart(ctx.db, user, ctx.url.searchParams.get('deck')?.trim() || undefined);
          if (result.changed) {
            audit(ctx.db, ctx.actor, 'scriptorium.guided.start', result.body.task?.passageId ?? null, { user });
          }
          return json(result.body, { status: result.status });
        }).immediate();
      },
    },
    {
      method: 'POST',
      path: '/guided/continue',
      scope: 'scriptorium:write',
      handler: async (ctx) => {
        const user = targetUser(ctx);
        const body = await ctx.body<{ revision?: unknown }>();
        return ctx.db.transaction(() => {
          const result = guidedContinue(ctx.db, user, body?.revision, ctx.url.searchParams.get('deck')?.trim() || undefined);
          if (result.changed) {
            audit(ctx.db, ctx.actor, 'scriptorium.guided.continue', result.body.task?.passageId ?? null, { user });
          }
          return json(result.body, { status: result.status });
        }).immediate();
      },
    },
    {
      method: 'POST',
      path: '/guided/reveal',
      scope: 'scriptorium:write',
      handler: async (ctx) => {
        const user = targetUser(ctx);
        const body = await ctx.body<{ revision?: unknown }>();
        return ctx.db.transaction(() => {
          const result = guidedReveal(ctx.db, user, body?.revision, ctx.url.searchParams.get('deck')?.trim() || undefined);
          if (result.changed) {
            audit(ctx.db, ctx.actor, 'scriptorium.guided.reveal', result.body.task?.passageId ?? null, { user });
          }
          return json(result.body, { status: result.status });
        }).immediate();
      },
    },
    {
      method: 'POST',
      path: '/guided/answer',
      scope: 'scriptorium:write',
      handler: async (ctx) => {
        const user = targetUser(ctx);
        const body = await ctx.body<{ revision?: unknown; key?: unknown; outcome?: unknown }>();
        return ctx.db.transaction(() => {
          const result = guidedAnswer(ctx.db, user, body ?? {}, ctx.url.searchParams.get('deck')?.trim() || undefined);
          if (result.changed) {
            if (result.status === 409) audit(ctx.db, ctx.actor, 'scriptorium.guided.stale', null, { user });
            else audit(ctx.db, ctx.actor, 'scriptorium.guided.answer', result.body.task?.passageId ?? null, {
              user,
              event: result.body.eventId,
            });
          }
          return json(result.body, { status: result.status });
        }).immediate();
      },
    },
    {
      method: 'POST',
      path: '/guided/finish',
      scope: 'scriptorium:write',
      handler: (ctx) => {
        const user = targetUser(ctx);
        return ctx.db.transaction(() => {
          const result = guidedFinish(ctx.db, user);
          if (result.changed) {
            audit(ctx.db, ctx.actor, 'scriptorium.guided.finish', null, { user });
          }
          return json(result.body, { status: result.status });
        }).immediate();
      },
    },
    {
      method: 'POST',
      path: '/review',
      scope: 'scriptorium:write',
      handler: async (ctx) => {
        const body = await ctx.body<{
          card_id?: string;
          note_id?: string;
          rating: number;
          duration_ms?: number;
        }>();
        const user = targetUser(ctx);

        // TWO SHAPES, and which one you send says which scheduler answers. A
        // verse is answered by NOTE — the server already knows which rung it
        // served, and a rung chosen by the caller is a rung a stale tab can
        // rewind. A card is answered by id exactly as it always was.
        if (body?.note_id) {
          if (prefsFor(ctx.db, user).guided_learning) {
            throw new HttpError(409, 'use the guided task to answer a verse', 'guided_required');
          }
          if (body.card_id) {
            throw badRequest('send a card_id or a note_id, not both');
          }
          const out = gradeVerse(
            ctx.db,
            user,
            body.note_id,
            body.rating,
            body.duration_ms ?? null,
          );
          audit(ctx.db, ctx.actor, 'scriptorium.review', body.note_id, {
            user,
            rating: body.rating,
            level: out.level,
          });
          return { ...out, remaining: dueCount(ctx.db, user) };
        }

        if (!body?.card_id) throw badRequest('card_id or note_id is required');
        if (!GRADES.includes(body.rating as Grade)) throw badRequest('rating must be 1–4');
        const out = gradeCard(
          ctx.db,
          user,
          body.card_id,
          body.rating as Grade,
          body.duration_ms ?? null,
        );
        audit(ctx.db, ctx.actor, 'scriptorium.review', body.card_id, {
          user,
          rating: body.rating,
        });
        return { ...out, remaining: dueCount(ctx.db, user) };
      },
    },
    {
      // A seven-year-old will hit the wrong button, and until now that was
      // permanent. Undo is hers, not an admin tool — she is the one who
      // misclicked.
      method: 'POST',
      path: '/undo',
      scope: 'scriptorium:write',
      handler: (ctx) => {
        const user = targetUser(ctx);
        const undone = undoLast(ctx.db, user);
        if (undone) audit(ctx.db, ctx.actor, 'scriptorium.undo', undone.card_id || undone.note_id, { user });
        return { undone, remaining: dueCount(ctx.db, user) };
      },
    },
    {
      method: 'POST',
      path: '/cards/:id/act',
      scope: 'scriptorium:write',
      handler: async (ctx) => {
        const b = await ctx.body<{ action: CardAction; days?: number }>();
        const allowed: CardAction[] = ['suspend', 'unsuspend', 'bury', 'due', 'forget', 'unleech'];
        if (!b?.action || !allowed.includes(b.action)) {
          throw badRequest(`action must be one of ${allowed.join(', ')}`);
        }
        const user = targetUser(ctx);
        const out = actOnCard(ctx.db, user, ctx.params.id!, b.action, String(b.days ?? 0));
        audit(ctx.db, ctx.actor, `scriptorium.card.${b.action}`, ctx.params.id!, { user });
        return { ...out, remaining: dueCount(ctx.db, user) };
      },
    },
    {
      // The verse twin of `/cards/:id/act`. Parking, burying, postponing and
      // starting over all happen to the VERSE now, because that is what holds
      // the schedule — see `verse-queue.ts` § actOnVerse.
      method: 'POST',
      path: '/verses/:noteId/act',
      scope: 'scriptorium:write',
      handler: async (ctx) => {
        const b = await ctx.body<{ action: VerseAction; days?: number }>();
        if (!b?.action || !VERSE_ACTIONS.includes(b.action)) {
          throw badRequest(`action must be one of ${VERSE_ACTIONS.join(', ')}`);
        }
        const user = targetUser(ctx);
        const out = actOnVerse(ctx.db, user, ctx.params.noteId!, b.action, String(b.days ?? 0));
        audit(ctx.db, ctx.actor, `scriptorium.verse.${b.action}`, ctx.params.noteId!, { user });
        return { ...out, remaining: dueCount(ctx.db, user) };
      },
    },
    {
      method: 'GET',
      path: '/prefs',
      scope: 'scriptorium:read',
      handler: (ctx) => {
        const prefs = prefsFor(ctx.db, targetUser(ctx));
        // Existing consumers pin this response's exact shape. Guided clients
        // request the additive fields explicitly, including default-off users.
        if (ctx.url.searchParams.get('guided') === '1') return prefs;
        const { guided_learning, guided_minutes, ...legacy } = prefs;
        return legacy;
      },
    },
    {
      method: 'PATCH',
      path: '/prefs',
      scope: 'scriptorium:write',
      handler: async (ctx) => {
        const b = await ctx.body<{
          desired_retention?: number;
          new_per_day?: number;
          new_verses_per_day?: number;
          guided_learning?: boolean;
          guided_minutes?: number;
          max_reviews_per_day?: number;
          easy_days?: DayLoad[];
          leech_threshold?: number;
          gate_days?: number;
          params_id?: string | null;
        }>();
        const user = targetUser(ctx);
        // A child may set her own dials; only a grown-up may point somebody at
        // a fitted parameter set or move the gate, because those are not
        // preferences.
        //
        // 2026-09-06: both halves asked the question wrongly, in opposite
        // directions. `params_id` ended its condition with `kind === 'user'`,
        // so EVERY agent — a child's included — walked straight past it, while
        // `gate_days` leaned on `isAdmin`, which is false for every agent, so
        // even a Keeper's own agent was refused. One question now, asked the
        // same way both times, read live: is a grown-up behind this request?
        const grownUp =
          ctx.actor.kind === 'user' ? isAdmin(ctx.actor) : boundIsKeeper(ctx);
        if (b?.params_id !== undefined && !grownUp) {
          throw forbidden('a grown-up chooses the parameters');
        }
        if (b?.gate_days !== undefined && !grownUp) {
          throw forbidden('a grown-up chooses when the next level is ready');
        }
        // How many NEW VERSES a day is a grown-up's choice for the same reason
        // the gate is: it is not a comfort setting, it is how much scripture a
        // child is handed, and the honest answer for Leo (two) is not the
        // one Leo would pick at nine o'clock on a Saturday. `new_per_day`
        // stays hers — it rations CARDS inside work she already has.
        if (b?.new_verses_per_day !== undefined && !grownUp) {
          throw forbidden('a grown-up chooses how many new verses a day');
        }
        if ((b?.guided_learning !== undefined || b?.guided_minutes !== undefined) && !grownUp) {
          throw forbidden('a grown-up chooses guided learning and its minutes');
        }
        if (b?.guided_learning !== undefined && typeof b.guided_learning !== 'boolean') {
          throw badRequest('guided_learning must be true or false');
        }
        if (b?.guided_minutes !== undefined &&
          (typeof b.guided_minutes !== 'number' || !Number.isFinite(b.guided_minutes))) {
          throw badRequest('guided_minutes must be a number');
        }
        const next = setPrefs(ctx.db, user, b ?? {});
        audit(ctx.db, ctx.actor, 'scriptorium.prefs', user, b ?? {});
        if (ctx.url.searchParams.get('guided') === '1' ||
          b?.guided_learning !== undefined || b?.guided_minutes !== undefined) {
          return next;
        }
        const { guided_learning, guided_minutes, ...legacy } = next;
        return legacy;
      },
    },
    {
      method: 'GET',
      path: '/stats',
      scope: 'scriptorium:read',
      handler: (ctx) => statsFor(ctx.db, targetUser(ctx)),
    },
    {
      // Everyone's stuck cards, for the grown-ups. Not a leaderboard — the
      // point is that a parent finds out before Nora gives up.
      method: 'GET',
      path: '/stuck',
      scope: 'scriptorium:read',
      handler: (ctx) => {
        targetUser(ctx);
        const asked = ctx.url.searchParams.get('user');
        const all = familyWide(ctx);
        return {
          stuck: stuckCards(ctx.db, new Date(), all && !asked ? undefined : targetUser(ctx))
            .filter(row => usesOldScheduler(ctx.db, row.user_id))
            .map(row => ({ ...row, person: nameFor(ctx.db, row.user_id, row.person, actorPerson(ctx.actor)) })),
        };
      },
    },
    {
      method: 'GET',
      path: '/ladder',
      scope: 'scriptorium:read',
      handler: (ctx) => {
        targetUser(ctx);
        const asked = ctx.url.searchParams.get('user');
        const all = familyWide(ctx);
        const users = all && !asked
          ? ctx.db
              .query<{ id: string }, []>(
                `SELECT u.id FROM users u
                  WHERE u.role <> 'guest'
                    AND EXISTS (
                    SELECT 1 FROM deck_members dm WHERE dm.user_id = u.id
                  )
                  ORDER BY u.sort, u.name`,
              )
              .all()
              .map((row) => row.id)
          : [targetUser(ctx)];
        return { ladder: users.filter(user => usesOldScheduler(ctx.db, user)).flatMap((user) => ladderFor(ctx.db, user)) };
      },
    },
    // ── the shelf: every deck, visible to everyone, with my own opt-in ──
    {
      method: 'GET',
      path: '/decks',
      scope: 'scriptorium:read',
      handler: (ctx) => {
        // ISC-534 — the EIGHTH face-value site, missed by the ISC-532 sweep
        // because it does not go through `targetUser`. `me` feeds the per-deck
        // `studying` flag, so a child-bound token could enumerate ANY person's
        // shelf membership — something no person lane can ask for at all.
        const me =
          ctx.actor.kind === 'user'
            ? ctx.actor.user.id
            : agentPerson(ctx.db, ctx.actor, ctx.url.searchParams.get('user'));
        return ctx.db
          .query<DeckRow & {
            created_by: string | null; learn_in_order: number;
            notes: number; members: number; studying: number;
          }, [string]>(
            `SELECT d.id, d.slug, d.name, d.description, d.created_by, d.learn_in_order,
                    (SELECT COUNT(*) FROM notes n WHERE n.deck_id = d.id) AS notes,
                    (SELECT COUNT(*) FROM deck_members m WHERE m.deck_id = d.id) AS members,
                    EXISTS (SELECT 1 FROM deck_members m WHERE m.deck_id = d.id AND m.user_id = ?1) AS studying
               FROM decks d ORDER BY d.name`,
          )
          .all(me)
          .map((deck) => ({
            ...deck,
            created_by: maskGuest(ctx.db, { id: deck.created_by, name: null }, actorPerson(ctx.actor)).id,
            learn_in_order: !!deck.learn_in_order,
          }));
      },
    },
    {
      method: 'PATCH',
      path: '/decks/:slug',
      scope: 'scriptorium:write',
      admin: true,
      handler: async (ctx) => {
        const body = await ctx.body<{ learn_in_order?: unknown }>();
        if (typeof body?.learn_in_order !== 'boolean') {
          throw badRequest('learn_in_order must be true or false');
        }
        const deck = deckBySlug(ctx.db, ctx.params.slug!);
        ctx.db.query('UPDATE decks SET learn_in_order = ? WHERE id = ?')
          .run(Number(body.learn_in_order), deck.id);
        audit(ctx.db, ctx.actor, 'scriptorium.deck.update', deck.id, { learn_in_order: body.learn_in_order });
        return { ...deck, learn_in_order: body.learn_in_order };
      },
    },
    {
      // No admin gate: one shared pool, anybody makes a deck. (ISC-69/79)
      method: 'POST',
      path: '/decks',
      scope: 'scriptorium:write',
      handler: async (ctx) => {
        const b = await ctx.body<{ name: string; description?: string }>();
        if (!b?.name?.trim()) throw badRequest('a deck needs a name');
        // 2026-09-06: an agent makes the deck AS its bound person, so the deck
        // has an owner and that person is studying it — the person lane's promise.
        const me = actorPerson(ctx.actor);
        const id = createDeck(ctx.db, b.name.trim(), b.description ?? '', me);
        // Whoever made it is studying it — nobody creates a deck they did not
        // want, and an empty shelf on your own new deck reads as a bug.
        if (me) {
          addMember(ctx.db, id, me);
          ensureStates(ctx.db, me);
        }
        audit(ctx.db, ctx.actor, 'scriptorium.deck.create', id, { name: b.name });
        return { id, slug: ctx.db.query<{ slug: string }, [string]>('SELECT slug FROM decks WHERE id = ?').get(id)!.slug };
      },
    },
    {
      method: 'POST',
      path: '/decks/:slug/study',
      scope: 'scriptorium:write',
      handler: async (ctx) => {
        const deck = deckBySlug(ctx.db, ctx.params.slug!);
        const b = await ctx.body<{ studying: boolean }>();
        const who = targetUser(ctx);
        if (b?.studying === false) {
          // State is kept, not deleted — opting back in resumes your schedule
          // rather than starting you over.
          removeMember(ctx.db, deck.id, who);
        } else {
          addMember(ctx.db, deck.id, who);
          ensureStates(ctx.db, who);
        }
        audit(ctx.db, ctx.actor, 'scriptorium.deck.study', deck.id, { user: who, studying: b?.studying !== false });
        return { ok: true, studying: b?.studying !== false, due: dueCount(ctx.db, who) };
      },
    },

    // ── the browser: list, search, author, edit, delete ──
    {
      method: 'GET',
      path: '/decks/:slug/notes',
      scope: 'scriptorium:read',
      handler: (ctx) => {
        const deck = deckBySlug(ctx.db, ctx.params.slug!);
        const q = (ctx.url.searchParams.get('q') ?? '').trim();
        const like = `%${q}%`;
        const rows = q
          ? ctx.db
              .query<NoteRow & { created_by: string | null }, [string, string, string, string, string]>(
                `SELECT * FROM notes WHERE deck_id = ?
                   AND (text LIKE ? OR prompt LIKE ? OR reference LIKE ? OR tags LIKE ?)
                 ORDER BY sort, id LIMIT 500`,
              )
              .all(deck.id, like, like, like, like)
          : ctx.db
              .query<NoteRow & { created_by: string | null }, [string]>('SELECT * FROM notes WHERE deck_id = ? ORDER BY sort, id LIMIT 500')
              .all(deck.id);
        return {
          deck: { id: deck.id, slug: deck.slug, name: deck.name, description: deck.description },
          notes: rows.map((n) => ({
            ...n,
            created_by: maskGuest(ctx.db, { id: n.created_by, name: null }, actorPerson(ctx.actor)).id,
            cards: templatesFor(n).length,
          })),
          can_change: canChangeNotes(ctx.actor, ctx.db),
          can_delete_verse: anyoneInAnki(ctx.db) ? isAnkiOwner(ctx.db, ctx.actor) : canChangeNotes(ctx.actor, ctx.db),
          delete_everywhere: anyoneInAnki(ctx.db),
        };
      },
    },
    {
      method: 'POST',
      path: '/preview',
      scope: 'scriptorium:read',
      handler: async (ctx) => {
        const note = previewNote(await ctx.body<PreviewNoteInput>());
        return templatesFor(note).map((template) => renderCard(note, template));
      },
    },
    {
      method: 'POST',
      path: '/decks/:slug/notes',
      scope: 'scriptorium:write',
      handler: async (ctx) => {
        const deck = deckBySlug(ctx.db, ctx.params.slug!);
        const b = await ctx.body<NoteInput>();
        const input = validateNote(b);
        const me = actorPerson(ctx.actor); // 2026-09-06: the person, not a null.
        const next =
          (ctx.db
            .query<{ m: number }, [string]>('SELECT COALESCE(MAX(sort), -1) + 1 AS m FROM notes WHERE deck_id = ?')
            .get(deck.id)?.m ?? 0);
        const id = saveNote(ctx.db, deck.id, { ...input, sort: input.sort ?? next }, { createdBy: me });
        audit(ctx.db, ctx.actor, 'scriptorium.note.create', id, { deck: deck.slug, kind: input.kind });
        return { id, cards: templatesFor({ ...input, masks: null }).length };
      },
    },
    {
      method: 'PATCH',
      path: '/notes/:id',
      scope: 'scriptorium:write',
      handler: async (ctx) => {
        if (!canChangeNotes(ctx.actor, ctx.db)) throw forbidden('only a parent can edit a card');
        const note = noteById(ctx.db, ctx.params.id!);
        const b = await ctx.body<Partial<NoteInput>>();
        // Merge onto what exists, then re-derive the cards. Fields left out are
        // left alone; the reconcile keeps everybody's history on cards that
        // survive the edit. (ISC-76)
        const merged = validateNote({
          kind: (b.kind ?? note.kind) as NoteKind,
          text: b.text ?? note.text,
          prompt: b.prompt !== undefined ? b.prompt : note.prompt,
          reference: b.reference !== undefined ? b.reference : note.reference,
          tags: b.tags !== undefined ? b.tags : note.tags,
          media: b.media !== undefined ? b.media : safeMedia(note.media),
          sort: note.sort,
        });
        saveNote(ctx.db, note.deck_id, merged, { id: note.id });
        audit(ctx.db, ctx.actor, 'scriptorium.note.edit', note.id, { kind: merged.kind });
        // One edit; every member sees it, because the note is shared. (ISC-53)
        return { id: note.id, cards: templatesFor({ ...merged, masks: null }).length };
      },
    },
    {
      method: 'DELETE',
      path: '/notes/:id',
      scope: 'scriptorium:write',
      handler: (ctx) => {
        if (!anyoneInAnki(ctx.db) && !canChangeNotes(ctx.actor, ctx.db)) throw forbidden('only a parent can delete a card');
        const note = noteById(ctx.db, ctx.params.id!);
        if (note.kind === 'verse' && anyoneInAnki(ctx.db)) {
          deleteAnkiVerse(ctx.db, ctx.actor, note.id);
          return { ok: true };
        }
        if (!canChangeNotes(ctx.actor, ctx.db)) throw forbidden('only a parent can delete a card');
        deleteNote(ctx.db, note.id);
        audit(ctx.db, ctx.actor, 'scriptorium.note.delete', note.id, { deck: note.deck_id });
        return { ok: true };
      },
    },
    {
      method: 'GET',
      path: '/notes/:id',
      scope: 'scriptorium:read',
      handler: (ctx) => {
        const note = noteById(ctx.db, ctx.params.id!);
        return { ...note, created_by: maskGuest(ctx.db, { id: note.created_by, name: null }, actorPerson(ctx.actor)).id };
      },
    },
    {
      // Kept for agents and admin scripts; the UI uses /study.
      method: 'POST',
      path: '/decks/:slug/members',
      scope: 'scriptorium:write',
      admin: true,
      handler: async (ctx) => {
        const deck = deckBySlug(ctx.db, ctx.params.slug!);
        const b = await ctx.body<{ user_id: string }>();
        addMember(ctx.db, deck.id, b.user_id);
        ensureStates(ctx.db, b.user_id);
        audit(ctx.db, ctx.actor, 'scriptorium.deck.member.add', deck.id, { user: b.user_id });
        return { ok: true };
      },
    },
    {
      method: 'GET',
      path: '/overview',
      scope: 'scriptorium:read',
      admin: true,
      preflight: ctx => { targetUser(ctx); },
      handler: (ctx) => {
        targetUser(ctx);
        if (!isAdmin(ctx.actor) && !boundIsKeeper(ctx)) throw forbidden('that one is for grown-ups');
        const at = new Date();
        return familyProgress(ctx.db, at, actorPerson(ctx.actor)).map((person) => {
          const stats = statsFor(ctx.db, person.id, at);
          const last = ctx.db
            .query<{ last_review: string | null }, [string]>(
              `SELECT MAX(reviewed_at) AS last_review
                 FROM reviews
                WHERE user_id = ? AND undone_at IS NULL`,
            )
            .get(person.id);
          return {
            ...person,
            leeches: stats.shelf.leech,
            retention: stats.retention,
            last_review: last?.last_review ?? null,
          };
        });
      },
    },
    {
      method: 'POST',
      path: '/bulk',
      scope: 'scriptorium:write',
      admin: true,
      handler: async (ctx) => {
        type BulkAction =
          | 'forget-deck'
          | 'forget-all'
          | 'unsuspend-all'
          | 'clear-leeches'
          | 'unbury-all';
        const allowed: BulkAction[] = [
          'forget-deck',
          'forget-all',
          'unsuspend-all',
          'clear-leeches',
          'unbury-all',
        ];
        const b = await ctx.body<{ user?: unknown; action?: unknown; deck?: unknown }>();
        if (typeof b?.user !== 'string' || !b.user.trim()) {
          throw badRequest('user is required');
        }
        if (b.deck !== undefined && typeof b.deck !== 'string') {
          throw badRequest('deck must be a string');
        }
        const user = b.user.trim();
        requireOldScheduler(ctx.db, user);
        if (!getUser(ctx.db, user)) throw notFound('no such person');
        if (typeof b.action !== 'string' || !allowed.includes(b.action as BulkAction)) {
          throw badRequest(`action must be one of ${allowed.join(', ')}`);
        }
        const action = b.action as BulkAction;
        let deckId: string | null = null;
        if (action === 'forget-deck') {
          const deck = b.deck?.trim();
          if (!deck) throw badRequest('deck is required for forget-deck');
          deckId = deckBySlug(ctx.db, deck).id;
        }

        const at = new Date();
        const acted = ctx.db.transaction(() => {
          // Verses answer the same five questions from their own table. The
          // Keeper's desk is a desk: "start Leo's verses over" has to mean
          // the verses, and since tracked issue a verse's state is not on its cards.
          ensureVerseStates(ctx.db, user, at);
          const verses = ctx.db
            .query<{ note_id: string }, [string, string | null]>(
              // Her SHELF: the decks she is actually on. A ladder left behind
              // on a deck she has stopped studying is not hers to reset, and
              // `actOnVerse` would refuse it anyway.
              `SELECT vs.note_id FROM verse_state vs
                 JOIN notes n ON n.id = vs.note_id
                 JOIN deck_members dm ON dm.deck_id = n.deck_id AND dm.user_id = ?1
                WHERE vs.user_id = ?1
                  AND (?2 IS NULL OR n.deck_id = ?2)
                  AND (${{
                'forget-deck': '1 = 1',
                'forget-all': '1 = 1',
                'unsuspend-all': 'vs.suspended = 1',
                'clear-leeches': 'vs.leech = 1',
                'unbury-all': 'vs.buried_on IS NOT NULL',
              }[action]})
                ORDER BY vs.note_id`,
            )
            .all(user, deckId);
          for (const verse of verses) {
            if (action === 'unbury-all') {
              ctx.db
                .query(
                  'UPDATE verse_state SET buried_on = NULL WHERE note_id = ? AND user_id = ?',
                )
                .run(verse.note_id, user);
            } else {
              actOnVerse(
                ctx.db,
                user,
                verse.note_id,
                action === 'unsuspend-all'
                  ? 'unsuspend'
                  : action === 'clear-leeches'
                    ? 'unleech'
                    : 'forget',
                undefined,
                at,
              );
            }
          }

          let cards: { card_id: string }[];
          switch (action) {
            case 'forget-deck':
              cards = ctx.db
                .query<{ card_id: string }, [string, string]>(
                  `SELECT rs.card_id
                     FROM review_state rs
                     JOIN cards c ON c.id = rs.card_id
                     JOIN notes n ON n.id = c.note_id
                    WHERE rs.user_id = ? AND n.deck_id = ?
                    ORDER BY rs.card_id`,
                )
                .all(user, deckId!);
              break;
            case 'forget-all':
              cards = ctx.db
                .query<{ card_id: string }, [string]>(
                  'SELECT card_id FROM review_state WHERE user_id = ? ORDER BY card_id',
                )
                .all(user);
              break;
            case 'unsuspend-all':
              cards = ctx.db
                .query<{ card_id: string }, [string]>(
                  `SELECT card_id FROM review_state
                    WHERE user_id = ? AND suspended = 1 ORDER BY card_id`,
                )
                .all(user);
              break;
            case 'clear-leeches':
              cards = ctx.db
                .query<{ card_id: string }, [string]>(
                  `SELECT card_id FROM review_state
                    WHERE user_id = ? AND leech = 1 ORDER BY card_id`,
                )
                .all(user);
              break;
            case 'unbury-all':
              cards = ctx.db
                .query<{ card_id: string }, [string]>(
                  `SELECT card_id FROM review_state
                    WHERE user_id = ? AND buried_on IS NOT NULL ORDER BY card_id`,
                )
                .all(user);
              break;
          }

          for (const card of cards) {
            if (action === 'unbury-all') {
              // Burying starts with a family day key; automatic sibling holds
              // append private causal metadata for exact undo. Lifting either
              // form only removes the hold — every other card state stays put.
              ctx.db
                .query(
                  'UPDATE review_state SET buried_on = NULL WHERE card_id = ? AND user_id = ?',
                )
                .run(card.card_id, user);
            } else {
              const cardAction: CardAction =
                action === 'unsuspend-all'
                  ? 'unsuspend'
                  : action === 'clear-leeches'
                    ? 'unleech'
                    : 'forget';
              actOnCard(ctx.db, user, card.card_id, cardAction, undefined, at);
            }
          }
          audit(ctx.db, ctx.actor, `scriptorium.bulk.${action}`, user, {
            user,
            cards: cards.length,
            verses: verses.length,
          });
          return cards.length + verses.length;
        })();
        ctx.db.query('UPDATE anki_publication SET revision=revision+1 WHERE id=1').run();
        return { acted };
      },
    },
    {
      method: 'GET',
      path: '/progress',
      scope: 'scriptorium:read',
      handler: (ctx) => { targetUser(ctx); return familyProgress(ctx.db, new Date(), actorPerson(ctx.actor)); },
    },
  ]),

  // After the switch the Today line is the new Remembrall's (ISC-18): the sum of her deck list
  // numbers, opening the deck list. Before it, exactly the old widget.
  widget: (ctx: ViewCtx) => studySwitched(ctx.db)
    ? { mode: 'study' as const, ...remembrallWaiting(ctx.db, ctx.userId, { now: ctx.today.getTime(), zone: familyZone() }), href: REMEMBRALL_HREF }
    : ankiMark(ctx.db, ctx.userId) !== 'off' ? ankiWidget(ctx.db, ctx.userId) : ({
    due: dueCount(ctx.db, ctx.userId, ctx.today),
    mastered: masteredCount(ctx.db, ctx.userId),
    studied_today: studiedToday(ctx.db, ctx.userId, ctx.today),
    decks: deckBreakdown(ctx.db, ctx.userId, ctx.today),
    // Distinct passages on this person's shelf — the denominator a human means
    // by "how many verses do I know", not the card count.
    verses:
      ctx.db
        .query<{ n: number }, [string]>(
          `SELECT COUNT(*) AS n FROM verse_state vs
             JOIN notes n ON n.id = vs.note_id AND n.kind = 'verse'
             JOIN deck_members dm ON dm.deck_id = n.deck_id AND dm.user_id = vs.user_id
            WHERE vs.user_id = ?`,
        )
        .get(ctx.userId)?.n ?? 0,
  }),

  panel: (ctx: ViewCtx) => {
    const weeklyQuote = quoteOfTheWeek(ctx.today);
    // After the switch the wall reads the new card store only (P10b): no old count, no Anki call.
    if (studySwitched(ctx.db)) return { people: studyPanel(ctx.db, ctx.today), verse: weeklyQuote ?? verseOfTheWeek(ctx.db, ctx.today) };
    const verse = weeklyQuote ?? verseOfTheWeek(ctx.db, ctx.today);
    const installed = ctx.db.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='anki_switch'").get();
    if (!installed || !ctx.db.query("SELECT 1 FROM anki_switch WHERE state <> 'off' LIMIT 1").get()) return { people: familyProgress(ctx.db, ctx.today, null), verse };
    return panelProgress(ctx.db, ctx.today).then(people => ({ people, verse }));
  },

  // One snapshot spans notes, guided before-images and the review ordinals.
  // The nightly backup reads a live WAL database while answers keep arriving.
  exportContent: (db, text) => db.transaction(() => exportScriptorium(db, text))(),
  restore: restoreScriptorium,

  // After the switch (P10b, ISC-101, ISC-86, ISC-109): no ladder derive, which would write the
  // frozen per-verse schedule, and no push to the October Anki; the record freeze is put back.
  start: (db: DB) => {
    installAnkiFreeze(db);
    if (studySwitched(db)) { installRecordFreeze(db); return; }
    migrateVerseLadders(db);
  },

  // The daily Remembrall task on her Tasks lists (tracked issue P9); nothing before the switch.
  dailyHabits: remembrallHabits,
};

/**
 * Turn months of card history into verse ladders — once, at the first boot
 * after tracked issue lands.
 *
 * In `start` rather than in the migration SQL, and the difference is the point:
 * SQL runs before any code that could prove the rebuild worked, and this is six
 * children's scripture history. `start` is called by the SERVER ENTRY POINT and
 * nowhere else, so a test, a drill, an export or a one-shot script never
 * silently rewrites a ladder.
 *
 * The original #84 guard is a question about the DATA:
 * are there per-card schedules on verse notes left to fold up. Nothing else
 * creates those and only the derivation removes them, so the answer flips
 * exactly once and stays flipped.
 *
 * It deliberately does NOT ask whether ladders exist. `bun run seed` is
 * documented idempotent and gets run on a checkout before the server is ever
 * started, and a restore does the same — both write `verse_state` rows through
 * `ensureVerseStates`. Asking "are there ladders yet" therefore saw rows and
 * skipped the derivation forever: every child back at level 0, the retired
 * twins unparked, and the old per-card schedules left behind as a second,
 * disagreeing shelf. Re-running is safe: the derivation is a fold over a log
 * that does not move, and it holds `suspended`, `buried_on` and the due date of
 * an unanswered verse.
 *
 * #86 adds a separate transactional replay checkpoint. It must also run on
 * databases whose per-card verse schedules were already retired: scrambles
 * insert real rungs, so historical prompt positions need translation once.
 */
export function migrateVerseLadders(db: DB): void {
  const cardSchedules = db
    .query<{ n: number }, []>(
      `SELECT COUNT(*) AS n FROM review_state rs
         JOIN cards c ON c.id = rs.card_id
         JOIN notes n ON n.id = c.note_id
        WHERE n.kind = 'verse' AND ${oldSchedulerSql(db, 'rs.user_id')}`,
    )
    .get()!.n;
  if (cardSchedules > 0) {
    const counts = deriveVerseStates(db);
    console.log(
      `[scriptorium] verse ladders derived from the review log: ` +
        `${counts.verses} verses × ${counts.members} people = ${counts.rows} rows, ` +
        `${counts.deletedReviewStates} card schedules retired`,
    );
  }
  if (migrateScrambleLadders(db)) {
    console.log('[scriptorium] scramble ladder coordinates replayed; existing schedules preserved');
  }
}

async function ankiWidget(db: DB, user: string) {
  if (ankiMark(db, user) === 'switching') return { mode: 'anki' as const, due: null, status: { state: 'switching' as const } };
  return { mode: 'anki' as const, due: null, status: { state: 'not_connected' as const } };
}
async function panelProgress(db: DB, at: Date) {
  const old = new Map(familyProgress(db, at, null).map(person => [person.id, person]));
  // guests: filtered by helper: the wall panel's family roster, named through namePeople for the bare wall
  const people = namePeople(db, db.query<{ id: string; name: string; glyph: string }, []>("SELECT id,name,glyph FROM users WHERE role <> 'guest' AND EXISTS (SELECT 1 FROM deck_members WHERE user_id=users.id) ORDER BY sort,name").all(), null);
  return Promise.all(people.map(async person => old.get(person.id) ?? { ...person, ...await ankiWidget(db, person.id) }));
}
/** Each learner's progress, named in this viewer's words (null: the bare wall). */
export function familyProgress(db: DB, at: Date, viewerId: string | null) {
  const users = namePeople(db, db
    .query<{ id: string; name: string; glyph: string }, []>(
      `SELECT u.id, u.name, u.glyph FROM users u
        WHERE u.role <> 'guest'
          AND EXISTS (SELECT 1 FROM deck_members m WHERE m.user_id = u.id)
        ORDER BY u.sort, u.name`,
    )
    .all(), viewerId);
  return users.filter(u => usesOldScheduler(db, u.id)).map((u) => ({
    id: u.id,
    name: u.name,
    glyph: u.glyph,
    due: dueCount(db, u.id, at),
    mastered: masteredCount(db, u.id),
    studied_today: studiedToday(db, u.id, at),
  }));
}

function studiedToday(db: DB, userId: string, at: Date) {
  const today = effort(db, userId, 1, at)[0];
  return {
    reviews: today?.reviews ?? 0,
    minutes: today?.minutes ?? 0,
  };
}

function deckBreakdown(db: DB, userId: string, at: Date) {
  return db
    .query<{ id: string; name: string }, [string]>(
      `SELECT d.id, d.name
         FROM decks d
         JOIN deck_members dm ON dm.deck_id = d.id
        WHERE dm.user_id = ?
        ORDER BY d.name`,
    )
    .all(userId)
    .map((deck) => {
      const plan = planDay(db, userId, at, deck.id);
      return {
        ...deck,
        due: plan.review,
        fresh: plan.fresh,
        ...(plan.guided ? { guided: plan.guided.workCount } : {}),
      };
    });
}

/** A stable pick that changes weekly, so the panel has one verse to sit under. */
export function verseOfTheWeek(db: DB, at = new Date()): { reference: string; text: string } | null {
  // After the switch the family's verses are the new Remembrall's live ones (P10b).
  if (studySwitched(db)) return studyVerseOfTheWeek(db, at);
  const notes = db
    .query<{ reference: string | null; text: string }, []>(
      `SELECT n.reference, n.text FROM notes n JOIN decks d ON d.id = n.deck_id
        WHERE n.kind = 'verse' AND d.learn_in_order = 0 ORDER BY n.sort, n.id`,
    )
    .all();
  // Prefer ordinary decks, but never leave the wall blank merely because a
  // Keeper put every verse deck in order.
  const candidates = notes.length ? notes : db
    .query<{ reference: string | null; text: string }, []>(
      `SELECT n.reference, n.text FROM notes n JOIN decks d ON d.id = n.deck_id
        WHERE n.kind = 'verse' ORDER BY n.sort, n.id`,
    )
    .all();
  if (candidates.length === 0) return null;
  const week = Math.floor(at.getTime() / (7 * 86_400_000));
  const pick = candidates[week % candidates.length]!;
  return { reference: pick.reference ?? '', text: pick.text };
}

/** What a person would recognise this card by, in a list. */
function headingFor(n: NoteRow): string {
  // Comprehension questions deliberately share their scripture reference so
  // smart bury groups the passage. Their prompt, not that shared reference, is
  // what distinguishes one question from the next in the human export.
  if (
    (n.kind === 'basic' || n.kind === 'basic_reversed') &&
    n.prompt
  ) {
    return n.prompt;
  }
  if (n.reference) return n.reference;
  if (n.prompt) return n.prompt;
  const plain = n.text.replace(/\{\{c\d+::(.*?)(?:::.*?)?\}\}/g, '$1');
  return plain.length > 70 ? `${plain.slice(0, 70)}…` : plain;
}

/**
 * The one machine-readable line in an otherwise human file.
 *
 * It exists so the export round-trips: the heading alone cannot say whether it
 * was a reference, a prompt, or just the first words of a cloze sentence.
 */
type ExportNote = NoteRow & { extras?: string | null };

function meta(n: ExportNote): string {
  const bits = [`kind:${n.kind}`];
  // A normalized empty field is distinct from an absent field. The display
  // heading falls back to body text, so metadata must retain that distinction.
  if (n.prompt === '') bits.push('empty-prompt:1');
  if (n.reference !== null && (n.kind !== 'verse' || n.reference === '')) {
    bits.push(
      `ref:${encodeMarkerText(n.reference) || '-'}`,
    );
  }
  if (n.tags) bits.push(`tags64:${encodeMarkerText(n.tags)}`);
  // Which picture or sound belongs to this card. The bytes were already in the
  // export and NOTHING pointed at them — ISC-73's test proved the file was
  // present and never asked whether a restored note could still find it, so a
  // restore returned every photo as an orphan. Last, and whitespace-free, so
  // the tags capture in front of it stays unambiguous.
  if (n.media) bits.push(`media:${n.media.replace(/\s+/g, '')}`);
  if (n.kind === 'verse' && n.masks !== null && n.masks !== undefined) {
    bits.push(`masks:${encodeMarkerText(n.masks) || '-'}`);
  }
  // Prepared Illuminator payloads are TEXT machine state, but they still ride
  // with their human-readable note. Base64url keeps arbitrary text out of the
  // HTML marker grammar while preserving it byte-for-byte through a restore.
  // A lone `-` represents the empty string; no valid non-empty base64url value
  // has that shape.
  if (n.extras !== null && n.extras !== undefined) {
    bits.push(`extras:${encodeMarkerText(n.extras) || '-'}`);
  }
  return `<!-- ${bits.join(' ')} -->\n\n`;
}

function exportScriptorium(db: DB, text = new TextNormalization()): ExportFile[] {
  const files: ExportFile[] = [];
  const deletedNotes = db.query('SELECT note_id,deleted_at FROM anki_deleted_notes ORDER BY note_id').all();
  if (deletedNotes.length) files.push({ path: 'scriptorium/anki-deleted-notes.json', content: JSON.stringify(deletedNotes, null, 2) + '\n' });
  const retiredCards = db.query('SELECT id,note_id,template,ord,created_at FROM cards WHERE ord < 0 ORDER BY id').all();
  if (retiredCards.length) files.push({ path: 'scriptorium/retired-cards.json', content: JSON.stringify(retiredCards, null, 2) + '\n' });
  const marks = db.query("SELECT u.name AS person, s.state, s.updated_at FROM anki_switch s JOIN users u ON u.id=s.user_id ORDER BY u.name").all();
  if (marks.length) files.push({ path: 'scriptorium/anki-switch.json', content: JSON.stringify(marks, null, 2) + '\n' });
  // Sidecar keys and their ordinals must use the same normalized fields as
  // markdown, including when two formerly different keys become equal.
  // ECMAScript trim whitespace, matching the Markdown reader and saveNote.
  const trimChars = 'char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)';
  const lineSql = (column: string) =>
    `trim(replace(replace(replace(replace(${column}, char(13), ' '), char(10), ' '), char(8232), ' '), char(8233), ' '), ${trimChars})`;
  const decks = db
    .query<DeckRow & { learn_in_order: number }, []>(
      'SELECT id, slug, name, description, learn_in_order FROM decks ORDER BY name',
    )
    .all();

  for (const deck of decks) {
    const notes = db
      .query<ExportNote, [string]>('SELECT * FROM notes WHERE deck_id = ? ORDER BY sort, id')
      .all(deck.id);
    // Same shape as data/family-verses.md, so the restore drill can read the
    // human file back rather than relying on a machine sidecar. (ISC-49/50)
    //
    // The heading is whatever a person would recognise the card by, and the
    // comment says which field it actually was — because a cloze note has no
    // reference and no prompt, and writing `## ` with nothing after it silently
    // dropped every authored card from the export. The drill caught that.
    const body = notes.map((n) => {
      n = { ...n,
        prompt: n.prompt === null ? null : text.line(n.prompt, `notes:${n.id}:prompt`).trim(),
        reference: n.reference === null ? null : text.line(n.reference, `notes:${n.id}:reference`).trim(),
      };
      // Cloze headings are display snippets of free text, not stored fields.
      // Keep them on one line; the escaped body carries every original byte.
      const heading = headingFor(n).replace(/[\r\n\u2028\u2029]/g, ' ');
      return `## ${heading}\n\n${meta(n)}${escapeExportText(n.text)}\n`;
    }).join('\n');
    files.push({
      path: `scriptorium/${deck.slug}.md`,
      content:
        `# ${text.line(deck.name, `decks:${deck.id}:name`)}\n\n${escapeExportText(deck.description ?? '')}\n\n<!-- esc:1 -->\n` +
        `<!-- kind:${notes[0]?.kind ?? 'verse'} deck-slug:${deck.slug}${deck.learn_in_order ? ' learn-in-order:1' : ''} -->\n\n${body}`,
    });
  }

  // Who studies which deck. A person's choice, not derived state: leaving a
  // deck keeps her schedules (`removeMember`), so a restore that rebuilt this
  // from schedules put her back on a deck she had left, and dropped anyone who
  // had joined a deck and not yet opened it. An absent file means "restore it
  // from the schedules", the old way (see below for when it is left out).
  // `deck` is the deck file's own name (`<slug>.md`); `person` is
  // written as people.md writes it. Ordered on those written values, so a
  // restored house exports this file byte for byte.
  const members = db
    .query<{ deck: string; user_id: string; name: string }, []>(
      `SELECT d.slug AS deck, u.id AS user_id, u.name
         FROM deck_members dm
         JOIN decks d ON d.id = dm.deck_id
         JOIN users u ON u.id = dm.user_id`,
    )
    .all()
    .map((row) => ({ deck: row.deck, person: text.line(row.name, `users:${row.user_id}:name`) }))
    .sort((a, b) => a.deck < b.deck ? -1 : a.deck > b.deck ? 1 : a.person < b.person ? -1 : a.person > b.person ? 1 : 0);
  // Written only when it says something the schedules do not. Without the file, a restore re-adds
  // each person on every deck she holds a schedule on (progress.json, verses.json): when that is
  // exactly today's membership, the file is left out, so an export from before this file restores
  // and exports again byte for byte. Any difference (she left a deck, or joined one she has not
  // opened) writes it, even as `[]`.
  const pairs = (rows: Array<{ deck_id: string; user_id: string }>) => new Set(rows.map((r) => `${r.deck_id}\u0000${r.user_id}`));
  const actual = pairs(db.query<{ deck_id: string; user_id: string }, []>('SELECT deck_id, user_id FROM deck_members').all());
  const implied = pairs(db.query<{ deck_id: string; user_id: string }, []>(
    `SELECT n.deck_id, rs.user_id FROM review_state rs
       JOIN users u ON u.id = rs.user_id JOIN cards c ON c.id = rs.card_id JOIN notes n ON n.id = c.note_id
     UNION
     SELECT n.deck_id, v.user_id FROM verse_state v
       JOIN users u ON u.id = v.user_id JOIN notes n ON n.id = v.note_id
      WHERE n.kind = 'verse'`,
  ).all());
  const sameAsSchedules = actual.size === implied.size && [...actual].every((p) => implied.has(p));
  if (!sameAsSchedules) {
    files.push({
      path: 'scriptorium/members.json',
      content: JSON.stringify(members, null, 2) + '\n',
    });
  }

  // COALESCE, because a 'basic' note keeps its text in `prompt` and leaves
  // `reference` NULL — exporting the bare column left catechism progress
  // with no key to match back on, and the restore drill lost 36 rows.
  // The key has to identify a note the same way the restore does: a cloze
  // note has NEITHER a reference NOR a prompt, so keying on those two alone
  // left its progress unmatchable and the drill two states short.
  // `note_ord` is the disambiguator (ISC-531). The key above is NOT unique:
  // the family's shelf holds 56 references that exist TWICE in one deck —
  // an Illuminator-prepared note carrying the fl:/scr: family, and a plain
  // verse note carrying the full cloze set. Both are real, both hold every
  // child's history, and keyed on the reference alone 1,920 progress rows
  // were indistinguishable on the way back in.
  //
  // The ordinal counts notes within one key in EXACTLY the order the deck's
  // markdown writes them (`ORDER BY sort, id`), so the restore can walk the
  // same sequence and land each row on the note that actually owns it.
  // Partitioned by key alone, not by deck, because progress.json carries no
  // deck — the restore can only match on what is written here.
  // Shared by schedules and the permanent review log: both name the same note.
  const keyedNotes = `WITH keyed AS (
         SELECT n.id AS note_id,
                CASE
                  WHEN n.kind IN ('basic', 'basic_reversed') THEN ${lineSql('n.prompt')}
                  ELSE COALESCE(${lineSql('n.reference')}, ${lineSql('n.prompt')}, substr(n.text, 1, 60))
                END AS mirror_key,
                ROW_NUMBER() OVER (
                  PARTITION BY CASE
                                 WHEN n.kind IN ('basic', 'basic_reversed') THEN ${lineSql('n.prompt')}
                                 ELSE COALESCE(${lineSql('n.reference')}, ${lineSql('n.prompt')}, substr(n.text, 1, 60))
                               END
                  ORDER BY n.deck_id, n.sort, n.id
                ) AS note_ord
           FROM notes n
       )`;
  files.push({
    path: 'scriptorium/guided.json',
    content: JSON.stringify(exportGuided(db, keyedNotes), null, 2) + '\n',
  });
  files.push({
    path: 'scriptorium/identities.json',
    content: JSON.stringify({ version: 1, notes: db.query(
      `${keyedNotes} SELECT note_id AS id, mirror_key AS reference, note_ord FROM keyed ORDER BY mirror_key, note_ord`,
    ).all(), reviews: db.query<{ id: number }, []>(
      'SELECT r.id FROM reviews r JOIN users u ON u.id = r.user_id ORDER BY r.reviewed_at, r.id',
    ).all().map((row, i) => ({ id: row.id, review_ord: i + 1 })) }, null, 2) + '\n',
  });
  // guests: household export, people are matched back by name on restore
  //
  // Ordered by what the file itself says, never by note position or id: a
  // restore renumbers every deck's positions from 0 and mints new ids, so an
  // order on those comes back different (#115). People go in people.md's
  // order (sort, name — the order a restore numbers them in), then each row by
  // its written identity: `reference` + `note_ord` name one note, and a note
  // has one card per template. That key is unique, so the order is total.
  const progress = db
    .query(
      `${keyedNotes}
       SELECT u.name AS person, k.mirror_key AS reference, k.note_ord,
              c.template, rs.due, rs.reps, rs.lapses, rs.suspended,
              rs.state, rs.stability, rs.difficulty, rs.scheduled_days, rs.last_review,
              rs.buried_on, rs.leech, rs.leech_at, rs.elapsed_days, rs.learning_steps
         FROM review_state rs
         JOIN users u ON u.id = rs.user_id
         JOIN cards c ON c.id = rs.card_id
         JOIN notes n ON n.id = c.note_id
         JOIN keyed k ON k.note_id = n.id
        ORDER BY u.sort, u.name, k.mirror_key, k.note_ord, c.template`,
    )
    .all();
  files.push({
    path: 'scriptorium/progress.json',
    content: JSON.stringify(progress, null, 2) + '\n',
  });

  // A person's dials are a human choice, not derived state — how often Maya
  // wants to remember and which days are light in this house are exactly the
  // sort of thing that should survive the app. The restore drill caught this
  // being missing: the schedule came back and the settings behind it did not.
  const settings = db
    .query<{ guided_learning: number; guided_minutes: number; guided_activated_at: string | null } & Record<string, unknown>, []>(
      `SELECT u.name AS person, p.desired_retention, p.new_per_day, p.max_reviews_per_day,
              p.easy_days, p.leech_threshold, p.gate_days, p.new_verses_per_day,
              p.guided_learning, p.guided_minutes, p.guided_activated_at
         FROM scheduler_prefs p JOIN users u ON u.id = p.user_id
        ORDER BY u.sort`,
    )
    .all()
    .map(({ guided_learning, guided_minutes, guided_activated_at, ...legacy }) =>
      guided_learning === 0 && guided_minutes === 10 && guided_activated_at === null
        ? legacy
        : { ...legacy, guided_learning, guided_minutes, guided_activated_at },
    );
  files.push({
    path: 'scriptorium/settings.json',
    content: JSON.stringify(settings, null, 2) + '\n',
  });

  // The full row, not a readable summary. `reviews` is the permanent record a
  // lost schedule is rebuilt from (ISC-81), so an export carrying only the
  // rating and the date would leave a restored history that cannot be replayed.
  // guests: household export, people are matched back by name on restore
  const reviews = db
    .query<{ orphan: number; card_id: string } & Record<string, unknown>, []>(
      `${keyedNotes}
       SELECT u.name AS person, k.mirror_key AS reference, k.note_ord,
              c.template, r.rating, r.reviewed_at,
              r.state_before, r.due_before, r.due_after, r.duration_ms,
              r.level_before, r.undone_at, r.guided_recall, c.id IS NULL AS orphan, r.card_id
         FROM reviews r
         JOIN users u ON u.id = r.user_id
         LEFT JOIN cards c ON c.id = r.card_id
         LEFT JOIN keyed k ON k.note_id = c.note_id
        ORDER BY r.reviewed_at, r.id`,
    )
    .all()
    // Retired cards have no recoverable note key. Keep their answer and id,
    // explicitly card-less; ordinary rows keep the existing shape + ordinal.
    .map(({ orphan, card_id, guided_recall, ...row }) => {
      const marked = guided_recall === 1 ? { ...row, guided_recall } : row;
      return orphan ? { ...marked, orphan: true, card_id: retiredCardId(card_id) } : marked;
    });
  files.push({
    path: 'scriptorium/reviews.json',
    content: JSON.stringify(reviews, null, 2) + '\n',
  });

  // The verse ladders. Same shape of promise as `progress.json` one level up:
  // the schedule is machine data, so it goes out as JSON, keyed the same way
  // (`note_ord` within a mirror key) so a restore can land each row on the note
  // that actually owns it even on the 56 references that exist twice.
  //
  // The session counters — `session_day`, `climbs`, `shows`, `pending` — are
  // deliberately NOT here. They mean "in this sitting", and a sitting does not
  // survive the app, let alone a restore in 2036. Everything written here is
  // either a durable schedule or a grown-up's decision — `buried_on` included,
  // which is a decision about today rather than a counter: losing it un-buries
  // a verse somebody put aside an hour before the restore.
  //
  // Ordered like `progress.json`, by people.md's order and then the written
  // key, which names one verse note and so one row per person (#115).
  const verses = db
    .query(
      `WITH keyed AS (
         SELECT n.id AS note_id,
                COALESCE(${lineSql('n.reference')}, ${lineSql('n.prompt')}, substr(n.text, 1, 60)) AS mirror_key,
                ROW_NUMBER() OVER (
                  PARTITION BY COALESCE(${lineSql('n.reference')}, ${lineSql('n.prompt')}, substr(n.text, 1, 60))
                  ORDER BY n.deck_id, n.sort, n.id
                ) AS note_ord
           FROM notes n
          WHERE n.kind = 'verse'
       )
       SELECT u.name AS person, k.mirror_key AS reference, k.note_ord,
              v.level, v.due, v.stability, v.difficulty, v.elapsed_days,
              v.scheduled_days, v.learning_steps, v.reps, v.lapses, v.state,
              v.last_review, v.read_at, v.graded_on, v.suspended, v.buried_on,
              v.leech, v.leech_at
         FROM verse_state v
         JOIN users u ON u.id = v.user_id
         JOIN notes n ON n.id = v.note_id
         JOIN keyed k ON k.note_id = n.id
        ORDER BY u.sort, u.name, k.mirror_key, k.note_ord`,
    )
    .all();
  files.push({
    path: 'scriptorium/verses.json',
    content: JSON.stringify(verses, null, 2) + '\n',
  });

  const draftSets = db
    .query(
      `SELECT id, reference, payload, status, created_by, created_at, updated_at
         FROM draft_sets
        ORDER BY created_at, id`,
    )
    .all();
  files.push({
    path: 'scriptorium/draft-sets.json',
    content: JSON.stringify(draftSets, null, 2) + '\n',
  });

  const aiSettings = db
    .query('SELECT key, value FROM ai_settings ORDER BY key')
    .all();
  files.push({
    path: 'scriptorium/ai-settings.json',
    content: JSON.stringify(aiSettings, null, 2) + '\n',
  });

  // The second card store : nothing at all before the switch
  // marker exists, so until then this export is what it always was.
  files.push(...exportStudy(db, text));

  return files;
}

/**
 * Rebuild the Remembrall from its own export files (#130): decks and notes from
 * the deck markdown, then membership, schedules, dials, the review log, verse ladders,
 * guided records, Illuminator drafts and AI settings from their sidecars. Every
 * older export shape this app ever wrote still reads back here.
 */
function restoreScriptorium(
  db: DB,
  files: readonly ExportFile[],
  people: RestorePeople,
  normalization: TextNormalization,
): void {
  // Every export this app writes carries the Remembrall. One without it is
  // damaged, and restoring it would hand back an empty shelf as a success.
  if (files.length === 0) throw new Error('scriptorium export is incomplete: found nothing');
  const entries = folderEntries(files, 'scriptorium');
  /** One file's text, or undefined when the export has none; a link or folder in its place is refused, never skipped. */
  const read = (name: string): string | undefined => {
    const entry = entries.find((e) => e.name === name);
    if (!entry) return undefined;
    const content = fileText(files, `scriptorium/${name}`);
    if (!entry.isFile || content === undefined) throw new Error(`scriptorium/${name} is not a plain file`);
    return content;
  };
  // Read first, so a malformed envelope refuses the restore before any
  // Remembrall row is written.
  const guidedText = read('guided.json');
  const guided = guidedText === undefined ? null : parseGuidedRecords(JSON.parse(guidedText));
  const identityText = read('identities.json');
  const noteIdentities = restoreNoteIdentities(identityText, guided);
  // Migration rehearsals restore into the schema before guided learning.
  const guidedSchema = db.query("SELECT 1 FROM pragma_table_info('scheduler_prefs') WHERE name='guided_learning'").get() !== null;
  // A failed note or review placement must leave no partial scriptorium rows.
  db.transaction(() => {
    const byRef = new Map<string, string>(); // "deckSlug reference" → noteId
    // Legacy sidecars still name the pre-normalized field. Keep those groups
    // distinct even when normalization makes two headings identical.
    const sourceNotes = new Map<string, { id: string; deck_id: string; kind: NoteKind; sort: number }[]>();
    /**
     * How many notes this restore has already written under one mirror key
     * (ISC-531). A deck may legitimately hold the SAME reference twice — an
     * Illuminator-prepared note and a plain verse note — and the id below was
     * derived from the heading alone, so the second silently upserted over the
     * first and 56 of the family's notes were lost on every restore. The first
     * note under a key keeps exactly the id it has always had, so nothing that
     * already round-tripped moves; only a twin gets a suffix.
     */
    const seenKey = new Map<string, number>();
    const noteIdFor = (parts: string[], seq: number): string =>
      seq === 1 ? did('note', ...parts) : did('note', ...parts, `dup:${seq}`);
    const pending: { reference: string; deck: string; sort: number; fallback: string; save: (id: string) => void }[] = [];
    /** Each deck file's name without `.md` (the slug it was exported under) → the deck it restored. */
    const deckByFile = new Map<string, string>();
    for (const file of entries.map((e) => e.name).filter((name) => name.endsWith('.md'))) {
      let md = read(file)!;
      md = normalization.headings(md, /^(# )([\s\S]*?)(?=\n\n)/, `${file}:name`);
      // In old files a blank line in the name is indistinguishable from the
      // description. Keep the visible remainder there; only text AFTER the
      // real deck metadata can introduce notes.
      // Exclude only an actual deck marker; legacy raw tags may themselves
      // contain the text "deck-slug:" without changing a note's boundary.
      const firstNoteMarker = md.search(/^(?!<!-- kind:\w+ deck-slug:\S*(?: learn-in-order:1)? -->$)<!--\s*kind:\w+[^\n]*-->/m);
      const beforeNotes = firstNoteMarker < 0 ? md : md.slice(0, firstNoteMarker);
      const deckHeaderEnd = [...beforeNotes.matchAll(/^<!-- kind:\w+ deck-slug:\S*(?: learn-in-order:1)? -->$/gm)].at(-1);
      const headerEnd = deckHeaderEnd ? deckHeaderEnd.index! + deckHeaderEnd[0].length : null;
      const header = headerEnd === null ? md.split(/^## /m, 1)[0] : md.slice(0, headerEnd);
      let noteMarkdown = headerEnd === null ? md : md.slice(headerEnd);
      const sourceHeadings = new Map<string, string[]>();
      const noteHeading = /^(## )([\s\S]*?)(?=\n\n<!--\s*kind:)/gm;
      for (const match of noteMarkdown.matchAll(noteHeading)) {
        const original = match[2];
        const key = normalizeLine(original).trim();
        sourceHeadings.set(key, [...(sourceHeadings.get(key) ?? []), original]);
      }
      noteMarkdown = normalization.headings(noteMarkdown, noteHeading, `${file}:heading`);
      const name = md.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? file.replace(/\.md$/, '');
      // Only the deck header before the first note can carry this setting.
      // Legacy exports omit the marker and retain the default of zero.
      const escaped = /\n<!-- esc:1 -->\n<!-- kind:\w+ deck-slug:\S*(?: learn-in-order:1)? -->\s*$/.test(header);
      const descriptionText = header.replace(/^# [^\n]*\n/, '')
        .replace(/(?:^|\n)(?:<!-- esc:1 -->\n)?<!-- kind:\w+ deck-slug:\S*(?: learn-in-order:1)? -->\s*$/, '').trim();
      const description = readExportText(escaped, descriptionText);
      const deckId = upsertDeck(db, name, description);
      deckByFile.set(file.slice(0, -'.md'.length), deckId);
      // The exporter places its comment LAST, after the free-form description.
      // Earlier quoted marker lines in that description are not deck metadata.
      const deckMarker = header.trimEnd().match(/(?:^|\n)<!-- kind:\w+ deck-slug:\S*(?: learn-in-order:(1))? -->$/);
      db.query('UPDATE decks SET learn_in_order = ? WHERE id = ?').run(deckMarker?.[1] === '1' ? 1 : 0, deckId);
      // A legacy all-whitespace heading normalizes to empty; its body and
      // original sidecar key still belong to a real note.
      parseSections(noteMarkdown, true).forEach((s, i) => {
        // Each section carries its OWN `<!-- kind:... tags:... -->`. The heading
        // alone cannot say whether it was a reference, a prompt, or the opening
        // words of a cloze sentence -- and reading one kind per FILE meant every
        // authored card came back as a verse. The drill caught both shapes of it.
        const marker = s.body.match(
          /^<!--\s*kind:(\w+)(?:\s+empty-prompt:1)?(?:\s+ref:(\S+))?(?:\s+(tags64:\S+|tags:.*?))?(?:\s+media:(\S+))?(?:\s+masks:(\S+))?(?:\s+extras:(\S+))?\s*-->\s*/,
        );
        const hasMasksMarker = /^<!--[^\r\n]*\s+masks:/.test(s.body);
        const hasExtrasMarker = /^<!--[^\r\n]*\s+extras:/.test(s.body);
        const kind = (marker?.[1] ?? 'verse') as NoteKind;
        const emptyPrompt = /^<!--\s*kind:\w+\s+empty-prompt:1(?:\s|-->)/.test(marker?.[0] ?? '');
        const sourceHeading = emptyPrompt ? '' : marker ? sourceHeadings.get(s.heading)?.shift() ?? s.heading : s.heading;
        const tagField = marker?.[3];
        const tags = tagField?.startsWith('tags64:')
          ? decodeMarkerText(tagField.slice(7))
          : tagField?.slice(5).trim() || null;
        let reference =
          kind === 'verse' ? s.heading : null;
        let sourceReference = kind === 'verse' ? sourceHeading : null;
        if (marker?.[2]) {
          const decoded = decodeMarkerText(marker[2]);
          if (decoded === null) {
            throw new Error(
              `malformed scriptorium reference marker in ${file} for "${s.heading}"`,
            );
          }
          reference = normalization.line(decoded, `${file}:${i}:reference`);
          sourceReference = decoded;
        }
        // A malformed media field must cost the card its picture, never the card.
        let media: NoteInput['media'];
        if (marker?.[4]) {
          try {
            media = JSON.parse(marker[4]);
          } catch {
            media = undefined;
          }
        }
        let masks: number[][] | null = null;
        if (hasMasksMarker) {
          const decoded = marker?.[5] ? decodeMarkerText(marker[5]) : null;
          let parsed: unknown = null;
          try {
            parsed = decoded === null ? null : JSON.parse(decoded);
          } catch {
            parsed = null;
          }
          const validVerseMasks =
            kind === 'verse' &&
            Array.isArray(parsed) &&
            parsed.every(
              (mask) =>
                Array.isArray(mask) &&
                mask.every(
                  (index) => Number.isInteger(index) && index >= 0,
                ),
            );
          const validClozeMasks =
            kind === 'cloze' &&
            Array.isArray(parsed) &&
            parsed.every(
              (ordinal) => Number.isInteger(ordinal) && ordinal >= 1,
            );
          if (!validVerseMasks && !validClozeMasks) {
            throw new Error(
              `malformed scriptorium masks marker in ${file} for "${s.heading}"`,
            );
          }
          if (kind === 'verse') masks = parsed as number[][];
        }
        let extras: string | null = null;
        if (hasExtrasMarker) {
          extras = marker?.[6] ? decodeMarkerText(marker[6]) : null;
          if (extras === null) {
            throw new Error(
              `malformed scriptorium extras marker in ${file} for "${s.heading}"`,
            );
          }
        }
        const bodyText = s.body.slice(marker?.[0]?.length ?? 0).trim();
        const text = readExportText(escaped, bodyText);

        const input: NoteInput = {
          media,
          reference,
          // For basic and basic_reversed the heading IS the front. For cloze it is
          // a display-only snippet, and both fields are genuinely empty.
          prompt: emptyPrompt ? '' : kind === 'basic' || kind === 'basic_reversed' ? s.heading : null,
          text,
          kind,
          // Restore preserves encoded legacy tags, even if new writes refuse them.
          source: `restore:${file}`,
          sort: i,
        };
        // The key EXACTLY as the progress export mirrors it, so the two sides
        // count twins in the same sequence.
        const mirrorKey =
          kind === 'basic' || kind === 'basic_reversed'
            ? (input.prompt ?? '')
            : (input.reference ?? input.prompt ?? text.slice(0, 60));
        const seq = (seenKey.get(mirrorKey) ?? 0) + 1;
        seenKey.set(mirrorKey, seq);

        const sourceKey = kind === 'basic' || kind === 'basic_reversed'
          ? sourceHeading
          : sourceReference ?? input.prompt ?? db.query<{ key: string }, [string]>('SELECT substr(?, 1, 60) AS key').get(text)!.key;
        pending.push({ reference: sourceKey, deck: deckId, sort: i,
          fallback: noteIdFor([deckId, mirrorKey], seq), save: (restoredId) => {
            let id: string;
            if (extras !== null) {
              const passage = kind === 'verse' ? resolvePassage(s.heading) : null;
              const preparedExtras =
                passage?.kind === 'ok'
                  ? parseVerseExtras(
                      extras,
                      passage,
                      masks?.length ?? legacyGenerateVerseNote(passage).masks.length,
                    )
                  : null;
              if (passage?.kind === 'ok' && preparedExtras) {
                id = saveNote(db, deckId, input, {
                  id: restoredId,
                  prepared: {
                    masks:
                      masks ??
                      legacyGenerateVerseNote(
                        passage,
                        preparedExtras.illum === true,
                      ).masks,
                    extras: preparedExtras,
                  },
                });
              } else {
                // `extras` was introduced as a nullable, round-tripped text column.
                // Unknown future payloads must survive a restore byte-for-byte even
                // when this version cannot use them to produce additional cards.
                id = saveNote(db, deckId, input, {
                  id: restoredId,
                  ...(kind === 'verse'
                    ? {
                        prepared: {
                          masks: masks ?? chooseMasksV1(input.text),
                          extras: null,
                        },
                      }
                    : {}),
                });
                db.query('UPDATE notes SET extras = ? WHERE id = ?').run(extras, id);
              }
            } else {
              id =
                (kind === 'basic' || kind === 'basic_reversed') && reference
                  ? saveNote(db, deckId, input, {
                      id: restoredId,
                    })
                  : saveNote(db, deckId, input, {
                      id: restoredId,
                      ...(kind === 'verse'
                        ? {
                            prepared: {
                              masks: masks ?? chooseMasksV1(input.text),
                              extras: null,
                            },
                          }
                        : {}),
                    });
            }
            db.query('UPDATE notes SET tags = ? WHERE id = ?').run(tags, id);
            const group = sourceNotes.get(sourceKey) ?? [];
            group.push({ id, deck_id: deckId, kind, sort: i });
            sourceNotes.set(sourceKey, group);
            byRef.set(`${slugify(name)} ${s.heading}`, id);
        } });
      });
    }
    // Match the export's global reference ordinals before creating any note.
    const ordered = pending.toSorted((a, b) => a.deck < b.deck ? -1 : a.deck > b.deck ? 1 : a.sort - b.sort);
    const ordinals = new Map<string, number>();
    const identities = noteIdentities(ordered.map(note => {
      const ordinal = (ordinals.get(note.reference) ?? 0) + 1;
      ordinals.set(note.reference, ordinal);
      return { reference: note.reference, ordinal, fallback: note.fallback };
    }));
    for (const id of identities) {
      if (db.query('SELECT 1 FROM notes WHERE id = ?').get(id)) {
        throw new Error('scriptorium: refusing to overwrite an existing note identity');
      }
    }
    ordered.forEach((note, i) => note.save(identities[i]!));

    // Who studies which deck, exactly as the export wrote it (members.json,
    // 2026-11-15). Here, before every schedule, so nothing below adds a member:
    // a person keeps her schedules on a deck she left. An export without the
    // file (every one before it) rebuilds membership from the schedules below,
    // as it always has.
    const membersText = read('members.json');
    const exactMembers = membersText !== undefined;
    if (membersText !== undefined) {
      const seen = new Set<string>();
      for (const [i, value] of jsonArray(membersText, 'scriptorium/members.json').entries()) {
        const where = `scriptorium/members.json row ${i}`;
        const row = value as Record<string, unknown>;
        if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).sort().join(',') !== 'deck,person'
          || typeof row.deck !== 'string' || typeof row.person !== 'string') {
          throw new Error(`${where} must contain exactly deck, person`);
        }
        const deckId = deckByFile.get(row.deck);
        if (!deckId) throw new Error(`${where} names deck "${row.deck}", which this export does not hold`);
        const userId = people.byName(row.person);
        if (!userId) throw new Error(`${where} names person "${row.person}", who this export does not hold`);
        const key = `${deckId}\u0000${userId}`;
        if (seen.has(key)) throw new Error(`${where} repeats a member`);
        seen.add(key);
        addMember(db, deckId, userId);
      }
    }

    /**
     * Every note under one mirror key, in the SAME order the export counted
     * them (ISC-531). Progress and reviews share this lookup: LIMIT 1 picked
     * whichever twin SQLite found first, even when it did not own the card.
     */
    const candidatesFor = (key: string) => (sourceNotes.get(key) ?? [])
      .toSorted((a, b) => a.deck_id < b.deck_id ? -1 : a.deck_id > b.deck_id ? 1 : a.sort - b.sort);
    const hasCard = (noteId: string, template: string): boolean =>
      !!db
        .query<{ id: string }, [string]>('SELECT id FROM cards WHERE id = ?')
        .get(did('card', noteId, template));

    // Retained card identities precede their frozen schedules in progress.json.
    const retiredText = read('retired-cards.json');
    if (retiredText !== undefined) for (const value of jsonArray(retiredText, 'scriptorium/retired-cards.json')) {
      const row = value as Record<string, unknown>;
      if (!row || Object.keys(row).sort().join(',') !== 'created_at,id,note_id,ord,template' || typeof row.note_id !== 'string' || typeof row.template !== 'string' || !row.template || row.id !== did('card', row.note_id, row.template) || row.ord !== -1 || typeof row.created_at !== 'string' || !db.query('SELECT 1 FROM notes WHERE id=?').get(row.note_id)) throw new Error('malformed retained card identity');
      db.query('INSERT INTO cards(id,note_id,template,ord,created_at) VALUES(?,?,?,-1,?)').run(row.id as string, row.note_id, row.template, row.created_at);
    }
    const progressText = read('progress.json');
    if (progressText !== undefined) {
      type P = {
        person: string;
        reference: string | null;
        template: string;
        due: string;
        reps: number;
        lapses: number;
        state: number;
        stability: number;
        difficulty: number;
        scheduled_days: number;
        last_review: string | null;
        suspended?: number;
        buried_on?: string | null;
        leech?: number;
        leech_at?: string | null;
        elapsed_days?: number;
        learning_steps?: number;
        /** Which note under this key (1-based). Absent in exports before ISC-531. */
        note_ord?: number;
      };
      const rows: P[] = JSON.parse(progressText);
      // For a legacy export (no `note_ord`) two twins can both own the row's
      // template — `cloze:1` exists on the prepared twin AND the plain one. The
      // rows arrive in the export's own order, so the nth such row for one
      // person+key+template belongs to the nth matching twin. That is the best
      // any export written before ISC-531 can support, and it drops nothing.
      const ambiguous = new Map<string, number>();
      for (const r of rows) {
        const uid = did('user', slugify(r.person));
        const key = r.reference ?? '';
        const candidates = candidatesFor(key);
        if (!candidates.length) continue;
        let note: { id: string; deck_id: string } | undefined;
        if (Number.isInteger(r.note_ord) && (r.note_ord as number) >= 1) {
          note = candidates[(r.note_ord as number) - 1];
          if (!note) {
            throw new Error(
              `scriptorium progress names note ${r.note_ord} of "${key}" (template ${r.template}), ` +
                `but the restore rebuilt ${candidates.length}`,
            );
          }
        } else {
          const owning = candidates.filter((c) => hasCard(c.id, r.template));
          if (owning.length === 0) {
            throw new Error(
              `scriptorium progress row for "${key}" (template ${r.template}, ${r.person}) ` +
                `matches no restored note that owns that card`,
            );
          }
          if (owning.length === 1) {
            note = owning[0];
          } else {
            const slot = `${r.person}\u0000${key}\u0000${r.template}`;
            const nth = ambiguous.get(slot) ?? 0;
            ambiguous.set(slot, nth + 1);
            note = owning[nth];
            if (!note) {
              throw new Error(
                `scriptorium progress has more rows for "${key}" (template ${r.template}, ` +
                  `${r.person}) than there are notes owning that card`,
              );
            }
          }
        }
        const cardId = did('card', note.id, r.template);
        if (!exactMembers) addMember(db, note.deck_id, uid);
        db.query(
          `INSERT INTO review_state
             (card_id, user_id, due, stability, difficulty, elapsed_days, scheduled_days,
              learning_steps, reps, lapses, state, last_review, suspended, buried_on, leech, leech_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(card_id, user_id) DO UPDATE SET
             due = excluded.due, reps = excluded.reps, suspended = excluded.suspended`,
        ).run(
          cardId,
          uid,
          r.due,
          r.stability,
          r.difficulty,
          r.elapsed_days ?? 0,
          r.scheduled_days,
          r.learning_steps ?? 0,
          r.reps,
          r.lapses,
          r.state,
          r.last_review,
          r.suspended === 1 ? 1 : 0,
          r.buried_on ?? null,
          r.leech ?? 0,
          r.leech_at ?? null,
        );
      }
    }

    // A person's dials. Exported since the settings.json fix, and until now never
    // read back — the schedule returned and every human choice behind it did not.
    const settingsText = read('settings.json');
    if (settingsText !== undefined) {
      type S = {
        person: string;
        desired_retention: number;
        new_per_day: number;
        max_reviews_per_day: number;
        easy_days: string;
        leech_threshold: number;
        gate_days?: number;
        /** Absent in every export written before tracked issue. */
        new_verses_per_day?: number;
        guided_learning?: number;
        guided_minutes?: number;
        guided_activated_at?: string | null;
      };
      for (const s of JSON.parse(settingsText) as S[]) {
        db.query(
          `INSERT INTO scheduler_prefs
             (user_id, desired_retention, new_per_day, max_reviews_per_day, easy_days, leech_threshold, gate_days, new_verses_per_day, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             desired_retention = excluded.desired_retention,
             new_per_day = excluded.new_per_day,
             max_reviews_per_day = excluded.max_reviews_per_day,
             easy_days = excluded.easy_days,
             leech_threshold = excluded.leech_threshold,
             gate_days = excluded.gate_days,
             new_verses_per_day = excluded.new_verses_per_day`,
        ).run(
          did('user', slugify(s.person)),
          s.desired_retention,
          s.new_per_day,
          s.max_reviews_per_day,
          s.easy_days,
          s.leech_threshold,
          s.gate_days ?? 5,
          s.new_verses_per_day ?? DEFAULT_PREFS.new_verses_per_day,
          now(),
        );
        if (guidedSchema) {
          db.query('UPDATE scheduler_prefs SET guided_learning=?,guided_minutes=?,guided_activated_at=? WHERE user_id=?')
            .run(s.guided_learning ?? 0, s.guided_minutes ?? 10, s.guided_activated_at ?? null, did('user', slugify(s.person)));
        }
      }
    }

    // The permanent record. ISC-81 says a lost schedule rebuilds by replaying it,
    // which is only true if a restore actually brings it back — it did not.
    const reviewsText = read('reviews.json');
    const restoredReviewIds = new Map<number, number>();
    if (reviewsText !== undefined) {
      type R = {
        person: string;
        reference: string | null;
        rating: number;
        reviewed_at: string;
        state_before: number;
        due_before: string | null;
        due_after: string;
        duration_ms: number | null;
        /** The rung that was on screen. Absent before and NULL means
         *  exactly that to the grader — an answer about a card, not about a
         *  ladder — so it is restored as NULL rather than guessed at. */
        level_before?: number | null;
        guided_recall?: number | null;
        /** When it was taken back. A row without this was never undone. */
        undone_at?: string | null;
      } & (
        | { orphan: true; card_id: string; template: null; note_ord: null }
        | { orphan?: false; template: string; note_ord?: number }
      );
      // In `(reviewed_at, id)` order — the order the grader folds them. The file
      // is already written that way, but sorting here says so out loud: `id` is
      // the tiebreaker for two answers in the same millisecond, and re-inserting
      // them the other way round turns Again-then-Good into Good-then-Again.
      const rawReviews = JSON.parse(reviewsText) as R[];
      const reviewIdentities = restoreReviewIdentities(identityText, guided, rawReviews.map(row => row.reviewed_at));
      const reviewRows = rawReviews
        .map((row, index) => ({ row, index }))
        .sort((a, b) => a.row.reviewed_at.localeCompare(b.row.reviewed_at) || a.index - b.index);
      for (const { row: r, index } of reviewRows) {
        let cardId: string;
        if (r.orphan === true) {
          // Even a card absent today can be minted by a later mask edit on a
          // surviving twin. Reserve every retired id once, across generations.
          cardId = retiredCardId(r.card_id);
        } else {
          const candidates = candidatesFor(r.reference ?? '');
          let note = r.note_ord !== undefined
            ? (Number.isInteger(r.note_ord) && r.note_ord >= 1 ? candidates[r.note_ord - 1] : undefined)
            : candidates.find((n) => hasCard(n.id, r.template));
          if (r.note_ord !== undefined && note && !hasCard(note.id, r.template)) note = undefined;
          if (!note) {
            throw new Error(
              `scriptorium review for ${r.person}, reference "${r.reference}", ` +
                `ordinal ${r.note_ord ?? 'legacy'}, template ${r.template} ` +
                `matches no restored note owning that card`,
            );
          }
          cardId = did('card', note.id, r.template);
        }
        db.query(
          `INSERT INTO reviews
             (id, card_id, user_id, rating, state_before, due_before, due_after, reviewed_at, duration_ms, level_before, undone_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          reviewIdentities[index]!,
          cardId,
          did('user', slugify(r.person)),
          r.rating,
          r.state_before,
          r.due_before,
          r.due_after,
          r.reviewed_at,
          r.duration_ms,
          typeof r.level_before === 'number' ? r.level_before : null,
          // An undone answer stays undone. Dropping the mark RESURRECTS it — the
          // restored log replays it, and a mistake somebody took back months ago
          // comes back as a level nobody earned.
          typeof r.undone_at === 'string' ? r.undone_at : null,
        );
        if (guidedSchema && r.guided_recall != null) {
          db.query('UPDATE reviews SET guided_recall=? WHERE id=last_insert_rowid()').run(r.guided_recall);
        }
        restoredReviewIds.set(index + 1, db.query<{ id: number }, []>('SELECT last_insert_rowid() AS id').get()!.id);
      }
    } else {
      restoreReviewIdentities(identityText, guided, []);
    }

    // The verse ladders. Written since tracked issue; an export older than that has
    // none, and the ladders are DERIVED from the review log instead — which is
    // the same function the migration and undo use, and the reason `reviews.json`
    // is restored immediately above this rather than anywhere else.
    const versesText = read('verses.json');
    if (versesText !== undefined) {
      type V = {
        person: string;
        reference: string | null;
        note_ord?: number;
        level: number;
        due: string;
        stability: number;
        difficulty: number;
        elapsed_days: number;
        scheduled_days: number;
        learning_steps: number;
        reps: number;
        lapses: number;
        state: number;
        last_review: string | null;
        read_at: string | null;
        graded_on: string | null;
        suspended: number;
        buried_on?: string | null;
        leech: number;
        leech_at: string | null;
      };
      const parsed = jsonArray(versesText, 'scriptorium/verses.json');

      // Same keying as `progress.json`: a mirror key names up to two notes on this
      // family's shelf, and the ordinal says which. Verse notes only, counted in
      // the order the deck markdown writes them, so the walk matches the export's.
      const versesFor = (key: string) => candidatesFor(key).filter((note) => note.kind === 'verse');

      for (const [i, value] of (parsed as V[]).entries()) {
        const candidates = versesFor(value.reference ?? '');
        if (candidates.length === 0) continue;
        const ordinal = Number.isInteger(value.note_ord) && (value.note_ord as number) >= 1
          ? (value.note_ord as number)
          : 1;
        const note = candidates[ordinal - 1];
        if (!note) {
          throw new Error(
            `scriptorium/verses.json row ${i} names note ${ordinal} of ` +
              `"${value.reference}", but the restore rebuilt ${candidates.length}`,
          );
        }
        const uid = did('user', slugify(value.person));
        if (!exactMembers) addMember(db, note.deck_id, uid);
        db.query(
          `INSERT INTO verse_state
             (note_id, user_id, level, due, stability, difficulty, elapsed_days,
              scheduled_days, learning_steps, reps, lapses, state, last_review,
              read_at, graded_on, suspended, buried_on, leech, leech_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(note_id, user_id) DO UPDATE SET
             level = excluded.level, due = excluded.due, state = excluded.state,
             suspended = excluded.suspended, buried_on = excluded.buried_on,
             leech = excluded.leech`,
        ).run(
          note.id, uid, value.level, value.due, value.stability, value.difficulty,
          value.elapsed_days, value.scheduled_days, value.learning_steps, value.reps,
          value.lapses, value.state, value.last_review, value.read_at, value.graded_on,
          value.suspended === 1 ? 1 : 0,
          typeof value.buried_on === 'string' ? value.buried_on : null,
          value.leech === 1 ? 1 : 0, value.leech_at,
        );
      }
    } else {
      deriveVerseStates(db);
    }

    if (guided) {
      if (!guidedSchema) throw new Error('guided restore requires the guided schema');
      restoreGuided(db, guided,
        (reference, ordinal) => candidatesFor(reference)[ordinal - 1]?.id,
        name => people.byName(name) ?? undefined,
        restoredReviewIds);
    }

    const draftSetsText = read('draft-sets.json');
    if (draftSetsText !== undefined) {
      const parsed = jsonArray(draftSetsText, 'scriptorium/draft-sets.json');
      for (const [i, value] of parsed.entries()) {
        if (!value || typeof value !== 'object') {
          throw new Error(`scriptorium/draft-sets.json row ${i} is malformed`);
        }
        const row = value as Record<string, unknown>;
        const expectedKeys = [
          'created_at',
          'created_by',
          'id',
          'payload',
          'reference',
          'status',
          'updated_at',
        ];
        const actualKeys = Object.keys(row).sort();
        if (
          actualKeys.length !== expectedKeys.length ||
          actualKeys.some((key, keyIndex) => key !== expectedKeys[keyIndex])
        ) {
          throw new Error(
            `scriptorium/draft-sets.json row ${i} must contain exactly ${expectedKeys.join(', ')}`,
          );
        }
        // Every field is text.
        if (expectedKeys.some((key) => typeof row[key] !== 'string')) {
          throw new Error(`scriptorium/draft-sets.json row ${i} is malformed`);
        }
        const draft = row as Record<string, string>;
        JSON.parse(draft.payload);
        db.query(
          `INSERT INTO draft_sets
             (id, reference, payload, status, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          draft.id,
          draft.reference,
          draft.payload,
          draft.status,
          draft.created_by,
          draft.created_at,
          draft.updated_at,
        );
      }
    }

    const deletedText = read('anki-deleted-notes.json');
    if (deletedText !== undefined) for (const value of jsonArray(deletedText, 'scriptorium/anki-deleted-notes.json')) {
      const row = value as Record<string, unknown>;
      if (!row || typeof row.note_id !== 'string' || !row.note_id || typeof row.deleted_at !== 'string'
        || Object.keys(row).sort().join(',') !== 'deleted_at,note_id' || db.query('SELECT 1 FROM notes WHERE id=?').get(row.note_id)) throw new Error('malformed Anki deleted note');
      db.query('INSERT INTO anki_deleted_notes(note_id,deleted_at) VALUES(?,?)').run(row.note_id, row.deleted_at);
    }
    // Last: constructing the restored history must precede enabling its freeze.
    const marksText = read('anki-switch.json');
    if (marksText !== undefined) {
      for (const value of jsonArray(marksText, 'scriptorium/anki-switch.json')) {
        const row = value as Record<string, unknown>;
        const user = row && people.byName(row.person);
        if (!user || !['off', 'switching', 'on'].includes(String(row.state)) || typeof row.updated_at !== 'string'
          || Object.keys(row).sort().join(',') !== 'person,state,updated_at') throw new Error('malformed Anki switch mark');
        db.query('INSERT INTO anki_switch(user_id,state,updated_at) VALUES(?,?,?)').run(user, row.state as string, row.updated_at);
      }
    }
    const aiSettingsText = read('ai-settings.json');
    if (aiSettingsText !== undefined) {
      const parsed = jsonArray(aiSettingsText, 'scriptorium/ai-settings.json');
      for (const [i, value] of parsed.entries()) {
        if (!value || typeof value !== 'object') {
          throw new Error(`scriptorium/ai-settings.json row ${i} is malformed`);
        }
        const row = value as Record<string, unknown>;
        const actualKeys = Object.keys(row).sort();
        if (
          actualKeys.length !== 2 ||
          actualKeys[0] !== 'key' ||
          actualKeys[1] !== 'value' ||
          typeof row.key !== 'string' ||
          typeof row.value !== 'string'
        ) {
          throw new Error(`scriptorium/ai-settings.json row ${i} is malformed`);
        }
        db.query(
          `INSERT INTO ai_settings (key, value) VALUES (?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        ).run(row.key, row.value);
      }
    }
    // After the whole old record, and its marker last of all .
    restoreStudy(db, files, people);
  }).immediate();
}

export { State };
