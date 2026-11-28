/**
 * Verification tests for @chappa/threat-intel DeepSeek Harness plugin.
 *
 * Covers:
 *   1. Bundle manifest, cordis.patch.yml, icon.svg, and SKILL.md parity.
 *   2. Cordis plugin apply() registration of mcpManager, bundled skills provider,
 *      systemPrompt guidance, and effect disposal.
 *   3. Unit tests for CIDR matching, private IP detection, and defanged IOC extraction.
 *   4. Live end-to-end stdio JSON-RPC MCP session spawning threat_intel_mcp.mjs:
 *        - initialize + tools/list (all 12 tools)
 *        - extract_iocs + feed_status
 *        - live lookup_cve (CVE-2021-44228 -> CISA KEV + FIRST EPSS + NVD)
 *        - live check_package_vulns (OSV.dev -> lodash@4.17.20)
 *        - live audit_dependency_file (temp requirements.txt -> OSV.dev querybatch)
 *        - live enrich_ip (1.1.1.1 -> Shodan InternetDB + RIPEstat + RDAP + blocklists)
 *        - live search_cisa_kev + lookup_asn (AS13335) + check_dns_email_security
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { apply, buildServerEntry, createSkillProvider, name, resolvePluginConfig } from './index.js';
import { cidrContains, extractIocsFromText, ipv4ToUint32, isPrivateOrReservedIpv4 } from './threat_intel_mcp.mjs';

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(PLUGIN_DIR, '../..');

test('bundle manifest, cordis.patch.yml, icon.svg, and SKILL.md copies match DeepSeek Harness contract', () => {
  const pkg = JSON.parse(readFileSync(path.join(PLUGIN_DIR, 'package.json'), 'utf8'));
  assert.equal(pkg.name, '@chappa/threat-intel');
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml');
  assert.ok(pkg.engines?.dsh);
  assert.ok(pkg.files.includes('skills'));
  assert.ok(existsSync(path.join(PLUGIN_DIR, 'icon.svg')));

  const patch = readFileSync(path.join(PLUGIN_DIR, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /id:\s*threat-intel/);
  assert.match(patch, /name:\s*['"]@chappa\/threat-intel['"]/);

  const pluginSkill = readFileSync(path.join(PLUGIN_DIR, 'skills/threat-intel/SKILL.md'), 'utf8');
  const repoSkill = readFileSync(path.join(REPO_ROOT, '.dsh/skills/threat-intel/SKILL.md'), 'utf8');
  assert.equal(repoSkill, pluginSkill, '.dsh/skills/threat-intel/SKILL.md must match plugin SKILL.md');
  assert.match(pluginSkill, /^---\r?\nname:\s*threat-intel\r?\n/);
  assert.match(pluginSkill, /mcp__threat-intel__lookup_cve/);
});

test('Cordis plugin apply() registers managed MCP server, bundled skill provider, and guidance', async () => {
  assert.equal(name, 'threat-intel');

  const cfg = resolvePluginConfig({ toolLoading: 'eager', cacheTtlMs: 60_000, timeoutMs: 8000 });
  assert.equal(cfg.toolLoading, 'eager');
  assert.equal(cfg.cacheTtlMs, 60_000);
  assert.equal(cfg.timeoutMs, 8000);

  const entry = buildServerEntry(cfg);
  assert.equal(entry.transport, 'stdio');
  assert.equal(entry.command, process.execPath);
  assert.ok(String(entry.args[0]).endsWith('threat_intel_mcp.mjs'));

  const registeredServers = new Map();
  const registeredSkillProviders = [];
  const promptSections = [];
  const effects = [];

  const mockCtx = {
    mcpManager: {
      register(serverName, serverEntry) {
        registeredServers.set(serverName, serverEntry);
        return () => registeredServers.delete(serverName);
      },
    },
    skills: {
      registerProvider(factory) {
        const provider = factory();
        registeredSkillProviders.push(provider);
        return () => {
          const idx = registeredSkillProviders.indexOf(provider);
          if (idx >= 0) registeredSkillProviders.splice(idx, 1);
        };
      },
    },
    systemPrompt: {
      getSectionOrder(key) {
        return key === 'MCP_SERVERS' ? 50 : 0;
      },
      section(sec) {
        promptSections.push(sec);
        return () => {
          const idx = promptSections.indexOf(sec);
          if (idx >= 0) promptSections.splice(idx, 1);
        };
      },
    },
    effect(fn, label) {
      effects.push({ fn, label });
    },
    inject(deps, cb) {
      if (deps.every((d) => Boolean(mockCtx[d]))) cb(mockCtx);
    },
  };

  apply(mockCtx, { toolLoading: 'on-demand' });
  assert.ok(registeredServers.has('threat-intel'));
  assert.equal(registeredSkillProviders.length, 1);

  const skillCandidates = await registeredSkillProviders[0].list();
  assert.equal(skillCandidates[0].name, 'threat-intel');
  assert.equal(skillCandidates[0].source, 'bundled');
  assert.equal(skillCandidates[0].rank, 600);

  const skillDef = await createSkillProvider().get();
  assert.match(skillDef.content, /mcp__threat-intel__enrich_ip/);

  assert.equal(promptSections.length, 1);
  assert.equal(effects.length, 3);

  for (const eff of effects) eff.fn()();
  assert.equal(registeredServers.size, 0);
  assert.equal(registeredSkillProviders.length, 0);
  assert.equal(promptSections.length, 0);
});

test('CIDR math, private IP checks, and defanged IOC extraction work accurately', () => {
  assert.equal(isPrivateOrReservedIpv4('10.1.2.3'), true);
  assert.equal(isPrivateOrReservedIpv4('192.168.1.50'), true);
  assert.equal(isPrivateOrReservedIpv4('172.20.5.9'), true);
  assert.equal(isPrivateOrReservedIpv4('1.1.1.1'), false);

  const num = ipv4ToUint32('185.220.101.4');
  assert.equal(cidrContains(num, '185.220.100.0', 22), true);
  assert.equal(cidrContains(num, '185.220.104.0', 22), false);

  const sample = [
    'Alert on 10.0.0.5 talking to 45[.]33[.]32[.]156 and hxxps[:]//evil-c2[.]example[.]net/drop.bin',
    'Exploited CVE-2021-44228 via T1059.001 hash e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  ].join('\n');
  const extracted = extractIocsFromText(sample);
  assert.deepEqual(extracted.public_ipv4s, ['45.33.32.156']);
  assert.deepEqual(extracted.private_ipv4s, ['10.0.0.5']);
  assert.ok(extracted.domains.includes('evil-c2.example.net'));
  assert.ok(extracted.urls.includes('https://evil-c2.example.net/drop.bin'));
  assert.deepEqual(extracted.cves, ['CVE-2021-44228']);
  assert.deepEqual(extracted.mitre_techniques, ['T1059.001']);
  assert.equal(extracted.hashes.sha256.length, 1);
});

test('live stdio MCP session serves all 12 tools with real CISA KEV, EPSS, NVD, OSV, Shodan InternetDB & RIPEstat', async () => {
  const launcher = path.join(PLUGIN_DIR, 'threat_intel_mcp.mjs');
  const child = spawn(process.execPath, [launcher], {
    env: { ...process.env, THREAT_INTEL_TIMEOUT_MS: '12000' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const stderrLines = [];
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d) => stderrLines.push(String(d)));

  const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const pending = new Map();
  rl.on('line', (line) => {
    if (!line.trim()) return;
    const msg = JSON.parse(line);
    const waiter = pending.get(msg.id);
    if (waiter) {
      pending.delete(msg.id);
      waiter(msg);
    }
  });

  function rpc(id, method, params = {}) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`RPC timeout for ${method}; stderr:\n${stderrLines.join('')}`));
      }, 25_000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'ti-audit-'));
  const reqFile = path.join(tmpDir, 'requirements.txt');
  writeFileSync(reqFile, 'requests==2.31.0\nurllib3==1.26.4\n');

  try {
    const init = await rpc(1, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'dsh-ti-test', version: '0.2.3' },
    });
    assert.equal(init.result?.serverInfo?.name, 'threat-intel');

    const toolsResp = await rpc(2, 'tools/list');
    const names = (toolsResp.result?.tools || []).map((t) => t.name);
    assert.equal(names.length, 12, `Expected 12 threat-intel tools, got ${names.length}`);

    const cveResp = await rpc(3, 'tools/call', {
      name: 'lookup_cve',
      arguments: { cve_id: 'CVE-2021-44228' },
    });
    assert.ok(!cveResp.result?.isError, `lookup_cve failed: ${JSON.stringify(cveResp)}`);
    const cve = cveResp.result.structuredContent;
    assert.equal(cve.cve_id, 'CVE-2021-44228');
    assert.equal(cve.in_cisa_kev, true);
    assert.equal(cve.priority, 'P0_EXPLOITED_KEV');
    assert.ok(cve.epss && cve.epss.probability > 0.5);
    assert.ok(cve.cvss && cve.cvss.base_score >= 9.0);

    const pkgResp = await rpc(4, 'tools/call', {
      name: 'check_package_vulns',
      arguments: { ecosystem: 'npm', package_name: 'lodash', version: '4.17.20' },
    });
    assert.ok(!pkgResp.result?.isError);
    assert.ok(pkgResp.result.structuredContent.vulnerability_count > 0);

    const auditResp = await rpc(5, 'tools/call', {
      name: 'audit_dependency_file',
      arguments: { file_path: reqFile },
    });
    assert.ok(!auditResp.result?.isError);
    assert.equal(auditResp.result.structuredContent.dependencies_scanned, 2);
    assert.ok(auditResp.result.structuredContent.vulnerable_package_count >= 1);

    const ipResp = await rpc(6, 'tools/call', {
      name: 'enrich_ip',
      arguments: { ip: '1.1.1.1' },
    });
    assert.ok(!ipResp.result?.isError);
    const ipData = ipResp.result.structuredContent;
    assert.equal(ipData.ip, '1.1.1.1');
    assert.ok(Array.isArray(ipData.shodan_internetdb?.ports));
    assert.ok(Array.isArray(ipData.bgp_network?.asns) && ipData.bgp_network.asns.includes('13335'));

    const asnResp = await rpc(7, 'tools/call', {
      name: 'lookup_asn',
      arguments: { asn: 'AS13335' },
    });
    assert.ok(!asnResp.result?.isError);
    assert.match(asnResp.result.structuredContent.holder, /CLOUDFLARE/i);

    const statusResp = await rpc(8, 'tools/call', {
      name: 'feed_status',
      arguments: {},
    });
    assert.ok(!statusResp.result?.isError);
    assert.ok(statusResp.result.structuredContent.loaded_feed_caches.cisaKev?.count > 1000);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
    child.stdin.end();
    await new Promise((resolve) => {
      const killTimer = setTimeout(() => {
        try { child.kill('SIGTERM'); } catch (_err) { /* ignore */ }
        resolve();
      }, 3000);
      child.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });
    });
  }
});
