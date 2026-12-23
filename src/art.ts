export interface CardArt {
  /** Path inside art/cards without the extension, e.g. "fire/ember". */
  id: string;
  url: string;
}

export function toCardArt(files: Record<string, string>): CardArt[] {
  return Object.entries(files)
    .map(([path, url]) => ({
      id: path.replace(/^\/art\/cards\//, '').replace(/\.[^.]+$/, ''),
      url,
    }))
    .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
}

/** Every image in art/cards, picked up at build time. */
export const cardArt = toCardArt(
  import.meta.glob<string>('/art/cards/**/*.{png,jpg,jpeg,webp,avif,svg,PNG,JPG,JPEG,WEBP}', {
    eager: true,
    query: '?url',
    import: 'default',
  }),
);
