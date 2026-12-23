/* Project-authored presentation adapter using Leaflet 1.9.4 (BSD-2-Clause).
 * https://leafletjs.com/reference-1.9.4.html
 * OSM data/tiles: https://www.openstreetmap.org/copyright
 * No routing service: the robot alone owns routes and motion decisions.
 */
"use strict";

const EXPO_OVERVIEW = {
  paddingTopLeft: [36, 36],
  paddingBottomRight: [36, 42],
  maxZoom: 18.75,
};
const EXTRA_ZOOM_OUT_STEPS = 1;

// Display raw GPS only when its age and coordinates are known. This helper
// never writes mission.pose, calculates a route or enables a command.
function freshGps(state, forStatusCard = false) {
  const gps = state?.gnss;
  const age = state?.control_snapshot_age_s;
  // Explicitly labeled test readings may appear on the card only.
  // Keep the route and marker on the surveyed position.
  const displayTestFix = forStatusCard && gps?.simulated === true;
  if (state?.preview || (state?.simulation && !displayTestFix) || !state?.connection_ok ||
      !gps?.fix_available || !Number.isFinite(age) || age < 0 || age > 3 ||
      !Number.isFinite(gps.fix_age_s) || gps.fix_age_s < 0 ||
      gps.fix_age_s + age > (gps.maximum_age_s ?? 2.5) ||
      !Number.isFinite(gps.latitude) || Math.abs(gps.latitude) > 90 ||
      !Number.isFinite(gps.longitude) || Math.abs(gps.longitude) > 180) return null;
  return gps;
}

// Use the Pi's actual path graph for every line and marker. The fallback
// transform is only for display while the team is surveying the campus.
function routeDisplay(settings, graph) {
  if (graph?.map_id !== "usf-expo-2026" || !graph.edges?.length) return settings;
  const result = {...settings};
  const anchor = graph.gps_anchor;
  if (anchor && Number.isFinite(graph.display_rotation_degrees)) {
    // Invert PhysicalLocalizer's rotation in the same local tangent plane.
    const theta = graph.display_rotation_degrees * Math.PI / 180;
    const scale = graph.metres_per_pixel / 111320;
    const c = scale * Math.cos(theta), s = scale * Math.sin(theta);
    const cosLat = Math.cos(anchor.latitude * Math.PI / 180);
    const [x,y] = graph.origin_pixel;
    result.latitude_coefficients = [s, -c, anchor.latitude - s*x + c*y];
    result.longitude_coefficients = [c/cosLat, s/cosLat, anchor.longitude - (c*x+s*y)/cosLat];
  }
  const at = (pixel) => [result.latitude_coefficients, result.longitude_coefficients]
    .map(([a,b,k]) => a*pixel[0] + b*pixel[1] + k);
  const nodes = new Map(graph.nodes.map(n => [n.id, n.pixel]));
  result.expo_checkpoints = graph.nodes.filter(n => n.checkpoint !== false);
  const paths = graph.edges.map(e => ({
    latlngs: [nodes.get(e.from), ...(e.via_pixels || []), nodes.get(e.to)].map(at)
  }));
  [result.expo_walkway, ...result.expo_area_paths] = paths;
  return result;
}

class CampusMap {
  constructor(settings, localFeatures, onCheckpoint) {
    this.settings = settings;
    const theme = getComputedStyle(document.documentElement);
    const color = (name) => theme.getPropertyValue(name).trim();
    this.follow = false;
    this.lastRobot = null;
    this.lastPoseKey = "";
    this.tileErrors = 0;
    this.streetEnabled = false;
    this.view = L.map("interactive-map", {
      zoomControl: false, minZoom: 15, maxZoom: settings.max_zoom, zoomSnap: 0.25, zoomDelta: 0.5,
      scrollWheelZoom: true, attributionControl: true,
    }).setView(settings.expo_walkway.latlngs[0], 17);
    L.control.zoom({ position: "topright" }).addTo(this.view);
    this.view.attributionControl.setPrefix('<a href="https://leafletjs.com/">Leaflet</a>');
    this.view.attributionControl.addAttribution('<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>');

    // A small, redistributed OSM vector extract works without any tile network.
    // It is not a saved/scraped tile cache and contains no Google imagery.
    // Label the buildings that frame the Expo route. Street map remains
    // available for the surrounding campus and additional place names.
    const landmarkLabels = new Map([
      ["Chemistry", "Chemistry"],
      ["Bioscience Building", "Bioscience"],
      ["Science Center", "Science Center"],
      ["Engineering Teaching Auditorium", "Engineering Auditorium"],
      ["Edgar W Kopp Engineering Building", "Kopp Engineering"],
      ["Engineering Building III", "Engineering III"],
      ["College of Arts & Sciences Multidisciplinary Complex", "CAS Complex"],
    ]);
    const labeled = new Set();
    this.localLayer = L.geoJSON(localFeatures, {
      interactive: false,
      onEachFeature: (feature, layer) => {
        const name = feature.properties.name;
        if (feature.properties.kind === "building" && landmarkLabels.has(name) && !labeled.has(name)) {
          labeled.add(name);
          const label = document.createElement("span");
          label.textContent = landmarkLabels.get(name);
          layer.bindTooltip(label, { permanent: true, direction: "center", className: "campus-label" });
        }
      },
      style: (feature) => {
        const kind = feature.properties.kind;
        return kind === "building"
          ? { color: color("--map-building-edge"), weight: 1, fillColor: color("--map-building"), fillOpacity: 1 }
          : kind === "green"
            ? { color: color("--map-green-edge"), weight: 1, fillColor: color("--map-green"), fillOpacity: 0.7 }
            : { color: kind === "road" ? color("--map-road") : color("--map-path"), weight: kind === "road" ? 5 : 1.25, opacity: kind === "road" ? 0.85 : 0.58 };
      },
    }).addTo(this.view);
    // The Expo walkway network is the static map layer in both map modes.
    const walkway = settings.expo_walkway.latlngs;
    const areaPaths = [walkway, ...settings.expo_area_paths.map((path) => path.latlngs)];
    this.walkwayBounds = L.latLngBounds(walkway);
    for (const path of areaPaths) this.walkwayBounds.extend(L.latLngBounds(path));
    for (const stop of settings.expo_checkpoints) this.walkwayBounds.extend(this.latLng(stop.pixel));
    // The wider line underneath is the walkway outline. Keep its weight larger than the foreground line.
    L.polyline(areaPaths, { color: color("--map-walkway-edge"), weight: 6, interactive: false }).addTo(this.view);
    L.polyline(areaPaths, { color: color("--walkways"), weight: 3, interactive: false }).addTo(this.view);
    // Keep every route bend at each zoom and avoid clipping the SVG to the
    // old viewport while Leaflet animates its scale and position.
    this.activeRoute = L.polyline([], {
      className: "active-expo-route", color: color("--route"), weight: 6,
      interactive: false, smoothFactor: 0, noClip: true,
    }).addTo(this.view);
    this.zooming = false;
    this.pendingRoute = null;
    this.view.on("zoomstart", () => { this.zooming = true; });
    this.view.on("moveend", () => {
      // On zoom, Leaflet first reprojects the existing path. Apply the most
      // recent telemetry after that, including a route cleared during zoom.
      if (!this.zooming) return;
      this.zooming = false;
      if (this.pendingRoute) {
        this.showRoute(this.pendingRoute);
        this.pendingRoute = null;
      }
    });
    // Checkpoints are display pins from the user's annotated Expo screenshot.
    for (const stop of settings.expo_checkpoints) {
      const icon = document.createElement("span");
      icon.className = "expo-checkpoint-pin";
      icon.textContent = stop.label;
      const label = document.createElement("strong");
      label.textContent = `${stop.label} · ${stop.name}`;
      L.marker(this.latLng(stop.pixel), {
        icon: L.divIcon({
          className: "expo-checkpoint-marker", html: icon,
          // The center anchor keeps the checkpoint on its coordinates when zooming. Match the diameter in map-ui.css.
          iconSize: [24, 24], iconAnchor: [12, 12],
        }),
        title: label.textContent,
      }).bindPopup(label).on("click", () => onCheckpoint(stop.label)).addTo(this.view);
    }
    const robotIcon = document.createElement("span");
    robotIcon.className = "robot-pin";
    // Local vector art stays sharp in both the main map and camera inset.
    robotIcon.innerHTML = `<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M12 7V4M3 12v4m18-4v4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          <circle cx="12" cy="3.5" r="1.6" fill="currentColor"/>
          <rect x="4" y="7" width="16" height="13" rx="4" fill="currentColor"/>
          <path d="M9 12v2m6-2v2" stroke="#064b3c" stroke-width="2.4" stroke-linecap="round"/></svg>`;
    this.robot = L.marker([0, 0], {
      icon: L.divIcon({ html: robotIcon, className: "robot-marker", iconSize: [36, 36], iconAnchor: [18, 18] }),
      zIndexOffset: 1000, interactive: false, title: "Robot position", keyboard: false,
    });
    this.robot.bindTooltip("Robot · waiting for current telemetry");
    this.uncertainty = L.circle([0, 0], { color: color("--usf-green"), weight: 1, fillOpacity: 0.1, interactive: false });
    // Panning intentionally releases follow mode, so the user can inspect stops.
    this.view.on("dragstart", () => this.setFollow(false));
    this.updateOverviewLimit();
    this.fit();
    this.view.setMaxBounds(this.walkwayBounds.pad(1.7));
    this.view.on("zoomend", () => {
      // At the outer limit, center the surrounding campus on the Expo area.
      if (!this.follow && this.view.getZoom() === this.view.getMinZoom()) {
        this.view.panTo(this.walkwayBounds.getCenter(), { animate: false });
      }
    });
    this.tiles = L.tileLayer(settings.tile_url, {
      maxNativeZoom: settings.max_native_zoom, maxZoom: settings.max_zoom,
      updateWhenIdle: true, keepBuffer: 1, className: "campus-street-tiles",
    });
    this.tiles.on("tileload", () => {
      this.tileErrors = 0;
      if (this.streetEnabled) this.feedback("Drag or zoom to explore the Expo walkways", false);
    });
    this.tiles.on("tileerror", () => {
      if (this.streetEnabled && ++this.tileErrors >= 3) {
        this.setStreet(false);
        this.feedback("Street tiles unavailable · using local campus map", true);
      }
    });
    document.getElementById("street-map").addEventListener("click", () => this.setStreet(true));
    document.getElementById("local-map").addEventListener("click", () => this.setStreet(false));
    document.getElementById("follow-robot").addEventListener("click", () => {
      if (!this.lastRobot) return this.feedback("Connect the robot to follow its position", true);
      this.setFollow(!this.follow);
      if (this.follow) this.view.panTo(this.lastRobot);
    });
    window.addEventListener("offline", () => {
      this.setStreet(false);
      this.feedback("Offline · local campus map remains interactive", true);
    });
    new ResizeObserver(() => {
      this.view.invalidateSize({ animate: false });
      this.updateOverviewLimit();
    }).observe(document.getElementById("interactive-map"));
    this.setStreet(false);
    document.querySelector(".map-canvas").classList.add("map-ready");
  }

  latLng(pixel) {
    // Approximate DISPLAY transform only. Do not reuse for robot localization.
    const project = (coefficients) => coefficients[0] * pixel[0] + coefficients[1] * pixel[1] + coefficients[2];
    return [project(this.settings.latitude_coefficients), project(this.settings.longitude_coefficients)];
  }

  updateOverviewLimit() {
    const [left, top] = EXPO_OVERVIEW.paddingTopLeft;
    const [right, bottom] = EXPO_OVERVIEW.paddingBottomRight;
    const size = this.view.getSize().subtract([left + right, top + bottom]);
    // Hidden tabs can report zero size. Recalculate when the map is visible.
    if (size.x <= 0 || size.y <= 0) return;

    // Project at zoom zero so the previous minimum cannot clamp a new fit.
    const nw = this.view.project(this.walkwayBounds.getNorthWest(), 0);
    const se = this.view.project(this.walkwayBounds.getSouthEast(), 0);
    const scale = Math.min(size.x / (se.x - nw.x), size.y / (se.y - nw.y));
    const zoom = this.view.getScaleZoom(scale, 0);
    const step = this.view.options.zoomSnap;
    this.overviewZoom = Math.min(EXPO_OVERVIEW.maxZoom, Math.floor(zoom / step) * step);
    this.view.setMinZoom(this.overviewZoom - EXTRA_ZOOM_OUT_STEPS * this.view.options.zoomDelta);
  }

  fit() {
    this.view.fitBounds(this.walkwayBounds, {
      ...EXPO_OVERVIEW,
      maxZoom: this.overviewZoom ?? EXPO_OVERVIEW.maxZoom,
    });
    this.setFollow(false);
  }

  viewport() {
    return { center: this.view.getCenter(), zoom: this.view.getZoom() };
  }

  resizeForLayout(previousViewport) {
    // The inset needs a fresh fit. Restore the wide map's view when returning.
    this.view.stop();
    this.view.invalidateSize({ animate: false });
    this.updateOverviewLimit();
    if (this.follow && this.lastRobot) {
      this.view.setView(this.lastRobot, previousViewport?.zoom ?? this.overviewZoom, { animate: false });
    } else if (previousViewport) {
      this.view.setView(previousViewport.center, previousViewport.zoom, { animate: false });
    } else {
      this.view.fitBounds(this.walkwayBounds, {
        ...EXPO_OVERVIEW, maxZoom: this.overviewZoom, animate: false,
      });
    }
  }

  setFollow(enabled) {
    this.follow = enabled;
    const button = document.getElementById("follow-robot");
    button.setAttribute("aria-pressed", String(enabled));
    button.classList.toggle("active", enabled);
  }

  setStreet(enabled) {
    if (enabled && !navigator.onLine) {
      this.feedback("No internet connection · local campus map is available", true);
      enabled = false;
    }
    this.streetEnabled = enabled;
    this.tileErrors = 0;
    if (enabled) {
      this.localLayer.remove();
      this.tiles.addTo(this.view);
    } else {
      this.tiles.remove();
      this.localLayer.addTo(this.view);
      this.localLayer.bringToBack();
    }
    for (const [id, active] of [["street-map", enabled], ["local-map", !enabled]]) {
      const button = document.getElementById(id);
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    this.feedback(enabled ? "Loading OpenStreetMap…" : "Local campus · works without internet", false);
  }

  feedback(text, warning) {
    const node = document.getElementById("map-feedback");
    node.textContent = text;
    node.classList.toggle("warning", warning);
  }

  drawRoute(routePixels, preview = false) {
    const route = { coordinates: routePixels.map((pixel) => this.latLng(pixel)), preview };
    // Reprojecting new points mid-animation can leave parts in the old zoom.
    if (this.zooming) this.pendingRoute = route;
    else this.showRoute(route);
  }

  showRoute({ coordinates, preview }) {
    this.activeRoute.setLatLngs(coordinates);
    // A dashed route is a proposal. Confirmed deliveries use a solid line.
    this.activeRoute.setStyle({ dashArray: preview ? "8 6" : null });
  }

  offline() {
    this.drawRoute([]);
    // Keep last known position visible, but never imply fresh telemetry.
    this.uncertainty.remove();
    this.robot.setOpacity(0.4);
    this.robot.setTooltipContent("Robot · last known position (offline)");
    this.setFollow(false);
  }

  update(state) {
    const pose = state.mission?.pose;
    const here = pose?.pixel;
    // A Webots path violation still has a measured pose. Show the stopped
    // robot in amber without granting any driving permission.
    const offPath = state.simulation && state.localization_fault === "outside_approved_path";
    const reliable = !state.preview && !state.tracking_only && state.connection_ok &&
      state.control_snapshot_age_s <= 3 && (!state.localization_fault || offPath) &&
      Array.isArray(here) && here.length === 2 && here.every(Number.isFinite);
    // Preserve projection alignment during navigation. A coarse GPS reading
    // is shown at its true coordinates, never snapped onto a sidewalk.
    const gps = reliable ? null : freshGps(state);
    const position = reliable ? this.latLng(here) : gps ? [gps.latitude, gps.longitude] : null;
    if (!position || (gps && !this.walkwayBounds.pad(1.7).contains(position))) {
      this.robot.remove();
      this.uncertainty.remove();
      this.lastRobot = null;
      this.lastPoseKey = "";
      if (this.follow) this.setFollow(false);
      return gps ? "outside" : "unavailable";
    }
    this.robot.options.icon.options.html.classList.toggle("off-path", !!offPath);
    this.lastRobot = position;
    this.robot.setLatLng(position).setOpacity(1).addTo(this.view);
    this.robot.setTooltipContent(gps ? "Approximate GPS · display only" : state.localization_mode === "surveyed_odometry" ? "Robot · measured start + wheels and gyro" : "Robot · fused position");
    const radius = (gps || pose).uncertainty_m;
    if (Number.isFinite(radius) && radius > 0) {
      this.uncertainty.setLatLng(position).setRadius(radius).addTo(this.view);
    } else this.uncertainty.remove();
    const poseKey = position.join(",");
    if (!this.zooming) {
      if (this.follow && poseKey !== this.lastPoseKey) {
        this.view.panTo(position, { animate: true, duration: 0.3 });
      }
      this.lastPoseKey = poseKey;
    }
    return offPath ? "off-path" : gps ? "gps" : "route";
  }
}
window.CampusMap = CampusMap;
