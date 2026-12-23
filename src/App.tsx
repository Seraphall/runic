import { useState } from 'react';
import { ELEMENTS, type Element } from './game/cards';
import { createGame, type GameState } from './game/engine';
import { loadMatch, saveMatch, type Decks } from './save';
import { Match } from './ui/Match';
import { Menu } from './ui/Menu';
import { ELEMENT_NAMES } from './ui/parts';

const pickFrom = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;

/** Every seat's deck, the person's first, with random ones settled. With three or more players it avoids repeats where it can. */
function dealDecks({ mine, players, bots }: Decks): Element[] {
  const chosen = [mine, ...bots.slice(0, players - 1)];
  const taken = new Set<string>(chosen);
  return chosen.map((deck) => {
    if (deck !== 'random') return deck;
    const unused = players > 2 ? ELEMENTS.filter((e) => !taken.has(e)) : [];
    const element = pickFrom(unused.length ? unused : ELEMENTS);
    taken.add(element);
    return element;
  });
}

/** "Bot" on its own, otherwise named by deck: "Fire bot", "Fire bot 2". */
function botNames(elements: Element[]): string[] {
  if (elements.length === 1) return ['Bot'];
  return elements.map((e, i) => {
    const nth = elements.slice(0, i + 1).filter((x) => x === e).length;
    return `${ELEMENT_NAMES[e]} bot${nth > 1 ? ` ${nth}` : ''}`;
  });
}

export function App() {
  const [match, setMatch] = useState<GameState | null>(null);
  const [round, setRound] = useState(0);

  function start(mine: Element, bots: Element[]) {
    const names = botNames(bots);
    const seats = [{ name: 'You', element: mine }, ...bots.map((element, i) => ({ name: names[i]!, element }))];
    open(createGame(seats, Math.floor(Math.random() * 2 ** 31)));
  }

  function open(s: GameState) {
    setMatch(s);
    setRound((n) => n + 1);
  }

  if (!match) return <Menu saved={loadMatch()} onStart={(d) => { const [mine, ...bots] = dealDecks(d); start(mine!, bots); }} onContinue={open} />;
  const [me, ...bots] = match.players.map((p) => p.element);
  return (
    <Match
      key={round}
      initial={match}
      onChange={(s) => saveMatch(s.phase === 'over' ? null : s)}
      onRematch={() => start(me!, bots)}
      onLeave={() => setMatch(null)}
    />
  );
}
