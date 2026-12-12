/**
 * The client talks to exactly the same HTTP API an agent would (ISC-43).
 * There is no privileged path in here — no direct database access, no special
 * header the UI gets and a token holder does not.
 */

import { musicFailure, MusicRequestError } from './music-errors.ts';
import { ANSWERED_AS_HEADER } from '../../shared/answered-as.ts';
import {
  admit, arrived, captured, capturing, carriesOwnCredential, documentRetired, identityEpoch, refused, sending, sessionWriteEnded,
  settled, setRefresher, ticket, unreachable, wrote, type Sending,
} from './kept.ts';
import type { TasksKeeperPayload, TasksRecordPayload, SavedTask } from '../../server/modules/tasks/index.ts';
import type { TaskRule } from '../../shared/tasks-words.ts';
import type { ChristmasPanelBlock, ChristmasWidget, SeasonPayload } from '../../shared/christmas.ts';
export type { TasksKeeperPayload, TasksFamilyPayload, TasksRecordPayload, SavedTask } from '../../server/modules/tasks/index.ts';
import type { ZoneModeView, ZoneSettings, ZoneControlResponse } from '../../server/modules/tasks/index.ts';
export type { ZoneModeView, ZoneSettings, ZoneControlResponse } from '../../server/modules/tasks/index.ts';
export type AnkiStatus = {
  state: 'not_connected' | 'offline' | 'ok';
  url?: string;
  due?: { new: number; learn: number; review: number };
};
type GCState = Record<string, unknown>;
type GCEntry = Record<string, unknown>;
type GCErrorCode = string;
type GCErrorResponse = { error?: string; code?: GCErrorCode; state?: GCState };
type GCEntriesQuery = Record<string, unknown>;
type GCEntriesResponse = Record<string, unknown>;
type GCDetailQuery = Record<string, unknown>;
type GCDetailResponse = Record<string, unknown>;
type GCDisplayedRevision = Record<string, unknown>;
type GCEntryMutationResponse = Record<string, unknown>;
type GCNoteMutationResponse = Record<string, unknown>;
type GCPageQuery = Record<string, unknown>;
type GCMatchesResponse = Record<string, unknown>;
type GCResolveInput = Record<string, unknown>;
type GCResolveResponse = Record<string, unknown>;
type GCSyncResponse = Record<string, unknown>;
import type { CardNode } from '../../server/modules/scriptorium/study/sanitize.ts';
import type { GuidedView } from '../../server/modules/scriptorium/guided/store.ts';
import type { Answer as GuidedAnswer } from '../../server/modules/scriptorium/guided/rules.ts';
import type { DinnerResult } from '../../server/modules/map/dinner.ts';
export type { GuidedView, TaskView as GuidedTask } from '../../server/modules/scriptorium/guided/store.ts';
export type { Answer as GuidedAnswer } from '../../server/modules/scriptorium/guided/rules.ts';
export type Person = {
  id: string;
  name: string;
  username: string;
  glyph: string;
  role: 'admin' | 'member' | 'guest';
  auth_kind: 'password' | 'pin';
  anki?: 'switching' | 'on';
  /** Present once the Remembrall has switched to the new decks (P10b); `anki` is then never sent. */
  remembrall?: 'decks';
  birthday?: string | null;
  blurb?: string | null;
};

export type DevotionNarration = {
  state: 'dormant' | 'none' | 'ready' | 'absent' | 'over_cap' | 'too_long';
  tts_live: boolean;
  audio?: string;
  message?: string;
};
export type DevotionNarrationSettings = {
  month: string;
  used: number;
  limit: number;
  source: 'env' | 'keeper';
};

export type WellnessDay = {
  day: string;
  sleep_score: number | null;
  activity_score: number | null;
  steps: number | null;
  stress: string | null;
};

/** The complete `/api/people` row; session and picker people are intentionally smaller. */
export type FamilyPerson = Person & {
  slug: string;
  birthday: string | null;
  blurb: string | null;
  sort: number;
  created_at: string;
  wellness?: WellnessDay[];
};

export type NavItem = { label: string; glyph: string; href: string; order: number };

/**
 * Prayers this week (2026-09-30): how many prayers each family member
 * prayed on each of the last seven family days, oldest first, ending today.
 * `count` is null for a day before counting began, which is not the same as 0.
 */
export type PrayerWeekDay = { day: string; count: number | null };
export type PrayerWeek = {
  today: string;
  counting_began: string;
  people: Array<{ person: string; days: PrayerWeekDay[] }>;
};

export type HouseBranding = {
  houseName: string;
  dailyTitle: string;
  coinName: string;
};

export type SessionPayload = {
  user: Person | null;
  nav?: NavItem[];
  /** The house season and this person's theme in it; signed in only (D-season). */
  season?: SeasonPayload;
  branding?: HouseBranding;
  impersonating?: {
    as: { id: string; name: string; glyph: string };
    real: { id: string; name: string };
  };
};

export type NoteKind = 'basic' | 'basic_reversed' | 'cloze' | 'verse';
export type MediaSlot = { image?: string; audio?: string };
export type NoteMedia = { front?: MediaSlot; back?: MediaSlot };

export type Deck = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  created_by: string | null;
  notes: number;
  members: number;
  /** SQLite returns 0/1 for EXISTS, not a boolean. */
  studying: number;
  learn_in_order: boolean;
};

export type BrowserNote = {
  id: string;
  kind: NoteKind;
  reference: string | null;
  text: string;
  prompt: string | null;
  tags: string | null;
  media: string | null;
  masks?: string | null;
  extras?: string | null;
  cards: number;
};

export type MediaRow = { id: string; kind: 'image' | 'audio'; mime: string; ext: string; bytes: number };
export type AiImageModel = 'nano-banana-2' | 'gpt-image-2.6-sunburst';
export type AiImageOutcome = 'unavailable' | 'cap' | 'failed';
export type AiStatus = {
  models: Record<AiImageModel, boolean>;
  remaining_today: number;
  cap: number;
};
export type IllustrateResult = { media_id: string } | { outcome: AiImageOutcome };

export type IlluminatorAiStatus = 'ok' | 'unavailable' | 'declined' | 'failed' | 'cap';
export type IlluminatorPassage = {
  canonical: string;
  verses: { n: number; text: string }[];
  existing: { note_id: string; reference: string | null } | null;
};
export type IlluminatorComponentKind =
  | 'recite'
  | 'ladder'
  | 'first-letters'
  | 'chain'
  | 'scramble'
  | 'illumination'
  | 'question';
export type IlluminatorComponent = {
  id: string;
  kind: IlluminatorComponentKind;
  template: string;
  prompt: string;
  answer: string;
  text: string;
  caption: string;
  set_aside: boolean;
  edited: boolean;
};
export type IlluminatorLearner = {
  id: string;
  name: string;
  glyph: string;
  checked: boolean;
  member: boolean;
};
export type IlluminatorDraft = {
  id: string;
  reference: string;
  status: 'draft' | 'approved';
  created_by: string;
  created_at: string;
  updated_at: string;
  payload: {
    version: 1;
    passage: Pick<IlluminatorPassage, 'canonical' | 'verses'>;
    verse: {
      kind: 'verse';
      reference: string;
      text: string;
      masks: number[][];
      extras: Record<string, unknown>;
    };
    components: IlluminatorComponent[];
    learners: IlluminatorLearner[];
    question_status: IlluminatorAiStatus;
    art_status: IlluminatorAiStatus;
    illustration_media_id: string | null;
    image_model: AiImageModel;
    custom_prompt?: string | null;
  };
};
export type IlluminatorDraftPatch = {
  action?: 'regenerate' | 'illustrate';
  model?: AiImageModel;
  component_id?: string;
  set_aside?: boolean;
  prompt?: string;
  answer?: string;
  user_id?: string;
  checked?: boolean;
};
export type IlluminatorApproveResult = {
  id: string;
  status: 'approved';
  notes: string[];
  cards: number;
  learners: string[];
};

export type NoteDraft = {
  kind: NoteKind;
  prompt?: string;
  text: string;
  reference?: string;
  tags?: string;
  media?: NoteMedia;
};

export type NotePreviewDraft = NoteDraft & {
  masks?: number[][];
  extras?: Record<string, unknown>;
};

export type RenderedCard = {
  prompt: string;
  answer: string;
  caption: string;
  hidden: string[];
  /** `read` is the verse ladder's bottom rung: the passage whole, one button. */
  mode: 'recall' | 'name' | 'cloze' | 'basic' | 'scramble' | 'read';
  slips?: string[];
  order?: number[];
  media?: NoteMedia;
};

export type StudiedToday = { reviews: number; minutes: number };
/** `guided`: passages the guided practice would serve from this deck today. */
export type DeckStudy = { id: string; name: string; due: number; fresh: number; guided?: number };

export function formatStudiedToday(today: StudiedToday): string {
  if (today.reviews === 0) return '0 · 0 min';
  if (today.minutes < 1) return `${today.reviews} · under a minute`;
  return `${today.reviews} · ${Math.round(today.minutes)} min`;
}

export function formatDeckStudy(deck: DeckStudy): string {
  const practice = deck.guided ? ` · ${deck.guided} to practise` : '';
  return `${deck.due} due · ${deck.fresh} new${practice}`;
}

export type AnkiWidget = { mode: 'anki'; due: number | null; status: AnkiStatus | { state: 'switching' } };
/** After the switch (tracked issue ISC-18): the sum of her deck list numbers, and the deck list's door. */
export type StudyWidget = { mode: 'study'; decks: number; waiting: number; href: string };
export type ScriptoriumWidget = {
  mode?: undefined;
  due: number;
  mastered: number;
  studied_today: StudiedToday;
  decks: DeckStudy[];
  verses: number;
};

export type PrayerVisibility = 'family' | 'adults' | 'private' | 'people';
export type PrayedBy = { id: string; name: string; glyph: string };
export type PrayerUpdate = {
  id: string;
  request_id: string;
  author: string | null;
  author_name: string | null;
  body: string;
  created_at: string;
  created_on: string;
};
export type PrayerNote = PrayerUpdate;
export type PrayerNoteAuthor = {
  id: string | null;
  name: string;
};
export type PrayerAudienceInput = {
  visibility?: PrayerVisibility;
  readers?: string[];
  subject_can_see?: boolean;
};
export type PrayerList = 'family' | 'church' | 'friends';
export type PrayerEditInput = PrayerAudienceInput & { need?: string; list?: PrayerList; subject_user_id?: string; subject_name?: string };
export type PrayerCarried = {
  people: number;
  times: number;
  /** Named counts belong only to answered prayers; guests stay anonymous. */
  by?: Array<{ user_id: string; name: string; times: number }>;
  others_times?: number;
};
export type PrayerBase = {
  you_gap?: { stage: number; next_due: string; reset_day: string | null };
  pin?: { since: string } | null;
  can_pin?: boolean;
  id: string;
  list: PrayerList;
  subject_user_id: string | null;
  subject_name: string | null;
  need: string;
  asked_by: string | null;
  visibility: PrayerVisibility;
  /** These two walls are returned only to the person who asked. */
  readers?: string[];
  subject_can_see?: boolean;
  state: 'active' | 'answered' | 'retired';
  answer: string | null;
  answered_by: string | null;
  answered_on: string | null;
  created_at: string;
  updated_at: string;
  asked_on: string;
  family_today: string;
  asked_days: number;
  /** Asking-to-answer family-day span, present only after an answer. */
  carried_days?: number;
  carried: PrayerCarried;
  you_last_prayed: string | null;
  about_you: boolean;
  you_asked: boolean;
  prayed_today: PrayedBy[];
  /** Set only on a request in a prayer folder (#151): its folder and the name it sits under. */
  folder_id?: string;
  name_id?: string;
};
export type Prayer = PrayerBase & {
  /** The list carries one quiet line, never the full child collection. */
  latest_update: PrayerUpdate | null;
  /** Author presence only: note bodies never ride in a list payload. */
  note_authors: PrayerNoteAuthor[];
};
export type PrayerDetail = PrayerBase & {
  /** The detail read carries the full history, oldest first. */
  updates: PrayerUpdate[];
  notes: PrayerNote[];
};
/** Who passed your house-prayer or ask card "prayed" today, signed in as themselves (Phase 48). Today only. */
export type PrayedFor = { people: PrayedBy[]; when: 'this morning' | 'today' | 'tonight' } | null;
export type PrayerWidget = {
  carrying: number;
  today: { dealt: boolean; cards: number; prayed: number; done: boolean; left?: number };
  /** "<names> prayed for you this morning", as data; null when nobody has today. */
  prayed_for_you?: PrayedFor;
  /** True when this person has no ask: "What can your family pray for you?" */
  ask_prompt?: boolean;
  /** tracked issue: the urgent requests this person can read, newest mark first. Absent when there are none. */
  urgent?: PrayerUrgentItem[];
};
/** One urgent request on Today. `can_change`, `through` and `comes_off_tomorrow` reach only its asker and the parents. */
export type PrayerUrgentItem = {
  id: string; subject_user_id: string | null; subject_name: string | null; subject: string | null; need: string; list: string;
  latest_update: PrayerUpdate | null; prayed: boolean; since: string;
  can_change?: true; through?: string; comes_off_tomorrow?: boolean;
};
/** GET /requests/:id/urgent. `readers` and `others` (unnamed guests) only when `can_change`. */
export type PrayerUrgentState = {
  urgent: { since: string; through?: string; comes_off_tomorrow?: boolean } | null; can_change: boolean;
  readers?: PrayedBy[]; others?: number;
};
/** tracked issue: a prayer folder as one of its readers sees it (GET /folders, GET /folders/:id). `shared_with` and the
 *  maker are named in the viewer's own words; `names` counts its live names. */
export type PrayerFolderSummary = {
  id: string; name: string; mine: boolean; maker: PrayedBy; shared_with: PrayedBy[]; names: number; created_at: string;
};
/** One live name in a folder, with its open requests under it (each the ordinary list shape). `you_last_prayed` is the
 *  viewer's own last family day on the name, null until she prays it; nobody else's day is ever sent (P6c). */
export type PrayerFolderName = { id: string; name: string; created_at: string; you_last_prayed: string | null; requests: Prayer[] };
/** tracked issue (P6c): what setting a name down or erasing it will take, as the server counts it. Sent back unchanged. */
export type PrayerNameSetDownConfirm = { open_requests: number };
export type PrayerNameEraseConfirm = { requests: number; cannot_be_undone: true };
export type PrayerFolderPage = {
  folder: PrayerFolderSummary;
  names: PrayerFolderName[];
  set_down_names: Array<{ id: string; name: string; created_at: string; set_down_at: string | null }>;
};
/** tracked issue (P6b): a request in a girl's folder as a parent reads it at the Keeper's desk (GET /desk/folders/:id):
 *  its words, who asked it, and every update and note. It carries no control and none of the parent's own marks. */
export type PrayerDeskRequest = {
  id: string; folder_id: string; name_id: string; subject_name: string; need: string; state: Prayer['state'];
  asked_by: string | null; created_at: string; updated_at: string; asked_on: string; family_today: string; asked_days: number;
  updates: PrayerUpdate[]; notes: PrayerNote[];
};
export type PrayerDeskFolderPage = {
  folder: PrayerFolderSummary;
  names: Array<{ id: string; name: string; created_at: string; requests: PrayerDeskRequest[] }>;
  set_down_names: Array<{ id: string; name: string; created_at: string; set_down_at: string | null }>;
};
export type PrayerBookMarks = { prayed: Record<string, PrayedBy[]> };
/** A person's one current "pray for me" line. Never its history. */
export type PrayerAsk = { id: string; text: string; since: string };
export type PrayerPraise = {
  id: string; words: string; created_at: string; date: string;
  subject: { id: string | null; name: string; glyph: string | null };
  added_by: PrayedBy | null;
  can_remove: boolean;
};
export type PrayerFamilyPersonSection = {
  key: string; kind: 'person'; person: PrayedBy; you: boolean;
  ask: PrayerAsk | null; prayed_for: PrayedFor; can_pray: boolean; requests: Prayer[];
};
export type PrayerFamilyListSection = { key: 'others' | 'church' | 'friends'; kind: 'others' | 'church' | 'friends'; label: string; requests: Prayer[] };
export type PrayerFamilySection = PrayerFamilyPersonSection | PrayerFamilyListSection;
export type PrayerFamilyRequests = { house_prayer: string; ask_prompt: boolean; sections: PrayerFamilySection[] };
export type PrayerFamilyPraise =
  | { kind: 'answered'; date: string; id: string; request: Prayer }
  | { kind: 'praise'; date: string; id: string; praise: PrayerPraise };
export type PrayerSetDown = {
  id: string; need: string; subject_user_id: string | null; subject_name: string | null; asked_by: string | null;
  list: PrayerList; visibility: PrayerVisibility; asked_on: string; set_down_on: string;
};
export type PrayerPronouns = { object: 'her' | 'him'; possessive: 'her' | 'his' };
export type PrayerHouse = {
  text: string; slots: string[]; updated_at: string; updated_by: { id: string; name: string } | null;
  people: Array<{ person: PrayedBy; pronouns: PrayerPronouns; text: string }>;
};
export type PrayerAskLine = {
  id: string; text: string; created_at: string; replaced_at: string | null; current: boolean;
  author: { id: string | null; name: string } | null;
};
export type PrayerSessionCard = {
  can_undo?: boolean;
  detail?: {
    /** Null on an ask card: an ask keeps no tally of its own. */
    times: number | null; days: number;
    prayed_today: Array<{ id: string; name: string; glyph: string; count: number }>;
    updates: Array<{ id: string; body: string; created_at: string; author_name?: string | null }>;
    notes: Array<{ id: string; body: string; created_at: string; author_name?: string | null }>;
  };
  pos: number;
  /** 'name' is a folder deck's name card (#151). */
  kind: 'book' | 'request' | 'gc' | 'answered' | 'person' | 'ask' | 'praise' | 'name';
  list: string;
  /** A folder deck's card: the folder it was dealt from. */
  folder?: { id: string; name: string };
  /** A name card: the name, and how many open requests sit under it. */
  name?: { id: string; name: string; folder_id: string; open_requests: number };
  outcome: 'prayed' | 'skipped' | null;
  slug?: string;
  request?: Prayer;
  entry?: GCEntry;
  reopened?: boolean;
  /** Person and ask cards: who the card is for, in the viewer's words. */
  person?: PrayedBy;
  /** Person card: the house prayer with this person's name and pronouns filled in. */
  house_prayer?: string;
  /** Person card: who prayed for this person today. */
  prayed_for?: PrayedFor;
  /** Ask card: the person's current ask. */
  ask?: PrayerAsk;
  /** Ask card: who passed this ask card "prayed" today. */
  prayed_today?: PrayedBy[];
  /** Praise card: the thank-you, shown once. */
  praise?: PrayerPraise;
};
export type PrayerSessionToday = {
  day: string; cards: PrayerSessionCard[]; done: boolean; more: number; last_undo_pos?: number | null;
  ask_prompt?: boolean; prayed_for_you?: PrayedFor;
};
/** A prayer folder's own deck today (#151): up to five cards a sitting, Keep going for five more. */
export type PrayerFolderDeck = {
  day: string; folder: { id: string; name: string }; cards: PrayerSessionCard[]; done: boolean; more: number; last_undo_pos: number | null;
};
export type PrayerScheduleKind = 'every' | 'days' | 'often' | 'date' | 'chosen';
export type PrayerBookSchedule = { prayer: string; kind: PrayerScheduleKind; days: string | null; date: string | null; since: string };
export type PrayerSessionSettings = {
  swipe_right_prayed?: boolean;
  counts: Partial<Record<'prayers' | PrayerList | 'gc', number>>;
  switches: { new_first: boolean; answered: boolean };
  schedules: PrayerBookSchedule[] | null;
  can_edit_counts: boolean;
  /** #151: each folder's daily number (0 to 5) and how many of its cards are due; base plus each lesser of the two is the daily total. */
  folders?: PrayerFolderNumbers;
};
export type PrayerFolderNumbers = { base: number; items: Array<{ id: string; name: string; daily: number; due: number }> };

export type OwlTrinket = { key: string; label: string; glyph: string; at: number };
export type OwlCare = {
  resting: boolean;
  hungry: boolean;
  ruffled: boolean;
  fed_at: string | null;
  preened_at: string | null;
  feeds: number;
  preens: number;
  flights: number;
  trinkets: {
    earned: OwlTrinket[];
    next: { trinket: OwlTrinket; needs: number } | null;
  };
};
export type Owl = {
  user_id: string;
  portrait: 1 | 2 | 3 | 4;
  name: string;
  care?: { resting: boolean; hungry: boolean; ruffled: boolean; flights: number };
};
export type LetterStamp = { g: string; slot: number };
export type PositionedStamp = {
  id: string;
  type: 'stamp';
  x: number;
  y: number;
  g: string;
  rotation?: number;
};
export type PositionedText = {
  id: string;
  type: 'text';
  x: number;
  y: number;
  text: string;
};
export type LetterObject = PositionedStamp | PositionedText;
export type InkStroke = { p: [number, number][] };
export type LetterInk = { strokes: InkStroke[]; offset?: [number, number] };
export type Letter = {
  id: string;
  sender: string;
  audience: string;
  body_text: string | null;
  ink: LetterInk | null;
  stamps: { placed: LetterStamp[] } | null;
  objects?: { objects: LetterObject[] };
  voice: { media_id: string; seconds: number } | null;
  carried_by: string | null;
  sent_at: string;
  deliver_at: string;
  opened?: boolean;
  opened_day?: string | null;
};
export type OutboxLetter = Letter & {
  status: 'flying' | 'landed' | 'opened' | 'everyone';
  landed?: string;
};
export type Mailbox = {
  owl: Owl | null;
  care: OwlCare | null;
  owl_away: boolean;
  flying_to: string | null;
  flights_in: number;
  sealed: (Letter & { landed: string })[];
  broadcasts: Letter[];
  chest_count: number;
};
export type OwleryWidget = { sealed: number };
export type CopyworkRep = {
  id: string;
  assignment_id: string;
  n: number;
  completed_at: string;
  duration_ms: number;
  chars: number;
};
export type CopyworkAssignment = {
  id: string;
  user_id: string;
  user_name: string;
  reference: string;
  text: string;
  reps_assigned: number;
  assigned_by: string | null;
  assigned_by_name: string | null;
  created_at: string;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancelled_by_name: string | null;
  reps: CopyworkRep[];
  reps_done: number;
  total_duration_ms: number;
  completed_at: string | null;
  status: 'active' | 'complete' | 'cancelled';
};
export type CopyworkWidget = {
  assignments: Pick<
    CopyworkAssignment,
    'id' | 'reference' | 'text' | 'reps_done' | 'reps_assigned'
  >[];
};
export type MapWidget = { candles: number; quiet: boolean };
export type MapRoom = {
  id: string;
  label: string;
  cx: number;
  cy: number;
  temp?: number;
  motionRecent?: boolean;
  someone?: boolean;
};
export type MapRoomCrop = { x: number; y: number; w: number; h: number };
export type MapRoomArt = {
  crop: MapRoomCrop;
  art: string;
};
export type MapMediaAction = 'play' | 'pause' | 'next' | 'volume_up' | 'volume_down';
export type MapRemoteCommand =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'select'
  | 'menu'
  | 'home'
  | 'play_pause';
export type MapRemoteDriveBy = 'adults' | 'all';
export type MapRemote = {
  entity_id: string;
  drive_by: MapRemoteDriveBy;
  may_drive: boolean;
  now_playing: {
    title: string;
    artist: string;
    state: string;
  } | null;
};
export type MapDevice = {
  entity_id: string;
  kind: 'light' | 'switch' | 'media' | 'camera' | 'door' | 'motion' | 'temp';
  room: string | null;
  floor: 1 | 2 | null;
  x: number | null;
  y: number | null;
  hero: 0 | 1;
  room_x: number | null;
  room_y: number | null;
  display_name: string;
  state: string;
  extra?: {
    title?: string;
    artist?: string;
    open?: boolean;
    remote?: MapRemote;
    artwork?: string | null;
    group_members?: string[];
    speaker?: boolean;
    tv_audio?: boolean;
    unit?: string;
  };
};
export type MapCommandResult =
  | { ok: true; entity?: MapDevice }
  | {
      ok: false;
      reason: string;
      message: string;
      retryAfterMs?: number;
    };
export type MapMappingDevice = Omit<MapDevice, 'state' | 'extra'> & {
  hidden: boolean;
  drive_by?: MapRemoteDriveBy;
  placed_by: string | null;
  named_by: string | null;
  updated_at: string;
};
export type MapRefreshReport = {
  inserted: number;
  existing: number;
  renamed: number;
  missing: string[];
};
export type MapSpellCastBy = 'adults' | 'all';
export type MapSpellVerb =
  | 'scene.turn_on'
  | 'script.turn_on'
  | 'automation.trigger';
export type MapSpell = {
  id: number;
  entity_id: string;
  display_name: string;
  glyph: string;
  sort: number;
  cast_by: MapSpellCastBy;
  zone: string | null;
};
export type MapSpellZone = {
  id: string;
  label: string;
  kind: 'area' | 'room';
};
export type MapSpellCandidate = {
  entity_id: string;
  display_name: string;
  domain: 'scene' | 'script' | 'automation';
};
export type MapSpellPatch = {
  display_name?: string;
  glyph?: string;
  cast_by?: MapSpellCastBy;
  sort?: number;
  zone?: string | null;
};
export type MapMapping = {
  floors: {
    floor: 1 | 2;
    rooms: MapRoom[];
  }[];
  devices: MapMappingDevice[];
  roomArt: Record<string, MapRoomArt>;
  spells: MapSpell[];
  spellZones: MapSpellZone[];
  spellEntities: MapSpellCandidate[];
};
export type MapMappingPatch = {
  entity_id: string;
  room?: string | null;
  floor?: 1 | 2 | null;
  x?: number | null;
  y?: number | null;
  hero?: 0 | 1;
  room_x?: number | null;
  room_y?: number | null;
  hidden?: boolean;
  display_name?: string;
  drive_by?: MapRemoteDriveBy;
};
export type MapLiveState = {
  floors: {
    floor: 1 | 2;
    rooms: MapRoom[];
  }[];
  devices: MapDevice[];
  dogs: {
    room: string;
    at: string | null;
    mode: 'awake' | 'resting' | 'den';
  } | null;
  roomArt: Record<string, MapRoomArt>;
  spells: MapSpell[];
  spellZones: MapSpellZone[];
};
export type MapState = MapLiveState & { dinner?: { ready: boolean } };
export type MapControls = {
  version: 1;
  server_time: string;
  sync: { mode: 'push' | 'poll' | 'offline'; fresh: boolean; last_success: string | null };
  devices: MapDevice[];
  spells: MapSpell[];
  environment: {
    timezone: string;
    sun: { state: string; elevation: number | null; azimuth: number | null; next_rising: string | null; next_setting: string | null } | null;
    weather: { state: string; temperature: number | null; unit: string | null; humidity: number | null; wind_speed: number | null; wind_unit: string | null; observed_at: string | null; source: string; stale: boolean } | null;
  };
  music: { available: boolean; message: string | null; speakers: string[]; topology: string };
};
export type MapMusicItem = { selection: string; title: string; artist: string; type: 'track' | 'playlist' };
export type MapMusicPage = { ok: true; items: MapMusicItem[]; next_offset: number | null };
export type MapMusicResult = { ok: true; outcome: 'confirmed' | 'unknown' | 'partial'; affected: string[]; message?: string }
  | { ok: false; message: string; reason: string; retryAfterMs?: number };
export function isMapSpeakerCandidate(id: string): boolean {
  return ['unnamed_room_2', 'tv_speaker', 'master_bedroom', 'kitchen', 'study', 'unnamed_room', 'unnamed_room_3'].some(name => id === `media_player.${name}`);
}
/** One day ahead on the wall (run ISA wall-kit F3, ISC-31): the sky in a word, the high and the low. */
export type MapWeatherDay = { day: string; condition: string; high: number | null; low: number | null };
/** The wall's weather (F3, ISC-30 to ISC-33): now, with its age, and the days ahead. Lane D3 fills it. */
export type MapWeather = {
  now: { condition: string; temperature: number | null; unit: string | null; observed_at: string | null; stale: boolean } | null;
  forecast: MapWeatherDay[];
  /** When the house gave the forecast, or null with none; the wall withholds a forecast held over two hours (ISC-32). */
  forecast_at: string | null;
};
export type MapPanelBlock = MapLiveState & { weather?: MapWeather };
export type TrainingMeal = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export type TrainingTrackerSet = {
  id: string;
  sort: number;
  movement: string;
  weight: number | null;
  reps: number;
};
export type TrainingMovement = {
  id: string;
  sort: number;
  name: string;
  scheme: string | null;
  notes: string | null;
  sets_target: number | null;
  rep_min: number | null;
  rep_max: number | null;
  done: boolean;
  sets: TrainingTrackerSet[];
  next_up?: boolean;
  last?: {
    weight: string | number | null;
    reps: string | number | null;
  };
};
export type TrainingPlanMovement = {
  id: string;
  sort: number;
  name: string;
  scheme: string | null;
  notes: string | null;
  sets_target: number | null;
  rep_min: number | null;
  rep_max: number | null;
};
export type TrainingRoutine = {
  id: string;
  name: string;
  description: string | null;
  created_by: string | null;
  created_at: string;
  archived_at: string | null;
  movements: TrainingPlanMovement[];
};
export type TrainingRoutineMovementInput = {
  id?: string;
  name: string;
  scheme: string | null;
  notes: string | null;
  sets_target: number | null;
  rep_min: number | null;
  rep_max: number | null;
};
export type TrainingRoutineInput = {
  name: string;
  description: string | null;
  movements: TrainingRoutineMovementInput[];
};
export type TrainingAssignment = {
  id: string;
  days: string | null;
  today_done: boolean;
  routine: {
    id: string;
    name: string;
    description: string | null;
    movements: TrainingMovement[];
  };
};
export type TrainingPerson = {
  id: string;
  slug: string;
  name: string;
  glyph: string;
  assignment: {
    id: string;
    days: string | null;
    routine: { id: string; name: string };
  } | null;
  walking_today_minutes?: number;
  walking_week_minutes?: number;
  target_grams?: number;
  switches: Record<TrainingFeature, boolean>;
};
export type TrainingFeature = 'weight' | 'calories';
export type TrainingWeightFace = {
  today_lbs?: number;
  latest_lbs?: number;
};
export type TrainingFoodEntry = {
  id: string;
  user_id: string;
  day: string;
  meal: TrainingMeal;
  name: string;
  kcal: number;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  food_id: string | null;
  grams: number | null;
  logged_at: string;
};
export type TrainingCaloriesFace = {
  entries: TrainingFoodEntry[];
  today: {
    eaten: number;
    burned?: number;
    deficit?: number;
  };
};
export type TrainingFoodPortion = { label: string; grams: number };
export type TrainingFood = {
  id: string;
  name: string;
  kcal: number;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  portions: TrainingFoodPortion[];
  source: 'foundation' | 'sr_legacy';
};
export type TrainingState = {
  assignment: TrainingAssignment | null;
  meals: TrainingMeal[];
  walking_today_minutes?: number;
  walking_week_minutes?: number;
  target_grams?: number;
  weight?: TrainingWeightFace;
  calories?: TrainingCaloriesFace;
  routines?: TrainingRoutine[];
  people?: TrainingPerson[];
};
export type SchoolBook = {
  id: string;
  title: string;
  author: string | null;
  source_hint: string | null;
};
export type SchoolAssessment = {
  id: string;
  narration_id: string;
  grade: string;
  feedback: string;
  reading_resolved: string | null;
  source_confidence: 'declared' | 'tagged' | 'inferred' | null;
  mismatch: number;
  graded_by: string;
  graded_at: string;
  override_grade: string | null;
  override_note: string | null;
  overridden_by: string | null;
  overridden_at: string | null;
};
export type SchoolNarrationStatus = 'recorded' | 'transcribed' | 'graded' | 'stt_failed';
export type SchoolNarrationRecord = {
  id: string;
  user_id: string;
  book_id: string | null;
  declared_reading: string | null;
  mode: 'oral' | 'typed';
  media_id: string | null;
  status: SchoolNarrationStatus;
  transcript: string | null;
  stt_meta: string | null;
  retake_of: string | null;
  created_at: string;
  transcribed_at: string | null;
  graded_at: string | null;
};
export type SchoolNarration = SchoolNarrationRecord & {
  assessment: SchoolAssessment | null;
  effective_grade: string | null;
};
export type SchoolState = {
  enabled: boolean;
  stt_live: boolean;
  narrations: SchoolNarration[];
  books: SchoolBook[];
  doctrine: { version: number } | null;
  oldest_ungraded_at: string | null;
};
export type SchoolNarrationInput = {
  audio: Blob;
  client_id: string;
  book_id?: string;
  declared_reading?: string;
  retake_of?: string;
  filename: string;
};
export type SchoolTypedNarrationInput = {
  text: string;
  client_id: string;
  book_id?: string;
  declared_reading?: string;
  retake_of?: string;
  clear_draft?: boolean;
};
export type SchoolDraft = {
  book_id: string | null;
  declared_reading: string | null;
  body: string;
  rev: number;
  updated_at: string;
};
export type SchoolDraftInput = {
  body: string;
  rev: number;
  book_id?: string | null;
  declared_reading?: string | null;
};
export class SchoolDraftConflictError extends Error {
  readonly status = 409;

  constructor(
    message: string,
    readonly draft: SchoolDraft | null,
  ) {
    super(message);
    this.name = 'SchoolDraftConflictError';
  }
}
export type SchoolKeeperStudent = {
  id: string;
  name: string;
  glyph: string;
  enabled: boolean;
  updated_at: string | null;
};
export type SchoolKeeperBook = SchoolBook & {
  archived_at: string | null;
  created_at: string;
};
export type SchoolDoctrine = {
  version: number;
  content: string;
  revised_by: string;
  note: string | null;
  created_at: string;
};
export type SchoolKeeperAssessment = SchoolAssessment & {
  parent_note: string | null;
};
export type SchoolKeeperNarration = SchoolNarrationRecord & {
  student: { id: string; name: string; glyph: string };
  book: (SchoolBook & { archived_at: string | null }) | null;
  assessment: SchoolKeeperAssessment | null;
  effective_grade: string | null;
};
export type SchoolKeeperState = {
  students: SchoolKeeperStudent[];
  books: SchoolKeeperBook[];
  doctrine: { current: SchoolDoctrine | null; history: SchoolDoctrine[] };
  narrations: SchoolKeeperNarration[];
  notify: {
    configured: boolean;
    pending: number;
    oldest_pending_s: number | null;
    last_error: string | null;
    stalled: number;
  };
};
export type SchoolBookInput = {
  title: string;
  author?: string | null;
  source_hint?: string | null;
};
export type SchoolBookPatch = Partial<SchoolBookInput> & { archived?: boolean };
export type SchoolOverrideResult = {
  assessment: SchoolKeeperAssessment;
  effective_grade: string;
};
export type SchoolWidget = {
  enabled: boolean;
  admin?: boolean;
  latest_grade: {
    grade: string;
    student_name: string;
    reading: string;
    graded_at: string;
  } | null;
};
export type TrainingWidget = { session: string };
export type GroceryWidget = { needs: number };

// ── The Calendar (module `calendar`) — THE SHARED CONTRACT. The server module and both client
// lanes build against exactly these shapes; change them here first, never in a lane. ──
export type CalendarFeedId = 'family' | 'work';
export type CalendarFeedState = 'not_connected' | 'connected' | 'disconnected' | 'paused';
export type CalendarFeed = {
  id: CalendarFeedId;
  /** 'Family' for the family feed; the bound person's label for work, e.g. 'Dad · work'. */
  label: string;
  /** The work feed is bound to a person; the family feed belongs to the house. */
  person: { id: string; name: string } | null;
  state: CalendarFeedState;
  account_email: string | null;
  /** ISO. null until the first successful sync. */
  last_synced_at: string | null;
  last_error: string | null;
  /** No successful sync within STALE_AFTER (2 h), or never synced. */
  stale: boolean;
};
export type CalendarEvent = {
  /** `${feed}:${googleEventId}` */
  id: string;
  feed: CalendarFeedId;
  title: string;
  location: string | null;
  all_day: boolean;
  /** ISO instants for timed events; null for all-day. */
  start: string | null;
  end: string | null;
  /** YYYY-MM-DD for all-day events (end_date EXCLUSIVE, as Google sends it); null for timed. */
  start_date: string | null;
  end_date: string | null;
  /** Every BURROW_TZ-local calendar day the event touches, ascending. The grid places by this. */
  days: string[];
  /** Clock labels in BURROW_TZ, e.g. '2:00 PM'; null for all-day. */
  start_label: string | null;
  end_label: string | null;
  /**
   * Who added it at the kitchen wall, by the name the viewer calls them; absent
   * on an event the wall did not add (run ISA wall-kit, ISC-62).
   */
  added_by?: { name: string } | null;
};
/** One countdown on the wall (run ISA wall-kit F4). */
export type CalendarCountdown = {
  id: string;
  /** What it counts to, in words: "Maya's birthday", "Summer Trip". Never an age or a year (ISC-106). */
  label: string;
  /** The day it counts to, YYYY-MM-DD in BURROW_TZ. */
  date: string;
  /** Whole house days from today to `date`: 0 is today (ISC-39). */
  days_left: number;
  /** The time left in words: "4 days", "Tomorrow", "Today!" (ISC-37). */
  words: string;
  /** Found by itself (a birthday, Christmas Day) rather than added by a parent or Pat (ISC-34, ISC-35). */
  auto: boolean;
};
/**
 * Whether the wall may add an event now (ISC-144), how many more this hour
 * (ISC-126), how many earlier adds are still not sure (ISC-141), and why not.
 */
export type CalendarWallAdds = { allowed: boolean; left_this_hour: number; not_sure: number; why_not: string | null };

/** The parents' view (the calendar's `/wall` route): the adding, and the wall's Google account in words. */
export type CalendarWallState = CalendarWallAdds & {
  /** The parents' switch itself, "the wall may add events", whatever else stops an add (H2). */
  switch_on: boolean;
  writer: { state: 'not_set_up' | 'unchecked' | 'ready' | 'refused' | 'busy'; reason: string | null; role: string | null };
};
/** Pat's newest voice add while its Undo still stands (ISC-63). */
export type CalendarVoiceAdd = { id: string; until: string; event: Omit<CalendarEvent, 'location'> };
export type CalendarPill = {
  kind: 'busy' | 'free' | 'unknown';
  /** The work feed's person label, e.g. 'Dad'. */
  label: string;
  /** ISO end of the current busy stretch (latest end across overlapping timed events). */
  until: string | null;
  until_label: string | null;
  /** 'Dad is busy until 3:00 PM' · 'Dad is free' · 'Not sure about Dad — last checked 9:40 AM' */
  text: string;
};
export type CalendarDayView = {
  /** YYYY-MM-DD in BURROW_TZ. */
  date: string;
  /** That day's events: all-day first, then by start. */
  events: CalendarEvent[];
  pill: CalendarPill;
  /** Oldest last_synced_at across connected feeds; null when nothing is connected. */
  synced_at: string | null;
  stale: boolean;
  feeds: CalendarFeed[];
  /** The wall panel only, never the widget or `/today`: the day's countdowns, nearest first. */
  countdowns?: CalendarCountdown[];
  /** The wall panel only: the wall's adding, on or off. */
  adds?: CalendarWallAdds;
  /** The wall panel only: Pat's newest add while it can be undone, or null. */
  voice_add?: CalendarVoiceAdd | null;
};
export type CalendarState = {
  feeds: CalendarFeed[];
  now: string;
  tz: string;
  synced_at: string | null;
  stale: boolean;
  stale_after_ms: number;
};
export type CalendarRange = {
  from: string;
  to: string;
  tz: string;
  events: CalendarEvent[];
  synced_at: string | null;
  stale: boolean;
  feeds: CalendarFeed[];
};
// ── The Telly (module `telly`) — THE SHARED CONTRACT. The server module and every client
// lane build against exactly these shapes; change them here first, never in a lane. ──
/** The category is the Plex LIBRARY, never a label or a per-title curation. */
export type TellyCategory = 'family' | 'educational' | 'movies' | 'shows' | 'other';
export type TellyDaypart = 'weekday' | 'weekend';
export type TellyBudgetKind = 'pool' | 'person';
export type TellyPlayerState = 'playing' | 'paused' | 'buffering';
export type TellyWindow = {
  daypart: TellyDaypart;
  /** HH:MM in BURROW_TZ. */
  open_at: string;
  close_at: string;
  /** '7:00 AM' / '7:30 PM' — the same clock the rest of the house reads. */
  open_label: string;
  close_label: string;
  /** Whether the window is open at the instant this payload was built. */
  open: boolean;
  /**
   * True while these are still the HOUSE hours nobody has changed (D).
   *
   * `set_by IS NULL` is the whole definition: seeding writes the house default
   * with no author, and any save records one. So this answers "has a grown-up
   * ever touched this window", which is what an editor wants to show — not
   * "does it happen to equal the default today", which would flicker as the
   * default changed.
   */
  inherited?: boolean;
};
/**
 * What is left of one category today. `remaining_minutes` is a SERVER fact —
 * rule + tonight's grants − minutes already played — never arithmetic a client
 * is trusted to repeat. `null` on a minute field means unlimited.
 */
export type TellyRemaining = {
  category: TellyCategory;
  /** 'family videos' · 'shows' — the family's word for the category. */
  label: string;
  unlimited: boolean;
  /** The rule's own minutes; null when the rule is unlimited. */
  limit_minutes: number | null;
  /** Minutes added by tonight's grants. */
  granted_minutes: number;
  remaining_minutes: number | null;
};
/**
 * One rule row, for the Keeper's editor. The family surfaces only ever need
 * today's number; a Keeper needs both halves of the week at once.
 */
export type TellyRule = {
  daypart: TellyDaypart;
  category: TellyCategory;
  /** null is unlimited. */
  limit_minutes: number | null;
};
export type TellyBudgetView = {
  id: string;
  kind: TellyBudgetKind;
  name: string;
  /**
   * Whose budget this is — id, name and glyph, so a desk can show a face (A).
   * A POOL belongs to the house and carries none.
   */
  person?: { id: string; name: string; glyph: string };
  /** Today's window. */
  window: TellyWindow | null;
  categories: TellyRemaining[];
  /**
   * BOTH dayparts, present on Keeper surfaces only and absent everywhere else.
   * `open` in `windows` answers "is the clock inside these hours right now",
   * whichever daypart today happens to be, so an editor can show it.
   */
  rules?: TellyRule[];
  windows?: TellyWindow[];
};
/**
 * One live Plex session, as the family may see it. There is deliberately no
 * account and no person here: the pool is watched together, and attributing it
 * to whoever's profile was picked would invent a fact.
 */
export type TellyNowPlaying = {
  device_id: string;
  device: string;
  title: string;
  subtitle: string | null;
  category: TellyCategory;
  label: string;
  state: TellyPlayerState;
  budget_id: string | null;
  /** Five minutes or less left, or five minutes before the window closes. */
  warning: boolean;
  remaining_minutes: number | null;
};
export type TellyPlexStatus = {
  configured: boolean;
  reachable: boolean;
  /**
   * ISO, and its clock label, from the FIRST failed poll of the current outage.
   * Named `_at`, not `_since`: the Daily Bread's ISC-492 sweep reserves the
   * substring `since` across the shared home and panel payloads.
   */
  unreachable_at: string | null;
  unreachable_at_label: string | null;
};
export type TellyState = {
  now: string;
  day: string;
  tz: string;
  plex: TellyPlexStatus;
  budgets: TellyBudgetView[];
  now_playing: TellyNowPlaying[];
  /** The one line the home tile shows. */
  line: string;
};
export type TellyPanelBlock = {
  now: string;
  day: string;
  playing: {
    device: string;
    title: string;
    category: TellyCategory;
    label: string;
    /** Five minutes or less left, or five before closing — the countdown. */
    warning?: boolean;
    remaining_minutes?: number | null;
  }[];
  /** The shared television's remaining minutes; null when no pool exists. */
  pool: TellyBudgetView | null;
  plex: TellyPlexStatus;
  /** Never blank: 'Nothing on', or why. */
  line: string;
};
/** What `POST /rules` hands back — the row as saved (C). */
export type TellyRuleSaved = {
  budget_id: string;
  category: TellyCategory;
  daypart: TellyDaypart;
  minutes: number | null;
  updated_at: string;
};

/** What `POST /window` hands back — the row as saved (C). */
export type TellyWindowSaved = {
  budget_id: string;
  daypart: TellyDaypart;
  open_at: string;
  close_at: string;
  updated_at: string;
};

export type TellyDevice = {
  id: string;
  title: string;
  product: string | null;
  platform: string | null;
  budget_id: string | null;
  budget_name: string | null;
  first_seen_at: string;
  last_seen_at: string;
};
export type TellyLibrary = { id: string; title: string; category: TellyCategory | null };
export type TellyAccount = { id: string; name: string; exempt: boolean };
export type TellyGrant = {
  id: string;
  budget_id: string;
  budget_name: string;
  category: TellyCategory | null;
  kind: 'extend' | 'unlock';
  minutes: number | null;
  day: string;
  set_by: string | null;
  created_at: string;
};
/** A terminate Plex refused — surfaced, never retried in a loop. */
export type TellyStopBroken = {
  session_key: string;
  device_id: string;
  status: number;
  message: string;
  at: string;
};
export type TellyKeeperSession = TellyNowPlaying & {
  session_key: string;
  account_id: string | null;
  account_name: string | null;
  exempt: boolean;
  playing_minutes: number;
};
export type TellyKeeperView = {
  now: string;
  day: string;
  tz: string;
  plex: TellyPlexStatus & {
    server_name: string | null;
    plex_pass: boolean | null;
    /** The NAME of the device the token belongs to. Never the token. */
    token_device: string;
    last_error: string | null;
    poll_ms: number;
  };
  budgets: TellyBudgetView[];
  sessions: TellyKeeperSession[];
  devices: TellyDevice[];
  libraries: TellyLibrary[];
  accounts: TellyAccount[];
  grants: TellyGrant[];
  stop_broken: TellyStopBroken[];
};
export type TellySegment = {
  state: TellyPlayerState;
  started_at: string;
  ended_at: string;
  minutes: number;
};
export type TellyHistoryRow = {
  id: string;
  day: string;
  title: string;
  subtitle: string | null;
  device: string;
  category: TellyCategory;
  label: string;
  budget_id: string | null;
  budget_name: string | null;
  account_name: string | null;
  started_at: string;
  start_label: string;
  playing_minutes: number;
  /** Why 'Plex says 90 and the Burrow says 60' is answerable. */
  segments: TellySegment[];
};
export type TellyHistory = {
  days: number;
  from: string;
  to: string;
  tz: string;
  rows: TellyHistoryRow[];
};
export type MarginPrompt = 'sermon' | 'bread' | 'school' | 'reading';
export type MarginBook = { name: string; chapters: number };
/**
 * A scripture reference the server found in a note's prose. Derived on read,
 * never stored, so it is optional here: a payload that predates the feature is
 * a body with no links, not a broken note.
 */
export type ScriptureLink = {
  start: number;
  end: number;
  text: string;
  reference: string;
  book: string;
  chapter: number;
  verse_from: number | null;
  verse_to: number | null;
};
/** A note from ANOTHER passage whose newest writing points at this one. */
export type MarginMention = {
  note_id: string;
  reference: string;
  book: string;
  chapter: number;
  verse_from: number;
  author: { name: string; glyph: string } | null;
  excerpt: string;
};
export type MarginVerse = {
  n: number;
  text: string;
  mentions?: number;
  mentioned_by?: MarginMention[];
};
export type MarginVersion = {
  id: string;
  body: string;
  written_at: string;
  links?: ScriptureLink[];
};
export type MarginReactionKind = 'heart' | 'pray' | 'fire' | 'laugh';
export type MarginReactions = {
  counts: Record<MarginReactionKind, number>;
  mine: MarginReactionKind[];
  who: Record<
    MarginReactionKind,
    { id: string; name: string; glyph: string }[]
  >;
};
export type MarginNote = {
  id: string;
  reference: string;
  book: string;
  chapter: number;
  verse_from: number;
  verse_to: number;
  author: { id: string; name: string; glyph: string } | null;
  prompted_by: MarginPrompt | null;
  created_at: string;
  parent_id?: string | null;
  reactions?: MarginReactions;
  replies?: MarginNote[];
  versions: MarginVersion[];
  hidden: boolean;
  hidden_at?: string;
  hidden_reason?: string | null;
  hidden_by?: { id: string; name: string } | null;
};
export type MarginChapter = {
  book: string;
  chapter: number;
  display: string;
  verses: MarginVerse[];
  notes: MarginNote[];
  chapter_mentions?: number;
  chapter_mentioned_by?: MarginMention[];
};
export type MarginsWidget = {
  this_week: number;
  latest: {
    reference: string;
    author_name: string | null;
    written_at: string;
  } | null;
};
export type TaskPart = 'anytime' | 'morning' | 'afternoon' | 'evening';
export type TaskItem = {
  id: string; name: string; picture: string; part: TaskPart; day: string;
  done: boolean; state: 'done' | 'sent_back' | 'to_do';
  steps: { id: string; name: string; done: boolean }[]; note: string | null;
  habit: boolean; streak: number | null; your_turn: boolean; repeat: string;
  /** What a tick pays her now in whole Burrow Koin (wall beats F9, ISC-121); null when it pays nothing or she does not earn. Her own list only, never the board. */
  pays?: number | null;
  /** A habit another module keeps (the Remembrall task): it ticks itself, and tapping it opens this page. */
  href?: string;
};
export type TasksToday = { day: string; current_part: TaskPart; user_id: string; read_aloud: boolean; items: TaskItem[] };
/**
 * A child's Burrow Koin on the wall's board (run ISA wall-kit F9, ISC-79, ISC-80, ISC-88, ISC-152):
 * her balance (below zero when she owes), what her open requests hold, and her newest row only when it is an earn.
 */
export type TasksKoinBoard = { balance: number; waiting: number; newest: { seq: number; kind: 'earn'; amount: number } | null };
/** `koin` is lane G's: absent until it ships, null for someone who does not earn. */
export type TasksBoard = { day: string; current_part: TaskPart; lists: { id: string; name: string; glyph: string; items: (Omit<TaskItem, 'streak'> & { flame: boolean })[]; koin?: TasksKoinBoard | null }[] };
export type TaskInput = { name: string; picture?: string; parts?: number; rule?: TaskRule | string; who?: string[]; mode?: 'each' | 'turns'; steps?: (string | { id: string; name: string })[]; habit?: boolean; worth?: number | null; start_person?: string };
export type TaskMark = { task_id: string; user_id?: string; part?: TaskPart; day?: string; done: boolean };
export type TaskPardon = { task_id: string; user_id: string; day: string };
export type TaskSendBack = Omit<TaskMark, 'done'> & { step_id?: string; note?: string };
export type TaskVoice = { state: string; tts_live: boolean; audio?: string; message?: string };
export type TaskWallOpen = { state: 'open'; wall_session: string; expires_in: number; parent: boolean; user_id: string } | { state: 'wrong_pin' | 'wait'; wait_seconds: number };

export type TypingTier = 'home' | 'letters' | 'words' | 'sentences' | 'passages';
export type TypingInput = 'keys' | 'glass';
export type TypingLesson = {
  id: string;
  tier: TypingTier;
  title: string;
  text: string;
};
export type TypingRun = {
  id: string;
  user_id: string;
  lesson: string;
  reference: string | null;
  seconds: number;
  chars: number;
  correct: number;
  wpm: number;
  accuracy: number;
  input: TypingInput;
  scored: boolean;
  week: string;
  day: string;
  created_at: string;
};
export type TypingMe = {
  on_board: boolean;
  week: string;
  runs_this_week: TypingRun[];
  best_this_week: number | null;
  best_last_week: number | null;
  bests_by_week: { week: string; best: number }[];
};
export type TypingBoardRow = {
  user: { id: string; name: string; glyph: string };
  best: number | null;
  previous: number | null;
  gain: number | null;
  status: 'gain' | 'new' | 'none';
  accuracy: number | null;
};
export type TypingBoard = { week: string; rows: TypingBoardRow[] };
export type TypingWidget = {
  on_board: boolean;
  best_this_week: number | null;
  gain: number | null;
  status: TypingBoardRow['status'];
};
export type TypingPanelBlock = {
  week: string;
  top: { name: string; gain: number | null }[];
};
export type TypingKeeperState = {
  people: {
    id: string;
    name: string;
    glyph: string;
    role: 'admin' | 'member';
    on_board: boolean;
  }[];
};
export type TypingRunInput = {
  lesson: string;
  reference?: string;
  chars: number;
  correct: number;
  input: TypingInput;
};
export type TypingSwitchInput = {
  user_id: string;
  feature: 'board';
  enabled: boolean;
};
export type TypingSwitchResult = TypingSwitchInput & {
  set_by: string;
  updated_at: string;
};
export type TrainingSet = {
  id: string;
  sort: number;
  movement: string;
  weight: string | number | null;
  reps: string | number | null;
};
export type TrainingSetInput = {
  movement?: string;
  weight?: number | null;
  reps?: number;
};
export type TrainingCreateSetInput = TrainingSetInput & {
  movement: string;
  reps: number;
};
export type TrainingPrefill = {
  weight?: number | null;
  reps?: number;
};
export type TrainingLogEntry = {
  id: string;
  user_id: string;
  day: string;
  routine_id: string | null;
  routine_name: string | null;
  note: string | null;
  created_at: string;
  sets: TrainingSet[];
};
export type TrainingBook = {
  user_id: string;
  entries: TrainingLogEntry[];
  trends: {
    movement: string;
    earliest_weight: string;
    latest_weight: string;
    sessions: number;
  }[];
};
export type TrainingTrends = {
  user_id: string;
  lifting: {
    movement: string;
    series: { day: string; top_weight: number }[];
  }[];
  weight?: { day: string; lbs: number }[];
  calories?: { day: string; eaten: number; burned?: number }[];
};
export type TrainingLogInput = {
  day?: string;
  routine_id?: string;
  note?: string;
  sets?: {
    movement: string;
    weight?: string | null;
    reps?: string | null;
  }[];
};
export type TrainingBodyWeight = {
  user_id: string;
  day: string;
  lbs: number;
  logged_at: string;
};
export type TrainingFoodInput =
  | {
      meal: TrainingMeal;
      food_id: string;
      grams: number;
    }
  | {
      meal: TrainingMeal;
      name: string;
      kcal: number;
      protein_g?: number | null;
      carbs_g?: number | null;
      fat_g?: number | null;
    };
export type TrainingFoodPatch = {
  meal?: TrainingMeal;
  grams?: number;
  name?: string;
  kcal?: number;
  protein_g?: number | null;
  carbs_g?: number | null;
  fat_g?: number | null;
};
export type CopyworkPanelAssignment = {
  id: string;
  user_id: string;
  name: string;
  glyph: string;
  reps_done: number;
  reps_assigned: number;
};
export type CopyworkPanelBlock = {
  assignments: CopyworkPanelAssignment[];
};
export type GroceryPanelItem = {
  id: string;
  name: string;
  qty_note: string | null;
};
/** One day's dinner, one line (run ISA wall-kit F10, ISC-91 to ISC-93). */
export type GroceryDinner = { day: string; dish: string };
export type GroceryPanelBlock = {
  needs: number;
  /** Lane D10's: the dinners set for today and the next 7 days, by day; a day with none is absent. */
  dinner?: GroceryDinner[];
};
export type GroceryPanelState = {
  needs: number;
  items: GroceryPanelItem[];
};
export type GroceryItem = {
  id: string;
  name: string;
  qty_note: string | null;
  added_by_name: string;
  requesters: string[];
  created_at: string;
};
export type GroceryState = {
  viewer: { user_id: string };
  items: GroceryItem[];
  history_names: string[];
};
export type CopyworkPassage = { reference: string; text: string };
/**
 * THE DAILY BREAD — one reading for the whole house.
 *
 * The payload shapes mirror the module's own serializers: shared plan and day,
 * per-person read-mark, and a faces row that only ever describes today.
 * `question_draft` appears in the Keeper types alone — it never rides a
 * family-facing payload, so no family-facing type here carries it.
 */
export type DevotionPlanSource = 'bundled' | 'authored' | 'ai';
export type DevotionFace = { id: string; name: string; glyph: string; read: boolean };
export type DevotionVerse = { n: number; text: string };
export type DevotionRef = {
  reference: string;
  display: string;
  verses: DevotionVerse[];
};
/** The day view only: how many margin notes THIS viewer may see on this verse. */
export type DevotionReadingVerse = DevotionVerse & { notes: number };
export type DevotionReadingRef = {
  reference: string;
  display: string;
  book: string;
  chapter: number;
  verses: DevotionReadingVerse[];
};
export type DevotionPlanLabel = { id: string; name: string; source: DevotionPlanSource };
/** No plan is on the table; the faces row still names the house. */
export type DevotionTodayEmpty = { plan: null; faces: DevotionFace[] };
/** The plan ran out. There is no passage, so there is nothing to mark. */
export type DevotionTodayFinished = {
  plan: DevotionPlanLabel;
  day: number;
  of: number;
  finished: true;
  paused: boolean;
  read: boolean;
  faces: DevotionFace[];
};
/**
 * The plan is on the table but its first morning has not come. There is no
 * passage yet, so there is no day, no question and nothing to mark — the only
 * honest thing this shape can say is when the house starts.
 */
export type DevotionTodayPending = {
  plan: DevotionPlanLabel;
  of: number;
  starts_tomorrow: true;
  paused: boolean;
  faces: DevotionFace[];
  read: false;
};
export type DevotionTodayReading = {
  plan: DevotionPlanLabel;
  day: number;
  of: number;
  finished: false;
  paused: boolean;
  refs: DevotionReadingRef[];
  /** The approved question, or nothing — an unapproved day serves the passage alone. */
  question: string | null;
  thought: string | null;
  read: boolean;
  faces: DevotionFace[];
  /** The day's text could not be served; `refs` is empty rather than wrong. */
  problem: boolean;
};
export type DevotionToday =
  | DevotionTodayEmpty
  | DevotionTodayFinished
  | DevotionTodayPending
  | DevotionTodayReading;

export type DevotionEarlierDays = {
  plan: DevotionPlanLabel | null;
  days: { day: number; display: string | null; read_by: string[] }[];
  people: { id: string; name: string; glyph: string }[];
};

export type DevotionPlanRow = {
  id: string;
  slug: string;
  name: string;
  source: DevotionPlanSource;
  length_days: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};
export type DevotionShelfPlan = DevotionPlanRow & { pending_drafts: number };
export type DevotionShelf = {
  active: {
    plan_id: string;
    day: number;
    of: number;
    finished: boolean;
    paused: boolean;
    /** The plan is set out but the house starts on it tomorrow morning. */
    starts_tomorrow: boolean;
  } | null;
  plans: DevotionShelfPlan[];
};
/** Admin-only: the one serializer that carries `question_draft`. */
export type DevotionKeeperDay = {
  day: number;
  refs: string[];
  displays: string[];
  question: string | null;
  question_draft: string | null;
  thought: string | null;
  /** The stored reference did not resolve; `displays` is empty, `refs` is raw. */
  problem: boolean;
};
export type DevotionPlanDetail = { plan: DevotionPlanRow; days: DevotionKeeperDay[] };
/**
 * Admin-only: ONE day's readings, in full, so the Keeper can read a plan before
 * she puts it in front of the children. `problem` carries the same honest
 * degrade as the day serializer — the reference could not be read, so `refs` is
 * empty rather than wrong.
 */
export type DevotionPlanDayText = {
  day: number;
  refs: DevotionRef[];
  problem: boolean;
};
export type DevotionNewPlanDay = { refs: string[]; question?: string; thought?: string };
export type DevotionDayPatch =
  | { approve: true }
  | { question: string }
  | { clear_draft: true }
  | { thought: string };
export type DevotionAiOutcome = 'ok' | 'unavailable' | 'declined' | 'failed';
/** Which morning a newly-set-out plan begins on. */
export type DevotionStart = 'now' | 'tomorrow';
export type DevotionsWidget =
  | { plan: null }
  | {
      plan: string;
      day: number;
      of: number;
      finished: boolean;
      display: string | null;
      read: boolean;
      /** Set out, not started: `display` is null and `day` is 1. */
      starts_tomorrow?: true;
    };
export type DevotionsPanelBlock = {
  plan: string;
  day: number;
  of: number;
  display: string;
  question: string | null;
  faces: DevotionFace[];
  paused: boolean;
};

export type Perch = {
  letters: number;
  prayers: { count: number; fresh: boolean };
  copywork: { count: number; fresh: boolean };
  devotions: { count: number; fresh: boolean };
};
export type PerchChannel = 'prayer' | 'letters' | 'copywork' | 'devotions';
export type OwleryPanelBlock = {
  flights: { to: string }[];
  broadcasts: {
    sender: string;
    body_text: string | null;
    ink: LetterInk | null;
    stamps: { placed: LetterStamp[] } | null;
    objects?: { objects: LetterObject[] };
    carried_by: string;
    day: string;
  }[];
  /** Lane E's: the family's note board, in Owlery ink, or null when there is none (run ISA wall-kit F6). */
  note?: OwleryNote | null;
};
/** The family's one shared note on the wall (F6, ISC-52 to ISC-56): its strokes and when it last changed. */
export type OwleryNote = { ink: LetterInk; updated_at: string };

export type QueueCard = {
  card_id: string;
  note_id: string;
  template: string;
  deck: string;
  state: number;
  reps: number;
  /** Failed over and over. Flagged for the grown-ups, never hidden from her. */
  leech: boolean;
  render: RenderedCard;
  previews: { again: string; hard: string; good: string; easy: string };
  /**
   * Which scheduler owns this prompt, and therefore how it is answered.
   *
   * A `verse` is answered by NOTE — the server knows which rung it served, and
   * a rung chosen by the screen is a rung a stale tab can rewind. A `card` is
   * answered by id exactly as it always was.
   */
  kind: 'card' | 'verse';
  /** The rung on screen, and the top of the ladder. Both 0 for a card. */
  level: number;
  max_level: number;
};

/**
 * What is actually happening today, in numbers.
 *
 * `waiting` is the passages held back so a verse is not read to you and then
 * tested on; `growing` is fresh cards held behind the ladder gate; `backlog`
 * is what did not fit under the daily ceiling. None is an error, and all have
 * to be sayable — a count that silently shrinks reads as a bug in the count.
 */
export type DayCounts = {
  review: number;
  fresh: number;
  backlog: number;
  waiting: number;
  growing: number;
  leeches: number;
  catchingUp: boolean;
  budgetSpent: boolean;
  total: number;
};

export type CardAction = 'suspend' | 'unsuspend' | 'bury' | 'due' | 'forget' | 'unleech';

/** The verse twin of `CardAction`: the same five moves, done to the verse. */
export type VerseAction = CardAction;

export type DayLoad = 0 | 1 | 2;

export type SchedulerPrefs = {
  user_id: string;
  desired_retention: number;
  new_per_day: number;
  /** How many verses she may MEET for the first time today. A grown-up's dial. */
  new_verses_per_day: number;
  max_reviews_per_day: number;
  easy_days: DayLoad[];
  leech_threshold: number;
  gate_days: number;
  params_id: string | null;
};

export type GuidedPrefs = SchedulerPrefs & { guided_learning: boolean; guided_minutes: number };
export type ReviewQueue = { user: string; cards: QueueCard[]; day: DayCounts; guided?: GuidedView };

/**
 * One step of a verse's ladder: how hard the prompt is, and whether she is
 * past it, on it, or not there yet.
 *
 * `status` is a pure function of the verse's level — there are no bars and no
 * blockers any more, because a verse is one row with one schedule. Index 0 is
 * always the read-through.
 */
export type LadderRung = {
  index: number;
  /** The rung's card template, or `read` for the bottom rung. */
  template: string;
  label: string;
  fraction: number;
  status: 'done' | 'current' | 'ahead';
};

/**
 * What answering did.
 *
 * The card path returns the due date and the card's new state; the verse path
 * adds where she now stands on the ladder and whether the verse comes back
 * later in this same sitting. Everything the verse path adds is optional, so
 * one type reads both answers honestly.
 */
export type ReviewResult = {
  due: string;
  state: number;
  remaining: number;
  level?: number;
  max_level?: number;
  again_later?: boolean;
  leech?: true;
  duplicate?: true;
};

export type LadderPassage = {
  user: { id: string; name: string; glyph: string };
  passage_key: string;
  deck: { id: string; name: string };
  reference: string;
  note_id: string;
  level: number;
  max_level: number;
  rungs: LadderRung[];
  /** Met at all — read through, or answered. */
  started: boolean;
  leech: boolean;
  due: string;
  state: number;
  waiting_for?: {
    note_id: string;
    reference: string | null;
    level: number;
    needs: number;
    reason: 'halfway' | 'supported' | 'tomorrow';
  };
};

export function waitingLine(waiting: NonNullable<LadderPassage['waiting_for']>): string {
  return waiting.reason === 'tomorrow'
    ? 'Opens tomorrow'
    : waiting.reason === 'supported'
      ? `Opens when ${waiting.reference ?? 'the previous part'} is ready to practise with first letters`
      : `Opens when ${waiting.reference ?? 'the previous part'} is halfway learned`;
}

export type RetentionBucket = { reviewed: number; passed: number; retention: number | null };

export type Stats = {
  target: number;
  retention: {
    mature: RetentionBucket;
    young: RetentionBucket;
    all: RetentionBucket;
    learning: RetentionBucket;
    relearning: RetentionBucket;
  };
  forecast: { day: string; due: number; household: number }[];
  effort: { day: string; reviews: number; minutes: number }[];
  shelf: { new: number; learning: number; review: number; mastered: number; suspended: number; leech: number };
};

export type StuckCard = {
  user_id: string;
  person: string;
  card_id: string;
  reference: string;
  template: string;
  lapses: number;
  since: string | null;
  days: number;
};

/**
 * PENSIEVE — the family's photos, read through the Burrow from the house photo
 * server (run ISA burrow-pensieve, § API contract). Every URL in these payloads
 * is a Burrow route; the client never learns the photo server's address or key.
 */
export type PensieveStatus = 'ok' | 'stale' | 'not_connected' | 'offline';
export type PensieveItem = {
  id: string;
  kind: 'image' | 'video';
  year: number;
  /** Local date-time as the photo server gives it: the wall-clock time it was taken. */
  takenAt: string;
  people: string[];
  place: string | null;
  durationSec: number | null;
  w: number;
  h: number;
  thumb: string;
  preview: string;
  video: string | null;
};
/** One year of today: `count` photos and videos in all, `videos` of them videos; `items` is up to twelve to show. */
export type PensieveYear = { year: number; ago: string; count: number; videos: number; items: PensieveItem[] };
/** The library's years, newest first; `first`/`last` are its oldest and newest year (the year rail). */
export type PensieveLibrary = {
  status: PensieveStatus;
  asOf: string | null;
  first: number | null;
  last: number | null;
  years: { year: number; count: number }[];
};
/** One page of one year, newest first, up to 96; `nextPage` when there are more. */
export type PensieveYearPage = { status: PensieveStatus; year: number; page: number; items: PensieveItem[]; nextPage: number | null };
/** "+N more": every photo and video of one year on the day the chapters show. */
export type PensieveDay = { status: PensieveStatus; date: string; year: number; ago: string; items: PensieveItem[] };
export type PensieveToday = { status: PensieveStatus; asOf: string | null; date: string; total: number; years: PensieveYear[] };
export type PensievePerson = { id: string; name: string; immichName: string; userId: string | null; face: string };
export type PensieveSearch = { query: string; status: PensieveStatus; items: PensieveItem[] };
export type PensievePeople = { status: PensieveStatus; people: PensievePerson[] };
export type PensievePersonPhotos = { person: PensievePerson; status: PensieveStatus; items: PensieveItem[] };
export type PensieveMapping = { people: PensievePerson[]; users: { id: string; name: string }[] };
/**
 * The home widget: one image per year, at most eight years. `dayYears` is
 * every year of today's set, newest first, so the home and the page count
 * the same years even when a year holds only a video.
 */
export type PensieveWidget = {
  status: PensieveStatus;
  asOf: string | null;
  total: number;
  dayYears: number[];
  years: { year: number; ago: string; item: PensieveItem }[];
};
/** The kitchen wall: images only, each `src` a panel route for today's set. */
export type PensieveSlide = { year: number; ago: string; people: string[]; place: string | null; src: string; takenAt?: string };
/**
 * One family member wherever the wall shows a person (run ISA wall-kit F1, ISC-10, ISC-12):
 * `names` are the first name and the nicknames a parent listed, `face` a wall route to their photo or null for the letter.
 */
export type WallPerson = { id: string; name: string; names: string[]; face: string | null };
/**
 * The Daily Burrow's settings (F5, ISC-49, ISC-113, ISC-154): the night hours as HH:MM in the house's zone,
 * and which of today's slides move, each with its wall-only motion route.
 */
export type PensieveFront = { rest: { from: string; to: string }; live: { src: string; motion: string; slide?: PensieveSlide }[] };
export type PensievePanelBlock = {
  status: PensieveStatus;
  asOf: string | null;
  slides: PensieveSlide[];
  /** Lane C's: the eight family members in family order. */
  people?: WallPerson[];
  /** Lane F's. */
  front?: PensieveFront;
};
/** The wall's memories viewer: one photo of the stored set, by the wall's own routes. */
export type PensieveWallPhoto = { id: string; people: string[]; place: string | null; src: string; thumb: string };
/** One year of this day on the wall. `photos` counts every photo of the year's day, which may be more than `items` holds. */
export type PensieveWallYear = { year: number; ago: string; photos: number; items: PensieveWallPhoto[] };
export type PensieveWallDay = { status: PensieveStatus; asOf: string | null; date: string; years: PensieveWallYear[] };
/** Every photo of one year's day, for the wall's "+N more". */
export type PensieveWallYearDay = { status: PensieveStatus; date: string; year: number; ago: string; items: PensieveWallPhoto[] };

/** Every module's home widget, keyed by module id. A missing key is a module this person cannot read. */
export type HomeWidgets = {
  christmas?: ChristmasWidget;
  pensieve?: PensieveWidget;
  gringotts?: GringottsWidget | null;
  music?: { room: MusicRoom | null };
  videos?: VideosWidget;
  scriptorium?: ScriptoriumWidget | AnkiWidget | StudyWidget;
  prayer?: PrayerWidget;
  owlery?: OwleryWidget;
  copywork?: CopyworkWidget;
  map?: MapWidget;
  training?: TrainingWidget | null;
  devotions?: DevotionsWidget;
  school?: SchoolWidget | null;
  tasks?: TasksToday & { koin_asks_waiting?: number };
  grocery?: GroceryWidget;
  margins?: MarginsWidget;
  calendar?: CalendarDayView;
  telly?: TellyState;
  typing?: TypingWidget | null;
};

export type GringottsWidget = {
  status: 'not_connected' | 'never_synced' | 'disconnected' | 'stale' | 'synced';
  month: string;
  month_name: string;
  days_left: number;
  days_left_label: string;
  stale: boolean;
  stale_date: string | null;
  month_mismatch: boolean;
  aligned: boolean;
  category_name: string | null;
  spent_cents: number | null;
  budget_cents: number | null;
  spent_dollars: number | null;
  budget_dollars: number | null;
  pace: 'none' | 'over' | 'at' | 'ahead' | 'pace' | null;
  diff_dollars: number | null;
};

export type MusicItem = { id: string; type: 'track' | 'album' | 'artist' | 'playlist'; title: string; subtitle: string; art: string | null };
export type MusicRoom = {
  id: string; name: string; player?: string | null; state: 'Playing' | 'Paused' | 'Idle' | 'TV audio' | 'Offline'; symbol: string;
  playable: boolean; reason: string | null; title: string; artist: string; art: string | null; position: number; duration: number;
  volume: number; muted: boolean; shuffle: boolean; repeat: string; members: string[]; group_names: string[];
  item?: MusicItem | null;
};
export type MusicRooms = { rooms: MusicRoom[]; target: string | null };
export type MusicBrowse = { favorites: MusicItem[]; recents: MusicItem[]; playlists: MusicItem[]; message?: string | null };
export type MusicSections = { songs: MusicItem[]; artists: MusicItem[]; albums: MusicItem[]; playlists: MusicItem[] };
export type MusicQueueItem = { queue_item_id: string; name: string; media_item?: { name?: string; uri?: string }; item?: MusicItem | null };
export type MusicQueue = { source: 'ma' | 'spotify'; items: number; current_index: number; current_item: MusicQueueItem | null; next_item: MusicQueueItem | null; shuffle_enabled: boolean; repeat_mode: string };
export type MusicQuestion = { people: { room: string; name: string; title: string; tv: boolean }[]; rooms: string[]; grouped_message: string | null; requested?: string; action?: 'add' | 'replace' };
export type MusicResult = { outcome: 'confirmed' | 'unknown'; affected: string[]; message?: string }
  | { outcome: 'takeover'; confirmation: string; question: MusicQuestion }
  | { ok: false; reason: string; message: string; retryAfterMs?: number };
export type MusicPlay = { room: string; rooms?: string[]; item: MusicItem; enqueue?: 'replace' | 'play' | 'next' | 'add'; shuffle?: boolean; confirmation?: string };
export type MusicGroup = { room: string; rooms?: string[]; ungroup?: boolean; confirmation?: string };

export type VideoReactionKind = 'heart' | 'pray' | 'fire' | 'laugh';
export type VideoPerson = Pick<Person, 'id' | 'name' | 'glyph'>;
export type VideoHideMarks = {
  hidden_at?: string | null;
  hidden_by?: { id: string; name: string } | null;
  hidden_reason?: string | null;
};
export type VideoSummary = VideoHideMarks & {
  id: string; owner_id: string; owner_name: string; title: string; note: string;
  state: 'uploaded' | 'processing' | 'ready' | 'failed';
  error: string | null; waiting: string | null; duration_s: number | null;
  created_at: string; ready_at: string | null;
};
export type VideoComment = VideoHideMarks & {
  id: string; author: VideoPerson; body: string; created_at: string; replies: VideoComment[];
};
export type VideoDetail = VideoSummary & {
  reactions: { kind: VideoReactionKind; who: VideoPerson[] }[];
  comments: VideoComment[];
};
/** One card of the Feed. `new` is the caller's own: every other person's marks stay on the server. */
export type VideoFeedItem = {
  id: string; owner: VideoPerson; title: string; note: string;
  duration_s: number | null; width: number | null; height: number | null; ready_at: string;
  new: boolean;
  reactions: VideoDetail['reactions'];
  /** The authors this viewer's comments sheet would show, in roster order. */
  commenters: VideoPerson[];
};
export type VideosWidget = {
  videos: { id: string; title: string; owner_name: string; ready_at: string }[];
};

export type PanelProgress = Progress | (Pick<Progress, 'id' | 'name' | 'glyph'> & AnkiWidget);
export type Progress = {
  id: string;
  name: string;
  glyph: string;
  due: number;
  mastered: number;
  studied_today: StudiedToday;
};

export type AdminPerson = Omit<FamilyPerson, 'created_at'> & {
  disabled_at: string | null;
  /** Fills the house prayer: her/her by default, him/his (Phase 48). */
  pronoun: 'her' | 'him';
  /** The girls' word for this person (Daddy, Mommy); only the desk sees it. */
  called: string | null;
  grants: string[];
  has_secret: boolean;
  locked: boolean;
};

export type AdminPersonDraft = {
  name: string;
  username: string;
  glyph: string;
  role: Person['role'];
  birthday?: string | null;
  blurb?: string | null;
  sort?: number;
  pronoun?: 'her' | 'him';
  called?: string | null;
};

export type AdminSession = {
  id: string;
  name: string;
  user_agent: string | null;
  created_at: string;
  expires_at: string;
};

export type AuditRow = {
  id: number;
  at: string;
  actor: string;
  action: string;
  target: string | null;
  meta: string | null;
};

export type ActivityWeek = {
  start: string;
  reviews: number;
  minutes: number;
  letters: number;
  copywork: number;
  map: number;
  other: number;
};

export type ActivityPerson = {
  user_id: string;
  name: string;
  glyph: string;
  weeks: ActivityWeek[];
  totals: Omit<ActivityWeek, 'start'>;
  prayer_all_time: number;
};

export type ActivityOverview = {
  week_starts: string[];
  people: ActivityPerson[];
};

export type ActivityLogItem = {
  id: string;
  when: string;
  user_id: string;
  name: string;
  glyph: string;
  feature: 'memory' | 'letters' | 'copywork' | 'map' | 'other';
  what: string;
};

export type ActivityLogPage = {
  page: number;
  limit: number;
  has_more: boolean;
  items: ActivityLogItem[];
};

export type AgentToken = {
  id: string;
  name: string;
  scopes: string[];
  user_id: string | null;
  user_name: string | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

export type ScopeOption = { scope: string; label: string; family_only?: boolean };

export type AdminOverview = Progress & {
  leeches: number;
  retention: Stats['retention'];
  last_review: string | null;
};

export type AdminIlluminator = {
  image_daily_cap: number;
  usage: {
    user_id: string;
    name: string;
    glyph: string;
    generated: number;
  }[];
};

export type AdminBulkAction =
  | 'forget-deck'
  | 'forget-all'
  | 'unsuspend-all'
  | 'clear-leeches'
  | 'unbury-all';

/** One house speaker as the kitchen wall reads it (`server/modules/music/wall.ts`). */
export type WallMusicRoom = {
  id: string;
  name: string;
  state: 'Offline' | 'TV audio' | 'Playing' | 'Paused' | 'Idle';
  playable: boolean;
  reason: string | null;
  title: string;
  artist: string;
  volume: number;
  members: string[];
  group_names: string[];
};
export type WallMusicList = { id: string; type: 'playlist' | 'album'; title: string; subtitle: string };
export type WallMusicState = { connected: boolean; rooms: WallMusicRoom[]; lists: WallMusicList[]; home: string };
export type WallMusicAction = 'play' | 'pause' | 'next' | 'back' | 'volume';
/** What a wall music command answers: confirmed, sent but unconfirmed, refused for a moment, or a question first. */
export type WallMusicResult =
  | { outcome: 'confirmed'; affected: string[] }
  | { outcome: 'unknown'; affected: string[]; message: string }
  | { outcome: 'takeover'; confirmation: string; question: { people: { room: string; name: string; title: string; tv: boolean }[]; requested?: string; rooms: string[]; grouped_message: string | null } }
  | { ok: false; reason: string; message?: string };

class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string, readonly body?: unknown) {
    super(message);
  }
}

/**
 * The window event `call` sends after each successful write it made (any
 * method but GET and HEAD), with the path as its `detail`. It is how a part
 * of the page learns that one of her own writes went through (the Christmas
 * stickers ask again, so a sticker behind an action appears the moment she
 * does it) without wrapping or patching `fetch`.
 */
export const WRITE_EVENT = 'burrow:write';
export type WriteEventDetail = { path: string; method: string };

/** Send `WRITE_EVENT` for a successful write. Where there is no window to tell (the server, a test's stand-in), nothing is sent. */
function announceWrite(path: string, method: string): void {
  if (method === 'GET' || method === 'HEAD') return;
  if (documentRetired()) return;                         // S4: a retired document reports nothing
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function' || typeof CustomEvent === 'undefined') return;
  window.dispatchEvent(new CustomEvent<WriteEventDetail>(WRITE_EVENT, { detail: { path, method } }));
}

/** A promise that never settles: the answer for a seed's capture and for a read whose person has gone. A fresh one
 *  each time, so nothing that awaits it is held in memory once its caller is gone. */
function never<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

/**
 * The one HTTP path every screen uses.
 *
 * The kept store (smooth pass, `kept.ts`) rides on it in this order (CONTRACT.md §1.2): a seed's capture sends
 * nothing; a GET is ticketed, and a refusal (401/403) is decided on its status before its body is read; a GET whose
 * person changed while it was out never settles; a GET a write or a new house day overtook is sent again, at most
 * three times in all; and every write marks the kept pages it may have changed exactly once, whatever its transport
 * did, before its event is sent. While no document is open in the store, it behaves exactly as it always did.
 *
 * Round 3 (ISA Decisions 2026-11-12 19:40 S1-S9, 19:50 A1-A7): the server names who every answer is for, and `admit`
 * reads that stamp before anything else is done with an answer, whatever its status. An answer for anyone else retires
 * the document, and so does a 2xx to one of the four session writes; a retired document sends nothing and settles
 * nothing again, so its caller's promise never settles. A request with its own credential is outside both (S5). A send
 * older than an answer already delivered for its address resolves with that newer answer (ruling v), and a refusal is
 * marked so a screen's catch can tell it from a failure (`isRefusal`, ruling iv).
 */
export async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  if (capturing()) {                                     // 1. a seed: record the address, send nothing
    captured(path, method);
    return never<T>();
  }
  const write = method !== 'GET' && method !== 'HEAD';
  const own = carriesOwnCredential(init.headers);        // S5: never kept, outside the stamp check
  let t = method === 'GET' && !own ? ticket(path) : null;   // 2. null unless a document is open, and for the session
  let outcome: number | null = null;                     // the write's answer status; null for a network error
  let reported = false;
  const report = () => {
    if (reported) return;
    reported = true;
    wrote(path, method);
  };
  const stop = (): Promise<T> => {
    if (t) settled(t);
    return never<T>();
  };
  try {
    for (let sends = 1; ; sends += 1) {
      const sent = sending(path, method, init.headers);  // S6: marked the moment it is sent
      if (!sent) return stop();
      let res: Response;
      try {
        res = await fetch(path, {
          credentials: 'same-origin',
          headers: init.body ? { 'content-type': 'application/json' } : {},
          ...init,
        });
      } catch (error) {                                  // 3. the fetch rejected
        if (documentRetired()) return stop();
        if (write) { report(); throw error; }
        if (t && init.signal?.aborted) { settled(t); throw error; }
        if (t && t.epoch !== identityEpoch()) { settled(t); return never<T>(); }
        if (t) unreachable(t);
        throw error;
      }
      outcome = res.status;
      const verdict = admit(sent, res.headers.get(ANSWERED_AS_HEADER), res.status);   // S3: before anything else
      if (verdict === 'stop') return stop();
      const refusal = method === 'GET' && (res.status === 401 || res.status === 403);
      if (refusal) {                                     // 4. lost authorization, decided before the body is read
        if (t && t.epoch !== identityEpoch()) { settled(t); return never<T>(); }
        if (!own) refused(t, path, res.status as 401 | 403);
      }
      let text: string;
      let body: any;
      try {
        text = await res.text();
        body = text ? JSON.parse(text) : null;
      } catch (error) {                                  // 5. the body could not be read or parsed
        if (documentRetired()) return stop();
        if (write) { report(); throw error; }
        if (refusal && typeof error === 'object' && error !== null) refusals.add(error);
        if (t && !refusal) {
          if (t.epoch !== identityEpoch()) { settled(t); return never<T>(); }
          unreachable(t);
        }
        throw error;
      }
      if (documentRetired()) return stop();              // retired while the body was arriving
      if (!res.ok) {                                     // 6. any other error status
        if (write) report();
        else if (t && !refusal) {
          if (t.epoch !== identityEpoch()) { settled(t); return never<T>(); }
          unreachable(t);
        }
        throw new ApiError(res.status, body?.message ?? 'something went wrong', body?.error, body);
      }
      if (write) {                                       // 7. the marks land before the event
        report();
        announceWrite(path, method);
        return body as T;
      }
      if (!t) return body as T;
      const arrival = arrived(t, text, verdict === 'match');   // 8. the answer, if it is still the truth
      if (arrival.landing === 'deliver') return (arrival.text === text ? body : JSON.parse(arrival.text)) as T;
      if (arrival.landing === 'abandon') return never<T>();
      init.signal?.throwIfAborted();
      if (sends >= 3) throw new StaleReadError('That page changed while it was opening. Try again.');
      t = ticket(path, t.origin);
      if (!t) return never<T>();
    }
  } finally {
    if (write) report();                                 // exactly once, whatever the transport did (quiet once retired)
    if (write) sessionWriteEnded(path, method, outcome); // S7/A6: tell the other tabs, never after a definite no
  }
}

setRefresher((address) => call(address));

/** A5: an answer to a `fetch` made outside `call` passes the same check and the same retired gate. Returns false when
 *  the answer must go nowhere (the document is retired, or it just retired on this answer): the caller then returns
 *  `never()` and touches no state. `sent` is what `sending` returned just before the fetch; null means it was never
 *  sent. A request with its own credential is never checked (S5). */
function admitted(sent: Sending | null, res: Response): boolean {
  if (sent === null) return false;
  return admit(sent, res.headers.get(ANSWERED_AS_HEADER), res.status) !== 'stop';
}

/** A5: a `fetch` for a caller that needs the raw answer (the parents-only door in Care.tsx, a camera frame), behind
 *  the same gate and the same check as `call`. Never settles once the document is retired, nor for an answer that
 *  retires it. Outside the kept store by construction. `transport` is `fetch` unless a test hands in its own. */
export async function checkedFetch(path: string, init: RequestInit = {}, transport: typeof fetch = fetch): Promise<Response> {
  const sent = sending(path, init.method ?? 'GET', init.headers);
  if (!sent) return never<Response>();
  const response = await transport(path, init);
  if (!admitted(sent, response)) return never<Response>();
  return response;
}

/** The body of an answer `checkedFetch` let through, as JSON; never settles if the document retired meanwhile. */
export async function checkedJson<T>(response: Response): Promise<T> {
  const value = await response.json() as T;
  if (documentRetired()) return never<T>();
  return value;
}

/** The errors `call` threw for a GET refused with 401 or 403 whose body was not JSON (an HTML page from a proxy, an
 *  empty body, a body whose read failed): today's error object, remembered so `isRefusal` can still tell. */
const refusals = new WeakSet<object>();

/** Was this error a refusal for lost authorization (401 or 403)? A screen's catch keeps what it shows only when it
 *  was not (smooth pass ruling iv, ISC-94): a refused page comes down, any other failure keeps its content. */
export function isRefusal(error: unknown): boolean {
  if (error instanceof ApiError) return error.status === 401 || error.status === 403;
  return typeof error === 'object' && error !== null && refusals.has(error);
}

/** A GET re-sent three times and still overtaken by a write or a day change (§5, row 1). */
export class StaleReadError extends Error {}

/** Bare writes outside call report here (ISC-88), EXACTLY ONCE per write on every transport outcome, from a
 *  `finally` (the report shape, smooth pass CONTRACT.md §1.2). ok=true: drop marks AND dispatch WRITE_EVENT exactly as `call` does today
 *  (detail { path, method }, same no-window guard as `announceWrite`). ok=false (an error status, a rejected fetch, an
 *  aborted request, a lost answer): drop marks only, no event. extra.none: no marks and no event (an upload chunk). */
export function reportWrite(path: string, method: string, ok: boolean,
  extra?: { readonly also?: readonly string[]; readonly none?: true }): void {
  if (extra?.none) return;
  wrote(path, method, extra);
  if (ok) announceWrite(path, method.toUpperCase());
}

async function musicCall<T>(path: string, init: RequestInit = {}): Promise<T> {
  const contexts: Record<string, Parameters<typeof musicFailure>[0]> = { rooms: 'rooms', browse: 'browse', search: 'search', collection: 'collection', queue: 'queue', target: 'target', favorites: 'heart', keeper: 'keeper', 'home-speaker': 'keeper' };
  const context = contexts[path.split('/')[4]!.split('?')[0]!] ?? 'command';
  try { return await call<T>(path, init); }
  catch (error) {
    if (init.signal?.aborted) throw error;
    if (error instanceof ApiError && (error.status >= 400 && error.status < 500 || error.status === 503)
      && typeof (error.body as { message?: unknown } | null)?.message === 'string' && error.message.trim()) throw new MusicRequestError(error.message);
    throw new MusicRequestError(musicFailure(context));
  }
}

export class GuidedConflictError extends Error {
  constructor(readonly current: GuidedView | null) {
    super('The saved task changed. Here is where you are now.');
  }
}

async function guidedCall(path: string, body?: unknown): Promise<GuidedView> {
  try {
    return await call<GuidedView>(`/api/m/scriptorium/guided/${path}`, {
      cache: 'no-store',
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      throw new GuidedConflictError((error.body as { current?: GuidedView })?.current ?? null);
    }
    throw error;
  }
}

/** GC needs domain conflicts and current health without changing other API callers. */
export class GCApiError extends Error {
  constructor(readonly status: number, message: string, readonly code?: GCErrorCode, readonly state?: GCState) {
    super(message);
  }
}

async function gcCall<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  let ok = false;
  try {
    const sent = sending(`/api/m/prayer/gc${path}`, method);              // A5: the same gate as `call`
    if (!sent) return never<T>();
    const response = await fetch(`/api/m/prayer/gc${path}`, {
      credentials: 'same-origin', cache: 'no-store',
      ...init, headers: init.body ? { 'content-type': 'application/json' } : {},
    });
    if (!admitted(sent, response)) return never<T>();
    ok = response.ok;
    const body = await response.json();
    if (documentRetired()) return never<T>();
    if (!response.ok) {
      const failure = body as GCErrorResponse & { message?: string };
      throw new GCApiError(response.status, failure.error ?? failure.message ?? 'The GC list could not be read.', failure.code, failure.state);
    }
    return body as T;
  } finally {
    // Every GC write reports once, answered or not (ISC-88). The GC reads stay outside the kept store.
    if (method !== 'GET') reportWrite(`/api/m/prayer/gc${path}`, method, ok);
  }
}

function gcQuery(query: GCEntriesQuery | GCPageQuery): string {
  const values = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== false && value !== '') values.set(key, value === true ? '1' : String(value));
  }
  return values.size ? `?${values}` : '';
}

// ── The new Remembrall, like Anki : the study routes under /api/m/scriptorium/study/* ──
//
// Every type below matches `server/modules/scriptorium/study/routes.ts`, field for field. The calls
// marked "ahead of the server" are typed from the build plan (P7a, P7b) before their routes exist;
// the piece that writes each route keeps this file in step. Every route answers 409 `not_switched`
// until the switch marker exists, so nothing here does anything on the live Burrow before then.

/** A card field as a node tree (study/sanitize.ts): rendered as React elements, never as HTML. */
export type StudyCardNode = CardNode;
export type StudyCounts = { new: number; learn: number; due: number };
export type StudyDeckKind = 'verses' | 'plain';
export type StudyNoteKind = 'basic' | 'basic_reversed' | 'cloze';
export type StudyPileKind = 'words' | 'phrases' | 'whole' | 'reversed' | 'meaning';
export type StudyFields = { front: CardNode[]; back: CardNode[] } | { text: CardNode[]; extra: CardNode[] };
export type StudyGrade = 1 | 2 | 3 | 4;
export type StudyCardActionId = 'bury' | 'suspend' | 'forget' | 'set_due';
export type StudyDeckRef = { id: string; slug: string; name: string };
/** An action the server lists for the screen, by id and Anki's label; the screen picks its own route. */
export type StudyListAction = { id: string; label: string };

export type StudyDeckRow = StudyDeckRef & {
  kind: StudyDeckKind;
  counts: StudyCounts;
  /** Edit shows on the study screen only to whoever may edit this deck's cards (ISC-32, ISC-96). */
  may_edit_cards: boolean;
  may_change_options: boolean;
};
export type StudyDeckList = {
  user: string;
  columns: readonly string[];
  decks: StudyDeckRow[];
  empty: { text: string; link: string; after: string } | null;
  actions: { top: StudyListAction[]; below: StudyListAction[] };
  may_create_decks: boolean;
};

export type StudyButton = { rating: StudyGrade; label: string; time: string };
export type StudyCard = {
  id: string;
  note_id: string;
  ord: number;
  queue: 'new' | 'learning' | 'review';
  note: { kind: StudyNoteKind; fields: StudyFields; pile_kind: StudyPileKind | null };
  leech: boolean;
  buttons: StudyButton[];
};
export type StudyNext = {
  user: string;
  deck: StudyDeckRef;
  counts: StudyCounts;
  congratulations: boolean;
  card: StudyCard | null;
  more: readonly { id: StudyCardActionId; label: string }[];
  may_edit: boolean;
  /** How many steps Undo can take back today. */
  undo: number;
};
export type StudyAnswerReply = { duplicate: boolean; label: string; finished_day: boolean; next: StudyNext };
export type StudyUndoReply = { undone: { kind: string; card_id: string | null } | null; next: StudyNext | null };
export type StudyActReply = { action: string; next: StudyNext };

export type StudyOptions = {
  preset_name: string;
  new_per_day: number;
  reviews_per_day: number;
  learning_steps: number[];
  relearning_steps: number[];
  leech_threshold: number;
  leech_action: 'tag' | 'suspend';
  desired_retention: number;
  bury_new: boolean;
  bury_reviews: boolean;
  bury_interday: boolean;
  max_interval_days: number;
  weights: number[] | null;
  updated_at: string;
};
export type StudyOptionsChange = Partial<Omit<StudyOptions, 'updated_at'>>;
/** One person who studies a deck, with her own new-cards number on it (a parent's read only). */
export type StudyOptionsPerson = {
  id: string;
  name: string;
  parent: boolean;
  new_per_day: number;
  own_new_per_day: number | null;
  limit: { method: 'PUT'; path: string };
};
export type StudyOptionsReply = {
  deck: StudyDeckRef;
  options: StudyOptions;
  user: string;
  new_per_day_for_user: number;
  own_new_per_day: number | null;
  may_change: boolean;
  /** Everyone who studies the deck, for a parent; empty for anyone else. */
  people: StudyOptionsPerson[];
};
export type StudyLimitReply = { deck: StudyDeckRef; user: string; own_new_per_day: number | null; new_per_day_for_user: number };
export type StudyBrowseDeck = StudyDeckRef & {
  kind: StudyDeckKind;
  notes: number;
  cards: number;
  members: number;
  studying: boolean;
  may_edit_cards: boolean;
  may_change_options: boolean;
};
export type StudyNoteType = { kind: StudyNoteKind; label: string; fields: string[] };
export type StudyBrowse = { user: string; decks: StudyBrowseDeck[]; may_create_decks: boolean; note_types: StudyNoteType[] };
export type StudyFamilyDay = { day: string; cards: number; ms: number; minutes: number; again: number; again_share: number | null };
export type StudyFamily = {
  days: string[];
  girls: Array<{
    id: string;
    name: string;
    days: StudyFamilyDay[];
    decks: Array<{ slug: string; name: string; new_per_day: number; own_new_per_day: number | null; limit: { method: 'PUT'; path: string } }>;
  }>;
};
export type StudyStatus = { user: string; counts: StudyCounts; total: number; decks: Array<{ slug: string; name: string; counts: StudyCounts }> };

// Add a verse and Add a card (P7a), meaning drafts (P7b): typed from study/routes.ts and study/pile.ts.
/** A run of the verse's words by position, both ends included (study/pile.ts `Span`). */
export type StudySpan = { from: number; to: number };
/** One note of a verse's pile, as the builder proposes it and Save writes it (study/pile.ts `PileItem`). */
export type StudyPileItem =
  | { pile: 'words' | 'phrases'; blanks: StudySpan[] }
  | { pile: 'whole'; picture: string | null; reverse: boolean }
  | { pile: 'reversed'; shows: StudySpan };
/** One card's two faces as text: `[...]` for its blank, `[img:<id>]` for a picture (study/import.ts `faceText`). */
export type StudyFaceText = { front: string; back: string };
export type StudyPictureStatus = 'ok' | 'not_asked' | 'parents_only' | 'cap' | 'unavailable' | 'failed' | 'declined';
export type StudyPictureChoice = 'accept' | 'repaint' | 'remove';
/** POST /study/piles/build: the proposed (or the editor's own) pile, and each card's faces note by note. */
export type StudyPile = {
  reference: string;
  text: string;
  words: string[];
  pile: StudyPileItem[];
  faces: StudyFaceText[][];
  picture: { status: StudyPictureStatus; media_id: string | null; choices: StudyPictureChoice[] };
};
/** A note as the edit routes return it (study/edit.ts `notePayload`). */
export type StudyNotePayload = {
  id: string;
  deck_id: string;
  verse_id: string | null;
  kind: StudyNoteKind;
  fields: StudyFields;
  pile_kind: StudyPileKind | null;
  place: number;
  cards: Array<{ id: string; ord: number; empty: boolean }>;
};
export type StudyVersePayload = { id: string; deck_id: string; reference: string; text: string; position: number; status: 'live' | 'waiting' };
export type StudyMeaningDraft = {
  id: string;
  verse_id: string;
  reference: string | null;
  question: string;
  answer: string;
  status: 'draft' | 'approved' | 'deleted';
  origin: string;
  drafted_at: string;
  edited_by: string | null;
  approved_by: string | null;
  approved_at: string | null;
  approved_through: string | null;
  note_id: string | null;
};
/** What the writer did with a verse's meaning questions: its status and the drafts it left waiting. */
export type StudyMeaningDrafting = { status: 'ok' | 'unavailable' | 'declined' | 'failed'; drafts: StudyMeaningDraft[] };
export type StudySavedVerse = { verse: StudyVersePayload; notes: StudyNotePayload[]; meaning: StudyMeaningDrafting };
export type StudyVerseOrderRow = { id: string; reference: string; position: number; status: 'live' | 'waiting'; cards: number };
export type StudyVerseOrder = { deck: StudyDeckRef; verses: StudyVerseOrderRow[]; may_change: boolean };
export type StudyVerseMoved = { deck: StudyDeckRef; moved: boolean; from: number; to: number; verses: StudyVerseOrderRow[] };

const STUDY = '/api/m/scriptorium/study';
const enc = encodeURIComponent;
/** Whose cards: a parent (or a Keeper's agent) may name someone; everyone else studies her own. */
function studyFor(path: string, user?: string | null): string {
  return user ? `${path}${path.includes('?') ? '&' : '?'}user=${enc(user)}` : path;
}
const studyWrite = <T,>(path: string, method: string, body: unknown = {}) =>
  call<T>(path, { method, body: JSON.stringify(body) });

export const api = {
  studyDecks: (user?: string | null) => call<StudyDeckList>(studyFor(`${STUDY}/decks`, user)),
  studyCreateDeck: (name: string) => studyWrite<StudyDeckRef>(`${STUDY}/decks`, 'POST', { name }),
  studyNext: (slug: string, user?: string | null) => call<StudyNext>(studyFor(`${STUDY}/decks/${enc(slug)}/next`, user)),
  /** One answer id per card shown (ISC-125): the same id sent twice is one answer. */
  studyAnswer: (input: { card_id: string; rating: StudyGrade; answer_id: string; duration_ms: number | null }, user?: string | null) =>
    studyWrite<StudyAnswerReply>(studyFor(`${STUDY}/answer`, user), 'POST', input),
  studyUndo: (user?: string | null) => studyWrite<StudyUndoReply>(studyFor(`${STUDY}/undo`, user), 'POST'),
  studyCardAct: (cardId: string, action: StudyCardActionId | 'unsuspend', days?: number, user?: string | null) =>
    studyWrite<StudyActReply>(studyFor(`${STUDY}/cards/${enc(cardId)}/act`, user), 'POST', days === undefined ? { action } : { action, days }),
  studyOptions: (slug: string, user?: string | null) => call<StudyOptionsReply>(studyFor(`${STUDY}/decks/${enc(slug)}/options`, user)),
  studySetOptions: (slug: string, change: StudyOptionsChange) =>
    studyWrite<{ deck: StudyDeckRef; options: StudyOptions }>(`${STUDY}/decks/${enc(slug)}/options`, 'PATCH', change),
  /** `null` gives her the deck's number again. The parents' page carries each girl's path ready-made. */
  studySetLimit: (slug: string, user: string, newPerDay: number | null) =>
    studyWrite<StudyLimitReply>(`${STUDY}/decks/${enc(slug)}/limits/${enc(user)}`, 'PUT', { new_per_day: newPerDay }),
  studySetStudying: (slug: string, studying: boolean, user?: string | null) =>
    studyWrite<{ studying: boolean; list: StudyDeckList }>(studyFor(`${STUDY}/decks/${enc(slug)}/members`, user), 'POST', { studying }),
  studyBrowse: (user?: string | null) => call<StudyBrowse>(studyFor(`${STUDY}/browse`, user)),
  studyFamily: () => call<StudyFamily>(`${STUDY}/family`),
  studyStatus: (user?: string | null) => call<StudyStatus>(studyFor(`${STUDY}/status`, user)),

  // Add a verse and Add a card (P7a), and parent edits.
  /** The proposed pile; with `pile`, the faces of the editor's own; with `paint`, a parent's painted picture. */
  studyBuildPile: (input: { reference: string; text: string; pile?: StudyPileItem[]; paint?: boolean; replaces?: string | null }) =>
    studyWrite<StudyPile>(`${STUDY}/piles/build`, 'POST', input),
  studySaveVerse: (slug: string, input: { reference: string; text: string; pile: StudyPileItem[] }) =>
    studyWrite<StudySavedVerse>(`${STUDY}/decks/${enc(slug)}/verses`, 'POST', input),
  /** Typed text, as Anki's Add takes it: `front` and `back`, or `text` (with `{{c1::...}}`) and `extra`. */
  studyAddNote: (slug: string, input: { kind: StudyNoteKind; fields: Record<string, string> }) =>
    studyWrite<StudyNotePayload>(`${STUDY}/decks/${enc(slug)}/notes`, 'POST', input),
  studyEditNote: (id: string, input: { fields: StudyFields }) =>
    studyWrite<{ id: string; cards: number }>(`${STUDY}/notes/${enc(id)}`, 'PATCH', input),
  studyDeleteNote: (id: string) => call<{ ok: true }>(`${STUDY}/notes/${enc(id)}`, { method: 'DELETE' }),
  // Meaning drafts, parents only (P7b).
  studyMeaningDrafts: (slug: string) => call<{ deck: StudyDeckRef; drafts: StudyMeaningDraft[] }>(`${STUDY}/decks/${enc(slug)}/meaning`),
  studyEditMeaningDraft: (id: string, input: { question?: string; answer?: string }) =>
    studyWrite<StudyMeaningDraft>(`${STUDY}/meaning/${enc(id)}`, 'PATCH', input),
  studyDeleteMeaningDraft: (id: string) => call<StudyMeaningDraft>(`${STUDY}/meaning/${enc(id)}`, { method: 'DELETE' }),
  studyApproveMeaningDraft: (id: string) =>
    studyWrite<{ draft: StudyMeaningDraft; note: StudyNotePayload }>(`${STUDY}/meaning/${enc(id)}/approve`, 'POST'),
  /** Draft again: a parent asks for a verse's meaning questions when none is waiting. */
  studyDraftMeaning: (verseId: string) =>
    studyWrite<{ verse: StudyVersePayload; meaning: StudyMeaningDrafting }>(`${STUDY}/verses/${enc(verseId)}/meaning`, 'POST'),
  // Verse order, P7b's real routes: anyone reads it, a parent moves one verse to place `to` (0 is the front).
  studyVerseOrder: (slug: string) => call<StudyVerseOrder>(`${STUDY}/decks/${enc(slug)}/order`),
  studySetVerseOrder: (slug: string, input: { verse_id: string; to: number }) =>
    studyWrite<StudyVerseMoved>(`${STUDY}/decks/${enc(slug)}/order`, 'PATCH', input),
  musicRooms: (signal?: AbortSignal) => musicCall<MusicRooms>('/api/m/music/rooms', { signal }),
  musicBrowse: (signal?: AbortSignal) => musicCall<MusicBrowse>('/api/m/music/browse', { signal }),
  musicSearch: (query: string, signal?: AbortSignal) => musicCall<{ sections: MusicSections; message: string | null }>(`/api/m/music/search?q=${encodeURIComponent(query)}`, { signal }),
  musicCollection: (item: MusicItem, signal?: AbortSignal) => musicCall<{ tracks: MusicItem[]; message: string }>(`/api/m/music/collection?id=${encodeURIComponent(item.id)}&title=${encodeURIComponent(item.title)}`, { signal }),
  musicQueue: (room: string, signal?: AbortSignal) => musicCall<{ queue: MusicQueue | null }>(`/api/m/music/queue?room=${encodeURIComponent(room)}`, { signal }),
  musicPlay: (body: MusicPlay) => musicCall<MusicResult>('/api/m/music/play', { method: 'POST', body: JSON.stringify(body) }),
  musicControl: (body: { room: string; action: string; value?: unknown }) => musicCall<MusicResult>('/api/m/music/control', { method: 'POST', body: JSON.stringify(body) }),
  musicGroup: (body: MusicGroup) => musicCall<MusicResult>('/api/m/music/group', { method: 'POST', body: JSON.stringify(body) }),
  musicTarget: (room: string) => musicCall<{ ok: true }>('/api/m/music/target', { method: 'POST', body: JSON.stringify({ room }) }),
  musicHeart: (item: MusicItem, saved: boolean) => musicCall<{ favorites: MusicItem[] }>('/api/m/music/favorites', { method: 'POST', body: JSON.stringify({ item, saved }) }),
  musicKeeper: () => musicCall<{ people: { id: string; name: string; room: string | null }[]; rooms: Record<string, string> }>('/api/m/music/keeper'),
  musicHomeSpeaker: (user_id: string, room: string) => musicCall<{ ok: true }>('/api/m/music/home-speaker', { method: 'POST', body: JSON.stringify({ user_id, room }) }),
  videoShelf: (owner?: string) => call<{ videos: VideoSummary[] }>(
    '/api/m/videos/shelf' + (owner ? `?owner=${encodeURIComponent(owner)}` : ''),
  ),
  videoFeed: () => call<{ videos: VideoFeedItem[] }>('/api/m/videos/feed'),
  videoWatched: (id: string) => call<{ ok: true }>(`/api/m/videos/v/${encodeURIComponent(id)}/watched`, { method: 'POST', body: '{}' }),
  videoDetail: (id: string) => call<VideoDetail>(`/api/m/videos/v/${encodeURIComponent(id)}`),
  videoRetry: (id: string) => call<VideoDetail>(`/api/m/videos/v/${encodeURIComponent(id)}/retry`, { method: 'POST', body: '{}' }),
  videoReact: (id: string, kind: VideoReactionKind) => call<VideoDetail>(`/api/m/videos/v/${encodeURIComponent(id)}/react`, { method: 'POST', body: JSON.stringify({ kind }) }),
  videoComment: (id: string, body: string, parent?: string) => call<VideoDetail>(`/api/m/videos/v/${encodeURIComponent(id)}/comments`, { method: 'POST', body: JSON.stringify({ body, ...(parent ? { parent } : {}) }) }),
  videoModerate: (target: 'video' | 'comment', id: string, hidden: boolean) => call<VideoDetail | { ok: true }>(
    `/api/m/videos/${target === 'video' ? 'v' : 'comments'}/${encodeURIComponent(id)}/${hidden ? 'hide' : 'unhide'}`,
    { method: 'POST', body: '{}' },
  ),
  gcState: () => gcCall<GCState>('/state'),
  gcEntries: (query: GCEntriesQuery = {}) => gcCall<GCEntriesResponse>(`/entries${gcQuery(query)}`),
  gcEntry: (id: string, query: GCDetailQuery = {}) => gcCall<GCDetailResponse>(`/entries/${encodeURIComponent(id)}${gcQuery(query)}`),
  gcSeen: (id: string, body: GCDisplayedRevision) => gcCall<GCEntryMutationResponse>(`/entries/${encodeURIComponent(id)}/seen`, { method: 'POST', body: JSON.stringify(body) }),
  gcPrayed: (id: string, body: GCDisplayedRevision) => gcCall<GCEntryMutationResponse>(`/entries/${encodeURIComponent(id)}/prayed`, { method: 'POST', body: JSON.stringify(body) }),
  gcUnprayed: (id: string, body: GCDisplayedRevision) => gcCall<GCEntryMutationResponse>(`/entries/${encodeURIComponent(id)}/prayed`, { method: 'DELETE', body: JSON.stringify(body) }),
  gcAddNote: (id: string, body: string) => gcCall<GCNoteMutationResponse>(`/entries/${encodeURIComponent(id)}/notes`, { method: 'POST', body: JSON.stringify({ body }) }),
  gcEditNote: (id: string, body: string) => gcCall<GCNoteMutationResponse>(`/notes/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ body }) }),
  gcDeleteNote: (id: string) => gcCall<GCNoteMutationResponse>(`/notes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  gcMatches: (query: GCPageQuery = {}) => gcCall<GCMatchesResponse>(`/matches${gcQuery(query)}`),
  gcResolve: (id: string, body: GCResolveInput) => gcCall<GCResolveResponse>(`/matches/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: JSON.stringify(body) }),
  gcSync: () => gcCall<GCSyncResponse>('/sync', { method: 'POST' }),
  ankiPublication: () => call<{ pending: boolean; error: string | null }>('/api/m/scriptorium/anki/publication'),
  retryAnkiPublication: () => call<{ pending: boolean; error: string | null }>('/api/m/scriptorium/anki/publication/retry', { method: 'POST', body: '{}' }),
  branding: () => call<HouseBranding>('/api/branding'),
  session: () => call<SessionPayload>('/api/session'),
  signIn: (username: string, secret: string) =>
    call<Person>('/api/session', { method: 'POST', body: JSON.stringify({ username, secret }) }),
  signOut: () => call<{ ok: true }>('/api/session', { method: 'DELETE' }),
  impersonate: (userId: string) =>
    call<{ ok: true; as: { id: string; name: string } }>(
      `/api/admin/impersonate/${encodeURIComponent(userId)}`,
      { method: 'POST' },
    ),
  endImpersonation: () =>
    call<{ ok: true }>('/api/admin/impersonate', { method: 'DELETE' }),
  perch: () => call<Perch>('/api/perch'),
  markPerchSeen: (channel: PerchChannel) =>
    call<{ ok: true }>('/api/perch/seen', {
      method: 'POST',
      body: JSON.stringify({ channel }),
    }),
  home: () => call<{ nav: NavItem[]; widgets: HomeWidgets }>('/api/home'),
  pensieveToday: (signal?: AbortSignal) => call<PensieveToday>('/api/m/pensieve/today', { signal }),
  pensieveSearch: (query: string, signal?: AbortSignal) =>
    call<PensieveSearch>(`/api/m/pensieve/search?q=${encodeURIComponent(query)}`, { signal }),
  pensievePeople: (signal?: AbortSignal) => call<PensievePeople>('/api/m/pensieve/people', { signal }),
  pensieveYears: (signal?: AbortSignal) => call<PensieveLibrary>('/api/m/pensieve/years', { signal }),
  pensieveYear: (year: number, page: number, signal?: AbortSignal) =>
    call<PensieveYearPage>(`/api/m/pensieve/year/${encodeURIComponent(String(year))}?page=${encodeURIComponent(String(page))}`, { signal }),
  pensieveDay: (year: number, signal?: AbortSignal) =>
    call<PensieveDay>(`/api/m/pensieve/today/${encodeURIComponent(String(year))}`, { signal }),
  pensievePerson: (id: string, signal?: AbortSignal) =>
    call<PensievePersonPhotos>(`/api/m/pensieve/person/${encodeURIComponent(id)}`, { signal }),
  /** The Keeper's side: which Burrow person each named face is. Admin only on the server. */
  pensieveMapping: () => call<PensieveMapping>('/api/m/pensieve/mapping'),
  pensieveSetMapping: (personId: string, userId: string | null) =>
    call<{ ok: true }>(`/api/m/pensieve/mapping/${encodeURIComponent(personId)}`, {
      method: 'PUT',
      body: JSON.stringify({ userId }),
    }),
  people: () => call<FamilyPerson[]>('/api/people'),
  /** Everyone's seven numbers in one request. */
  prayerWeek: () => call<PrayerWeek>('/api/m/prayer/week'),
  prayers: (state: Prayer['state'] = 'active') =>
    call<{ requests: Prayer[] }>(`/api/m/prayer/requests?state=${state}`),
  prayerBook: () => call<PrayerBookMarks>('/api/m/prayer/book'),
  prayerBookAudio: () => call<{ slugs: string[] }>('/api/m/prayer/book/audio'),
  prayerSessionToday: () => call<PrayerSessionToday>('/api/m/prayer/session/today'),
  prayerSessionNote: (pos: number, day: string, body: string) => call<{id:string}>(`/api/m/prayer/session/today/${pos}/notes`, {method:'POST',body:JSON.stringify({day,body})}),
  prayerSessionExtend: (day: string) => call<PrayerSessionToday>('/api/m/prayer/session/more', { method: 'POST', body: JSON.stringify({ day }) }),
  prayerSessionDirection: (right_prayed: boolean) => call<{ok:true}>('/api/m/prayer/session/direction', { method:'PUT', body:JSON.stringify({right_prayed}) }),
  prayerPin: (id: string, pinned: boolean) => call<{ok:true;pin:{since:string}|null}>(`/api/m/prayer/requests/${encodeURIComponent(id)}/pin`, { method:'PUT', body:JSON.stringify({pinned}) }),
  /** tracked issue: who will see it first (ISC-76), then the mark (`confirmed` only after they were shown), and Keep it up. */
  prayerUrgent: (id: string) => call<PrayerUrgentState>(`/api/m/prayer/requests/${encodeURIComponent(id)}/urgent`),
  setPrayerUrgent: (id: string, body: { urgent: true; confirmed: true } | { urgent: false }) =>
    call<{ ok: true; urgent: PrayerUrgentState['urgent'] }>(`/api/m/prayer/requests/${encodeURIComponent(id)}/urgent`, { method: 'PUT', body: JSON.stringify(body) }),
  keepPrayerUrgent: (id: string) =>
    call<{ ok: true; urgent: PrayerUrgentState['urgent'] }>(`/api/m/prayer/requests/${encodeURIComponent(id)}/urgent/keep`, { method: 'POST', body: '{}' }),
  /** `ask_id` is the ask an ask card showed; the server refuses a pass over words since replaced (409 ask_changed). */
  prayerSessionPass: (pos: number, outcome: 'prayed' | 'skipped', revision?: number, day?: string, request_ids?: string[], ask_id?: string) =>
    call<{ ok: true; outcome: 'prayed' | 'skipped' | null; reopened: boolean }>(`/api/m/prayer/session/today/${pos}`, {
      method: 'POST', body: JSON.stringify({ outcome, ...(revision === undefined ? {} : { revision }), ...(day === undefined ? {} : { day }), ...(request_ids === undefined ? {} : { request_ids }), ...(ask_id === undefined ? {} : { ask_id }) }),
    }),
  prayerSessionUndo: (pos: number, day: string) =>
    call<{ ok: true; outcome: null }>(`/api/m/prayer/session/today/${pos}?day=${encodeURIComponent(day)}`, { method: 'DELETE' }),
  /** A prayer folder's deck (#151): today's sitting, dealt on the first read of the day and resumed after. */
  prayerFolderDeck: (folderId: string) => call<PrayerFolderDeck>(`/api/m/prayer/folders/${encodeURIComponent(folderId)}/deck`),
  prayerFolderDeckMore: (folderId: string, day: string) =>
    call<PrayerFolderDeck>(`/api/m/prayer/folders/${encodeURIComponent(folderId)}/deck/more`, { method: 'POST', body: JSON.stringify({ day }) }),
  prayerFolderDeckPass: (folderId: string, pos: number, outcome: 'prayed' | 'skipped', day: string) =>
    call<{ ok: true; outcome: 'prayed' | 'skipped'; reopened: boolean }>(`/api/m/prayer/folders/${encodeURIComponent(folderId)}/deck/${pos}`, { method: 'POST', body: JSON.stringify({ outcome, day }) }),
  prayerFolderDeckUndo: (folderId: string, pos: number, day: string) =>
    call<{ ok: true; outcome: 'prayed' | 'skipped' | null }>(`/api/m/prayer/folders/${encodeURIComponent(folderId)}/deck/${pos}?day=${encodeURIComponent(day)}`, { method: 'DELETE' }),
  prayerFolderDeckNote: (folderId: string, pos: number, day: string, body: string) =>
    call<{ id: string }>(`/api/m/prayer/folders/${encodeURIComponent(folderId)}/deck/${pos}/notes`, { method: 'POST', body: JSON.stringify({ day, body }) }),
  /** "Pray for <name>" from the Family page: that person's house-prayer card, then their ask card. */
  prayerPrayFor: (userId: string) =>
    call<{ day: string; cards: PrayerSessionCard[] }>(`/api/m/prayer/session/pray-for/${encodeURIComponent(userId)}`, { method: 'POST', body: '{}' }),
  prayerHouse: () => call<PrayerHouse>('/api/m/prayer/house'),
  setPrayerHouse: (text: string) => call<{ ok: true }>('/api/m/prayer/house', { method: 'PUT', body: JSON.stringify({ text }) }),
  prayerAsks: () => call<{ people: Array<{ person: PrayedBy; ask: PrayerAsk | null }>; ask_prompt: boolean }>('/api/m/prayer/asks'),
  setPrayerAsk: (userId: string, text: string) =>
    call<{ ok: true; ask: PrayerAsk }>(`/api/m/prayer/asks/${encodeURIComponent(userId)}`, { method: 'PUT', body: JSON.stringify({ text }) }),
  clearPrayerAsk: (userId: string) =>
    call<{ ok: true; cleared: boolean }>(`/api/m/prayer/asks/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
  prayerAskHistory: (userId: string) =>
    call<{ person: { id: string; name: string; glyph?: string }; lines: PrayerAskLine[] }>(`/api/m/prayer/asks/${encodeURIComponent(userId)}/history`),
  deletePrayerAskLine: (id: string) => call<{ ok: true }>(`/api/m/prayer/asks/lines/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  addPraise: (body: ({ subject_user_id: string } | { subject_name: string }) & { words: string }) =>
    call<{ id: string }>('/api/m/prayer/praises', { method: 'POST', body: JSON.stringify(body) }),
  removePraise: (id: string) => call<{ ok: true }>(`/api/m/prayer/praises/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  prayerFamilyRequests: () => call<PrayerFamilyRequests>('/api/m/prayer/family/requests'),
  prayerFamilyPraises: () => call<{ praises: PrayerFamilyPraise[] }>('/api/m/prayer/family/praises'),
  prayerFamilySetDown: () => call<{ requests: PrayerSetDown[] }>('/api/m/prayer/family/set-down'),
  prayerSessionSettings: (user?: string) =>
    call<PrayerSessionSettings>(`/api/m/prayer/session/settings${user ? `?user=${encodeURIComponent(user)}` : ''}`),
  prayerSessionCounts: (counts: PrayerSessionSettings['counts'], user?: string) =>
    call<{ ok: true }>(`/api/m/prayer/session/counts${user ? `?user=${encodeURIComponent(user)}` : ''}`, {
      method: 'PUT', body: JSON.stringify({ counts }),
    }),
  /** A folder's daily number (#151): a grown-up's own, or a girl's set by a parent (`user`). */
  prayerFolderNumber: (folderId: string, daily: number, user?: string) =>
    call<{ ok: true; daily: number }>(`/api/m/prayer/session/folders/${encodeURIComponent(folderId)}${user ? `?user=${encodeURIComponent(user)}` : ''}`, {
      method: 'PUT', body: JSON.stringify({ daily }),
    }),
  prayerSessionSwitches: (switches: Partial<PrayerSessionSettings['switches']>, user?: string) =>
    call<{ ok: true }>(`/api/m/prayer/session/switches${user ? `?user=${encodeURIComponent(user)}` : ''}`, {
      method: 'PUT', body: JSON.stringify(switches),
    }),
  prayerSchedule: (slug: string, body: { kind: PrayerScheduleKind; days?: number[]; date?: string }) =>
    call<{ ok: true }>(`/api/m/prayer/session/schedules/${encodeURIComponent(slug)}`, {
      method: 'PUT', body: JSON.stringify(body),
    }),
  bookPrayed: (slug: string) =>
    call<{ ok: true; marked: boolean }>(
      `/api/m/prayer/book/${encodeURIComponent(slug)}/prayed`,
      { method: 'POST' },
    ),
  bookUnprayed: (slug: string) =>
    call<{ ok: true; unmarked: boolean }>(
      `/api/m/prayer/book/${encodeURIComponent(slug)}/prayed`,
      { method: 'DELETE' },
    ),
  prayer: (id: string) => call<PrayerDetail>(`/api/m/prayer/requests/${id}`),
  addPrayer: (body: PrayerAudienceInput & {
    subject_user_id?: string | null;
    subject_name?: string | null;
    need: string;
    list?: PrayerList;
  }) =>
    call<{ id: string }>('/api/m/prayer/requests', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  prayed: (id: string) =>
    call<{ ok: true; marked: boolean }>(`/api/m/prayer/requests/${id}/prayed`, {
      method: 'POST',
    }),
  unprayed: (id: string) =>
    call<{ ok: true; unmarked: boolean }>(`/api/m/prayer/requests/${id}/prayed`, {
      method: 'DELETE',
    }),
  answerPrayer: (id: string, story: string) =>
    call<{ ok: true }>(`/api/m/prayer/requests/${id}/answered`, {
      method: 'POST',
      body: JSON.stringify({ story }),
    }),
  retirePrayer: (id: string) =>
    call<{ ok: true }>(`/api/m/prayer/requests/${id}/retire`, { method: 'POST' }),
  editPrayer: (id: string, patch: PrayerEditInput) =>
    call<{ ok: true }>(`/api/m/prayer/requests/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  addPrayerUpdate: (id: string, body: string) =>
    call<{ id: string }>(`/api/m/prayer/requests/${id}/updates`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    }),
  addPrayerNote: (id: string, body: string) =>
    call<{ id: string }>(`/api/m/prayer/requests/${id}/notes`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    }),
  /** tracked issue (prayer folders): the viewer's own folders and the ones shared with her, her own first. */
  prayerFolders: () => call<{ folders: PrayerFolderSummary[] }>('/api/m/prayer/folders'),
  prayerFolder: (id: string) => call<PrayerFolderPage>(`/api/m/prayer/folders/${encodeURIComponent(id)}`),
  addPrayerFolder: (body: { name: string; shares?: string[] }) =>
    call<{ id: string }>('/api/m/prayer/folders', { method: 'POST', body: JSON.stringify(body) }),
  /** One name (`{ name }`) or several in one submit, one per line (`{ lines }`). */
  addPrayerFolderNames: (id: string, body: { name: string } | { lines: string }) =>
    call<{ ok: true; added: Array<{ id: string; name: string }> }>(`/api/m/prayer/folders/${encodeURIComponent(id)}/names`, {
      method: 'POST', body: JSON.stringify(body),
    }),
  /** A prayer under a name: its folder, its name and who reads it all come from the name. */
  addPrayerFolderRequest: (nameId: string, need: string) =>
    call<{ id: string }>(`/api/m/prayer/folder-names/${encodeURIComponent(nameId)}/requests`, {
      method: 'POST', body: JSON.stringify({ need }),
    }),
  /** tracked issue (P6b): who can see a folder, sent as the whole list; the maker only. Someone left out loses it on her
   *  next read, and its cards leave her Pray today. */
  setPrayerFolderShares: (id: string, shares: string[]) =>
    call<{ ok: true; shared_with: PrayedBy[] }>(`/api/m/prayer/folders/${encodeURIComponent(id)}/shares`, {
      method: 'PUT', body: JSON.stringify({ shares }),
    }),
  /** Rename a folder: the maker only. */
  renamePrayerFolder: (id: string, name: string) =>
    call<{ ok: true }>(`/api/m/prayer/folders/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  /** Set a folder down: gone from every reader's page, stack and deck, its rows kept. The maker only. */
  setDownPrayerFolder: (id: string) =>
    call<{ ok: true }>(`/api/m/prayer/folders/${encodeURIComponent(id)}/set-down`, { method: 'POST', body: JSON.stringify({}) }),
  /** What setting a name down will set down with it (P5b's confirm, the maker only). */
  prayerFolderNameSetDownConfirm: (nameId: string) =>
    call<{ confirm: PrayerNameSetDownConfirm }>(`/api/m/prayer/folder-names/${encodeURIComponent(nameId)}/set-down`),
  /** Set a name down, sending back the confirm exactly as shown; a changed count answers 409 `confirm_changed`. */
  setDownPrayerFolderName: (nameId: string, confirm: PrayerNameSetDownConfirm) =>
    call<{ ok: true; set_down: number }>(`/api/m/prayer/folder-names/${encodeURIComponent(nameId)}/set-down`, { method: 'POST', body: JSON.stringify({ confirm }) }),
  /** What erasing a name for good will take, and that it cannot be undone (P5b's confirm, the maker only). */
  prayerFolderNameEraseConfirm: (nameId: string) =>
    call<{ confirm: PrayerNameEraseConfirm }>(`/api/m/prayer/folder-names/${encodeURIComponent(nameId)}/erase`),
  /** Erase a name for good, sending back the confirm exactly as shown. */
  erasePrayerFolderName: (nameId: string, confirm: PrayerNameEraseConfirm) =>
    call<{ ok: true; erased: number }>(`/api/m/prayer/folder-names/${encodeURIComponent(nameId)}/erase`, { method: 'POST', body: JSON.stringify({ confirm }) }),
  /** The Keeper's desk: each girl's folders, for a parent, read-only. */
  prayerDeskFolders: () => call<{ folders: PrayerFolderSummary[] }>('/api/m/prayer/desk/folders'),
  prayerDeskFolder: (id: string) => call<PrayerDeskFolderPage>(`/api/m/prayer/desk/folders/${encodeURIComponent(id)}`),
  mailbox: () => call<Mailbox>('/api/m/owlery/mailbox'),
  outbox: (to?: string) =>
    call<{ letters: OutboxLetter[] }>(
      `/api/m/owlery/outbox${to ? `?to=${encodeURIComponent(to)}` : ''}`,
    ),
  chest: (filter?: string) =>
    call<{ letters: Letter[] }>(
      `/api/m/owlery/chest${filter ? `?with=${encodeURIComponent(filter)}` : ''}`,
    ),
  letter: (id: string) => call<Letter>(`/api/m/owlery/letters/${id}`),
  sendLetter: (body: {
    audience: string;
    body_text?: string;
    ink_json?: string;
    stamps_json?: string;
    objects_json?: string;
    voice_media_id?: string;
    voice_seconds?: number;
  }) =>
    call<{ id: string }>('/api/m/owlery/letters', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  openLetter: (id: string) =>
    call<{ ok: true }>(`/api/m/owlery/letters/${id}/open`, { method: 'POST' }),
  claimOwl: (portrait: Owl['portrait'], name: string) =>
    call<{ owl: Owl }>('/api/m/owlery/owl', {
      method: 'POST',
      body: JSON.stringify({ portrait, name }),
    }),
  feedOwl: () =>
    call<{ care: OwlCare }>('/api/m/owlery/owl/feed', { method: 'POST' }),
  preenOwl: () =>
    call<{ care: OwlCare }>('/api/m/owlery/owl/preen', { method: 'POST' }),
  owls: () => call<{ owls: Owl[] }>('/api/m/owlery/owls'),
  mapState: () => call<MapState>('/api/m/map/state'),
  callDinner: () => call<DinnerResult>('/api/m/map/dinner', { method: 'POST' }),
  mapControls: (signal?: AbortSignal) => call<MapControls>('/api/m/map/controls', { signal }),
  mapPower: (entity_id: string, state: 'on' | 'off', signal?: AbortSignal) =>
    call<MapCommandResult & { outcome?: 'confirmed' | 'unknown' }>('/api/m/map/power', { method: 'POST', body: JSON.stringify({ entity_id, state }), signal }),
  mapMusicLibrary: (offset = 0, signal?: AbortSignal) => call<MapMusicPage>(`/api/m/map/music/library?offset=${offset}`, { signal }),
  mapMusicSearch: (query: string, offset = 0, signal?: AbortSignal) => call<MapMusicPage>(`/api/m/map/music/search?q=${encodeURIComponent(query)}&offset=${offset}`, { signal }),
  mapMusicPlay: (body: { entity_id: string; selection: string; target: 'room' | 'all'; topology: string; include_tv?: boolean }, signal?: AbortSignal) =>
    call<MapMusicResult>('/api/m/map/music/play', { method: 'POST', body: JSON.stringify(body), signal }),
  mapMusicControl: (body: { entity_id: string; action: 'play' | 'pause'; topology: string }, signal?: AbortSignal) =>
    call<MapMusicResult>('/api/m/map/music/control', { method: 'POST', body: JSON.stringify(body), signal }),
  mapMapping: () => call<MapMapping>('/api/m/map/mapping'),
  updateMapMapping: (patch: MapMappingPatch) =>
    call<MapMappingDevice>('/api/m/map/mapping', {
      method: 'POST',
      body: JSON.stringify(patch),
    }),
  refreshMapMapping: () =>
    call<MapRefreshReport>('/api/m/map/mapping/refresh', { method: 'POST' }),
  addMapSpell: (input: {
    entity_id: string;
    display_name?: string;
    glyph?: string;
    cast_by?: MapSpellCastBy;
  }) =>
    call<MapSpell>('/api/m/map/spells', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateMapSpell: (id: number, patch: MapSpellPatch) =>
    call<MapSpell>(`/api/m/map/spells/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  removeMapSpell: (id: number) =>
    call<{ ok: true }>(`/api/m/map/spells/${id}`, { method: 'DELETE' }),
  castMapSpell: (entity_id: string, verb: MapSpellVerb) =>
    call<Record<string, unknown>>('/api/m/map/spells/cast', {
      method: 'POST',
      body: JSON.stringify({ entity_id, verb }),
    }),
  mapDeviceToggle: (entity_id: string) =>
    call<MapCommandResult>('/api/m/map/toggle', {
      method: 'POST',
      body: JSON.stringify({ entity_id }),
    }),
  trainingState: () => call<TrainingState>('/api/m/training/state'),
  marginsBooks: () => call<{ books: MarginBook[] }>('/api/m/margins/books'),
  marginsChapter: (book: string, chapter: number) =>
    call<MarginChapter>(
      `/api/m/margins/chapter/${encodeURIComponent(book)}/${chapter}`,
    ),
  marginsRecent: (limit = 20) =>
    call<{ notes: MarginNote[] }>(`/api/m/margins/recent?limit=${limit}`),
  writeMarginNote: (input: {
    reference: string;
    body: string;
    prompted_by?: MarginPrompt | null;
  }) =>
    call<MarginNote>('/api/m/margins/notes', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  addMarginVersion: (id: string, body: string) =>
    call<MarginNote>(
      `/api/m/margins/notes/${encodeURIComponent(id)}/versions`,
      { method: 'POST', body: JSON.stringify({ body }) },
    ),
  reactToMarginNote: (id: string, kind: MarginReactionKind) =>
    call<MarginNote>(
      `/api/m/margins/notes/${encodeURIComponent(id)}/react`,
      { method: 'POST', body: JSON.stringify({ kind }) },
    ),
  replyToMarginNote: (id: string, body: string) =>
    call<MarginNote>(
      `/api/m/margins/notes/${encodeURIComponent(id)}/reply`,
      { method: 'POST', body: JSON.stringify({ body }) },
    ),
  hideMarginNote: (id: string, reason: string) =>
    call<MarginNote>(
      `/api/m/margins/notes/${encodeURIComponent(id)}/hide`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    ),
  unhideMarginNote: (id: string) =>
    call<MarginNote>(
      `/api/m/margins/notes/${encodeURIComponent(id)}/unhide`,
      { method: 'POST' },
    ),
  tasksToday: () => call<TasksToday>('/api/m/tasks/today'),
  tasksRequest: <T,>(path: string, method='GET', body?: unknown) => call<T>(`/api/m/tasks${path}`, {method,...(body === undefined ? {} : {body:JSON.stringify(body)})}),
  async tasksAudio(path: string, signal: AbortSignal, wallSession?: string): Promise<Blob> {
    const expected=wallSession?'/api/panel/m/tasks/tasks/':'/api/m/tasks/tasks/';
    if(!path.startsWith(expected)||!path.endsWith('/audio')||path.includes('?')||path.includes('#'))throw new Error('That voice address is not a task.');
    const sent=sending(path,'GET',wallSession?{'X-Burrow-Wall-Session':wallSession}:{});
    if(!sent)return never<Blob>();
    const response=await fetch(path,{signal,credentials:'same-origin',headers:wallSession?{'X-Burrow-Wall-Session':wallSession}:{}});
    if(!admitted(sent,response))return never<Blob>();
    if(!response.ok)throw new ApiError(response.status,'Daddy’s voice could not be played.');
    return response.blob();
  },
  tasksKeeper: (user: string) => call<TasksKeeperPayload>(`/api/m/tasks/keeper?user=${encodeURIComponent(user)}`),
  tasksRecord: (user: string) => call<TasksRecordPayload>(`/api/m/tasks/record?user=${encodeURIComponent(user)}`),
  addTask: (input: TaskInput) => call<SavedTask>('/api/m/tasks/tasks', {method:'POST', body:JSON.stringify(input)}),
  patchTask: (id: string, input: Partial<TaskInput>) => call<SavedTask>(`/api/m/tasks/tasks/${encodeURIComponent(id)}`, {method:'PATCH', body:JSON.stringify(input)}),
  assignTask: (id: string, input: Pick<TaskInput, 'who' | 'mode' | 'start_person'>) => call<SavedTask>(`/api/m/tasks/tasks/${encodeURIComponent(id)}/assign`, {method:'POST', body:JSON.stringify(input)}),
  archiveTask: (id: string) => call<{ok: boolean}>(`/api/m/tasks/tasks/${encodeURIComponent(id)}/archive`, {method:'POST'}),
  markTask: (input: TaskMark) => call<TasksToday>('/api/m/tasks/marks', {method:'POST', body:JSON.stringify(input)}),
  stepTask: (input: TaskMark & {step_id: string}) => call<TasksToday>('/api/m/tasks/steps', {method:'POST', body:JSON.stringify(input)}),
  sendBackTask: (input: TaskSendBack) => call<TasksToday>('/api/m/tasks/send-backs', {method:'POST', body:JSON.stringify(input)}),
  pardonTask: (input: TaskPardon) => call<{ok: boolean}>('/api/m/tasks/pardons', {method:'POST', body:JSON.stringify(input)}),
  undoTaskPardon: (input: TaskPardon) => call<{ok: boolean}>('/api/m/tasks/pardons', {method:'DELETE', body:JSON.stringify(input)}),
  setTaskPin: (user: string, pin: string) => call<{ok: boolean}>(`/api/m/tasks/people/${encodeURIComponent(user)}/pin`, {method:'POST', body:JSON.stringify({pin})}),
  setTaskReadAloud: (user: string, read_aloud: boolean) => call<{ok: boolean}>(`/api/m/tasks/people/${encodeURIComponent(user)}`, {method:'PATCH', body:JSON.stringify({read_aloud})}),
  narrateTask: (id: string) => call<TaskVoice>(`/api/m/tasks/tasks/${encodeURIComponent(id)}/narration`, {method:'POST'}),
  // ── Zone Mode (Phase 48) ──
  zoneMode: () => call<ZoneModeView>('/api/m/tasks/zone-mode'),
  zoneControl: (action: 'start' | 'stop' | 'restart' | 'extend') => call<ZoneControlResponse>(`/api/m/tasks/zone-mode/${action}`, {method:'POST'}),
  zoneUnlock: () => call<ZoneControlResponse>('/api/m/tasks/zone-mode/unlock', {method:'POST'}),
  // A parent marks a girl done (C47): every zone of hers still open, as that parent.
  zoneGirlDone: (userId: string) => call<ZoneControlResponse>(`/api/m/tasks/zone-mode/girls/${encodeURIComponent(userId)}/done`, {method:'POST'}),
  zoneSettings: () => call<ZoneSettings>('/api/m/tasks/zone-mode/settings'),
  saveZoneSettings: (body: Partial<ZoneSettings>) => call<ZoneSettings>('/api/m/tasks/zone-mode/settings', {method:'PATCH', body:JSON.stringify(body)}),
  // ── The Typing Tutor ──
  typingLessons: () =>
    call<{ lessons: TypingLesson[]; passages: TypingLesson[] }>(
      '/api/m/typing/lessons',
    ),
  typingMe: () => call<TypingMe>('/api/m/typing/me'),
  typingRun: (body: TypingRunInput) =>
    call<TypingRun>('/api/m/typing/runs', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  typingBoard: (week?: string) =>
    call<TypingBoard>(
      week
        ? `/api/m/typing/board?week=${encodeURIComponent(week)}`
        : '/api/m/typing/board',
    ),
  typingKeeper: () => call<TypingKeeperState>('/api/m/typing/keeper'),
  typingSwitch: (body: TypingSwitchInput) =>
    call<TypingSwitchResult>('/api/m/typing/switches', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  // ── The Calendar (shared contract) ──
  calendarState: () => call<CalendarState>('/api/m/calendar/state'),
  /** from/to are YYYY-MM-DD inclusive, at most 62 days apart. */
  calendarRange: (from: string, to: string) =>
    call<CalendarRange>(
      `/api/m/calendar/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    ),
  calendarToday: () => call<CalendarDayView>('/api/m/calendar/today'),
  /** Keeper only. */
  calendarKeeper: () => call<CalendarState>('/api/m/calendar/keeper'),
  /** Keeper only: pause clears the feed's events and stops syncing; resume syncs at once. */
  calendarFeedAction: (id: CalendarFeedId, action: 'pause' | 'resume' | 'sync') =>
    call<CalendarFeed>(`/api/m/calendar/feeds/${id}/${action}`, { method: 'POST' }),
  // ── The Telly (shared contract) ──
  /** One person's own budget, plus the shared television when it is actually on. */
  tellyState: () => call<TellyState>('/api/m/telly/state'),
  /** Keeper only. */
  tellyKeeper: () => call<TellyKeeperView>('/api/m/telly/keeper'),
  /** Keeper only: 7 or 30 days, with every row's play/pause spans. */
  tellyHistory: (days: 7 | 30 = 7) =>
    call<TellyHistory>(`/api/m/telly/history?days=${days}`),
  /** Keeper only. `minutes: null` is unlimited, and it is a real answer. */
  tellySetRule: (
    budget_id: string,
    category: TellyCategory,
    daypart: TellyDaypart,
    minutes: number | null,
  ) =>
    call<TellyRuleSaved>('/api/m/telly/rules', {
      method: 'POST',
      body: JSON.stringify({ budget_id, category, daypart, minutes }),
    }),
  /** Keeper only. HH:MM, and the television has to open before it closes. */
  tellySetWindow: (
    budget_id: string,
    daypart: TellyDaypart,
    open_at: string,
    close_at: string,
  ) =>
    call<TellyWindowSaved>('/api/m/telly/window', {
      method: 'POST',
      body: JSON.stringify({ budget_id, daypart, open_at, close_at }),
    }),
  /** Keeper only: one tap turns an unknown screen into "the TV" or "Maya's". */
  tellyMapDevice: (id: string, budget_id: string | null) =>
    call<TellyDevice>(`/api/m/telly/devices/${encodeURIComponent(id)}/map`, {
      method: 'POST',
      body: JSON.stringify({ budget_id }),
    }),
  /** Keeper only. `category: null` puts the library back to unmapped. */
  tellyMapLibrary: (key: string, category: TellyCategory | null) =>
    call<TellyLibrary>(`/api/m/telly/libraries/${encodeURIComponent(key)}/map`, {
      method: 'POST',
      body: JSON.stringify({ category }),
    }),
  /** Keeper only: tonight's extension. It expires at midnight and never edits a rule. */
  tellyGrant: (
    budget_id: string,
    kind: 'extend' | 'unlock',
    category: TellyCategory | null = null,
    minutes: number | null = null,
  ) =>
    call<TellyGrant>('/api/m/telly/grants', {
      method: 'POST',
      body: JSON.stringify({ budget_id, kind, category, minutes }),
    }),
  /** Keeper only: a Plex profile that is never charged and never stopped. */
  tellySetExempt: (id: string, exempt: boolean) =>
    call<TellyAccount>(`/api/m/telly/accounts/${encodeURIComponent(id)}/exempt`, {
      method: 'POST',
      body: JSON.stringify({ exempt }),
    }),
  groceryState: () => call<GroceryState>('/api/m/grocery/state'),
  addGroceryItem: (name: string, qty_note?: string) =>
    call<GroceryItem>('/api/m/grocery/items', {
      method: 'POST',
      body: JSON.stringify(qty_note === undefined ? { name } : { name, qty_note }),
    }),
  checkOffGroceryItem: (id: string) =>
    call<GroceryItem>(
      `/api/m/grocery/items/${encodeURIComponent(id)}/done`,
      { method: 'POST' },
    ),
  schoolState: () => call<SchoolState>('/api/m/school/state'),
  schoolKeeper: () => call<SchoolKeeperState>('/api/m/school/keeper'),
  setSchoolStudent: (userId: string, enabled: boolean) =>
    call<SchoolKeeperStudent>('/api/m/school/students', {
      method: 'POST',
      body: JSON.stringify({ user_id: userId, enabled }),
    }),
  createSchoolBook: (input: SchoolBookInput) =>
    call<SchoolKeeperBook>('/api/m/school/books', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateSchoolBook: (id: string, patch: SchoolBookPatch) =>
    call<SchoolKeeperBook>(`/api/m/school/books/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  overrideSchoolNarration: (id: string, grade: string, note?: string | null) =>
    call<SchoolOverrideResult>(
      `/api/m/school/narrations/${encodeURIComponent(id)}/override`,
      {
        method: 'POST',
        body: JSON.stringify({ grade, note: note?.trim() || null }),
      },
    ),
  async createSchoolNarration(input: SchoolNarrationInput): Promise<SchoolNarrationRecord> {
    const form = new FormData();
    form.append('audio', input.audio, input.filename);
    form.append('client_id', input.client_id);
    if (input.book_id) form.append('book_id', input.book_id);
    if (input.declared_reading) form.append('declared_reading', input.declared_reading);
    if (input.retake_of) form.append('retake_of', input.retake_of);
    let ok = false;
    try {
      const sent = sending('/api/m/school/narrations', 'POST');             // A5: the same gate as `call`
      if (!sent) return never<SchoolNarrationRecord>();
      const res = await fetch('/api/m/school/narrations', {
        method: 'POST',
        credentials: 'same-origin',
        body: form,
      });
      if (!admitted(sent, res)) return never<SchoolNarrationRecord>();
      ok = res.ok;
      const body = await res.json().catch(() => null);
      if (documentRetired()) return never<SchoolNarrationRecord>();
      if (!res.ok) throw new ApiError(res.status, body?.message ?? 'that narration did not go');
      return body as SchoolNarrationRecord;
    } finally {
      reportWrite('/api/m/school/narrations', 'POST', ok);
    }
  },
  createSchoolTypedNarration: (input: SchoolTypedNarrationInput) =>
    call<SchoolNarrationRecord>('/api/m/school/narrations', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  schoolDraft: () =>
    call<{ draft: SchoolDraft | null }>('/api/m/school/draft'),
  async saveSchoolDraft(input: SchoolDraftInput): Promise<{ draft: SchoolDraft }> {
    let ok = false;
    try {
      const sent = sending('/api/m/school/draft', 'POST');                   // A5: the same gate as `call`
      if (!sent) return never<{ draft: SchoolDraft }>();
      const res = await fetch('/api/m/school/draft', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (!admitted(sent, res)) return never<{ draft: SchoolDraft }>();
      ok = res.ok;
      const body = await res.json().catch(() => null);
      if (documentRetired()) return never<{ draft: SchoolDraft }>();
      if (res.status === 409) {
        throw new SchoolDraftConflictError(
          body?.message ?? 'that draft changed while you were writing',
          body?.draft ?? null,
        );
      }
      if (!res.ok) {
        throw new ApiError(res.status, body?.message ?? 'that draft did not save');
      }
      return body as { draft: SchoolDraft };
    } finally {
      reportWrite('/api/m/school/draft', 'POST', ok);
    }
  },
  discardSchoolDraft: () =>
    call<{ draft: null }>('/api/m/school/draft', { method: 'DELETE' }),
  trainingBook: (userId: string) =>
    call<TrainingBook>(`/api/m/training/book/${encodeURIComponent(userId)}`),
  trainingTrends: (userId: string) =>
    call<TrainingTrends>(`/api/m/training/trends/${encodeURIComponent(userId)}`),
  trainingMovements: () => call<string[]>('/api/m/training/movements'),
  trainingPrefill: (movement: string) =>
    call<TrainingPrefill>(
      `/api/m/training/prefill/${encodeURIComponent(movement)}`,
    ),
  createTrainingSet: (input: TrainingCreateSetInput) =>
    call<TrainingTrackerSet>('/api/m/training/sets', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateTrainingSet: (id: string, input: TrainingSetInput) =>
    call<TrainingTrackerSet>(`/api/m/training/sets/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteTrainingSet: (id: string) =>
    call<{ deleted: true; id: string }>(
      `/api/m/training/sets/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),
  setTrainingWeight: (lbs: number) =>
    call<TrainingBodyWeight>('/api/m/training/weight', {
      method: 'POST',
      body: JSON.stringify({ lbs }),
    }),
  trainingFoodRecents: () =>
    call<TrainingFoodEntry[]>('/api/m/training/recents'),
  searchTrainingFoods: (query: string) =>
    call<TrainingFood[]>(
      `/api/m/training/foods/search?q=${encodeURIComponent(query)}`,
    ),
  createTrainingFood: (input: TrainingFoodInput) =>
    call<TrainingFoodEntry>('/api/m/training/food', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateTrainingFood: (id: string, patch: TrainingFoodPatch) =>
    call<TrainingFoodEntry>(`/api/m/training/food/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteTrainingFood: (id: string) =>
    call<{ deleted: true; id: string }>(
      `/api/m/training/food/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),
  logTraining: (input: TrainingLogInput) =>
    call<TrainingLogEntry>('/api/m/training/log', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  toggleTrainingMeal: (meal: TrainingMeal) =>
    call<{ meal: TrainingMeal; marked: boolean; marked_at: string | null }>(
      '/api/m/training/meals/toggle',
      {
        method: 'POST',
        body: JSON.stringify({ meal }),
      },
    ),
  createTrainingRoutine: (input: TrainingRoutineInput) =>
    call<TrainingRoutine>('/api/m/training/routines', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateTrainingRoutine: (
    id: string,
    input: TrainingRoutineInput & { archived?: boolean },
  ) =>
    call<TrainingRoutine>(`/api/m/training/routines/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  assignTrainingRoutine: (input: {
    user_id: string;
    routine_id: string;
    days: string | null;
  }) =>
    call<{
      id: string;
      user_id: string;
      routine_id: string;
      days: string | null;
      ended_at: string | null;
    }>('/api/m/training/assignments', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  endTrainingAssignment: (id: string) =>
    call<{ id: string; ended_at: string }>(
      `/api/m/training/assignments/${encodeURIComponent(id)}/end`,
      { method: 'POST' },
    ),
  setTrainingTarget: (userId: string, proteinGrams: number | null) =>
    call<{ user_id: string; protein_grams: number | null }>(
      '/api/m/training/targets',
      {
        method: 'POST',
        body: JSON.stringify({ user_id: userId, protein_grams: proteinGrams }),
      },
    ),
  setTrainingSwitch: (
    userId: string,
    feature: TrainingFeature,
    enabled: boolean,
  ) =>
    call<{
      user_id: string;
      feature: TrainingFeature;
      enabled: boolean;
      set_by: string | null;
      updated_at: string;
    }>('/api/m/training/switches', {
      method: 'POST',
      body: JSON.stringify({ user_id: userId, feature, enabled }),
    }),
  controlMapMedia: (entity_id: string, action: 'play' | 'pause') =>
    call<MapCommandResult>('/api/m/map/media', {
      method: 'POST',
      body: JSON.stringify({ entity_id, action }),
    }),
  controlMapRemote: (entity_id: string, command: MapRemoteCommand) =>
    call<MapCommandResult>('/api/m/map/remote', {
      method: 'POST',
      body: JSON.stringify({ entity_id, command }),
    }),
  async mapDeviceSnapshot(entityId: string): Promise<Blob> {
    const sent = sending(`/api/m/map/snapshot/${encodeURIComponent(entityId)}`, 'GET');
    if (!sent) return never<Blob>();
    const res = await fetch(
      `/api/m/map/snapshot/${encodeURIComponent(entityId)}`,
      { credentials: 'same-origin' },
    );
    if (!admitted(sent, res)) return never<Blob>();
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new ApiError(res.status, body?.message ?? 'that eye could not see');
    }
    return res.blob();
  },
  panelMapState: () => call<MapPanelBlock>('/api/panel/m/map/state'),
  /** The wall's memories viewer: every photo of today's stored set. Answers only the wall's own networks; anywhere else it is a 404. */
  panelPensieveMemories: () => call<PensieveWallDay>('/api/panel/m/pensieve/memories'),
  /** One year's whole day for the wall's memories viewer. The wall's own networks only, as the read above. */
  panelPensieveMemoriesYear: (year: number) => call<PensieveWallYearDay>(`/api/panel/m/pensieve/memories/${year}`),
  panelGroceryState: () =>
    call<GroceryPanelState>('/api/panel/m/grocery/state'),
  panelTasksToday: () => call<TasksBoard>('/api/panel/m/tasks/today'),
  /** The login-free wall reads the session; its controls go through `tasksWall` with a parent's wall session. */
  panelZoneMode: () => call<ZoneModeView>('/api/panel/m/tasks/zone-mode'),
  openTasksWall: (user_id: string, pin: string) => call<TaskWallOpen>('/api/panel/m/tasks/open', {method:'POST',body:JSON.stringify({user_id,pin})}),
  // Callers hold the session only in page memory. This helper never persists it.
  tasksWall: <T,>(path: string, wall_session: string, method='GET', body?: unknown) => call<T>(`/api/panel/m/tasks${path}`, {method,headers:{...(body === undefined ? {} : {'content-type':'application/json'}),'X-Burrow-Wall-Session':wall_session},...(body === undefined ? {} : {body:JSON.stringify(body)})}),
  panelAddGroceryItem: (name: string, qty_note?: string) =>
    call<GroceryPanelItem>('/api/panel/m/grocery/items', {
      method: 'POST',
      body: JSON.stringify(
        qty_note === undefined ? { name } : { name, qty_note },
      ),
    }),
  panelCastMapSpell: (entity_id: string, verb: MapSpellVerb) =>
    call<Record<string, unknown>>('/api/panel/m/map/spells/cast', {
      method: 'POST',
      body: JSON.stringify({ entity_id, verb }),
    }),
  panelMapToggle: (entity_id: string) =>
    call<MapCommandResult>('/api/panel/m/map/toggle', {
      method: 'POST',
      body: JSON.stringify({ entity_id }),
    }),
  panelMapPower: (entity_id: string, state: 'on' | 'off') =>
    call<MapCommandResult>('/api/panel/m/map/toggle', {
      method: 'POST',
      body: JSON.stringify({ entity_id, state }),
    }),
  panelMapMedia: (entity_id: string, action: 'play' | 'pause') =>
    call<MapCommandResult>('/api/panel/m/map/media', {
      method: 'POST',
      body: JSON.stringify({ entity_id, action }),
    }),
  /** The kitchen wall's TV remote (run ISA burrow-wall-map ISC-23): the phone's remote at kid level. */
  panelMapRemote: (entity_id: string, command: MapRemoteCommand) =>
    call<MapCommandResult>('/api/panel/m/map/remote', {
      method: 'POST',
      body: JSON.stringify({ entity_id, command }),
    }),
  /** The kitchen wall's music (run ISA burrow-wall-command-center F5): every room and everyone's hearted lists. */
  panelMusicState: () => call<WallMusicState>('/api/panel/m/music/state'),
  panelMusicControl: (room: string, action: WallMusicAction, value?: number) =>
    call<WallMusicResult>('/api/panel/m/music/control', { method: 'POST', body: JSON.stringify({ room, action, value }) }),
  panelMusicPlay: (id: string, rooms: string[] | undefined, confirmation?: string) =>
    call<WallMusicResult>('/api/panel/m/music/play', { method: 'POST', body: JSON.stringify({ id, rooms, confirmation }) }),
  panelMusicGroup: (room: string, rooms: string[], confirmation?: string) =>
    call<WallMusicResult>('/api/panel/m/music/group', { method: 'POST', body: JSON.stringify({ room, rooms, confirmation }) }),
  async panelMapSnapshot(entityId: string): Promise<Blob> {
    const sent = sending(`/api/panel/m/map/snapshot/${encodeURIComponent(entityId)}`, 'GET');
    if (!sent) return never<Blob>();
    const res = await fetch(
      `/api/panel/m/map/snapshot/${encodeURIComponent(entityId)}`,
      { credentials: 'same-origin' },
    );
    if (!admitted(sent, res)) return never<Blob>();
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new ApiError(res.status, body?.message ?? 'that eye could not see');
    }
    return res.blob();
  },
  panel: () =>
    call<{
      today: string;
      /** The house season; the wall follows a parent's switch on its next read. */
      season?: SeasonPayload;
      branding?: HouseBranding;
      pat?: boolean;
      blocks: {
        christmas?: ChristmasPanelBlock;
        scriptorium?: { people: PanelProgress[]; verse: { reference: string; text: string } | null };
        owlery?: OwleryPanelBlock;
        copywork?: CopyworkPanelBlock;
        tasks?: TasksBoard;
        grocery?: GroceryPanelBlock;
        map?: MapPanelBlock;
        /** null whenever no plan is on the table, or the plan has finished. */
        devotions?: DevotionsPanelBlock | null;
        calendar?: CalendarDayView;
        telly?: TellyPanelBlock;
        typing?: TypingPanelBlock;
        pensieve?: PensievePanelBlock;
      };
    }>('/api/panel'),
  copyworkAssignments: (user?: string) =>
    call<{ assignments: CopyworkAssignment[] }>(
      `/api/m/copywork/assignments${user ? `?user=${encodeURIComponent(user)}` : ''}`,
    ),
  copyworkPassage: (reference: string) =>
    call<CopyworkPassage>(
      `/api/m/copywork/passage?ref=${encodeURIComponent(reference)}`,
    ),
  assignCopywork: (user_id: string, reference: string, reps: number) =>
    call<{ id: string }>('/api/m/copywork/assignments', {
      method: 'POST',
      body: JSON.stringify({ user_id, reference, reps }),
    }),
  cancelCopywork: (id: string) =>
    call<{ ok: true }>(
      `/api/m/copywork/assignments/${encodeURIComponent(id)}/cancel`,
      { method: 'POST' },
    ),
  completeCopyworkRep: (id: string, text: string, duration_ms: number) =>
    call<{ rep: CopyworkRep; completed: boolean }>(
      `/api/m/copywork/assignments/${encodeURIComponent(id)}/reps`,
      {
        method: 'POST',
        body: JSON.stringify({ text, duration_ms }),
      },
    ),
  // ── The Daily Bread ──
  // The family-facing name is The Daily Bread; the mount is `devotions`, frozen
  // at first migration exactly as the Remembrall's is.
  devotionsToday: () => call<DevotionToday>('/api/m/devotions/today'),
  devotionDays: () => call<DevotionEarlierDays>('/api/m/devotions/days'),
  devotionDay: (day: number) => call<DevotionTodayReading>(`/api/m/devotions/days/${day}`),
  markDevotionDayRead: (day: number) => call<{ ok: true; marked: boolean }>(`/api/m/devotions/days/${day}/read`, { method: 'POST' }),
  unmarkDevotionDayRead: (day: number) => call<{ ok: true; unmarked: boolean }>(`/api/m/devotions/days/${day}/read`, { method: 'DELETE' }),
  devotionNarration: (day?: number) => call<DevotionNarration>(`/api/m/devotions/narration/today${day === undefined ? '' : `?day=${day}`}`),
  makeDevotionNarration: (day?: number) => call<DevotionNarration>(`/api/m/devotions/narration/today${day === undefined ? '' : `?day=${day}`}`, { method: 'POST' }),
  devotionNarrationSettings: () => call<DevotionNarrationSettings>('/api/m/devotions/narration/settings'),
  setDevotionNarrationLimit: (monthly_chars: number | null) => call<DevotionNarrationSettings>('/api/m/devotions/narration/settings', { method: 'PUT', body: JSON.stringify({ monthly_chars }) }),
  markDevotionRead: () =>
    call<{ ok: true; marked: boolean }>('/api/m/devotions/read', { method: 'POST' }),
  unmarkDevotionRead: () =>
    call<{ ok: true; unmarked: boolean }>('/api/m/devotions/read', { method: 'DELETE' }),
  devotionShelf: () => call<DevotionShelf>('/api/m/devotions/shelf'),
  devotionPlan: (id: string) =>
    call<DevotionPlanDetail>(`/api/m/devotions/plans/${encodeURIComponent(id)}`),
  /** One day's readings in full — the Keeper's Read control, fetched on demand. */
  devotionPlanDayText: (planId: string, day: number) =>
    call<DevotionPlanDayText>(
      `/api/m/devotions/plans/${encodeURIComponent(planId)}/days/${day}/text`,
    ),
  createDevotionPlan: (name: string, days: DevotionNewPlanDay[]) =>
    call<{ id: string }>('/api/m/devotions/plans', {
      method: 'POST',
      body: JSON.stringify({ name, days }),
    }),
  patchDevotionDay: (planId: string, day: number, patch: DevotionDayPatch) =>
    call<{ ok: true }>(
      `/api/m/devotions/plans/${encodeURIComponent(planId)}/days/${day}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
    ),
  activateDevotionPlan: (planId: string, start?: DevotionStart) =>
    call<{ ok: true; starts_tomorrow: boolean }>('/api/m/devotions/active', {
      method: 'POST',
      body: JSON.stringify({ plan_id: planId, ...(start ? { start } : {}) }),
    }),
  pauseDevotions: (paused: boolean) =>
    call<{ ok: true }>('/api/m/devotions/active', {
      method: 'POST',
      body: JSON.stringify({ paused }),
    }),
  approveAllDevotionQuestions: (planId: string) =>
    call<{ ok: true; sealed: number }>(
      `/api/m/devotions/plans/${encodeURIComponent(planId)}/approve-all`,
      { method: 'POST' },
    ),
  /**
   * `day` seals the house's attention on ONE day; `days` widens the forward
   * window. Neither is guessed — an empty body lets the server pick its own.
   */
  draftDevotionQuestions: (
    planId: string,
    opts?: { days?: number; day?: number },
  ) =>
    call<{
      drafted: number;
      outcome?: DevotionAiOutcome;
      already?: { drafted: number; sealed: number };
    }>(
      `/api/m/devotions/plans/${encodeURIComponent(planId)}/draft-questions`,
      {
        method: 'POST',
        body: JSON.stringify({
          ...(opts?.days ? { days: opts.days } : {}),
          ...(opts?.day ? { day: opts.day } : {}),
        }),
      },
    ),
  askDevotionPlan: (brief: string, lengthDays?: number) =>
    call<{ id?: string; outcome: DevotionAiOutcome }>('/api/m/devotions/plans/ai', {
      method: 'POST',
      body: JSON.stringify({
        brief,
        ...(lengthDays ? { length_days: lengthDays } : {}),
      }),
    }),

  // The family-facing name is The Remembrall. This machine-facing mount stays
  // `/api/m/scriptorium/*` because scopes, tokens, exports and audit history
  // all derive from the frozen module id.
  queue: (limit = 40, deckId?: string) =>
    call<ReviewQueue>(
      `/api/m/scriptorium/queue?limit=${limit}${
        deckId ? `&deck=${encodeURIComponent(deckId)}` : ''
      }`,
    ),
  guidedCurrent: (deckId?: string) =>
    guidedCall(`current${deckId ? `?deck=${encodeURIComponent(deckId)}` : ''}`),
  guidedStart: (deckId?: string) =>
    guidedCall(`start${deckId ? `?deck=${encodeURIComponent(deckId)}` : ''}`, {}),
  // The deck rides every step, so a deck session stays on its deck after the
  // first answer (2026-11-12).
  guidedReveal: (revision: number | null, deckId?: string) =>
    guidedCall(`reveal${deckId ? `?deck=${encodeURIComponent(deckId)}` : ''}`, { revision }),
  guidedAnswer: (revision: number | null, key: string, outcome: GuidedAnswer, deckId?: string) =>
    guidedCall(`answer${deckId ? `?deck=${encodeURIComponent(deckId)}` : ''}`, { revision, key, outcome }),
  guidedContinue: (revision: number | null, deckId?: string) =>
    guidedCall(`continue${deckId ? `?deck=${encodeURIComponent(deckId)}` : ''}`, { revision }),
  guidedFinish: () => guidedCall('finish', {}),
  guidedPrefs: (user?: string) =>
    call<GuidedPrefs>(`/api/m/scriptorium/prefs?guided=1${user ? `&user=${encodeURIComponent(user)}` : ''}`),
  setGuidedPrefs: (patch: Partial<Omit<GuidedPrefs, 'user_id'>>, user?: string) =>
    call<GuidedPrefs>(`/api/m/scriptorium/prefs?guided=1${user ? `&user=${encodeURIComponent(user)}` : ''}`, {
      method: 'PATCH', body: JSON.stringify(patch),
    }),
  undo: () =>
    call<{ undone: { card_id: string; template: string; reference: string | null } | null; remaining: number }>(
      '/api/m/scriptorium/undo',
      { method: 'POST' },
    ),
  cardAct: (card_id: string, action: CardAction, days?: number) =>
    call<{ ok: true; due?: string; remaining: number }>(`/api/m/scriptorium/cards/${card_id}/act`, {
      method: 'POST',
      body: JSON.stringify({ action, days }),
    }),
  // Parking, burying, postponing and starting over happen to the VERSE, because
  // since tracked issue that is what holds the schedule. `/cards/:id/act` REFUSES a
  // verse card, so the screen must pick the route by `kind`.
  verseAct: (note_id: string, action: VerseAction, days?: number) =>
    call<{ ok: true; due?: string; remaining: number }>(
      `/api/m/scriptorium/verses/${note_id}/act`,
      {
        method: 'POST',
        body: JSON.stringify({ action, days }),
      },
    ),
  prefs: (user?: string) =>
    call<SchedulerPrefs>(`/api/m/scriptorium/prefs${user ? `?user=${user}` : ''}`),
  setPrefs: (patch: Partial<Omit<SchedulerPrefs, 'user_id'>>, user?: string) =>
    call<SchedulerPrefs>(`/api/m/scriptorium/prefs${user ? `?user=${user}` : ''}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  stats: (user?: string) => call<Stats>(`/api/m/scriptorium/stats${user ? `?user=${user}` : ''}`),
  stuck: () => call<{ stuck: StuckCard[] }>('/api/m/scriptorium/stuck'),
  ladder: (user?: string) =>
    call<{ ladder: LadderPassage[] }>(
      user
        ? `/api/m/scriptorium/ladder?user=${encodeURIComponent(user)}`
        : '/api/m/scriptorium/ladder',
    ),
  /**
   * Answer one prompt.
   *
   * TWO SHAPES, and which one you send says which scheduler answers. Pass a
   * card id (a plain string) for the card path, exactly as before; pass
   * `{ note_id }` for a verse. Rating 0 is "I read it" and is only ever sent
   * from the read rung — the server refuses it anywhere else.
   */
  review: (
    target: string | { note_id: string },
    rating: 0 | 1 | 2 | 3 | 4,
    duration_ms?: number,
  ) =>
    call<ReviewResult>('/api/m/scriptorium/review', {
      method: 'POST',
      body: JSON.stringify({
        ...(typeof target === 'string' ? { card_id: target } : { note_id: target.note_id }),
        rating,
        duration_ms,
      }),
    }),
  progress: () => call<Progress[]>('/api/m/scriptorium/progress'),
  adminOverview: () => call<AdminOverview[]>('/api/m/scriptorium/overview'),
  adminBulk: (user: string, action: AdminBulkAction, deck?: string) =>
    call<{ acted: number }>('/api/m/scriptorium/bulk', {
      method: 'POST',
      body: JSON.stringify({ user, action, ...(deck ? { deck } : {}) }),
    }),

  // ── keeper's desk ──
  myActivity: () => call<ActivityPerson>('/api/me/activity'),
  adminActivityOverview: () => call<ActivityOverview>('/api/admin/stats/overview'),
  adminActivityLog: (page = 1, limit = 25) =>
    call<ActivityLogPage>(`/api/admin/stats/log?page=${page}&limit=${limit}`),
  adminPeople: () => call<AdminPerson[]>('/api/admin/people'),
  adminCreatePerson: (person: AdminPersonDraft & { auth_kind: 'password'; secret: string }) =>
    call<AdminPerson>('/api/admin/people', {
      method: 'POST',
      body: JSON.stringify(person),
    }),
  adminUpdatePerson: (id: string, patch: Partial<AdminPersonDraft>) =>
    call<AdminPerson>(`/api/admin/people/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  adminResetSecret: (id: string, secret: string) =>
    call<{ ok: true }>(`/api/admin/people/${encodeURIComponent(id)}/secret`, {
      method: 'POST',
      body: JSON.stringify({ secret }),
    }),
  adminSetGrants: (id: string, grants: string[]) =>
    call<AdminPerson>(`/api/admin/people/${encodeURIComponent(id)}/grants`, {
      method: 'PUT',
      body: JSON.stringify({ grants }),
    }),
  adminDisablePerson: (id: string) =>
    call<AdminPerson>(`/api/admin/people/${encodeURIComponent(id)}/disable`, {
      method: 'POST',
    }),
  adminEnablePerson: (id: string) =>
    call<AdminPerson>(`/api/admin/people/${encodeURIComponent(id)}/enable`, {
      method: 'POST',
    }),
  adminUnlock: (id: string) =>
    call<{ ok: true }>(`/api/admin/people/${encodeURIComponent(id)}/unlock`, {
      method: 'POST',
    }),
  adminSessions: () => call<AdminSession[]>('/api/admin/sessions'),
  adminEndSession: (id: string) =>
    call<{ ok: true }>(`/api/admin/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  adminAudit: (filters: { limit?: number; action?: string; actor?: string } = {}) => {
    const params = new URLSearchParams();
    if (filters.limit) params.set('limit', String(filters.limit));
    if (filters.action?.trim()) params.set('action', filters.action.trim());
    if (filters.actor?.trim()) params.set('actor', filters.actor.trim());
    const query = params.toString();
    return call<AuditRow[]>(`/api/admin/audit${query ? `?${query}` : ''}`);
  },
  adminTokens: () => call<AgentToken[]>('/api/admin/tokens'),
  adminMintToken: (name: string, scopes: string[], userId?: string) =>
    call<{ token: string }>('/api/admin/tokens', {
      method: 'POST',
      body: JSON.stringify({ name, scopes, ...(userId ? { user_id: userId } : {}) }),
    }),
  adminRevokeToken: (id: string) =>
    call<{ ok: true }>(`/api/admin/tokens/${encodeURIComponent(id)}/revoke`, {
      method: 'POST',
    }),
  adminScopes: () => call<ScopeOption[]>('/api/admin/scopes'),
  adminIlluminator: () => call<AdminIlluminator>('/api/admin/illuminator'),
  adminSetIlluminatorCap: (image_daily_cap: number) =>
    call<AdminIlluminator>('/api/admin/illuminator', {
      method: 'PATCH',
      body: JSON.stringify({ image_daily_cap }),
    }),

  // ── authoring ──
  decks: () => call<Deck[]>('/api/m/scriptorium/decks'),
  ankiStatus: () => call<AnkiStatus>('/api/m/scriptorium/anki/status'),
  updateDeckOrder: (slug: string, learn_in_order: boolean) =>
    call<Pick<Deck, 'id' | 'slug' | 'name' | 'description' | 'learn_in_order'>>(
      `/api/m/scriptorium/decks/${encodeURIComponent(slug)}`, {
        method: 'PATCH',
        body: JSON.stringify({ learn_in_order }),
      },
    ),
  createDeck: (name: string, description?: string) =>
    call<{ id: string; slug: string }>('/api/m/scriptorium/decks', {
      method: 'POST',
      body: JSON.stringify({ name, description }),
    }),
  study: (slug: string, studying: boolean) =>
    call<{ ok: true; studying: boolean; due: number }>(`/api/m/scriptorium/decks/${slug}/study`, {
      method: 'POST',
      body: JSON.stringify({ studying }),
    }),
  deckNotes: (slug: string, q = '') =>
    call<{ deck: { id: string; slug: string; name: string; description: string | null }; notes: BrowserNote[]; can_change: boolean; can_delete_verse: boolean; delete_everywhere: boolean }>(
      `/api/m/scriptorium/decks/${slug}/notes${q ? `?q=${encodeURIComponent(q)}` : ''}`,
    ),
  createNote: (slug: string, draft: NoteDraft) =>
    call<{ id: string; cards: number }>(`/api/m/scriptorium/decks/${slug}/notes`, {
      method: 'POST',
      body: JSON.stringify(draft),
    }),
  updateNote: (id: string, draft: Partial<NoteDraft>) =>
    call<{ id: string; cards: number }>(`/api/m/scriptorium/notes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(draft),
    }),
  previewNote: (draft: NotePreviewDraft) =>
    call<RenderedCard[]>('/api/m/scriptorium/preview', {
      method: 'POST',
      body: JSON.stringify(draft),
    }),
  deleteNote: (id: string) =>
    call<{ ok: true }>(`/api/m/scriptorium/notes/${id}`, { method: 'DELETE' }),
  aiStatus: () => call<AiStatus>('/api/m/scriptorium/ai-status'),
  illustrate: (body: { prompt: string; model: AiImageModel; raw: boolean }) =>
    call<IllustrateResult>('/api/m/scriptorium/illustrate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  passage: (reference: string) =>
    call<IlluminatorPassage>(
      `/api/m/scriptorium/passage?ref=${encodeURIComponent(reference)}`,
    ),
  generateIlluminatorSet: (reference: string) =>
    call<IlluminatorDraft>('/api/m/scriptorium/generate-set', {
      method: 'POST',
      body: JSON.stringify({ ref: reference }),
    }),
  updateIlluminatorDraft: (id: string, patch: IlluminatorDraftPatch) =>
    call<IlluminatorDraft>(`/api/m/scriptorium/draft/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  approveIlluminatorDraft: (id: string, userIds: string[]) =>
    call<IlluminatorApproveResult>(
      `/api/m/scriptorium/draft/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({ user_ids: userIds }),
      },
    ),

  /** Multipart, so it deliberately does not go through `call`. */
  async uploadMedia(file: File): Promise<MediaRow> {
    const form = new FormData();
    form.append('file', file);
    let ok = false;
    try {
      const sent = sending('/api/media', 'POST');                            // A5: the same gate as `call`
      if (!sent) return never<MediaRow>();
      const res = await fetch('/api/media', { method: 'POST', credentials: 'same-origin', body: form });
      if (!admitted(sent, res)) return never<MediaRow>();
      ok = res.ok;
      const body = await res.json().catch(() => null);
      if (documentRetired()) return never<MediaRow>();
      if (!res.ok) throw new ApiError(res.status, body?.message ?? 'that file did not go');
      return body as MediaRow;
    } finally {
      reportWrite('/api/media', 'POST', ok);
    }
  },
};

export { ApiError };

export function schoolNarrationAudioUrl(id: string): string {
  return `/api/m/school/narrations/${encodeURIComponent(id)}/audio`;
}

export function mapCameraStreamUrl(entityId: string): string {
  return `/api/m/map/stream/${encodeURIComponent(entityId)}`;
}

export function mapCameraSnapshotUrl(
  entityId: string,
  revision: number,
): string {
  return `/api/m/map/snapshot/${encodeURIComponent(entityId)}?refresh=${revision}`;
}

function mapCameraJpegMarker(
  bytes: Uint8Array,
  first: number,
  second: number,
  from: number,
): number {
  for (let index = from; index < bytes.length - 1; index += 1) {
    if (bytes[index] === first && bytes[index + 1] === second) return index;
  }
  return -1;
}

export async function readMapCameraStream(
  entityId: string,
  onFrame: (frame: Blob) => void,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const response = await fetcher(mapCameraStreamUrl(entityId), {
    credentials: 'same-origin',
    signal,
  });
  if (!response.ok || !response.body) {
    throw new ApiError(response.status, 'That eye could not open a live view.');
  }

  const reader = response.body.getReader();
  let pending = new Uint8Array();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;

      const combined = new Uint8Array(pending.length + value.length);
      combined.set(pending);
      combined.set(value, pending.length);
      pending = combined;

      while (true) {
        const start = mapCameraJpegMarker(pending, 0xff, 0xd8, 0);
        if (start < 0) {
          pending = pending.slice(Math.max(0, pending.length - 1));
          break;
        }
        const end = mapCameraJpegMarker(pending, 0xff, 0xd9, start + 2);
        if (end < 0) {
          pending = pending.slice(start);
          break;
        }
        onFrame(new Blob([pending.slice(start, end + 2)], { type: 'image/jpeg' }));
        pending = pending.slice(end + 2);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
