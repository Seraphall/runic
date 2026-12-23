/**
 * The bot. It only uses what a player in its seat could know: before looking
 * ahead it reshuffles every hidden card and reseeds the coin flips.
 */
import { cardDef, choices, tickOps, type CardDef } from './cards';
import {
  apply, canCycle, canTap, checkCast, HAND_LIMIT, nextSpellChange, pickable, shuffle,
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
  if (def.cost?.some((c) => !p.hand.some((h) => h.id === c))) return 1;
  return def.level > reach ? worth * 0.7 : worth;
}

function handValue(p: Player): number {
  return p.hand
    .map((c) => cardValue(p, c.id))
    .sort((a, b) => b - a)
    .reduce((sum, v, i) => sum + (i < HAND_LIMIT ? v : 0.2), 0);
}

const tickDamage = (def: CardDef, n: number) =>
  tickOps(def, n).reduce((sum, op) => sum + (op.op === 'damage' ? op.n : 0), 0);

/** How much a Constant is worth to its caster from here on. */
function constantValue(s: GameState, c: Constant): number {
  const def = cardDef(c.id);
  const turns = c.ticksLeft ?? 3;
  let v = 0;
  for (let i = 0; i < turns; i++) {
    const n = tickDamage(def, c.ticked + i);
    if (n) v += Math.max(0, n + c.mod) * 0.85;
  }
  if (def.shield) {
    const each = Math.max(0, def.shield.n + c.mod);
    const total = def.shield.renews ? c.shield + each * (turns - 1) * 0.7 : c.shield;
    v += total * (def.shield.kind === 'reflect' ? 1.3 : 0.75);
  }
  const onSelf = c.targets[0] === c.caster;
  switch (def.aura?.kind) {
    case 'spellDamage': v += (onSelf ? 1.6 : -1.6) * turns; break;
    case 'nextSpell': v += nextSpellChange(c) * (onSelf ? 0.95 : -0.95); break;
    case 'noConstants': v += 1.5; break;
    case 'noBlock':
      v += s.constants.some((x) => x.caster === c.targets[0] && cardDef(x.id).shield?.kind === 'block') ? 1.5 : 0.3;
      break;
    case 'allStack': v += 7; break;
  }
  if (def.returnsOnExpire) v += 3;
  return c.flipped ? v * 0.85 : v;
}

/** Losing the last few Hit Points matters more than the first few. */
const hpValue = (hp: number) => hp + 8 * (1 - Math.exp(-hp / 7));

function evaluate(s: GameState, seat: number): number {
  if (s.winner !== null) return s.winner === seat ? 1000 : s.winner === 'draw' ? -300 : -1000;
  const foes = s.players.filter((p, i) => i !== seat && !p.out).length;
  let v = 0;
  s.players.forEach((p, i) => {
    if (p.out) {
      v += i === seat ? -1000 : 60;
      return;
    }
    v += (hpValue(p.hp) + handValue(p)) * (i === seat ? 1 : -1 / foes);
  });
  for (const c of s.constants) v += constantValue(s, c) * (c.caster === seat ? 1 : -1 / foes);
  return v;
}

/** Sensible targets, most promising first. */
function targetOptions(s: GameState, seat: number, def: CardDef): number[][] {
  const foes = s.players.flatMap((p, i) => (i !== seat && !p.out ? [i] : []));
  return def.aims.reduce<number[][]>(
    (lists, aim) => lists.flatMap((l) => (aim === 'foe' ? foes : [seat]).map((t) => [...l, t])),
    [[]],
  );
}

/** The Constant that is best for this seat to remove, delay or return, or none if it may and should decline. */
function bestPick(s: GameState, seat: number, id: string): Constant | undefined {
  const bounce = cardDef(id).picks === 'bounce';
  const gain = (c: Constant) => {
    const back = bounce ? cardValue(s.players[c.caster]!, c.id) : 0;
    return (back - constantValue(s, c)) * (c.caster === seat ? 1 : -1);
  };
  const best = pickable(s, id).slice().sort((a, b) => gain(b) - gain(a))[0];
  return best && gain(best) < 0 && choices(cardDef(id)).length ? undefined : best;
}

function options(s: GameState, seat: number): Action[] {
  const p = s.players[seat]!;
  const out: Action[] = [];
  const seen = new Set<string>();
  for (const c of p.hand) {
    const key = `${c.id}${c.free ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const check = checkCast(s, seat, c.uid);
    if (!check.ok) continue;
    const pick = bestPick(s, seat, c.id);
    const reflected = pick && s.constants.some((x) => x.caster !== seat && !x.flipped && cardDef(x.id).shield?.kind === 'reflect');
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
    out.push({ type: 'tap', rune: ready[0]!.i });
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

function search(s: GameState, seat: number, budget: { nodes: number }): number {
  let state = s;
  if (state.phase === 'recover') state = apply(state, state.actor, recoverChoice(state));
  let best = evaluate(state, seat);
  if (state.phase !== 'play' || state.actor !== seat) return best;
  for (const a of options(state, seat)) {
    if (budget.nodes-- <= 0) break;
    best = Math.max(best, search(apply(state, seat, a), seat, budget));
  }
  return best;
}

function recoverChoice(s: GameState): Action {
  const p = s.players[s.actor]!;
  const { count, exclude } = s.recover!;
  return { type: 'recover', cards: ranked(p, p.discard.filter((c) => c.uid !== exclude)).slice(0, count).map((c) => c.uid) };
}

function playPhase(s: GameState, seat: number, rand: () => number): Action {
  const choices = options(s, seat);
  const score = choices.map(() => 0);
  let stop = 0;
  for (let w = 0; w < WORLDS; w++) {
    const world = imagine(s, seat, Math.floor(rand() * 2 ** 31));
    stop += evaluate(world, seat);
    choices.forEach((a, i) => {
      score[i]! += search(apply(world, seat, a), seat, { nodes: Math.ceil(NODES_PER_WORLD / choices.length) });
    });
  }
  const best = score.reduce((b, v, i) => (v > score[b]! ? i : b), 0);
  return choices.length && score[best]! > stop + 0.05 * WORLDS ? choices[best]! : { type: 'end' };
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
