---
name: threat-intel
description: "Operate the Threat Intelligence plugin in DeepSeek Harness: enrich IPs, domains, hashes, and ASNs; check Shodan InternetDB, CISA KEV, FIRST EPSS, NVD CVE, Google OSV.dev dependency vulnerabilities, RDAP, DNS/SPF/DMARC posture, and live Feodo/SSLBL/Spamhaus DROP/CINS/Tor blocklists; and extract defanged IOCs."
whenToUse: "Use when the user asks to investigate or enrich an IP, domain, URL, file hash, ASN, or CVE; check CISA KEV or EPSS exploit likelihood; audit package.json/requirements.txt/go.mod dependencies for CVEs; extract IOCs from logs; check SPF/DMARC email posture; or enrich indicators before updating a Vigil SOC case."
user-invocable: true
disable-model-invocation: false
---

# Threat Intelligence in DeepSeek Harness

Use the **Threat Intelligence plugin** (`@chappa/threat-intel`) to enrich IOCs, prioritize vulnerabilities, and audit software dependencies with live public feeds out of the box (plus optional keyed providers when configured). In user-facing replies, refer to it as the **Threat Intelligence plugin** rather than raw MCP plumbing.

## 1. Check and Load Tools

Tools are registered under the `mcp__threat-intel__*` namespace:

* If `mcp__threat-intel__load_tools` is in your tool list (`toolLoading: on-demand`), call it first with the exact tool names you need below.
* If `mcp__threat-intel__*` tools are already directly in your tool list (`toolLoading: eager`), call them directly.
* If **no** `mcp__threat-intel__*` tools exist in the session, give the user the one-command install:
  * **Linux / macOS / WSL:** `./plugins/threat-intel/install.sh --profile desktop`
  * **Windows (PowerShell):** `.\plugins\threat-intel\install.ps1 -Profile desktop`
  * **DSH CLI bundle:** `dsh plugin --profile desktop add ./plugins/threat-intel`

## 2. Complete Tool Catalog (12 Tools)

### Indicator Enrichment & Infrastructure Recon
* `mcp__threat-intel__enrich_ip` — composite public IPv4 dossier: Shodan InternetDB (open ports, CPEs, CVEs, tags), RIPEstat BGP/ASN, RDAP netblock & abuse contact, reverse DNS, live blocklists (Feodo Tracker C2, SSLBL C2, Spamhaus DROP CIDR, CINSscore Badguys, Tor Exit Nodes), plus optional VirusTotal, AbuseIPDB, GreyNoise, and AlienVault OTX.
* `mcp__threat-intel__enrich_domain` — DNS (A/AAAA/MX/NS/TXT/CAA), SPF/DMARC posture, RDAP registrar & domain age (flags newly registered domains), resolved-IP blocklist pivot, plus optional VirusTotal & OTX.
* `mcp__threat-intel__enrich_hash` — MD5/SHA1/SHA256 malware lookup across configured keyed providers (`VIRUSTOTAL_API_KEY`, `ABUSECH_AUTH_KEY`, `OTX_API_KEY`).
* `mcp__threat-intel__lookup_asn` — RIPEstat ASN holder organization and announced BGP prefixes.
* `mcp__threat-intel__check_blocklists` — batch-check up to 50 IPv4 addresses against Feodo Tracker, SSLBL, Spamhaus DROP, CINSscore, and Tor Exits.
* `mcp__threat-intel__check_dns_email_security` — inspect SPF, DMARC policy (`p=none|quarantine|reject`), MX/NS, and CAA TLS records.

### Vulnerability Intelligence & Supply-Chain Auditing
* `mcp__threat-intel__lookup_cve` — single-call CVE dossier combining NIST NVD v2 (CVSS + CWEs), CISA KEV (`in_cisa_kev`, ransomware use, remediation due date), and FIRST EPSS 30-day exploitation probability with priority tier (`P0_EXPLOITED_KEV` through `P4_LOW`).
* `mcp__threat-intel__search_cisa_kev` — search or list recent CISA Known Exploited Vulnerabilities by vendor, keyword, or `ransomware_only`.
* `mcp__threat-intel__check_package_vulns` — query Google OSV.dev for known vulnerabilities in a package & version (`npm`, `PyPI`, `Go`, `crates.io`, `Maven`, `NuGet`, `Debian`, `Ubuntu`, `Alpine`).
* `mcp__threat-intel__audit_dependency_file` — parse a local `package.json`, `package-lock.json`, `requirements.txt`, or `go.mod` and batch-query OSV.dev for all vulnerable dependencies.

### Extraction & Feed Health
* `mcp__threat-intel__extract_iocs` — extract deduplicated public/private IPv4s, domains, URLs, hashes, CVEs, and MITRE ATT&CK IDs from raw logs or text (handles defanged `hxxp`, `[.]`, `[:]`).
* `mcp__threat-intel__feed_status` — show live keyless feed cache ages/counts and which optional API keys are active.

## 3. Recommended Cybersecurity Workflow

1. **Extract:** Run `extract_iocs` on raw logs, alerts, or emails first to isolate public IPv4s, domains, hashes, and CVEs cleanly.
2. **Triage & Enrich:** Run `check_blocklists` for IP batches, then `enrich_ip` / `enrich_domain` / `lookup_cve` on high-interest indicators. Always report which providers actually responded and note any `provider_errors` or unconfigured optional keys honestly.
3. **Prioritize Vulns:** Treat `in_cisa_kev: true` (`P0_EXPLOITED_KEV`) and high EPSS (`>= 50%`) above raw CVSS score alone.
4. **Sync with Vigil SOC:** When `@chappa/vigil` is enabled, attach confirmed malicious IOCs to the active case with `mcp__vigil__bulk_add_iocs`, log enrichment findings with `mcp__vigil__add_case_activity`, and stage `block_ip` / `block_domain` via `mcp__vigil__create_approval_action` for human review.

## 4. Optional API Keys

Keyless feeds work out of the box. To unlock additional reputation & malware hash coverage, advise the user to export `VIRUSTOTAL_API_KEY`, `ABUSEIPDB_API_KEY`, `GREYNOISE_API_KEY`, `OTX_API_KEY`, `ABUSECH_AUTH_KEY`, or `NVD_API_KEY` in their local environment — never ask them to paste secrets into chat.
