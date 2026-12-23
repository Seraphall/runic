import { useEffect, useRef, useState } from 'react';
import { chooseAction } from '../game/bot';
import { apply, type GameState } from '../game/engine';
import { Match } from './Match';

/** Milliseconds between bot actions. Quicker with several bots. */
const PAUSE = { duel: 700, crowd: 450 };

/** A match on this device: one person, and bots in every other seat. */
export function BotMatch({ initial, onChange, onRematch, onLeave }: {
  initial: GameState;
  onChange: (s: GameState) => void;
  onRematch: () => void;
  onLeave: () => void;
}) {
  const [s, setState] = useState(initial);
  const [showing, setShowing] = useState(false);

  const save = useRef(onChange);
  save.current = onChange;
  useEffect(() => save.current(s), [s]);

  useEffect(() => {
    if (s.phase === 'over' || s.actor === 0 || showing) return;
    const pause = PAUSE[s.players.length > 2 ? 'crowd' : 'duel'];
    const t = setTimeout(() => setState(apply(s, s.actor, chooseAction(s))), pause);
    return () => clearTimeout(t);
  }, [s, showing]);

  return <Match s={s} onAct={(a) => setState(apply(s, 0, a))} onShowing={setShowing} onRematch={onRematch} onLeave={onLeave} />;
}
