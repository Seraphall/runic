import { cardDef, tickOps, type CardDef, type Op } from '../game/cards';
import type { Constant } from '../game/engine';

/** A card's effect in a word or two, coloured by what it does. */
export interface Tag {
  kind: 'hurt' | 'heal' | 'guard' | 'change';
  text: string;
}

const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);

function opTag(op: Op, mod = 0): Tag | null {
  switch (op.op) {
    case 'damage': return op.to === 'self' ? null : { kind: 'hurt', text: signed(-Math.max(0, op.n + mod)) };
    case 'heal': return { kind: 'heal', text: signed(Math.max(0, op.n + mod)) };
    case 'flipAll': return { kind: 'change', text: 'Flip all' };
    case 'destroyAll': return { kind: 'change', text: 'Destroy all' };
    case 'shortenFoes': return { kind: 'change', text: `Ticks −${op.n}` };
    case 'destroy': return { kind: 'change', text: 'Destroy' };
    case 'bounce': return { kind: 'change', text: 'Return' };
    case 'flip': return { kind: 'change', text: 'Flip' };
    case 'discardRandom': return { kind: 'hurt', text: `Discard ${op.n}` };
    case 'millBoth': return { kind: 'change', text: 'Discard' };
    case 'recover': return { kind: 'heal', text: `Recover ${op.n}` };
    case 'drawBottomFree': return { kind: 'heal', text: `Draw ${op.n}` };
    case 'untapLevel1': return { kind: 'heal', text: 'Untap' };
    case 'damageItsCaster': return null;
  }
}

function auraTag(def: CardDef, mod = 0): Tag | null {
  const a = def.aura;
  switch (a?.kind) {
    case 'noBlock': return { kind: 'hurt', text: 'No Block' };
    case 'noConstants': return { kind: 'hurt', text: 'Bound' };
    case 'spellDamage': return { kind: 'guard', text: `Spells ${signed(a.n)}` };
    case 'nextSpell': return { kind: a.n < 0 ? 'hurt' : 'guard', text: `Next ${signed(Math.sign(a.n) * Math.max(0, Math.abs(a.n) + mod))}` };
    case 'allStack': return { kind: 'guard', text: 'All stack' };
    default: return null;
  }
}

const shieldTag = (kind: 'block' | 'reflect', n: number): Tag => ({ kind: 'guard', text: `${kind === 'block' ? 'Block' : 'Reflect'} ${n}` });

/** At most two tags for a card in hand: what playing it does. */
export function cardTags(def: CardDef): Tag[] {
  const played = def.play.map((op) => opTag(op)).filter((t) => t !== null);
  const tick = tickOps(def, null)[0];
  const kept = def.shield
    ? shieldTag(def.shield.kind, def.shield.n)
    : auraTag(def) ?? (tick && (!played.length || tick.op !== 'damage') ? opTag(tick) : null);
  return [...played, ...(kept ? [kept] : [])].slice(0, 2);
}

/** What a Constant in play is doing now, or will do on its next tick. */
export function constantTag(c: Constant): Tag | null {
  const def = cardDef(c.id);
  if (def.shield) return shieldTag(def.shield.kind, c.shield);
  const op = tickOps(def, c.ticksLeft)[0];
  if (op) return opTag(op, op.op === 'damage' || op.op === 'heal' ? c.mod : 0);
  if (def.expireReturns) return { kind: 'guard', text: 'Returns' };
  return auraTag(def, c.mod);
}
