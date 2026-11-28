# @chappa/threat-intel — Defensive Threat Intelligence Plugin for DeepSeek Harness

Zero-dependency Node.js 22 MCP plugin providing **12 live threat intelligence, vulnerability prioritization, and IOC enrichment tools** natively inside DeepSeek Harness. Works keyless out of the box and automatically upgrades with optional enterprise API keys when configured.

## Keyless Live Sources (Active Out of the Box)

* **Shodan InternetDB** — open ports, CPEs, exposed CVEs, hostnames, and tags for public IPv4s
* **CISA KEV** — official live Known Exploited Vulnerabilities catalog (ransomware flag, remediation due dates)
* **FIRST EPSS** — live 30-day exploitation probability and percentile for any CVE
* **NIST NVD CVE API v2** — CVSS scores, vectors, CWEs, and advisories
* **Google OSV.dev** — single-package and batch lockfile vulnerability auditing (`package.json`, `package-lock.json`, `requirements.txt`, `go.mod`)
* **RDAP & RIPEstat** — registrar, registration age, abuse contacts, CIDR netblocks, BGP ASN holders, and announced prefixes
* **5 Live Blocklists (cached 15 min):** Feodo Tracker C2, SSLBL Botnet C2, Spamhaus DROP (CIDR matching), CINSscore Badguys, Tor Exit Nodes
* **Native DNS Posture:** A/AAAA/MX/NS/TXT/CAA + SPF & DMARC anti-spoofing audit

## Optional Keyed Providers

Export any of these environment variables (or configure in `cordis.patch.yml`) to automatically include them in `enrich_ip`, `enrich_domain`, `enrich_hash`, and `lookup_cve`:

* `VIRUSTOTAL_API_KEY` — IP, domain, and file hash detections
* `ABUSEIPDB_API_KEY` — IP abuse confidence score and report history
* `GREYNOISE_API_KEY` — internet background scanner vs targeted threat classification
* `OTX_API_KEY` — AlienVault OTX threat pulses for IPs, domains, and hashes
* `ABUSECH_AUTH_KEY` — MalwareBazaar hash lookups
* `NVD_API_KEY` — higher NIST NVD rate limits

## All 12 Tools (`mcp__threat-intel__*`)

| Tool | Purpose |
| --- | --- |
| `enrich_ip` | Multi-source IPv4 intelligence + explainable risk verdict |
| `enrich_domain` | DNS, SPF/DMARC, RDAP age/registrar, resolved-IP blocklist pivot |
| `enrich_hash` | MD5/SHA1/SHA256 malware hash lookup (VirusTotal, MalwareBazaar, OTX) |
| `lookup_cve` | Combined NVD + CISA KEV + FIRST EPSS dossier with P0–P4 priority |
| `search_cisa_kev` | Search/filter live CISA Known Exploited Vulnerabilities |
| `check_package_vulns` | Query OSV.dev for one open-source package & version |
| `audit_dependency_file` | Batch-audit `package.json`, `package-lock.json`, `requirements.txt`, or `go.mod` |
| `lookup_asn` | RIPEstat ASN holder and announced BGP prefixes |
| `check_blocklists` | Batch-check up to 50 IPv4s against Feodo, SSLBL, Spamhaus DROP, CINS, Tor |
| `extract_iocs` | Defang-aware IOC extraction from logs, alerts, and notes |
| `check_dns_email_security` | Deep SPF, DMARC, MX/NS, and CAA audit |
| `feed_status` | Live feed cache metrics and configured API-key status |

## Quick Install

Zero build step required:

```sh
./plugins/threat-intel/install.sh --profile desktop
# or native DSH bundle:
dsh plugin --profile desktop add ./plugins/threat-intel
```

Windows (PowerShell):
```powershell
.\plugins\threat-intel\install.ps1 -Profile desktop
```

## Testing

```sh
node --test plugins/threat-intel/test.mjs
```
