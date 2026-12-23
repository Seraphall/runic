/**
 * Connects devices straight to each other (WebRTC, through PeerJS). The host's
 * device runs the room. Its room code is how guests find it.
 */
import type { DataConnection, Peer, PeerOptions } from 'peerjs';
import type { DeckChoice } from '../game/deal';
import type { Action } from '../game/engine';
import { clearOnline, playerToken, saveOnline } from '../save';
import { newRoom, Room, VERSION, type Link, type Refusal, type RoomState, type RoomView, type ToGuest, type ToHost } from './room';

/** 'lost': was connected, and is trying to get back. */
export type Status = 'connecting' | 'open' | 'lost' | 'failed';
export type Failure = Refusal | 'missing' | 'unreachable';

export interface Snapshot {
  status: Status;
  failure?: Failure;
  view: RoomView | null;
}

const PING_EVERY = 5_000;
/** A connection silent for this long is dead, whatever the browser says. */
const SILENCE = 16_000;
const ATTEMPT = 12_000;
const RETRY = 2_500;
/** How long a first attempt to join may take before giving up. */
const JOIN_WITHIN = 35_000;

// No letters or digits that look alike.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 5;
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (n) => ALPHABET[n % ALPHABET.length]).join('');
export const readCode = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
export const isCode = (code: string) => code.length === CODE_LENGTH;
const peerId = (code: string) => `seraphall-runic-${code}`;

const OPTIONS: PeerOptions = {
  config: {
    iceServers: [
      { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
      // Relays for networks that block direct connections. Free and shared, so not guaranteed.
      {
        urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turns:openrelay.metered.ca:443?transport=tcp'],
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
    ],
  },
  // For tests: a local signalling server, such as VITE_PEER_PORT=9000.
  ...(import.meta.env.VITE_PEER_PORT && { host: 'localhost', port: Number(import.meta.env.VITE_PEER_PORT), path: '/', secure: false }),
};

/** Loaded only when someone plays online. */
const loadPeer = async () => (await import('peerjs')).Peer;

const send = (conn: DataConnection, m: ToHost | ToGuest) => {
  if (conn.open) conn.send(JSON.stringify(m));
};

function parse<T>(data: unknown): T | null {
  try {
    const m = JSON.parse(String(data));
    return m && typeof m === 'object' ? m : null;
  } catch {
    return null;
  }
}

/** Shared by both sides: something a screen can watch, that wakes up when the app does. */
abstract class Base {
  protected snapshot: Snapshot = { status: 'connecting', view: null };
  protected peer: Peer | null = null;
  protected closed = false;
  private listeners = new Set<() => void>();
  private ticker = setInterval(() => this.tick(), PING_EVERY);
  private onWake = () => {
    if (!document.hidden && !this.closed) this.wake();
  };

  constructor() {
    document.addEventListener('visibilitychange', this.onWake);
    addEventListener('online', this.onWake);
  }

  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  };
  getSnapshot = () => this.snapshot;

  protected set(change: Partial<Snapshot>) {
    if (this.closed) return;
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((f) => f());
  }

  /** Closes the connection. Whether the room can be returned to is up to the caller. */
  close() {
    this.closed = true;
    clearInterval(this.ticker);
    document.removeEventListener('visibilitychange', this.onWake);
    removeEventListener('online', this.onWake);
    this.peer?.destroy();
  }

  protected abstract tick(): void;
  protected abstract wake(): void;
}

export class HostSession extends Base {
  readonly role = 'host';
  readonly room: Room;
  private heard = new Map<DataConnection, number>();
  private links = new Map<DataConnection, Link>();
  private retry: ReturnType<typeof setTimeout> | undefined;
  private reopened: boolean;
  private registering = false;

  static create = (name: string, deck: DeckChoice) => new HostSession(newRoom(newCode(), name, deck), false);
  static reopen = (state: RoomState) => new HostSession(state, true);

  private constructor(state: RoomState, reopened: boolean) {
    super();
    this.reopened = reopened;
    this.room = new Room(state, () => this.update());
    this.update();
    void this.listen();
  }

  act = (action: Action) => this.room.act(0, action);
  setDeck = (deck: DeckChoice) => this.room.setDeck(0, deck);

  /** Leaves. A match in progress can be reopened later. */
  leave() {
    const { game } = this.room.state;
    if (!game || game.phase === 'over') clearOnline();
    this.close();
  }

  override close() {
    clearTimeout(this.retry);
    this.room.close();
    super.close();
  }

  private update() {
    if (this.closed) return;
    saveOnline({ role: 'host', room: this.room.state });
    this.set({ view: this.room.view(0) });
  }

  private async listen() {
    const PeerClass = await loadPeer().catch(() => null);
    if (this.closed) return;
    if (!PeerClass) return this.listenAgain();
    this.peer?.destroy();
    const peer = new PeerClass(peerId(this.room.state.code), OPTIONS);
    this.peer = peer;
    peer.on('open', () => {
      this.reopened = true;
      this.set({ status: 'open' });
    });
    peer.on('connection', (conn) => this.welcome(conn));
    // Guests already connected stay connected. This is only about being found by new ones.
    peer.on('disconnected', () => this.peer === peer && !this.registering && this.listenAgain());
    peer.on('error', (e) => {
      if (this.peer !== peer) return;
      if (e.type === 'unavailable-id' && !this.reopened) {
        // Someone else has this code. A room being reopened keeps its code, which frees up shortly.
        this.room.state = { ...this.room.state, code: newCode() };
        this.update();
      }
      this.listenAgain();
    });
  }

  private listenAgain(delay = RETRY) {
    clearTimeout(this.retry);
    if (this.closed) return;
    this.set({ status: this.snapshot.status === 'connecting' ? 'connecting' : 'lost' });
    this.retry = setTimeout(() => {
      // A new Peer would cut off everyone here, so that is only for when the old one is gone.
      if (!this.peer || this.peer.destroyed) void this.listen();
      else if (this.peer.disconnected) this.peer.reconnect();
    }, delay);
  }

  private welcome(conn: DataConnection) {
    const link: Link = { send: (m) => send(conn, m), close: () => setTimeout(() => conn.close(), 200) };
    this.heard.set(conn, Date.now());
    conn.on('data', (data) => {
      this.heard.set(conn, Date.now());
      const m = parse<ToHost>(data);
      if (m && !this.closed) this.room.receive(link, m);
    });
    conn.on('close', () => this.gone(conn, link));
    conn.on('error', () => this.gone(conn, link));
    this.links.set(conn, link);
  }

  private gone(conn: DataConnection, link: Link) {
    this.heard.delete(conn);
    this.links.delete(conn);
    if (this.closed) return;
    this.room.drop(link);
    this.register();
  }

  /**
   * Signs in to the signalling server again under the same code. A phone can lose
   * that connection without being told, and then nobody could find the room.
   * Guests already connected don't notice.
   */
  private register() {
    if (this.snapshot.status !== 'open' || !this.peer?.open) return this.listenAgain(0);
    this.registering = true;
    this.peer.disconnect();
    this.registering = false;
    this.peer.reconnect();
  }

  protected tick() {
    for (const [conn, at] of this.heard) {
      if (Date.now() - at < SILENCE) continue;
      const link = this.links.get(conn)!;
      this.gone(conn, link);
      conn.close();
    }
  }

  protected wake() {
    // Time spent frozen in the background is not the guests' silence.
    for (const conn of this.heard.keys()) this.heard.set(conn, Date.now());
    this.register();
  }
}

export class GuestSession extends Base {
  readonly role = 'guest';
  private conn: DataConnection | null = null;
  private heard = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private since = Date.now();

  constructor(private code: string, private name: string, private deck: DeckChoice) {
    super();
    void this.attempt();
  }

  act = (action: Action) => {
    if (this.snapshot.view) this.send({ t: 'act', rev: this.snapshot.view.rev, action });
  };
  setDeck = (deck: DeckChoice) => {
    this.deck = deck;
    this.send({ t: 'deck', deck });
  };

  /** Leaves. A bot takes the seat, which can be taken back during the same match. */
  leave() {
    const game = this.snapshot.view?.game;
    if (!game || game.phase === 'over') clearOnline();
    this.send({ t: 'leave' });
    // Gives the goodbye time to go out.
    const { peer } = this;
    this.peer = null;
    setTimeout(() => peer?.destroy(), 500);
    this.close();
  }

  override close() {
    clearTimeout(this.timer);
    super.close();
  }

  private send(m: ToHost) {
    if (this.conn) send(this.conn, m);
  }

  /** Every attempt starts from nothing, which gets past any half-dead connection. */
  private async attempt() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.again('unreachable'), ATTEMPT);
    this.conn = null;
    this.peer?.destroy();
    this.peer = null;
    const PeerClass = await loadPeer().catch(() => null);
    if (this.closed || !PeerClass) return;
    const peer = new PeerClass(OPTIONS);
    this.peer = peer;
    const current = () => !this.closed && this.peer === peer;
    peer.on('open', () => {
      if (!current() || this.conn) return;
      const conn = peer.connect(peerId(this.code), { reliable: true });
      this.conn = conn;
      conn.on('open', () => send(conn, { t: 'hello', version: VERSION, token: playerToken(), name: this.name, deck: this.deck }));
      conn.on('data', (data) => current() && this.receive(parse<ToGuest>(data)));
      conn.on('close', () => current() && this.again('unreachable'));
      conn.on('error', () => current() && this.again('unreachable'));
    });
    peer.on('error', (e) => {
      // Losing only the signalling server doesn't matter once connected.
      if (current() && !this.conn?.open) this.again(e.type === 'peer-unavailable' ? 'missing' : 'unreachable');
    });
  }

  private receive(m: ToGuest | null) {
    if (!m) return;
    this.heard = Date.now();
    if (m.t === 'no') return this.fail(m.why);
    if (m.t !== 'room') return;
    clearTimeout(this.timer);
    saveOnline({ role: 'guest', code: this.code });
    this.set({ status: 'open', view: m.room });
  }

  private again(why: Failure) {
    if (this.closed) return;
    clearTimeout(this.timer);
    this.conn = null;
    if (!this.snapshot.view && (why === 'missing' || Date.now() - this.since > JOIN_WITHIN)) return this.fail(why);
    this.set({ status: this.snapshot.view ? 'lost' : 'connecting' });
    this.timer = setTimeout(() => void this.attempt(), RETRY);
  }

  private fail(failure: Failure) {
    // The seat is gone, so there is nothing to come back to.
    if (failure === 'started' || failure === 'full') clearOnline();
    this.set({ status: 'failed', failure });
    this.close();
  }

  protected tick() {
    if (this.snapshot.status !== 'open') return;
    if (Date.now() - this.heard > SILENCE) this.again('unreachable');
    else this.send({ t: 'ping' });
  }

  protected wake() {
    if (this.snapshot.status === 'lost') return void this.attempt();
    if (this.snapshot.status !== 'open') return;
    // It may only look connected. Ask, and start over if nothing comes back.
    const asked = Date.now();
    this.send({ t: 'ping' });
    setTimeout(() => {
      if (!this.closed && this.snapshot.status === 'open' && this.heard < asked) void this.attempt();
    }, 4_000);
  }
}

export type Session = HostSession | GuestSession;
