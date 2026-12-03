/** Minimal shape of the non-standard install prompt event. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

/** Registers the service worker and shows an "Install app" button when the browser offers one. */
export function initPwa(installButton: HTMLButtonElement): void {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // Installability is a nicety; the app works the same without a worker.
      });
    });
  }

  let deferred: InstallPromptEvent | null = null;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    installButton.classList.remove('hidden');
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installButton.classList.add('hidden');
  });
  installButton.addEventListener('click', () => {
    void deferred?.prompt();
  });
}
