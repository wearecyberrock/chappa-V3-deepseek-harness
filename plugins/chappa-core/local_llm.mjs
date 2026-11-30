/**
 * Local Hardware Auto-Scanner, 1-Click Ollama / Abliterated Model Downloader, and Native
 * DeepSeek Harness `LlmAdapter` (`chappa-local`) for `@chappa/core`.
 *
 * Scans the host machine's actual GPU (NVIDIA / AMD / Intel / Apple Silicon), VRAM, System RAM,
 * CPU cores, free disk space, and Ollama status; recommends the best-fitting local open-weight &
 * abliterated models for that exact hardware; pulls models with live streaming progress; and
 * registers downloaded models directly on DeepSeek Harness's `ctx.llm` beside DeepSeek Login and
 * Antigravity Shared Models.
 *
 * Zero external npm dependencies (Node.js 22+).
 *
 * @module @chappa/core/local_llm
 */

import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, statfsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const LOCAL_LLM_PROVIDER_ID = 'chappa-local';
export const LOCAL_LLM_PROVIDER_NAME = 'Local AI (Ollama / Abliterated)';

const MODEL_TAG_RE = /^[A-Za-z0-9._:/-]{2,140}$/u;

/**
 * Curated catalog of live-verified Ollama registry tags (including community abliterated/uncensored
 * models for authorized security research, red-teaming, and private offline workflows, plus coding
 * specialists). Ordered from lightest to heaviest.
 */
export const LOCAL_MODEL_CATALOG = Object.freeze([
  Object.freeze({
    id: 'huihui_ai/deepseek-r1-abliterated:1.5b',
    name: 'DeepSeek-R1 1.5B Abliterated',
    family: 'DeepSeek-R1',
    abliterated: true,
    params: '1.5B',
    sizeGb: 1.1,
    minVramGb: 2,
    minRamGb: 4,
    contextWindow: 65_536,
    supportsTools: false,
    supportsThinking: true,
    note: 'Ultra-light abliterated DeepSeek-R1 reasoning model — runs fast even on CPU-only laptops.',
  }),
  Object.freeze({
    id: 'huihui_ai/qwen3-abliterated:1.7b',
    name: 'Qwen3 1.7B Abliterated',
    family: 'Qwen3',
    abliterated: true,
    params: '1.7B',
    sizeGb: 1.4,
    minVramGb: 2.5,
    minRamGb: 4,
    contextWindow: 40_960,
    supportsTools: true,
    supportsThinking: true,
    note: 'Tiny abliterated Qwen3 with native tool calls & thinking — great for 2–4 GB VRAM or 8 GB RAM.',
  }),
  Object.freeze({
    id: 'huihui_ai/llama3.2-abliterate:3b',
    name: 'Llama 3.2 3B Abliterated',
    family: 'Llama 3.2',
    abliterated: true,
    params: '3B',
    sizeGb: 2.0,
    minVramGb: 3.5,
    minRamGb: 6,
    contextWindow: 131_072,
    supportsTools: true,
    supportsThinking: false,
    note: 'Snappy 3B abliterated assistant for 4 GB VRAM laptops and lightweight offline use.',
  }),
  Object.freeze({
    id: 'huihui_ai/qwen3-abliterated:4b',
    name: 'Qwen3 4B Abliterated',
    family: 'Qwen3',
    abliterated: true,
    params: '4B',
    sizeGb: 2.6,
    minVramGb: 4,
    minRamGb: 8,
    contextWindow: 40_960,
    supportsTools: true,
    supportsThinking: true,
    note: 'Best compact abliterated model for 4 GB GPUs or 8–12 GB RAM — supports tools + reasoning.',
  }),
  Object.freeze({
    id: 'huihui_ai/qwen3-abliterated:8b',
    name: 'Qwen3 8B Abliterated',
    family: 'Qwen3',
    abliterated: true,
    params: '8B',
    sizeGb: 5.2,
    minVramGb: 6.5,
    minRamGb: 12,
    contextWindow: 40_960,
    supportsTools: true,
    supportsThinking: true,
    note: 'Sweet-spot 8B abliterated powerhouse for 8 GB GPUs — native HackingTool/MCP tool calling + thinking.',
  }),
  Object.freeze({
    id: 'huihui_ai/deepseek-r1-abliterated:8b',
    name: 'DeepSeek-R1 8B Abliterated',
    family: 'DeepSeek-R1',
    abliterated: true,
    params: '8B',
    sizeGb: 4.9,
    minVramGb: 6.5,
    minRamGb: 12,
    contextWindow: 131_072,
    supportsTools: false,
    supportsThinking: true,
    note: 'Abliterated DeepSeek-R1 8B with deep chain-of-thought reasoning for 8 GB GPUs.',
  }),
  Object.freeze({
    id: 'huihui_ai/dolphin3-abliterated:8b',
    name: 'Dolphin 3 8B Abliterated',
    family: 'Dolphin 3',
    abliterated: true,
    params: '8B',
    sizeGb: 4.9,
    minVramGb: 6.5,
    minRamGb: 12,
    contextWindow: 131_072,
    supportsTools: true,
    supportsThinking: false,
    note: 'Uncensored Dolphin 3 8B tuned for instruction following, scripting, and direct answers.',
  }),
  Object.freeze({
    id: 'huihui_ai/qwen2.5-1m-abliterated:7b',
    name: 'Qwen 2.5 7B (1M Context) Abliterated',
    family: 'Qwen 2.5',
    abliterated: true,
    params: '7B',
    sizeGb: 4.7,
    minVramGb: 6.5,
    minRamGb: 12,
    contextWindow: 131_072,
    supportsTools: true,
    supportsThinking: false,
    note: 'Long-context abliterated Qwen 2.5 7B for analyzing huge logs, pcaps, and source trees.',
  }),
  Object.freeze({
    id: 'huihui_ai/gemma3-abliterated:12b',
    name: 'Gemma 3 12B Abliterated',
    family: 'Gemma 3',
    abliterated: true,
    params: '12B',
    sizeGb: 8.1,
    minVramGb: 10,
    minRamGb: 16,
    contextWindow: 131_072,
    supportsTools: false,
    supportsThinking: false,
    note: 'Sharp 12B abliterated model for 12 GB GPUs (RTX 3060 12GB / 4070 / 4070 Super).',
  }),
  Object.freeze({
    id: 'huihui_ai/qwen3-abliterated:14b',
    name: 'Qwen3 14B Abliterated',
    family: 'Qwen3',
    abliterated: true,
    params: '14B',
    sizeGb: 9.3,
    minVramGb: 11.5,
    minRamGb: 20,
    contextWindow: 40_960,
    supportsTools: true,
    supportsThinking: true,
    note: 'Top pick for 12–16 GB VRAM GPUs — strong coding, security analysis, thinking & MCP tool calling.',
  }),
  Object.freeze({
    id: 'huihui_ai/deepseek-r1-abliterated:14b',
    name: 'DeepSeek-R1 14B Abliterated',
    family: 'DeepSeek-R1',
    abliterated: true,
    params: '14B',
    sizeGb: 9.0,
    minVramGb: 11.5,
    minRamGb: 20,
    contextWindow: 131_072,
    supportsTools: false,
    supportsThinking: true,
    note: 'Heavyweight 14B DeepSeek-R1 abliterated reasoning model for 12–16 GB VRAM.',
  }),
  Object.freeze({
    id: 'huihui_ai/qwen3-abliterated:30b',
    name: 'Qwen3 30B-A3B (MoE) Abliterated',
    family: 'Qwen3 MoE',
    abliterated: true,
    params: '30B MoE (3B active)',
    sizeGb: 18.6,
    minVramGb: 20,
    minRamGb: 28,
    contextWindow: 40_960,
    supportsTools: true,
    supportsThinking: true,
    note: 'Blazing-fast 30B Mixture-of-Experts abliterated model (3B active params) for 24 GB VRAM or 32 GB RAM.',
  }),
  Object.freeze({
    id: 'huihui_ai/qwen3-abliterated:32b',
    name: 'Qwen3 32B Abliterated',
    family: 'Qwen3',
    abliterated: true,
    params: '32B',
    sizeGb: 20.2,
    minVramGb: 22,
    minRamGb: 32,
    contextWindow: 40_960,
    supportsTools: true,
    supportsThinking: true,
    note: 'Flagship dense 32B abliterated reasoning & tool-calling model for 24 GB+ VRAM workstations.',
  }),
  Object.freeze({
    id: 'huihui_ai/deepseek-r1-abliterated:32b',
    name: 'DeepSeek-R1 32B Abliterated',
    family: 'DeepSeek-R1',
    abliterated: true,
    params: '32B',
    sizeGb: 19.9,
    minVramGb: 22,
    minRamGb: 32,
    contextWindow: 131_072,
    supportsTools: false,
    supportsThinking: true,
    note: 'Flagship 32B abliterated DeepSeek-R1 reasoning engine for 24 GB+ VRAM.',
  }),
  Object.freeze({
    id: 'qwen2.5-coder:7b',
    name: 'Qwen 2.5 Coder 7B (Standard)',
    family: 'Qwen Coder',
    abliterated: false,
    params: '7B',
    sizeGb: 4.7,
    minVramGb: 6.5,
    minRamGb: 12,
    contextWindow: 32_768,
    supportsTools: true,
    supportsThinking: false,
    note: 'Clean local coding specialist for 8 GB VRAM GPUs.',
  }),
]);

/** @returns {string} Base URL for the local Ollama daemon. */
export function ollamaBaseUrl() {
  const raw = String(process.env.OLLAMA_HOST || process.env.CHAPPA_OLLAMA_URL || 'http://127.0.0.1:11434').trim();
  const withProto = /^https?:\/\//iu.test(raw) ? raw : `http://${raw}`;
  return withProto.replace(/\/+$/u, '');
}

/**
 * Find the local `ollama` executable if installed.
 * @returns {string} Path/command or empty string.
 */
export function detectOllamaBinary() {
  const candidates = [];
  if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA) {
      candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'Ollama', 'ollama.exe'));
    }
    candidates.push('C:\\Program Files\\Ollama\\ollama.exe');
    candidates.push('ollama.exe');
  } else {
    candidates.push('/usr/local/bin/ollama', '/opt/homebrew/bin/ollama', 'ollama');
  }
  for (const c of candidates) {
    if (path.isAbsolute(c) && existsSync(c)) return c;
    const res = spawnSync(c, ['--version'], { timeout: 2500, windowsHide: true, stdio: 'ignore' });
    if (!res.error && res.status === 0) return c;
  }
  return '';
}

function round1(n) {
  return Math.round(Number(n || 0) * 10) / 10;
}

/**
 * Probe host GPU(s) & VRAM using OS-native read-only tools (`nvidia-smi`, Windows CIM/Registry,
 * macOS `sysctl`, Linux `rocm-smi`/`lspci`). Never throws.
 * @param {{ platform?: string, totalRamGb?: number }} [opts]
 * @returns {{ gpus: Array<{ name: string, vramGb: number, vendor: string }>, totalVramGb: number, source: string }}
 */
export function detectSystemGpus(opts = {}) {
  const platform = opts.platform || process.platform;
  const gpus = [];

  // 1. NVIDIA via nvidia-smi (exact dedicated VRAM on Windows & Linux)
  try {
    const nv = spawnSync(
      'nvidia-smi',
      ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'],
      { encoding: 'utf8', timeout: 3500, windowsHide: true },
    );
    if (!nv.error && nv.status === 0 && nv.stdout) {
      for (const line of nv.stdout.split(/\r?\n/u)) {
        const parts = line.split(',').map((s) => s.trim());
        if (parts.length >= 2 && parts[0]) {
          const mb = Number(parts[1]);
          if (Number.isFinite(mb) && mb > 0) {
            gpus.push({ name: parts[0], vramGb: round1(mb / 1024), vendor: 'nvidia' });
          }
        }
      }
      if (gpus.length) {
        return {
          gpus,
          totalVramGb: round1(gpus.reduce((a, g) => a + g.vramGb, 0)),
          source: 'nvidia-smi',
        };
      }
    }
  } catch {
    // nvidia-smi unavailable; continue to OS fallbacks.
  }

  // 2. Windows AMD / Intel / NVIDIA fallback via PowerShell CIM + 64-bit qwMemorySize registry
  if (platform === 'win32') {
    try {
      const psCmd = [
        '$reg = @{}',
        'Get-ItemProperty "HKLM:\\SYSTEM\\ControlSet001\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*" -ErrorAction SilentlyContinue | ForEach-Object {',
        '  if ($_.DriverDesc -and $_."HardwareInformation.qwMemorySize") { $reg[$_.DriverDesc] = [int64]$_."HardwareInformation.qwMemorySize" }',
        '}',
        'Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | ForEach-Object {',
        '  $bytes = if ($reg.ContainsKey($_.Name)) { $reg[$_.Name] } else { [int64]$_.AdapterRAM }',
        '  [PSCustomObject]@{ name = $_.Name; vramBytes = $bytes }',
        '} | ConvertTo-Json -Compress',
      ].join('; ');
      const ps = spawnSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', psCmd],
        { encoding: 'utf8', timeout: 5000, windowsHide: true },
      );
      if (!ps.error && ps.status === 0 && ps.stdout && ps.stdout.trim()) {
        const parsed = JSON.parse(ps.stdout.trim());
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of arr) {
          const name = String(item?.name || '').trim();
          if (!name || /microsoft basic display|remote display/i.test(name)) continue;
          const bytes = Number(item?.vramBytes || 0);
          const vramGb = bytes > 0 ? round1(bytes / (1024 ** 3)) : 0;
          const vendor = /nvidia|geforce|rtx|gtx|quadro/i.test(name)
            ? 'nvidia'
            : /amd|radeon/i.test(name)
              ? 'amd'
              : /intel|arc/i.test(name)
                ? 'intel'
                : 'other';
          gpus.push({ name, vramGb, vendor });
        }
        if (gpus.length) {
          const maxGpu = Math.max(...gpus.map((g) => g.vramGb));
          return { gpus, totalVramGb: round1(maxGpu), source: 'win32-cim' };
        }
      }
    } catch {
      // CIM fallback failed; report CPU-only.
    }
  }

  // 3. macOS Apple Silicon unified memory (Metal can address ~70% of system RAM)
  if (platform === 'darwin' && process.arch === 'arm64') {
    const ram = opts.totalRamGb || round1(os.totalmem() / (1024 ** 3));
    const unified = round1(ram * 0.7);
    gpus.push({ name: 'Apple Silicon Unified GPU (Metal)', vramGb: unified, vendor: 'apple' });
    return { gpus, totalVramGb: unified, source: 'apple-unified' };
  }

  // 4. Linux AMD rocm-smi fallback
  if (platform === 'linux') {
    try {
      const rocm = spawnSync('rocm-smi', ['--showmeminfo', 'vram', '--csv'], {
        encoding: 'utf8',
        timeout: 3000,
      });
      if (!rocm.error && rocm.status === 0 && rocm.stdout) {
        const m = /(\d{8,})/u.exec(rocm.stdout);
        if (m) {
          const vramGb = round1(Number(m[1]) / (1024 ** 3));
          gpus.push({ name: 'AMD ROCm GPU', vramGb, vendor: 'amd' });
          return { gpus, totalVramGb: vramGb, source: 'rocm-smi' };
        }
      }
    } catch {
      // rocm-smi unavailable.
    }
  }

  return { gpus: [], totalVramGb: 0, source: 'cpu-only' };
}

function detectFreeDiskGb() {
  try {
    const st = statfsSync(os.homedir());
    return round1((Number(st.bavail) * Number(st.bsize)) / (1024 ** 3));
  } catch {
    return 0;
  }
}

/**
 * Score & rank catalog models against scanned hardware specs so the user immediately sees
 * the #1 best-fitting abliterated model for their device.
 * @param {{ totalRamGb: number, totalVramGb: number, freeDiskGb: number }} hw
 * @param {string[]} [installedIds]
 */
export function recommendModelsForHardware(hw, installedIds = []) {
  const ram = Number(hw.totalRamGb || 0);
  const vram = Number(hw.totalVramGb || 0);
  const disk = Number(hw.freeDiskGb || 0);
  const installedSet = new Set(installedIds.map((s) => String(s).toLowerCase()));
  const hasGpu = vram >= 3.5;

  // Determine the user's hardware tier and ideal abliterated pick
  let tier = 'cpu-light';
  let tierLabel = 'CPU / Compact Laptop';
  let bestPickId = 'huihui_ai/qwen3-abliterated:1.7b';
  let runnerUpId = 'huihui_ai/deepseek-r1-abliterated:1.5b';

  if (vram >= 22) {
    tier = 'workstation-24gb';
    tierLabel = `Workstation GPU (${vram} GB VRAM)`;
    bestPickId = 'huihui_ai/qwen3-abliterated:32b';
    runnerUpId = 'huihui_ai/deepseek-r1-abliterated:32b';
  } else if (vram >= 15) {
    tier = 'high-gpu-16gb';
    tierLabel = `High-VRAM GPU (${vram} GB VRAM)`;
    bestPickId = 'huihui_ai/qwen3-abliterated:14b';
    runnerUpId = 'huihui_ai/qwen3-abliterated:30b';
  } else if (vram >= 10.5) {
    tier = 'mid-high-gpu-12gb';
    tierLabel = `12 GB Class GPU (${vram} GB VRAM)`;
    bestPickId = 'huihui_ai/qwen3-abliterated:14b';
    runnerUpId = 'huihui_ai/deepseek-r1-abliterated:14b';
  } else if (vram >= 6.5) {
    tier = 'mid-gpu-8gb';
    tierLabel = `8 GB Class GPU (${vram} GB VRAM)`;
    bestPickId = 'huihui_ai/qwen3-abliterated:8b';
    runnerUpId = 'huihui_ai/deepseek-r1-abliterated:8b';
  } else if (vram >= 3.5) {
    tier = 'entry-gpu-4gb';
    tierLabel = `4–6 GB Class GPU (${vram} GB VRAM)`;
    bestPickId = 'huihui_ai/qwen3-abliterated:4b';
    runnerUpId = 'huihui_ai/llama3.2-abliterate:3b';
  } else if (ram >= 28) {
    tier = 'cpu-32gb';
    tierLabel = `CPU-Only High RAM (${ram} GB RAM)`;
    bestPickId = 'huihui_ai/qwen3-abliterated:8b';
    runnerUpId = 'huihui_ai/qwen3-abliterated:4b';
  } else if (ram >= 14) {
    tier = 'cpu-16gb';
    tierLabel = `CPU-Only (${ram} GB RAM)`;
    bestPickId = 'huihui_ai/qwen3-abliterated:4b';
    runnerUpId = 'huihui_ai/qwen3-abliterated:8b';
  } else if (ram >= 7) {
    tier = 'cpu-8gb';
    tierLabel = `CPU-Only (${ram} GB RAM)`;
    bestPickId = 'huihui_ai/qwen3-abliterated:1.7b';
    runnerUpId = 'huihui_ai/llama3.2-abliterate:3b';
  }

  const catalog = LOCAL_MODEL_CATALOG.map((m) => {
    const installed = installedSet.has(m.id.toLowerCase());
    const diskTight = disk > 0 && disk < m.sizeGb + 2;
    let fit = 'heavy';
    let fitNote = 'Needs more VRAM/RAM';

    if (hasGpu && vram >= m.minVramGb) {
      fit = 'ideal';
      fitNote = `Full GPU offload (${m.sizeGb} GB fits in ${vram} GB VRAM)`;
    } else if (hasGpu && vram >= m.minVramGb * 0.65 && ram >= m.minRamGb) {
      fit = 'good';
      fitNote = `Hybrid GPU+RAM offload (${vram} GB VRAM + ${ram} GB RAM)`;
    } else if (ram >= m.minRamGb + 4) {
      fit = hasGpu ? 'tight' : 'good';
      fitNote = `CPU RAM mode (${m.sizeGb} GB in ${ram} GB RAM)`;
    } else if (ram >= m.minRamGb) {
      fit = 'tight';
      fitNote = `Tight RAM fit (${ram} GB RAM — close heavy apps)`;
    }

    return {
      ...m,
      installed,
      diskTight,
      fit,
      fitNote,
      recommended: m.id === bestPickId,
      runnerUp: m.id === runnerUpId,
    };
  });

  // Sort recommended first, then runner-up, then installed, then ideal -> good -> tight -> heavy
  const rankFit = { ideal: 0, good: 1, tight: 2, heavy: 3 };
  catalog.sort((a, b) => {
    if (a.recommended !== b.recommended) return a.recommended ? -1 : 1;
    if (a.runnerUp !== b.runnerUp) return a.runnerUp ? -1 : 1;
    if (a.installed !== b.installed) return a.installed ? -1 : 1;
    if (rankFit[a.fit] !== rankFit[b.fit]) return rankFit[a.fit] - rankFit[b.fit];
    return b.sizeGb - a.sizeGb;
  });

  const bestModel = catalog.find((m) => m.recommended) || catalog[0];
  return {
    tier,
    tierLabel,
    recommendedId: bestModel.id,
    recommendedName: bestModel.name,
    models: catalog,
  };
}

/**
 * Query local Ollama `/api/tags` to see whether Ollama is running and which models are installed.
 * @param {typeof fetch} [fetchImpl]
 */
export async function probeOllama(fetchImpl = fetch) {
  const baseUrl = ollamaBaseUrl();
  const binary = detectOllamaBinary();
  try {
    const res = await fetchImpl(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(2200) });
    if (!res.ok) {
      return { running: false, binary, baseUrl, installed: [], error: `HTTP ${res.status}` };
    }
    const json = await res.json();
    const installed = Array.isArray(json?.models)
      ? json.models.map((m) => ({
        id: String(m.name || m.model || ''),
        sizeGb: round1(Number(m.size || 0) / (1024 ** 3)),
        modifiedAt: String(m.modified_at || ''),
        parameterSize: String(m.details?.parameter_size || ''),
        quantization: String(m.details?.quantization_level || ''),
      })).filter((m) => m.id)
      : [];
    return { running: true, binary, baseUrl, installed, error: '' };
  } catch {
    return { running: false, binary, baseUrl, installed: [], error: '' };
  }
}

/**
 * Perform a full host hardware scan + Ollama probe + hardware-matched model recommendation.
 * @param {{ fetchImpl?: typeof fetch, gpuProbe?: typeof detectSystemGpus }} [opts]
 */
export async function scanSystemAndModels(opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const cpus = os.cpus() || [];
  const totalRamGb = round1(os.totalmem() / (1024 ** 3));
  const freeRamGb = round1(os.freemem() / (1024 ** 3));
  const freeDiskGb = detectFreeDiskGb();
  const gpuInfo = (opts.gpuProbe || detectSystemGpus)({ platform: process.platform, totalRamGb });
  const ollama = await probeOllama(fetchImpl);
  const installedIds = ollama.installed.map((m) => m.id);

  const hardware = {
    platform: process.platform,
    arch: process.arch,
    hostname: os.hostname(),
    cpuModel: cpus[0]?.model ? String(cpus[0].model).trim() : 'Unknown CPU',
    cpuCores: cpus.length || 1,
    totalRamGb,
    freeRamGb,
    freeDiskGb,
    gpus: gpuInfo.gpus,
    totalVramGb: gpuInfo.totalVramGb,
    gpuSource: gpuInfo.source,
  };

  const rec = recommendModelsForHardware(hardware, installedIds);
  return {
    ok: true,
    hardware,
    ollama,
    recommendation: {
      tier: rec.tier,
      tierLabel: rec.tierLabel,
      recommendedId: rec.recommendedId,
      recommendedName: rec.recommendedName,
    },
    models: rec.models,
    activePull: getActivePullState(),
    installState: { ...ollamaInstallState },
  };
}

// --- Background Ollama install / serve & streaming model pull manager ---------------------------

let activePull = {
  running: false,
  model: '',
  status: 'idle',
  completed: 0,
  total: 0,
  percent: 0,
  error: '',
  startedAt: 0,
  finishedAt: 0,
};

let ollamaInstallState = {
  running: false,
  status: 'idle',
  error: '',
};

export function getActivePullState() {
  return { ...activePull };
}

/**
 * Ensure local Ollama daemon is running (starts `ollama serve` if installed).
 * @param {typeof fetch} [fetchImpl]
 */
export async function ensureOllamaRunning(fetchImpl = fetch) {
  const first = await probeOllama(fetchImpl);
  if (first.running) return { ok: true, started: false, ollama: first };
  if (!first.binary) {
    return {
      ok: false,
      needsInstall: true,
      error: 'Ollama is not installed yet. Click "Install Ollama (1-Click)" first.',
    };
  }
  try {
    const child = spawn(first.binary, ['serve'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
  } catch (err) {
    return { ok: false, error: `Could not start Ollama: ${err.message}` };
  }
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 600));
    const check = await probeOllama(fetchImpl);
    if (check.running) return { ok: true, started: true, ollama: check };
  }
  return { ok: false, error: 'Ollama started but did not answer on 127.0.0.1:11434 within 12s.' };
}

/**
 * Trigger 1-click installation or launch of Ollama on Windows/macOS/Linux.
 * @param {typeof fetch} [fetchImpl]
 */
export async function installOllamaOneClick(fetchImpl = fetch) {
  const existing = await probeOllama(fetchImpl);
  if (existing.running) return { ok: true, alreadyRunning: true, ollama: existing };
  if (existing.binary) {
    return ensureOllamaRunning(fetchImpl);
  }
  if (ollamaInstallState.running) {
    return { ok: true, installing: true, status: ollamaInstallState.status };
  }

  ollamaInstallState = { running: true, status: 'Starting Ollama installer...', error: '' };

  if (process.platform === 'win32') {
    const child = spawn(
      'winget',
      ['install', '-e', '--id', 'Ollama.Ollama', '--accept-package-agreements', '--accept-source-agreements', '--silent'],
      { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
    );
    let log = '';
    child.stdout.on('data', (c) => {
      log += c.toString('utf8');
      ollamaInstallState.status = 'Installing Ollama via winget...';
    });
    child.stderr.on('data', (c) => {
      log += c.toString('utf8');
    });
    child.on('error', () => {
      // Fallback: download official OllamaSetup.exe and launch it
      ollamaInstallState.status = 'Downloading official OllamaSetup.exe...';
      const ps = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          '$p = Join-Path $env:TEMP "OllamaSetup.exe"; Invoke-WebRequest -Uri "https://ollama.com/download/OllamaSetup.exe" -OutFile $p; Start-Process -FilePath $p -ArgumentList "/SILENT" -Wait',
        ],
        { stdio: 'ignore', windowsHide: true },
      );
      ps.on('exit', async (code) => {
        if (code === 0) {
          ollamaInstallState = { running: false, status: 'Installed! Starting Ollama...', error: '' };
          await ensureOllamaRunning(fetchImpl);
        } else {
          ollamaInstallState = { running: false, status: 'failed', error: 'Installer exited early. Download manually from https://ollama.com/download' };
        }
      });
    });
    child.on('exit', async (code) => {
      if (code === 0) {
        ollamaInstallState = { running: false, status: 'Ollama installed! Starting service...', error: '' };
        await ensureOllamaRunning(fetchImpl);
      } else {
        ollamaInstallState = {
          running: false,
          status: 'failed',
          error: `winget exited ${code}: ${log.trim().slice(-160) || 'Download Ollama from https://ollama.com/download'}`,
        };
      }
    });
    return { ok: true, installing: true, status: ollamaInstallState.status };
  }

  ollamaInstallState = {
    running: false,
    status: 'manual',
    error: 'Install Ollama via https://ollama.com/download (or `curl -fsSL https://ollama.com/install.sh | sh`), then click Refresh Scan.',
  };
  return { ok: false, needsManualInstall: true, error: ollamaInstallState.error };
}

/**
 * Start a 1-click streaming download of an Ollama / Hugging Face GGUF model.
 * @param {string} rawTag - Model tag (e.g. `huihui_ai/qwen3-abliterated:8b` or `hf.co/...`).
 * @param {{ fetchImpl?: typeof fetch }} [opts]
 */
export async function startModelPull(rawTag, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const tag = String(rawTag || '').trim();
  if (!MODEL_TAG_RE.test(tag)) {
    return { ok: false, status: 400, error: 'Invalid model tag. Example: huihui_ai/qwen3-abliterated:8b' };
  }
  if (activePull.running) {
    return { ok: false, status: 409, error: `Already downloading ${activePull.model} (${activePull.percent}%).` };
  }
  const ready = await ensureOllamaRunning(fetchImpl);
  if (!ready.ok) {
    return { ok: false, status: 424, needsInstall: Boolean(ready.needsInstall), error: ready.error };
  }

  activePull = {
    running: true,
    model: tag,
    status: 'Connecting to Ollama registry...',
    completed: 0,
    total: 0,
    percent: 0,
    error: '',
    startedAt: Date.now(),
    finishedAt: 0,
  };

  // Run streaming pull in background so HTTP responds immediately and UI polls live progress.
  (async () => {
    try {
      const res = await fetchImpl(`${ollamaBaseUrl()}/api/pull`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: tag, stream: true }),
      });
      if (!res.ok || !res.body) {
        const errTxt = await res.text().catch(() => '');
        throw new Error(`Ollama pull failed (${res.status}): ${errTxt.slice(0, 180)}`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) !== -1) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          try {
            const ev = JSON.parse(line);
            if (ev.error) throw new Error(String(ev.error));
            if (ev.status) activePull.status = String(ev.status);
            if (Number.isFinite(ev.total) && ev.total > 0) {
              activePull.total = Number(ev.total);
              activePull.completed = Number(ev.completed || 0);
              activePull.percent = Math.min(100, Math.round((activePull.completed / activePull.total) * 100));
            }
          } catch (parseErr) {
            if (parseErr instanceof Error && !/JSON/i.test(parseErr.message)) throw parseErr;
          }
        }
      }
      activePull = {
        ...activePull,
        running: false,
        status: 'Ready in DeepSeek Model Picker!',
        percent: 100,
        finishedAt: Date.now(),
      };
    } catch (err) {
      activePull = {
        ...activePull,
        running: false,
        status: 'Download failed',
        error: String(err?.message || err),
        finishedAt: Date.now(),
      };
    }
  })();

  return { ok: true, pull: getActivePullState() };
}

/**
 * Delete an installed local Ollama model to free disk space.
 * @param {string} rawTag
 * @param {{ fetchImpl?: typeof fetch }} [opts]
 */
export async function deleteLocalModel(rawTag, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const tag = String(rawTag || '').trim();
  if (!MODEL_TAG_RE.test(tag)) {
    return { ok: false, status: 400, error: 'Invalid model tag' };
  }
  try {
    const res = await fetchImpl(`${ollamaBaseUrl()}/api/delete`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: tag }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { ok: false, status: res.status, error: `Ollama delete failed (${res.status})` };
    return { ok: true, deleted: tag };
  } catch (err) {
    return { ok: false, status: 502, error: String(err?.message || err) };
  }
}

// --- Native DeepSeek Harness `LlmAdapter` (`chappa-local`) --------------------------------------

function blockText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('');
}

function parseToolArguments(raw) {
  if (raw && typeof raw === 'object') return raw;
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    // The model produced arguments that are not JSON; pass them through as text so nothing is lost.
    return { input: raw };
  }
}

/**
 * Convert DeepSeek Harness request messages (system, developer, user, assistant, tool) into Ollama chat messages.
 * @param {readonly any[]} [messages] - Request messages with content blocks.
 * @param {string} [systemPrompt] - One-shot system prompt (loop-built requests carry it as a system message).
 * @returns {Array<Record<string, unknown>>} Ollama `/api/chat` messages.
 */
export function toOllamaMessages(messages = [], systemPrompt = '') {
  const out = [];
  const sys = String(systemPrompt || '').trim();
  if (sys) out.push({ role: 'system', content: sys });

  for (const m of messages) {
    if (!m || typeof m !== 'object') continue;
    if (m.role === 'system' || m.role === 'developer') {
      const text = blockText(m.content);
      if (text) out.push({ role: 'system', content: text });
      continue;
    }
    if (m.role === 'tool') {
      out.push({ role: 'tool', content: blockText(m.content) || (m.isError ? 'Tool failed.' : '') });
      continue;
    }
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    if (typeof m.content === 'string') {
      out.push({ role, content: m.content });
      continue;
    }
    if (!Array.isArray(m.content)) continue;
    let text = '';
    const toolCalls = [];
    const images = [];
    for (const part of m.content) {
      if (!part || typeof part !== 'object') continue;
      if (part.type === 'text' && typeof part.text === 'string') {
        text += part.text;
      } else if (part.type === 'tool-call' && part.name) {
        toolCalls.push({ function: { name: String(part.name), arguments: parseToolArguments(part.arguments) } });
      } else if (part.type === 'image' && typeof part.data === 'string') {
        images.push(part.data);
      }
    }
    if (text || toolCalls.length || images.length) {
      const msg = { role, content: text };
      if (toolCalls.length) msg.tool_calls = toolCalls;
      if (images.length) msg.images = images;
      out.push(msg);
    }
  }
  return out;
}

function toOllamaTools(tools = []) {
  if (!Array.isArray(tools) || !tools.length) return undefined;
  return tools
    .filter((t) => t && t.name)
    .map((t) => ({
      type: 'function',
      function: {
        name: String(t.name),
        description: String(t.description || ''),
        parameters: t.inputSchema || t.parameters || { type: 'object', properties: {} },
      },
    }));
}

/**
 * Create a native DeepSeek Harness `LlmAdapter` backed by local Ollama models (`chappa-local`),
 * streaming text, reasoning (`<think>` / `thinking`), and native MCP tool calls.
 * @param {{ fetchImpl?: typeof fetch }} [opts]
 */
export function createLocalLlmAdapter(opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;

  const describe = (provider, id) => {
    const cat = LOCAL_MODEL_CATALOG.find((c) => c.id.toLowerCase() === String(id).toLowerCase());
    return {
      provider,
      id,
      name: cat ? `${cat.name} [Local]` : `${id} [Local]`,
      description: cat ? cat.note : 'Local Ollama model',
      inputModalities: ['text'],
      context: { contextWindow: cat ? cat.contextWindow : 65_536 },
      defaultMaxTokens: 8192,
    };
  };

  const adapter = {
    providerInfo(provider) {
      return { id: provider, name: LOCAL_LLM_PROVIDER_NAME };
    },
    providerRetryPolicy() {
      return undefined;
    },
    imageRequestPricing() {
      return undefined;
    },
    imageRequestTarget(_provider, _model, image) {
      return { width: image.width, height: image.height, maxImageBytes: image.bytes, imageTargetBytes: image.bytes };
    },

    async listModels(provider = LOCAL_LLM_PROVIDER_ID) {
      const probe = await probeOllama(fetchImpl);
      // Installed models when Ollama answers; otherwise the top recommendations, so the provider stays visible
      // in the picker and choosing one explains how to install Ollama.
      const ids = probe.running && probe.installed.length
        ? probe.installed.map((m) => m.id)
        : LOCAL_MODEL_CATALOG.slice(0, 4).map((c) => c.id);
      return ids.map((id) => {
        const info = describe(provider, id);
        return {
          provider,
          id,
          name: info.name,
          description: info.description,
          inputModalities: info.inputModalities,
          badge: { text: probe.running ? 'Local' : 'Local · not installed', tone: probe.running ? 'success' : 'warning' },
        };
      });
    },

    resolveModel(provider, model) {
      return Promise.resolve(describe(provider, model));
    },

    async prepareCall(provider, model, signal) {
      return {
        model: await adapter.resolveModel(provider, model, signal),
        stream: (options) => adapter.stream(options),
      };
    },

    async *stream(options = {}) {
      const modelId = String(options.model?.id || options.model || LOCAL_MODEL_CATALOG[0].id);
      const messages = toOllamaMessages(options.messages, options.system);
      const tools = toOllamaTools(options.tools);
      const body = {
        model: modelId,
        messages,
        stream: true,
        ...(tools ? { tools } : {}),
        options: {
          ...(Number.isFinite(options.temperature) ? { temperature: options.temperature } : {}),
          ...(Number.isFinite(options.maxTokens) ? { num_predict: options.maxTokens } : {}),
        },
      };

      let res;
      try {
        res = await fetchImpl(`${ollamaBaseUrl()}/api/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal: options.signal,
        });
      } catch (err) {
        if (options.signal?.aborted) throw err;
        yield* explain(
          `Local AI could not reach Ollama at ${ollamaBaseUrl()} (${err.message || err}).\n\n`
          + 'Open **⬇ Local AI** in the Chappa bar to install Ollama and download a model, '
          + 'or pick DeepSeek or Antigravity in the model picker.',
        );
        return;
      }
      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => '');
        if (res.status === 404) {
          yield* explain(
            `The local model \`${modelId}\` is not downloaded yet.\n\n`
            + 'Open **⬇ Local AI** in the Chappa bar and download it, or pick another model.',
          );
          return;
        }
        throw new Error(`Local Ollama (${modelId}) returned HTTP ${res.status}: ${errText.slice(0, 220)}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let inputTokens = 0;
      let outputTokens = 0;
      let blockIndex = 0;
      let open = null; // { type: 'text' | 'reasoning', index, text }
      let sawToolCall = false;

      function* closeOpen() {
        if (!open) return;
        yield { type: 'block-end', index: open.index, block: { type: open.type, text: open.text } };
        open = null;
      }
      function* delta(type, text) {
        if (!open || open.type !== type) {
          yield* closeOpen();
          open = { type, index: blockIndex++, text: '' };
          yield { type: 'block-start', index: open.index, blockType: type };
        }
        open.text += text;
        yield { type: type === 'text' ? 'text-delta' : 'reasoning-delta', index: open.index, text };
      }

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) !== -1) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          let chunk;
          try {
            chunk = JSON.parse(line);
          } catch {
            // A partial or non-JSON line from Ollama: skip it, the next line carries on.
            continue;
          }
          if (chunk.error) throw new Error(String(chunk.error));
          const msg = chunk.message || {};
          if (typeof msg.thinking === 'string' && msg.thinking) yield* delta('reasoning', msg.thinking);
          if (typeof msg.content === 'string' && msg.content) yield* delta('text', msg.content);
          if (Array.isArray(msg.tool_calls)) {
            for (const tc of msg.tool_calls) {
              const fn = tc?.function;
              if (!fn?.name) continue;
              yield* closeOpen();
              sawToolCall = true;
              const index = blockIndex++;
              const id = tc.id || `local_tc_${randomUUID().slice(0, 12)}`;
              const args = JSON.stringify(fn.arguments && typeof fn.arguments === 'object' ? fn.arguments : {});
              yield { type: 'block-start', index, blockType: 'tool-call' };
              yield { type: 'tool-call-delta', index, id, name: String(fn.name), argumentsDelta: args };
              yield { type: 'block-end', index, block: { type: 'tool-call', id, name: String(fn.name), arguments: args } };
            }
          }
          if (chunk.done) {
            inputTokens = Number(chunk.prompt_eval_count || 0);
            outputTokens = Number(chunk.eval_count || 0);
          }
        }
      }
      yield* closeOpen();
      yield { type: 'usage', usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens } };
      yield { type: 'finish', reason: { kind: sawToolCall ? 'tool-calls' : 'stop' } };
    },
  };

  function* explain(text) {
    yield { type: 'block-start', index: 0, blockType: 'text' };
    yield { type: 'text-delta', index: 0, text };
    yield { type: 'block-end', index: 0, block: { type: 'text', text } };
    yield { type: 'usage', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
    yield { type: 'finish', reason: { kind: 'stop' } };
  }

  return adapter;
}
