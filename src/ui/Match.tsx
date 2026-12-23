import { useEffect, useMemo, useState } from 'react';
import { cardDef, choices, type Op } from '../game/cards';
import {
  cannotBlock, canCycle, canTap, castLevel, checkCast, freeTap, HAND_LIMIT, MAX_RUNE_LEVEL, pickable, RUNE_SLOTS, stacks,
  type Action, type Card, type Constant, type GameState, type LogEntry,
} from '../game/engine';
import type { SeatView } from '../net/room';
import { Rules } from './Menu';
import { CardFace, ELEMENT_NAMES, Painting, Pips, Sheet } from './parts';

/** The person on this device always has seat 0, online too (see game/view.ts). */
const ME = 0;
/** How long an opponent's card is shown, in milliseconds. Quicker with several opponents. */
const CARD_SHOWN = { duel: 1700, crowd: 1300 };

/** What differs when other people are playing. */
export interface OnlineMatch {
  seats: SeatView[];
  hosting: boolean;
  /** Back to the room's lobby, for everyone. Host only. */
  onLobby: () => void;
}

interface Props {
  s: GameState;
  onAct: (a: Action) => void;
  /** An opponent's card is on show, so bots should hold on. */
  onShowing?: (showing: boolean) => void;
  onRematch: () => void;
  onLeave: () => void;
  online?: OnlineMatch;
}

type Open =
  | { kind: 'card'; uid: number }
  | { kind: 'constant'; uid: number }
  | { kind: 'discard'; seat: number }
  | { kind: 'player'; seat: number }
  | { kind: 'log' | 'menu' | 'rules' };

function say(s: GameState, text: string): string {
  return text.replace(/\{(\d+)\}('s)?/g, (_, n: string, owns: string | undefined, at: number) =>
    Number(n) === ME ? (owns ? 'your' : at ? 'you' : 'You') : `${s.players[Number(n)]!.name}${owns ?? ''}`);
}

export function Match({ s, onAct, onShowing, onRematch, onLeave, online }: Props) {
  /** The position last shown, to tell what a new one brings. */
  const [shown, setShown] = useState(s);
  const [open, setOpen] = useState<Open | null>(null);
  const [chosen, setChosen] = useState<number[]>([]);
  const [tapping, setTapping] = useState(false);
  const [spotlight, setSpotlight] = useState<LogEntry | null>(null);
  /** Kept between casts, since a player usually stays on the same opponent. */
  const [lastFoe, setLastFoe] = useState<number | null>(null);
  const [watching, setWatching] = useState(false);
  /** Log entries from the latest action, for floating numbers. */
  const [fresh, setFresh] = useState<LogEntry[]>([]);

  if (s !== shown) {
    const news = s.log!.filter((e) => e.n >= shown.logCount);
    setShown(s);
    setFresh(news);
    setChosen([]);
    setTapping(false);
    const cast = news.findLast((e) => e.kind === 'cast' && e.seat !== ME);
    if (cast) {
      setOpen(null);
      setSpotlight(cast);
    }
  }
  const mine = onAct;

  const cardShown = CARD_SHOWN[s.players.length > 2 ? 'crowd' : 'duel'];
  useEffect(() => {
    onShowing?.(!!spotlight);
    if (!spotlight) return;
    const t = setTimeout(() => setSpotlight(null), cardShown);
    return () => clearTimeout(t);
  }, [spotlight, cardShown, onShowing]);

  const me = s.players[ME]!;
  const foes = s.players.flatMap((_, i) => (i === ME ? [] : [i]));
  const crowd = foes.length > 1;
  /** One bot and nobody else, which needs no name. */
  const justBot = !crowd && !online;
  const nameOf = (seat: number, start = false) => (seat === ME ? (start ? 'You' : 'you') : justBot ? (start ? 'The bot' : 'the bot') : s.players[seat]!.name);
  const away = (seat: number) => {
    const gone = online?.seats[seat]?.away;
    return gone === 'bot' ? 'Left, bot playing' : gone ? 'Reconnecting' : null;
  };
  const myMove = s.actor === ME && s.phase !== 'over' && !spotlight;
  const selecting = myMove && (s.phase === 'mulligan' || s.phase === 'discard');
  const excess = me.hand.length - HAND_LIMIT;

  const toggle = (uid: number, max = Infinity) =>
    setChosen((list) => (list.includes(uid) ? list.filter((u) => u !== uid) : list.length < max ? [...list, uid] : list));

  function tapCard(uid: number) {
    if (selecting) toggle(uid, s.phase === 'discard' ? excess : Infinity);
    else setOpen({ kind: 'card', uid });
  }

  const float = (seat: number) => {
    const change = fresh.reduce((sum, e) =>
      e.seat !== seat ? sum : e.kind === 'damage' ? sum - e.amount! : e.kind === 'heal' ? sum + e.amount! : sum, 0);
    return change ? <b key={s.logCount} className={change < 0 ? 'float hurt' : 'float'}>{change > 0 ? `+${change}` : `−${-change}`}</b> : null;
  };

  const player = (seat: number) => {
    const p = s.players[seat]!;
    const own = seat === ME;
    const placing = own && myMove && s.phase === 'rune';
    return (
      <section className={`player${s.turn === seat && s.turnCount ? ' active' : ''}`} aria-label={own ? 'You' : p.name}>
        <div className="hp" aria-label={`${p.hp} Hit Points`}>
          {Math.max(0, p.hp)}
          {float(seat)}
        </div>
        <div className="who">
          <b>{own ? 'You' : p.name}</b> {ELEMENT_NAMES[p.element]}
          <small>
            {!own && `${p.hand.length} in hand, `}{p.deck.length} in deck
            {cannotBlock(s, seat) && ', can’t block'}
          </small>
          {away(seat) && <small className="away">{away(seat)}</small>}
        </div>
        <button className="pile" onClick={() => setOpen({ kind: 'discard', seat })}>
          {p.discard.length}<small>discard</small>
        </button>
        <div className="runes">
          {Array.from({ length: RUNE_SLOTS }, (_, i) => {
            const rune = p.runes[i];
            const canPlace = placing && (rune ? rune.level < MAX_RUNE_LEVEL : i === p.runes.length);
            const canUse = own && tapping && rune && !rune.depleted;
            const label = rune ? `Level ${rune.level} Rune, ${rune.depleted ? 'depleted' : 'ready'}` : 'Empty Rune Slot';
            return (
              <button
                key={i}
                className={`rune${rune ? '' : ' empty'}${rune?.depleted ? ' depleted' : ''}${canPlace || canUse ? ' choose' : ''}`}
                data-element={p.element}
                disabled={!canPlace && !canUse}
                aria-label={canPlace ? (rune ? `Raise to level ${rune.level + 1}` : 'Place a new Rune') : label}
                onClick={() => mine(canPlace ? { type: 'rune', slot: i } : { type: 'tap', rune: i })}
              >
                {rune ? rune.level : canPlace ? '+' : ''}
              </button>
            );
          })}
        </div>
      </section>
    );
  };

  /** One of several opponents, narrow enough for three across a phone. */
  const rival = (seat: number) => {
    const p = s.players[seat]!;
    return (
      <section
        key={seat}
        className={`rival${s.turn === seat && s.turnCount ? ' active' : ''}${p.out ? ' out' : ''}`}
        data-element={p.element}
        aria-label={p.name}
      >
        <button className="rival-head" onClick={() => setOpen({ kind: 'player', seat })} aria-label={`${p.name}: ${p.out ? 'out' : `${p.hp} Hit Points`}. Open details`}>
          <b>{p.name}</b>
          <span className="rival-hp">{p.out ? 'Out' : p.hp}{float(seat)}</span>
          <small className={away(seat) ? 'away' : undefined}>{away(seat) ?? `${p.hand.length} in hand`}</small>
          <span className="gems" aria-hidden="true">
            {Array.from({ length: RUNE_SLOTS }, (_, i) => {
              const rune = p.runes[i];
              return <i key={i} className={rune ? (rune.depleted ? 'depleted' : '') : 'empty'}>{rune?.level}</i>;
            })}
          </span>
        </button>
        {field(seat)}
      </section>
    );
  };

  const field = (seat: number) => (
    <div className="field">
      {s.constants.filter((c) => c.caster === seat).map((c) => (
        <ConstantTile
          key={c.uid}
          c={c}
          atMe={crowd && c.caster !== ME && c.targets.includes(ME)}
          onClick={() => setOpen({ kind: 'constant', uid: c.uid })}
        />
      ))}
    </div>
  );

  const prompt = (() => {
    if (s.phase === 'over') return null;
    const theirs = s.actor === ME ? spotlight?.seat ?? foes[0]! : s.actor;
    if (!myMove) return `${me.out ? 'You are out. ' : ''}${nameOf(theirs, true)} is ${s.phase === 'mulligan' || s.phase === 'first' ? 'getting ready' : 'playing'}`;
    switch (s.phase) {
      case 'first': return 'You won the toss. Who goes first?';
      case 'mulligan': return 'Tap any cards you want to replace';
      case 'rune': return me.runes.length ? 'Place a Rune in a slot or on another Rune' : 'Place your first Rune';
      case 'discard': return `Choose ${excess} to discard`;
      case 'play': return tapping ? 'Which Rune will you use up?' : 'Your turn';
      default: return null;
    }
  })();

  const lastCast = s.log?.findLast((e) => e.kind === 'cast')?.card;
  const recent = (s.log ?? []).filter((e) => e.kind !== 'turn').slice(-4);

  return (
    <main className="match">
      {crowd ? (
        <div className="rivals">{foes.map(rival)}</div>
      ) : (
        <div className="side foe" data-element={s.players[foes[0]!]!.element}>
          {player(foes[0]!)}
          {field(foes[0]!)}
        </div>
      )}

      <button className="story" onClick={() => setOpen({ kind: 'log' })} aria-label="Open the match log">
        {lastCast && <CardFace id={lastCast} />}
        <div>{recent.map((e) => <span key={e.n} className={e.kind}>{say(s, e.text)}</span>)}</div>
      </button>

      <div className="side" data-element={me.element}>
        {field(ME)}
        {player(ME)}
        <p className="prompt" aria-live="polite">{prompt}</p>
        <ul className={`hand${selecting ? ' selecting' : ''}`}>
          {!me.out && me.hand.map((c) => (
            <li key={c.uid}>
              <HandTile
                s={s}
                card={c}
                ready={myMove && s.phase === 'play' && checkCast(s, ME, c.uid).ok}
                chosen={chosen.includes(c.uid)}
                onClick={() => tapCard(c.uid)}
              />
            </li>
          ))}
        </ul>
        <div className="actions">
          <button className="more" aria-label="Menu" onClick={() => setOpen({ kind: 'menu' })}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14" /></svg>
          </button>
          {myMove && s.phase === 'first' ? (
            <>
              <button className="primary" onClick={() => mine({ type: 'first', seat: ME })}>I go first</button>
              <button onClick={() => mine({ type: 'first', seat: foes[0]! })}>{crowd ? 'I go last' : justBot ? 'Bot goes first' : `${nameOf(foes[0]!)} goes first`}</button>
            </>
          ) : selecting ? (
            <button
              className="primary"
              disabled={s.phase === 'discard' && chosen.length !== excess}
              onClick={() => mine({ type: s.phase as 'mulligan' | 'discard', cards: chosen })}
            >
              {s.phase === 'discard' ? 'Discard' : chosen.length ? `Replace ${chosen.length}` : 'Keep this hand'}
            </button>
          ) : (
            <>
              <button disabled={!myMove || !canTap(s, ME)} aria-pressed={tapping} onClick={() => (freeTap(s, ME) ? mine({ type: 'tap', rune: null }) : setTapping(!tapping))}>
                {tapping ? 'Cancel' : myMove && !s.tapped && freeTap(s, ME) ? 'Free Rune Tap' : 'Rune Tap'}
              </button>
              <button className="primary" disabled={!myMove || s.phase !== 'play'} onClick={() => mine({ type: 'end' })}>
                End turn
              </button>
            </>
          )}
        </div>
      </div>

      {spotlight && (
        <button className="spotlight" onClick={() => setSpotlight(null)} aria-label={`${say(s, spotlight.text)}. Tap to continue`}>
          <div>
            {crowd && <b>{say(s, spotlight.text)}</b>}
            <CardFace id={spotlight.card!} />
          </div>
        </button>
      )}

      {open?.kind === 'card' && me.hand.some((c) => c.uid === open.uid) && (
        <CastSheet
          s={s}
          card={me.hand.find((c) => c.uid === open.uid)!}
          canAct={myMove}
          lastFoe={lastFoe}
          onAct={(a) => {
            if (a.type === 'cast') setLastFoe(a.targets.find((t) => t !== ME) ?? lastFoe);
            setOpen(null);
            mine(a);
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === 'constant' && s.constants.some((c) => c.uid === open.uid) && (
        <ConstantSheet s={s} c={s.constants.find((c) => c.uid === open.uid)!} onClose={() => setOpen(null)} />
      )}
      {open?.kind === 'discard' && (
        <Sheet title={open.seat === ME ? 'Your discard' : `${s.players[open.seat]!.name}'s discard`} onClose={() => setOpen(null)}>
          {s.players[open.seat]!.discard.length ? (
            <ul className="card-list">
              {s.players[open.seat]!.discard.slice().reverse().map((c) => <li key={c.uid}><CardFace id={c.id} /></li>)}
            </ul>
          ) : <p>Nothing here yet.</p>}
        </Sheet>
      )}
      {open?.kind === 'player' && (
        <Sheet title={s.players[open.seat]!.name} onClose={() => setOpen(null)}>
          <ul className="facts">
            <li>{s.players[open.seat]!.out ? 'Out of the match' : `${s.players[open.seat]!.hp} Hit Points`}</li>
            <li>{s.players[open.seat]!.hand.length} cards in hand, {s.players[open.seat]!.deck.length} in deck</li>
            <li>
              {s.players[open.seat]!.runes.length
                ? `Runes: ${s.players[open.seat]!.runes.map((r) => `level ${r.level}${r.depleted ? ' (depleted)' : ''}`).join(', ')}`
                : 'No Runes yet'}
            </li>
            {cannotBlock(s, open.seat) && <li>Can’t block</li>}
          </ul>
          {s.constants.some((c) => c.caster === open.seat) && (
            <>
              <h3>Constants</h3>
              <div className="field">
                {s.constants.filter((c) => c.caster === open.seat).map((c) => (
                  <ConstantTile key={c.uid} c={c} onClick={() => setOpen({ kind: 'constant', uid: c.uid })} />
                ))}
              </div>
            </>
          )}
          <div className="menu-buttons">
            <button onClick={() => setOpen({ kind: 'discard', seat: open.seat })}>See discard ({s.players[open.seat]!.discard.length})</button>
          </div>
        </Sheet>
      )}
      {me.out && s.phase !== 'over' && !watching && !spotlight && !open && (
        <Sheet title="You’re out" onClose={() => setWatching(true)}>
          <p>{s.players.filter((p) => !p.out).map((p) => p.name).join(' and ')} are still playing.</p>
          <div className="menu-buttons">
            {online ? (
              <>
                <button className="primary" onClick={() => setWatching(true)}>Watch the rest</button>
                {online.hosting
                  ? <button onClick={online.onLobby}>End this match for everyone</button>
                  : <button onClick={onLeave}>Leave</button>}
              </>
            ) : (
              <>
                <button className="primary" onClick={onRematch}>Play again</button>
                <button onClick={() => setWatching(true)}>Watch the rest</button>
                <button onClick={onLeave}>Change decks</button>
              </>
            )}
          </div>
        </Sheet>
      )}
      {open?.kind === 'log' && (
        <Sheet title="Match log" onClose={() => setOpen(null)}>
          <ol className="log">
            {(s.log ?? []).slice().reverse().map((e) => <li key={e.n} className={e.kind}>{say(s, e.text)}</li>)}
          </ol>
        </Sheet>
      )}
      {open?.kind === 'rules' && <Rules onClose={() => setOpen(null)} />}
      {open?.kind === 'menu' && (
        <Sheet title="Match" onClose={() => setOpen(null)}>
          <div className="menu-buttons">
            <button onClick={() => setOpen({ kind: 'log' })}>Match log</button>
            <button onClick={() => setOpen({ kind: 'rules' })}>How to play</button>
            {online?.hosting && <button onClick={online.onLobby}>End this match for everyone</button>}
            <button onClick={onLeave}>
              {!online ? 'Leave, and continue later' : online.hosting ? 'Leave, and pause for everyone' : 'Leave, and let a bot play'}
            </button>
          </div>
        </Sheet>
      )}

      {myMove && s.phase === 'recover' && (
        <RecoverSheet s={s} chosen={chosen} toggle={toggle} onDone={() => mine({ type: 'recover', cards: chosen })} />
      )}
      {s.phase === 'over' && !open && !spotlight && (
        <Sheet title={typeof s.winner === 'number' ? `${nameOf(s.winner, true)} won` : 'A draw'} onClose={() => setOpen({ kind: 'log' })}>
          <p>After {s.turnCount} turns: {s.players.map((p, i) => `${nameOf(i)} on ${Math.max(0, p.hp)}`).join(', ')}.</p>
          <div className="menu-buttons">
            {online && !online.hosting ? (
              <>
                <p>Waiting for {online.seats.find((x) => x.kind === 'host')!.name} to start another.</p>
                <button onClick={onLeave}>Leave</button>
              </>
            ) : (
              <>
                <button className="primary" onClick={onRematch}>Play again</button>
                <button onClick={online ? online.onLobby : onLeave}>Change decks</button>
              </>
            )}
          </div>
        </Sheet>
      )}
    </main>
  );
}

function HandTile({ s, card, ready, chosen, onClick }: {
  s: GameState; card: Card; ready: boolean; chosen: boolean; onClick: () => void;
}) {
  const def = cardDef(card.id);
  const stacked = !card.free && stacks(s, ME, card.id);
  return (
    <button className={`tile${ready ? ' ready' : ''}`} aria-pressed={chosen} onClick={onClick}>
      <Painting id={card.id}>
        {stacked && <em>Stacks</em>}
        <Pips level={castLevel(s, ME, card)} element={def.element} />
      </Painting>
      <span className="plate">{def.name}</span>
    </button>
  );
}

function constantStatus(c: Constant): string {
  const def = cardDef(c.id);
  if (c.flipped) return 'Flipped';
  if (def.shield) return `${def.shield.kind === 'block' ? 'Block' : 'Reflect'} ${c.shield}`;
  return '';
}

function ConstantTile({ c, onClick, pressed, atMe }: {
  c: Constant; onClick: () => void; pressed?: boolean;
  /** Marks an opponent's Constant aimed at the person playing, when it could be aimed at others. */
  atMe?: boolean;
}) {
  const def = cardDef(c.id);
  const status = constantStatus(c);
  return (
    <button className={`constant${c.flipped ? ' flipped' : ''}`} onClick={onClick} aria-pressed={pressed}
      aria-label={`${def.name}${status && `, ${status}`}${c.ticksLeft === null ? '' : `, ${c.ticksLeft} ticks left`}${atMe ? ', aimed at you' : ''}`}>
      <Painting id={c.id} className="square">
        {atMe && <em>You</em>}
        {c.ticksLeft !== null && <i className="ticks">{c.ticksLeft}</i>}
      </Painting>
      <span>{status || def.name}</span>
    </button>
  );
}

function ConstantSheet({ s, c, onClose }: { s: GameState; c: Constant; onClose: () => void }) {
  const def = cardDef(c.id);
  const name = (seat: number) => say(s, `{${seat}}`);
  return (
    <Sheet title={def.name} onClose={onClose}>
      <CardFace id={c.id} />
      <ul className="facts">
        <li>Cast by {c.caster === ME ? 'you' : name(c.caster)}{c.targets.length ? `, targeting ${c.targets.map((t) => (t === ME ? 'you' : name(t))).join(' and ')}` : ''}</li>
        <li>{c.ticksLeft === null ? 'Stays until removed or used up' : `${c.ticksLeft} tick${c.ticksLeft === 1 ? '' : 's'} left`}</li>
        {constantStatus(c) && <li>{c.flipped ? 'Flipped: misses its next tick, then turns face up' : `${constantStatus(c)} left`}</li>}
        {c.mod !== 0 && <li>Changed by {c.mod > 0 ? `+${c.mod}` : c.mod}</li>}
      </ul>
    </Sheet>
  );
}

function effectName(op: Op): string {
  switch (op.op) {
    case 'damage': return `−${op.n}`;
    case 'heal': return `+${op.n}`;
    case 'discardRandom': return `Discard ${op.n}`;
    case 'millBoth': return 'Discard from decks';
    default: return op.op;
  }
}

function CastSheet({ s, card, canAct, lastFoe, onAct, onClose }: {
  s: GameState; card: Card; canAct: boolean; lastFoe: number | null; onAct: (a: Action) => void; onClose: () => void;
}) {
  const def = cardDef(card.id);
  const check = checkCast(s, ME, card.uid);
  const alive = s.players.flatMap((p, i) => (p.out ? [] : [i]));
  const rivals = alive.filter((i) => i !== ME);
  /** With several opponents, the first attack asks who. After that the last one is suggested. */
  const foe = rivals.length === 1 ? rivals[0]! : rivals.find((i) => i === lastFoe) ?? null;
  const [targets, setTargets] = useState<(number | null)[]>(() => def.aims.map((aim) => (aim === 'foe' ? foe : ME)));
  const aimed = targets.every((t) => t !== null);
  const options = useMemo(() => pickable(s, card.id), [s, card.id]);
  const choice = choices(def);
  /** Effects to switch on or off. Declining the Constant is done by choosing none. */
  const toggles = choice.filter((i) => def.play[i]!.op !== def.picks);
  const [skip, setSkip] = useState<number[]>([]);
  /** undefined: not decided yet. null: none. */
  const [pick, setPick] = useState<number | null | undefined>(() => {
    if (def.pickOne) return null;
    if (options.length === 1 && options[0]!.caster !== ME) return options[0]!.uid;
    return choice.length && options.every((c) => c.caster === ME) ? null : undefined;
  });
  const undecided = options.length > 0 && pick === undefined;
  const nothing = choice.length > 0 && !undecided && pick == null && toggles.every((i) => skip.includes(i));
  const [rune, setRune] = useState<number | null>(check.runes[0] ?? null);
  const levels = check.runes.filter((r, i, all) => all.findIndex((x) => s.players[ME]!.runes[x]!.level === s.players[ME]!.runes[r]!.level) === i);
  const inPlay = canAct && s.phase === 'play';
  const verb = { destroy: 'Destroy', bounce: 'Return', flip: 'Flip' }[def.picks ?? 'destroy'];

  return (
    <Sheet title={def.name} onClose={onClose}>
      <CardFace id={card.id} />
      {inPlay && check.ok && (
        <>
          {def.aims.map((_, n) => (
            <div className="row" key={n}>
              <span>{def.aims.length > 1 ? ['Damage', 'Heal'][n] : 'Target'}</span>
              <div className="chips">
                {alive.map((i) => (
                  <button key={i} aria-pressed={targets[n] === i} onClick={() => setTargets(targets.map((t, j) => (j === n ? i : t)))}>
                    {i === ME ? 'You' : s.players[i]!.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {toggles.length > 0 && (
            <div className="row">
              <span>{def.pickOne ? 'Either' : 'Effects'}</span>
              <div className="chips">
                {toggles.map((i) => (
                  <button key={i} aria-pressed={!skip.includes(i)}
                    onClick={() => {
                      if (def.pickOne) {
                        setSkip(toggles.filter((x) => x !== i));
                        setPick(null);
                      } else setSkip(skip.includes(i) ? skip.filter((x) => x !== i) : [...skip, i]);
                    }}>
                    {effectName(def.play[i]!)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {def.picks && (
            <div className="row">
              <span>{def.pickOne ? `Or ${verb.toLowerCase()}` : verb}</span>
              {options.length ? (
                <div className="field">
                  {choice.length > 0 && !def.pickOne && <button className="none" aria-pressed={pick === null} onClick={() => setPick(null)}>None</button>}
                  {options.map((c) => (
                    <div key={c.uid} className="owned">
                      <ConstantTile c={c} pressed={pick === c.uid} onClick={() => {
                        setPick(c.uid);
                        if (def.pickOne) setSkip(toggles);
                      }} />
                      <small>{c.caster === ME ? 'Yours' : s.players[c.caster]!.name}</small>
                    </div>
                  ))}
                </div>
              ) : <span>No Constant to choose</span>}
            </div>
          )}
          {levels.length > 1 && (
            <div className="row">
              <span>Use Rune</span>
              <div className="chips">
                {levels.map((r) => (
                  <button key={r} aria-pressed={rune === r} onClick={() => setRune(r)}>Level {s.players[ME]!.runes[r]!.level}</button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      {inPlay && (
        <div className="commit">
          {!check.ok && <p>{check.why}</p>}
          <button disabled={!canCycle(s, ME)} onClick={() => onAct({ type: 'cycle', card: card.uid })}>
            {s.cycled ? 'Already cycled' : 'Cycle'}
          </button>
          <button
            className="primary"
            disabled={!check.ok || !aimed || undecided || nothing}
            onClick={() => onAct({ type: 'cast', card: card.uid, rune, targets: targets as number[], ...(pick == null ? {} : { pick }), ...(skip.length ? { skip } : {}) })}
          >
            {!check.ok ? 'Cast' : !aimed ? 'Choose a target' : undecided ? 'Choose a Constant' : nothing ? 'Choose an effect' : 'Cast'}
          </button>
        </div>
      )}
    </Sheet>
  );
}

function RecoverSheet({ s, chosen, toggle, onDone }: {
  s: GameState; chosen: number[]; toggle: (uid: number, max: number) => void; onDone: () => void;
}) {
  const { count, exclude } = s.recover!;
  return (
    <Sheet title={`Return ${count} to your hand`} onClose={() => {}}>
      <ul className="card-list">
        {s.players[ME]!.discard.filter((c) => c.uid !== exclude).map((c) => (
          <li key={c.uid}>
            <button className="choice" aria-pressed={chosen.includes(c.uid)} onClick={() => toggle(c.uid, count)}><CardFace id={c.id} /></button>
          </li>
        ))}
      </ul>
      <div className="commit">
        <button className="primary" disabled={chosen.length !== count} onClick={onDone}>Return {chosen.length} of {count}</button>
      </div>
    </Sheet>
  );
}
