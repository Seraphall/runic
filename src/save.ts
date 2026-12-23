import type { Element } from './game/cards';
import type { GameState } from './game/engine';

/** Bump when GameState changes shape, so old saves are dropped instead of breaking. */
const KEY = 'runic.match.v1';
const DECKS = 'runic.decks';

export interface Decks {
  mine: Element;
  theirs: Element | 'random';
}

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing or full storage: the match still plays, it just isn't kept.
  }
}

export const loadMatch = () => read<GameState>(KEY);
export const saveMatch = (s: GameState | null) => write(KEY, s);
export const loadDecks = () => read<Decks>(DECKS);
export const saveDecks = (d: Decks) => write(DECKS, d);
