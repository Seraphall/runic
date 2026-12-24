/**
 * The host's side of an online room: who sits where, the match itself, and
 * bots for empty seats. It knows nothing about how messages travel.
 */
import { chooseAction } from '../game/bot';
import { ELEMENTS } from '../game/cards';
import { botNames, dealDecks, type DeckChoice } from '../game/deal';
import { apply, createGame, startHp, START_HP, type Action, type GameState } from '../game/engine';
import { fromSeat, seatView } from '../game/view';

export const MAX_SEATS = 4;
export const NAME_LENGTH = 16;
/** A bot plays for someone who has been gone this long. They get the seat back on return. */
export const STAND_IN_AFTER = 30_000;
/** Slow enough that everyone can read a card before the next move. */
const BOT_PAUSE = 700;
const CARD_SHOWN = 1700;
const NUMBERS_SHOWN = 900;

declare const __RULES_VERSION__: string;
/** Devices must run the same rules, or they would disagree about what can be played. Set in vite.config.ts. */
export const VERSION = __RULES_VERSION__;

interface Seat {
  kind: 'host' | 'guest' | 'bot';
  name: string;
  deck: DeckChoice;
  /** A guest's secret, which gets them the same seat back. Never sent to others. */
  token: string;
}

/** Everything needed to reopen the room later. */
export interface RoomState {
  code: string;
  /** Hit Points everyone starts the next match with. */
  hp: number;
  /** 2v2, always with four seats. Partners are two seats apart. */
  teams: boolean;
  seats: Seat[];
  game: GameState | null;
  /** Counts matches. */
  round: number;
  /** Counts moves, so an action meant for an older position is ignored. */
  rev: number;
}

export interface SeatView {
  kind: Seat['kind'];
  name: string;
  deck: DeckChoice;
  /** 'bot': gone long enough that a bot is playing for them. */
  away: false | 'waiting' | 'bot';
}

/** What one player gets. Seats start from that player, in turn order. */
export interface RoomView {
  code: string;
  hp: number;
  teams: boolean;
  seats: SeatView[];
  game: GameState | null;
  round: number;
  rev: number;
}

export type ToHost =
  | { t: 'hello'; version: string; token: string; name: string; deck: DeckChoice }
  | { t: 'deck'; deck: DeckChoice }
  | { t: 'act'; rev: number; action: Action }
  | { t: 'leave' }
  | { t: 'ping' };

export type Refusal = 'version' | 'full' | 'started';

export type ToGuest = { t: 'room'; room: RoomView } | { t: 'no'; why: Refusal } | { t: 'pong' };

/** One guest's connection. */
export interface Link {
  send(m: ToGuest): void;
  close(): void;
}

const isDeck = (d: unknown): d is DeckChoice => d === 'random' || ELEMENTS.includes(d as never);
const bot = (): Seat => ({ kind: 'bot', name: 'Bot', deck: 'random', token: '' });

export function newRoom(code: string, name: string, deck: DeckChoice, hp = START_HP): RoomState {
  return { code, hp: startHp(hp), teams: false, seats: [{ kind: 'host', name: cleanName(name), deck, token: '' }, bot()], game: null, round: 0, rev: 0 };
}

export function cleanName(name: unknown): string {
  return String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_LENGTH) || 'Player';
}

export class Room {
  private links = new Map<string, Link>();
  private away = new Map<string, ReturnType<typeof setTimeout>>();
  private standIns = new Set<string>();
  /** How long everyone needs to see the latest move: a spell, then any damage or healing it did. */
  private showing = 0;
  private botTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(public state: RoomState, private onChange: () => void) {
    // A reopened room waits for its guests to find their way back.
    for (const seat of state.seats) if (seat.kind === 'guest') this.startWaiting(seat.token);
    this.scheduleBot();
  }

  /** Handles a guest's message. Anything malformed is dropped. */
  receive(link: Link, m: ToHost) {
    if (m.t === 'ping') return link.send({ t: 'pong' });
    if (m.t === 'hello') return this.join(link, m);
    const at = this.state.seats.findIndex((x) => x.kind === 'guest' && this.links.get(x.token) === link);
    const seat = this.state.seats[at];
    if (!seat) return;
    if (m.t === 'deck' && isDeck(m.deck)) this.setDeck(at, m.deck);
    if (m.t === 'act') this.act(at, m.action, m.rev);
    if (m.t === 'leave') {
      this.links.delete(seat.token);
      link.close();
      if (this.playing) this.standIn(seat.token);
      else this.vacate(seat.token);
    }
  }

  /** A guest's connection is gone. */
  drop(link: Link) {
    for (const [token, l] of this.links) {
      if (l !== link) continue;
      this.links.delete(token);
      this.startWaiting(token);
      this.changed();
    }
  }

  setDeck(at: number, deck: DeckChoice) {
    this.setSeats(this.state.seats.map((x, i) => (i === at ? { ...x, deck } : x)));
  }

  /** Adds or removes bots. People keep their seats. */
  setSize(n: number, teams = false) {
    if (this.playing || (teams && n !== MAX_SEATS)) return;
    const seats = this.state.seats.slice();
    while (seats.length < Math.min(n, MAX_SEATS)) seats.push(bot());
    while (seats.length > n) {
      const last = seats.findLastIndex((x) => x.kind === 'bot');
      if (last < 0) break;
      seats.splice(last, 1);
    }
    this.state = { ...this.state, teams };
    this.setSeats(seats);
  }

  /** In 2v2, seats someone across from the host. Whoever was there takes their seat. */
  setPartner(at: number) {
    const seats = this.state.seats.slice();
    if (!this.state.teams || !seats[at] || at === 0) return;
    [seats[2], seats[at]] = [seats[at], seats[2]!];
    this.setSeats(seats);
  }

  setHp(hp: number) {
    if (this.playing) return;
    this.state = { ...this.state, hp: startHp(hp) };
    this.changed();
  }

  start() {
    const { seats } = this.state;
    this.begin(dealDecks(seats.map((x) => x.deck)));
  }

  /** Another match with the decks just played. */
  rematch() {
    if (this.state.game) this.begin(this.state.game.players.map((p) => p.element));
  }

  toLobby() {
    this.state = { ...this.state, game: null, rev: this.state.rev + 1 };
    this.changed();
    // Nobody is waiting for a seat that a bot has been playing.
    for (const token of [...this.standIns]) this.vacate(token);
  }

  /** `action` uses the seat numbers of that player's own view. */
  act(at: number, action: Action, rev = this.state.rev) {
    const { game } = this.state;
    if (!game || rev !== this.state.rev) return this.sendTo(at);
    try {
      this.advance(apply(game, at, fromSeat(action, at, game.players.length)));
    } catch {
      // Not allowed: remind the player of the real position.
      this.sendTo(at);
    }
  }

  view(at: number): RoomView {
    const { code, hp, teams, seats, game, round, rev } = this.state;
    return {
      code,
      hp,
      teams,
      round,
      rev,
      seats: seats.map((_, i) => {
        const { kind, name, deck, token } = seats[(i + at) % seats.length]!;
        const away = kind !== 'guest' || this.links.has(token) ? false : this.standIns.has(token) ? 'bot' : 'waiting';
        return { kind, name, deck, away };
      }),
      game: game && seatView(game, at),
    };
  }

  close() {
    clearTimeout(this.botTimer);
    for (const t of this.away.values()) clearTimeout(t);
    this.away.clear();
    const links = [...this.links.values()];
    this.links.clear();
    for (const link of links) link.close();
  }

  private get playing() {
    return this.state.game !== null;
  }

  private join(link: Link, m: Extract<ToHost, { t: 'hello' }>) {
    const refuse = (why: Refusal) => link.send({ t: 'no', why });
    if (m.version !== VERSION) return refuse('version');
    if (typeof m.token !== 'string' || m.token.length < 16) return;
    let at = this.state.seats.findIndex((x) => x.kind === 'guest' && x.token === m.token);
    if (at < 0) {
      if (this.playing) return refuse('started');
      const seats = this.state.seats.slice();
      at = seats.findIndex((x) => x.kind === 'bot');
      if (at < 0) at = seats.length;
      if (at >= MAX_SEATS) return refuse('full');
      seats[at] = { kind: 'guest', name: this.freeName(cleanName(m.name)), deck: isDeck(m.deck) ? m.deck : 'random', token: m.token };
      this.state = { ...this.state, seats };
    }
    const old = this.links.get(m.token);
    this.links.set(m.token, link);
    if (old && old !== link) old.close();
    this.stopWaiting(m.token);
    this.changed();
  }

  private freeName(name: string) {
    const taken = this.state.seats.map((x) => x.name);
    if (!taken.includes(name)) return name;
    let n = 2;
    while (taken.includes(`${name} ${n}`)) n++;
    return `${name} ${n}`;
  }

  private setSeats(seats: Seat[]) {
    if (this.playing) return;
    this.state = { ...this.state, seats };
    this.changed();
  }

  /** Between matches, an empty seat goes back to a bot. */
  private vacate(token: string) {
    this.stopWaiting(token);
    this.setSeats(this.state.seats.map((x) => (x.kind === 'guest' && x.token === token ? bot() : x)));
  }

  private startWaiting(token: string) {
    this.stopWaiting(token);
    this.away.set(token, setTimeout(() => (this.playing ? this.standIn(token) : this.vacate(token)), STAND_IN_AFTER));
  }

  private stopWaiting(token: string) {
    clearTimeout(this.away.get(token));
    this.away.delete(token);
    this.standIns.delete(token);
  }

  private standIn(token: string) {
    this.stopWaiting(token);
    this.standIns.add(token);
    this.changed();
  }

  private begin(elements: ReturnType<typeof dealDecks>) {
    // Someone who left during the last match isn't in this one.
    const seats = this.state.seats.map((x) => (this.standIns.has(x.token) ? bot() : x));
    this.standIns.clear();
    // In a rematch, a bot that was already playing keeps its name.
    const names = seats.map((x, i) =>
      x.kind !== 'bot' ? x.name : this.state.seats[i]!.kind === 'bot' ? this.state.game?.players[i]?.name : undefined);
    const fresh = botNames(names.filter((n) => !n).length, names.filter((n) => n !== undefined));
    const players = names.map((name, i) => ({ name: name ?? fresh.shift()!, element: elements[i]! }));
    this.state = { ...this.state, seats, game: null, round: this.state.round + 1 };
    this.advance(createGame(players, crypto.getRandomValues(new Int32Array(1))[0]!, this.state.hp, this.state.teams));
  }

  private advance(game: GameState) {
    const before = this.state.game?.logCount ?? 0;
    const news = game.log!.filter((e) => e.n >= before);
    const cast = news.some((e) => e.kind === 'cast');
    this.showing = !cast ? 0 : CARD_SHOWN + (news.some((e) => e.kind === 'damage' || e.kind === 'heal') ? NUMBERS_SHOWN : 0);
    this.state = { ...this.state, game, rev: this.state.rev + 1 };
    this.changed();
  }

  private sendTo(at: number) {
    const seat = this.state.seats[at];
    if (seat?.kind === 'guest') this.links.get(seat.token)?.send({ t: 'room', room: this.view(at) });
  }

  private changed() {
    this.state.seats.forEach((_, i) => this.sendTo(i));
    this.scheduleBot();
    this.onChange();
  }

  private scheduleBot() {
    clearTimeout(this.botTimer);
    const { game, seats } = this.state;
    if (!game || game.phase === 'over') return;
    const { kind, token } = seats[game.actor]!;
    if (kind !== 'bot' && !this.standIns.has(token)) return;
    this.botTimer = setTimeout(
      () => this.advance(apply(game, game.actor, chooseAction(game))),
      BOT_PAUSE + this.showing,
    );
  }
}
