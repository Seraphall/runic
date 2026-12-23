import { useState } from 'react';
import { ELEMENTS } from './game/cards';
import { createGame, type GameState } from './game/engine';
import { loadMatch, saveMatch, type Decks } from './save';
import { Match } from './ui/Match';
import { Menu } from './ui/Menu';

export function App() {
  const [match, setMatch] = useState<GameState | null>(null);
  const [round, setRound] = useState(0);

  function start({ mine, theirs }: Decks) {
    const element = theirs === 'random' ? ELEMENTS[Math.floor(Math.random() * ELEMENTS.length)]! : theirs;
    open(createGame([{ name: 'You', element: mine }, { name: 'Bot', element }], Math.floor(Math.random() * 2 ** 31)));
  }

  function open(s: GameState) {
    setMatch(s);
    setRound((n) => n + 1);
  }

  if (!match) return <Menu saved={loadMatch()} onStart={start} onContinue={open} />;
  const [me, foe] = match.players;
  return (
    <Match
      key={round}
      initial={match}
      onChange={(s) => saveMatch(s.phase === 'over' ? null : s)}
      onRematch={() => start({ mine: me!.element, theirs: foe!.element })}
      onLeave={() => setMatch(null)}
    />
  );
}
