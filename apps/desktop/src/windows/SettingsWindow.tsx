import { SettingsPanel } from '../components/settings/SettingsPanel';
import { usePrefs, useTheme } from '../hooks/usePrefs';

export default function SettingsWindow() {
  const prefs = usePrefs();
  useTheme(prefs);
  return <div className="page">{prefs ? <SettingsPanel prefs={prefs} /> : null}</div>;
}
