---
name: gods-eye-view
description: "Operate the God's Eye View plugin in DeepSeek Harness: query 30 live geospatial intelligence tools (flights, military aircraft, AIS ships, satellites, USGS earthquakes, NASA FIRMS fires, NOAA cyclones & weather radar, orbital launches, submarine cables, datacenters, dams, CCTV snapshots, ALPR, traffic, satellite imagery, terrain, military bases) and open interactive 3D Cesium globe views."
whenToUse: "Use when the user asks about live flights, ships, satellites, earthquakes, wildfires, cyclones, weather radar, launches, submarine cables, datacenters, CCTV cameras, military activity, terrain elevation, a geospatial situation brief, or wants to inspect a place on the 3D God's Eye View globe."
user-invocable: true
disable-model-invocation: false
---

# God's Eye View in DeepSeek Harness

Use the **God's Eye View plugin** (`@chappa/gods-eye-view`) to query live public geospatial intelligence feeds and open interactive 3D Cesium globe views for the user. In user-facing replies, refer to it as the **God's Eye View plugin** rather than raw MCP plumbing.

## 1. Check and Load Tools

Tools are registered under the `mcp__gods-eye-view__*` namespace:

* If `mcp__gods-eye-view__load_tools` is in your tool list (`toolLoading: on-demand`), call it first with the exact tool names you need from the catalog below.
* If `mcp__gods-eye-view__*` tools are already directly in your tool list (`toolLoading: eager`), call them directly.
* If **no** `mcp__gods-eye-view__*` tools exist in the session, tell the user the plugin is not enabled in this profile yet and give them the one-command setup:
  * **Windows (PowerShell):** `.\plugins\gods-eye-view\install.ps1 -Profile desktop`
  * **Linux / macOS / WSL:** `./plugins/gods-eye-view/install.sh --profile desktop`
  * **DSH CLI bundle:** `dsh plugin --profile desktop add ./plugins/gods-eye-view`

## 2. Choose the Right Tools

All location tools accept an `area` (place name, bounding box, or `{ lat, lon, radius_km }`). Always inspect `truncated` and `total` before claiming a list is exhaustive.

### Composite Briefings (Start Here for Broad Area Questions)
* `mcp__gods-eye-view__situation_brief` — single-call overview of an area: weather, earthquakes, active fires, overhead aircraft, vessels, and hazards.
* `mcp__gods-eye-view__military_awareness` — military aircraft, nearby military installations, and tactical context around a location.

### Air & Maritime Tracking
* `mcp__gods-eye-view__aircraft_in_area` — live aircraft in an area (optionally military-only).
* `mcp__gods-eye-view__find_aircraft` — locate an aircraft globally by callsign, ICAO 24-bit hex, or registration.
* `mcp__gods-eye-view__get_aircraft_track` / `mcp__gods-eye-view__get_aircraft_info` — flight track history, aircraft type, registration, and route.
* `mcp__gods-eye-view__vessels_in_area` — live AIS ships in an area.
* `mcp__gods-eye-view__find_vessel` / `mcp__gods-eye-view__get_vessel_track` — locate ships globally by MMSI, IMO, or name and pull recent track positions.

### Space & Orbital
* `mcp__gods-eye-view__satellites_overhead` — satellites currently above an observer by group, sorted by elevation.
* `mcp__gods-eye-view__next_satellite_pass` — upcoming rise, peak, and set times for a named satellite.
* `mcp__gods-eye-view__get_recent_launches` — recent orbital launches from Launch Library 2 (last 30 days).
* `mcp__gods-eye-view__get_recent_imagery` — most recent clear NASA HLS satellite image of an area.

### Hazards, Weather & Natural Events
* `mcp__gods-eye-view__get_earthquakes` — USGS M2.5+ earthquakes (last 24 hours).
* `mcp__gods-eye-view__get_active_fires` — NASA FIRMS thermal detections (last 24 hours).
* `mcp__gods-eye-view__get_fire_perimeters` — mapped US WFIGS wildfire perimeters.
* `mcp__gods-eye-view__get_cyclones` — active NOAA NHC/CPHC tropical cyclones.
* `mcp__gods-eye-view__get_weather_map` — NOAA weather radar / satellite overlay image.
* `mcp__gods-eye-view__get_bhote_koshi_flood` — Bhote Koshi outburst flood dataset.

### Infrastructure, Ground Sensors & Terrain
* `mcp__gods-eye-view__find_submarine_cables` — TeleGeography undersea telecom cables and landing points.
* `mcp__gods-eye-view__find_infrastructure` — OpenStreetMap datacenters (with operator/capacity) and dams (with river/output).
* `mcp__gods-eye-view__find_military_installations` — mapped military installations within an area (up to 10° × 10°).
* `mcp__gods-eye-view__find_cctv_cameras` / `mcp__gods-eye-view__get_cctv_snapshot` — public traffic/city cameras and live snapshots.
* `mcp__gods-eye-view__find_alpr_cameras` — OSM-mapped ALPR cameras (US/Canada).
* `mcp__gods-eye-view__get_traffic_flow` — live TomTom city traffic flow.
* `mcp__gods-eye-view__get_terrain_height` — ground elevation (geoid & ellipsoid) for up to 20 points.
* `mcp__gods-eye-view__get_map_features` — administrative regions and named OSM features at a point.

## 3. Always Render the Live 3D Globe When Showing an Area

Whenever a query returns `data.view` or the user asks to see a place, tracks, cables, or incidents on the globe:

1. Call `mcp__gods-eye-view__show_in_gods_eye_view` passing the returned `view` (or explicit `area` / `camera`) plus any requested `layers` (for example `flights`, `military`, `ships`, `satellites`, `earthquakes`, `fires`, `telegeography-submarine-cables`, `cctv`), `style` (`normal`, `crt`, `nvg`, `flir`), `follow`, `annotations`, or `street_level`.
2. Include the clickable URL returned in `structuredContent.url` in your final response so the operator can immediately open or pop out the interactive 3D Cesium globe.
3. Keep tool outputs factual: report exact counts, timestamps, coordinates, and note whenever `truncated: true` or an upstream feed returned unavailable.

## 4. Optional Provider Keys & Sharing

* God's Eye View works keyless on the Cesium/Esri 3D globe out of the box.
* If the user asks for Google Photorealistic 3D Tiles, Google Street View, or Mapillary/Cesium Ion layers and a tool reports a missing key, advise adding `GOOGLE_MAPS_API_KEY`, `CESIUM_ION_TOKEN`, or `MAPILLARY_CLIENT_TOKEN` in `plugins/gods-eye-view/app/.env` or Provider Settings — never ask them to paste secrets into chat.
* Do not call `mcp__gods-eye-view__panel_request` directly; it is reserved for the embedded `ui://gods-eye-view/globe` MCP App panel.
