# Chappa V3 — Defect Handoff

**Date:** 2026-11-29
**App:** Chappa V3 (Electron) — install root `C:\Program Files\Chappa V3`
**DSH checkout:** `C:\Program Files\Chappa V3\resources\dsh`
**Plugin under test:** `@chappa/core` v3 (files dated 2026-11-29 01:32, auto-updated mid-session)
**User config:** `C:\Users\shaki\.chappa\voice-config.json`

## Fix status

| Bug | Status | Commit |
|---|---|---|
| BUG-2 — Ultron mapped to the wrong Fish model | **FIXED** — Ultron preset now uses `06cfdb…` | `e2ca9b3` |
| BUG-4 (B) — HUD overlay covered every popup | **FIXED** — overlay `z-index` 2147483000 → 60 | `0687151` |
| BUG-6 — missing `edge-tts` cached for process lifetime | **FIXED** — 60s re-probe TTL | `e2ca9b3` |
| BUG-1 — no Fish API key configured | OPEN (configuration, not code): add the key in Voice Studio; the installer ships keyless Neural Edge as the fallback | — |
| BUG-2b — JARVIS preset spoke with Ultron's Fish model | **FIXED** in 3.0.5 — JARVIS uses Assimilis's `e13fa398…` | 3.0.5 |
| BUG-3 — TTS failures return HTTP 200 silently | **FIXED** in 3.0.5 — the HUD says once per reason which voice it fell back to and why | 3.0.5 |
| BUG-4 (A) — permission trigger disabled while locked | **VERIFIED** working in a browser on master: the menu opens above the HUD and Full access switches after its confirmation. Users kept the bug because every build reused the 3.0.4 release tag, so installed apps never updated; releases now take the version from `chappa-desktop/package.json` | 3.0.5 |
| BUG-9 — Local AI missing from the model picker and unable to answer | **FIXED** in 3.0.5 — the `chappa-local` adapter now implements the full LlmAdapter (providerInfo, resolveModel, prepareCall) and streams DeepSeek Harness chunks | 3.0.5 |
| BUG-5 — procedural core mask quality | OPEN | — |
| BUG-8 — silent Ollama install (no progress/log) | OPEN | — |
| BUG-7 — long MCP tool calls time out | OPEN (harness-side, not this repo) | — |

**Verification limits.** These edits were syntax-checked with `node --check` and reviewed by hand.
The monorepo test suite was **not** run: this machine has no `node_modules` for the workspace and
no spare disk to install them. Anyone touching these files should run `pnpm test` before release.

**Not deployed.** These commits change source only. The running install under
`C:\Program Files\Chappa V3` still carries the old preset mapping and the old `z-index`; the fixes
reach users on the next build/release, not by pulling `master`.
## Where the code lives (repo)

The installed app is built from this repository. Every path below exists here, and
`plugins/chappa-core/voice_core.mjs` is byte-identical to the installed copy (51,075 bytes),
so these bugs are present in source and should be fixed here, not in `Program Files`.

| Issue | Repo path |
|---|---|
| BUG-1, BUG-2, BUG-3, BUG-6, BUG-8 | `plugins/chappa-core/voice_core.mjs`, `plugins/chappa-core/local_llm.mjs` |
| BUG-3 (client), BUG-5 | `plugins/chappa-core/client/chappa-core.js` |
| BUG-4 (B) | `plugins/chappa-core/client/chappa-core.css` |
| BUG-4 (A) | `packages/…/dsh-client-ui-permission-presets` + `dsh-client-ui-conversation` |
## Constraints the fixer must know

1. **`C:\Program Files` is ACL-locked.** The app process is **not elevated** (`elevated: False`).
   Verified twice, including with the DSH sandbox fully lifted: `Set-Content` into the plugin
   directory returns *Access is denied*. Any fix here needs an Administrator run.
2. **App updates overwrite the plugin tree.** `voice_core.mjs` changed under us between
   sessions (39 KB → 51 KB; `FISH_MODELS` changed). Fixes applied only to the installed
   copy will be lost. Fix in the source repo, not in `Program Files`.
3. **User-level config survives updates**: `~/.chappa/voice-config.json` (0600).
4. **This machine has no free disk space** — do not clone the repo here.

---

## BUG-1 (P0) — Fish Audio TTS never runs; falls back to OS browser voice

**Symptom.** Replies are spoken in a generic OS voice, not Ultron. No error is shown in the UI.

**Evidence.** Live `getStatus()` from the plugin module:
```json
{ "tts": { "fish": { "keySet": false, "source": "none" },
           "edgeTts": false, "browserFallback": true } }
```

**Location.** `resources/dsh/node_modules/@chappa/core/voice_core.mjs`
- `resolveKey()` — env `FISH_AUDIO_API_KEY` / `FISH_API_KEY`, else `keys.fish` in config.
- `/api/tts` handler (~line 985-1030) — tries Fish → `edge-tts` → browser.

**Cause.** Chain is Fish → `edge-tts` → browser. Fish needs an API key (absent), `edge-tts`
is not installed (`detectEdgeTts()` returns `''`), so every request lands on the browser
fallback. This is **environment/configuration**, not a code crash — but the product gives
the user no way to tell that apart from a broken feature.

**Fix direction.** See BUG-3 (make the failure visible). Optionally bundle a default
free engine or ship `edge-tts` as a dependency.

**Verify.** `getStatus().tts.fish.keySet === true` and `POST /api/tts` returns
`content-type: audio/mpeg` with header `x-chappa-engine: fish:<model>`.

---

## BUG-2 (P0) — The Ultron voice id is assigned to the JARVIS preset

**Symptom.** Selecting "Ultron" does not produce the voice the user calls Ultron.

**Location.** `voice_core.mjs`, `VOICE_PRESETS` (lines 79-147):
```js
// line 81-83
id: 'ultron',  fishId: 'a0739d5765be4143a15dc37f91f19163'
// line 109-111
id: 'jarvis',  fishId: '06cfdb3653a4496983d6ad77f98cc184'
```

**Evidence.** Both ids resolve on Fish Audio, and both are Ultron models:
| fishId | Fish page title | Stats |
|---|---|---|
| `a0739d5765be4143a15dc37f91f19163` | "Ultron" | 12,999+ creators |
| `06cfdb3653a4496983d6ad77f98cc184` | "Ultron?" | 10,869 uses, 76 likes |

Source comment (line 74-78) claims JARVIS/Roamie ids come from Assimilis
`Elevedenbot/server/api/world_voice.py`. If `06cfdb…` is the Assimilis **Ultron** voice, the
preset *label* is wrong, and there is no JARVIS id at all.

**User's position:** `06cfdb3653a4496983d6ad77f98cc184` **is** the Ultron voice.

**Fix direction.** Decide the canonical mapping and make it explicit — e.g. `ultron` →
`06cfdb…`; either find a real JARVIS id or drop/rename that preset. Also update the
stale comment at line 74-78.

**Workaround already applied** (config only, survives updates): added a custom voice
`v-ultron` → `06cfdb3653a4496983d6ad77f98cc184` and set `settings.voiceId = "v-ultron"`.
Backup: `voice-config.json.bak-20261129-143505`.

---

## BUG-3 (P1) — TTS failures are silent (HTTP 200 + browser fallback)

**Location.** `/api/tts` handler returns `200` with a body instead of an error:
```json
{ "ok": false, "fallback": "browser", "voice": {...}, "text": "...",
  "reason": "No FISH_AUDIO_API_KEY set yet; using the browser voice" }
```
Client swallows it: `client/chappa-core.js` `speak()` (~line 939-951) checks
`r.ok && ct.startsWith('audio/')`, else silently calls `speakBrowser()`.

**Cause.** The `reason` field is generated but never surfaced — no toast, no console log,
nothing in the Voice Studio. A wrong voice therefore looks like a styling choice rather
than a failure.

**Fix direction.** Show the engine + failure reason in the UI (Voice Studio status row),
log the last TTS error, and don't return 200 for a failed synthesis.

---

## BUG-4 (P0) — Permission-mode dropdown does not open

**Symptom.** The composer shows the `Workspace Write` chip with a chevron; clicking does not
show the menu (Read Only / Workspace Write / Full access).

**Component.** `@deepseek-ai/dsh-client-ui-permission-presets`
`src/client/PermissionSelect.tsx`:
- line 97 — `if (selection === undefined || catalog === null) return null` (whole control absent)
- lines 168-176 — `<Menu ... side="top" portal anchor={button} />`
- line 182 — `disabled={locked || busy}` and `onClick={() => setOpen(!open)}`

**Two independent causes — not yet disambiguated:**

**(A) Trigger is disabled.** `locked` comes from
`@deepseek-ai/dsh-client-ui-conversation/src/client/skeleton/InputBar.tsx`:
```ts
// line 155-156
const disabled = removed || inert || !live || blocked !== undefined
const locked = disabled
// line 531
renderSlot('conversation.input.permission', { locked })
```
So a non-live session, an `inert`/removed session, or a blocked composer
(`blocked !== undefined`, e.g. a pending approval) disables the trigger. A *running* turn
does **not** set `locked` (`machineBusy` is separate).
A disabled button renders the chevron normally — exactly what the user sees.

**(B) Popup is painted underneath the Chappa HUD.** `@chappa/core`,
`client/chappa-core.css` line 16:
```css
#chappa-core-root { position: fixed; inset: 0; pointer-events: none; z-index: 2147483000; }
```
A full-viewport stacking layer at `z-index: 2147483000`, versus DSH popups at:
- `dsh-client-ui-commands/src/client/PopupSelectView.module.css:11` → `z-index: 100`
- `dsh-client-ui-input-trigger/src/client/MenuView.module.css:8` → `z-index: 100`
- `dsh-client-ui-approval/src/client/ApprovalPanel.module.css:92` → `z-index: 1100`

The overlay is `pointer-events: none`, so clicks still land, but any opaque HUD child
(dock, stage canvases from `createMask()` / `createMatrixRain()`) paints over the menu.

**Decisive test.** Click the chip. Chevron rotates ⇒ (B). Nothing moves ⇒ (A).

**Fix direction.**
- For (B): either lower `#chappa-core-root` to `z-index: 60` (above app chrome, below popups),
  or raise DSH popups above the HUD. Both files are in `Program Files`.
- For (A): make the disabled state visible (tooltip "session busy / not live"), and consider
  allowing permission changes during a run.

**Workaround (always works).** Type the slash command directly — the argument-bearing form
bypasses the picker: `/permission danger-full-access`. Valid machine values:
`read-only`, `workspace-write`, `danger-full-access`, `auto`.
(Bare `/permission` opens the slash picker instead.)

---

## BUG-5 (P2) — "Core" mask looks ugly / low quality

**Symptom.** The 3D hacker mask renders as a noisy red procedural face; user calls it ugly.

**Location.** `@chappa/core/client/chappa-core.js`
- `createMask(canvas, opts)` ~line 248 (procedural binary face, dpr-scaled, orbit rings)
- `createMatrixRain(canvas)` ~line 135
- markup: `.cc-stage-mask`, `.cc-stage-matrix` ~line 2121-2122

**Related settings.** `voice-config.json`: `maskEnabled: false`, `maskIntensity: 0.85`,
`theme: "crimson"`, `corePalette: "crimson"`.
Note `DEFAULT_SETTINGS.corePalette` changed from `'assimilis'` to `'crimson'` in the last update
(`voice_core.mjs:159`) — a likely regression in perceived quality.

**Fix direction.** Ship a higher-fidelity mask asset (the plugin supports custom `.obj` masks
via `~/.chappa/modules`), default `corePalette` back to `assimilis`, and/or lower default
`maskIntensity`. The procedural canvas face is the weakest visual asset in the product.

---

## BUG-6 (P2) — `edge-tts` detection result cached for process lifetime

**Location.** `voice_core.mjs` `detectEdgeTts()` — module-level `edgeProbe` memo:
```js
let edgeProbe = null;
export function detectEdgeTts() {
  if (edgeProbe) return edgeProbe;   // caches '' forever
```
**Cause.** If `edge-tts` is installed after launch, the empty result is cached and never
retried; recovery requires an app restart. Also, `edge-tts` resolves from the Electron
process PATH, which does not include
`%LOCALAPPDATA%\Programs\Python\Python313\Scripts` (Python 3.13.7 + pip are installed
there but not on PATH).
**Fix direction.** Add a TTL / explicit "Re-detect engines" button; support an absolute
path via `CHAPPA_EDGE_TTS` (env var already read) exposed in Voice Studio.

---

## BUG-7 (P2) — Long-running MCP tool calls time out with no way to retrieve output

**Symptom.** `hackingtool_install` and `hackingtool_run` for `maigret` return
`REQUEST_TIMEOUT`, although the underlying work completes (the install did succeed —
`maigret --help` worked on the next call). The scan result is unrecoverable.

**Impact.** Any catalog tool that runs longer than the MCP request timeout is effectively
unusable, and the agent cannot tell "timed out but running" from "failed".

**Fix direction.** Make `hackingtool_run` asynchronous (start → job id → poll), or stream
output to a file the agent can read.

---

## BUG-8 (P1) — One-click Ollama install gives no progress, no log, no exit record

**Symptom.** The 1-click local-model setup installs Ollama, but the user cannot tell whether it
is working or hung. Observed 2026-11-29: a ~1.95 GB install ran for more than 10 minutes with
no entry in the HUD log and no progress indication anywhere.

**Evidence (observed live).**
- Process chain spawned by the app: `node.exe` (DSH server) →
  `winget.exe install -e --id Ollama.Ollama --accept-package-agreements --accept-source-agreements --silent`
  → `OllamaSetup.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART` → `OllamaSetup.tmp`.
- Payload size from the setup command line `/SL5` field: `1,952,669,731` bytes.
- Install dir `%LOCALAPPDATA%\Programs\Ollama` grew 225 MB → 1,318 MB while the installer burned
  CPU continuously — genuinely working while appearing frozen.
- `~/.chappa/logs/desktop-host.log` had **no line** for the install (last write 12:35 PM;
  the install began 2:53 PM).

**Location.** `plugins/chappa-core/local_llm.mjs`
- `installOllamaOneClick()` line 649; winget spawn at lines 662-664.
- `ollamaInstallState` (line 602) does carry status strings ("Starting Ollama installer...",
  "Installing Ollama via winget..."), so state exists in memory — but it is coarse, carries no
  progress fraction, is never written to the HUD log, and the exit code is only reflected in an
  error string when the install fails (line 704).

**Fix direction.** Stream installer stdout/stderr into the HUD log; emit periodic progress
(downloaded bytes from the `WinGet` cache dir, or elapsed time against the known payload size);
record start time, exit code and duration per install; expose a cancel. At minimum log one line
on start and one on finish — a silent multi-GB install is otherwise indistinguishable from a hang.

**Related.** Same class of defect as BUG-3: the app does real work and tells the user nothing.
## Appendix A — Changes already made in this session

| Change | Where | Reversible |
|---|---|---|
| Added custom voice `v-ultron` → `06cfdb3653a4496983d6ad77f98cc184`; set `settings.voiceId` | `~/.chappa/voice-config.json` | Yes — backup `voice-config.json.bak-20261129-143505` |
| Patched HUD z-index `2147483000 → 60` (BUG-4B) | `default-workspace/chappa-fix/chappa-core.patched.css` — **staged, not applied** | n/a |
| Elevated apply script | `default-workspace/chappa-fix/apply-fix.ps1` | n/a |

## Appendix B — Things that are NOT bugs

- `holehe` reporting 118/121 sites as `[x]` — that is **rate limit**, not "account found".
  Only `[+]` means registered (office365, spotify, twitter for the tested address).
- Missing Fish key — expected; it is a paid/credit API. `s2.1-pro-free` was promotional
  through 2026-08-31 and has since expired, so the key needs credit for `s2.1-pro`.
- Shell network egress was blocked under `workspace-write` (PyPI, npm, Google all failed)
  and works under `danger-full-access`. That is sandbox policy, not a product defect.

---

## Appendix C — Staged patch for BUG-4 (B), NOT applied anywhere

Only valid if the chevron rotates on click. Apply only after confirming the cause.

``````diff
--- a/plugins/chappa-core/client/chappa-core.css
+++ b/plugins/chappa-core/client/chappa-core.css
@@
 #chappa-core-root {
   position: fixed;
   inset: 0;
   pointer-events: none;
-  z-index: 2147483000;
+  /* Was 2147483000, which covered every DeepSeek Harness popup (z-index 100-1250)
+   * with a full-viewport stacking layer. Kept above app chrome, below popups. */
+  z-index: 60;
   font: 500 12px/1.4 "JetBrains Mono", "SFMono-Regular", ui-monospace, Menlo, Consolas, monospace;
   color: var(--cc-text);
 }
``````

Tradeoff: at `z-index: 60` the HUD renders below the app toolbars (70/71). Corner elements are
unaffected; only overlap order with chrome changes. The alternative - raising DSH popups above
the HUD - touches the conversation/commands packages instead.