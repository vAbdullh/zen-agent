import { lazy, Suspense } from 'react';
import { WINDOW } from '@shared/types/ipc';
import CharacterWindow from './windows/CharacterWindow';

// Each native window loads the same bundle and renders by its label.
// Non-character windows are code-split so the companion stays light.
const ChatWindow = lazy(() => import('./windows/ChatWindow'));
const SettingsWindow = lazy(() => import('./windows/SettingsWindow'));
// Tree-shaken out of production builds entirely.
const DevPanel = import.meta.env.DEV ? lazy(() => import('./components/dev-tools/DevPanel')) : null;

export function App({ label }: { label: string }) {
  switch (label) {
    case WINDOW.character:
      return <CharacterWindow />;
    case WINDOW.chat:
      return (
        <Suspense fallback={null}>
          <ChatWindow />
        </Suspense>
      );
    case WINDOW.settings:
      return (
        <Suspense fallback={null}>
          <SettingsWindow />
        </Suspense>
      );
    case WINDOW.dev:
      return DevPanel ? (
        <Suspense fallback={null}>
          <DevPanel />
        </Suspense>
      ) : null;
    default:
      return null;
  }
}
