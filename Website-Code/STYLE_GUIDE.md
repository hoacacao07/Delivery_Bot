# Editing the delivery website

From Website-Code, run `py -3 server.py --preview` on Windows or `python3 server.py --preview` on Linux or macOS. Open http://127.0.0.1:8890 and use /cv for the detailed viewer. Preview leaves delivery commands disabled. Live frames and measurements require the Pi.

## Find the setting

Use Ctrl+F in the file to find the exact text in the second column. Save one change at a time and refresh the browser.

| What you want to change | Find | File |
| --- | --- | --- |
| Page background and card fill | `--bg`, `--panel` | [theme.css](assets/theme.css) |
| Heading font and shared colors | `--font`, `--text`, `--muted` | [theme.css](assets/theme.css) |
| Send button and hover colors | `--accent`, `--accent-ink`, `--accent-hover` | [theme.css](assets/theme.css) |
| Rounded corners and animation timing | `--radius-card`, `--radius-control`, `--menu-time` | [theme.css](assets/theme.css) |
| Logo size and crop | `.sase-logo` | [theme.css](assets/theme.css) |
| Sidebar width and panel spacing | `.workspace` | [app.css](assets/app.css) |
| Heading size and symbols | `h1`, `.section-symbol` | [app.css](assets/app.css) |
| Map height and camera inset | `.map-canvas` | [map-ui.css](assets/map-ui.css) |
| Dropdown and stop markers | `.map-toolbar`, `.expo-checkpoint-pin` | [map-ui.css](assets/map-ui.css) |
| Remaining route color and width | `--route`, `this.activeRoute` | [theme.css](assets/theme.css) and [campus-map.js](assets/campus-map.js) |
| Detailed camera and object cards | Last `.live-grid` and `.mobility-section` | [styles.css](cv/styles.css) |
| Visible wording | Search the text, keeping IDs intact | [index.html](assets/index.html) and [app.js](assets/app.js) |

## Try a small change

To give the map more room on desktop, find `clamp(306px, 26vw, 390px)` in app.css. Try `clamp(306px, 23vw, 350px)`. The sidebar will use 23% of the window width within those limits. Check that the destination names still fit.

If an edit seems to have no effect, inspect the element in the browser and check for a later rule or a matching screen-width override. Reload after changing map colors. Leave the files under assets/vendor unchanged.

## Before sharing

- Check both map and camera layouts at desktop and phone widths. Try the 950px, 800px and 620px boundaries.
- Open the map menu, zoom, select a checkpoint and use Tab to check keyboard focus.
- Check the detailed viewer and confirm that offline messages remain readable. Test live states with a supervised connection.
- Keep the route, warnings, disabled actions and camera status legible. Changing a style does not change how the robot interprets a hazard.
