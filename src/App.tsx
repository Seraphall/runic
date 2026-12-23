import { useEffect, useState } from 'react';
import type { Element } from './game/cards';
import { botNames, dealDecks } from './game/deal';
import { createGame, type GameState } from './game/engine';
import { isCode, readCode } from './net/session';
import { loadMatch, saveMatch, type Decks } from './save';
import { BotMatch } from './ui/BotMatch';
import { Menu } from './ui/Menu';
import { Online } from './ui/Online';

/** An invitation link ends in #CODE. */
function invitedTo(): string | null {
  const code = readCode(location.hash);
  return isCode(code) ? code : null;
}

export function App() {
  const [match, setMatch] = useState<GameState | null>(null);
  const [round, setRound] = useState(0);
  /** null: not online. Otherwise the code to start with, which may be empty. */
  const [online, setOnline] = useState<string | null>(invitedTo);

  useEffect(() => {
    // Opening a link while the app is already running.
    const onHash = () => {
      const code = invitedTo();
      if (code) setOnline((now) => now ?? code);
    };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  function start([mine, ...bots]: Element[]) {
    const names = bots.length > 1 ? botNames(bots) : ['Bot'];
    const seats = [{ name: 'You', element: mine! }, ...bots.map((element, i) => ({ name: names[i]!, element }))];
    open(createGame(seats, Math.floor(Math.random() * 2 ** 31)));
  }

  function open(s: GameState) {
    setMatch(s);
    setRound((n) => n + 1);
  }

  const startWith = ({ mine, players, bots }: Decks) => start(dealDecks([mine, ...bots.slice(0, players - 1)]));

  if (match) {
    return (
      <BotMatch
        key={round}
        initial={match}
        onChange={(s) => saveMatch(s.phase === 'over' ? null : s)}
        onRematch={() => start(match.players.map((p) => p.element))}
        onLeave={() => setMatch(null)}
      />
    );
  }
  if (online !== null) {
    return (
      <Online
        invited={online}
        onBack={() => {
          history.replaceState(null, '', location.pathname + location.search);
          setOnline(null);
        }}
      />
    );
  }
  return <Menu saved={loadMatch()} onStart={startWith} onContinue={open} onOnline={() => setOnline('')} />;
}
