import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chooseAction } from '../game/bot';
import { createGame } from '../game/engine';
import { fromSeat, seatView } from '../game/view';
import { newRoom, Room, STAND_IN_AFTER, VERSION, type Link, type RoomView, type ToGuest } from './room';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

class Guest implements Link {
  sent: ToGuest[] = [];
  closed = false;
  constructor(readonly room: Room, readonly name: string) {}
  send(m: ToGuest) { this.sent.push(structuredClone(m)); }
  close() { this.closed = true; }
  hello(version = VERSION) {
    this.room.receive(this, { t: 'hello', version, token: `${this.name}-secret-0123456789`, name: this.name, deck: 'water' });
    return this;
  }
  get view(): RoomView {
    const last = this.sent.findLast((m) => m.t === 'room');
    if (last?.t !== 'room') throw new Error('Never got in');
    return last.room;
  }
}

const open = () => new Room(newRoom('ABCDE', 'Host', 'fire'), () => {});
const names = (v: RoomView) => v.seats.map((x) => x.name);

describe('seat views', () => {
  it('hides every card the player may not see', () => {
    const game = createGame([{ name: 'A', element: 'air' }, { name: 'B', element: 'fire' }, { name: 'C', element: 'water' }], 7);
    const view = seatView(game, 1);
    expect(view.players.map((p) => p.name)).toEqual(['B', 'C', 'A']);
    expect(view.players[0]!.hand).toEqual(game.players[1]!.hand);
    expect(view.rng).toBe(0);
    const hidden = [...view.players.flatMap((p) => p.deck), ...view.players.slice(1).flatMap((p) => p.hand)];
    expect(hidden).toHaveLength(30 * 3 - 5);
    expect(hidden.every((c) => c.id === '' && c.uid === -1)).toBe(true);
  });

  it('turns choices back into real seats', () => {
    expect(fromSeat({ type: 'first', seat: 2 }, 1, 3)).toEqual({ type: 'first', seat: 0 });
    expect(fromSeat({ type: 'cast', card: 4, rune: 0, targets: [0, 1] }, 2, 4)).toMatchObject({ targets: [2, 3] });
  });
});

describe('the lobby', () => {
  it('sets up 2v2, lets the host pick a partner, and keeps teams for the match', () => {
    const room = open();
    const ann = new Guest(room, 'Ann').hello();
    room.setSize(3, true);
    expect(room.view(0).teams).toBe(false);
    room.setSize(4, true);
    room.setPartner(1);
    expect(room.view(0).seats[2]!.name).toBe('Ann');
    expect(ann.view.seats[2]!.name).toBe('Host');
    expect(ann.view.teams).toBe(true);
    room.start();
    expect(ann.view.game!.teams).toBe(true);
    room.setPartner(1);
    room.setSize(2);
    expect(names(room.view(0))[2]).toBe('Ann');
    room.rematch();
    expect(ann.view.game!.teams).toBe(true);
    room.toLobby();
    room.setSize(2);
    expect(room.view(0).teams).toBe(false);
    expect(names(room.view(0))).toEqual(['Host', 'Ann']);
    room.close();
  });

  it('gives guests the open seats, then adds more, up to four', () => {
    const room = open();
    const [a, b, c, d] = ['Ann', 'Bo', 'Bo', 'Di'].map((n, i) => {
      const g = new Guest(room, n);
      room.receive(g, { t: 'hello', version: VERSION, token: `secret-number-000${i}`, name: n, deck: 'air' });
      return g;
    });
    expect(names(room.view(0))).toEqual(['Host', 'Ann', 'Bo', 'Bo 2']);
    expect(names(b!.view)).toEqual(['Bo', 'Bo 2', 'Host', 'Ann']);
    expect(d!.sent).toEqual([{ t: 'no', why: 'full' }]);
    room.receive(a!, { t: 'leave' });
    expect(room.view(0).seats[1]!.kind).toBe('bot');
    room.setSize(2);
    expect(names(c!.view)).toEqual(['Bo 2', 'Host', 'Bo']);
  });

  it('refuses another version, and strangers once a match is on', () => {
    const room = open();
    expect(new Guest(room, 'Old').hello('older').sent).toEqual([{ t: 'no', why: 'version' }]);
    room.start();
    expect(new Guest(room, 'Late').hello().sent).toEqual([{ t: 'no', why: 'started' }]);
    room.close();
  });

  it('starts everyone on the Hit Points the host set, and keeps them for a rematch', () => {
    const room = open();
    const ann = new Guest(room, 'Ann').hello();
    room.setHp(500);
    expect(ann.view.hp).toBe(100);
    room.setHp(45);
    room.start();
    room.setHp(20);
    expect(ann.view.game!.players.map((p) => p.hp)).toEqual([45, 45]);
    room.rematch();
    expect(ann.view.game).toMatchObject({ maxHp: 45, players: [{ hp: 45 }, { hp: 45 }] });
    room.close();
  });

  it('never sends secrets', () => {
    const room = open();
    new Guest(room, 'Ann').hello();
    const bo = new Guest(room, 'Bo').hello();
    room.start();
    expect(JSON.stringify(bo.sent)).not.toContain('secret');
    room.close();
  });
});

describe('a match', () => {
  /** Plays for people the way a bot would, through their own connections. */
  function playOn(room: Room, guests: Guest[], until: () => boolean) {
    for (let i = 0; i < 3000 && !until(); i++) {
      const game = room.state.game!;
      const seat = room.state.seats[game.actor]!;
      const n = game.players.length;
      const guest = guests.find((g) => g.name === seat.name && !g.closed);
      if (seat.kind === 'host' || guest) {
        const action = fromSeat(chooseAction(game), n - game.actor, n);
        if (guest) room.receive(guest, { t: 'act', rev: guest.view.rev, action });
        else room.act(0, action);
      } else vi.advanceTimersByTime(3000);
    }
    expect(until()).toBe(true);
  }

  it('plays to the end with two people and a bot', () => {
    const room = open();
    const ann = new Guest(room, 'Ann').hello();
    room.setSize(3);
    room.start();
    playOn(room, [ann], () => room.state.game!.phase === 'over');
    const { winner } = room.state.game!;
    if (typeof winner === 'number') expect(ann.view.game!.winner).toBe((winner + 2) % 3);
    room.rematch();
    expect(room.state.round).toBe(2);
    expect(ann.view.game!.phase).toBe('first');
    room.close();
  }, 30_000);

  it('ignores moves out of turn, for an old position, or malformed', () => {
    const room = open();
    const ann = new Guest(room, 'Ann').hello();
    room.start();
    const before = room.state.game;
    const { rev } = ann.view;
    if (before!.actor === 0) room.receive(ann, { t: 'act', rev, action: { type: 'first', seat: 0 } });
    room.receive(ann, { t: 'act', rev: rev - 1, action: { type: 'first', seat: 0 } });
    room.receive(ann, { t: 'act', rev, action: null as never });
    room.receive(ann, { t: 'act', rev, action: { type: 'cast' } as never });
    room.receive(ann, { t: 'deck', deck: 'mud' as never });
    expect(room.state.game).toBe(before);
    room.close();
  });

  it('lets a bot stand in for someone gone too long, until they return', () => {
    const room = open();
    const ann = new Guest(room, 'Ann').hello();
    room.start();
    playOn(room, [ann], () => room.state.game!.actor === 1 && room.state.game!.phase === 'rune');
    room.drop(ann);
    expect(room.view(0).seats[1]!.away).toBe('waiting');
    const { rev } = room.state;
    vi.advanceTimersByTime(STAND_IN_AFTER - 1);
    expect(room.state.rev).toBe(rev);
    vi.advanceTimersByTime(5000);
    expect(room.view(0).seats[1]!.away).toBe('bot');
    expect(room.state.rev).toBeGreaterThan(rev);

    const back = new Guest(room, 'Ann').hello();
    expect(room.view(0).seats[1]!.away).toBe(false);
    expect(back.view.game!.players[0]!.name).toBe('Ann');
    room.close();
  });

  it('replaces someone who left when the next match starts', () => {
    const room = open();
    const ann = new Guest(room, 'Ann').hello();
    room.start();
    room.receive(ann, { t: 'leave' });
    expect(room.view(0).seats[1]!.away).toBe('bot');
    room.rematch();
    expect(room.view(0).seats[1]!.kind).toBe('bot');
    expect(room.state.game!.players[1]!.name).not.toBe('Ann');
    const stranger = room.state.game!.players[1]!.name;
    room.rematch();
    expect(room.state.game!.players[1]!.name).toBe(stranger);
    room.close();
  });

  it('reopens from what was saved, with guests getting their seats back', () => {
    const room = open();
    new Guest(room, 'Ann').hello();
    room.start();
    const saved = JSON.parse(JSON.stringify(room.state));
    room.close();
    const again = new Room(saved, () => {});
    expect(new Guest(again, 'Ann').hello().view.game!.players[0]!.name).toBe('Ann');
    again.close();
  });
});
