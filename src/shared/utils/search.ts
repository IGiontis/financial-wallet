import { textKey } from "./cleanText";
import { greeklishKey } from "./nameMatch";

// The app's one search rule, on lists already loaded (no read): inside a name, ignoring case, accents, final ς and extra
// spaces (`textKey`), or in the other alphabet («kafes» finds «Καφές», `greeklishKey`). The sound route is for crossing
// alphabets ONLY («shell» must not find «Shelter») and needs two letters: one, or «8» (θ), would find nearly everything.

/** Sound keys of names already seen — a long list is searched on every keystroke. */
const SOUNDS = new Map<string, string>();
const SOUND_CACHE_LIMIT = 20_000;

function soundOf(text: string): string {
  let key = SOUNDS.get(text);
  if (key === undefined) {
    if (SOUNDS.size >= SOUND_CACHE_LIMIT) SOUNDS.clear();
    key = greeklishKey(text);
    SOUNDS.set(text, key);
  }
  return key;
}

/** What one typed query is compared by, worked out once for a whole list. */
export interface SearchQuery {
  /** Nothing typed: every record is found. */
  blank: boolean;
  /** Case, accents and spaces folded. */
  text: string;
  /** The sound key, or "" when the query is too short for it. */
  sound: string;
  /** The alphabets typed: a name is heard by sound only in the OTHER one. */
  greek: boolean;
  latin: boolean;
}

const GREEK = /\p{Script=Greek}/u;
const LATIN = /\p{Script=Latin}/u;

export function searchQuery(query: string): SearchQuery {
  const text = textKey(query);
  // Two letters of SOUND: «sh» is one sound («s») and would find every σ.
  const sound = greeklishKey(query);
  return { blank: text === "", text, sound: sound.length >= 2 ? sound : "", greek: GREEK.test(text), latin: LATIN.test(text) };
}

/** Whether `name` is written (at least partly) in an alphabet the query is not. */
const otherAlphabet = (name: string, q: SearchQuery): boolean => (q.latin && GREEK.test(name)) || (q.greek && LATIN.test(name));

/** Whether `query` is found in any of `names`; a blank one finds all. Pass a `SearchQuery` for a long list, so the query is folded once. */
export function matchesQuery(names: string | readonly (string | undefined | null)[], query: string | SearchQuery): boolean {
  const q = typeof query === "string" ? searchQuery(query) : query;
  if (q.blank) return true;
  const list = typeof names === "string" ? [names] : names;
  return list.some((name) => {
    if (!name) return false;
    if (textKey(name).includes(q.text)) return true;
    return q.sound !== "" && otherAlphabet(name, q) && soundOf(name).includes(q.sound);
  });
}
