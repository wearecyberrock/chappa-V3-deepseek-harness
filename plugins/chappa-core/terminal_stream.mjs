/**
 * Interactive Streaming Terminal Manager for Chappa V3 (`@chappa/core`).
 *
 * Provides normal interactive shell sessions streamed live over Server-Sent Events (SSE)
 * with raw keyboard input + Ctrl+C/SIGINT + resize support, zero native addon compilation:
 *   - Linux / Ubuntu / macOS: spawns a real POSIX PTY via Python's built-in `pty` + `termios`
 *     (full interactive prompt, ANSI colors, `cd`, `ls`, `git`, `nmap`, `python3`, `ssh`, etc.)
 *     with automatic fallback to interactive `bash -i` pipes when Python is absent.
 *   - Windows: supports `ubuntu` / `wsl` (launches WSL Ubuntu directly with a real PTY inside
 *     WSL!) as well as native PowerShell (`pwsh` / `powershell.exe`) and `cmd.exe`.
 *
 * @module @chappa/core/terminal_stream
 */

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_SCROLLBACK = 128 * 1024;
const MAX_SESSIONS = 12;

const PTY_BRIDGE_PY = `
import os, pty, select, signal, struct, sys, termios, fcntl

shell = sys.argv[1] if len(sys.argv) > 1 else '/bin/bash'
cols = int(sys.argv[2]) if len(sys.argv) > 2 else 110
rows = int(sys.argv[3]) if len(sys.argv) > 3 else 30

pid, fd = pty.fork()
if pid == 0:
    os.environ['TERM'] = 'xterm-256color'
    os.environ['COLORTERM'] = 'truecolor'
    try:
        os.execvp(shell, [shell, '-i'])
    except Exception:
        os.execvp('/bin/sh', ['/bin/sh', '-i'])

def set_winsize(r, c):
    try:
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', r, c, 0, 0))
    except Exception:
        pass

set_winsize(rows, cols)

stdin_fd = sys.stdin.fileno()
stdout_fd = sys.stdout.fileno()
try:
    while True:
        rlist, _, _ = select.select([fd, stdin_fd], [], [], 0.25)
        if fd in rlist:
            try:
                data = os.read(fd, 4096)
            except OSError:
                break
            if not data:
                break
            os.write(stdout_fd, data)
        if stdin_fd in rlist:
            data = os.read(stdin_fd, 4096)
            if not data:
                break
            # Inline resize escape: \\x1b]9999;rows;cols\\x07
            if data.startswith(b'\\x1b]9999;') and data.endswith(b'\\x07'):
                try:
                    parts = data[7:-1].decode('ascii').split(';')
                    set_winsize(int(parts[0]), int(parts[1]))
                    continue
                except Exception:
                    pass
            os.write(fd, data)
        try:
            wpid, _ = os.waitpid(pid, os.WNOHANG)
            if wpid == pid:
                break
        except ChildProcessError:
            break
finally:
    try:
        os.close(fd)
    except Exception:
        pass
`;

function which(name) {
  const pathEnv = process.env.PATH || '';
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const p = path.join(dir, `${name}${ext}`);
      if (existsSync(p)) return p;
    }
  }
  return null;
}

function resolveShellLaunch(profile, cols, rows) {
  const want = String(profile || 'auto').toLowerCase();
  const isWin = process.platform === 'win32';
  const py3 = which('python3');

  if (isWin) {
    const wsl = which('wsl');
    if ((want === 'ubuntu' || want === 'wsl' || want === 'bash') && wsl) {
      return {
        label: 'Ubuntu (WSL)',
        command: wsl,
        args: ['-e', 'python3', '-u', '-c', PTY_BRIDGE_PY, '/bin/bash', String(cols), String(rows)],
        isPty: true,
      };
    }
    const pwsh = which('pwsh') || which('powershell') || 'powershell.exe';
    if (want === 'cmd') {
      return { label: 'CMD', command: 'cmd.exe', args: ['/Q'], isPty: false };
    }
    return {
      label: pwsh.toLowerCase().includes('pwsh') ? 'PowerShell 7' : 'Windows PowerShell',
      command: pwsh,
      args: ['-NoLogo', '-NoExit'],
      isPty: false,
    };
  }

  const bash = existsSync('/bin/bash') ? '/bin/bash' : (which('bash') || which('zsh') || '/bin/sh');
  if (py3) {
    return {
      label: path.basename(bash) === 'bash' ? 'Ubuntu / Bash PTY' : `${path.basename(bash)} PTY`,
      command: py3,
      args: ['-u', '-c', PTY_BRIDGE_PY, bash, String(cols), String(rows)],
      isPty: true,
    };
  }
  return {
    label: path.basename(bash),
    command: bash,
    args: ['-i'],
    isPty: false,
  };
}

/**
 * Create a streaming terminal session manager.
 */
export function createTerminalManager() {
  const sessions = new Map();

  function emit(session, type, payload) {
    const frame = `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of session.clients) {
      try {
        res.write(frame);
      } catch {
        session.clients.delete(res);
      }
    }
  }

  function appendScrollback(session, chunk) {
    session.scrollback += chunk;
    if (session.scrollback.length > MAX_SCROLLBACK) {
      session.scrollback = session.scrollback.slice(-MAX_SCROLLBACK);
    }
  }

  /**
   * Spawn a new interactive shell session.
   * @param {{ shell?: string, cwd?: string, cols?: number, rows?: number }} [opts]
   */
  function createSession(opts = {}) {
    if (sessions.size >= MAX_SESSIONS) {
      // Reap dead sessions first
      for (const [sid, s] of sessions) {
        if (!s.alive) sessions.delete(sid);
      }
      if (sessions.size >= MAX_SESSIONS) {
        throw new Error(`Maximum concurrent terminal sessions (${MAX_SESSIONS}) reached`);
      }
    }

    const cols = Math.max(40, Math.min(240, Number(opts.cols) || 110));
    const rows = Math.max(10, Math.min(80, Number(opts.rows) || 30));
    const cwd = (typeof opts.cwd === 'string' && opts.cwd.trim() && existsSync(opts.cwd.trim()))
      ? opts.cwd.trim()
      : process.cwd();
    const launch = resolveShellLaunch(opts.shell, cols, rows);
    const id = `term-${randomBytes(4).toString('hex')}`;

    const proc = spawn(launch.command, launch.args, {
      cwd,
      env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const session = {
      id,
      label: launch.label,
      shell: String(opts.shell || 'auto'),
      isPty: launch.isPty,
      cwd,
      cols,
      rows,
      pid: proc.pid || 0,
      createdAt: Date.now(),
      alive: true,
      exitCode: null,
      scrollback: '',
      clients: new Set(),
      proc,
    };

    const onChunk = (buf) => {
      const text = buf.toString('utf8');
      appendScrollback(session, text);
      emit(session, 'data', { data: text });
    };
    proc.stdout.on('data', onChunk);
    proc.stderr.on('data', onChunk);
    proc.on('exit', (code) => {
      session.alive = false;
      session.exitCode = code;
      const msg = `\r\n\x1b[90m[session exited: code ${code ?? 0}]\x1b[0m\r\n`;
      appendScrollback(session, msg);
      emit(session, 'data', { data: msg });
      emit(session, 'exit', { code: code ?? 0 });
    });
    proc.on('error', (err) => {
      session.alive = false;
      const msg = `\r\n\x1b[31m[terminal error: ${err.message}]\x1b[0m\r\n`;
      appendScrollback(session, msg);
      emit(session, 'data', { data: msg });
    });

    sessions.set(id, session);
    return summarize(session);
  }

  function summarize(s) {
    return {
      id: s.id,
      label: s.label,
      shell: s.shell,
      isPty: s.isPty,
      cwd: s.cwd,
      cols: s.cols,
      rows: s.rows,
      pid: s.pid,
      alive: s.alive,
      exitCode: s.exitCode,
      createdAt: s.createdAt,
    };
  }

  function listSessions() {
    return Array.from(sessions.values()).map(summarize);
  }

  function streamSession(id, req, res) {
    const session = sessions.get(id);
    if (!session) return false;
    res.statusCode = 200;
    res.setHeader('content-type', 'text/event-stream; charset=utf-8');
    res.setHeader('cache-control', 'no-cache, no-transform');
    res.setHeader('connection', 'keep-alive');
    res.setHeader('x-accel-buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    res.write(`event: meta\ndata: ${JSON.stringify(summarize(session))}\n\n`);
    if (session.scrollback) {
      res.write(`event: data\ndata: ${JSON.stringify({ data: session.scrollback })}\n\n`);
    }
    session.clients.add(res);
    const keepalive = setInterval(() => {
      try { res.write(': ping\n\n'); } catch { clearInterval(keepalive); }
    }, 15_000);
    req.on('close', () => {
      clearInterval(keepalive);
      session.clients.delete(res);
    });
    return true;
  }

  function writeInput(id, data) {
    const session = sessions.get(id);
    if (!session || !session.alive) return false;
    const str = String(data ?? '');
    if (!str) return true;
    session.proc.stdin.write(str);
    return true;
  }

  function sendSignal(id, sig = 'SIGINT') {
    const session = sessions.get(id);
    if (!session || !session.alive) return false;
    if (session.isPty && sig === 'SIGINT') {
      session.proc.stdin.write('\x03');
      return true;
    }
    try { session.proc.kill(sig); } catch { /* ignore */ }
    return true;
  }

  function resizeSession(id, cols, rows) {
    const session = sessions.get(id);
    if (!session || !session.alive) return false;
    const c = Math.max(40, Math.min(240, Number(cols) || session.cols));
    const r = Math.max(10, Math.min(80, Number(rows) || session.rows));
    session.cols = c;
    session.rows = r;
    if (session.isPty) {
      session.proc.stdin.write(`\x1b]9999;${r};${c}\x07`);
    }
    return true;
  }

  function closeSession(id) {
    const session = sessions.get(id);
    if (!session) return false;
    session.alive = false;
    try { session.proc.kill('SIGTERM'); } catch { /* ignore */ }
    for (const res of session.clients) {
      try { res.end(); } catch { /* ignore */ }
    }
    session.clients.clear();
    sessions.delete(id);
    return true;
  }

  function closeAll() {
    for (const id of Array.from(sessions.keys())) closeSession(id);
  }

  process.once('exit', closeAll);

  return {
    createSession,
    listSessions,
    streamSession,
    writeInput,
    sendSignal,
    resizeSession,
    closeSession,
    closeAll,
  };
}
