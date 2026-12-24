import type { DeckChoice } from './game/deal';
import { START_HP, type GameState } from './game/engine';
import type { RoomState } from './net/room';

/** Bump when GameState changes shape, so old saves are dropped instead of breaking. */
const KEY = 'runic.match.v1';
const DECKS = 'runic.decks.v2';
const ONLINE = 'runic.online.v1';
const NAME = 'runic.name';
const TOKEN = 'runic.token';

export interface Decks {
  mine: DeckChoice;
  /** 2 to 4, counting the person. */
  players: number;
  /** 2v2, with 4 players. The second bot is the person's partner. */
  teams: boolean;
  /** One for each bot seat there can be, even when fewer are playing. */
  bots: DeckChoice[];
  /** Hit Points everyone starts with. */
  hp: number;
}

export const DEFAULT_DECKS: Decks = { mine: 'fire', players: 2, teams: false, bots: ['random', 'random', 'random'], hp: START_HP };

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

/** Fills in what matches saved by older versions don't say. */
const upToDate = (s: GameState | null) => s && { ...s, maxHp: s.maxHp ?? START_HP, teams: s.teams ?? false };

export const loadMatch = () => upToDate(read<GameState>(KEY));
export const saveMatch = (s: GameState | null) => write(KEY, s);
export const loadDecks = (): Decks => ({ ...DEFAULT_DECKS, ...read<Decks>(DECKS) });
export const saveDecks = (d: Decks) => write(DECKS, d);

/** The online room this device was last in, to get back to it. */
export type SavedRoom = { role: 'host'; room: RoomState } | { role: 'guest'; code: string };
export function loadOnline(): SavedRoom | null {
  const saved = read<SavedRoom>(ONLINE);
  if (saved?.role !== 'host') return saved;
  return { ...saved, room: { ...saved.room, hp: saved.room.hp ?? START_HP, teams: saved.room.teams ?? false, game: upToDate(saved.room.game) } };
}
export const saveOnline = (r: SavedRoom) => write(ONLINE, r);
export const clearOnline = () => write(ONLINE, null);

export const loadName = () => read<string>(NAME) ?? '';
export const saveName = (name: string) => write(NAME, name);

let token: string | null = null;
/** A secret that proves to a host that this is the same player coming back. */
export function playerToken(): string {
  token ??= read<string>(TOKEN) ?? crypto.randomUUID();
  write(TOKEN, token);
  return token;
}
