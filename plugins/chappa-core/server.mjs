#!/usr/bin/env node
/**
 * Standalone Chappa Core Voice + HUD preview server.
 *
 * Serves the exact same `/chappa-core/*` routes as the Cordis plugin on loopback
 * (default `http://127.0.0.1:17777/chappa-core/`). Useful for testing Voice Studio,
 * Fish Audio Ultron/JARVIS voices, and the 3D Hacker Mask outside DeepSeek Harness.
 *
 * @module @chappa/core/server
 */

import http from 'node:http';
import { pathToFileURL } from 'node:url';

import { BASE_PATH, createChappaCoreHandler } from './voice_core.mjs';

/**
 * Start a standalone HTTP server serving `/chappa-core/*`.
 * @param {{ host?: string, port?: number, fetchImpl?: typeof fetch }} [opts]
 * @returns {Promise<{ server: http.Server, url: string, port: number, close: () => Promise<void> }>}
 */
export function startStandaloneServer(opts = {}) {
  const host = opts.host || process.env.CHAPPA_CORE_HOST || '127.0.0.1';
  const port = opts.port !== undefined ? Number(opts.port) : Number(process.env.CHAPPA_CORE_PORT || 17777);
  const handlerOpts = {
    basePath: BASE_PATH,
    fetchImpl: opts.fetchImpl,
    dnsResolver: opts.dnsResolver,
    supervisor: opts.supervisor,
    terminals: opts.terminals,
    tlsProbe: opts.tlsProbe,
  };
  if (Object.hasOwn(opts, 'nodeEdgeSpeakImpl')) {
    handlerOpts.nodeEdgeSpeakImpl = opts.nodeEdgeSpeakImpl;
  }
  const handle = createChappaCoreHandler(handlerOpts);

  const server = http.createServer(async (req, res) => {
    const url = new URL(String(req.url || '/'), 'http://localhost');
    if (url.pathname === '/') {
      res.statusCode = 302;
      res.setHeader('location', `${BASE_PATH}/`);
      res.end();
      return;
    }
    const handled = await handle(req, res);
    if (!handled) {
      res.statusCode = 404;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ ok: false, error: 'not found' }));
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      resolve({
        server,
        port: boundPort,
        url: `http://${host}:${boundPort}${BASE_PATH}/`,
        supervisor: handle.supervisor,
        terminals: handle.terminals,
        close: () => new Promise((done) => {
          if (typeof handle.dispose === 'function') handle.dispose();
          server.close(() => done());
        }),
      });
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const started = await startStandaloneServer();
  console.log(`[chappa-core] listening at ${started.url}`);
  const stop = async () => {
    await started.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
