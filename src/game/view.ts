import type { Action, Card, GameState } from './engine';

const hide = (cards: Card[]): Card[] => cards.map(() => ({ uid: -1, id: '' }));

/**
 * The match as one seat may see it: that player becomes seat 0, and every
 * hidden card and the seed for coming coin flips are blanked out.
 */
export function seatView(s: GameState, me: number): GameState {
  const n = s.players.length;
  const seat = (x: number) => (x - me + n) % n;
  return {
    ...s,
    rng: 0,
    players: s.players.map((_, i) => {
      const p = s.players[(i + me) % n]!;
      return { ...p, deck: hide(p.deck), hand: i === 0 ? p.hand : hide(p.hand) };
    }),
    constants: s.constants.map((c) => ({ ...c, caster: seat(c.caster), targets: c.targets.map(seat) })),
    actor: seat(s.actor),
    turn: seat(s.turn),
    first: seat(s.first),
    winner: typeof s.winner === 'number' ? seat(s.winner) : s.winner,
    log: s.log && s.log.map((e) => ({ ...e, seat: seat(e.seat), text: e.text.replace(/\{(\d+)\}/g, (_, x) => `{${seat(Number(x))}}`) })),
  };
}

/** Turns an action chosen in a `seatView` back into the match's own seat numbers. */
export function fromSeat(a: Action, me: number, n: number): Action {
  const seat = (x: number) => (x + me) % n;
  if (a.type === 'first') return { ...a, seat: seat(a.seat) };
  if (a.type === 'cast') return { ...a, targets: a.targets.map(seat) };
  return a;
}
