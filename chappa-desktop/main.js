/**
 * Chappa V3 Desktop Shell (Electron) — Full DeepSeek Harness + All 6 Chappa V3 Plugins.
 *
 * Launches the bundled DeepSeek Harness Web/Desktop Host (`dsh web --no-open --patch <overlay>`)
 * with all Chappa V3 capabilities pre-mounted (`@chappa/core`, Full God's Eye View 3D Cesium,
 * Full Vigil AI SOC, Threat Intel, Telemetry Ingest, 315-tool HackingTool catalog, Interactive
 * Streaming Ubuntu/WSL/PowerShell Terminal, and Assimilis Hologram HUD), plus built-in GitHub
 * Releases semver auto-update checks modeled after Jahtaria Visa Intelligence.
 */

const { app, BrowserWindow, Menu, shell, dialog, ipcMain } = require("electron");
const { spawn, spawnSync } = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");
const net = require("net");
const http = require("http");
const https = require("https");

const REPO_ROOT = path.resolve(__dirname, "..");
const RELEASES_API =
  "https://api.github.com/repos/wearecyberrock/chappa-V3-deepseek-harness/releases?per_page=8";
const RELEASES_PAGE =
  "https://github.com/wearecyberrock/chappa-V3-deepseek-harness/releases";

let hostProc = null;
let mainWindow = null;
let activeAppUrl = "";

function chappaHome() {
  const dir = process.env.CHAPPA_HOME || path.join(os.homedir(), ".chappa");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function dshHome() {
  const dir = process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function logsDir() {
  const dir = path.join(chappaHome(), "logs");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function parseSemver(tag) {
  const m = String(tag || "").match(/(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
}

function isNewerVersion(remoteTag, currentVersion) {
  const r = parseSemver(remoteTag);
  const c = parseSemver(currentVersion);
  for (let i = 0; i < 3; i++) {
    if (r[i] > c[i]) return true;
    if (r[i] < c[i]) return false;
  }
  return false;
}

function checkForUpdates(manual = false) {
  const currentVersion = app.getVersion();
  const req = https.get(
    RELEASES_API,
    {
      headers: {
        "User-Agent": `Chappa-V3-Desktop/${currentVersion}`,
        Accept: "application/vnd.github+json",
      },
      timeout: 10000,
    },
    (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => {
        try {
          if (res.statusCode !== 200) throw new Error(`HTTP ${res.statusCode}`);
          const list = JSON.parse(body);
          if (!Array.isArray(list) || !list.length) {
            throw new Error("No releases published yet");
          }
          // Only Chappa's own installer counts: this repository may also publish DeepSeek Harness releases.
          const isChappaSetup = (a) => /^chappa-v3-setup-.*\.exe$/i.test(String(a.name || ""));
          const newest = list.find(
            (r) => !r.draft && Array.isArray(r.assets) && r.assets.some(isChappaSetup)
          );
          if (!newest) {
            if (manual) {
              dialog.showMessageBox(mainWindow || undefined, {
                type: "info",
                title: "Chappa V3",
                message: "No Chappa V3 installer has been published yet.",
              });
            }
            return;
          }
          const exeAsset = (newest.assets || []).find(isChappaSetup);

          if (isNewerVersion(newest.tag_name, currentVersion)) {
            dialog
              .showMessageBox(mainWindow || undefined, {
                type: "info",
                buttons: ["Download Update Now", "Release Notes", "Later"],
                defaultId: 0,
                cancelId: 2,
                title: "Update Available — Chappa V3",
                message: `Chappa V3 ${newest.tag_name} is available! (Current: v${currentVersion})`,
                detail:
                  "Download and run the new Chappa-V3-Setup.exe right over your current install. Your DeepSeek sessions (~/.dsh), Voice keys, PostgreSQL Vigil SOC database, and ~/.chappa modules are preserved automatically.",
              })
              .then(({ response }) => {
                if (response === 0) {
                  shell.openExternal(
                    (exeAsset && exeAsset.browser_download_url) ||
                      newest.html_url ||
                      RELEASES_PAGE
                  );
                } else if (response === 1) {
                  shell.openExternal(newest.html_url || RELEASES_PAGE);
                }
              });
          } else if (manual) {
            dialog.showMessageBox(mainWindow || undefined, {
              type: "info",
              title: "Chappa V3 is Up to Date",
              message: `You are running the latest version (v${currentVersion}).`,
              detail: `Latest release on GitHub: ${newest.tag_name || currentVersion}`,
            });
          }
        } catch (err) {
          if (manual) {
            dialog.showMessageBox(mainWindow || undefined, {
              type: "warning",
              title: "Update Check Failed",
              message: "Could not check GitHub Releases right now.",
              detail: err.message,
            });
          }
        }
      });
    }
  );
  req.on("error", (err) => {
    if (manual) {
      dialog.showMessageBox(mainWindow || undefined, {
        type: "warning",
        title: "Update Check Failed",
        message: "Could not reach GitHub Releases.",
        detail: err.message,
      });
    }
  });
}

function findFreePort(preferred) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.once("error", () => {
      const s2 = net.createServer();
      s2.unref();
      s2.listen(0, "127.0.0.1", () => {
        const p = s2.address().port;
        s2.close(() => resolve(p));
      });
    });
    srv.listen(preferred, "127.0.0.1", () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

function resolvePaths() {
  const isWin = process.platform === "win32";
  if (app.isPackaged) {
    const res = process.resourcesPath;
    const bundledNode = path.join(res, "node", isWin ? "node.exe" : "node");
    return {
      nodeBin: fs.existsSync(bundledNode) ? bundledNode : process.execPath,
      dshDir: path.join(res, "dsh"),
      dshBin: path.join(res, "dsh", "lib", "bin.js"),
      pluginsDir: path.join(res, "plugins"),
    };
  }
  return {
    nodeBin: isWin ? "node.exe" : "node",
    dshDir: path.join(REPO_ROOT, "apps", "cli"),
    dshBin: path.join(REPO_ROOT, "apps", "cli", "lib", "bin.js"),
    pluginsDir: path.join(REPO_ROOT, "plugins"),
  };
}

function syncChappaSkills(pluginsDir) {
  const skillRoot = path.join(dshHome(), "skills");
  fs.mkdirSync(skillRoot, { recursive: true });
  const mapping = [
    ["chappa-core", "chappa-core"],
    ["gods-eye-view", "gods-eye-view"],
    ["vigil", "vigil"],
    ["threat-intel", "threat-intel"],
    ["telemetry-ingest", "telemetry-ingest"],
    ["hackingtool", "hackingtool"],
  ];
  for (const [pluginName, skillName] of mapping) {
    const src = path.join(pluginsDir, pluginName, "skills", skillName, "SKILL.md");
    if (!fs.existsSync(src)) continue;
    const dstDir = path.join(skillRoot, skillName);
    fs.mkdirSync(dstDir, { recursive: true });
    try {
      fs.copyFileSync(src, path.join(dstDir, "SKILL.md"));
    } catch {
      // Non-fatal if user locked the skill file.
    }
  }
}

/**
 * Tell other agents how to run this Chappa: `plugins/chappa-core/agent_mcp.mjs` (the `chappa-agent` MCP server that
 * Claude Code, Codex or Assimilis add) reads `~/.chappa/chappa-runtime.json` to start `dsh headless` with every Chappa
 * plugin. Their runs use a copy of the overlay that does not auto-start God's Eye and Vigil (the desktop app owns those).
 * @param {{ nodeBin: string, dshBin: string, dshDir: string, pluginsDir: string }} paths - Resolved app paths.
 * @param {string} overlayYaml - The desktop overlay.
 */
function writeChappaRuntimeFile(paths, overlayYaml) {
  try {
    const agentOverlay = path.join(chappaHome(), "chappa-v3-agent-overlay.yml");
    fs.writeFileSync(agentOverlay, overlayYaml.replace(/autoStart(Web)?: true/g, "autoStart$1: false"), { encoding: "utf8", mode: 0o600 });
    const env = buildHostEnv(paths);
    const keep = ["CHAPPA_HOME", "DSH_HOME", "CHAPPA_PLUGINS_DIR", "CHAPPA_HACKINGTOOL_CATALOG", "GODSEYE_DIR", "GODSEYE_PORT",
      "VIGIL_APP_DIR", "VIGIL_PORT", "CHAPPA_GODSEYE_PORT", "CHAPPA_VIGIL_PORT"];
    const runtime = {
      nodeBin: paths.nodeBin,
      dshBin: paths.dshBin,
      dshDir: paths.dshDir,
      overlay: agentOverlay,
      agentMcp: path.join(paths.dshDir, "node_modules", "@chappa", "core", "agent_mcp.mjs"),
      env: Object.fromEntries(keep.filter((k) => env[k]).map((k) => [k, String(env[k])])),
      version: app.getVersion(),
    };
    fs.writeFileSync(path.join(chappaHome(), "chappa-runtime.json"), JSON.stringify(runtime, null, 2), { encoding: "utf8", mode: 0o600 });
  } catch (err) {
    console.warn("[chappa] could not write chappa-runtime.json:", err && err.message);
  }
}

function writeChappaOverlayYaml(paths) {
  const overlayPath = path.join(chappaHome(), "chappa-v3-overlay.yml");
  const godsDir = JSON.stringify(path.join(paths.pluginsDir, "gods-eye-view", "app"));
  const vigilDir = JSON.stringify(path.join(paths.pluginsDir, "vigil", "app"));
  const yaml = `# Auto-managed by Chappa V3 Desktop — keeps raw base DeepSeek UI + DeepSeek Login + Antigravity Shared Models + all Chappa V3 capabilities.
- insert:
    - id: chappa-core
      name: '@chappa/core'
      config:
        basePath: /chappa-core
        theme: 'off'
    - id: gods-eye-view
      name: '@chappa/gods-eye-view'
      config:
        toolLoading: on-demand
        autoStart: true
        appDir: ${godsDir}
        host: 127.0.0.1
        port: 14173
        startupTimeoutMs: 60000
    - id: vigil
      name: '@chappa/vigil'
      config:
        toolLoading: on-demand
        autoStart: true
        autoStartWeb: true
        appDir: ${vigilDir}
        host: 127.0.0.1
        port: 16987
        startupTimeoutMs: 90000
    - id: threat-intel
      name: '@chappa/threat-intel'
      config:
        toolLoading: on-demand
        cacheTtlMs: 900000
        timeoutMs: 10000
        startupTimeoutMs: 30000
    - id: telemetry-ingest
      name: '@chappa/telemetry-ingest'
      config:
        toolLoading: on-demand
        vigilUrl: http://127.0.0.1:16987
        bridgeUrl: http://127.0.0.1:6988
        startupTimeoutMs: 30000
`;
  fs.writeFileSync(overlayPath, yaml, { encoding: "utf8", mode: 0o600 });
  writeChappaRuntimeFile(paths, yaml);
  return overlayPath;
}

function probeHttp(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      // Strictly require 2xx — NEVER treat 401 Unauthorized as ready, otherwise we race ahead
      // of dsh web printing its ?token=<launchToken> auto-login URL and hit the Pairing screen.
      resolve(res.statusCode >= 200 && res.statusCode < 300);
    });
    req.on("error", () => resolve(false));
    req.setTimeout(1200, () => {
      req.destroy();
      resolve(false);
    });
  });
}

function buildHostEnv(paths) {
  const godsDir = path.join(paths.pluginsDir, "gods-eye-view", "app");
  const vigilDir = path.join(paths.pluginsDir, "vigil", "app");
  const catalogFile = path.join(paths.pluginsDir, "hackingtool", "tools_catalog.json");
  const nodeDir = path.dirname(paths.nodeBin);
  return {
    ...process.env,
    PATH: `${nodeDir}${path.delimiter}${process.env.PATH || ""}`,
    CHAPPA_HOME: chappaHome(),
    DSH_HOME: dshHome(),
    CHAPPA_PLUGINS_DIR: paths.pluginsDir,
    CHAPPA_HACKINGTOOL_CATALOG: catalogFile,
    GODSEYE_DIR: godsDir,
    GODSEYE_PORT: process.env.GODSEYE_PORT || "14173",
    VIGIL_APP_DIR: vigilDir,
    VIGIL_PORT: process.env.VIGIL_PORT || "16987",
    CHAPPA_GODSEYE_PORT: process.env.CHAPPA_GODSEYE_PORT || "14173",
    CHAPPA_VIGIL_PORT: process.env.CHAPPA_VIGIL_PORT || "16987",
  };
}

function startFullDeepSeekHarness(paths, port) {
  return new Promise((resolve, reject) => {
    const overlayPath = writeChappaOverlayYaml(paths);
    const logPath = path.join(logsDir(), "desktop-host.log");
    const logStream = fs.createWriteStream(logPath, { flags: "a" });
    const env = buildHostEnv(paths);
    // CRITICAL: launcher flags (--patch <overlay>) MUST come BEFORE inner web-app flags
    // (--no-open --host --port), per apps/cli/src/args.ts.
    const args = [
      paths.dshBin,
      "web",
      "--patch",
      overlayPath,
      "--no-open",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
    ];

    logStream.write(
      `\n[${new Date().toISOString()}] Launching Full DeepSeek Harness + Chappa V3: ${paths.nodeBin} ${args.join(" ")}\n`
    );

    const child = spawn(paths.nodeBin, args, {
      cwd: paths.dshDir,
      env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    hostProc = child;

    let settled = false;
    let detectedUrl = "";
    let recentOutput = "";
    let lineBuf = "";
    let flushTimer = null;
    const ansiRe = /\x1b\[[0-9;]*m/g;
    // Always match the full owner-authenticated ?token= launch URL so Electron exchanges the
    // session cookie automatically and lands straight inside DeepSeek (no "Connect to this Host").
    const tokenUrlRe = /(https?:\/\/127\.0\.0\.1:\d+\/\?[^\s"'<>]*token=[A-Za-z0-9._~-]+)/i;

    const finish = (url) => {
      if (settled) return;
      settled = true;
      clearInterval(poller);
      clearTimeout(timer);
      if (flushTimer) clearTimeout(flushTimer);
      resolve(url);
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearInterval(poller);
      clearTimeout(timer);
      if (flushTimer) clearTimeout(flushTimer);
      reject(err);
    };

    const scanLine = (line) => {
      const m = tokenUrlRe.exec(line);
      if (m && m[1]) {
        detectedUrl = m[1].replace(/[.,;)]+$/, "");
        finish(detectedUrl);
      }
    };

    const handleChunk = (buf) => {
      const txt = buf.toString("utf8");
      logStream.write(txt);
      const clean = txt.replace(ansiRe, "");
      recentOutput = (recentOutput + clean).slice(-2400);
      lineBuf += clean;
      let nl = lineBuf.indexOf("\n");
      while (nl !== -1) {
        const line = lineBuf.slice(0, nl);
        lineBuf = lineBuf.slice(nl + 1);
        scanLine(line);
        nl = lineBuf.indexOf("\n");
      }
      if (!settled && lineBuf.includes("token=")) {
        if (flushTimer) clearTimeout(flushTimer);
        flushTimer = setTimeout(() => {
          scanLine(lineBuf);
        }, 250);
      }
    };

    if (child.stdout) child.stdout.on("data", handleChunk);
    if (child.stderr) child.stderr.on("data", handleChunk);

    child.once("error", (err) => fail(err));
    child.once("exit", (code) => {
      if (!settled) {
        const tail = recentOutput.trim().split(/\r?\n/).slice(-8).join("\n");
        fail(
          new Error(
            `DeepSeek Harness exited early with code ${code}${tail ? `\n\n${tail}` : ""}`
          )
        );
      }
    });

    // Only falls back to unauthenticated URL if the server explicitly answers HTTP 200 without auth.
    const fallbackBase = `http://127.0.0.1:${port}/`;
    const poller = setInterval(async () => {
      if (detectedUrl) return finish(detectedUrl);
      if (await probeHttp(`${fallbackBase}chappa-core/api/status`)) {
        finish(fallbackBase);
      }
    }, 1000);

    const timer = setTimeout(() => {
      fail(new Error(`Timed out waiting for DeepSeek Harness web server (log: ${logPath})`));
    }, 55000);
  });
}

function startFallbackChappaCore(paths, port) {
  return new Promise((resolve, reject) => {
    const serverScript = path.join(paths.pluginsDir, "chappa-core", "server.mjs");
    const env = {
      ...buildHostEnv(paths),
      CHAPPA_CORE_HOST: "127.0.0.1",
      CHAPPA_CORE_PORT: String(port),
    };
    const child = spawn(paths.nodeBin, [serverScript], {
      cwd: path.dirname(serverScript),
      env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    hostProc = child;
    const target = `http://127.0.0.1:${port}/chappa-core/`;
    let tries = 40;
    const tick = async () => {
      if (await probeHttp(`http://127.0.0.1:${port}/chappa-core/api/status`)) {
        return resolve(target);
      }
      if (--tries <= 0) return reject(new Error("Chappa Core fallback server did not respond"));
      setTimeout(tick, 300);
    };
    child.once("error", reject);
    tick();
  });
}

function runInPage(js) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.executeJavaScript(js).catch(() => {});
  }
}

function buildMenu() {
  const template = [
    {
      label: "Chappa V3",
      submenu: [
        { label: "Check for Updates...", click: () => checkForUpdates(true) },
        { type: "separator" },
        { label: "Open Chappa Data & Modules (~/.chappa)", click: () => shell.openPath(chappaHome()) },
        { label: "Open DeepSeek Data (~/.dsh)", click: () => shell.openPath(dshHome()) },
        { label: "Open Host Logs Folder", click: () => shell.openPath(logsDir()) },
        { type: "separator" },
        { role: "reload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "Modes",
      submenu: [
        { label: "Raw Native DeepSeek Harness", accelerator: "Alt+1", click: () => runInPage("window.ChappaCore && window.ChappaCore.openView('chat')") },
        { label: "Assimilis 3D Particle Core", accelerator: "Alt+C", click: () => runInPage("window.ChappaCore && window.ChappaCore.openView('core')") },
        { label: "Full God's Eye View (Cesium 3D)", accelerator: "Alt+G", click: () => runInPage("window.ChappaCore && window.ChappaCore.openView('godseye')") },
        { label: "Full Vigil AI SOC", accelerator: "Alt+S", click: () => runInPage("window.ChappaCore && window.ChappaCore.openView('vigil')") },
        { label: "Interactive Streaming Terminal", accelerator: "Alt+T", click: () => runInPage("window.ChappaCore && window.ChappaCore.openView('terminal')") },
        { type: "separator" },
        { label: "Antigravity Shared Models", click: () => runInPage("window.ChappaCore && window.ChappaCore.openOps(true, 'antigravity')") },
        { label: "315 HackingTools Vault", click: () => runInPage("window.ChappaCore && window.ChappaCore.openOps(true, 'tools')") },
        { label: "Ops & Runtime Supervisor", accelerator: "Alt+X", click: () => runInPage("window.ChappaCore && window.ChappaCore.openOps(true, 'runtime')") },
        { label: "Voice & HUD Studio", accelerator: "Alt+V", click: () => runInPage("window.ChappaCore && window.ChappaCore.openStudio(true)") },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  const iconFile = path.join(
    __dirname,
    "build",
    process.platform === "win32" ? "icon.ico" : "icon.png"
  );
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1080,
    minHeight: 720,
    title: "Chappa V3 — Raw DeepSeek Harness · Antigravity · Assimilis Core · God's Eye · Vigil SOC",
    icon: fs.existsSync(iconFile) ? iconFile : undefined,
    backgroundColor: "#0c0e14",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      plugins: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (activeAppUrl && url.startsWith(new URL(activeAppUrl).origin)) {
      return { action: "allow" };
    }
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.loadURL(
    "data:text/html;charset=utf-8," +
      encodeURIComponent(`<!doctype html><html><body style="margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 45%,#15122b 0%,#090a10 72%);color:#f3f5fa;font-family:Segoe UI,system-ui,sans-serif;">
        <div style="font-size:11px;letter-spacing:0.24em;color:#a78bfa;font-weight:700;margin-bottom:10px;">AGENTSAR // CYBERROCK</div>
        <div style="font-size:28px;font-weight:800;letter-spacing:0.12em;">CHAPPA V3</div>
        <div style="font-size:13px;color:#9aa3b5;margin-top:8px;">Booting Raw DeepSeek Harness + DeepSeek Login + Antigravity Shared Models + Assimilis Core...</div>
        <div style="margin-top:22px;width:220px;height:4px;background:rgba(139,92,246,0.2);border-radius:99px;overflow:hidden;">
          <div style="width:65%;height:100%;background:linear-gradient(90deg,#4d6bfe,#8b5cf6,#38bdf8);border-radius:99px;"></div>
        </div>
      </body></html>`)
  );
}

ipcMain.handle("chappa:check-updates", () => {
  checkForUpdates(true);
  return { ok: true };
});
ipcMain.handle("chappa:open-folder", (_ev, which) => {
  shell.openPath(which === "dsh" ? dshHome() : chappaHome());
  return { ok: true };
});

app.whenReady().then(async () => {
  buildMenu();
  createWindow();

  const paths = resolvePaths();
  syncChappaSkills(paths.pluginsDir);
  const port = await findFreePort(Number(process.env.CHAPPA_DESKTOP_PORT || 17380));

  try {
    if (fs.existsSync(paths.dshBin)) {
      activeAppUrl = await startFullDeepSeekHarness(paths, port);
    } else {
      throw new Error(`Bundled DeepSeek Harness binary not found at ${paths.dshBin}`);
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(activeAppUrl);
    }
    setTimeout(() => checkForUpdates(false), 5000);
  } catch (err) {
    // Surface exact DeepSeek boot error instead of silently pretending fallback is DeepSeek.
    const logPath = path.join(logsDir(), "desktop-host.log");
    dialog.showMessageBox(mainWindow || undefined, {
      type: "warning",
      title: "DeepSeek Harness Boot Warning",
      message: "DeepSeek Harness host failed to start — opening Chappa Core diagnostic mode.",
      detail: `${err.message}\n\nFull log: ${logPath}`,
    });
    try {
      const fbPort = await findFreePort(port + 1);
      activeAppUrl = await startFallbackChappaCore(paths, fbPort);
      if (mainWindow && !mainWindow.isDestroyed()) {
        await mainWindow.loadURL(activeAppUrl);
      }
    } catch (fbErr) {
      dialog.showErrorBox(
        "Chappa V3 Startup Error",
        `Primary DeepSeek host failed: ${err.message}\nFallback failed: ${fbErr.message}\n\nCheck logs in ${logsDir()}`
      );
    }
  }
});

app.on("before-quit", () => {
  if (hostProc && !hostProc.killed) {
    try {
      hostProc.kill("SIGTERM");
    } catch {
      // Ignore already-exited host.
    }
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
