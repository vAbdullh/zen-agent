import React from 'react';
import ReactDOM from 'react-dom/client';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { App } from './App';
import './styles/base.css';
import './styles/character.css';
import './styles/chat.css';
import './styles/pages.css';

const label = getCurrentWindow().label;
document.documentElement.dataset.window = label;

// No browser context menu, except on editable fields (copy/paste).
document.addEventListener('contextmenu', (e) => {
  const target = e.target as HTMLElement | null;
  if (!target?.closest('textarea, input, [contenteditable="true"]')) e.preventDefault();
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App label={label} />
  </React.StrictMode>,
);
