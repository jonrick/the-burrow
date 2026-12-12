/**
 * The parents' wall settings, the faces: each person's photo and the names a title may call them (run ISA wall-kit, ISC-11, ISC-12):
 * lane C's file, one section of /wall-settings (WallSettings.tsx). A parent
 * signed in on a phone sets it here; nothing in it is reachable from the wall.
 *
 * The approved mockup (beats-9-parents.html, screens 7 and 8): the family in a
 * card, each in a gold ring with "Photo" or "Letter" in words and a Choose or
 * Change button; Choose opens the faces the photo library already knows, one
 * tap picks one, and "Use the letter" goes back. One line under each person,
 * added on 2026-11-22, holds the names a title may call them
 * (their first name, which always counts, and nicknames), typed and saved on
 * that line.
 *
 * This is a phone page, outside the wall's files, so it draws the faces
 * themselves, from the family's own signed-in face route.
 */
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../api.ts';
import { createAnswerOrder } from '../../answer-order.ts';
import type { WallSettingsSectionProps } from './sections.ts';
import { facesApi, lineFromNames, namesFromLine, type FacesPage } from './faces-api.ts';
import './faces.css';

export const READY: boolean = true;

type Person = FacesPage['people'][number];

function letterOf(name: string): string {
  return (Array.from(name.trim())[0] ?? '').toLocaleUpperCase('en-US');
}

/** A person in a gold ring: their face, or their letter. */
function Ring({ face, name, big = false }: { face: string | null; name: string; big?: boolean }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [face]);
  return (
    <span className="wsf-ring" data-big={big ? 'true' : undefined}>
      {face && !broken ? <img src={face} alt="" onError={() => setBroken(true)} /> : <b aria-hidden="true">{letterOf(name)}</b>}
    </span>
  );
}

function BackButton({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <button type="button" className="wsf-back" aria-label={label} onClick={onBack}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15 5l-7 7 7 7" /></svg>
    </button>
  );
}

function message(error: unknown): string {
  return error instanceof ApiError || error instanceof Error ? error.message : 'That did not save. Try again.';
}

/** One person's line of names: typed, then saved on its own button. */
export function NamesLine({ person, busy, onSave }: { person: Person; busy: boolean; onSave: (line: string) => Promise<string | null> }) {
  const saved = lineFromNames(person.names);
  const [draft, setDraft] = useState(saved);
  const [problem, setProblem] = useState<string | null>(null);
  const prevSaved = useRef(saved);
  const editedWhileSaving = useRef(false);
  const savingRef = useRef(false);
  useEffect(() => {
    const prev = prevSaved.current;
    prevSaved.current = saved;
    setDraft((current) => {
      if (editedWhileSaving.current) return current;
      const trimmed = current.trim();
      return trimmed !== prev ? current : saved;
    });
  }, [saved]);
  const changed = draft.trim() !== saved;
  const inputId = `wsf-names-${person.id}`;
  return (
    <form
      className="wsf-names"
      onSubmit={(event) => {
        event.preventDefault();
        const line = draft;
        savingRef.current = true;
        editedWhileSaving.current = false;
        void onSave(line).then((refused) => {
          savingRef.current = false;
          setProblem(refused);
        });
      }}
    >
      <label htmlFor={inputId}>Goes by</label>
      <input
        id={inputId}
        type="text"
        value={draft}
        autoComplete="off"
        autoCapitalize="words"
        spellCheck={false}
        aria-describedby={`${inputId}-help`}
        onChange={(event) => {
          if (savingRef.current) editedWhileSaving.current = true;
          const value = event.currentTarget.value;
          setDraft(value);
          setProblem(null);
        }}
      />
      <button type="submit" className="wsf-btn" disabled={busy || !changed}>Save</button>
      <p id={`${inputId}-help`} className={problem ? 'wsf-names-problem' : 'wsf-names-help'} role={problem ? 'alert' : undefined}>
        {problem ?? (person.first_name_only ? 'Their first name. Add nicknames with commas.' : 'Their first name always counts. Add nicknames after it, with commas.')}
      </p>
    </form>
  );
}

/** Screen 8: the faces the photo library knows, one tap to choose. */
export function Chooser({ person, page, busy, problem, onPick, onUpload, onBack }: {
  person: Person;
  page: FacesPage;
  busy: boolean;
  problem: string | null;
  onPick: (personId: string | null) => void;
  onUpload?: (file: File) => void;
  onBack: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const chosen = page.library.find((face) => face.id === person.photo) ?? null;
  const previewFace = chosen?.face ?? (person.photo === 'uploaded' ? person.face : null);
  return (
    <section className="wsf" aria-label={`${person.name}'s face`}>
      <div className="wsf-bar">
        <BackButton label="Back to Faces" onBack={onBack} />
        <div className="wsf-title"><h1>{person.name}'s face</h1><p>on the kitchen wall</p></div>
      </div>
      <div className="wsf-card">
        <p className="wsf-label">On the wall</p>
        <div className="wsf-preview">
          <Ring face={previewFace} name={person.name} big />
          <div><span>like this:</span><time>4:30 PM</time><b>{person.name}'s practice</b></div>
        </div>
      </div>
      <div className="wsf-card">
        {onUpload ? (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) onUpload(file);
              }}
            />
            <button
              type="button"
              className="wsf-btn wsf-wide"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              {person.photo === 'uploaded' ? 'Upload a different photo' : 'Upload a photo'}
            </button>
          </>
        ) : null}
        <p className="wsf-label">Faces it knows <em>{page.library.length === 1 ? '1 person' : `${page.library.length} people`}</em></p>
        {page.library.length === 0 ? (
          <p className="wsf-note">{page.library_connected ? 'The photo library knows no faces by name yet.' : 'No Immich face library connected — upload a photo above or use the letter below.'}</p>
        ) : (
          <div className="wsf-library">
            {page.library.map((face) => {
              const on = face.id === person.photo;
              return (
                <button key={face.id} type="button" aria-pressed={on} disabled={busy} data-face-choice={face.id} onClick={() => { if (!on) onPick(face.id); }}>
                  <Ring face={face.face} name={face.name} />
                  <b>{face.name}</b>
                  {on ? <span className="wsf-chosen">chosen</span> : null}
                </button>
              );
            })}
          </div>
        )}
        <button type="button" className="wsf-btn wsf-wide" aria-pressed={person.photo === null} disabled={busy || person.photo === null} onClick={() => onPick(null)}>
          <Ring face={null} name={person.name} />
          {person.photo === null ? 'Showing the letter' : 'Use the letter'}
        </button>
        {problem ? <p className="wsf-names-problem" role="alert">{problem}</p> : null}
      </div>
      <p className="wsf-foot">Faces show only on the wall at home and to the family signed in.</p>
    </section>
  );
}

export function FacesSection({ go }: WallSettingsSectionProps) {
  const [page, setPage] = useState<FacesPage | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pickProblem, setPickProblem] = useState<string | null>(null);
  const order = useRef(createAnswerOrder()).current;
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  /** Every answer, read or write, lands through one order: an older answer never replaces a newer one. */
  const land = async (send: () => Promise<FacesPage>): Promise<string | null> => {
    const asked = order.ask();
    setBusy(true);
    try {
      const answer = await send();
      if (mounted.current && order.show(asked)) { setPage(answer); setFailed(null); }
      return null;
    } catch (error) {
      return message(error);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  useEffect(() => {
    void land(() => facesApi.page()).then((problem) => { if (problem && mounted.current) setFailed(problem); });
    // Read once, when the page opens; every change answers with the page itself.
  }, []);

  const person = page && choosing ? page.people.find((entry) => entry.id === choosing) ?? null : null;
  if (page && person) {
    return (
      <Chooser
        person={person}
        page={page}
        busy={busy}
        problem={pickProblem}
        onBack={() => { setChoosing(null); setPickProblem(null); }}
        onPick={(personId) => {
          const userId = person.id;
          setPickProblem(null);
          void land(() => facesApi.choose(userId, personId)).then((problem) => { if (mounted.current) setPickProblem(problem); });
        }}
        onUpload={(file) => {
          const userId = person.id;
          setPickProblem(null);
          void land(() => facesApi.upload(userId, file)).then((problem) => { if (mounted.current) setPickProblem(problem); });
        }}
      />
    );
  }

  return (
    <section className="wsf" aria-label="Faces">
      <div className="wsf-bar">
        <BackButton label="Back to the kitchen wall" onBack={() => go('/wall-settings')} />
        <div className="wsf-title"><h1>Faces</h1><p>on every event and list</p></div>
      </div>
      {!page ? (
        <p className="wsf-status" role="status">{failed ?? 'Opening the faces…'}</p>
      ) : (
        <div className="wsf-card">
          {page.people.map((entry) => (
            <div key={entry.id} className="wsf-person" data-face-person={entry.id}>
              <button type="button" className="wsf-row" disabled={busy} onClick={() => { setChoosing(entry.id); setPickProblem(null); }}>
                <Ring face={entry.face} name={entry.name} />
                <span className="wsf-who"><b>{entry.name}</b><span>{entry.photo ? 'Photo' : 'Letter'}</span></span>
                <span className="wsf-btn">{entry.photo ? 'Change' : 'Choose'}</span>
              </button>
              <NamesLine person={entry} busy={busy} onSave={(line) => land(() => facesApi.names(entry.id, namesFromLine(line)))} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
