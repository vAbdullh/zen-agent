import { emitTo } from '@tauri-apps/api/event';
import { useEffect, useRef, useState } from 'react';
import { WINDOW, type MonitorInfo } from '@shared/types/ipc';
import { usePrefs, useTheme } from '../../hooks/usePrefs';
import { call, requestCharacterState, subscribe, UI_EVENTS } from '../../services/native';
import { COMPANION_STATES, EXPRESSIONS, type CompanionSnapshot, type CompanionState } from '../../types/companion';

const TOUR: CompanionState[] = [...COMPANION_STATES];
const TOUR_STEP_MS = 2600;

/**
 * Development-only controls (debug builds only; never in the compact
 * experience). Talks to the character window purely through events.
 */
export default function DevPanel() {
  const prefs = usePrefs();
  useTheme(prefs);
  const [snapshot, setSnapshot] = useState<CompanionSnapshot | null>(null);
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [overlay, setOverlay] = useState(false);
  const [forceInteractive, setForceInteractive] = useState(false);
  const [touring, setTouring] = useState(false);
  const tourIndex = useRef(0);

  const refreshMonitors = () => void call('list_monitors').then(setMonitors).catch(() => {});

  useEffect(() => {
    const off = subscribe<CompanionSnapshot>(UI_EVENTS.stateChanged, (e) => setSnapshot(e.payload));
    void emitTo(WINDOW.character, UI_EVENTS.requestSnapshot);
    refreshMonitors();
    return off;
  }, []);

  useEffect(() => {
    if (!touring) return;
    const step = () => {
      const state = TOUR[tourIndex.current++ % TOUR.length];
      void requestCharacterState({ state, source: 'dev-tour' });
    };
    step();
    const timer = setInterval(step, TOUR_STEP_MS);
    return () => clearInterval(timer);
  }, [touring]);

  // Clean up dev-only overrides when the panel closes.
  useEffect(
    () => () => {
      void emitTo(WINDOW.character, UI_EVENTS.devOverlay, false);
      void call('set_force_interactive', { force: false }).catch(() => {});
    },
    [],
  );

  const locked = snapshot?.expressionLocked ?? false;

  return (
    <div className="page dev">
      <h1>Dev Controls</h1>
      <p className="dev-current">
        State <b>{snapshot?.state ?? '—'}</b> · Expression <b>{snapshot?.expression ?? '—'}</b>
        {locked && <span className="tag">locked</span>}
      </p>

      <section>
        <h2>State</h2>
        <div className="chip-grid">
          {COMPANION_STATES.map((s) => (
            <button
              key={s}
              className={`chip ${snapshot?.state === s ? 'active' : ''}`}
              onClick={() => {
                setTouring(false);
                void requestCharacterState({ state: s, source: 'dev' });
              }}
            >
              {s}
            </button>
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={touring} onChange={(e) => setTouring(e.target.checked)} /> Tour all states (
          {TOUR_STEP_MS / 1000}s each)
        </label>
      </section>

      <section>
        <h2>Expression</h2>
        <div className="chip-grid">
          {EXPRESSIONS.map((x) => (
            <button
              key={x}
              className={`chip ${snapshot?.expression === x ? 'active' : ''}`}
              onClick={() => void requestCharacterState({ expression: x, source: 'dev' })}
            >
              {x}
            </button>
          ))}
          <button className="chip ghost" onClick={() => void requestCharacterState({ expression: null, source: 'dev' })}>
            state default
          </button>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={locked}
            onChange={(e) => void requestCharacterState({ lockExpression: e.target.checked, source: 'dev' })}
          />{' '}
          Lock expression across state changes
        </label>
      </section>

      <section>
        <h2>Windows</h2>
        <div className="chip-grid">
          <button className="chip" onClick={() => void call('set_character_visible', { visible: true })}>show character</button>
          <button className="chip" onClick={() => void call('set_character_visible', { visible: false })}>hide character</button>
          <button className="chip" onClick={() => void call('open_chat')}>open chat</button>
          <button className="chip" onClick={() => void call('request_close_chat')}>close chat</button>
          <button className="chip" onClick={() => void call('toggle_chat')}>toggle chat</button>
          <button className="chip" onClick={() => void call('reset_character_position')}>reset position</button>
          <button className="chip" onClick={() => void call('open_settings')}>settings</button>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={overlay}
            onChange={(e) => {
              setOverlay(e.target.checked);
              void emitTo(WINDOW.character, UI_EVENTS.devOverlay, e.target.checked);
            }}
          />{' '}
          Show click-through hit region
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={forceInteractive}
            onChange={(e) => {
              setForceInteractive(e.target.checked);
              void call('set_force_interactive', { force: e.target.checked });
            }}
          />{' '}
          Disable click-through (whole window interactive)
        </label>
      </section>

      <section>
        <h2>
          Monitors <button className="link" onClick={refreshMonitors}>refresh</button>
        </h2>
        <ul className="monitors">
          {monitors.map((m) => (
            <li key={m.index}>
              <span>
                #{m.index} {m.name ?? 'Display'} · {m.width}×{m.height} @ {Math.round(m.scaleFactor * 100)}%
                {m.isCurrent && <span className="tag">current</span>}
              </span>
              <button
                className="chip"
                onClick={() => void call('move_character_to_monitor', { index: m.index }).then(() => setTimeout(refreshMonitors, 300))}
              >
                move here
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>Motion</h2>
        <div className="chip-grid">
          {(['system', 'reduced', 'full'] as const).map((motion) => (
            <button
              key={motion}
              className={`chip ${prefs?.motion === motion ? 'active' : ''}`}
              onClick={() => void call('update_prefs', { patch: { motion } })}
            >
              {motion}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
