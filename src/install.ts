import { useSyncExternalStore } from 'react';

/** Chrome and Edge offer this event; Safari and Firefox don't. */
interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallState = 'installed' | 'ready' | 'manual';

let offer: InstallPrompt | null = null;
let installed =
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());

// Listens from load, because the event can fire before the menu is on screen.
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  offer = e as InstallPrompt;
  changed();
});
addEventListener('appinstalled', () => {
  installed = true;
  offer = null;
  changed();
});

function subscribe(f: () => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}

export const useInstallState = () =>
  useSyncExternalStore<InstallState>(subscribe, () => (installed ? 'installed' : offer ? 'ready' : 'manual'));

export async function install() {
  const current = offer;
  if (!current) return;
  // The browser lets each offer be used once.
  offer = null;
  await current.prompt();
  if ((await current.userChoice).outcome === 'accepted') installed = true;
  changed();
}

export const isApple = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
