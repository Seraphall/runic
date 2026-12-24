export type Element = 'air' | 'earth' | 'fire' | 'water';
export const ELEMENTS: Element[] = ['air', 'earth', 'fire', 'water'];

/** Which side a card's target is normally on. Any player is still a legal target. */
export type Aim = 'foe' | 'friend';

/** Who an op hits. 'target2' is only used by Clash of Wind Dragons. */
export type Who = 'target' | 'target2' | 'self' | 'foes';

export type Op =
  | { op: 'damage' | 'heal'; n: number; to: Who }
  | { op: 'destroy' | 'bounce' | 'flip' }
  /** Damages the caster of the Constant this card just destroyed. */
  | { op: 'damageItsCaster'; n: number }
  /** Takes ticks off every opponent's timed Constants. */
  | { op: 'shortenFoes'; n: number }
  | { op: 'flipAll'; n: number }
  | { op: 'destroyAll'; n: number }
  | { op: 'discardRandom'; n: number }
  | { op: 'millBoth' }
  | { op: 'recover'; n: number }
  | { op: 'drawBottomFree'; n: number }
  | { op: 'untapLevel1' };

export type Aura =
  | { kind: 'noBlock' }
  | { kind: 'noConstants' }
  | { kind: 'spellDamage'; n: number }
  | { kind: 'nextSpell'; n: number }
  | { kind: 'allStack' };

export interface CardDef {
  id: string;
  name: string;
  element: Element;
  level: 0 | 1 | 2 | 3;
  copies: number;
  /** The rules text: as printed, unless `playtest` is set. */
  text: string[];
  /** A balance change being tried out, so the art still shows the old text. */
  playtest?: true;
  /** Number inside the Constant icon, or 'open' when the icon is empty. */
  ticks?: number | 'open';
  /** linger: heads makes it a Constant. backfire: heads hits the caster instead. */
  chance?: 'linger' | 'backfire';
  aims: Aim[];
  /** Playing the card picks one Constant in play, if there is one. */
  picks?: 'destroy' | 'bounce' | 'flip';
  /** Only Constants of this level can be picked. */
  pickLevel?: 1;
  play: Op[];
  /** Either the same ops on each tick, or one entry per tick. */
  tick?: Op[] | Op[][];
  /** renews: refilled on each tick (printed as Play/Tick). */
  shield?: { kind: 'block' | 'reflect'; n: number; renews: boolean };
  aura?: Aura;
  /** Any one of these cast just before makes this a level cheaper. */
  stack?: string[];
  /** A card that goes back to its caster's hand when this expires, from play or the discard. */
  expireReturns?: string;
}

const hit = (n: number, to: Who = 'target'): Op => ({ op: 'damage', n, to });
const heal = (n: number, to: Who = 'target'): Op => ({ op: 'heal', n, to });
const destroy: Op = { op: 'destroy' };

type Spec = Omit<CardDef, 'id' | 'element' | 'name' | 'level' | 'copies' | 'text' | 'aims' | 'play'> &
  Partial<Pick<CardDef, 'aims' | 'play'>>;

function card(
  id: string,
  name: string,
  level: CardDef['level'],
  copies: number,
  text: string[],
  spec: Spec,
): CardDef {
  return { aims: [], play: [], ...spec, id, name, level, copies, text, element: id.split('/')[0] as Element };
}

const foe: Aim[] = ['foe'];
const friend: Aim[] = ['friend'];

const all: CardDef[] = [
  // Air
  card('air/headwind', 'Headwind', 1, 3, ["Play/Tick: +1 to target's spell damage"], {
    aims: friend, ticks: 2, aura: { kind: 'spellDamage', n: 1 },
  }),
  card('air/dissipation', 'Dissipation', 1, 4, ["Play: Return target Level 1 Constant to its caster's hand"], {
    picks: 'bounce', pickLevel: 1, play: [{ op: 'bounce' }],
  }),
  card('air/hurricane', 'Hurricane', 1, 2, ["Play: -5 to target, return one Constant to caster's hand"], {
    aims: foe, picks: 'bounce', play: [hit(5), { op: 'bounce' }],
  }),
  card('air/tornado', 'Tornado', 1, 2,
    ["Play: Target and caster discard a card from top of deck, return a Constant to its caster's hand"],
    { aims: foe, picks: 'bounce', play: [{ op: 'millBoth' }, { op: 'bounce' }] }),
  card('air/tailwind', 'Tailwind', 1, 3, ['Play/Tick: Block 1'], {
    ticks: 4, shield: { kind: 'block', n: 1, renews: true },
  }),
  card('air/soothing-wind', 'Soothing Wind', 1, 4, ['Play: +5 to target'], { aims: friend, play: [heal(5)] }),
  card('air/gust', 'Gust', 1, 2, ['Play: -3 to target, flip a Constant for 1 turn'], {
    aims: foe, picks: 'flip', play: [hit(3), { op: 'flip' }],
  }),
  card('air/wind-whip', 'Wind Whip', 1, 3, ['Play: -4 to target'], { aims: foe, play: [hit(4)] }),
  card('air/wind-slash', 'Wind Slash', 2, 2, ['Play: -8 to target', 'Stack: Wind Whip'], {
    aims: foe, play: [hit(8)], stack: ['air/wind-whip'],
  }),
  card('air/gale-force', 'Gale Force', 2, 2, ['Play: -7 to target, destroy a Constant'], {
    aims: foe, picks: 'destroy', play: [hit(7), destroy],
  }),
  card('air/east-wind-dragon', 'East Wind Dragon', 3, 1, ['Play: -6 to target, target discards 3 cards at random'], {
    aims: foe, play: [hit(6), { op: 'discardRandom', n: 3 }],
  }),
  card('air/west-wind-dragon', 'West Wind Dragon', 3, 1,
    ['Play: Target chooses 3 cards in their discard and returns them to hand'],
    { aims: friend, play: [{ op: 'recover', n: 3 }] }),
  card('air/clash-of-wind-dragons', 'Clash of Wind Dragons', 3, 1,
    ['Play: -10 to target, +10 to target'],
    { aims: ['foe', 'friend'], play: [hit(10), heal(10, 'target2')] }),

  // Earth
  card('earth/seed-of-life', 'Seed of Life', 1, 3, ['Play: +5 to target'], { aims: friend, play: [heal(5)] }),
  card('earth/stone-spike', 'Stone Spike', 1, 3, ['Play: -4 to target'], { aims: foe, play: [hit(4)] }),
  card('earth/stone-wall', 'Stone Wall', 1, 4, ['Effect: Block 3'], {
    ticks: 'open', shield: { kind: 'block', n: 3, renews: false },
  }),
  card('earth/binding-roots', 'Binding Roots', 1, 2, ['Play/Tick: -3 to target', "Effect: Target can't play Constants"], {
    aims: foe, ticks: 1, play: [hit(3)], tick: [hit(3)], aura: { kind: 'noConstants' },
  }),
  card('earth/natures-blessing', "Nature's Blessing", 1, 3, ['Play: Destroy a Level 1 Constant'], { picks: 'destroy', pickLevel: 1, play: [destroy] }),
  card('earth/resilience', 'Resilience', 1, 4, ['Play/Tick: Block 1', 'Stack: Stone Wall'], {
    ticks: 2, shield: { kind: 'block', n: 1, renews: true }, stack: ['earth/stone-wall'],
  }),
  card('earth/rockslide', 'Rockslide', 1, 2,
    ['Play: -3 to all opponents', 'Tick 2: -2 to all opponents', 'Tick 1: -1 to all opponents', 'Stack: Earthquake'],
    { ticks: 2, play: [hit(3, 'foes')], tick: [[hit(2, 'foes')], [hit(1, 'foes')]], stack: ['earth/earthquake'] }),
  card('earth/earthquake', 'Earthquake', 2, 4, ['Play: -5 to target', 'Tick: -2 to all opponents', 'Stack: Stone Spike'], {
    aims: foe, ticks: 1, play: [hit(5)], tick: [hit(2, 'foes')], stack: ['earth/stone-spike'],
  }),
  card('earth/tremor', 'Tremor', 2, 2, ['Play: -8 to target', 'Stack: Earthquake'], {
    aims: foe, play: [hit(8)], stack: ['earth/earthquake'],
  }),
  card('earth/gaping-chasm', 'Gaping Chasm', 3, 1, ['Play/Tick: Block 6', 'Stack: Raging Earth'], {
    ticks: 'open', shield: { kind: 'block', n: 6, renews: true }, stack: ['earth/raging-earth'],
  }),
  card('earth/raging-earth', 'Raging Earth', 3, 1, ['Play/Tick: -4 to all opponents', 'Stack: Gaping Chasm'], {
    ticks: 'open', play: [hit(4, 'foes')], tick: [hit(4, 'foes')], stack: ['earth/gaping-chasm'],
  }),
  card('earth/fury-of-earth', 'Fury of Earth', 3, 1, ["Effect: All caster's spells stack with each other", 'Stack: Gaping Chasm, Raging Earth'], {
    ticks: 'open', aura: { kind: 'allStack' }, stack: ['earth/gaping-chasm', 'earth/raging-earth'],
  }),

  // Fire
  card('fire/spitfire', 'Spitfire', 0, 3, ['Play: -3 to target', 'Chance: -3 to self instead'], {
    aims: foe, play: [hit(3)], chance: 'backfire',
  }),
  card('fire/fireball', 'Fireball', 1, 3, ['Play: -5 to target', 'Tick: -1 to target', 'Chance: Constant (3)'], {
    aims: foe, ticks: 3, chance: 'linger', play: [hit(5)], tick: [hit(1)],
  }),
  card('fire/meltdown', 'Meltdown', 1, 2, ["Effect: Target can't block"], { aims: foe, ticks: 1, aura: { kind: 'noBlock' } }),
  card('fire/cleansing-fire', 'Cleansing Fire', 1, 2, ['Play: Destroy a Level 1 Constant'], { picks: 'destroy', pickLevel: 1, play: [destroy] }),
  card('fire/burst-blaze', 'Burst Blaze', 1, 2, ['Play: -6 to target, -3 to self'], { aims: foe, play: [hit(6), hit(3, 'self')] }),
  card('fire/healing-flame', 'Healing Flame', 1, 3, ['Play: +5 to target'], { aims: friend, play: [heal(5)] }),
  card('fire/heatstroke', 'Heatstroke', 1, 2, ["Effect: -2 to target's next spell"], {
    aims: foe, ticks: 'open', aura: { kind: 'nextSpell', n: -2 },
  }),
  card('fire/ignite', 'Ignite', 1, 2, ['Play/Tick: -1 to target'], { aims: foe, ticks: 4, play: [hit(1)], tick: [hit(1)] }),
  card('fire/flame-shield', 'Flame Shield', 2, 2, ['Effect: Block 6'], {
    ticks: 'open', shield: { kind: 'block', n: 6, renews: false },
  }),
  card('fire/fire-shower', 'Fire Shower', 2, 2, ['Play/Tick: -3 to all opponents'], {
    ticks: 2, play: [hit(3, 'foes')], tick: [hit(3, 'foes')],
  }),
  card('fire/flash-fire', 'Flash Fire', 2, 2,
    ['Play: -5 to target', 'Tick 3: -3 to target', 'Tick 2: -2 to target', 'Tick 1: -1 to target'],
    { aims: foe, ticks: 3, play: [hit(5)], tick: [[hit(3)], [hit(2)], [hit(1)]] }),
  card('fire/overheat', 'Overheat', 2, 2, ["Effect: +3 to target's next spell"], {
    aims: friend, ticks: 'open', aura: { kind: 'nextSpell', n: 3 },
  }),
  card('fire/phoenix', 'Phoenix', 3, 1, ['Play: -10 to target', 'Expire: Return to hand'], {
    aims: foe, ticks: 3, play: [hit(10)], expireReturns: 'fire/phoenix',
  }),
  card('fire/phoenix-guardian', 'Phoenix Guardian', 3, 1, ['Play: Block 10', 'Expire: Return Phoenix to hand', 'Stack: Phoenix'], {
    ticks: 1, shield: { kind: 'block', n: 10, renews: false }, stack: ['fire/phoenix'], expireReturns: 'fire/phoenix',
  }),
  card('fire/pyroclasm', 'Pyroclasm', 3, 1,
    ['Play: Destroy all Constants, -5 to each player for each of their destroyed Constants'],
    { play: [{ op: 'destroyAll', n: 5 }] }),

  // Water
  card('water/oceans-calm', "Ocean's Calm", 0, 2, ['Play: Untap a level 1 Rune'], { play: [{ op: 'untapLevel1' }] }),
  card('water/cleansing-water', 'Cleansing Water', 1, 4, ['Play: +3 to target'], {
    aims: friend, play: [heal(3)],
  }),
  card('water/tidal-wave', 'Tidal Wave', 1, 2, ['Play: -4 to all opponents'], { play: [hit(4, 'foes')] }),
  card('water/whirlpool', 'Whirlpool', 1, 2, ['Play: Flip all Constants for 1 turn, -3 to each affected player'], {
    play: [{ op: 'flipAll', n: 3 }],
  }),
  card('water/swift-current', 'Swift Current', 1, 3, ['Play: Destroy a Level 1 Constant, -2 to its caster'], {
    picks: 'destroy', pickLevel: 1, play: [destroy, { op: 'damageItsCaster', n: 2 }],
  }),
  card('water/drowning-tide', 'Drowning Tide', 1, 3, ['Play/Tick: -1 to target'], {
    aims: foe, ticks: 4, play: [hit(1)], tick: [hit(1)],
  }),
  card('water/flash-flood', 'Flash Flood', 1, 2, ['Play: -4 to target', 'Tick: -1 to target', 'Chance: Constant (3)'], {
    aims: foe, ticks: 3, chance: 'linger', play: [hit(4)], tick: [hit(1)],
  }),
  card('water/waters-reflection', "Water's Reflection", 2, 2, ['Effect: Reflect 4'], {
    ticks: 'open', shield: { kind: 'reflect', n: 4, renews: false },
  }),
  card('water/raging-rapids', 'Raging Rapids', 2, 2, ['Play: -6 to target', 'Stack: Swift Current'], {
    aims: foe, play: [hit(6)], stack: ['water/swift-current'],
  }),
  card('water/crashing-waves', 'Crashing Waves', 2, 3,
    ['Play: -5 to target', 'Tick 2: -2 to target', 'Tick 1: -1 to target', 'Stack: Crashing Waves'],
    { aims: foe, ticks: 2, play: [hit(5)], tick: [[hit(2)], [hit(1)]], stack: ['water/crashing-waves'] }),
  card('water/water-shield', 'Water Shield', 2, 2, ['Play/Tick: Block 3'], {
    ticks: 2, shield: { kind: 'block', n: 3, renews: true },
  }),
  card('water/what-lurks-beneath', 'What Lurks Beneath', 3, 1,
    ['Play: Target draws 3 from bottom of deck, those cards cost no Runes this turn'],
    { aims: friend, play: [{ op: 'drawBottomFree', n: 3 }] }),
  card('water/tsunami', 'Tsunami', 3, 1, ['Play: -10 to target, target discards 3 cards at random'], {
    aims: foe, play: [hit(10), { op: 'discardRandom', n: 3 }],
  }),
  card('water/maelstrom', 'Maelstrom', 3, 1, ['Play: -5 to target', 'Tick: -1 to all opponent Constant Durations'], {
    aims: foe, ticks: 'open', play: [hit(5)], tick: [{ op: 'shortenFoes', n: 1 }],
  }),
];

export const CARDS: ReadonlyMap<string, CardDef> = new Map(all.map((c) => [c.id, c]));

export function cardDef(id: string): CardDef {
  const def = CARDS.get(id);
  if (!def) throw new Error(`Unknown card: ${id}`);
  return def;
}

/** The ops a Constant runs on a tick. `left` is how many ticks it had left, which is how the cards number them. */
export function tickOps(def: CardDef, left: number | null): Op[] {
  const t = def.tick;
  if (!t?.length) return [];
  return Array.isArray(t[0]) ? ((t as Op[][])[t.length - (left ?? 0)] ?? []) : (t as Op[]);
}

/** Does its next tick damage every opponent, whoever it was aimed at? */
export const ticksOnAll = (def: CardDef, left: number | null) =>
  tickOps(def, left).some((op) => op.op === 'damage' && op.to === 'foes');

/**
 * Positions in `play` of the effects a player may choose between. On a card that
 * says "do X, do Y" at least one must be done and the rest are optional. Damage
 * to yourself and damage tied to the destroyed Constant are not choices.
 */
export function choices(def: CardDef): number[] {
  const list = def.play.flatMap((op, i) =>
    op.op === 'damageItsCaster' || (op.op === 'damage' && op.to === 'self') ? [] : [i]);
  return list.length > 1 ? list : [];
}

/** The 30 spells of an element's deck, unshuffled. */
export function deckList(element: Element): string[] {
  return all.filter((c) => c.element === element).flatMap((c) => Array<string>(c.copies).fill(c.id));
}
