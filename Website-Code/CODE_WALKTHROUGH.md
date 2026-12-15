# Website code and editing guide

This folder is the laptop interface, not the robot controller. Read README.md
first for installation. Python 3 is the only website dependency. Open files in
any editor; no build tool, detector weights or firmware is needed here.

## Which file does what

| File | Responsibility | Common edits |
| --- | --- | --- |
| `server.py` | Local web hosting and a bounded bridge to the Pi APIs | Connection/error handling; allowed endpoints |
| `website.json` | Laptop port and forwarded Pi API/camera addresses | Change ports to match your SSH forwards |
| `assets/index.html` | Map, buttons, status panels and camera layout | Labels and panel arrangement |
| `assets/theme.css`, `assets/app.css` | Shared theme and responsive dashboard layout | Colours, typography and spacing |
| `assets/app.js` | Read snapshots, draw the map, send intentional button requests | Status formatting and presentation |
| `assets/campus-map.js`, `assets/map-ui.css` | Leaflet display adapter and map controls | Overlay styling, map dropdown and zoom limit |
| `assets/parts.json` | Component coverage descriptions | Explanations; not a physical wiring configuration |
| `preview-map.json` | Draft map for website-only preview | Preview artwork; not the robot's authoritative route map |
| `cv/index.html`, `cv/styles.css`, `cv/viewer.js` | Detailed camera view and observation cards | Display layout; calculations remain on the Pi |
| `Start Website.cmd` | Windows convenience launcher | Normally no edits required |
| `CREDITS.md`, `LICENSE` | Source references and existing project licence | Preserve and extend when adding third-party work |

## A delivery request, step by step

1. `init()` loads `/api/map` and `/api/session` from the laptop server. The map
   comes from the connected Pi. The browser receives a laptop session token,
   not the Pi's private command token.
2. `selectCheckpoint()` highlights a checkpoint. Selection alone sends no movement request.
3. `command()` creates a unique request ID for a deliberate dispatch, cancel,
   or resume click. `post()` includes a synchronized timestamp.
4. `Website.command()` forwards the request to the configured local Pi API.
   The Pi validates freshness, mission state and localization, plans the route,
   and applies safety checks before communicating with the ESP32.
5. `poll()` reads state about every 400 ms, with at most one status request in
   flight. `render()` updates the map and telemetry. A command receipt is an
   acknowledgement, not evidence that wheels are moving.
6. A heartbeat is sent about every 700 ms. The Pi owns the timeout and holds
   the mission if the app link disappears. Failed motion requests are never
   automatically replayed after reconnection. Reload after a Pi session restart.

The camera image is fetched independently, one image request at a time. Browser
refresh frequency does not increase detector inference FPS. Camera/CV calculations
and JPEG encoding run on the Pi; the website displays their results.

## Red route and arrival estimate

Checkpoint selection makes a read-only request to `/api/route-preview`.
The Pi uses its normal dispatch planner to compare travel time, including
turns, and sends back the proposed path. The website draws it as a dashed red
line and shows the ETA in minutes. A separate **Send robot** click is required.

The Pi sends the route in mission.route_pixels, its next vertex in
mission.waypoint_index, and the localized position in mission.pose.pixel.
The browser projects that position onto the current segment and draws
only the remaining vertices. The map preserves the line when zooming.
The teal lines show mapped walkways. The red line shows the rest of the active
route, including during turns and temporary stops. The arrival estimate uses
recent wheel speed and remaining distance to approximate travel time.

## Reading telemetry correctly

- Distances are metres and speeds are metres per second. A missing estimate is
  unknown, not zero. Detection boxes/labels and distance estimates originate on
  the Pi, not in JavaScript.
- The map marker uses fused GNSS, wheel and IMU localization. The Waveshare text
  shows the raw GNSS latitude/longitude, fix age and whether the source is virtual.
  Simulated coordinates are not a surveyed USF location.
- Navigation state and estimated wheel feedback are distinct from a requested
  action. Stale or disconnected data disables dispatch; the Pi repeats its own
  checks independently of browser controls.
- Website-only preview never fabricates a moving robot or accepts deliveries.
- The component coverage page describes software/simulation checks, not a claim
  that the physical parts have been calibrated or validated on this robot.

## Changes that belong elsewhere

Edit approved routes/checkpoints, stop distances, localization thresholds and
motion rules in the separate Pi project. Edit sensor/motor pins, ultrasonic
emergency braking and wheel feedback in the separate ESP32 project. The browser
must never become the source of wheel commands or override emergency braking.

For a later hosted app, retain named checkpoint requests and robot-owned safety.
The current local prototype is not an internet-facing service: remote hosting
will need authentication, user permissions and a secured transport design.
LTE connectivity is configured on Raspberry Pi OS; this website does not drive
the Waveshare modem directly. See the Pi handoff guide for hardware calibration.

## Quick checks after an edit

Run `python server.py --help`, then `python server.py --preview` and open
`http://127.0.0.1:8890`. Check layout, checkpoint selection and offline labels.
Connect the Pi using README.md to see live camera and robot telemetry.
The development repository includes API/separation and remaining-route regression
tests; development tests are deliberately not part of this small website ZIP.

See CREDITS.md for upstream documentation and model provenance. This interface
uses native browser APIs and Python's standard library, not a copied web template.
