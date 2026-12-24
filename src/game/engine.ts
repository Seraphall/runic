/**
 * The rules of Runic. Pure and serialisable: the whole match is one JSON value,
 * and `apply` returns a new one. Anything random comes from the seed inside it,
 * so a P2P host can own the state and accept actions from any seat.
 */
import { cardDef, choices, deckList, tickOps, ticksOnAll, type CardDef, type Element, type Op, type Who } from './cards';

/** Hit Points everyone starts with unless whoever sets up the match picks another number. */
export const START_HP = 30;
export const MIN_START_HP = 10;
export const MAX_START_HP = 100;
export const START_HAND = 5;
export const HAND_LIMIT = 6;
export const RUNES_PER_DECK = 10;
export const RUNE_SLOTS = 4;
export const MAX_RUNE_LEVEL = 3;
/** Everyone but the first player gets a free Rune Tap on this many of their first turns. */
export const FREE_TAP_TURNS = 2;

export interface Card {
  uid: number;
  id: string;
  /** Costs no Runes until the end of this turn (What Lurks Beneath). */
  free?: boolean;
}

export interface Rune {
  level: number;
  depleted: boolean;
}

export interface Constant {
  uid: number;
  id: string;
  caster: number;
  targets: number[];
  /** Change from Overheat or Heatstroke, kept for later ticks. */
  mod: number;
  /** null: stays until removed or used up. */
  ticksLeft: number | null;
  shield: number;
  flipped: boolean;
}

export interface Player {
  name: string;
  element: Element;
  hp: number;
  out: boolean;
  deck: Card[];
  hand: Card[];
  discard: Card[];
  runes: Rune[];
  runePile: number;
}

export type Phase = 'first' | 'mulligan' | 'rune' | 'play' | 'discard' | 'recover' | 'over';

export interface LogEntry {
  n: number;
  /** {0}, {1}... stand for player names. */
  text: string;
  kind: 'turn' | 'cast' | 'damage' | 'heal' | 'info';
  seat: number;
  card?: string;
  amount?: number;
}

export interface GameState {
  rng: number;
  /** 2v2: partners sit across from each other, so turns alternate between the teams. */
  teams: boolean;
  /** What everyone started with, and the most healing can reach. */
  maxHp: number;
  players: Player[];
  /** Everything in play, oldest first. */
  constants: Constant[];
  phase: Phase;
  /** Whose decision the match is waiting for. */
  actor: number;
  /** Whose turn it is. */
  turn: number;
  turnCount: number;
  first: number;
  tapped: boolean;
  cycled: boolean;
  /** The last spell cast this turn, which the next one may stack on. */
  lastCast: string | null;
  recover: { count: number; exclude: number } | null;
  /** null while playing, and 'draw' if the last players fell together. In 2v2, someone still standing on the winning team. */
  winner: number | 'draw' | null;
  /** null switches logging off, for bot lookahead. */
  log: LogEntry[] | null;
  logCount: number;
}

export type Action =
  | { type: 'first'; seat: number }
  | { type: 'mulligan'; cards: number[] }
  /** slot === runes.length opens a new slot, otherwise levels that Rune up. */
  | { type: 'rune'; slot: number }
  /** skip: positions in the card's `play` left out. No pick skips that effect. */
  | { type: 'cast'; card: number; rune: number | null; targets: number[]; pick?: number; skip?: number[] }
  /** rune: null when the tap is free. */
  | { type: 'tap'; rune: number | null }
  | { type: 'cycle'; card: number }
  | { type: 'end' }
  | { type: 'discard'; cards: number[] }
  | { type: 'recover'; cards: number[] };

/** The nearest allowed number of starting Hit Points. */
export const startHp = (n: number) =>
  Number.isNaN(n) ? START_HP : Math.min(MAX_START_HP, Math.max(MIN_START_HP, Math.round(n)));

export class IllegalAction extends Error {}

function must(ok: unknown, why: string): asserts ok {
  if (!ok) throw new IllegalAction(why);
}

export function random(s: GameState): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function shuffle<T>(s: GameState, items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random(s) * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

export function createGame(seats: { name: string; element: Element }[], seed: number, maxHp = START_HP, teams = false): GameState {
  if (teams && seats.length !== 4) throw new Error('2v2 needs four players');
  let uid = 1;
  const s: GameState = {
    rng: seed | 0,
    teams,
    maxHp,
    players: seats.map(({ name, element }) => ({
      name,
      element,
      hp: maxHp,
      out: false,
      deck: deckList(element).map((id) => ({ uid: uid++, id })),
      hand: [],
      discard: [],
      runes: [],
      runePile: RUNES_PER_DECK,
    })),
    constants: [],
    phase: 'first',
    actor: 0,
    turn: 0,
    turnCount: 0,
    first: 0,
    tapped: false,
    cycled: false,
    lastCast: null,
    recover: null,
    winner: null,
    log: [],
    logCount: 0,
  };
  for (const p of s.players) {
    shuffle(s, p.deck);
    p.hand = p.deck.splice(0, START_HAND);
  }
  s.actor = Math.floor(random(s) * seats.length);
  log(s, 'info', s.actor, `{${s.actor}} won the toss`);
  return s;
}

function clone(s: GameState): GameState {
  return {
    ...s,
    players: s.players.map((p) => ({
      ...p,
      deck: p.deck.slice(),
      hand: p.hand.slice(),
      discard: p.discard.slice(),
      runes: p.runes.map((r) => ({ ...r })),
    })),
    constants: s.constants.map((c) => ({ ...c })),
    log: s.log && s.log.slice(-200),
  };
}

function log(s: GameState, kind: LogEntry['kind'], seat: number, text: string, extra?: Partial<LogEntry>) {
  if (s.log) s.log.push({ n: s.logCount++, kind, seat, text, ...extra });
}

const nameOf = (id: string) => cardDef(id).name;
const player = (s: GameState, seat: number) => s.players[seat]!;

/** Are these seats on the same side? Everyone is on their own side. */
export const allied = (s: Pick<GameState, 'teams'>, a: number, b: number) => a === b || (s.teams && (a - b) % 2 === 0);

/** Everyone still in the match who plays against this seat. */
export const opponents = (s: GameState, seat: number) =>
  s.players.flatMap((p, i) => (p.out || allied(s, i, seat) ? [] : [i]));

function takeFromHand(p: Player, uids: number[]): Card[] {
  must(new Set(uids).size === uids.length, 'The same card was chosen twice');
  return uids.map((uid) => {
    const i = p.hand.findIndex((c) => c.uid === uid);
    must(i >= 0, 'That card is not in hand');
    return p.hand.splice(i, 1)[0]!;
  });
}

const plain = ({ uid, id }: Card): Card => ({ uid, id });

/** Active (face up) Constants of a kind that apply to a player. */
function auras(s: GameState, kind: string, seat: number): Constant[] {
  return s.constants.filter((c) => {
    const aura = cardDef(c.id).aura;
    if (c.flipped || aura?.kind !== kind) return false;
    return (aura.kind === 'allStack' ? c.caster : c.targets[0]) === seat;
  });
}

export const cannotBlock = (s: GameState, seat: number) => auras(s, 'noBlock', seat).length > 0;
export const cannotPlayConstants = (s: GameState, seat: number) => auras(s, 'noConstants', seat).length > 0;

/** An Overheat or Heatstroke's own number, which can itself have been changed. */
export function nextSpellChange(c: Constant): number {
  const aura = cardDef(c.id).aura;
  if (aura?.kind !== 'nextSpell') return 0;
  return Math.sign(aura.n) * Math.max(0, Math.abs(aura.n) + c.mod);
}

/** Does this card stack on the last spell cast this turn? */
export function stacks(s: GameState, seat: number, id: string): boolean {
  if (s.turn !== seat || !s.lastCast) return false;
  return cardDef(id).stack?.includes(s.lastCast) || auras(s, 'allStack', seat).length > 0;
}

export function castLevel(s: GameState, seat: number, c: Card): number {
  if (c.free) return 0;
  return Math.max(0, cardDef(c.id).level - (stacks(s, seat, c.id) ? 1 : 0));
}

export interface CastCheck {
  ok: boolean;
  /** Why not, in words for the player. */
  why?: string;
  level: number;
  /** Runes that can pay, smallest first. Empty when none is needed. */
  runes: number[];
}

export function checkCast(s: GameState, seat: number, uid: number): CastCheck {
  const p = player(s, seat);
  const c = p.hand.find((x) => x.uid === uid);
  if (!c) return { ok: false, why: 'Not in hand', level: 0, runes: [] };
  const def = cardDef(c.id);
  const level = castLevel(s, seat, c);
  const runes = level === 0 ? [] : p.runes
    .map((r, i) => ({ ...r, i }))
    .filter((r) => !r.depleted && r.level >= level)
    .sort((a, b) => a.level - b.level)
    .map((r) => r.i);
  const no = (why: string): CastCheck => ({ ok: false, why, level, runes });
  if (s.phase !== 'play' || s.actor !== seat) return no('Not your Play phase');
  if (def.ticks !== undefined && def.chance !== 'linger' && cannotPlayConstants(s, seat))
    return no("Binding Roots: you can't play Constants");
  if (!canDoAnything(s, seat, def)) return no(def.id === 'water/oceans-calm' ? 'No depleted level 1 Rune' : `No ${def.pickLevel ? `level ${def.pickLevel} ` : ''}Constant to affect`);
  if (level > 0 && !runes.length) return no(`Needs a ready level ${level} Rune`);
  return { ok: true, level, runes };
}

/** False when a card's only effect has nothing to act on. */
function canDoAnything(s: GameState, seat: number, def: CardDef): boolean {
  if (def.picks && !choices(def).length) return pickable(s, def.id).length > 0;
  return def.play.every((op) => {
    if (op.op === 'flipAll') return s.constants.some((c) => !c.flipped);
    if (op.op === 'destroyAll') return s.constants.length > 0;
    if (op.op === 'untapLevel1') return player(s, seat).runes.some((r) => r.depleted && r.level === 1);
    return true;
  });
}

/** Constants a card may pick. */
export function pickable(s: GameState, id: string): Constant[] {
  const { picks, pickLevel } = cardDef(id);
  if (!picks) return [];
  return s.constants.filter((c) => !(picks === 'flip' && c.flipped) && (!pickLevel || cardDef(c.id).level === pickLevel));
}

/** Makes up for not going first, which leaves a player a Rune behind all match. */
export function freeTap(s: GameState, seat: number): boolean {
  return seat !== s.first && s.turnCount <= s.players.length * FREE_TAP_TURNS;
}

export function canTap(s: GameState, seat: number): boolean {
  const p = player(s, seat);
  return s.phase === 'play' && s.actor === seat && !s.tapped && p.deck.length > 0 &&
    (freeTap(s, seat) || p.runes.some((r) => !r.depleted));
}

export function canCycle(s: GameState, seat: number): boolean {
  const p = player(s, seat);
  return s.phase === 'play' && s.actor === seat && !s.cycled && p.deck.length > 0 && p.hand.length > 0;
}

// ---- Changing the match ----

/** Takes a Constant out of play. */
function leave(s: GameState, c: Constant, to: 'discard' | 'hand') {
  const i = s.constants.indexOf(c);
  if (i < 0) return;
  s.constants.splice(i, 1);
  player(s, c.caster)[to].push({ uid: c.uid, id: c.id });
}

/** A Constant's ticks ran out. */
function expire(s: GameState, c: Constant) {
  log(s, 'info', c.caster, `${nameOf(c.id)} expired`, { card: c.id });
  leave(s, c, 'discard');
  const back = cardDef(c.id).expireReturns;
  if (!back) return;
  // Phoenix names itself, and has just gone to the discard.
  const p = player(s, c.caster);
  const inPlay = s.constants.find((x) => x.id === back && x.caster === c.caster);
  if (back === c.id) p.hand.push(...p.discard.splice(p.discard.findIndex((x) => x.uid === c.uid), 1));
  else if (inPlay) leave(s, inPlay, 'hand');
  else return;
  log(s, 'info', c.caster, `${nameOf(back)} returned to {${c.caster}}'s hand`, { card: back });
}

function damage(s: GameState, from: number, to: number, base: number, reflected = false) {
  const target = player(s, to);
  if (target.out) return;
  let bonus = 0;
  if (!reflected) {
    for (const c of auras(s, 'spellDamage', from)) {
      const aura = cardDef(c.id).aura;
      if (aura?.kind === 'spellDamage') bonus += aura.n;
    }
  }
  let left = Math.max(0, base + bonus);
  let sentBack = 0;
  const blockOff = cannotBlock(s, to);
  for (const c of s.constants.slice()) {
    if (!left) break;
    const shield = cardDef(c.id).shield;
    if (!shield || c.caster !== to || c.flipped || !c.shield) continue;
    if (shield.kind === 'block' ? blockOff : reflected || from === to) continue;
    const used = Math.min(left, c.shield);
    left -= used;
    c.shield -= used;
    if (shield.kind === 'reflect') sentBack += used;
    log(s, 'info', to, `${nameOf(c.id)} ${shield.kind === 'reflect' ? 'reflected' : 'blocked'} ${used}`, { card: c.id });
    if (!c.shield && !shield.renews && c.ticksLeft === null) leave(s, c, 'discard');
  }
  if (left) {
    target.hp -= left;
    log(s, 'damage', to, `{${to}} took ${left} damage`, { amount: left });
  }
  if (sentBack) damage(s, to, from, sentBack, true);
}

interface Context {
  caster: number;
  targets: number[];
  mod: number;
  pick?: Constant;
  uid: number;
}

function run(s: GameState, op: Op, x: Context) {
  const seats = (who: Who): number[] => {
    if (who === 'self') return [x.caster];
    if (who === 'foes') return opponents(s, x.caster);
    return [x.targets[who === 'target' ? 0 : 1]!];
  };
  const hit = (seat: number, n: number) => damage(s, x.caster, seat, n + x.mod);
  const targetSeat = x.targets[0]!;

  switch (op.op) {
    case 'damage':
      for (const seat of seats(op.to)) hit(seat, op.n);
      break;
    case 'heal':
      for (const seat of seats(op.to)) {
        const n = Math.min(Math.max(0, op.n + x.mod), s.maxHp - player(s, seat).hp);
        if (n <= 0) continue;
        player(s, seat).hp += n;
        log(s, 'heal', seat, `{${seat}} gained ${n}`, { amount: n });
      }
      break;
    case 'destroy':
      if (x.pick && s.constants.includes(x.pick)) {
        log(s, 'info', x.pick.caster, `${nameOf(x.pick.id)} was destroyed`, { card: x.pick.id });
        leave(s, x.pick, 'discard');
      }
      break;
    case 'damageItsCaster':
      if (x.pick) hit(x.pick.caster, op.n);
      break;
    case 'shortenFoes':
      // A flipped Constant's countdown is paused, so this passes it by.
      for (const c of s.constants.filter((y) => !allied(s, y.caster, x.caster) && y.ticksLeft !== null && !y.flipped)) {
        // An expiring Phoenix Guardian may have just taken it back to hand.
        if (!s.constants.includes(c)) continue;
        c.ticksLeft = Math.max(0, c.ticksLeft! - op.n);
        if (!c.ticksLeft) expire(s, c);
      }
      break;
    case 'bounce':
      if (x.pick && s.constants.includes(x.pick)) {
        log(s, 'info', x.pick.caster, `${nameOf(x.pick.id)} returned to {${x.pick.caster}}'s hand`, { card: x.pick.id });
        leave(s, x.pick, 'hand');
      }
      break;
    case 'flip':
      if (x.pick && s.constants.includes(x.pick)) {
        x.pick.flipped = true;
        log(s, 'info', x.pick.caster, `${nameOf(x.pick.id)} was flipped`, { card: x.pick.id });
      }
      break;
    case 'flipAll': {
      const up = s.constants.filter((c) => !c.flipped);
      for (const c of up) c.flipped = true;
      if (up.length) log(s, 'info', x.caster, 'All Constants were flipped');
      for (const seat of new Set(up.map((c) => c.caster))) hit(seat, op.n);
      break;
    }
    case 'destroyAll': {
      const gone = s.constants.slice();
      for (const c of gone) leave(s, c, 'discard');
      if (gone.length) log(s, 'info', x.caster, 'All Constants were destroyed');
      for (const c of gone) hit(c.caster, op.n);
      break;
    }
    case 'discardRandom': {
      const p = player(s, targetSeat);
      for (let i = 0; i < op.n && p.hand.length; i++) {
        const [c] = p.hand.splice(Math.floor(random(s) * p.hand.length), 1);
        p.discard.push(plain(c!));
        log(s, 'info', targetSeat, `{${targetSeat}} discarded ${nameOf(c!.id)}`, { card: c!.id });
      }
      break;
    }
    case 'millBoth':
      for (const seat of new Set([targetSeat, x.caster])) {
        const p = player(s, seat);
        const c = p.deck.shift();
        if (!c) continue;
        p.discard.push(c);
        log(s, 'info', seat, `{${seat}} discarded ${nameOf(c.id)} from the deck`, { card: c.id });
      }
      break;
    case 'recover': {
      const count = Math.min(op.n, player(s, targetSeat).discard.length);
      if (!count) break;
      s.recover = { count, exclude: x.uid };
      s.phase = 'recover';
      s.actor = targetSeat;
      break;
    }
    case 'drawBottomFree': {
      const p = player(s, targetSeat);
      const drawn = p.deck.splice(Math.max(0, p.deck.length - op.n)).reverse();
      p.hand.push(...drawn.map((c) => ({ ...c, free: true })));
      log(s, 'info', targetSeat, `{${targetSeat}} drew ${drawn.length} from the bottom of the deck`);
      break;
    }
    case 'untapLevel1': {
      const rune = player(s, x.caster).runes.find((r) => r.depleted && r.level === 1);
      if (rune) rune.depleted = false;
      break;
    }
  }
}

/** Removes fallen players and ends the match when only one side, or nobody, is left. */
function settle(s: GameState) {
  for (const [seat, p] of s.players.entries()) {
    if (p.hp > 0 || p.out) continue;
    eliminate(s, seat);
    log(s, 'info', seat, `{${seat}} fell`);
  }
  const alive = s.players.flatMap((p, i) => (p.out ? [] : [i]));
  if (alive.some((i) => !allied(s, i, alive[0]!))) return;
  s.phase = 'over';
  s.recover = null;
  s.winner = alive[0] ?? 'draw';
  const won = s.players.flatMap((_, i) => (alive.length && allied(s, i, alive[0]!) ? [`{${i}}`] : []));
  log(s, 'info', alive[0] ?? 0, won.length ? `${won.join(' and ')} won the match` : 'The match is a draw');
}

function eliminate(s: GameState, seat: number) {
  player(s, seat).out = true;
  for (const c of s.constants.slice()) {
    if (c.caster !== seat && c.targets[0] !== seat) continue;
    // Earthquake still has the other opponents to hit.
    if (c.caster !== seat && ticksOnAll(cardDef(c.id), c.ticksLeft)) c.targets = [];
    else leave(s, c, 'discard');
  }
}

function draw(s: GameState, seat: number) {
  const p = player(s, seat);
  p.hand.push(p.deck.shift()!);
}

function nextSeat(s: GameState, seat: number): number {
  let n = seat;
  do n = (n + 1) % s.players.length;
  while (player(s, n).out);
  return n;
}

/** Draw, Recharge and Resolve, then wait for the Rune phase. */
function beginTurn(s: GameState, seat: number) {
  s.turn = s.actor = seat;
  s.turnCount++;
  s.tapped = s.cycled = false;
  s.lastCast = null;
  const p = player(s, seat);
  log(s, 'turn', seat, `{${seat}}: turn ${s.turnCount}`);

  if (s.turnCount > 1) {
    if (!p.deck.length) {
      log(s, 'info', seat, `{${seat}} had no card to draw`);
      eliminate(s, seat);
      settle(s);
      if (s.phase !== 'over') beginTurn(s, nextSeat(s, seat));
      return;
    }
    draw(s, seat);
  }
  for (const r of p.runes) r.depleted = false;

  for (const c of s.constants.filter((x) => x.caster === seat)) {
    if (!s.constants.includes(c)) continue;
    if (c.flipped) {
      c.flipped = false;
      log(s, 'info', seat, `${nameOf(c.id)} turned face up`, { card: c.id });
      continue;
    }
    const def = cardDef(c.id);
    const ops = tickOps(def, c.ticksLeft);
    if (ops.length) log(s, 'info', seat, `${def.name} ticked`, { card: c.id });
    if (def.shield?.renews) c.shield = Math.max(0, def.shield.n + c.mod);
    for (const op of ops) run(s, op, { caster: seat, targets: c.targets, mod: c.mod, uid: c.uid });
    if (c.ticksLeft !== null && --c.ticksLeft === 0 && s.constants.includes(c)) expire(s, c);
    settle(s);
    if (s.phase === 'over') return;
    if (p.out) return beginTurn(s, nextSeat(s, seat));
  }
  s.phase = p.runePile > 0 ? 'rune' : 'play';
}

function endTurn(s: GameState) {
  for (const p of s.players) p.hand = p.hand.map((c) => (c.free ? plain(c) : c));
  beginTurn(s, nextSeat(s, s.turn));
}

function cast(s: GameState, seat: number, a: Extract<Action, { type: 'cast' }>) {
  const check = checkCast(s, seat, a.card);
  must(check.ok, check.why ?? 'That spell cannot be cast');
  const p = player(s, seat);
  const def = cardDef(p.hand.find((c) => c.uid === a.card)!.id);
  must(a.targets.length === def.aims.length, 'Wrong number of targets');
  for (const t of a.targets) must(s.players[t] && !player(s, t).out, 'That player is not in the match');
  const options = pickable(s, def.id);
  const pick = options.find((c) => c.uid === a.pick);
  const choice = choices(def);
  const skip = a.skip ?? [];
  must(pick || a.pick === undefined, 'That Constant cannot be chosen');
  must(pick || !def.picks || choice.length, 'Choose a Constant in play');
  must(skip.every((i) => choice.includes(i)), 'That effect is not optional');
  const isPick = (i: number) => def.play[i]!.op === def.picks;
  must(!choice.length || choice.some((i) => !skip.includes(i) && (pick || !isPick(i))), 'Choose at least one effect');
  if (check.level > 0) {
    must(a.rune !== null && check.runes.includes(a.rune), 'That Rune cannot cast this');
    p.runes[a.rune]!.depleted = true;
  } else must(a.rune === null, 'This spell needs no Rune');

  const stacked = stacks(s, seat, def.id);
  takeFromHand(p, [a.card]);
  const at = s.players.length > 2 ? [...new Set(a.targets)].filter((t) => t !== seat).map((t) => `{${t}}`) : [];
  log(s, 'cast', seat, `{${seat}} cast ${def.name}${at.length ? ` on ${at.join(' and ')}` : ''}${stacked ? ', stacked' : ''}`, { card: def.id });

  const changes = auras(s, 'nextSpell', seat);
  const mod = changes.reduce((sum, c) => sum + nextSpellChange(c), 0);
  for (const c of changes) {
    log(s, 'info', seat, `${nameOf(c.id)} changed it by ${nextSpellChange(c) > 0 ? '+' : ''}${nextSpellChange(c)}`, { card: c.id });
    leave(s, c, 'discard');
  }

  s.lastCast = def.id;
  let { targets } = a;
  let lasts = def.ticks !== undefined;
  if (def.chance) {
    const heads = random(s) < 0.5;
    if (def.chance === 'backfire') {
      if (heads) targets = [seat];
      log(s, 'info', seat, heads ? `${def.name} backfired` : `${def.name} flew true`);
    } else {
      lasts = heads && !cannotPlayConstants(s, seat);
      log(s, 'info', seat, lasts ? `${def.name} stays as a Constant` : `${def.name} did not stay`);
    }
  }
  for (const op of def.play.filter((_, i) => !skip.includes(i))) run(s, op, { caster: seat, targets, mod, pick, uid: a.card });
  if (lasts) {
    s.constants.push({
      uid: a.card,
      id: def.id,
      caster: seat,
      targets,
      mod,
      ticksLeft: typeof def.ticks === 'number' ? def.ticks : null,
      shield: def.shield ? Math.max(0, def.shield.n + mod) : 0,
      flipped: false,
    });
  } else p.discard.push({ uid: a.card, id: def.id });
  settle(s);
  if (s.phase !== 'over' && p.out) endTurn(s);
}

/** Plays one action for a seat. Throws IllegalAction if the rules forbid it. */
export function apply(state: GameState, seat: number, a: Action): GameState {
  must(state.phase !== 'over', 'The match is over');
  must(state.actor === seat, 'Not your decision');
  const s = clone(state);
  const p = player(s, seat);
  const phase = (want: Phase) => must(s.phase === want, `Not possible in the ${s.phase} phase`);

  switch (a.type) {
    case 'first':
      phase('first');
      must(s.players[a.seat], 'No such player');
      s.first = s.actor = a.seat;
      s.phase = 'mulligan';
      log(s, 'info', a.seat, `{${a.seat}} will go first`);
      break;
    case 'mulligan': {
      phase('mulligan');
      const back = takeFromHand(p, a.cards);
      p.deck.push(...back);
      p.hand.push(...p.deck.splice(0, back.length));
      log(s, 'info', seat, back.length ? `{${seat}} replaced ${back.length}` : `{${seat}} kept the opening hand`);
      s.actor = nextSeat(s, seat);
      if (s.actor === s.first) beginTurn(s, s.first);
      break;
    }
    case 'rune': {
      phase('rune');
      if (a.slot === p.runes.length) {
        must(a.slot < RUNE_SLOTS, 'All Rune Slots are full');
        p.runes.push({ level: 1, depleted: false });
      } else {
        const rune = p.runes[a.slot];
        must(rune && rune.level < MAX_RUNE_LEVEL, 'That Rune cannot be raised');
        rune.level++;
      }
      p.runePile--;
      s.phase = 'play';
      break;
    }
    case 'cast':
      cast(s, seat, a);
      break;
    case 'tap': {
      must(canTap(s, seat), 'Rune Tap is not available');
      const free = freeTap(s, seat);
      if (free) must(a.rune === null, 'This Rune Tap is free');
      else {
        const rune = a.rune === null ? undefined : p.runes[a.rune];
        must(rune && !rune.depleted, 'Choose a ready Rune');
        rune.depleted = true;
      }
      s.tapped = true;
      draw(s, seat);
      log(s, 'info', seat, free ? `{${seat}} used a free Rune Tap to draw` : `{${seat}} tapped a Rune to draw`);
      break;
    }
    case 'cycle': {
      must(canCycle(s, seat), 'Cycle is not available');
      const [c] = takeFromHand(p, [a.card]);
      p.discard.push(plain(c!));
      s.cycled = true;
      draw(s, seat);
      log(s, 'info', seat, `{${seat}} cycled ${nameOf(c!.id)}`, { card: c!.id });
      break;
    }
    case 'end':
      phase('play');
      if (p.hand.length > HAND_LIMIT) s.phase = 'discard';
      else endTurn(s);
      break;
    case 'discard':
      phase('discard');
      must(p.hand.length - a.cards.length === HAND_LIMIT, `Discard down to ${HAND_LIMIT}`);
      p.discard.push(...takeFromHand(p, a.cards).map(plain));
      endTurn(s);
      break;
    case 'recover': {
      phase('recover');
      const { count, exclude } = s.recover!;
      must(a.cards.length === count && new Set(a.cards).size === count, `Choose ${count}`);
      for (const uid of a.cards) {
        const i = p.discard.findIndex((c) => c.uid === uid && c.uid !== exclude);
        must(i >= 0, 'That card is not in the discard pile');
        const [c] = p.discard.splice(i, 1);
        p.hand.push(c!);
        log(s, 'info', seat, `{${seat}} returned ${nameOf(c!.id)} to hand`, { card: c!.id });
      }
      s.recover = null;
      s.phase = 'play';
      s.actor = s.turn;
      break;
    }
  }
  return s;
}
