/**
 * FACES: lane C's file (run ISA wall-kit F1, ISC-10 to
 * ISC-19, ISC-103).
 *
 * Each of the family has a face mark on the wall: the face the photo library
 * already knows them by, chosen by a parent on a signed-in phone, or their
 * letter when none is chosen. A parent also lists the names an event's title
 * may call each person (their first name always, and the nicknames a parent
 * lists); the wall reads the
 * titles for those names (`client/src/wall/people/match.ts`).
 *
 * What is stored is ids and the listed names only (`pensieve_faces`), exported
 * as `pensieve/faces.json`. The face itself stays in the house Immich: it is
 * served from there, through the cache Pensieve already keeps, on two doors
 * only: the wall's login-free read from inside `BURROW_WALL_NETS` (refused
 * when that setting is unset), and the signed-in family's existing
 * `/person/:id/face`. Never in an export, an audit row or a commit.
 */

import { getUser } from '../../actor.ts';
import { audit } from '../../audit.ts';
import { demoFacePath, demoImageResponse, isPensieveDemo } from '../../demo/index.ts';
import type { DB, Migration } from '../../db.ts';
import { badRequest, forbidden, HttpError, notFound } from '../../lib/http.ts';
import type { PanelAnswer } from '../../lib/lane-seams.ts';
import { inNets, wallNets } from '../../lib/nets.ts';
import { nameFor } from '../../lib/guests.ts';
import { exactKeys, fileText, jsonRows } from '../../lib/restore.ts';
import { readRequestBody } from '../../lib/request-body.ts';
import { hasLineBreak, type TextNormalization } from '../../lib/text.ts';
import type { Ctx, ExportFile, PanelApiCtx, RestorePeople, Route, ViewCtx } from '../../module.ts';
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { faceResponse } from './bytes.ts';
import { imageType } from './cache.ts';
import { immichConfig } from './immich.ts';
import { uuid } from './items.ts';
import { familyPerson, requireParent } from './mapping.ts';
import { storedPeople } from './sync.ts';
import { knownPerson, peopleList } from './view.ts';

const FACES_DIR = resolve(import.meta.dir, '../../..', 'var', 'faces');
const MAX_FACE_BYTES = 5 * 1024 * 1024;
const SAFE_USER_ID = /^[A-Za-z0-9_-]{1,64}$/;

function uploadedFacePath(userId: string): string | null {
  return SAFE_USER_ID.test(userId) ? join(FACES_DIR, userId) : null;
}

function uploadedFaceVersion(userId: string): string | null {
  const path = uploadedFacePath(userId);
  if (!path || !existsSync(path)) return null;
  try {
    const stat = statSync(path);
    return stat.isFile() && stat.size > 0 ? Math.trunc(stat.mtimeMs).toString(36) : null;
  } catch {
    return null;
  }
}

function uploadedFaceResponse(userId: string): Response | null {
  const path = uploadedFacePath(userId);
  if (!path || !existsSync(path)) return null;
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(path));
  } catch {
    return null;
  }
  const type = imageType(bytes);
  if (!type) return null;
  return new Response(bytes as unknown as BodyInit, {
    status: 200,
    headers: {
      'content-type': type,
      'cache-control': 'private, max-age=3600',
      'x-content-type-options': 'nosniff',
    },
  });
}

function deleteUploadedFace(userId: string): void {
  const path = uploadedFacePath(userId);
  if (!path || !existsSync(path)) return;
  try {
    unlinkSync(path);
  } catch {
    // Ignore ENOENT / already deleted
  }
}

function familyReader(ctx: Ctx): string {
  const id = ctx.actor.kind === 'user' ? ctx.actor.user.id : ctx.actor.kind === 'agent' ? ctx.actor.user_id : null;
  const person = id ? getUser(ctx.db, id) : null;
  if (!person || person.disabled_at || person.role === 'guest') throw forbidden('Pensieve is for the family.');
  return person.id;
}

export const READY: boolean = true;

export const MIGRATIONS: Migration[] = [
  { name: 'pensieve/002_faces.sql', sql: readFileSync(join(import.meta.dir, '002_faces.sql'), 'utf8') },
];

const FILE = 'pensieve/faces.json';

/** The export paths `restoreFaces` reads. */
export const FILES: readonly string[] = [FILE];

/** One family member as the wall draws them: shaped like `WallPerson` in `client/src/api.ts`. */
export type WallPersonView = { id: string; name: string; names: string[]; face: string | null };

// ── the names a title may call someone ──────────────────────────────────────

/** The most names one person may go by. */
export const MAX_NAMES = 8;
/** The longest one name may be. */
export const MAX_NAME = 24;

/**
 * Words that name a parent by their role. They are everyone's mom or dad, so a
 * title holding one says nothing about whose event it is, and no parent may
 * list one (ISC-103). The wall's reader refuses them too.
 */
export const NO_FACE_WORDS: readonly string[] = ['mom', 'dad', 'mommy', 'daddy'];

/** Letters, joined by a single space, apostrophe, full stop (with or without a space after) or hyphen; it may end in a full stop. */
const NAME = /^[\p{L}\p{M}]+(?:(?:\. |[ '’.-])[\p{L}\p{M}]+)*\.?$/u;

const fold = (name: string) => name.normalize('NFC').toLocaleLowerCase('en-US');
/** Mom, Dad, Mommy or Daddy, in any case, with or without the full stop a name may end in. */
const roleWord = (name: string) => NO_FACE_WORDS.includes(fold(name).replace(/\.$/, ''));

/** A person's first name, the name they go by when a parent has listed none. */
export function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? '';
  return NAME.test(first) ? first : '';
}

/**
 * The names a parent typed, cleaned: each trimmed, its spaces folded to one,
 * letters only (with a space, apostrophe, full stop or hyphen between them), at
 * most 24 long, never Mom, Dad, Mommy or Daddy; the same name twice is kept
 * once; at most eight. Throws a 400 that says which rule a name broke.
 */
export function cleanNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) throw badRequest('Send { names }: a list of the names this person goes by.');
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    if (typeof value !== 'string') throw badRequest('Each name must be words.');
    if (hasLineBreak(value)) throw badRequest('Each name is one line.');
    const name = value.normalize('NFC').trim().replace(/\s+/g, ' ');
    if (!name) continue;
    if (name.length > MAX_NAME) throw badRequest(`"${name.slice(0, MAX_NAME)}..." is longer than ${MAX_NAME} letters.`);
    if (!NAME.test(name)) throw badRequest(`"${name}" can hold only letters, with a space, apostrophe or hyphen between them.`);
    if (roleWord(name)) throw badRequest(`"${name}" is everyone's ${fold(name).startsWith('m') ? 'mom' : 'dad'}, so it never picks out one person.`);
    if (seen.has(fold(name))) continue;
    seen.add(fold(name));
    out.push(name);
  }
  if (out.length > MAX_NAMES) throw badRequest(`One person can go by at most ${MAX_NAMES} names.`);
  return out;
}

// ── the stored rows ──────────────────────────────────────────────────────────

type FaceRow = { user_id: string; person_id: string | null; names: string };
type Member = { id: string; name: string; username: string | null };

function faceRows(db: DB): Map<string, { personId: string | null; names: string[] }> {
  const rows = db.query<FaceRow, []>('SELECT user_id, person_id, names FROM pensieve_faces ORDER BY user_id').all();
  return new Map(rows.map((row) => [row.user_id, { personId: row.person_id, names: JSON.parse(row.names) as string[] }]));
}

/** Everyone in the family, in family order: enabled, never a guest. */
function members(db: DB): Member[] {
  return db.query<Member, []>(
    // guests: filtered by helper: SQL role clause; every name handed out goes through nameFor for its viewer
    "SELECT id, name, username FROM users WHERE role <> 'guest' AND disabled_at IS NULL ORDER BY sort, name",
  ).all();
}

/**
 * The names a title may call this person: always their own first name, then
 * the nicknames a parent listed, each once. The list a parent types only adds
 * names, so no saved list can stop a title saying their first name from
 * wearing their face (the lead's call, 2026-11-22 14:01). Mom, Dad, Mommy and
 * Daddy are never among them.
 */
function namesOf(member: Member, listed: readonly string[] | undefined): string[] {
  const first = firstName(member.name);
  const out = first && !roleWord(first) ? [first] : [];
  for (const name of listed ?? []) if (!out.some((kept) => fold(kept) === fold(name))) out.push(name);
  return out;
}

/** True when a person goes by no name but their first: no nickname is listed beyond it. */
function firstNameOnly(member: Pick<Member, 'name'>, listed: readonly string[] | undefined): boolean {
  const first = fold(firstName(member.name));
  return (listed ?? []).every((name) => fold(name) === first);
}

/** Who already goes by `name`, other than `except`: the second person may not take it. */
function takenBy(db: DB, name: string, except: string): Member | null {
  const rows = faceRows(db);
  const wanted = fold(name);
  return members(db).find((member) => member.id !== except && namesOf(member, rows.get(member.id)?.names).some((n) => fold(n) === wanted)) ?? null;
}

function write(db: DB, userId: string, personId: string | null, names: readonly string[]): void {
  if (personId === null && names.length === 0) {
    db.query('DELETE FROM pensieve_faces WHERE user_id = ?').run(userId);
    return;
  }
  db.query(
    `INSERT INTO pensieve_faces (user_id, person_id, names) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET person_id = excluded.person_id, names = excluded.names`,
  ).run(userId, personId, JSON.stringify(names));
}

/** A chosen face the library still knows; a face it has since hidden or forgotten is no face at all. */
function knownFace(db: DB, personId: string | null): string | null {
  return personId && knownPerson(db, personId, null) ? personId : null;
}

/** The wall's own address for a person's face. `v` names the chosen face, so a new pick is never an old cached picture. */
export function wallFaceSrc(userId: string, personId: string): string {
  return `/api/panel/m/pensieve/face/${encodeURIComponent(userId)}?v=${personId.slice(0, 8)}`;
}

// ── the wall ─────────────────────────────────────────────────────────────────

/** The wall panel's `people`, in family order (ISC-10, ISC-12). */
export function panelPeople(ctx: ViewCtx): WallPersonView[] | undefined {
  const rows = faceRows(ctx.db);
  const demo = isPensieveDemo(ctx.db);
  return members(ctx.db).map((member) => {
    const row = rows.get(member.id);
    const uploaded = uploadedFaceVersion(member.id);
    const face = uploaded ? null : knownFace(ctx.db, row?.personId ?? null);
    return {
      id: member.id,
      name: nameFor(ctx.db, member.id, member.name, null),
      names: namesOf(member, row?.names),
      face: uploaded
        ? wallFaceSrc(member.id, uploaded)
        : face
          ? wallFaceSrc(member.id, face)
          : demo
            ? wallFaceSrc(member.id, '00000000')
            : null,
    };
  });
}

const WALL_FACE = /^\/face\/([A-Za-z0-9_-]{1,64})$/;

export function facesPanelApi({ db, req, ip, method, subPath }: PanelApiCtx): PanelAnswer {
  const match = WALL_FACE.exec(subPath);
  if (method !== 'GET' || !match) return null;
  if (isPensieveDemo(db)) {
    const p = demoFacePath(match[1]!);
    if (p) return demoImageResponse(p);
  }
  if (!inNets(ip, wallNets())) return null;
  const member = familyPerson(db, match[1]);
  if (member) {
    const uploaded = uploadedFaceResponse(member.id);
    if (uploaded) return uploaded;
  }
  const face = member ? knownFace(db, faceRows(db).get(member.id)?.personId ?? null) : null;
  if (!face) throw notFound('no such face');
  return faceResponse(db, face, req.signal);
}

// ── the parents' page ───────────────────────────────────────────────────────

/** What the parents' Faces page reads, and what every change answers with. */
export type FacesPage = {
  /** Whether the photo library can be asked for faces at all. */
  library_connected: boolean;
  people: {
    id: string;
    name: string;
    /** The names a title may call them. */
    names: string[];
    /** True when no nickname is listed and they go by their first name alone. */
    first_name_only: boolean;
    /** The chosen face's library id, or null for the letter. */
    photo: string | null;
    /** The chosen face for a signed-in phone, or null. */
    face: string | null;
  }[];
  /** The faces the photo library knows, by the name the family uses. */
  library: { id: string; name: string; face: string }[];
};

function facesPage(db: DB, viewerId: string): FacesPage {
  const rows = faceRows(db);
  const library = peopleList(db, viewerId);
  return {
    library_connected: Boolean(immichConfig() && storedPeople(db)),
    people: members(db).map((member) => {
      const row = rows.get(member.id);
      const uploaded = uploadedFaceVersion(member.id);
      if (uploaded) {
        return {
          id: member.id,
          name: nameFor(db, member.id, member.name, viewerId),
          names: namesOf(member, row?.names),
          first_name_only: firstNameOnly(member, row?.names),
          photo: 'uploaded',
          face: `/api/m/pensieve/faces/${encodeURIComponent(member.id)}/image?v=${uploaded}`,
        };
      }
      const photo = knownFace(db, row?.personId ?? null);
      return {
        id: member.id,
        name: nameFor(db, member.id, member.name, viewerId),
        names: namesOf(member, row?.names),
        first_name_only: firstNameOnly(member, row?.names),
        photo,
        face: photo ? `/api/m/pensieve/person/${photo}/face` : null,
      };
    }),
    library: library.map((person) => ({ id: person.id, name: person.name, face: person.face })),
  };
}

function target(ctx: Ctx): { id: string; name: string } {
  const member = familyPerson(ctx.db, ctx.params.id);
  if (!member) throw notFound('no such person in the family');
  return member;
}

function bodyOf(raw: unknown, key: string, message: string): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !exactKeys(raw as Record<string, unknown>, [key])) throw badRequest(message);
  return (raw as Record<string, unknown>)[key];
}

/** A parent's face pick and clear, and the names each person goes by, on a phone (ISC-11, ISC-12). */
export const ROUTES: Route[] = [
  { method: 'GET', path: '/faces', scope: 'pensieve:read', admin: true, handler: ctx => {
    const viewer = requireParent(ctx);
    return facesPage(ctx.db, viewer);
  } },
  // Serve a directly uploaded portrait photo for a family member.
  { method: 'GET', path: '/faces/:id/image', scope: 'pensieve:read', handler: ctx => {
    familyReader(ctx);
    const member = target(ctx);
    const res = uploadedFaceResponse(member.id);
    if (!res) throw notFound('no uploaded face');
    return res;
  } },
  // Upload a portrait photo directly for a family member (JPEG, PNG, or WebP up to 5 MB).
  { method: 'POST', path: '/faces/:id/upload', scope: 'pensieve:write', admin: true, handler: async ctx => {
    const viewer = requireParent(ctx);
    const member = target(ctx);
    const form = await readRequestBody(ctx.req, { format: 'multipart' });
    const file = form.get('file');
    if (!(file instanceof Blob) || file.size === 0 || file.size > MAX_FACE_BYTES) {
      throw badRequest('Choose an image under 5 MB.');
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = imageType(bytes);
    if (!type) throw badRequest('Choose a JPEG, PNG, or WebP photo.');
    const path = uploadedFacePath(member.id);
    if (!path) throw badRequest('Invalid person id.');
    mkdirSync(FACES_DIR, { recursive: true });
    writeFileSync(path, bytes);
    ctx.db.transaction(() => {
      write(ctx.db, member.id, null, faceRows(ctx.db).get(member.id)?.names ?? []);
      audit(ctx.db, ctx.actor, 'pensieve.face.uploaded', member.id, { bytes: bytes.byteLength, type });
    }).immediate();
    return facesPage(ctx.db, viewer);
  } },
  // Choose a face the photo library knows, or null to go back to the letter.
  { method: 'PUT', path: '/faces/:id/photo', scope: 'pensieve:write', admin: true, handler: async ctx => {
    const viewer = requireParent(ctx);
    const member = target(ctx);
    const wanted = bodyOf(await ctx.body<unknown>(), 'personId', 'Send { personId }: a face the photo library knows, or null for the letter.');
    let personId: string | null = null;
    if (wanted !== null) {
      personId = uuid(wanted);
      if (!personId || !knownPerson(ctx.db, personId, null)) throw badRequest('Choose a face the photo library knows.');
    }
    ctx.db.transaction(() => {
      deleteUploadedFace(member.id);
      write(ctx.db, member.id, personId, faceRows(ctx.db).get(member.id)?.names ?? []);
      audit(ctx.db, ctx.actor, personId ? 'pensieve.face.chosen' : 'pensieve.face.cleared', member.id, {});
    }).immediate();
    return facesPage(ctx.db, viewer);
  } },
  // The nicknames an event's title may call this person, beside their first name, which always counts; an empty list leaves the first name alone.
  { method: 'PUT', path: '/faces/:id/names', scope: 'pensieve:write', admin: true, handler: async ctx => {
    const viewer = requireParent(ctx);
    const member = target(ctx);
    const names = cleanNames(bodyOf(await ctx.body<unknown>(), 'names', 'Send { names }: a list of the names this person goes by.'));
    ctx.db.transaction(() => {
      const effective = namesOf({ ...member, username: null }, names);
      for (const name of effective) {
        const other = takenBy(ctx.db, name, member.id);
        if (other) throw new HttpError(409, `${nameFor(ctx.db, other.id, other.name, viewer)} already goes by "${name}", so a title saying it would not know whose it is.`, 'name_taken');
      }
      write(ctx.db, member.id, faceRows(ctx.db).get(member.id)?.personId ?? null, firstNameOnly(member, names) ? [] : names);
      audit(ctx.db, ctx.actor, 'pensieve.face.names', member.id, { count: names.length });
    }).immediate();
    return facesPage(ctx.db, viewer);
  } },
];

// ── the export ───────────────────────────────────────────────────────────────

type FaceExportRow = { person: string; photo: string | null; names: string[] };

/**
 * `pensieve/faces.json`: one row per person a parent set something for, named
 * by username, with the chosen face's library id and the listed names. No
 * file when no one has a row, so an older house exports exactly as before.
 */
export function exportFaces(db: DB, text?: TextNormalization): ExportFile[] {
  const rows = db.query<FaceRow & { who: string }, []>(
    // guests: export/restore/migration: a row names its person by username
    `SELECT f.user_id, f.person_id, f.names, COALESCE(u.username, u.name) AS who
       FROM pensieve_faces f JOIN users u ON u.id = f.user_id ORDER BY who, f.user_id`,
  ).all();
  if (!rows.length) return [];
  const out: FaceExportRow[] = rows.map((row) => ({
    person: row.who,
    photo: row.person_id,
    names: (JSON.parse(row.names) as string[]).map((name, index) => (text ? text.line(name, `${FILE}:${row.who}:${index}`) : name)),
  }));
  return [{ path: FILE, content: `${JSON.stringify(out, null, 2)}\n` }];
}

/** Reads exactly the files named in `FILES`; called inside Pensieve's one restore transaction. */
export function restoreFaces(db: DB, files: readonly ExportFile[], people: RestorePeople, _text: TextNormalization): void {
  const content = fileText(files, FILE);
  if (content === undefined) return;
  const seen = new Set<string>();
  const rows = jsonRows(content, FILE).map((row, index) => {
    const where = `${FILE} row ${index}`;
    if (!exactKeys(row, ['person', 'photo', 'names'])) throw new Error(`${where} is malformed`);
    const userId = people.byUsername(row.person) ?? people.byName(row.person) ?? undefined;
    // A member a parent later made a guest keeps her row (the live table does), so it restores whatever her role is now.
    if (!userId) throw new Error(`${where} names no one in the family`);
    if (seen.has(userId)) throw new Error(`${where} repeats a person`);
    seen.add(userId);
    const photo = row.photo === null ? null : uuid(row.photo);
    if (row.photo !== null && photo !== row.photo) throw new Error(`${where} names no face in the photo library`);
    let names: string[];
    try {
      names = cleanNames(row.names);
    } catch {
      throw new Error(`${where} has a name a parent could not have listed`);
    }
    if (JSON.stringify(names) !== JSON.stringify(row.names)) throw new Error(`${where} has a name a parent could not have listed`);
    if (photo === null && names.length === 0) throw new Error(`${where} says nothing`);
    return { userId, photo, names };
  });
  for (const row of rows) {
    db.query('INSERT INTO pensieve_faces (user_id, person_id, names) VALUES (?, ?, ?)').run(row.userId, row.photo, JSON.stringify(row.names));
  }
}
