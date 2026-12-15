# Website credits

The HTML/CSS/JavaScript/SVG interface, map trace and laptop bridge are
project-authored integration from the local VisionDetect delivery prototype.
The map topology comes from the user's annotated Google Maps screenshot.
The original schematic is retained as a last-resort fallback; Google satellite
tiles are not included. The interactive map now uses the following sources:

- Leaflet 1.9.4: https://leafletjs.com/ (BSD-2-Clause). JavaScript, CSS and the
  unchanged upstream LICENSE are bundled in assets/vendor/leaflet/.
- OpenStreetMap contributors: https://www.openstreetmap.org/copyright
  (Open Database License 1.0). Street tiles come directly from the standard
  OSM tile service under https://operations.osmfoundation.org/policies/tiles/.
  Attribution remains visible in both map modes. No tiles are bulk-downloaded.
- The local campus GeoJSON is a filtered OSM API extract downloaded 2026-11-18:
  https://api.openstreetmap.org/api/0.6/map?bbox=-82.4175,28.0580,-82.4120,28.0625
  It preserves source way IDs; it is available under ODbL 1.0:
  https://opendatacommons.org/licenses/odbl/1-0/
- campus-map.js, map-ui.css and the screenshot-to-map display transform are
  project-authored integration. Landmark alignment is approximate and does not
  establish physical GNSS or navigation calibration.

The server uses Python's standard library:

- https://docs.python.org/3/library/http.server.html
- https://docs.python.org/3/library/urllib.request.html
- https://docs.python.org/3/library/json.html

The map uses Leaflet plus native SVG and DOM APIs. No third-party web template
is bundled. API references: [SVG](https://developer.mozilla.org/en-US/docs/Web/SVG),
[Fetch](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API), and
[DOM](https://developer.mozilla.org/en-US/docs/Web/API/Document_Object_Model).

The website does not include or run the detector. Its displayed observations
come from the separately running robot. Related upstream work is credited here
so this standalone package does not imply the full system was made from scratch:

- [Ultralytics repository](https://github.com/ultralytics/ultralytics),
  [YOLOE documentation](https://docs.ultralytics.com/models/yoloe/) and
  [AGPL-3.0 licence](https://github.com/ultralytics/ultralytics/blob/main/LICENSE):
  pretrained inference in the separate Pi program; no weights are in this ZIP.
- [Cyberbotics Webots](https://github.com/cyberbotics/webots): the separate laptop
  simulation uses Webots scene assets under their own notices. No simulator,
  world or physical-device driver is bundled with this website.
- [Waveshare SIM7600G-H HAT documentation](https://www.waveshare.com/wiki/SIM7600G-H_4G_HAT):
  GNSS format reference for the separate Pi adapter. The website displays that
  adapter's telemetry; it does not communicate with the modem directly.

These documentation references are not claims that example code was copied.
No new detection model was trained for this website. Complete model/dependency
notices remain in the separate robot package's source-credit documents.

The existing project LICENSE is preserved alongside this file.

Source formatting also used [Prettier](https://github.com/prettier/prettier)
and [Black](https://github.com/psf/black) as development tools. They are not
website runtime dependencies or bundled programs.

The proposed Chemistry–Engineering III walkway uses connected footway
coordinates from the OSM extract. Source way IDs are in assets/map-display.json.

The SASE header logo was supplied by the project team. The website uses the
[University of South Florida's official green, gold, and white palette](https://www.usf.edu/ucm/marketing/colors.aspx).

The dashboard uses [Inter](https://rsms.me/inter/) by Rasmus Andersson and the
Inter Project Authors. The bundled variable font is licensed under the SIL Open
Font License 1.1. See `assets/vendor/inter/LICENSE`.

The green dashboard uses Inter and gold accents. The offline map
uses muted building, road, and green-space colors so the delivery route stays
prominent. Design references: [USWDS typography](https://designsystem.digital.gov/components/typography/)
and [Mapbox map design](https://www.mapbox.com/insights/map-design-process).

The map-focused layout and compact controls were also informed by
[Stanford Campus Maps](https://transportation.stanford.edu/getting-around-stanford/maps/stanford-campus-maps),
[Mapbox's locator and delivery demos](https://docs.mapbox.com/resources/demos-and-projects/),
and [Transit's map and arrival display](https://transitapp.com/faqs-en).
