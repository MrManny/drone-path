# Keyboard shortcuts

The review player in the desktop app is fully keyboard-operable, including the menu bar.

| Keys | Action |
|---|---|
| `Space` / `K` | Play or pause |
| `J` / `L` | Shuttle slower / faster (`0.5×` – `4×`) |
| `Left` / `Right` or `,` / `.` | Step one frame |
| `Shift+Left` / `Shift+Right` | Jump one second |
| `[` / `]` | Jump to the previous / next detected shot |
| `Home` / `End` | Jump to the start / end |
| `Esc` | Close the open menu or dialog |
| `M` | Cycle the map layout (`Side-by-Side` → `PiP` → `Off`) |
| `P` | Switch between Beside video and Picture-in-picture, or show Picture-in-picture when the map is hidden |
| `+` / `-` | Zoom the Review map in / out. In 2D, this pins the [map zoom level](desktop-app.md#map-appearance). In 3D, it adjusts only the current camera. Both character and numpad keys work. |
| `Ctrl+O` | Open a recording — works in the empty workspace and while typing |
| `Page Up` / `Page Down` | Pan the focused timeline backward / forward by one visible time range |
| `0` | Fit the focused timeline to the recording |

## Menu bar

The menu bar at the top of the workspace follows the Windows menu conventions:

| Keys | Action |
|---|---|
| `Alt` | Open the menu bar (File first), or close it again |
| `Alt+F` / `Alt+V` / `Alt+H` | Open the File / View / Help menu |
| `Up` / `Down` | Move through the open menu's items |
| `Left` / `Right` | Move between the menus |
| `Enter` / `Space` | Activate the highlighted item |
| `Tab` | Close the menu and move on |
| `Esc` | Close the menu without running anything |

## How shortcuts behave

- Before a recording is loaded, the playback shortcuts do nothing; `Ctrl+O` still opens one.
- Shortcuts are inert while a text field, select or other editable control has focus, but stay live over non-text controls like the timeline scrubber. `Ctrl+O` and `Esc` are the exceptions: they also work while typing.
- `Space` leaves activation to a focused button, link or disclosure instead of toggling playback.
- `Left`, `Right`, `Home`, and `End` yield to the focused split-pane divider to resize the map pane (`Shift+Left` / `Shift+Right` step faster), instead of stepping frames or seeking playback.
- While a menu is open it owns the keyboard: the player shortcuts wait until it closes.
- While a dialog is open, only `Esc` works: it closes the dialog. This includes **Map appearance** — the dialog is modal, so the player shortcuts pause while it is open and keystrokes in a field never move the player.
- The first `Esc` over a focused select closes its dropdown; the next one closes the dialog, as from anywhere else.
- Held keys auto-repeat only for stepping and jumping; every other shortcut acts once per press.

## Archive workspace

The [Archive workspace](archive.md) supports keyboard navigation in the duration filter, recording list, point-in-view search, and **What filmed here?** bottom tray:

| Keys | Action |
| --- | --- |
| Arrow keys | Adjust the focused handle of the flight duration slider |
| `Home` / `End` | Move the focused duration handle to its lowest or highest allowed value |
| `Up` / `Down` | Move focus and selection through recordings in the Archive clip list |
| `Left` / `Right` | Switch between **Recordings** and **Shots** tabs in the **What filmed here?** tray |
| `Enter` / `Space` | Open the focused recording or online shot in Review, or activate the focused control |
| Arrow keys / `+` / `-` | Pan / zoom the focused Archive map; during **What filmed here?**, aim the center reticle |
| `Enter` / `Space` | During **What filmed here?**, search the spot under the center reticle |
| `Esc` | Close the **What filmed here?** tray or an open dialog; before a spot is searched, leave **What filmed here?** |
