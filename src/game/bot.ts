/**
 * The bot. It only uses what a player in its seat could know: before looking
 * ahead it reshuffles every hidden card and reseeds the coin flips.
 */
import { cardDef, choices, tickOps, ticksOnAll, type CardDef } from './cards';
import {
  allied, apply, canCycle, canTap, checkCast, freeTap, HAND_LIMIT, nextSpellChange, opponents, pickable, shuffle,
  type Action, type Card, type Constant, type GameState, type Player,
} from './engine';

const WORLDS = 5;
const NODES_PER_WORLD = 700;

/** The order the bot builds its Runes in. */
const RUNE_PLAN = [[1], [1, 1], [2, 1], [2, 1, 1], [2, 2, 1], [3, 2, 1], [3, 2, 1, 1], [3, 2, 2, 1], [3, 3, 2, 1], [3, 3, 2, 2]];

function cardValue(p: Player, id: string): number {
  const def = cardDef(id);
  const reach = Math.max(1, ...p.runes.map((r) => r.level));
  const worth = 1.7 + 0.5 * def.level;
  return def.level > reach ? worth * 0.7 : worth;
}

function handValue(p: Player): number {
  return p.hand
    .map((c) => cardValue(p, c.id))
    .sort((a, b) => b - a)
    .reduce((sum, v, i) => sum + (i < HAND_LIMIT ? v : 0.2), 0);
}

const tickDamage = (def: CardDef, left: number | null) =>
  tickOps(def, left).reduce((sum, op) => sum + (op.op === 'damage' ? op.n : 0), 0);

/**
 * How much each player's gain is worth to this seat, so below 0 for opponents.
 * With everyone for themselves, someone in the lead counts for a little more, so
 * bots don't all pile onto the same player. In 2v2 it is the other way round,
 * because taking out one opponent leaves the other outnumbered.
 */
type Weights = readonly number[];
const PARTNER = 0.9;

function weigh(s: GameState, seat: number): Weights {
  const foes = opponents(s, seat);
  const top = Math.max(...foes.map((i) => s.players[i]!.hp));
  return s.players.map((p, i) => {
    if (i === seat) return 1;
    if (allied(s, i, seat)) return PARTNER;
    if (foes.length === 1) return -1;
    const lead = Math.max(0, p.hp) / top;
    return s.teams ? 0.1 * lead - 1 : -(0.65 + 0.25 * lead);
  });
}

/** What a Constant is worth from here on, whoever cast it. */
function constantValue(s: GameState, c: Constant, w: Weights): number {
  const def = cardDef(c.id);
  const turns = c.ticksLeft ?? 3;
  /** Something good for a player, as this seat sees it. */
  const helps = (who: number, v: number) => v * w[who]!;
  let v = 0;
  for (let i = 0; i < turns; i++) {
    const left = c.ticksLeft === null ? null : c.ticksLeft - i;
    const n = tickDamage(def, left);
    if (!n) continue;
    const hurt = !ticksOnAll(def, left) ? c.targets : opponents(s, c.caster);
    for (const t of hurt) v += helps(t, -Math.max(0, n + c.mod) * 0.85);
  }
  if (def.shield) {
    const each = Math.max(0, def.shield.n + c.mod);
    const total = def.shield.renews ? c.shield + each * (turns - 1) * 0.7 : c.shield;
    v += helps(c.caster, total * (def.shield.kind === 'reflect' ? 1.3 : 0.75));
  }
  const target = c.targets[0]!;
  switch (def.aura?.kind) {
    case 'spellDamage': v += helps(target, 1.6 * turns); break;
    case 'nextSpell': v += helps(target, nextSpellChange(c) * 0.95); break;
    case 'noConstants': v += helps(target, -1.5); break;
    case 'noBlock':
      v += helps(target, s.constants.some((x) => x.caster === target && cardDef(x.id).shield?.kind === 'block') ? -1.5 : -0.3);
      break;
    case 'allStack': v += helps(c.caster, 7); break;
  }
  if (def.expireReturns) {
    const there = s.constants.some((x) => x.caster === c.caster && x.id === def.expireReturns);
    if (there) v += helps(c.caster, 3);
  }
  if (tickOps(def, null).some((op) => op.op === 'shortenFoes')) {
    const timed = s.constants.filter((x) => !allied(s, x.caster, c.caster) && x.ticksLeft !== null).length;
    v += helps(c.caster, 2.5 + 1.2 * timed);
  }
  return c.flipped ? v * 0.85 : v;
}

/** Losing the last few Hit Points matters more than the first few. */
const hpValue = (hp: number) => hp + 8 * (1 - Math.exp(-hp / 7));

function evaluate(s: GameState, seat: number, w: Weights): number {
  if (s.winner !== null) return s.winner === 'draw' ? -300 : allied(s, s.winner, seat) ? 1000 : -1000;
  let v = 0;
  s.players.forEach((p, i) => {
    if (p.out) v += i === seat ? -1000 : allied(s, i, seat) ? -60 : 60;
    else v += (hpValue(p.hp) + handValue(p)) * w[i]!;
  });
  for (const c of s.constants) v += constantValue(s, c, w);
  return v;
}

/** Sensible targets, most promising first. */
function targetOptions(s: GameState, seat: number, def: CardDef): number[][] {
  const foes = opponents(s, seat);
  const friends = [seat, ...s.players.flatMap((p, i) => (i !== seat && !p.out && allied(s, i, seat) ? [i] : []))];
  return def.aims.reduce<number[][]>(
    (lists, aim) => lists.flatMap((l) => (aim === 'foe' ? foes : friends).map((t) => [...l, t])),
    [[]],
  );
}

/** The Constant that is best for this seat to remove, delay or return, or none if it may and should decline. */
function bestPick(s: GameState, id: string, w: Weights): Constant | undefined {
  const bounce = cardDef(id).picks === 'bounce';
  const gain = (c: Constant) => {
    const back = bounce ? cardValue(s.players[c.caster]!, c.id) * w[c.caster]! : 0;
    return back - constantValue(s, c, w);
  };
  const best = pickable(s, id).slice().sort((a, b) => gain(b) - gain(a))[0];
  return best && gain(best) < 0 && choices(cardDef(id)).length ? undefined : best;
}

function options(s: GameState, seat: number, w: Weights): Action[] {
  const p = s.players[seat]!;
  const out: Action[] = [];
  const seen = new Set<string>();
  for (const c of p.hand) {
    const key = `${c.id}${c.free ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const check = checkCast(s, seat, c.uid);
    if (!check.ok) continue;
    const pick = bestPick(s, c.id, w);
    const reflected = pick && s.constants.some((x) => !allied(s, x.caster, seat) && !x.flipped && cardDef(x.id).shield?.kind === 'reflect');
    const [damage] = choices(cardDef(c.id)).filter((i) => cardDef(c.id).play[i]!.op === 'damage');
    for (const targets of targetOptions(s, seat, cardDef(c.id))) {
      const action: Action = { type: 'cast', card: c.uid, rune: check.runes[0] ?? null, targets };
      if (pick) action.pick = pick.uid;
      out.push(action);
      // Removing the Constant without hitting into a Reflect.
      if (reflected && damage !== undefined) out.push({ ...action, skip: [damage] });
    }
  }
  if (canTap(s, seat)) {
    const ready = p.runes.map((r, i) => ({ ...r, i })).filter((r) => !r.depleted).sort((a, b) => a.level - b.level);
    out.push({ type: 'tap', rune: freeTap(s, seat) ? null : ready[0]!.i });
  }
  if (canCycle(s, seat)) out.push({ type: 'cycle', card: worst(p, 1)[0]! });
  return out;
}

const ranked = (p: Player, cards: Card[]) => cards.slice().sort((a, b) => cardValue(p, b.id) - cardValue(p, a.id));
const worst = (p: Player, n: number) => (n > 0 ? ranked(p, p.hand).slice(-n).map((c) => c.uid) : []);

/** The same position with everything this seat can't see dealt out again. */
function imagine(s: GameState, seat: number, seed: number): GameState {
  const w: GameState = { ...s, log: null, rng: seed, players: s.players.map((p) => ({ ...p })) };
  w.players.forEach((p, i) => {
    if (i === seat) {
      p.deck = shuffle(w, p.deck.slice());
      return;
    }
    const hidden = shuffle(w, [...p.hand, ...p.deck]);
    p.hand = hidden.slice(0, p.hand.length);
    p.deck = hidden.slice(p.hand.length);
  });
  return w;
}

function search(s: GameState, seat: number, w: Weights, budget: { nodes: number }): number {
  let state = s;
  if (state.phase === 'recover') state = apply(state, state.actor, recoverChoice(state));
  let best = evaluate(state, seat, w);
  if (state.phase !== 'play' || state.actor !== seat) return best;
  for (const a of options(state, seat, w)) {
    if (budget.nodes-- <= 0) break;
    best = Math.max(best, search(apply(state, seat, a), seat, w, budget));
  }
  return best;
}

function recoverChoice(s: GameState): Action {
  const p = s.players[s.actor]!;
  const { count, exclude } = s.recover!;
  return { type: 'recover', cards: ranked(p, p.discard.filter((c) => c.uid !== exclude)).slice(0, count).map((c) => c.uid) };
}

function playPhase(s: GameState, seat: number, rand: () => number): Action {
  const w = weigh(s, seat);
  const choices = options(s, seat, w);
  // A little noise, so equal targets aren't always settled by seating order.
  const score = choices.map(() => rand() * 0.3 * WORLDS);
  let stop = 0;
  for (let i = 0; i < WORLDS; i++) {
    const world = imagine(s, seat, Math.floor(rand() * 2 ** 31));
    stop += evaluate(world, seat, w);
    choices.forEach((a, j) => {
      score[j]! += search(apply(world, seat, a), seat, w, { nodes: Math.ceil(NODES_PER_WORLD / choices.length) });
    });
  }
  const best = score.reduce((b, v, i) => (v > score[b]! ? i : b), 0);
  return choices.length && score[best]! > stop + 0.2 * WORLDS ? choices[best]! : { type: 'end' };
}

function runeChoice(p: Player): Action {
  const plan = RUNE_PLAN[p.runes.reduce((sum, r) => sum + r.level, 0)] ?? [];
  const size = p.runes.length;
  const fits = (levels: number[]) => levels.slice().sort((a, b) => b - a).join() === plan.join();
  if (size < plan.length && fits([...p.runes.map((r) => r.level), 1])) return { type: 'rune', slot: size };
  const slot = p.runes.findIndex((_, i) => fits(p.runes.map((r, j) => r.level + (i === j ? 1 : 0))));
  if (slot >= 0) return { type: 'rune', slot };
  const open = p.runes.findIndex((r) => r.level < 3);
  return { type: 'rune', slot: open >= 0 ? open : size };
}

/** The bot's next action for the seat the match is waiting on. */
export function chooseAction(s: GameState, rand: () => number = Math.random): Action {
  const seat = s.actor;
  const p = s.players[seat]!;
  switch (s.phase) {
    case 'first':
      return { type: 'first', seat };
    case 'mulligan': {
      let twos = 0;
      const back = p.hand.filter((c) => {
        const { level } = cardDef(c.id);
        return level === 3 || (level === 2 && ++twos > 1);
      });
      return { type: 'mulligan', cards: back.map((c) => c.uid) };
    }
    case 'rune':
      return runeChoice(p);
    case 'discard':
      return { type: 'discard', cards: worst(p, p.hand.length - HAND_LIMIT) };
    case 'recover':
      return recoverChoice(s);
    case 'play':
      return playPhase(s, seat, rand);
    case 'over':
      throw new Error('The match is over');
  }
}
