'use strict';
const http = require('http');
const { randomBytes } = require('crypto');
const fs = require('fs');
const path = require('path');
const { DashboardSession, DashboardError } = require('./oauth-client');

const PUBLIC_DIR = fs.realpathSync(path.join(__dirname, 'public'));
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json' };
const host = '127.0.0.1';

function secure(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "default-src 'self'; connect-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
}

function send(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

function fail(res, error) {
  if (res.headersSent) return res.end();
  const known = error instanceof DashboardError;
  send(res, known ? error.status : 502, { ok: false, error: known ? error.message : '研Bot服务暂不可用' });
}

async function serve(res, route) {
  try {
    const file = await fs.promises.realpath(path.join(PUBLIC_DIR, route === '/' ? 'index.html' : decodeURIComponent(route.slice(1))));
    const type = MIME[path.extname(file)];
    if (!type || !file.startsWith(PUBLIC_DIR + path.sep)) throw new Error();
    const data = await fs.promises.readFile(file);
    res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
    res.end(data);
  } catch { send(res, 404, { ok: false }); }
}

async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new DashboardError(415, '请求格式无效');
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 65536) throw new DashboardError(413, '请求过大');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString());
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch { throw new DashboardError(400, '请求格式无效'); }
}

function cookie(req, name) {
  return (req.headers.cookie || '').split(';').map(part => part.trim())
    .find(part => part.startsWith(name + '='))?.slice(name.length + 1);
}

// A separate, ephemeral loopback listener accepts exactly one response for
// the initiating browser. Nothing on the main port exchanges authorization codes.
async function startLogin(session, origin, browserMatches) {
  await session.disconnect(false);
  let callbackOrigin;
  const callback = http.createServer(async (req, res) => {
    secure(res);
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Connection', 'close');
    try {
      if (req.method !== 'GET' || 'http://' + req.headers.host !== callbackOrigin || !browserMatches(req)) {
        return send(res, 403, { ok: false });
      }
      const url = new URL(req.url, callbackOrigin);
      if (url.origin !== callbackOrigin || url.pathname !== '/oauth/callback' || session.pending?.close !== close) {
        return send(res, 400, { ok: false });
      }
      await session.complete(url.searchParams);
      res.writeHead(303, { Location: origin + '/' });
      res.end();
    } catch (error) { fail(res, error); }
  });
  callback.headersTimeout = 10000;
  callback.requestTimeout = 15000;
  await new Promise((resolve, reject) => {
    callback.once('error', reject);
    callback.listen(0, host, resolve);
  });
  callbackOrigin = 'http://' + host + ':' + callback.address().port;
  const timeout = setTimeout(() => {
    if (session.pending?.close === close) session.reset('expired');
    else close();
  }, 600000);
  timeout.unref();
  function close() {
    clearTimeout(timeout);
    callback.close();
    callback.closeIdleConnections?.();
  }
  try { return await session.begin(callbackOrigin + '/oauth/callback', close); }
  catch (error) {
    if (session.pending?.close === close) session.reset('unavailable');
    else close();
    throw error;
  }
}

function createDashboard(options = {}) {
  const sessions = new Map();
  const server = http.createServer(async (req, res) => {
    secure(res);
    const port = server.address().port;
    const origin = 'http://' + host + ':' + port;
    const cookieName = 'yanbot_ui_' + port;
    try {
      if ('http://' + req.headers.host !== origin || (req.headers.origin && req.headers.origin !== origin)) {
        return send(res, 403, { ok: false });
      }
      const url = new URL(req.url, origin);
      if (url.origin !== origin) return send(res, 403, { ok: false });
      if (!url.pathname.startsWith('/api/')) {
        return req.method === 'GET' ? serve(res, url.pathname) : send(res, 405, { ok: false });
      }
      if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') {
        return send(res, 403, { ok: false });
      }
      // Local diagnostic receives only a timestamped receipt. It cannot issue
      // queries or see session identifiers, scopes, account details or tokens.
      if (url.pathname === '/api/verification' && req.method === 'GET' && !req.headers.origin &&
          req.headers['x-yanbot-check'] === '1') {
        const active = [...sessions.values()].filter(s => s.snapshot().ready && s.grant.expires > s.clock());
        const grant = active.length === 1 && active[0].grant;
        return send(res, 200, { level: grant ? (grant.queried ? 'queried' : 'listed') : 'unknown',
          at: grant ? grant.queriedAt || grant.listedAt : null });
      }
      const id = cookie(req, cookieName);
      let session = sessions.get(id);
      if (url.pathname === '/api/status' && req.method === 'GET') {
        if (!session) {
          if (sessions.size >= 32) return send(res, 429, { ok: false });
          const key = randomBytes(32).toString('base64url');
          session = new DashboardSession(options.send, options.clock);
          sessions.set(key, session);
          res.setHeader('Set-Cookie', cookieName + '=' + key + '; Path=/; HttpOnly; SameSite=Lax');
        }
        session.touched = Date.now();
        return send(res, 200, session.snapshot());
      }
      if (req.method !== 'POST' || req.headers.origin !== origin || !session) return send(res, 403, { ok: false });
      const body = await readBody(req);
      session.touched = Date.now();
      if (body.generation !== session.generation) throw new DashboardError(409, '账号状态已变化，请刷新页面');
      if (url.pathname === '/api/login') {
        const target = await startLogin(session, origin, incoming => cookie(incoming, cookieName) === id);
        return send(res, 200, { ok: true, url: target });
      }
      if (url.pathname === '/api/logout' || url.pathname === '/api/cancel') {
        try { await session.disconnect(url.pathname === '/api/logout'); }
        catch { throw new DashboardError(502, '本地已退出，请在官网应用管理中确认撤销结果'); }
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/call') {
        if (typeof body.tool !== 'string' || (body.args !== undefined &&
            (!body.args || typeof body.args !== 'object' || Array.isArray(body.args)))) throw new DashboardError(400, '工具参数无效');
        const data = await session.call(body.tool, body.args || {});
        if (body.generation !== session.generation) throw new DashboardError(409, '账号状态已变化，请刷新页面');
        return send(res, 200, { ok: true, data });
      }
      return send(res, 404, { ok: false });
    } catch (error) { fail(res, error); }
  });
  const clean = setInterval(() => {
    for (const [id, session] of sessions) {
      if (session.touched < Date.now() - 8 * 3600000) { session.reset('expired'); sessions.delete(id); }
    }
  }, 300000);
  clean.unref();
  server.on('close', () => {
    clearInterval(clean);
    for (const session of sessions.values()) session.reset('expired');
    sessions.clear();
  });
  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const server = createDashboard();
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? '端口已占用，请修改 PORT 后重试' : '仪表盘启动失败');
    process.exitCode = 1;
  });
  server.listen(port, host, () => console.log('打开 http://' + host + ':' + server.address().port + '/ 并点击「前往研Bot授权」'));
}
module.exports = { createDashboard };
