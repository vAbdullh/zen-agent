import { SettingsPanel } from '../components/settings/SettingsPanel';
import { usePrefs, useTheme } from '../hooks/usePrefs';
import { useVoiceSync } from '../hooks/useVoice';

export default function SettingsWindow() {
  const prefs = usePrefs();
  useTheme(prefs);
  useVoiceSync();
  return <div className="page">{prefs ? <SettingsPanel prefs={prefs} /> : null}</div>;
}
