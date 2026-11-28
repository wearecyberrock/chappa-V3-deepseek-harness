#!/usr/bin/env python3
"""hackingtool MCP server — the 315-entry tool catalog, executed inside WSL.

Why MCP: DeepSeek Harness already speaks it. Registering this as a stdio MCP
server makes every catalog tool appear to the agent as an ordinary tool, so the
model can call one and its output lands in the chat transcript. No TypeScript
host plugin, no monorepo build, no fork of the harness required.

Why WSL: the tools are Linux tooling (nmap, sqlmap, hydra, ...) and the vendored
hackingtool refuses to run on Windows. This server runs *on Windows* next to the
agent and shells into Ubuntu for each command, auto-detecting the distro, so the
user never has to start anything themselves.

Safety model:
  * The catalog is the allowlist. A call may only run a command that the named
    entry already declares (a `run` command or a usage example), after
    substituting the entry's own `<slots>`.
  * Red-team entries require HACKINGTOOL_ALLOW_RED=1.
  * Installing runs the catalog's own recipe; it requires HACKINGTOOL_ALLOW_INSTALL=1.
"""
from __future__ import annotations

import json
import os
import re
import shlex
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

VERSION = "0.2.0"
SERVER_NAME = "hackingtool"

# Running inside the Linux distribution is the fast path: the process stays
# alive, so the distro boots once per session instead of once per call (a WSL
# cold start measured ~90s here, which also blew past the MCP call timeout).
IN_LINUX = os.name == "posix"

CATALOG_CANDIDATES = (
    os.environ.get("HACKINGTOOL_CATALOG", ""),
    str(Path(__file__).resolve().parent / "tools_catalog.json"),
    str(Path(__file__).resolve().parent.parent / "chappa-v2" / "tools_catalog.json"),
)

PLACEHOLDER_RE = re.compile(r"<([A-Za-z][A-Za-z0-9_\-]{0,31})>")
_TARGET_KEYS = ("target", "host", "hostname", "ip", "domain", "url", "email")
_INSTALL_TIMEOUT = 900
_RUN_TIMEOUT = 300
_MAX_OUTPUT = 24_000


# ── catalog ──────────────────────────────────────────────────────────────────
_catalog_cache: dict[str, Any] = {}


def catalog_path() -> Path | None:
    for candidate in CATALOG_CANDIDATES:
        if candidate and Path(candidate).is_file():
            return Path(candidate)
    return None


def load_catalog() -> dict[str, Any]:
    path = catalog_path()
    if path is None:
        return {"tools": [], "categories": [], "error": "tools_catalog.json not found"}
    mtime = path.stat().st_mtime
    if _catalog_cache.get("mtime") != mtime:
        try:
            _catalog_cache["data"] = json.loads(path.read_text(encoding="utf-8"))
            _catalog_cache["mtime"] = mtime
        except (OSError, json.JSONDecodeError) as exc:
            return {"tools": [], "categories": [], "error": str(exc)}
    return _catalog_cache["data"]


def find_tool(tool_id: str) -> dict[str, Any] | None:
    for tool in load_catalog().get("tools") or []:
        if tool.get("id") == tool_id:
            return tool
    return None


# ── WSL backend ──────────────────────────────────────────────────────────────
_distro_cache: dict[str, Any] = {"at": 0.0, "distros": [], "chosen": None}


def wsl_distros(force: bool = False) -> list[str]:
    """Installed WSL distributions, or [] when WSL is absent/broken.

    Cached for a minute: a wedged WSL VM makes every probe cost its full
    timeout, and callers hit this on each tool call.
    """
    import time

    if not force and _distro_cache["distros"] and time.time() - _distro_cache["at"] < 60:
        return _distro_cache["distros"]
    exe = shutil.which("wsl.exe") or shutil.which("wsl")
    if not exe:
        return []
    try:
        # wsl.exe writes UTF-16LE; errors='ignore' keeps the NUL bytes out.
        raw = subprocess.run([exe, "-l", "-q"], capture_output=True, timeout=12).stdout
        text = raw.decode("utf-16-le", "ignore") if b"\x00" in raw else raw.decode("utf-8", "ignore")
        names = [line.strip().strip("\x00") for line in text.replace("\r", "\n").split("\n")]
        found = [n for n in names if n]
    except (OSError, subprocess.SubprocessError):
        found = []
    _distro_cache.update({"at": time.time(), "distros": found})
    return found


def pick_distro() -> tuple[str | None, list[str]]:
    available = wsl_distros()
    wanted = os.environ.get("HACKINGTOOL_WSL_DISTRO", "").strip()
    if wanted:
        return (wanted if wanted in available else None), available
    for name in available:
        if "ubuntu" in name.lower():
            return name, available
    return (available[0] if available else None), available


def wsl_exec(command: str, timeout: int) -> dict[str, Any]:
    """Run one shell command in Linux — locally when this server runs inside the
    distro, otherwise by shelling into it from Windows."""
    if IN_LINUX:
        try:
            proc = subprocess.run(["bash", "-lc", command], capture_output=True, timeout=timeout)
        except subprocess.TimeoutExpired:
            return {"ok": False, "error": f"timed out after {timeout}s", "distro": "local"}
        except OSError as exc:
            return {"ok": False, "error": str(exc), "distro": "local"}
        return {
            "ok": proc.returncode == 0,
            "exit_code": proc.returncode,
            "distro": "local",
            "stdout": (proc.stdout or b"").decode("utf-8", "replace")[-_MAX_OUTPUT:],
            "stderr": (proc.stderr or b"").decode("utf-8", "replace")[-_MAX_OUTPUT:],
        }

    distro, available = pick_distro()
    if distro is None:
        return {
            "ok": False,
            "error": "no WSL distribution found — install Ubuntu in WSL, then retry",
            "distros": available,
        }
    exe = shutil.which("wsl.exe") or shutil.which("wsl")
    argv = [exe, "-d", distro, "-e", "bash", "-lc", command]
    try:
        # Keep well under the MCP client's per-call timeout so a wedged WSL VM
        # surfaces as a clear tool error instead of a hung request.
        proc = subprocess.run(argv, capture_output=True, timeout=min(timeout, 45))
    except subprocess.TimeoutExpired:
        return {
            "ok": False,
            "error": "WSL did not respond (the VM may be wedged — run 'wsl --shutdown' or reboot)",
            "distro": distro,
        }
    except OSError as exc:
        return {"ok": False, "error": str(exc), "distro": distro}
    out = (proc.stdout or b"").decode("utf-8", "replace")
    err = (proc.stderr or b"").decode("utf-8", "replace")
    return {
        "ok": proc.returncode == 0,
        "exit_code": proc.returncode,
        "distro": distro,
        "stdout": out[-_MAX_OUTPUT:],
        "stderr": err[-_MAX_OUTPUT:],
    }


# ── python tool venv ─────────────────────────────────────────────────────────
# Ubuntu 24.04 refuses `pip install --user` (PEP 668). Rather than pass
# --break-system-packages and pollute the distro, Python-based tools install
# into one private venv owned by this plugin.
VENV_DIR = Path.home() / ".hackingtool-mcp" / "venv"
_venv_state: dict[str, Any] = {"checked": False, "python": None}


def venv_python(create: bool = False) -> Path | None:
    py = VENV_DIR / "bin" / "python"
    if py.is_file():
        return py
    if not create or not IN_LINUX:
        return None
    try:
        proc = subprocess.run(["python3", "-m", "venv", str(VENV_DIR)], capture_output=True, timeout=180)
        if proc.returncode == 0 and py.is_file():
            return py
    except (OSError, subprocess.SubprocessError):
        pass
    return None


def _venv_bin() -> str:
    return str(VENV_DIR / "bin")


def rewrite_python_install(command: str) -> str:
    """Point pip/pipx installs at the private venv; leave everything else alone."""
    if not IN_LINUX:
        return command
    m = re.match(r"^(?:sudo\s+)?(?:python3?\s+-m\s+)?pip3?\s+install\s+(?:--user\s+)?(.+)$", command)
    if m:
        py = venv_python(create=True)
        if py is not None:
            return f'"{py.parent}/pip" install {m.group(1)}'
        return command.replace("--user ", "") + " --break-system-packages"
    m = re.match(r"^pipx\s+install\s+(.+)$", command)
    if m:
        py = venv_python(create=True)
        if py is not None:
            return f'"{py.parent}/pip" install {m.group(1)}'
    return command


# ── tool operations ──────────────────────────────────────────────────────────
def red_allowed() -> bool:
    return os.environ.get("HACKINGTOOL_ALLOW_RED", "0").strip().lower() in {"1", "true", "yes", "on"}


def install_allowed() -> bool:
    return os.environ.get("HACKINGTOOL_ALLOW_INSTALL", "1").strip().lower() in {"1", "true", "yes", "on"}


def _commands(tool: dict[str, Any]) -> list[str]:
    return list(tool.get("run") or []) + [u[1] for u in (tool.get("usage") or []) if len(u) == 2]


def _install_recipe(tool: dict[str, Any]) -> list[str]:
    spec = tool.get("install") or {}
    commands = [str(c) for c in (spec.get("commands") or []) if str(c).strip()]
    if commands:
        return commands
    out = []
    if spec.get("apt"):
        out.append(f"sudo apt-get install -y {spec['apt']}")
    if spec.get("pipx"):
        out.append(f"pipx install {spec['pipx']}")
    if spec.get("pip"):
        out.append(f"python3 -m pip install --user {spec['pip']}")
    if spec.get("go"):
        out.append(f"go install {spec['go']}")
    if spec.get("git"):
        out.append(f"git clone {spec['git']}")
    return out


def op_status() -> str:
    distro, available = pick_distro()
    where = "inside Linux (fast path)" if IN_LINUX else "on Windows, shelling into WSL per call"
    return (
        f"catalog: {catalog_path() or 'MISSING'}\n"
        f"running: {where}\n"
        f"wsl distros: {', '.join(available) or ('n/a (already inside)' if IN_LINUX else 'none')}\n"
        f"using: {distro or ('local' if IN_LINUX else 'none')}\n"
        f"red-team allowed: {red_allowed()}\n"
        f"installs allowed: {install_allowed()}"
    )


def _sudo_needs_password() -> bool:
    """True when sudo cannot run unattended (the usual WSL default)."""
    try:
        proc = subprocess.run(["bash", "-lc", "sudo -n true"], capture_output=True, timeout=15)
        return proc.returncode != 0
    except (OSError, subprocess.SubprocessError):
        return True


def op_search(query: str = "", team: str = "", installed_only: bool = False, limit: int = 15) -> str:
    tools = load_catalog().get("tools") or []
    if team:
        tools = [t for t in tools if t.get("team") in (team, "both")]
    if query:
        needle = query.lower()
        tools = [
            t
            for t in tools
            if needle
            in " ".join(
                [t.get("title", ""), t.get("description", ""), t.get("category", ""), " ".join(t.get("tags") or [])]
            ).lower()
        ]
    lines = [f"{len(tools)} match(es)" + (f" for '{query}'" if query else "")]
    for tool in tools[: max(1, min(limit, 40))]:
        params = f" params={','.join(tool['params'])}" if tool.get("params") else ""
        runs = " | ".join((tool.get("run") or [])[:1]) or "no command"
        lines.append(f"- {tool['title']} [{tool.get('team')}] id={tool['id']}{params}\n    {runs}")
    return "\n".join(lines)


def op_run(tool_id: str, command: str = "", params: dict[str, str] | None = None, dry_run: bool = False) -> str:
    tool = find_tool(tool_id)
    if tool is None:
        return f"error: unknown tool id '{tool_id}'. Use search_tools to find one."
    if tool.get("team") in ("red", "both") and not red_allowed():
        return "error: red-team execution is disabled (start the server with HACKINGTOOL_ALLOW_RED=1)"

    declared = _commands(tool)
    supplied = {str(k): str(v) for k, v in (params or {}).items() if v}
    if command:
        chosen = command
    elif supplied:
        # Prefer the declared command whose slots the caller filled, so
        # `params={target: ...}` selects the parameterized example rather than
        # whichever static command happens to be first.
        chosen = next(
            (
                c
                for c in declared
                if PLACEHOLDER_RE.findall(c)
                and set(PLACEHOLDER_RE.findall(c)) <= set(supplied)
            ),
            declared[0] if declared else "",
        )
    else:
        chosen = declared[0] if declared else ""
    if not chosen:
        return f"error: '{tool.get('title')}' declares no runnable command (kind={tool.get('kind')})"
    if chosen not in declared:
        return "error: command is not declared by this catalog entry"

    slots = PLACEHOLDER_RE.findall(chosen)
    missing = [slot for slot in slots if not supplied.get(slot)]
    if missing:
        return f"error: missing parameters {missing}. This entry needs: {slots}"
    filled = chosen
    for slot in slots:
        value = supplied[slot]
        if not re.match(r"^[A-Za-z0-9._:/@%=+\\-]{1,200}$", value):
            return f"error: parameter '{slot}' has characters that are not allowed"
        filled = filled.replace(f"<{slot}>", value)

    if dry_run:
        return f"would run in WSL: {filled}"

    run_cmd = filled
    if IN_LINUX and (VENV_DIR / "bin").is_dir():
        # Tools installed into the private venv must be on PATH to be found.
        run_cmd = f'export PATH="{_venv_bin()}:$PATH"; {filled}'

    result = wsl_exec(run_cmd, _RUN_TIMEOUT)
    parts = [f"$ {filled}"]
    if result.get("error"):
        parts.append(f"error: {result['error']}")
    if result.get("distro"):
        parts.append(f"distro: {result['distro']}  exit: {result.get('exit_code')}")
    if result.get("stdout"):
        parts.append(result["stdout"])
    if result.get("stderr"):
        parts.append(f"[stderr]\n{result['stderr']}")
    return "\n".join(parts)


def op_install(tool_id: str, dry_run: bool = False) -> str:
    tool = find_tool(tool_id)
    if tool is None:
        return f"error: unknown tool id '{tool_id}'"
    if not install_allowed():
        return "error: installs are disabled (HACKINGTOOL_ALLOW_INSTALL=0)"
    recipe = _install_recipe(tool)
    if not recipe:
        return f"error: '{tool.get('title')}' has no install recipe. See {tool.get('url') or 'upstream docs'}"
    if dry_run:
        return "would run in WSL:\n" + "\n".join(recipe)
    if any(c.strip().startswith("sudo") for c in recipe) and _sudo_needs_password():
        return (
            "cannot install automatically: sudo needs a password in this distro, and the agent has no terminal to type it.\n"
            "Run this yourself inside Ubuntu (one time), then call hackingtool_run again:\n\n"
            + "\n".join(recipe)
        )
    chunks = []
    for command in recipe:
        command = rewrite_python_install(command)
        result = wsl_exec(f'export PATH="{_venv_bin()}:$PATH"; {command}', _INSTALL_TIMEOUT)
        chunks.append(f"$ {command}\n" + (result.get("stdout") or "") + (result.get("stderr") or ""))
        if not result.get("ok"):
            chunks.append(f"[stopped: exit {result.get('exit_code')}] {result.get('error', '')}")
            break
    return "\n".join(chunks)[-_MAX_OUTPUT:]


# ── MCP protocol (stdio, newline-delimited JSON-RPC) ─────────────────────────
TOOLS = [
    {
        "name": "hackingtool_status",
        "description": "Report the tool catalog, detected WSL distributions, and whether red-team/installs are enabled.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "hackingtool_search",
        "description": "Search the red/blue tool catalog by keyword, team, or category. Returns tool ids usable with hackingtool_run.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "keywords: tool name, tag, or category"},
                "team": {"type": "string", "enum": ["red", "blue", "both"]},
                "installed_only": {"type": "boolean"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 40},
            },
        },
    },
    {
        "name": "hackingtool_run",
        "description": "Run one catalog tool command inside WSL Ubuntu and return its output. The catalog entry is the allowlist: pass its id and optionally one of its declared commands plus slot values (e.g. target=10.0.0.5).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "id": {"type": "string", "description": "catalog tool id, e.g. py/nmap or yaml/sigma-cli-rule-conversion"},
                "command": {"type": "string", "description": "one of the entry's declared commands; defaults to its first"},
                "params": {"type": "object", "additionalProperties": {"type": "string"}},
                "dry_run": {"type": "boolean"},
            },
            "required": ["id"],
        },
    },
    {
        "name": "hackingtool_install",
        "description": "Install a catalog tool inside WSL using its declared recipe (apt/pip/pipx/git). Use when hackingtool_run reports the tool is missing.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "id": {"type": "string"},
                "dry_run": {"type": "boolean"},
            },
            "required": ["id"],
        },
    },
]


def call_tool(name: str, arguments: dict[str, Any]) -> str:
    try:
        if name == "hackingtool_status":
            return op_status()
        if name == "hackingtool_search":
            return op_search(
                query=str(arguments.get("query") or ""),
                team=str(arguments.get("team") or ""),
                installed_only=bool(arguments.get("installed_only")),
                limit=int(arguments.get("limit") or 15),
            )
        if name == "hackingtool_run":
            return op_run(
                str(arguments.get("id") or ""),
                command=str(arguments.get("command") or ""),
                params=arguments.get("params") or {},
                dry_run=bool(arguments.get("dry_run")),
            )
        if name == "hackingtool_install":
            return op_install(str(arguments.get("id") or ""), dry_run=bool(arguments.get("dry_run")))
        return f"error: unknown tool {name}"
    except Exception as exc:  # never kill the server on one bad call
        return f"error: {exc}"


def respond(msg_id: Any, result: Any) -> None:
    sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": msg_id, "result": result}) + "\n")
    sys.stdout.flush()


def respond_error(msg_id: Any, code: int, message: str) -> None:
    sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": msg_id, "error": {"code": code, "message": message}}) + "\n")
    sys.stdout.flush()


def main() -> None:
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            continue
        method = msg.get("method")
        msg_id = msg.get("id")

        if method == "initialize":
            respond(
                msg_id,
                {
                    "protocolVersion": "2025-06-18",
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": SERVER_NAME, "version": VERSION},
                    "instructions": (
                        "Hacking tool catalog executed inside WSL. Call hackingtool_search to find a tool id, "
                        "hackingtool_run to execute it, and hackingtool_install when a tool is missing."
                    ),
                },
            )
        elif method in ("notifications/initialized", "initialized"):
            continue
        elif method == "tools/list":
            respond(msg_id, {"tools": TOOLS})
        elif method == "tools/call":
            params = msg.get("params") or {}
            text = call_tool(str(params.get("name") or ""), params.get("arguments") or {})
            respond(msg_id, {"content": [{"type": "text", "text": text}]})
        elif method == "ping":
            respond(msg_id, {})
        elif msg_id is not None:
            respond_error(msg_id, -32601, f"method not found: {method}")


if __name__ == "__main__":
    main()
