"""Windows microphone privacy settings (Settings > Privacy & security > Microphone)."""
from __future__ import annotations

import sys

_BASE = r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone"


def microphone_denied() -> bool:
    """True if Windows blocks microphone access for desktop apps."""
    if sys.platform != "win32":
        return False
    import winreg

    def value(root, path):
        try:
            with winreg.OpenKey(root, path) as key:
                return winreg.QueryValueEx(key, "Value")[0]
        except OSError:
            return None

    checks = (
        (winreg.HKEY_LOCAL_MACHINE, _BASE),  # device-wide "Microphone access"
        (winreg.HKEY_CURRENT_USER, _BASE),  # "Let apps access your microphone"
        (winreg.HKEY_CURRENT_USER, _BASE + r"\NonPackaged"),  # "Let desktop apps ..."
    )
    return any(value(root, path) == "Deny" for root, path in checks)
