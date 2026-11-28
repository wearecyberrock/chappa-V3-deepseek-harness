/* ==========================================================================================
 * Chappa V3 — Interactive Streaming Terminal UI (@chappa/core)
 *
 * Streams live POSIX PTY (Ubuntu / Linux / macOS / WSL Ubuntu) and Windows PowerShell / CMD
 * sessions over SSE (`/chappa-core/api/terminal/sessions/*`), supports direct keyboard typing,
 * ANSI SGR colors, Ctrl+C / SIGINT, multi-session tabs, shell switching, and 1-click command
 * execution from HackingTool / DeepSeek Harness.
 * ======================================================================================== */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.ChappaTerminal) return;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  function getBase() {
    if (window.ChappaCore && window.ChappaCore.base) return window.ChappaCore.base;
    if (window.__CHAPPA_CORE__ && window.__CHAPPA_CORE__.base) return window.__CHAPPA_CORE__.base;
    return '/chappa-core';
  }

  // Strip non-SGR CSI/OSC control sequences and render ANSI SGR color spans cleanly.
  function ansiToHtml(raw) {
    let text = String(raw || '');
    // Strip OSC sequences (e.g. window title ESC ] 0 ; ... BEL or ST)
    text = text.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');
    // Strip bracketed paste mode & non-SGR CSI sequences (keep 'm' SGR sequences)
    text = text.replace(/\x1b\[[0-9;?]*[A-LN-Za-ln-z]/g, '');
    text = text.replace(/\x1b[()][A-Z0-9]/g, '');
    // Normalize CRLF -> LF and apply bare CR line overwrites cleanly
    text = text.replace(/\r\n/g, '\n');
    text = text.replace(/[^\n]*\r(?!\n)/g, '');
    // Handle backspace chars (\x08) visually
    while (text.includes('\x08')) {
      const next = text.replace(/[^\n]\x08/g, '').replace(/^\x08+/gm, '');
      if (next === text) break;
      text = next;
    }

    const parts = [];
    const re = /\x1b\[([0-9;]*)m/g;
    let last = 0;
    let bold = false;
    let dim = false;
    let fg = '';
    let m;

    const pushChunk = (chunk) => {
      if (!chunk) return;
      const cls = [];
      if (bold) cls.push('ansi-b');
      if (dim) cls.push('ansi-d');
      if (fg) cls.push(`ansi-${fg}`);
      if (cls.length) parts.push(`<span class="${cls.join(' ')}">${esc(chunk)}</span>`);
      else parts.push(esc(chunk));
    };

    while ((m = re.exec(text)) !== null) {
      pushChunk(text.slice(last, m.index));
      last = re.lastIndex;
      const codes = (m[1] || '0').split(';').map((n) => parseInt(n, 10) || 0);
      for (const c of codes) {
        if (c === 0) { bold = false; dim = false; fg = ''; }
        else if (c === 1) bold = true;
        else if (c === 2) dim = true;
        else if (c === 22) { bold = false; dim = false; }
        else if (c === 39) fg = '';
        else if ((c >= 30 && c <= 37) || (c >= 90 && c <= 97)) fg = String(c);
      }
    }
    pushChunk(text.slice(last));
    return parts.join('');
  }

  function mount(container, opts) {
    const o = opts || {};
    const base = getBase();
    const sessions = new Map(); // id -> { meta, es, rawBuf }
    let activeId = '';
    let destroyed = false;

    container.innerHTML = `<div class="cc-term-shell">
      <div class="cc-term-bar">
        <div class="cc-term-tabs" role="tablist" aria-label="Terminal sessions"></div>
        <div class="cc-term-ctrls">
          <select class="cc-term-select" title="Shell profile" aria-label="Shell profile">
            <option value="auto">Auto (Ubuntu / Default)</option>
            <option value="ubuntu">Ubuntu / WSL Bash</option>
            <option value="powershell">PowerShell</option>
            <option value="cmd">CMD</option>
          </select>
          <button type="button" class="cc-act-btn" data-tact="new" title="Spawn new terminal session">+ Shell</button>
          <button type="button" class="cc-act-btn" data-tact="sigint" title="Send Ctrl+C (SIGINT)">Ctrl+C</button>
          <button type="button" class="cc-act-btn" data-tact="clear" title="Clear screen">Clear</button>
          ${o.hidePop ? '' : '<button type="button" class="cc-act-btn" data-tact="pop" title="Pop out as floating hologram">◈ Holo</button>'}
        </div>
      </div>
      <div class="cc-term-screen" tabindex="0" role="textbox" aria-multiline="true" aria-label="Interactive terminal output">
        <pre class="cc-term-out"></pre>
      </div>
      <form class="cc-term-inputbar">
        <span class="cc-term-prompt">$</span>
        <input type="text" class="cc-term-cmd" autocomplete="off" spellcheck="false" placeholder="Type any command (ls, uname -a, git status, nmap, python3...) or click above for direct keyboard input...">
        <button type="submit" class="cc-act-btn primary">Run ↵</button>
      </form>
    </div>`;

    const tabsEl = container.querySelector('.cc-term-tabs');
    const shellSel = container.querySelector('.cc-term-select');
    const screenEl = container.querySelector('.cc-term-screen');
    const outEl = container.querySelector('.cc-term-out');
    const cmdForm = container.querySelector('.cc-term-inputbar');
    const cmdInput = container.querySelector('.cc-term-cmd');

    if (o.shell && shellSel.querySelector(`option[value="${o.shell}"]`)) {
      shellSel.value = o.shell;
    }

    let renderTimer = 0;
    function scheduleRender() {
      if (renderTimer || destroyed) return;
      renderTimer = requestAnimationFrame(() => {
        renderTimer = 0;
        const cur = sessions.get(activeId);
        if (!cur) {
          outEl.innerHTML = '<span class="ansi-90">No active terminal session. Click "+ Shell" to start one.</span>';
          return;
        }
        outEl.innerHTML = ansiToHtml(cur.rawBuf) + '<span class="cc-term-cursor"></span>';
        screenEl.scrollTop = screenEl.scrollHeight;
      });
    }

    function renderTabs() {
      const items = Array.from(sessions.values());
      tabsEl.innerHTML = items.map((s) => `
        <div class="cc-term-tab ${s.meta.id === activeId ? 'active' : ''}" data-tid="${esc(s.meta.id)}">
          <span class="cc-term-dot ${s.meta.alive ? 'live' : 'dead'}"></span>
          <span>${esc(s.meta.label || s.meta.id)}</span>
          <button type="button" class="cc-term-close" data-tclose="${esc(s.meta.id)}" title="Close session">×</button>
        </div>`).join('');
      tabsEl.querySelectorAll('.cc-term-tab').forEach((tab) => {
        tab.addEventListener('click', (e) => {
          if (e.target.closest('.cc-term-close')) return;
          activeId = tab.dataset.tid;
          renderTabs();
          scheduleRender();
          screenEl.focus();
        });
      });
      tabsEl.querySelectorAll('.cc-term-close').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          closeSession(btn.dataset.tclose);
        });
      });
    }

    function sendInput(data, sid) {
      const targetId = sid || activeId;
      if (!targetId) return Promise.resolve(false);
      return fetch(`${base}/api/terminal/sessions/${encodeURIComponent(targetId)}/input`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ data }),
      }).then((r) => r.ok).catch(() => false);
    }

    function sendSignal(signal, sid) {
      const targetId = sid || activeId;
      if (!targetId) return Promise.resolve(false);
      return fetch(`${base}/api/terminal/sessions/${encodeURIComponent(targetId)}/input`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ signal }),
      }).then((r) => r.ok).catch(() => false);
    }

    function attachStream(meta) {
      const existing = sessions.get(meta.id);
      if (existing && existing.es) existing.es.close();
      const entry = existing || { meta, es: null, rawBuf: '' };
      entry.meta = meta;
      const es = new EventSource(`${base}/api/terminal/sessions/${encodeURIComponent(meta.id)}/stream`, { withCredentials: true });
      entry.es = es;
      es.addEventListener('meta', (ev) => {
        try { entry.meta = Object.assign(entry.meta, JSON.parse(ev.data)); renderTabs(); } catch { /* ignore */ }
      });
      es.addEventListener('data', (ev) => {
        try {
          const payload = JSON.parse(ev.data);
          if (payload && typeof payload.data === 'string') {
            entry.rawBuf += payload.data;
            if (entry.rawBuf.length > 96000) entry.rawBuf = entry.rawBuf.slice(-80000);
            if (entry.meta.id === activeId) scheduleRender();
          }
        } catch { /* ignore */ }
      });
      es.addEventListener('exit', () => {
        entry.meta.alive = false;
        renderTabs();
        scheduleRender();
      });
      sessions.set(meta.id, entry);
    }

    async function createSession(shellOverride, initialCommand) {
      const shell = shellOverride || shellSel.value || 'auto';
      try {
        const res = await fetch(`${base}/api/terminal/sessions`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ shell, cols: 112, rows: 30 }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok || !data.session) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        attachStream(data.session);
        activeId = data.session.id;
        renderTabs();
        scheduleRender();
        if (initialCommand) {
          setTimeout(() => sendInput(`${initialCommand}\n`, data.session.id), 320);
        }
        return data.session;
      } catch (err) {
        outEl.innerHTML = `<span class="ansi-31">Unable to start streaming terminal: ${esc(err && err.message ? err.message : err)}</span>`;
        return null;
      }
    }

    async function closeSession(id) {
      const entry = sessions.get(id);
      if (entry && entry.es) entry.es.close();
      sessions.delete(id);
      fetch(`${base}/api/terminal/sessions/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'same-origin' }).catch(() => {});
      if (activeId === id) {
        const next = sessions.keys().next().value || '';
        activeId = next;
      }
      renderTabs();
      scheduleRender();
    }

    async function ensureReadyAndRun(command, shellOverride) {
      if (!activeId || !sessions.has(activeId) || !sessions.get(activeId).meta.alive) {
        await createSession(shellOverride, command);
      } else if (command) {
        await sendInput(`${command}\n`, activeId);
      }
      cmdInput.focus();
    }

    // Direct PTY keyboard input when terminal output pane is focused
    screenEl.addEventListener('keydown', (e) => {
      if (!activeId) return;
      if (e.metaKey) return;
      if (e.ctrlKey && e.key.toLowerCase() === 'c') {
        const sel = window.getSelection();
        if (sel && sel.toString()) return; // allow copy when text selected
        e.preventDefault();
        sendSignal('SIGINT');
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'd') { e.preventDefault(); sendInput('\x04'); return; }
      if (e.ctrlKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        const cur = sessions.get(activeId);
        if (cur) cur.rawBuf = '';
        sendInput('\x0c');
        scheduleRender();
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'v') return; // handled by paste event
      if (e.altKey) return;

      const special = {
        Enter: '\r',
        Backspace: '\x7f',
        Tab: '\t',
        ArrowUp: '\x1b[A',
        ArrowDown: '\x1b[B',
        ArrowRight: '\x1b[C',
        ArrowLeft: '\x1b[D',
        Home: '\x1b[H',
        End: '\x1b[F',
        Escape: '\x1b',
      };
      if (special[e.key]) {
        e.preventDefault();
        sendInput(special[e.key]);
      } else if (e.key.length === 1 && !e.ctrlKey) {
        e.preventDefault();
        sendInput(e.key);
      }
    });

    screenEl.addEventListener('paste', (e) => {
      if (!activeId) return;
      const text = e.clipboardData && e.clipboardData.getData('text');
      if (text) {
        e.preventDefault();
        sendInput(text);
      }
    });

    cmdForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const cmd = cmdInput.value;
      cmdInput.value = '';
      if (!activeId) {
        createSession(undefined, cmd);
      } else {
        sendInput(`${cmd}\n`);
      }
    });

    container.querySelector('[data-tact="new"]').addEventListener('click', () => createSession());
    container.querySelector('[data-tact="sigint"]').addEventListener('click', () => sendSignal('SIGINT'));
    container.querySelector('[data-tact="clear"]').addEventListener('click', () => {
      const cur = sessions.get(activeId);
      if (cur) { cur.rawBuf = ''; scheduleRender(); }
    });
    const popBtn = container.querySelector('[data-tact="pop"]');
    if (popBtn) {
      popBtn.addEventListener('click', () => {
        if (window.ChappaCore && window.ChappaCore.openView) window.ChappaCore.openView('core');
        if (window.ChappaHolo) {
          window.ChappaHolo.summon({
            media: 'terminal',
            title: 'LIVE INTERACTIVE TERMINAL · STREAM',
            position: 'center',
            data: { shell: shellSel.value },
            force: true,
          });
        }
      });
    }

    // Auto-start first shell session immediately
    createSession(o.shell, o.command);

    return {
      runCommand: ensureReadyAndRun,
      createSession,
      focus: () => cmdInput.focus(),
      destroy() {
        destroyed = true;
        if (renderTimer) cancelAnimationFrame(renderTimer);
        for (const s of sessions.values()) {
          if (s.es) s.es.close();
        }
        sessions.clear();
      },
    };
  }

  window.ChappaTerminal = { mount, ansiToHtml };
})();
