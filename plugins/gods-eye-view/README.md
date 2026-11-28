# @chappa/gods-eye-view — God's Eye View Plugin for DeepSeek Harness

Mounts the full upstream [`wearecyberrock/gods-eye-view`](https://github.com/wearecyberrock/gods-eye-view) photorealistic 3D Cesium globe, live geospatial intelligence providers, and all **30 real MCP tools** (plus the `ui://gods-eye-view/globe` MCP App panel resource) natively inside DeepSeek Harness.

## What You Get

The plugin exposes all 30 live tools from `gods-eye-view/server/mcp` under the `mcp__gods-eye-view__*` namespace:

* **Air & Maritime Tracking:** `aircraft_in_area`, `find_aircraft`, `get_aircraft_track`, `get_aircraft_info`, `vessels_in_area`, `find_vessel`, `get_vessel_track`
* **Space & Orbital:** `satellites_overhead`, `next_satellite_pass`, `get_recent_launches`, `get_recent_imagery`
* **Hazards & Weather:** `get_earthquakes`, `get_active_fires`, `get_fire_perimeters`, `get_cyclones`, `get_weather_map`, `get_bhote_koshi_flood`
* **Infrastructure & Ground Sensors:** `find_submarine_cables`, `find_infrastructure` (datacenters & dams), `find_military_installations`, `find_cctv_cameras`, `get_cctv_snapshot`, `find_alpr_cameras`, `get_traffic_flow`, `get_terrain_height`, `get_map_features`
* **Composite Intelligence & Live 3D Globe:** `situation_brief`, `military_awareness`, `show_in_gods_eye_view` (opens/links the live 3D Cesium globe with layers, camera, annotations, and visual style), plus `ui://gods-eye-view/globe`

The self-bootstrapping launcher (`gods_eye_mcp.mjs`) automatically reuses an already-running God's Eye View server (including Chappa V2's `http://127.0.0.1:14173`) or spawns the full built 3D globe automatically on `http://127.0.0.1:4173` and shuts it down cleanly when DeepSeek Harness exits.

## Quick Install

### Option A — One-command setup (builds full God's Eye View + registers profile)

**Linux / macOS / WSL:**
```sh
chmod +x plugins/gods-eye-view/install.sh
./plugins/gods-eye-view/install.sh --profile desktop
```

**Windows (PowerShell):**
```powershell
.\plugins\gods-eye-view\install.ps1 -Profile desktop
```

### Option B — Native DeepSeek Harness bundle (`dsh plugin add`)

First build the `app` submodule (`./plugins/gods-eye-view/install.sh --profile desktop` or `cd plugins/gods-eye-view/app && npm install && npm run build && npm run build:panel`), then register the bundle directly:

```sh
dsh plugin --profile desktop add ./plugins/gods-eye-view
```

`index.js` resolves `gods_eye_mcp.mjs` relative to the bundle directory automatically (no path rewriting needed) and registers the server on `ctx.mcpManager`, the packaged **`gods-eye-view` skill** (`skills/gods-eye-view/SKILL.md`) on `ctx.skills`, and concise model guidance on `ctx.systemPrompt`.

### Built-In DeepSeek Skill (`/gods-eye-view`)

The skill teaches DeepSeek Harness how to load and route all 30 God's Eye View tools and open interactive 3D Cesium globe links. It is available automatically through three discovery paths:

1. **Repo-level auto-discovery:** `.dsh/skills/gods-eye-view/SKILL.md` (loaded automatically by `dsh-skill-filesystem` whenever DeepSeek Harness runs in this repo).
2. **Plugin-bundled provider:** `plugins/gods-eye-view/skills/gods-eye-view/SKILL.md` registered on `ctx.skills` when installed via `dsh plugin add ./plugins/gods-eye-view`.
3. **User-global install:** `install.sh` and `install.ps1` also copy `SKILL.md` into `$DSH_HOME/skills/gods-eye-view/SKILL.md` so `/gods-eye-view` works in every workspace.

## Configuration (`cordis.patch.yml`)

| Option | Default | Description |
| --- | --- | --- |
| `toolLoading` | `on-demand` | `on-demand` keeps the prompt lean and loads tools via `mcp__gods-eye-view__load_tools`; set `eager` to expose all 30 tools on every turn. |
| `autoStart` | `true` | Automatically start the full God's Eye View Vite preview/dev server when none is listening. |
| `host` | `127.0.0.1` | Loopback bind host for auto-started God's Eye View. |
| `port` | `4173` | Port for auto-started God's Eye View. |
| `apiBase` | `""` | Explicit running God's Eye View URL (e.g. `http://127.0.0.1:14173` to share Chappa V2's instance). |
| `appDir` | `""` | Explicit path to a `wearecyberrock/gods-eye-view` checkout (defaults to `./app`). |
| `startupTimeoutMs` | `60000` | Timeout for initial MCP startup and tool discovery. |

## Optional Provider Keys

God's Eye View runs keyless on the Cesium/Esri 3D globe out of the box. For Google Photorealistic 3D Tiles, Street View, or Cesium Ion assets, add `GOOGLE_MAPS_API_KEY`, `CESIUM_ION_TOKEN`, or `MAPILLARY_CLIENT_TOKEN` in `plugins/gods-eye-view/app/.env` or through God's Eye View's Provider Settings UI.

## Try It

Restart DeepSeek Harness and ask:
* *"Run a situation brief over San Diego and show it in God's Eye View with military flights and ships turned on."*
* *"Which satellites are overhead Kingston, Jamaica right now?"*
* *"Find submarine cables and datacenters near Frankfurt and open the view on the 3D globe."*

## Testing

```sh
node --test plugins/gods-eye-view/test.mjs
```

## Licence & Attribution

This plugin wraps [`wearecyberrock/gods-eye-view`](https://github.com/wearecyberrock/gods-eye-view) (MIT Licence, Bilawal Sidhu). Upstream `LICENSE` and `THIRD_PARTY_NOTICES.md` remain unmodified inside `plugins/gods-eye-view/app/`.
