import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { reloadForNewVersion } from './lib/staleBuild';
import './styles/tokens.css';
import './styles/design.css';
import './styles/components.css';

// 1 Dec: Vite reports a screen's helper files that are gone after a new version went live.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadForNewVersion((event as Event & { payload?: unknown }).payload ?? new Error('Unable to preload CSS'))) event.preventDefault();
});

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing from index.html');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
