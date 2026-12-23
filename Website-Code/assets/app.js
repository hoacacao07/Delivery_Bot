/* Project-authored UI with a separate Leaflet map presentation adapter.
   All mission state comes from the running robot controller's local API. */
"use strict";
let videoLoaded = false;
let lastImageAt = -Infinity;
let heartbeatPending = false;
const CAMERA_STALE_S = 0.8; // Matches control.maximum_vision_age_s on the Pi.

// The dashboard can preview a route without motor power. Only an explicitly
// enabled controller may accept an order from this page.
function driveWarning(snapshot) {
  if (!snapshot?.ready || snapshot.preview) return "";
  if (snapshot.tracking_only) return "GPS tracking only · Delivery controls disabled.";
  const nav = snapshot.navigation;
  if (nav?.safety_overrides?.includes("session_time_limit"))
    return "Session expired · Robot stopped. Have the operator check and restart the controller.";
  if (nav?.motors_enabled === false) return "Dry run · Motors disabled. Route previews only.";
  return nav?.motors_enabled === true ? "" : "Waiting for motor status.";
}
const cameraBaseUrl = "/camera";
const $ = (id) => document.getElementById(id);
// SVG uses its own XML namespace. This helper only builds the map drawing.
const ns = "http://www.w3.org/2000/svg";
let map,
  state,
  token,
  lastReceipt = "",
  pollBusy = false,
  serverClockOffset = 0;
let campusView;
let expoStops = [];
let selectedCheckpoint = "";
let routePreview;
let dispatchPending = false;
let arrivalPace = null;
let lastMissionState;

function selectCheckpoint(label) {
  selectedCheckpoint = label;
  routePreview = null;
  $("expo-destination").value = label;
  renderControls();
}
// Create a map element once; later status updates replace its attributes.
function svg(tag, attrs, parent) {
  const node = document.createElementNS(ns, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.append(node);
  return node;
}
// Labels are plain text so detector names/receipts cannot inject markup.
function setText(id, text) {
  $(id).textContent = text;
}
// Convert internal status identifiers into readable labels without changing data.
function nice(value) {
  return String(value || "waiting").replaceAll("_", " ");
}
// The laptop bridge holds the robot token; the browser uses its own session token.
async function post(value) {
  const response = await fetch("/api/commands", {
    method: "POST",
    signal: AbortSignal.timeout(3000),
    headers: { "Content-Type": "application/json", "X-Delivery-Token": token },
    body: JSON.stringify({ ...value, sent_at_unix_ms: Date.now() + serverClockOffset }),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Command failed");
  return result;
}
// Previewing is read-only. Ignore replies for a selection that has changed
// or a delivery that was confirmed while the request was in flight.
function syncRoutePreview(checkpoint) {
  if (!checkpoint) {
    routePreview = null;
    return;
  }
  // Replan if the robot has moved or turned during a return. Retry a failed
  // preview with a delay, never a dispatch. Ignore superseded responses.
  const now = performance.now();
  const pose = state?.mission?.pose;
  if (routePreview?.checkpoint === checkpoint) {
    const old = routePreview.pose;
    const moved = pose && old && (
      Math.hypot(pose.x_m - old.x_m, pose.y_m - old.y_m) > 0.25 ||
      Math.abs(pose.yaw_rad - old.yaw_rad) > 0.35);
    // A stationary robot still accumulates drift. Dispatch also rechecks on the Pi.
    const driftChanged = state?.localization_mode === "surveyed_odometry"
      && routePreview.result && now - routePreview.started >= 5000;
    const retry = driftChanged || (routePreview.error && now - routePreview.started >= 3000);
    if (!retry && !(routePreview.result && moved && now - routePreview.started >= 1000)) return;
  }
  const request = { checkpoint, pose, started: now };
  routePreview = request;
  fetch(`/api/route-preview?checkpoint=${encodeURIComponent(checkpoint)}`, { signal: AbortSignal.timeout(4000) })
    .then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Route preview unavailable");
      if (result.checkpoint !== checkpoint || !Array.isArray(result.route_pixels)
          || !result.route_pixels.length || !result.route_pixels.every((p) =>
            Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
          || !Number.isFinite(result.estimated_seconds) || result.estimated_seconds < 0)
        throw Error("Invalid route preview");
      request.result = result;
    })
    .catch((error) => { request.error = error.message; })
    .finally(() => {
      if (routePreview === request) renderControls();
    });
}

function paintRoute(result) {
  const points = result?.route_pixels || (state ? remainingDeliveryRoute(state) : []);
  if (campusView) campusView.drawRoute(points, !!result);
  else {
    const route = $("active-route-fallback");
    route.setAttribute("points", points.map((point) => point.join(",")).join(" "));
    route.setAttribute("stroke-dasharray", result ? "8 6" : "none");
  }
}

// The robot owns the countdown. Once it ends, a dispatch can replace a return.
function renderControls() {
  const mission = state?.mission;
  const active = ["en_route", "paused"].includes(mission?.state);
  const undo = mission?.state === "cancel_pending";
  const undoSeconds = Math.ceil(mission?.cancel_undo_remaining_s ?? 0);
  const locksDispatch = undo || (active && !mission.returning);
  const returning = mission?.returning && (active || mission.state === "return_pending");
  const connected = state?.ready && state.connection_ok && state.control_snapshot_age_s <= 3;
  const expoConnected = connected && state.map_id === "usf-expo-2026";
  syncRoutePreview(expoConnected && !locksDispatch && !state.localization_fault && selectedCheckpoint
    ? "EXPO-" + selectedCheckpoint : null);
  const planned = routePreview?.result;
  const warning = driveWarning(state);
  $("drive-warning").classList.toggle("hidden", !warning);
  setText("drive-warning", warning);
  $("expo-dispatch").disabled = !expoConnected || !selectedCheckpoint || locksDispatch
    || !!state?.localization_fault || dispatchPending || !!warning || !planned;
  setText("expo-dispatch-status", !connected
    ? "Waiting for the robot connection."
    : !expoConnected ? "The connected robot needs the Expo route map."
      : state.tracking_only ? "Start the delivery controller to place orders."
      : state.localization_fault ? "Holding · " + nice(state.localization_fault)
      : undo ? "New destinations unlock when the countdown ends."
      : planned ? `Estimated travel time · ${formatMinutes(planned.estimated_seconds)}` + (planned.estimated_seconds >= 1800 ? " · exceeds 30 min before stops" : "")
      : routePreview ? routePreview.error || "Finding the fastest route…"
      : returning ? "Send to a new checkpoint to redirect the robot."
      : active ? "A delivery is in progress." : "Choose a checkpoint to start a delivery.");
  paintRoute(planned);
  // Only a current delivery or its undo window has a cancellation action.
  const deliveryAction = $("cancel");
  const hasDeliveryAction = undo || (active && !mission.returning);
  deliveryAction.classList.toggle("hidden", !hasDeliveryAction);
  deliveryAction.disabled = !connected || !hasDeliveryAction || (undo && undoSeconds <= 0);
  deliveryAction.classList.toggle("undo-delivery", undo);
  deliveryAction.textContent = undo ? `Resume delivery (${undoSeconds}s)` : "Cancel delivery";
}

function checkpointLabel(id) {
  const stop = map.nodes.find((node) => node.id === id)
    || expoStops.find((node) => "EXPO-" + node.label === id);
  return stop ? `${stop.label || stop.id} · ${stop.name}` : id;
}
// Keep a display-only schematic available if Leaflet cannot initialize.
function buildMap(display) {
  const landmarks = [
    ["CHEMISTRY", 120, 76, 90, 23],
    ["SCIENCE CENTER", 70, 207, 67, 70],
    ["BIO-SCIENCE", 276, 157, 79, 76],
    ["ENGINEERING", 69, 434, 81, 80],
    ["CAS COMPLEX", 319, 412, 77, 63],
    ["ENGINEERING SOUTH", 226, 615, 170, 27],
  ];
  for (const [label, x, y, w, h] of landmarks) {
    svg(
      "rect",
      {
        x,
        y,
        width: w,
        height: h,
        rx: 3,
        fill: "var(--map-building)",
        stroke: "var(--line)",
        "stroke-width": 0.6,
      },
      $("landmarks"),
    );
    svg(
      "text",
      {
        x: x + w / 2,
        y: y + h / 2 + 2,
        "text-anchor": "middle",
        fill: "var(--map-label)",
        "font-size": 5.8,
        "letter-spacing": 0.4,
      },
      $("landmarks"),
    ).textContent = label;
  }
  svg(
    "text",
    { x: 254, y: 263, "text-anchor": "middle", fill: "var(--map-label)", "font-size": 9 },
    $("landmarks"),
  ).textContent = "UNSPECIFIC GRAVITY";
  svg(
    "circle",
    { cx: 222, cy: 266, r: 8, fill: "var(--map-building)", stroke: "var(--walkways)", "stroke-width": 1 },
    $("landmarks"),
  );
  if (!display?.expo_walkway) return;
  // Convert geographic map coordinates back into the schematic drawing frame.
  const [a, b, c] = display.latitude_coefficients;
  const [d, e, f] = display.longitude_coefficients;
  const determinant = a * e - b * d;
  const project = ([lat, lon]) => {
    const x = ((lat - c) * e - (lon - f) * b) / determinant;
    const y = (a * (lon - f) - d * (lat - c)) / determinant;
    return [x, y].join(",");
  };
  for (const path of [display.expo_walkway, ...display.expo_area_paths]) {
    svg("polyline", {
      points: path.latlngs.map(project).join(" "), fill: "none", stroke: "var(--walkways)",
      "stroke-width": 3, "stroke-linecap": "round", "stroke-linejoin": "round",
    }, $("routes"));
  }
  for (const stop of display.expo_checkpoints) {
    const [cx, cy] = stop.pixel;
    const dot = svg("circle", { cx, cy, r: 5, fill: "var(--checkpoint)", stroke: "var(--panel)" },
      $("expo-checkpoints-fallback"));
    svg("title", {}, dot).textContent = `${stop.label} · ${stop.name}`;
  }
}

// A delivery keeps its route while turning or held. Use the controller's
// next waypoint so past legs stay erased at crossings.
// Anchor the remaining line to the same live pose used by the robot icon.
function remainingDeliveryRoute(state) {
  const mission = state.mission;
  if (state.preview || !state.connection_ok || state.control_snapshot_age_s > 3
      || !["en_route", "paused"].includes(mission?.state)) return [];

  const points = mission.route_pixels;
  const next = mission.waypoint_index;
  const pose = mission.pose?.pixel;
  const validPixel = (point) => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite);
  if (!Array.isArray(points) || !Number.isInteger(next) || next < 1
      || next >= points.length || !validPixel(pose)) return [];
  const remaining = points.slice(next);
  return remaining.every(validPixel) ? [pose, ...remaining] : [];
}
function formatMinutes(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  if (seconds === 0) return "0 min";
  return seconds < 60 ? "<1 min" : `${Math.ceil(seconds / 60)} min`;
}

// Estimate travel time from distance left and a short moving-speed average.
function arrivalEstimate(snapshot, previousPace) {
  const mission = snapshot.mission;
  const nav = snapshot.navigation;
  if (snapshot.preview || !snapshot.connection_ok || snapshot.control_snapshot_age_s > 3) {
    return { text: "—", pace: null };
  }
  if (mission?.state === "arrived") return { text: "Arrived", pace: null };
  if (mission?.state === "returned") return { text: "Returned", pace: null };
  if (mission?.state === "return_pending") return { text: "Waiting", pace: null };
  if (mission?.state === "paused") return { text: "Paused", pace: null };
  if (mission?.state !== "en_route") return { text: "—", pace: null };

  // Wheel speed during a pivot or after a stop isn't forward progress.
  const speed = nav?.estimated_speed_mps;
  if (!["MOVE", "SLOW"].includes(nav?.state) || !Number.isFinite(speed) || speed <= 0.01
      || !Number.isFinite(mission.remaining_m) || mission.remaining_m < 0) {
    return { text: nav?.state === "TURN" ? "Turning" : "Waiting", pace: null };
  }
  const sameDelivery = previousPace?.destination === mission.destination;
  // Polling runs every 400 ms. Weight each sample lightly to smooth the
  // speed steps caused by counting photo-interrupter pulses.
  const metresPerSecond = sameDelivery ? 0.05 * speed + 0.95 * previousPace.speed : speed;
  const text = formatMinutes(mission.remaining_m / metresPerSecond);
  return { text, pace: { destination: mission.destination, speed: metresPerSecond } };
}

// Present the controller's latest snapshot. Never infer movement from a request
// receipt: display measured/estimated wheel telemetry and preserve unknowns.
function render() {
  if (state.tracking_only) videoLoaded = false;
  $("camera").classList.toggle("hidden", !!state.preview || !videoLoaded);
  $("camera-placeholder").classList.toggle("hidden", !state.preview && videoLoaded);
  setText(
    "camera-placeholder",
    state.preview
      ? "Camera connects when the Pi camera program is running"
      : state.tracking_only ? "Camera off during GPS tracking" : "Waiting for camera video",
  );
  const mission = state.mission,
    nav = state.navigation || {};
  const stale = state.control_snapshot_age_s > 3;
  document.querySelector(".environment").textContent = state.preview
    ? "UI PREVIEW / NO ROBOT"
    : state.tracking_only ? "GPS TRACKING ONLY" : "PI DELIVERY / LOCAL APP";
  $("connection").classList.toggle("online", !!state.connection_ok && !stale);
  $("connection").lastElementChild.textContent = state.preview
    ? "Preview · no robot"
    : stale
      ? "Controller paused / stale"
      : state.ready
        ? state.connection_ok
          ? "App link connected"
          : "App link interrupted"
        : "Loading robot";
  const source = campusView?.update(state);
  const surveyed = state.localization_mode === "surveyed_odometry";
  const budget = Number.isFinite(state.remaining_uncertainty_m)
    ? " · " + Math.max(0, state.remaining_uncertainty_m * 100).toFixed(1) + " cm error margin left" : "";
  setText("position-source", source === "gps" ? "Approximate GPS · display only"
    : source === "outside" ? "GPS outside the Expo area"
    : source === "off-path" ? "Robot stopped outside approved path"
    : source === "route" && surveyed ? "Surveyed start + wheels/gyro" + budget
    : source === "route" ? "Estimated position · GNSS + wheels/IMU" : "Waiting for position");
  const estimate = arrivalEstimate(state, arrivalPace);
  arrivalPace = estimate.pace;
  if (!mission) {
    renderControls();
    return;
  }
  const finished = ["arrived", "returned", "cancelled"].includes(mission.state);
  const awaitingOrder = finished || mission.state === "idle";
  setText("arrival-estimate", awaitingOrder ? "—" : estimate.text);
  if (mission.state === "cancel_pending" && lastMissionState !== "cancel_pending") {
    // The cancelled destination must not replace the automatic return on the map.
    selectCheckpoint("");
  }
  if (finished && lastMissionState !== mission.state) {
    // Release the old selection once. Later polls must preserve a new order choice.
    selectCheckpoint("");
    lastReceipt = "";
    setText("notice", "");
  }
  lastMissionState = mission.state;
  const undo = mission.state === "cancel_pending";
  const readyForOrder = state.ready && state.connection_ok && !stale
    && state.map_id === "usf-expo-2026" && !state.localization_fault && !driveWarning(state);
  const destination = checkpointLabel(mission.destination);
  const status = state.tracking_only ? "TRACKING" : driveWarning(state) ? "DISABLED" : undo ? "UNDO AVAILABLE"
    : awaitingOrder ? (readyForOrder ? "READY" : "WAITING")
      : mission.returning && mission.state === "en_route" ? "RETURNING"
      : mission.returning && mission.state === "paused" ? "RETURN PAUSED"
        : nice(mission.state).toUpperCase();
  setText("mission-state", status);
  setText("mission-title", state.tracking_only ? "GPS tracking only" : awaitingOrder
    ? (readyForOrder ? "Ready for a new order" : "Waiting for the robot")
    : destination || "Ready for a request");
  setText(
    "mission-reason",
    state.tracking_only ? "Position is approximate. Delivery controls are off."
      : mission.state === "arrived" && destination ? `Last delivery completed at ${destination}.`
      : mission.state === "returned" && destination ? `Returned to ${destination}.`
      : undo ? "Resume this delivery or let the robot head to the nearest checkpoint."
      : ["en_route", "return_pending"].includes(mission.state) && nav.state === "STOP"
        ? nice(nav.reason) : mission.reason,
  );
  $("remaining").replaceChildren(
    document.createTextNode(
      awaitingOrder || mission.state === "return_pending" ? "—" : mission.remaining_m.toFixed(1),
    ),
    Object.assign(document.createElement("span"), { textContent: " m" }),
  );
  const speed = stale || !nav.telemetry_fresh ? null : nav.estimated_speed_mps;
  $("speed").replaceChildren(
    document.createTextNode(typeof speed === "number" ? speed.toFixed(2) : "—"),
    Object.assign(document.createElement("span"), { textContent: " m/s" }),
  );
  $("robot-marker").classList.toggle("hidden", !mission.pose || stale || !!state.localization_fault);
  if (mission.pose && !stale && !state.localization_fault) {
    const p = mission.pose.pixel;
    $("robot-marker").classList.remove("hidden");
    $("robot-marker").setAttribute(
      "transform",
      `translate(${p[0]} ${p[1]}) rotate(${90 - (mission.pose.yaw_rad * 180) / Math.PI})`,
    );
  }
  setText(
    "safety",
    stale
      ? "Control data stale"
      : nav.esp32_emergency_mask
        ? "Emergency stop"
        : driveWarning(state) ? "Drive disabled" : nav.state === "MOVE"
          ? "Moving"
          : nice(nav.state),
  );
  setText("safety-detail", stale ? "Waiting for fresh telemetry"
    : nav.emergency_missing_echo?.length ? "Brake held · no clear echo from " + nav.emergency_missing_echo.join(", ")
    : nice(nav.reason));
  // Optional modem readings should never interrupt mission and map updates.
  const gnss = freshGps(state, true);
  const receiverName = state.gnss?.source || "GPS";
  const fixAge = gnss?.fix_age_s ?? state.modem?.fix_age_s;
  const fixAgeText = Number.isFinite(fixAge) ? `${fixAge.toFixed(1)} s` : "";

  setText(
    "gnss",
    stale
      ? "Waiting for current data"
      : gnss?.simulated ? "Simulated GPS · approximate"
      : gnss && (surveyed || state.tracking_only || state.localization_fault) ? "Approximate GPS"
      : state.tracking_only ? "Waiting for GPS"
      : state.localization_fault
        ? nice(state.localization_fault)
        : "Position available",
  );
  setText(
    "gnss-detail",
    gnss?.fix_available && Number.isFinite(gnss.latitude) && Number.isFinite(gnss.longitude)
      ? `${receiverName}: lat ${gnss.latitude.toFixed(6)}, lon ${gnss.longitude.toFixed(6)}${Number.isFinite(gnss.uncertainty_m) ? ` · ±${gnss.uncertainty_m.toFixed(1)} m` : ""}${fixAgeText ? ` · fix ${fixAgeText} old` : ""}`
      : surveyed ? "Waiting for a fresh GPS fix"
      : !stale && !state.localization_fault && mission.pose && Number.isFinite(mission.pose.uncertainty_m)
        ? `Fix age ${fixAgeText || "unavailable"} · Navigation estimate ±${mission.pose.uncertainty_m.toFixed(2)} m`
        : "Waiting for the GPS fix",
  );
  setText(
    "cellular",
    state.preview
      ? "Preview only"
      : state.faults?.cellular_offline
        ? "Offline"
        : state.connection_ok
          ? "App link available"
          : "Waiting for app link",
  );
  setText(
    "cellular-detail",
    state.simulation ? "Simulated app network link" : "Raspberry Pi OS network",
  );
  setText("fps", state.preview || state.tracking_only ? "NO CAMERA" : "PI CAMERA");
  const cameraAlert = state.camera_health?.alert;
  // Repeated downloads of an old JPEG do not prove the detector is running.
  const freshVision = Number.isFinite(nav.vision_age_s)
    && nav.vision_age_s + state.control_snapshot_age_s <= (nav.maximum_vision_age_s ?? CAMERA_STALE_S);
  const imageReady = videoLoaded && performance.now() - lastImageAt <= 2000;
  setText(
    "camera-status",
    state.preview
      ? "UI PREVIEW · NO ROBOT"
      : state.tracking_only ? "GPS ONLY" : stale
        ? "CAMERA STATUS STALE"
        : cameraAlert
          ? "ALERT · CAMERA BLOCKED"
          : !freshVision ? "CAMERA DATA STALE"
          : !imageReady ? "WAITING FOR VIDEO" : "PI CAMERA · LIVE",
  );
  const events = [...mission.events].reverse().slice(0, 6);
  $("activity").replaceChildren();
  if (!events.length)
    $("activity").textContent = "No delivery activity yet.";
  for (const event of events) {
    const row = document.createElement("div");
    row.className = "event";
    const title = document.createElement("span");
    title.textContent = `${nice(event.action)}${event.checkpoint ? " · Stop " + event.checkpoint : ""}`;
    const time = document.createElement("small");
    time.textContent = `${Math.max(0, Math.round(state.controller_time_s - event.time_s))} s ago`;
    row.append(title, time);
    $("activity").append(row);
  }
  for (const receipt of state.receipts || []) {
    if (receipt.request_id === lastReceipt) {
      if (receipt.status === "rejected") setText("notice", receipt.error);
      else if (receipt.status === "accepted")
        setText("notice", "Command accepted by the robot.");
    }
  }
  renderControls();
}
// One unique ID per intentional click. Do not automatically retry a dispatch
// after a connection loss, which could create an unintended later trip.
async function command(action) {
  const dispatching = action === "dispatch";
  if (dispatching) {
    if ($("expo-dispatch").disabled) return;
    dispatchPending = true;
    renderControls();
  }
  try {
    const request_id = crypto.randomUUID();
    lastReceipt = request_id;
    const result = await post({
      schema_version: 1,
      request_id,
      action,
      ...(dispatching ? { checkpoint: "EXPO-" + selectedCheckpoint } : {}),
    });
    setText(
      "notice",
      result.status === "queued"
        ? "Waiting for the robot to confirm…"
        : "Command received.",
    );
  } catch (e) {
    setText("notice", e.message);
  } finally {
    if (dispatching) {
      dispatchPending = false;
      renderControls();
    }
  }
}
// Keep at most one status poll in flight. HTTP failures disable motion controls
// and the Pi's independent heartbeat timeout holds the current mission.
async function poll() {
  if (pollBusy) return;
  pollBusy = true;
  try {
    const response = await fetch("/api/state", { signal: AbortSignal.timeout(2500) });
    if (!response.ok) throw Error("Robot connection unavailable");
    state = await response.json();
    // An offline launch may have loaded the preview map. Never dispatch
    // against a different survey. Reload once the Pi can supply its map.
    if (state.route_revision && map.route_revision !== state.route_revision) {
      const live = await fetch("/api/map", {signal: AbortSignal.timeout(2500)}).then(r => r.json());
      if (live.route_revision === state.route_revision) window.location.reload();
      throw Error("Waiting for current route map");
    }
    if (typeof state.server_time_ms === "number")
      serverClockOffset = state.server_time_ms - Date.now();
    render();
    // A successful render demonstrates that the operator has current state.
    // Do not require connection_ok here: the first heartbeat establishes it.
    if (!heartbeatPending && state.ready && !state.preview && state.mission
        && state.navigation && state.control_snapshot_age_s <= 3) {
      heartbeatPending = true;
      post({ action: "heartbeat" }).catch(() => {}).finally(() => { heartbeatPending = false; });
    }
  } catch (e) {
    campusView?.offline();
    arrivalPace = null;
    setText("arrival-estimate", "—");
    $("active-route-fallback").removeAttribute("points");
    $("connection").classList.remove("online");
    $("connection").lastElementChild.textContent = "Robot offline";
    setText("camera-status", "OFFLINE · connect the robot API");
    setText("safety", "No current telemetry");
    setText("safety-detail", "Robot motion unknown");
    setText("speed", "—");
    setText("remaining", "—");
    setText("mission-state", "OFFLINE");
    setText("mission-title", "Waiting for the robot");
    setText("mission-reason", "Check the Pi connection.");
    setText("position-source", "Position offline");
    setText("gnss", "Position unknown");
    setText("gnss-detail", "No current telemetry");
    setText("cellular", "App link unavailable");
    setText("notice", "");
    $("robot-marker").classList.add("hidden");
    state = null;
    renderControls();
  } finally {
    pollBusy = false;
  }
}
// Bootstrap the local session, synchronize command timestamps, then attach UI
// handlers. Only the robot API owns mission and motion decisions.
async function init() {
  const workspace = $("mission-workspace");
  const layoutOptions = $("workspace-view-options");
  const layoutButtons = layoutOptions.querySelectorAll("[data-layout]");
  let mapViewport;
  for (const button of layoutButtons) {
    button.addEventListener("click", () => {
      const layout = button.dataset.layout;
      if (layout === workspace.dataset.view) return;
      if (layout === "camera") mapViewport = campusView?.viewport();
      workspace.dataset.view = layout;
      for (const option of layoutButtons) {
        const active = option === button;
        option.classList.toggle("active", active);
        option.setAttribute("aria-pressed", String(active));
      }
      campusView?.resizeForLayout(layout === "map" ? mapViewport : undefined);
    });
  }
  // Keep options open while the user changes settings or reads feedback.
  const mapOptions = $("map-options");
  document.addEventListener("click", (event) => {
    if (mapOptions.open && !mapOptions.contains(event.target)) mapOptions.open = false;
  });
  mapOptions.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && mapOptions.open) {
      mapOptions.open = false;
      mapOptions.querySelector("summary").focus();
    }
  });
  try {
    const started = Date.now();
    let session;
    [map, session] = await Promise.all([
      fetch("/api/map").then((r) => r.json()),
      fetch("/api/session").then((r) => r.json()),
    ]);
    token = session.token;
    serverClockOffset = session.server_time_ms - (started + Date.now()) / 2;
    let display;
    try {
      display = await fetch("/map-display.json").then((response) => response.json());
      display = routeDisplay(display, map);
      expoStops = display.expo_checkpoints;
      for (const stop of expoStops) {
        const option = document.createElement("option");
        option.value = stop.label;
        option.textContent = `${stop.label} · ${stop.name}`;
        $("expo-destination").append(option);
      }
      const localFeatures = await fetch("/campus-local.geojson").then((response) => response.json());
      campusView = new CampusMap(display, localFeatures, selectCheckpoint);
    } catch (error) {
      buildMap(display);
      $("map-feedback").textContent = "Using schematic map · interactive map could not load";
      console.warn("Interactive map unavailable", error);
    }
    const parts = await fetch("/api/parts").then((r) => r.json());
    setText("component-count", String(parts.length));
    for (const part of parts) {
      const row = document.createElement("tr");
      for (const key of ["name", "quantity", "test"]) {
        const cell = document.createElement("td");
        cell.textContent = part[key];
        row.append(cell);
      }
      const cell = document.createElement("td");
      const badge = document.createElement("span");
      badge.className = `coverage ${part.kind}`;
      badge.textContent = part.coverage;
      cell.append(badge);
      row.append(cell);
      $("parts").append(row);
    }
    $("cancel").addEventListener("click", () => {
      if ($("cancel").disabled) return;
      command(state?.mission?.state === "cancel_pending" ? "undo_cancel" : "cancel");
    });
    $("expo-destination").addEventListener("change", (event) => selectCheckpoint(event.target.value));
    $("expo-dispatch").addEventListener("click", () => command("dispatch"));
    $("fit-map").addEventListener("click", () => campusView?.fit());
    document.querySelectorAll(".tab").forEach((button) =>
      button.addEventListener("click", () => {
        layoutOptions.classList.toggle("hidden", button.dataset.tab !== "overview");
        document
          .querySelectorAll(".tab")
          .forEach((b) => b.classList.toggle("active", b === button));
        document
          .querySelectorAll(".tab-panel")
          .forEach((p) => p.classList.toggle("hidden", p.id !== button.dataset.tab));
      }),
    );
    await poll();
    setInterval(poll, 400);
    // Image polling is independent of JSON control. No frames or commands queue.
    let nextImage;
    function refreshFrame() {
      clearTimeout(nextImage);
      nextImage = setTimeout(() => {
        if (state?.preview || state?.tracking_only) refreshFrame();
        else $("camera").src = `${cameraBaseUrl}/frame.jpg?t=${Date.now()}`;
      }, 100);
    }
    $("camera").addEventListener("load", () => {
      videoLoaded = true;
      lastImageAt = performance.now();
      refreshFrame();
    });
    $("camera").addEventListener("error", () => {
      videoLoaded = false;
      if (state && !state.preview) setText("camera-status", "VIDEO UNAVAILABLE");
      clearTimeout(nextImage);
      nextImage = setTimeout(refreshFrame, 1200);
    });
    refreshFrame();
  } catch (e) {
    setText("notice", `Could not initialize the app: ${e.message}`);
  }
}
init();
