import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

const SW_DEV_CLEARED_KEY = 'maktabada_sw_dev_cleared';

if (import.meta.env.DEV) {
  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    void navigator.serviceWorker
      .getRegistrations()
      .then(async (registrations) => {
        if (registrations.length === 0) return;
        await Promise.all(registrations.map((reg) => reg.unregister()));
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((key) => caches.delete(key)));
        }
        if (hadController && !sessionStorage.getItem(SW_DEV_CLEARED_KEY)) {
          sessionStorage.setItem(SW_DEV_CLEARED_KEY, '1');
          window.location.reload();
        }
      })
      .catch(() => undefined);
  }
} else {
  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || refreshing || navigator.onLine === false) return;
      refreshing = true;
      window.location.reload();
    });
  }

  registerSW({
    immediate: true,
    onOfflineReady() {
      try {
        window.dispatchEvent(new CustomEvent('maktabada-offline-ready'));
      } catch {
        // Ignore custom event errors
      }
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      const checkUpdate = () => {
        if (document.visibilityState === 'visible' && navigator.onLine !== false) {
          void registration.update().catch(() => undefined);
        }
      };
      document.addEventListener('visibilitychange', checkUpdate);
      window.addEventListener('online', checkUpdate);
      window.setInterval(checkUpdate, 5 * 60 * 1000);
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
