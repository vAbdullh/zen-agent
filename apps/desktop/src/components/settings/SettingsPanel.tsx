import { useState } from 'react';
import type { FaceContrast, MotionPref, PrefsView, ThemePref } from '@shared/types/ipc';
import { call } from '../../services/native';

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          className={value === o.value ? 'active' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={checked} aria-label={label} className={`toggle ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}>
      <span className="toggle-knob" />
    </button>
  );
}

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="settings-row">
      <div>
        <div className="settings-row-title">{title}</div>
        {hint && <div className="settings-row-hint">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

export function SettingsPanel({ prefs }: { prefs: PrefsView }) {
  const [error, setError] = useState<string | null>(null);

  const run = (p: Promise<unknown>) => {
    setError(null);
    p.catch((e) => setError(String(e)));
  };

  return (
    <div className="settings">
      <h1>Settings</h1>

      <section>
        <h2>Appearance</h2>
        <Row title="Theme" hint="Chat and settings windows">
          <Segmented<ThemePref>
            label="Theme"
            value={prefs.theme}
            onChange={(theme) => run(call('update_prefs', { patch: { theme } }))}
            options={[
              { value: 'system', label: 'System' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </Row>
        <Row title="Motion" hint="System follows Windows “Animation effects”">
          <Segmented<MotionPref>
            label="Motion"
            value={prefs.motion}
            onChange={(motion) => run(call('update_prefs', { patch: { motion } }))}
            options={[
              { value: 'system', label: 'System' },
              { value: 'reduced', label: 'Reduced' },
              { value: 'full', label: 'Full' },
            ]}
          />
        </Row>
      </section>

      <section>
        <h2>Character</h2>
        <Row title="Face contrast" hint="Auto brightens the face slightly over dark apps">
          <Segmented<FaceContrast>
            label="Face contrast"
            value={prefs.faceContrast}
            onChange={(faceContrast) => run(call('update_prefs', { patch: { faceContrast } }))}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'dark', label: 'Dark' },
              { value: 'light', label: 'Light' },
            ]}
          />
        </Row>
        <Row title="Show character" hint="Also available from the tray icon">
          <Toggle
            label="Show character"
            checked={prefs.characterVisible}
            onChange={(visible) => run(call('set_character_visible', { visible }))}
          />
        </Row>
        <Row title="Position" hint="Move ZEN back to the bottom-right corner">
          <button className="button" onClick={() => run(call('reset_character_position'))}>
            Reset
          </button>
        </Row>
      </section>

      <section>
        <h2>Startup</h2>
        <Row title="Launch at Windows sign-in" hint="Runs in your user session, not as a service">
          <Toggle label="Launch at sign-in" checked={prefs.autostart} onChange={(enabled) => run(call('set_autostart', { enabled }))} />
        </Row>
      </section>

      <section>
        <h2>Shortcuts</h2>
        <ul className="shortcuts">
          <li><kbd>Ctrl</kbd> + <kbd>Space</kbd> Toggle chat</li>
          <li><kbd>Double-click</kbd> ZEN to open chat</li>
          <li><kbd>Esc</kbd> Close chat</li>
          <li><kbd>Right-click</kbd> ZEN for the menu</li>
        </ul>
      </section>

      {error && <div className="settings-error">{error}</div>}

      <footer className="settings-footer">
        <span>ZEN · Phase 1 preview</span>
        <button className="button danger" onClick={() => run(call('exit_app'))}>
          Exit ZEN
        </button>
      </footer>
    </div>
  );
}
