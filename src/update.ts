import { useSyncExternalStore } from 'react';
import { registerSW } from 'virtual:pwa-register';

const CHECK_EVERY = 5 * 60 * 1000;

let ready = false;
const listeners = new Set<() => void>();

function setReady(value: boolean) {
  ready = value;
  listeners.forEach((f) => f());
}

// A new version downloads in the background, then waits until it is let in.
const letIn = registerSW({
  onNeedRefresh: () => setReady(true),
  onRegisteredSW(_url, registration) {
    if (!registration) return;
    // An installed app can stay open for days, so it looks again on return and every few minutes.
    const check = () => {
      if (!document.hidden) registration.update().catch(() => {}); // offline
    };
    setInterval(check, CHECK_EVERY);
    document.addEventListener('visibilitychange', check);
  },
});

function subscribe(f: () => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}

export const useUpdateReady = () => useSyncExternalStore(subscribe, () => ready);

/** Switches to the new version, which reloads the page. */
export const applyUpdate = () => letIn(true);

/** Hides the notice. The new version still takes over once the app is fully closed. */
export const dismissUpdate = () => setReady(false);
