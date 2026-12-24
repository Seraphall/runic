import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ELEMENTS } from '../game/cards';
import type { DeckChoice } from '../game/deal';
import { testRelays } from '../net/relays';
import { NAME_LENGTH, type SeatView } from '../net/room';
import { GuestSession, HostSession, isCode, readCode, type Failure, type Session, type Snapshot } from '../net/session';
import { loadDecks, loadName, loadOnline, saveDecks, saveName } from '../save';
import { Match } from './Match';
import { ELEMENT_NAMES, HpInput, TABLES } from './parts';

const FAILURES: Record<Failure, string> = {
  missing: 'No open room has that code. Check it with the host, who needs to have the room open.',
  unreachable: 'Couldn’t connect. Check that you and the host are both online, then try again. Some mobile and work networks block direct connections, so another network may help.',
  version: 'You and the host have different versions of Runic. Both of you should close the app fully, open it again, and retry.',
  full: 'That room is full.',
  started: 'That match has already started. Ask the host to let you in before the next one.',
};

export function Online({ invited, onBack }: { invited: string; onBack: () => void }) {
  const [session, setSession] = useState<Session | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const latest = useRef<Session | null>(null);
  latest.current = session;
  useEffect(() => () => latest.current?.close(), []);

  if (!session) {
    return <Entry invited={invited} failure={failure} onBack={onBack} onSession={(x) => { setFailure(null); setSession(x); }} />;
  }
  return (
    <InRoom
      session={session}
      onLeave={() => { session.leave(); setSession(null); }}
      onFailed={(why) => { setFailure(why); setSession(null); }}
    />
  );
}

function Entry({ invited, failure, onBack, onSession }: {
  invited: string; failure: Failure | null; onBack: () => void; onSession: (s: Session) => void;
}) {
  const [name, setName] = useState(loadName);
  const [code, setCode] = useState(invited);
  const [saved] = useState(loadOnline);
  const { mine: deck, hp } = loadDecks();
  const savedCode = saved && (saved.role === 'host' ? saved.room.code : saved.code);
  const named = name.trim() !== '';

  const enter = (make: () => Session) => {
    saveName(name.trim());
    onSession(make());
  };
  const join = (to: string) => enter(() => new GuestSession(to, name, deck));

  return (
    <main className="menu online">
      <h1>Play online</h1>
      {failure && (
        <div className="problem" role="alert">
          <p>{FAILURES[failure]}</p>
          {failure === 'unreachable' && <RelayReport />}
        </div>
      )}
      <label className="entry">
        <b>Your name</b>
        <input value={name} maxLength={NAME_LENGTH} autoComplete="nickname" onChange={(e) => setName(e.target.value)} />
      </label>
      {saved && savedCode && (
        <div className="menu-buttons">
          <button disabled={!named} onClick={() => (saved.role === 'host' ? enter(() => HostSession.reopen(saved.room)) : join(savedCode))}>
            Back to room {savedCode}
          </button>
        </div>
      )}
      <form className="entry" onSubmit={(e) => { e.preventDefault(); join(code); }}>
        <label htmlFor="code"><b>Join a friend’s room</b></label>
        <div className="join">
          <input
            id="code"
            className="code"
            value={code}
            placeholder="Code"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(e) => setCode(readCode(e.target.value))}
          />
          <button className="primary" disabled={!named || !isCode(code)}>Join</button>
        </div>
      </form>
      <div className="menu-buttons">
        <button className={invited ? undefined : 'primary'} disabled={!named} onClick={() => enter(() => HostSession.create(name, deck, hp))}>Create a room</button>
        <button onClick={onBack}>Back</button>
      </div>
      {!named && <p className="hint">Enter a name to play.</p>}
    </main>
  );
}

/** Shows what to pass on when a connection fails. */
function RelayReport() {
  const [relays, setRelays] = useState<Awaited<ReturnType<typeof testRelays>> | null>(null);
  useEffect(() => {
    let shown = true;
    void testRelays().then((r) => shown && setRelays(r));
    return () => { shown = false; };
  }, []);
  if (!relays) return <small>Checking the relay servers.</small>;
  return <small>Relay servers from this device: {relays.map((r) => `${r.name} ${r.works ? 'works' : 'fails'}`).join('; ')}.</small>;
}

function InRoom({ session, onLeave, onFailed }: { session: Session; onLeave: () => void; onFailed: (why: Failure) => void }) {
  const { status, failure, view } = useSyncExternalStore(session.subscribe, session.getSnapshot);
  useAwake();

  const failed = useRef(onFailed);
  failed.current = onFailed;
  useEffect(() => {
    if (status === 'failed') failed.current(failure!);
  }, [status, failure]);

  if (!view) {
    return (
      <main className="menu online">
        <h1>Joining</h1>
        <p className="hint" role="status">Looking for the room. This can take a few seconds.</p>
        <div className="menu-buttons"><button onClick={onLeave}>Cancel</button></div>
      </main>
    );
  }
  const hosting = session.role === 'host';
  const host = view.seats.find((x) => x.kind === 'host')!.name;
  return (
    <>
      {/* A host only needs the wider internet for people still to join. */}
      {status === 'lost' && !(hosting && view.game) && (
        <div className="update" role="status">
          <div className="notice">{hosting ? 'You’re offline. Reconnecting' : `Lost ${host}. Reconnecting`}</div>
        </div>
      )}
      {view.game ? (
        <Match
          key={view.round}
          s={view.game}
          onAct={session.act}
          onRematch={() => hosting && session.room.rematch()}
          onLeave={onLeave}
          online={{ seats: view.seats, hosting, onLobby: () => hosting && session.room.toLobby() }}
        />
      ) : <Lobby session={session} status={status} view={view} host={host} onLeave={onLeave} />}
    </>
  );
}

function Lobby({ session, status, view, host, onLeave }: {
  session: Session; status: Snapshot['status']; view: NonNullable<Snapshot['view']>; host: string; onLeave: () => void;
}) {
  const hosting = session.role === 'host';
  const people = view.seats.filter((x) => x.kind !== 'bot').length;
  const bots = view.seats.length - people;
  const mine = view.seats[0]!.deck;

  function pick(deck: DeckChoice) {
    saveDecks({ ...loadDecks(), mine: deck });
    session.setDeck(deck);
  }

  return (
    <main className="menu online">
      <div className="room-code">
        <span>Room code</span>
        <strong>{view.code}</strong>
        {status === 'connecting' ? <span role="status">Opening the room</span> : <Share code={view.code} />}
      </div>
      <ul className="seats">
        {(view.teams ? [0, 2, 1, 3] : view.seats.map((_, i) => i)).map((i) => ({ seat: view.seats[i]!, i })).map(({ seat, i }) => (
          <li key={i}>
            {view.teams && i < 2 && <h2>{i ? 'Opponents' : 'Your team'}</h2>}
            <div>
              <b>{seat.kind === 'bot' ? 'Open seat' : i === 0 ? `${seat.name} (you)` : seat.name}</b>
              <small>{seatNote(seat)}</small>
            </div>
            {hosting && seat.kind === 'bot' ? (
              <select aria-label={`Bot deck, seat ${i + 1}`} value={seat.deck} onChange={(e) => session.room.setDeck(i, e.target.value as DeckChoice)}>
                <option value="random">Random</option>
                {ELEMENTS.map((e) => <option key={e} value={e}>{ELEMENT_NAMES[e]}</option>)}
              </select>
            ) : <span>{deckName(seat.deck)}</span>}
            {hosting && view.teams && i % 2 === 1 && <button onClick={() => session.room.setPartner(i)}>Make partner</button>}
          </li>
        ))}
      </ul>
      <div className="entry">
        <b id="my-deck">Your deck</b>
        <div className="chips" role="group" aria-labelledby="my-deck">
          {([...ELEMENTS, 'random'] as const).map((d) => (
            <button key={d} aria-pressed={mine === d} onClick={() => pick(d)}>{deckName(d)}</button>
          ))}
        </div>
      </div>
      {hosting && (
        <div className="table-setup">
          <span id="size">Players</span>
          <div className="size-hp">
            <div className="chips" role="group" aria-labelledby="size">
              {TABLES.map(({ label, players, teams }) => (
                <button key={label} disabled={players < people} aria-pressed={view.seats.length === players && view.teams === teams} onClick={() => session.room.setSize(players, teams)}>{label}</button>
              ))}
            </div>
            <HpInput value={view.hp} onChange={(n) => { saveDecks({ ...loadDecks(), hp: n }); session.room.setHp(n); }} />
          </div>
        </div>
      )}
      <div className="menu-buttons">
        {hosting ? (
          <button className="primary" onClick={() => session.room.start()}>
            {bots ? `Start with ${bots} bot${bots > 1 ? 's' : ''}` : 'Start match'}
          </button>
        ) : <p className="hint" role="status">{view.hp} Hit Points each{view.teams ? ', 2v2' : ''}. Waiting for {host} to start.</p>}
        <button onClick={onLeave}>{hosting ? 'Close room' : 'Leave'}</button>
      </div>
    </main>
  );
}

const deckName = (d: DeckChoice) => (d === 'random' ? 'Random' : ELEMENT_NAMES[d]);

function seatNote(seat: SeatView): string {
  if (seat.kind === 'bot') return 'A bot plays if nobody joins';
  if (seat.away) return 'Reconnecting';
  return seat.kind === 'host' ? 'Host' : 'Ready';
}

function Share({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const url = `${location.origin}${location.pathname}#${code}`;
  useEffect(() => {
    // Android's share screen shows the icon Chrome remembers for the shared address. For one it has never
    // been to, it takes the icon of any site on the same host, such as another app on github.io. So go there.
    const before = location.href;
    if (before === url) return;
    history.replaceState(null, '', url);
    const back = () => location.href === url && history.replaceState(null, '', before);
    const timer = setTimeout(back, 1500);
    return () => {
      clearTimeout(timer);
      back();
    };
  }, [url]);
  async function share() {
    try {
      if (navigator.share) return await navigator.share({ title: 'Runic', text: `Join my Runic match. Room code: ${code}`, url });
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Closed the share sheet, or sharing isn't allowed. The code is on screen either way.
    }
  }
  return <button onClick={() => void share()}>{copied ? 'Link copied' : 'Invite'}</button>;
}

/** Keeps the screen on, since a sleeping phone drops out of the room. */
function useAwake() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let done = false;
    const ask = async () => {
      if (document.hidden) return;
      const got = await navigator.wakeLock?.request('screen').catch(() => null);
      if (done) void got?.release();
      else lock = got ?? null;
    };
    void ask();
    // The browser lets go of it whenever the app is hidden.
    document.addEventListener('visibilitychange', ask);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release();
    };
  }, []);
}
