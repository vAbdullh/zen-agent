import { useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { NATIVE_EVENTS, type PrefsView } from '@shared/types/ipc';
import { call, subscribe } from '../services/native';

/** Persisted preferences (owned by Rust), kept live across all windows. */
export function usePrefs(): PrefsView | null {
  const [prefs, setPrefs] = useState<PrefsView | null>(null);

  useEffect(() => {
    let active = true;
    call('get_prefs')
      .then((p) => active && setPrefs(p))
      .catch(() => {});
    const unsubscribe = subscribe<PrefsView>(NATIVE_EVENTS.prefsChanged, (e) => setPrefs(e.payload));
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return prefs;
}

/**
 * Reduced motion = user preference, or "system" → Windows' "Animation effects"
 * setting, which WebView2 exposes as `prefers-reduced-motion`.
 */
export function useMotionReduced(prefs: PrefsView | null): boolean {
  const system = useReducedMotion() ?? false;
  if (prefs?.motion === 'reduced') return true;
  if (prefs?.motion === 'full') return false;
  return system;
}

/** Applies `data-theme="light|dark"` to <html>, following Windows when set to system. */
export function useTheme(prefs: PrefsView | null) {
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const pref = prefs?.theme ?? 'system';
      const theme = pref === 'system' ? (media.matches ? 'dark' : 'light') : pref;
      document.documentElement.dataset.theme = theme;
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [prefs?.theme]);
}
