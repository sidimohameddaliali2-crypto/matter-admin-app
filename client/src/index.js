import React from 'react';
import { installActivityCapture } from './utils/activityCapture';
import ReactDOM from 'react-dom/client';
import './index.css';
import EntryApp, { isPublicPath } from './EntryApp';

if (!isPublicPath(window.location.pathname)) installActivityCapture();

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <EntryApp />
  </React.StrictMode>
);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js')
      .then(registration => {
        console.log('Service Worker registered successfully:', registration.scope);

        navigator.serviceWorker.addEventListener('controllerchange', () => {
          window.location.reload();
        });

        const activateUpdate = () => {
          if (registration.waiting) {
            registration.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
        };

        setInterval(() => {
          registration.update();
        }, 60000);

        registration.addEventListener('updatefound', () => {
          const newWorker = registration.installing;
          if (!newWorker) return;
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              activateUpdate();
            }
          });
        });

        if (registration.waiting) {
          activateUpdate();
        }
      })
      .catch(error => {
        console.error('Service Worker registration failed:', error);
      });
  });
}
