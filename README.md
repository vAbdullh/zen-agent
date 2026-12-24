# ZEN: floating desktop companion (Phase 1)

A small floating face that lives on the Windows desktop, with a chat window that stays hidden until you ask for it.
Phase 1 covers the character, the windows and the Windows integration. There is no AI, speech or memory yet.

## Requirements (Windows 11)

- Node.js 20+ (tested with 24)
- Rust stable, MSVC toolchain: `winget install Rustlang.Rustup`
- Visual Studio 2022 Build Tools with the **Desktop development with C++** workload
- WebView2 Runtime (already part of Windows 11)

## Run and build

```bash
npm install          # once, from the repo root
npm run dev          # tauri dev: hot-reload frontend + debug native build (includes Dev Controls)
npm run build        # release exe + NSIS installer
npm run typecheck    # TypeScript only
```

Build outputs:

- `apps/desktop/src-tauri/target/release/zen.exe`
- `apps/desktop/src-tauri/target/release/bundle/nsis/ZEN_0.1.0_x64-setup.exe` (per-user install, no admin rights needed)

## Using it

| Action | Result |
| --- | --- |
| Double-click the face | Open chat |
| Drag the face | Move it (position is saved) |
| Right-click the face | Menu: Open Chat / Settings / Hide / Exit |
| `Ctrl + Space` | Toggle chat (global) |
| `Esc` (in chat) | Close chat (the app keeps running) |
| Tray icon | Left-click toggles chat; right-click shows the menu |

- **Dev Controls** (debug builds only): open them from the tray menu or the right-click menu.
  - Test every state and expression, lock an expression, or tour all states.
  - Show the click-through hit region, move the character between monitors, and switch motion modes.
- **Preferences** are stored in `%APPDATA%\com.myagent.zen\prefs.json`.
- **Logs** are written to `%LOCALAPPDATA%\com.myagent.zen\logs\ZEN.log` and to stdout in dev.

## Architecture

```
apps/desktop/
  src/                          React + TypeScript (one bundle; each window renders by its label)
    windows/                    Per-window roots: Character, Chat, Settings (dev panel is lazy)
    components/character/       Presentational SVG face: Character, Eyes, Eyebrows, Mouth
      CharacterAnimations.tsx   Behaviour layer: (state, expression) -> living face
      animations/               Expression poses, state visuals, timer-driven behaviours, transitions
    components/chat|settings|dev-tools/
    state/                      Zustand state engine (pure; knows nothing about Tauri windows)
    hooks/                      Window glue: prefs/theme, Tauri events <-> store, drag/hit-region
    services/                   Typed IPC wrapper + logger (forwards to the Rust log)
  src-tauri/src/
    window_manager/             Window lifecycle, positioning, multi-monitor, chat show/hide
      hit_test.rs               Shape-aware click-through for the transparent window
      win32.rs                  Tool-window style (no taskbar/Alt+Tab), cursor sampling
    hotkeys/                    Ctrl+Space global shortcut
    tray/                       Tray icon + shared menu actions
    persistence/                prefs.json (atomic, debounced) + autostart
    commands.rs                 IPC surface
shared/types/ipc.ts             Rust <-> frontend contract (commands, events, prefs)
```

Key design points:

- **State engine.** Behaviour (`CompanionState`: 12 states) and face (`Expression`: 7 expressions) are independent axes.
  - Transient states (success, error, interrupted) revert on their own.
  - The resting state follows the chat: it's *listening* while the chat is open.
- **Click-through.** WebView2 captures the mouse across its whole rectangle, even transparent pixels.
  - A tiny Rust thread compares the cursor with the face's ellipse and toggles `set_ignore_cursor_events` only when that changes.
  - It polls at 25 Hz near the window, about 8 Hz when the cursor is far away, and about 4 Hz while hidden.
- **No Alt+Tab entry.** tao rewrites `GWL_EXSTYLE` on every flag change, so the character window is subclassed and `WS_EX_TOOLWINDOW` is forced in `WM_STYLECHANGING`.
- **Startup order.** Windows are declared with `"create": false` and built in `setup` after the managed state exists. Otherwise Tauri creates them before `setup`, and early window events could race the state.
- **Light on the GPU.**
  - No infinite CSS animations on the face, and no CSS filter on the animated layer.
  - The float runs at about 12 fps (sub-pixel steps).
  - Springs stop once the remaining motion is sub-pixel.
  - Everything pauses while the window is hidden.
  - Respects Windows "Animation effects" (reduced motion) or the in-app override.
