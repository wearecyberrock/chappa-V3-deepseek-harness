#!/usr/bin/env node
/**
 * Chappa V3 Portable Thumbdrive / USB Offline Vault Downloader for all 315 HackingTools.
 *
 * Reads `tools_catalog.json` (local or fetched from GitHub) and builds a resumable,
 * thumbdrive-safe offline vault containing:
 *   - `repos/<category>/<repo>/`  — shallow `--depth 1` Git clones (no symlinks, NTFS/exFAT safe)
 *   - `pip-wheels/`               — offline Python wheels via `pip3 download`
 *   - `apt-debs/`                 — offline Ubuntu/WSL `.deb` packages via rootless `apt-get download`
 *   - `go-bin/`                   — compiled Go tool binaries via `go install`
 *   - `tools_catalog.json`        — full 315-tool Chappa catalog
 *   - `VAULT_INDEX.md`            — categorized index with local paths, usage recipes & bookmarks
 *   - `OFFLINE_INSTALL.sh`        — 1-command offline installer for any Ubuntu/WSL PC
 *   - `manifest.json`             — per-tool download status log (ok / cached / failed)
 *
 * Usage:
 *   node download-to-thumbdrive.mjs --dest /mnt/e/Chappa-Tools-Vault
 *   node download-to-thumbdrive.mjs --dest E:\Chappa-Tools-Vault --jobs 4
 *   node download-to-thumbdrive.mjs --dest /mnt/e/Chappa-Tools-Vault --dry-run
 *   node download-to-thumbdrive.mjs --dest /mnt/e/Chappa-Tools-Vault --category password-hash-cracking
 */

import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REMOTE_CATALOG_URL =
  'https://raw.githubusercontent.com/wearecyberrock/chappa-V3-deepseek-harness/master/plugins/hackingtool/tools_catalog.json';

function usage() {
  console.log(`Chappa V3 — Portable USB / Thumbdrive Offline Vault Downloader (315 Tools)

Usage:
  node download-to-thumbdrive.mjs --dest <USB_PATH> [options]

Options:
  --dest <path>        Target folder on your thumbdrive (e.g. E:\\Chappa-Tools-Vault or /mnt/e/Chappa-Tools-Vault)
  --catalog <path>     Path to tools_catalog.json (defaults to local file or fetches from GitHub)
  --category <slug>    Filter by category slug/name (e.g. password-hash-cracking, wireless)
  --team <name>        Filter by team: red | blue | purple
  --search <text>      Filter by keyword (e.g. john, recon, wifi)
  --limit <N>          Download only the first N matching tools (useful for testing)
  --jobs <N>           Parallel git clone workers (default: 4, max: 12)
  --timeout <sec>      Per-item timeout in seconds (default: 120)
  --update             Pull updates on already-cloned repos instead of skipping
  --no-git             Skip cloning GitHub source repositories
  --no-pip             Skip downloading offline Python wheels
  --no-apt             Skip downloading offline Ubuntu .deb packages
  --no-go              Skip building/downloading Go tool binaries
  --dry-run            Show exact download plan without downloading files
  -h, --help           Show this help
`);
}

function parseArgs(argv) {
  const opts = {
    dest: '',
    catalog: '',
    category: '',
    team: '',
    search: '',
    limit: 0,
    jobs: 4,
    timeoutSec: 120,
    update: false,
    withGit: true,
    withPip: true,
    withApt: true,
    withGo: true,
    dryRun: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--dest' && argv[i + 1]) opts.dest = argv[++i];
    else if (a === '--catalog' && argv[i + 1]) opts.catalog = argv[++i];
    else if (a === '--category' && argv[i + 1]) opts.category = argv[++i].toLowerCase();
    else if (a === '--team' && argv[i + 1]) opts.team = argv[++i].toLowerCase();
    else if (a === '--search' && argv[i + 1]) opts.search = argv[++i].toLowerCase();
    else if (a === '--limit' && argv[i + 1]) opts.limit = Math.max(0, Number(argv[++i]) || 0);
    else if (a === '--jobs' && argv[i + 1]) opts.jobs = Math.min(12, Math.max(1, Number(argv[++i]) || 4));
    else if (a === '--timeout' && argv[i + 1]) opts.timeoutSec = Math.max(15, Number(argv[++i]) || 120);
    else if (a === '--update') opts.update = true;
    else if (a === '--no-git') opts.withGit = false;
    else if (a === '--no-pip') opts.withPip = false;
    else if (a === '--no-apt') opts.withApt = false;
    else if (a === '--no-go') opts.withGo = false;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (!a.startsWith('-') && !opts.dest) opts.dest = a;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return opts;
}

function hasCmd(cmd) {
  const probe = process.platform === 'win32' ? 'where' : 'which';
  const res = spawnSync(probe, [cmd], { stdio: 'ignore', windowsHide: true });
  return res.status === 0;
}

function detectRemovableSuggestions() {
  const found = [];
  if (process.platform === 'win32') {
    const res = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "Get-Volume | Where-Object { $_.DriveType -eq 'Removable' -and $_.DriveLetter } | ForEach-Object { \"$($_.DriveLetter):\\ ($($_.FileSystemLabel), $([math]::Round($_.SizeRemaining/1GB,1)) GB free)\" }",
      ],
      { encoding: 'utf8', timeout: 4000, windowsHide: true },
    );
    if (res.status === 0 && res.stdout) {
      for (const line of res.stdout.split(/\r?\n/)) {
        if (line.trim()) found.push(line.trim());
      }
    }
  } else {
    const user = os.userInfo().username;
    for (const root of [`/media/${user}`, `/run/media/${user}`, '/Volumes']) {
      if (!existsSync(root)) continue;
      for (const entry of readdirSync(root)) {
        if (entry === 'Macintosh HD') continue;
        found.push(path.join(root, entry));
      }
    }
    if (existsSync('/mnt')) {
      for (const entry of readdirSync('/mnt')) {
        if (/^[d-z]$/.test(entry)) found.push(`/mnt/${entry}`);
      }
    }
  }
  return found;
}

function slugify(input) {
  return String(input || 'misc')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'misc';
}

function normalizeGitUrl(rawUrl) {
  const s = String(rawUrl || '').trim().replace(/[),.;]+$/, '');
  const gh = s.match(/^https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:[/?#].*)?$/i);
  if (gh) {
    const owner = gh[1];
    const repo = gh[2];
    if (['topics', 'orgs', 'search', 'marketplace', 'features', 'settings'].includes(owner.toLowerCase())) {
      return '';
    }
    return `https://github.com/${owner}/${repo}.git`;
  }
  if (/^https?:\/\/(?:gitlab\.com|bitbucket\.org|codeberg\.org)\/[^/\s]+\/[^/\s]+/i.test(s)) {
    return s.endsWith('.git') ? s : `${s.replace(/\/+$/, '')}.git`;
  }
  return '';
}

function repoSlugFromUrl(gitUrl) {
  const m = gitUrl.match(/\/([^/]+)\/([^/]+?)(?:\.git)?$/);
  if (!m) return slugify(gitUrl);
  return slugify(`${m[1]}--${m[2]}`);
}

const RESERVED_PIP_TOKENS = new Set(['.', '..', '-r', '-e', '-U', '--user', '--upgrade', 'pip', 'wheel', 'setuptools']);

function extractPlan(tools) {
  const gitMap = new Map();
  const aptSet = new Set();
  const pipSet = new Set();
  const goSet = new Set();
  const bookmarks = [];

  for (const t of tools) {
    const catSlug = slugify(t.category_id || t.category || 'general');
    const inst = t.install || {};
    const cmds = Array.isArray(inst.commands) ? inst.commands : [];

    const addGit = (rawUrl) => {
      const url = normalizeGitUrl(rawUrl);
      if (!url) return;
      if (!gitMap.has(url)) {
        gitMap.set(url, {
          url,
          categorySlug: catSlug,
          category: t.category || 'General',
          repoSlug: repoSlugFromUrl(url),
          toolIds: [t.id],
          titles: [t.title || t.id],
        });
      } else {
        const entry = gitMap.get(url);
        if (!entry.toolIds.includes(t.id)) entry.toolIds.push(t.id);
        if (t.title && !entry.titles.includes(t.title)) entry.titles.push(t.title);
      }
    };

    if (inst.git) addGit(inst.git);
    if (t.url) addGit(t.url);

    for (const c of cmds) {
      const gm = c.match(/git\s+clone\s+(?:--[^\s]+\s+)*(https?:\/\/[^\s'"]+)/i);
      if (gm) addGit(gm[1]);

      const am = c.match(/\bapt(?:-get)?\s+install\s+([^;&|\n]+)/i);
      if (am) {
        for (const tok of am[1].trim().split(/\s+/)) {
          if (/^[a-z0-9][a-z0-9.+-]*$/.test(tok) && !tok.startsWith('-')) aptSet.add(tok);
        }
      }

      const pm = c.match(/\bpip3?\s+install\s+([^;&|\n]+)/i);
      if (pm) {
        const toks = pm[1].trim().split(/\s+/);
        for (let idx = 0; idx < toks.length; idx += 1) {
          const tok = toks[idx];
          if (tok === '-r' || tok === '--requirement' || tok === '-c') {
            idx += 1;
            continue;
          }
          if (tok.startsWith('-') || RESERVED_PIP_TOKENS.has(tok) || tok.includes('/') || tok.includes('\\') || tok.endsWith('.txt')) {
            continue;
          }
          if (/^[A-Za-z0-9._-]+(?:\[[A-Za-z0-9,._-]+\])?(?:[=<>!~]+[A-Za-z0-9.*_-]+)?$/.test(tok)) {
            pipSet.add(tok);
          }
        }
      }

      const gom = c.match(/\bgo\s+install\s+([^;&|\n]+)/i);
      if (gom) {
        for (const tok of gom[1].trim().split(/\s+/)) {
          if (!tok.startsWith('-') && tok.includes('/')) goSet.add(tok);
        }
      }
    }

    if (inst.apt) {
      for (const p of String(inst.apt).split(/\s+/)) {
        if (/^[a-z0-9][a-z0-9.+-]*$/.test(p)) aptSet.add(p);
      }
    }
    if (t.system_pkgs?.apt) {
      for (const p of String(t.system_pkgs.apt).split(/\s+/)) {
        if (/^[a-z0-9][a-z0-9.+-]*$/.test(p)) aptSet.add(p);
      }
    }
    if (inst.pip && typeof inst.pip === 'string' && !inst.pip.startsWith('-')) pipSet.add(inst.pip.trim());
    if (inst.pipx && typeof inst.pipx === 'string' && !inst.pipx.startsWith('-')) pipSet.add(inst.pipx.trim());
    if (inst.go && typeof inst.go === 'string' && inst.go.includes('/')) goSet.add(inst.go.trim());

    if (t.kind === 'resource' || (t.url && !normalizeGitUrl(t.url))) {
      bookmarks.push({
        id: t.id,
        title: t.title || t.id,
        category: t.category || 'General',
        url: t.url || '',
        description: t.description || '',
      });
    }
  }

  return {
    gitRepos: [...gitMap.values()],
    aptPackages: [...aptSet].sort(),
    pipPackages: [...pipSet].sort(),
    goPackages: [...goSet].sort(),
    bookmarks,
  };
}

function runAsync(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const start = Date.now();
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_ASKPASS: 'echo',
        ...(opts.env || {}),
      },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    let stdout = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore already-closed child.
      }
    }, (opts.timeoutSec || 120) * 1000);

    if (child.stdout) child.stdout.on('data', (d) => { stdout += d.toString('utf8').slice(0, 4000); });
    if (child.stderr) child.stderr.on('data', (d) => { stderr += d.toString('utf8').slice(0, 4000); });

    child.once('error', (err) => {
      clearTimeout(timer);
      resolve({ ok: false, code: -1, durationMs: Date.now() - start, error: err.message });
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      const errMsg = timedOut
        ? `Timed out after ${opts.timeoutSec || 120}s`
        : (stderr.trim().split(/\r?\n/).slice(-3).join(' | ') || stdout.trim().slice(-200));
      resolve({
        ok: code === 0 && !timedOut,
        code: code ?? -1,
        durationMs: Date.now() - start,
        error: code === 0 && !timedOut ? '' : errMsg,
      });
    });
  });
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function next() {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx], idx);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, () => next());
  await Promise.all(workers);
  return results;
}

async function loadCatalog(explicitPath) {
  const candidates = [
    explicitPath ? path.resolve(explicitPath) : '',
    path.join(SCRIPT_DIR, 'tools_catalog.json'),
    path.resolve(process.cwd(), 'plugins', 'hackingtool', 'tools_catalog.json'),
  ].filter(Boolean);

  for (const c of candidates) {
    if (existsSync(c)) {
      const raw = readFileSync(c, 'utf8');
      return { source: c, raw, parsed: JSON.parse(raw) };
    }
  }

  console.log(`[vault] Local tools_catalog.json not found — fetching from GitHub...`);
  const res = await fetch(REMOTE_CATALOG_URL, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) {
    throw new Error(`Failed to fetch tools_catalog.json (HTTP ${res.status})`);
  }
  const raw = await res.text();
  return { source: REMOTE_CATALOG_URL, raw, parsed: JSON.parse(raw) };
}

function buildVaultIndexMarkdown(tools, plan, gitResults) {
  const repoPathByUrl = new Map();
  for (const r of gitResults) {
    if (r && (r.status === 'ok' || r.status === 'cached')) {
      repoPathByUrl.set(r.url, r.relPath);
    }
  }
  const lines = [
    '# Chappa V3 Portable USB Tools Vault',
    '',
    `Generated: ${new Date().toISOString()}`,
    `Total catalog entries: **${tools.length}** | Git repositories: **${plan.gitRepos.length}** | APT packages: **${plan.aptPackages.length}** | Pip packages: **${plan.pipPackages.length}** | Go binaries: **${plan.goPackages.length}**`,
    '',
    '## Folder Layout',
    '- `repos/<category>/<owner--repo>/` — shallow-cloned upstream source code',
    '- `pip-wheels/` — offline Python wheels (`pip3 install --no-index --find-links=./pip-wheels <pkg>`)',
    '- `apt-debs/` — offline Ubuntu `.deb` packages (`sudo dpkg -i ./apt-debs/*.deb`)',
    '- `go-bin/` — compiled Go binaries (add to `PATH`)',
    '- `OFFLINE_INSTALL.sh` — 1-command offline Ubuntu/WSL installer',
    '- `manifest.json` — full download status log',
    '',
  ];

  const byCat = new Map();
  for (const t of tools) {
    const c = t.category || 'General';
    if (!byCat.has(c)) byCat.set(c, []);
    byCat.get(c).push(t);
  }

  for (const [cat, list] of byCat.entries()) {
    lines.push(`## ${cat} (${list.length})`, '');
    for (const t of list) {
      const norm = normalizeGitUrl(t.install?.git || t.url || '');
      const localPath = norm ? repoPathByUrl.get(norm) : '';
      const locBadge = localPath ? ` — local: \`${localPath}\`` : '';
      const desc = String(t.description || '').replace(/\s+/g, ' ').trim().slice(0, 140);
      lines.push(`- **${t.title || t.id}** (\`${t.id}\`)${locBadge}${desc ? ` — ${desc}` : ''}`);
      if (Array.isArray(t.usage) && t.usage.length) {
        const [label, cmd] = t.usage[0];
        if (cmd) lines.push(`  - *${label}*: \`${cmd}\``);
      }
    }
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}

function buildOfflineInstallScript() {
  return `#!/usr/bin/env bash
# Offline installer for the Chappa V3 Portable USB Tools Vault (Ubuntu / WSL / Debian).
set -euo pipefail

VAULT_DIR="$(cd "$(dirname "$0")" && pwd)"
echo "=============================================================="
echo "  Chappa V3 Offline USB Vault Installer"
echo "  Vault: $VAULT_DIR"
echo "=============================================================="

if [ -d "$VAULT_DIR/apt-debs" ] && ls "$VAULT_DIR/apt-debs"/*.deb >/dev/null 2>&1; then
  echo "[1/3] Installing cached .deb packages (sudo required)..."
  sudo dpkg -i "$VAULT_DIR/apt-debs"/*.deb || sudo apt-get -f install -y
else
  echo "[1/3] No cached .deb packages in $VAULT_DIR/apt-debs (skipping)."
fi

if [ -d "$VAULT_DIR/pip-wheels" ] && ls "$VAULT_DIR/pip-wheels"/* >/dev/null 2>&1; then
  echo "[2/3] Offline Python wheels are ready in $VAULT_DIR/pip-wheels"
  echo "      Install any package offline with:"
  echo "      pip3 install --user --no-index --find-links=\"$VAULT_DIR/pip-wheels\" <package-name>"
else
  echo "[2/3] No cached Python wheels in $VAULT_DIR/pip-wheels (skipping)."
fi

if [ -d "$VAULT_DIR/go-bin" ] && ls "$VAULT_DIR/go-bin"/* >/dev/null 2>&1; then
  mkdir -p "$HOME/.local/bin"
  cp -f "$VAULT_DIR/go-bin"/* "$HOME/.local/bin/"
  chmod +x "$HOME/.local/bin"/* 2>/dev/null || true
  echo "[3/3] Copied Go binaries into $HOME/.local/bin (ensure ~/.local/bin is in your PATH)."
else
  echo "[3/3] No cached Go binaries in $VAULT_DIR/go-bin (skipping)."
fi

echo ""
echo "Done! Browse all downloaded source repos in: $VAULT_DIR/repos"
echo "Full offline catalog index: $VAULT_DIR/VAULT_INDEX.md"
`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    usage();
    return;
  }

  if (!opts.dest) {
    const detected = detectRemovableSuggestions();
    console.error('Error: --dest <thumbdrive-path> is required.\n');
    if (detected.length) {
      console.error('Detected removable/mounted drives:');
      for (const d of detected) console.error(`  - ${d}`);
      console.error('');
    }
    console.error('Examples:');
    console.error('  Windows PowerShell: node download-to-thumbdrive.mjs --dest E:\\Chappa-Tools-Vault');
    console.error('  Ubuntu / WSL:       node download-to-thumbdrive.mjs --dest /mnt/e/Chappa-Tools-Vault');
    process.exit(2);
  }

  const destRoot = path.resolve(opts.dest);
  const { source, raw, parsed } = await loadCatalog(opts.catalog);
  let tools = Array.isArray(parsed) ? parsed : (parsed.tools || []);

  if (opts.category) {
    tools = tools.filter((t) =>
      String(t.category_id || '').toLowerCase().includes(opts.category) ||
      String(t.category || '').toLowerCase().includes(opts.category),
    );
  }
  if (opts.team) {
    tools = tools.filter((t) => String(t.team || '').toLowerCase() === opts.team);
  }
  if (opts.search) {
    tools = tools.filter((t) =>
      `${t.id || ''} ${t.title || ''} ${t.description || ''} ${t.category || ''}`
        .toLowerCase()
        .includes(opts.search),
    );
  }
  if (opts.limit > 0) {
    tools = tools.slice(0, opts.limit);
  }

  const plan = extractPlan(tools);
  const gitOk = opts.withGit && hasCmd('git');
  const pipCmd = hasCmd('pip3') ? 'pip3' : (hasCmd('pip') ? 'pip' : '');
  const pipOk = opts.withPip && Boolean(pipCmd);
  const aptOk = opts.withApt && process.platform === 'linux' && hasCmd('apt-get');
  const goOk = opts.withGo && hasCmd('go');

  console.log('================================================================');
  console.log('  Chappa V3 — Portable Thumbdrive Offline Vault Downloader');
  console.log('================================================================');
  console.log(`Catalog source : ${source}`);
  console.log(`Destination    : ${destRoot}`);
  console.log(`Matching tools : ${tools.length}`);
  console.log(`  Git repos    : ${plan.gitRepos.length} (${gitOk ? `enabled, jobs=${opts.jobs}` : opts.withGit ? 'git not found!' : 'skipped'})`);
  console.log(`  Pip wheels   : ${plan.pipPackages.length} (${pipOk ? `enabled via ${pipCmd}` : opts.withPip ? 'pip not found (skipped)' : 'skipped'})`);
  console.log(`  Ubuntu .debs : ${plan.aptPackages.length} (${aptOk ? 'enabled via rootless apt-get download' : opts.withApt ? 'Linux/WSL only (skipped on this OS)' : 'skipped'})`);
  console.log(`  Go binaries  : ${plan.goPackages.length} (${goOk ? 'enabled via go install' : opts.withGo ? 'go not found (skipped)' : 'skipped'})`);
  console.log(`  Bookmarks    : ${plan.bookmarks.length} (written to VAULT_INDEX.md)`);

  if (opts.dryRun) {
    console.log('\n[dry-run] Plan verified. Remove --dry-run to begin downloading onto your thumbdrive.');
    return;
  }

  mkdirSync(destRoot, { recursive: true });
  writeFileSync(path.join(destRoot, 'tools_catalog.json'), raw, 'utf8');

  // 1. Shallow-clone all Git repositories cleanly for FAT32/exFAT/NTFS thumbdrives
  let gitResults = [];
  if (gitOk && plan.gitRepos.length > 0) {
    const reposRoot = path.join(destRoot, 'repos');
    mkdirSync(reposRoot, { recursive: true });
    console.log(`\n[1/4] Downloading ${plan.gitRepos.length} Git repositories (resumable, --depth 1)...`);
    let doneCount = 0;

    gitResults = await runPool(plan.gitRepos, opts.jobs, async (item) => {
      const catDir = path.join(reposRoot, item.categorySlug);
      const targetDir = path.join(catDir, item.repoSlug);
      const relPath = path.posix.join('repos', item.categorySlug, item.repoSlug);
      mkdirSync(catDir, { recursive: true });

      if (existsSync(path.join(targetDir, '.git'))) {
        if (!opts.update) {
          doneCount += 1;
          process.stdout.write(`  [${doneCount}/${plan.gitRepos.length}] CACHED  ${relPath}\n`);
          return { ...item, relPath, status: 'cached', durationMs: 0, error: '' };
        }
        const upd = await runAsync('git', ['-C', targetDir, 'pull', '--ff-only'], { timeoutSec: opts.timeoutSec });
        doneCount += 1;
        const status = upd.ok ? 'ok' : 'failed';
        process.stdout.write(`  [${doneCount}/${plan.gitRepos.length}] ${upd.ok ? 'UPDATED' : 'FAILED '} ${relPath}${upd.error ? ` (${upd.error})` : ''}\n`);
        return { ...item, relPath, status, durationMs: upd.durationMs, error: upd.error };
      }

      const res = await runAsync(
        'git',
        [
          'clone',
          '--depth',
          '1',
          '--no-tags',
          '-c',
          'core.symlinks=false',
          '-c',
          'core.longpaths=true',
          '-c',
          'core.protectNTFS=true',
          item.url,
          targetDir,
        ],
        { timeoutSec: opts.timeoutSec },
      );
      doneCount += 1;
      const status = res.ok ? 'ok' : 'failed';
      process.stdout.write(`  [${doneCount}/${plan.gitRepos.length}] ${res.ok ? 'CLONED ' : 'FAILED '} ${relPath}${res.error ? ` (${res.error})` : ''}\n`);
      return { ...item, relPath, status, durationMs: res.durationMs, error: res.error };
    });
  }

  // 2. Download offline Python wheels
  const pipResults = [];
  if (pipOk && plan.pipPackages.length > 0) {
    const pipDir = path.join(destRoot, 'pip-wheels');
    mkdirSync(pipDir, { recursive: true });
    console.log(`\n[2/4] Downloading ${plan.pipPackages.length} offline Python packages into pip-wheels/...`);
    for (let i = 0; i < plan.pipPackages.length; i += 1) {
      const pkg = plan.pipPackages[i];
      const res = await runAsync(pipCmd, ['download', '--dest', pipDir, pkg], { timeoutSec: opts.timeoutSec });
      const status = res.ok ? 'ok' : 'failed';
      process.stdout.write(`  [${i + 1}/${plan.pipPackages.length}] ${res.ok ? 'WHEEL  ' : 'FAILED '} ${pkg}${res.error ? ` (${res.error})` : ''}\n`);
      pipResults.push({ package: pkg, status, durationMs: res.durationMs, error: res.error });
    }
  }

  // 3. Download offline Ubuntu/WSL .deb packages (no root needed!)
  const aptResults = [];
  if (aptOk && plan.aptPackages.length > 0) {
    const aptDir = path.join(destRoot, 'apt-debs');
    mkdirSync(aptDir, { recursive: true });
    console.log(`\n[3/4] Downloading ${plan.aptPackages.length} offline Ubuntu .deb packages into apt-debs/...`);
    for (let i = 0; i < plan.aptPackages.length; i += 1) {
      const pkg = plan.aptPackages[i];
      const res = await runAsync('apt-get', ['download', pkg], { cwd: aptDir, timeoutSec: opts.timeoutSec });
      const status = res.ok ? 'ok' : 'failed';
      process.stdout.write(`  [${i + 1}/${plan.aptPackages.length}] ${res.ok ? 'DEB    ' : 'FAILED '} ${pkg}${res.error ? ` (${res.error})` : ''}\n`);
      aptResults.push({ package: pkg, status, durationMs: res.durationMs, error: res.error });
    }
  }

  // 4. Download/compile Go binaries onto thumbdrive
  const goResults = [];
  if (goOk && plan.goPackages.length > 0) {
    const goBin = path.join(destRoot, 'go-bin');
    const goPath = path.join(destRoot, '.gopath');
    mkdirSync(goBin, { recursive: true });
    mkdirSync(goPath, { recursive: true });
    console.log(`\n[4/4] Building ${plan.goPackages.length} Go tools into go-bin/...`);
    for (let i = 0; i < plan.goPackages.length; i += 1) {
      const spec = plan.goPackages[i];
      const res = await runAsync('go', ['install', spec], {
        env: { GOBIN: goBin, GOPATH: goPath },
        timeoutSec: opts.timeoutSec,
      });
      const status = res.ok ? 'ok' : 'failed';
      process.stdout.write(`  [${i + 1}/${plan.goPackages.length}] ${res.ok ? 'GOBIN  ' : 'FAILED '} ${spec}${res.error ? ` (${res.error})` : ''}\n`);
      goResults.push({ package: spec, status, durationMs: res.durationMs, error: res.error });
    }
  }

  // Write index, offline installer, and manifest
  const indexMd = buildVaultIndexMarkdown(tools, plan, gitResults);
  writeFileSync(path.join(destRoot, 'VAULT_INDEX.md'), indexMd, 'utf8');

  const offlineSh = path.join(destRoot, 'OFFLINE_INSTALL.sh');
  writeFileSync(offlineSh, buildOfflineInstallScript(), 'utf8');
  try {
    chmodSync(offlineSh, 0o755);
  } catch {
    // Windows FAT32/exFAT ignores POSIX chmod.
  }

  const summarize = (arr) => ({
    total: arr.length,
    ok: arr.filter((x) => x.status === 'ok').length,
    cached: arr.filter((x) => x.status === 'cached').length,
    failed: arr.filter((x) => x.status === 'failed').length,
  });

  const manifest = {
    generatedAt: new Date().toISOString(),
    destRoot,
    catalogSource: source,
    matchingTools: tools.length,
    summary: {
      git: summarize(gitResults),
      pip: summarize(pipResults),
      apt: summarize(aptResults),
      go: summarize(goResults),
      bookmarks: plan.bookmarks.length,
    },
    git: gitResults,
    pip: pipResults,
    apt: aptResults,
    go: goResults,
  };
  writeFileSync(path.join(destRoot, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  // Print clean final report
  let totalBytes = 0;
  const walkSize = (dir) => {
    try {
      for (const e of readdirSync(dir)) {
        const full = path.join(dir, e);
        const st = statSync(full);
        if (st.isDirectory()) walkSize(full);
        else totalBytes += st.size;
      }
    } catch {
      // Ignore unreadable entries.
    }
  };
  walkSize(destRoot);

  console.log('\n================================================================');
  console.log('  Chappa V3 USB Vault Complete!');
  console.log('================================================================');
  console.log(`Vault path : ${destRoot} (${(totalBytes / (1024 * 1024)).toFixed(1)} MB)`);
  console.log(`Git repos  : ok=${manifest.summary.git.ok}, cached=${manifest.summary.git.cached}, failed=${manifest.summary.git.failed}`);
  console.log(`Pip wheels : ok=${manifest.summary.pip.ok}, failed=${manifest.summary.pip.failed}`);
  console.log(`APT .debs  : ok=${manifest.summary.apt.ok}, failed=${manifest.summary.apt.failed}`);
  console.log(`Go tools   : ok=${manifest.summary.go.ok}, failed=${manifest.summary.go.failed}`);
  console.log(`Index      : ${path.join(destRoot, 'VAULT_INDEX.md')}`);
  console.log(`Manifest   : ${path.join(destRoot, 'manifest.json')}`);
  console.log('Re-run the same command anytime to resume or retry failed items.');
}

main().catch((err) => {
  console.error(`[vault] Error: ${err?.message || err}`);
  process.exit(1);
});
