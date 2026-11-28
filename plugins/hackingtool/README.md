# hackingtool-mcp — the red/blue tool catalog as an MCP plugin

Makes the 315-entry hacking-tool catalog usable from DeepSeek Harness **without
touching harness source**: it is a stdio MCP server, so the harness already
knows how to mount it, and the model gets ordinary tools whose output lands in
the chat transcript.

## Why WSL

The catalog is Linux tooling (`nmap`, `sqlmap`, `hydra`, …) and the vendored
`hackingtool` refuses to start on Windows. This server runs beside the agent on
Windows and shells into **Ubuntu** for each command. It auto-detects the
distribution:

- `HACKINGTOOL_WSL_DISTRO` wins when set and installed;
- otherwise the first distro whose name contains `ubuntu`;
- otherwise the first installed distro;
- no WSL at all → a clear error, not a crash.

## Tools exposed

| Tool | Purpose |
|---|---|
| `hackingtool_status` | catalog path, detected distros, chosen distro, red/install switches |
| `hackingtool_search` | find catalog ids by keyword, team (`red`/`blue`/`both`) or category |
| `hackingtool_run` | run one declared command inside WSL, returning stdout/stderr/exit |
| `hackingtool_install` | run the entry's install recipe (apt/pip/pipx/git) inside WSL |

Tool ids come from the catalog, e.g. `py/network-map-nmap`,
`yaml/sigma-cli-rule-conversion`.

## Safety model

- **The catalog is the allowlist.** A call may only run a command the named
  entry already declares (`run` or a `usage` example); anything else is refused.
- Only the entry's own `<slots>` can be filled, with a charset restricted to
  `[A-Za-z0-9._:/@%=+-]`.
- Red-team entries require `HACKINGTOOL_ALLOW_RED=1`.
- Installs require `HACKINGTOOL_ALLOW_INSTALL=1` (default on) and use only the
  recipe declared by the catalog.

## Registering it

Add to the profile patch (`$DSH_HOME/profiles/<name>/cordis.patch.yml`):

```yaml
- id: mcp-manager
  config:
    servers:
      hackingtool:
        transport: stdio
        command: py
        args: ['C:\path\to\plugins\hackingtool-mcp\hackingtool_mcp.py']
        env:
          HACKINGTOOL_CATALOG: 'C:\path\to\tools_catalog.json'
          HACKINGTOOL_ALLOW_RED: '1'
          HACKINGTOOL_ALLOW_INSTALL: '1'
        startupTimeoutMs: 30000
        enabled: true
```

On Linux/WSL itself use `command: python3` and the same args.

## The catalog file

`tools_catalog.json` is generated, not hand-written. Build it from the chappa
tools with `scripts/build_tool_catalog.py` (see the CHAPPA repositories), or
point `HACKINGTOOL_CATALOG` at an existing copy. Each entry carries `id`,
`title`, `team`, `phase`, `tags`, `run`, `usage`, `params`, `install`.

## Status

- Protocol, catalog loading, search, allowlist refusal, and WSL auto-detection
  are verified.
- Live execution depends on the local WSL VM being healthy; when the VM is
  wedged, calls fail fast with a message instead of hanging.

## Portable USB / Thumbdrive Offline Vault

Download all 315 catalog tools (238 GitHub source repos shallow-cloned without symlinks,
41 offline Python wheels, 72 rootless Ubuntu `.deb` packages, 19 Go binaries, plus
`VAULT_INDEX.md`, `manifest.json`, and `OFFLINE_INSTALL.sh`) onto a removable USB drive:

- **Ubuntu / WSL (gets Git repos + Pip wheels + Ubuntu `.deb`s + Go binaries):**
  ```bash
  node plugins/hackingtool/download-to-thumbdrive.mjs --dest /mnt/e/Chappa-Tools-Vault
  ```
- **Windows PowerShell (auto-detects your USB drive letter):**
  ```powershell
  .\plugins\hackingtool\download-to-thumbdrive.ps1
  ```

Re-run the same command anytime to resume after an interruption, or pass `--dry-run`,
`--category <slug>`, `--team red|blue`, `--jobs 4`, or `--update`.
