#!/usr/bin/env node
/**
 * Materialize a 100% symlink-free directory tree for Electron Builder NSIS packaging.
 *
 * `pnpm deploy` on Windows workspaces can leave relative symlinks/junctions (especially for
 * `link:vendor/*` overrides and hoisted workspace entries) that break when Electron Builder copies
 * `extraResources` into `dist/win-unpacked/resources/` and cause `7za.exe` to exit with code 1.
 *
 * This script resolves every valid symlink/junction while it is still valid on disk, writes real
 * files/directories into the destination, strips non-runtime build metadata (`.pnpm`, `.bin`,
 * source maps, `.d.ts`), skips dangling symlinks and non-Windows platform optional packages, and
 * verifies zero symlinks remain anywhere in the output tree.
 *
 * Usage:
 *   node chappa-desktop/scripts/materialize-resources.mjs copy <srcDir> <dstDir> [--strip-ext-nm]
 *   node chappa-desktop/scripts/materialize-resources.mjs verify <rootDir>
 */

import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP_DIR_NAMES = new Set([
  '.git',
  '.pnpm',
  '.bin',
  '.cache',
  '.venv',
  '__pycache__',
  '.pytest_cache',
  '.turbo',
]);

const SKIP_FILE_NAMES = new Set([
  '.modules.yaml',
  '.pnpm-workspace-state-v1.json',
  '.DS_Store',
]);

const SKIP_FILE_RE = /\.(?:[cm]?[jt]s|css)\.map$|\.d\.[cm]?ts$|\.tsbuildinfo$|\.pyc$|\.pdb$/i;

const NON_WIN_PKG_RE = /(?:^|[\\/])(?:node-addon-system|libreoffice-kit|claude-agent-sdk|cua-driver|node-addon-require-builtin)-(?:darwin|linux|freebsd|android)/i;

function isInside(childPath, parentPath) {
  const rel = path.relative(parentPath, childPath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Copy `srcRoot` into `dstRoot` dereferencing all valid symlinks into real files/directories.
 * @param {string} srcRoot
 * @param {string} dstRoot
 * @param {{ stripExternalNodeModules?: boolean }} [opts]
 */
export function materializeTree(srcRoot, dstRoot, opts = {}) {
  const realSrcRoot = realpathSync(path.resolve(srcRoot));
  const resolvedDstRoot = path.resolve(dstRoot);
  const stripExternalNm = opts.stripExternalNodeModules !== false;

  rmSync(resolvedDstRoot, { recursive: true, force: true });
  mkdirSync(resolvedDstRoot, { recursive: true });

  const stats = { files: 0, dirs: 0, dereferenced: 0, skippedDangling: 0, skippedMeta: 0 };

  function walk(currentSrc, currentDst, ancestors) {
    let entries;
    try {
      entries = readdirSync(currentSrc);
    } catch {
      return;
    }
    const insideSrcRoot = isInside(currentSrc, realSrcRoot);

    for (const name of entries) {
      if (SKIP_DIR_NAMES.has(name) || SKIP_FILE_NAMES.has(name)) {
        stats.skippedMeta += 1;
        continue;
      }
      if (stripExternalNm && !insideSrcRoot && name === 'node_modules') {
        stats.skippedMeta += 1;
        continue;
      }

      const srcPath = path.join(currentSrc, name);
      const dstPath = path.join(currentDst, name);

      if (NON_WIN_PKG_RE.test(srcPath)) {
        stats.skippedMeta += 1;
        continue;
      }

      let lst;
      try {
        lst = lstatSync(srcPath);
      } catch {
        stats.skippedDangling += 1;
        continue;
      }

      let realTarget = srcPath;
      let targetStat = lst;

      if (lst.isSymbolicLink()) {
        try {
          realTarget = realpathSync(srcPath);
          targetStat = statSync(realTarget);
          stats.dereferenced += 1;
        } catch {
          stats.skippedDangling += 1;
          continue;
        }
      }

      if (targetStat.isDirectory()) {
        const canonical = realpathSync(realTarget);
        if (ancestors.has(canonical)) {
          stats.skippedMeta += 1;
          continue;
        }
        mkdirSync(dstPath, { recursive: true });
        stats.dirs += 1;
        ancestors.add(canonical);
        walk(canonical, dstPath, ancestors);
        ancestors.delete(canonical);
      } else if (targetStat.isFile()) {
        if (SKIP_FILE_RE.test(name)) {
          stats.skippedMeta += 1;
          continue;
        }
        mkdirSync(path.dirname(dstPath), { recursive: true });
        copyFileSync(realTarget, dstPath);
        stats.files += 1;
      }
    }
  }

  const rootAncestors = new Set([realSrcRoot]);
  walk(realSrcRoot, resolvedDstRoot, rootAncestors);
  return stats;
}

/**
 * Scan `rootDir` recursively and assert zero symbolic links remain.
 * @param {string} rootDir
 * @returns {{ files: number, dirs: number, symlinks: string[] }}
 */
export function verifyNoSymlinks(rootDir) {
  const symlinks = [];
  let files = 0;
  let dirs = 0;

  function scan(dir) {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      const st = lstatSync(full);
      if (st.isSymbolicLink()) {
        symlinks.push(full);
      } else if (st.isDirectory()) {
        dirs += 1;
        scan(full);
      } else if (st.isFile()) {
        files += 1;
      }
    }
  }

  if (!existsSync(rootDir)) {
    throw new Error(`Directory does not exist: ${rootDir}`);
  }
  scan(path.resolve(rootDir));
  return { files, dirs, symlinks };
}

/**
 * Walk the transitive workspace closure (`dependencies` + `optionalDependencies` + `peerDependencies`)
 * starting from `rootPkgName` in `repoRoot`, and materialize any workspace package missing from
 * `<targetDir>/node_modules/<pkgName>` (excluding non-Windows native platform packages).
 * @param {string} repoRoot
 * @param {string} targetDir
 * @param {string} rootPkgName
 */
export function completeWorkspaceClosure(repoRoot, targetDir, rootPkgName) {
  const root = path.resolve(repoRoot);
  const workspaceMap = new Map();

  function scan(base, depth) {
    if (!existsSync(base)) return;
    if (depth === 0) {
      const pf = path.join(base, 'package.json');
      if (!existsSync(pf)) return;
      try {
        const pkg = JSON.parse(readFileSync(pf, 'utf8'));
        if (pkg.name) workspaceMap.set(pkg.name, { dir: base, pkg });
      } catch {
        // Ignore malformed non-package manifest.
      }
      return;
    }
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules') {
        scan(path.join(base, entry.name), depth - 1);
      }
    }
  }

  scan(path.join(root, 'vendor'), 1);
  scan(path.join(root, 'packages'), 2);
  scan(path.join(root, 'apps'), 1);
  scan(path.join(root, 'native', 'system'), 0);
  scan(path.join(root, 'native', 'system', 'packages'), 1);

  const visited = new Set();
  const queue = [rootPkgName];
  while (queue.length > 0) {
    const name = queue.shift();
    if (visited.has(name)) continue;
    const entry = workspaceMap.get(name);
    if (!entry) continue;
    visited.add(name);
    const deps = {
      ...(entry.pkg.dependencies || {}),
      ...(entry.pkg.optionalDependencies || {}),
      ...(entry.pkg.peerDependencies || {}),
    };
    for (const dep of Object.keys(deps)) {
      if (workspaceMap.has(dep) && !visited.has(dep)) queue.push(dep);
    }
  }

  let added = 0;
  const nmRoot = path.join(path.resolve(targetDir), 'node_modules');
  for (const name of visited) {
    if (name === rootPkgName) continue;
    if (NON_WIN_PKG_RE.test(name)) continue;
    const entry = workspaceMap.get(name);
    if (!entry) continue;
    // Skip packages scoped exclusively to macOS or Linux.
    if (Array.isArray(entry.pkg.os) && !entry.pkg.os.includes('win32')) continue;
    const dest = path.join(nmRoot, ...name.split('/'));
    if (existsSync(path.join(dest, 'package.json'))) continue;
    materializeTree(entry.dir, dest, { stripExternalNodeModules: true });
    // Remove nested node_modules or test folders copied from source workspace root if present.
    rmSync(path.join(dest, 'node_modules'), { recursive: true, force: true });
    rmSync(path.join(dest, 'tests'), { recursive: true, force: true });
    added += 1;
  }

  return { closureSize: visited.size, added };
}

function main() {
  const [cmd, arg1, arg2, arg3, ...rest] = process.argv.slice(2);
  if (cmd === 'copy' && arg1 && arg2) {
    const extra = [arg3, ...rest].filter(Boolean);
    const stripExternalNodeModules = !extra.includes('--keep-ext-nm');
    const stats = materializeTree(arg1, arg2, { stripExternalNodeModules });
    console.log(
      `[materialize] copied ${arg1} -> ${arg2} (files=${stats.files}, dirs=${stats.dirs}, deref=${stats.dereferenced}, skippedDangling=${stats.skippedDangling}, skippedMeta=${stats.skippedMeta})`,
    );
    return;
  }
  if (cmd === 'complete-workspace' && arg1 && arg2 && arg3) {
    const res = completeWorkspaceClosure(arg1, arg2, arg3);
    console.log(
      `[materialize] completed workspace closure for ${arg3}: closure=${res.closureSize}, materializedMissing=${res.added}`,
    );
    return;
  }
  if (cmd === 'verify' && arg1) {
    const res = verifyNoSymlinks(arg1);
    console.log(`[materialize] verified ${arg1}: files=${res.files}, dirs=${res.dirs}, symlinks=${res.symlinks.length}`);
    if (res.symlinks.length > 0) {
      console.error('[materialize] Found remaining symlinks:\n' + res.symlinks.slice(0, 20).join('\n'));
      process.exit(1);
    }
    return;
  }
  console.error('Usage: materialize-resources.mjs <copy src dst | complete-workspace repoRoot dst pkgName | verify dir>');
  process.exit(2);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main();
}
