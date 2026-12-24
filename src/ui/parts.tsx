import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { artUrl, cardBackUrl } from '../art';
import { cardDef, type Element } from '../game/cards';
import type { Tag } from './tags';

export { ELEMENT_NAMES } from '../game/deal';

/** The finished card, trimmed to its frame. */
export function CardFace({ id }: { id: string }) {
  const def = cardDef(id);
  return (
    <div className="face">
      <img src={artUrl(id)} alt={`${def.name}, level ${def.level}. ${def.text.join('. ')}`} />
      {def.playtest && (
        <div className={`playtest ${def.ticks === undefined ? '' : 'above-icon'}`} aria-hidden="true">
          {def.text.map((line) => <span key={line}>{line}</span>)}
        </div>
      )}
    </div>
  );
}

/** The back every card shares, for cards that are face down or hidden. */
export const CardBack = ({ className = '' }: { className?: string }) => (
  <span className={`back ${className}`} style={{ '--art': `url("${cardBackUrl}")` } as CSSProperties} aria-hidden="true" />
);

export const Tags = ({ tags }: { tags: Tag[] }) => (
  <span className="tags">{tags.map((t) => <b key={t.text} className={`tag ${t.kind}`}>{t.text}</b>)}</span>
);

/** Only the painting from a card. */
export function Painting({ id, children, className = '' }: { id: string; children?: ReactNode; className?: string }) {
  return (
    <span className={`painting ${className}`} style={{ '--art': `url("${artUrl(id)}")` } as CSSProperties}>
      {children}
    </span>
  );
}

export function Pips({ level, element }: { level: number; element: Element }) {
  return (
    <span className="pips" data-element={element} aria-label={`Level ${level}`}>
      {Array.from({ length: level }, (_, i) => <i key={i} />)}
      {level === 0 && 'Free'}
    </span>
  );
}

export const CloseIcon = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" /></svg>
);

export function Sheet({ title, onClose, children }: { title?: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        if (e.target !== ref.current) return; // a sheet opened on top of this one
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="sheet">
        <header>
          <h2>{title}</h2>
          <button className="close" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
