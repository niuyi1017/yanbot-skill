'use strict';
const https = require('https');
const { randomBytes, createHash } = require('crypto');

const resource = 'https://api.yanbot.tech/mcp';
const metadata = 'https://api.yanbot.tech/.well-known/oauth-protected-resource/mcp';
const issuer = 'https://teacher-api.yanbot.tech';
const clientId = 'yanbot-skill';
const scopes = ['school:read', 'admissions:read', 'feeds:read', 'adjustment:read', 'admissions:analyze', 'offline_access'];
const random = () => randomBytes(32).toString('base64url');

class DashboardError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const reconnect = () => new DashboardError(401, '请重新前往研Bot授权');
const unavailable = () => new DashboardError(502, '暂时无法访问研Bot，请稍后再试');
const forbidden = () => new DashboardError(403, '此工具未获授权，请检查官网应用权限');

// HTTPS only. Do not follow redirects or report upstream bodies/headers in errors.
function request(url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method, headers }, res => {
      const chunks = [];
      let bytes = 0;
      res.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > 2_000_000) req.destroy(unavailable());
        else chunks.push(chunk);
      });
      res.on('error', () => reject(unavailable()));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString() }));
    });
    const timer = setTimeout(() => req.destroy(unavailable()), url === resource ? 45000 : 10000);
    req.on('close', () => clearTimeout(timer));
    req.on('error', () => reject(unavailable()));
    req.end(body);
  });
}

function json(response) {
  if (response.status !== 200) throw unavailable();
  try { return JSON.parse(response.text); } catch { throw unavailable(); }
}

function rpc(response, id) {
  if (response.status === 401) throw reconnect();
  if (response.status === 403) throw forbidden();
  if (response.status === 429) throw new DashboardError(429, '请求频繁，请稍后重试');
  if (response.status === 404) throw new DashboardError(404, '工具会话失效');
  if (response.status === 202 && id === undefined) return;
  if (response.status !== 200) throw unavailable();
  const messages = response.headers['content-type']?.includes('text/event-stream')
    ? response.text.split(/\r?\n\r?\n/).map(event => event.split(/\r?\n/).filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trimStart()).join('\n')).filter(Boolean)
    : [response.text];
  for (const raw of messages) {
    const message = JSON.parse(raw);
    if (message.id !== id || message.jsonrpc !== '2.0') continue;
    if (message.error || !message.result) throw unavailable();
    return message.result;
  }
  throw unavailable();
}

class DashboardSession {
  constructor(send = request, clock = Date.now) {
    this.send = send;
    this.clock = clock;
    this.reset('waiting');
  }

  reset(status) {
    this.pending?.close();
    this.pending = null;
    this.grant = null;
    this.status = status;
    this.generation = random();
  }

  snapshot() {
    const grant = this.grant;
    if (grant && grant.expires <= this.clock() && !grant.refresh) this.reset('expired');
    return { ready: this.status === 'ready', status: this.status, generation: this.generation,
      tools: this.grant ? [...this.grant.tools] : [], scopes: this.grant?.scopes || [] };
  }

  async begin(redirectUri, close) {
    this.reset('pending');
    const pending = { state: random(), verifier: random(), redirectUri, close, expires: this.clock() + 600000 };
    this.pending = pending;
    const discovery = json(await this.send(metadata));
    if (discovery.resource !== resource || !Array.isArray(discovery.authorization_servers) ||
        !discovery.authorization_servers.includes(issuer)) throw unavailable();
    const config = json(await this.send(issuer + '/.well-known/oauth-authorization-server'));
    if (this.pending !== pending || config.issuer !== issuer || config.authorization_endpoint !== issuer + '/oauth/authorize' ||
        config.token_endpoint !== issuer + '/oauth/token' || config.revocation_endpoint !== issuer + '/oauth/revoke' ||
        !config.code_challenge_methods_supported?.includes('S256')) throw unavailable();
    const params = new URLSearchParams({
      response_type: 'code', client_id: clientId, resource, redirect_uri: redirectUri, scope: scopes.join(' '),
      code_challenge_method: 'S256', code_challenge: createHash('sha256').update(pending.verifier).digest('base64url'),
      state: pending.state,
    });
    return config.authorization_endpoint + '?' + params;
  }

  async form(path, fields) {
    return this.send(issuer + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, ...fields }).toString() });
  }

  async exchange(fields, allowed) {
    const response = await this.form('/oauth/token', { resource, ...fields });
    if (response.status === 400 || response.status === 401) throw reconnect();
    const result = json(response);
    const granted = typeof result.scope === 'string' ? result.scope.split(' ') : [];
    if (!granted.some(s => s !== 'offline_access') || !granted.every(s => allowed.includes(s)) ||
        result.token_type !== 'Bearer' || !/^ybo_[A-Za-z0-9_-]{43}$/.test(result.access_token) ||
        !Number.isSafeInteger(result.expires_in) || result.expires_in < 1 ||
        (result.refresh_token && (!granted.includes('offline_access') || !/^ybr_[A-Za-z0-9_-]{43}$/.test(result.refresh_token)))) {
      throw reconnect();
    }
    return { access: result.access_token, refresh: result.refresh_token, scopes: granted,
      expires: this.clock() + result.expires_in * 1000, tools: new Set(), queried: false };
  }

  async complete(params) {
    const pending = this.pending;
    if (!pending || this.clock() >= pending.expires || params.get('state') !== pending.state ||
        params.get('iss') !== issuer || ['state','iss','code','error'].some(name => params.getAll(name).length > 1)) {
      throw new DashboardError(400, '授权请求无效，请从仪表盘重新发起');
    }
    this.pending = null;
    pending.close();
    if (params.has('error')) { this.reset('denied'); return; }
    const generation = this.generation;
    try {
      const code = params.get('code');
      if (!/^[A-Za-z0-9_-]{43}$/.test(code)) throw reconnect();
      const grant = await this.exchange({ grant_type: 'authorization_code', code,
        redirect_uri: pending.redirectUri, code_verifier: pending.verifier }, scopes);
      if (this.generation !== generation) return;
      this.grant = grant;
      await this.connect(grant);
      if (this.grant === grant) this.status = 'ready';
    } catch (error) {
      if (this.generation === generation) this.reset(error.status === 401 ? 'expired' : 'unavailable');
    }
  }

  async post(grant, method, params, sessionId) {
    if (this.grant !== grant) throw reconnect();
    const id = method === 'notifications/initialized' ? undefined : random();
    const headers = { authorization: 'Bearer ' + grant.access, 'content-type': 'application/json',
      accept: 'application/json, text/event-stream', 'x-yanbot-admissions-protocol': '4' };
    if (sessionId) {
      headers['mcp-session-id'] = sessionId;
      headers['mcp-protocol-version'] = grant.protocol;
    }
    const response = await this.send(resource, { method: 'POST', headers,
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) });
    if (this.grant !== grant) throw reconnect();
    return { data: rpc(response, id), sessionId: response.headers['mcp-session-id'] };
  }

  async connect(grant) {
    const initialized = await this.post(grant, 'initialize', { protocolVersion: '2025-03-26',
      capabilities: {}, clientInfo: { name: clientId, version: '2.0' } });
    const sid = initialized.sessionId;
    grant.protocol = initialized.data?.protocolVersion;
    if (!sid || !grant.protocol) throw unavailable();
    await this.post(grant, 'notifications/initialized', {}, sid);
    const tools = new Set();
    let cursor;
    for (let page = 0; page < 10; page++) {
      const { data } = await this.post(grant, 'tools/list', cursor ? { cursor } : {}, sid);
      if (!Array.isArray(data.tools)) throw unavailable();
      for (const { name } of data.tools) {
        if (!/^[a-z][a-z0-9_]{0,127}$/.test(name)) throw unavailable();
        tools.add(name);
      }
      cursor = data.nextCursor;
      if (!cursor) break;
    }
    if (!tools.size || cursor) throw forbidden();
    grant.tools = tools;
    grant.sid = sid;
    grant.listedAt = this.clock();
  }

  async current() {
    const grant = this.grant;
    if (this.status !== 'ready' || !grant) throw reconnect();
    if (grant.refreshing) return grant.refreshing;
    if (grant.expires > this.clock() + (grant.refresh ? 30000 : 0)) return grant;
    if (!grant.refresh) { this.reset('expired'); throw reconnect(); }
    if (!grant.refreshing) grant.refreshing = this.renew(grant);
    return grant.refreshing;
  }

  async renew(previous) {
    const generation = this.generation;
    try {
      const grant = await this.exchange({ grant_type: 'refresh_token', refresh_token: previous.refresh }, previous.scopes);
      if (this.grant !== previous) throw reconnect();
      grant.refreshing = previous.refreshing;
      this.grant = grant;
      await this.connect(grant);
      if (this.grant !== grant) throw reconnect();
      delete grant.refreshing;
      if (grant.scopes.length !== previous.scopes.length || [...previous.tools].some(tool => !grant.tools.has(tool))) {
        this.generation = random();
      }
      return grant;
    } catch (error) {
      if (generation === this.generation) this.reset('expired');
      throw reconnect();
    }
  }

  async call(name, args) {
    const grant = await this.current();
    if (!grant.tools.has(name)) throw forbidden();
    try {
      const invoke = () => this.post(grant, 'tools/call', { name, arguments: args }, grant.sid);
      let result;
      try { result = await invoke(); }
      catch (error) {
        // A missing session may be rebuilt once. An auth challenge is terminal.
        if (error.status !== 404 || this.grant !== grant) throw error;
        if (!grant.reconnecting) grant.reconnecting = this.connect(grant).finally(() => { delete grant.reconnecting; });
        await grant.reconnecting;
        if (!grant.tools.has(name)) throw forbidden();
        result = await invoke();
      }
      const text = result.data?.content?.[0]?.text;
      if (typeof text !== 'string' || text.includes(grant.access) || (grant.refresh && text.includes(grant.refresh))) throw unavailable();
      const data = JSON.parse(text);
      if (result.data.isError) {
        if (data?.statusCode === 409) throw new DashboardError(409, '招生数据版本已变更');
        if (data?.statusCode === 429) throw new DashboardError(429, '请求频繁，请稍后重试');
        throw unavailable();
      }
      if (this.grant !== grant) throw reconnect();
      if (name !== 'get_admission_data_version') {
        grant.queried = true;
        grant.queriedAt = this.clock();
      }
      return data;
    } catch (error) {
      if (error.status === 401 && this.grant === grant) this.reset('expired');
      throw error;
    }
  }

  async disconnect(revoke) {
    const grant = this.grant;
    this.reset('waiting');
    if (!grant) return;
    if (grant.sid) {
      void this.send(resource, { method: 'DELETE', headers: {
        authorization: 'Bearer ' + grant.access, 'mcp-session-id': grant.sid, 'mcp-protocol-version': grant.protocol,
      } }).catch(() => {});
    }
    if (revoke) {
      const response = await this.form('/oauth/revoke', { token: grant.refresh || grant.access });
      if (response.status < 200 || response.status >= 300) throw unavailable();
    }
  }
}

module.exports = { DashboardSession, DashboardError };
