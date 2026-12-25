import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { FaceContrast, MotionPref, PrefsView, ThemePref } from '@shared/types/ipc';
import { call } from '../../services/native';
import { voiceCommand } from '../../hooks/useVoice';
import { describeVoice, useVoice } from '../../state/voiceStore';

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

      <VoiceSection prefs={prefs} run={run} />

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
          <li>Say <kbd>Hey ZEN</kbd> to talk · click ZEN to interrupt</li>
        </ul>
      </section>

      {error && <div className="settings-error">{error}</div>}

      <footer className="settings-footer">
        <span>ZEN · Phase 2 preview</span>
        <button className="button danger" onClick={() => run(call('exit_app'))}>
          Exit ZEN
        </button>
      </footer>
    </div>
  );
}

function DeviceSelect({
  label,
  value,
  options,
  fallback,
  onChange,
}: {
  label: string;
  value: string | null;
  options: string[];
  fallback: string | null;
  onChange: (device: string) => void;
}) {
  // Keep a saved device visible even while it is unplugged.
  const all = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <select className="select" aria-label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">System default{fallback ? ` (${fallback})` : ''}</option>
      {all.map((d) => (
        <option key={d} value={d}>
          {options.includes(d) ? d : `${d} (not connected)`}
        </option>
      ))}
    </select>
  );
}

function VoiceSection({ prefs, run }: { prefs: PrefsView; run: (p: Promise<unknown>) => void }) {
  const voice = useVoice(
    useShallow((v) => ({
      service: v.service,
      state: v.state,
      mic: v.mic,
      progress: v.progress,
      error: v.error,
      devices: v.devices,
      wakeEngine: v.wakeEngine,
    })),
  );
  const running = voice.service === 'running';

  // Refresh the device list whenever the service (re)starts or Settings opens.
  useEffect(() => {
    if (running) void voiceCommand({ cmd: 'list_devices' }).catch(() => {});
  }, [running]);

  const setDevice = (key: 'voiceInputDevice' | 'voiceOutputDevice') => (device: string) =>
    run(call('update_prefs', { patch: { [key]: device } }));

  return (
    <section>
      <h2>Voice</h2>
      <Row title="Voice" hint={`${describeVoice(voice)}${voice.wakeEngine ? ` · wake word: ${voice.wakeEngine}` : ''}`}>
        <Toggle label="Voice" checked={prefs.voiceEnabled} onChange={(enabled) => run(call('voice_set_enabled', { enabled }))} />
      </Row>
      {voice.error && voice.service !== 'running' && <div className="settings-row-hint voice-error">{voice.error.message}</div>}
      <Row title="Microphone">
        <DeviceSelect
          label="Microphone"
          value={prefs.voiceInputDevice}
          options={voice.devices?.inputs ?? []}
          fallback={voice.devices?.defaultInput ?? null}
          onChange={setDevice('voiceInputDevice')}
        />
      </Row>
      <Row title="Speaker">
        <DeviceSelect
          label="Speaker"
          value={prefs.voiceOutputDevice}
          options={voice.devices?.outputs ?? []}
          fallback={voice.devices?.defaultOutput ?? null}
          onChange={setDevice('voiceOutputDevice')}
        />
      </Row>
      <div className="settings-actions">
        <button className="button" disabled={!running} onClick={() => run(voiceCommand({ cmd: 'say', text: 'Hello! This is how I sound.' }))}>
          Test voice
        </button>
        <button className="button" onClick={() => run(call('open_mic_settings'))}>
          Microphone privacy…
        </button>
        {prefs.voiceEnabled && (
          <button className="button" onClick={() => run(call('voice_restart'))}>
            Restart voice
          </button>
        )}
      </div>
    </section>
  );
}
