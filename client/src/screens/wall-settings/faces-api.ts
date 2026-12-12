/**
 * The Faces page's calls (run ISA wall-kit F1, ISC-11,
 * ISC-12): lane C's file. Each change answers with the whole page, so a change
 * is never followed by a second read that could land out of order. The shape
 * restates `FacesPage` in server/modules/pensieve/faces.ts; test/wall-faces.test.ts
 * holds the two the same.
 */
import { call } from '../../api.ts';

export type FacesPage = {
  library_connected: boolean;
  people: {
    id: string;
    name: string;
    names: string[];
    first_name_only: boolean;
    photo: string | null;
    face: string | null;
  }[];
  library: { id: string; name: string; face: string }[];
};

const BASE = '/api/m/pensieve/faces';

export const facesApi = {
  page: () => call<FacesPage>(BASE),
  /** A face the photo library knows, or null for the letter. */
  choose: (userId: string, personId: string | null) =>
    call<FacesPage>(`${BASE}/${encodeURIComponent(userId)}/photo`, { method: 'PUT', body: JSON.stringify({ personId }) }),
  /** Upload a portrait photo directly for this person. */
  upload: (userId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return call<FacesPage>(`${BASE}/${encodeURIComponent(userId)}/upload`, {
      method: 'POST',
      headers: {},
      body: form,
    });
  },
  /** The names a title may call this person; none goes back to their first name. */
  names: (userId: string, names: string[]) =>
    call<FacesPage>(`${BASE}/${encodeURIComponent(userId)}/names`, { method: 'PUT', body: JSON.stringify({ names }) }),
};

/** A typed line of names, as the page sends it: split on commas, each trimmed, blanks dropped. */
export function namesFromLine(line: string): string[] {
  return line.split(',').map((name) => name.trim().replace(/\s+/g, ' ')).filter(Boolean);
}

/** A person's names as the page's one line shows them. */
export function lineFromNames(names: readonly string[]): string {
  return names.join(', ');
}
