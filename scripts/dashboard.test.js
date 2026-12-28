'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { createDashboard } = require('../server');

const issuer = 'https://teacher-api.yanbot.tech';
const resource = 'https://api.yanbot.tech/mcp';
const secret = letter => letter.repeat(43);
const ok = (body, headers = {}) => ({ status: 200, text: JSON.stringify(body), headers });

async function dashboard(t) {
  const mock = { calls: [], clock: Date.now(), tokens: 0, challenge: false, badIssuer: false };
  const server = createDashboard({ clock: () => mock.clock, async send(url, init) {
    mock.calls.push([url, init]);
    if (url.endsWith('oauth-protected-resource/mcp')) return ok({ resource, authorization_servers: [issuer] });
    if (url.endsWith('oauth-authorization-server')) return ok({
      issuer: mock.badIssuer ? 'https://other.invalid' : issuer, authorization_endpoint: issuer + '/oauth/authorize',
      token_endpoint: issuer + '/oauth/token', revocation_endpoint: issuer + '/oauth/revoke', code_challenge_methods_supported: ['S256'],
    });
    if (url === issuer + '/oauth/token') {
      const params = new URLSearchParams(init.body);
      assert.equal(params.get('resource'), resource);
      assert.equal(params.get('client_id'), 'yanbot-skill');
      if (params.get('grant_type') === 'authorization_code') {
        assert.equal(params.get('redirect_uri'), mock.auth.get('redirect_uri'));
        assert.equal(createHash('sha256').update(params.get('code_verifier')).digest('base64url'), mock.auth.get('code_challenge'));
      } else {
        assert.equal(params.get('refresh_token'), 'ybr_' + secret('1'));
      }
      const stamp = secret(String(++mock.tokens));
      return ok({ access_token: 'ybo_' + stamp, refresh_token: 'ybr_' + stamp, expires_in: 60,
        token_type: 'Bearer', scope: 'school:read offline_access' });
    }
    if (url === issuer + '/oauth/revoke') {
      assert.equal(new URLSearchParams(init.body).get('token'), 'ybr_' + secret(String(mock.tokens)));
      return ok({});
    }
    assert.equal(url, resource);
    assert.equal(init.headers.authorization, 'Bearer ybo_' + secret(String(mock.tokens)));
    if (init.method === 'DELETE') return ok({});
    const { method, id } = JSON.parse(init.body);
    if (method === 'initialize') return ok({ jsonrpc: '2.0', id, result: { protocolVersion: '2025-03-26' } }, { 'mcp-session-id': 'private-session' });
    assert.equal(init.headers['mcp-session-id'], 'private-session');
    if (method === 'notifications/initialized') return { status: 202, headers: {} };
    if (method === 'tools/list') return ok({ jsonrpc: '2.0', id, result: { tools: [{ name: 'query_schools' }] } });
    assert.equal(method, 'tools/call');
    if (mock.challenge) return { status: 401, headers: {}, text: secret('1') };
    const result = { content: [{ type: 'text', text: JSON.stringify({ list: [{ name: '浙江大学' }] }) }] };
    return { status: 200, headers: { 'content-type': 'text/event-stream' }, text: 'data: ' + JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n\n' };
  } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const status = await fetch(origin + '/api/status');
  const cookie = status.headers.get('set-cookie').split(';')[0];
  const browser = async (path, payload, headers) => {
    const response = await fetch(origin + '/api/' + path, { method: payload ? 'POST' : 'GET',
      headers: { cookie, origin, 'content-type': 'application/json', ...headers },
      ...(payload && { body: JSON.stringify({ ...payload, generation: mock.state.generation }) }) });
    const text = await response.text();
    assert.doesNotMatch(text, /ybo_|ybr_|private-session|code_verifier/);
    const data = JSON.parse(text);
    if (path === 'status' && response.ok) mock.state = data;
    return { status: response.status, data };
  };
  mock.browser = browser;
  mock.origin = origin;
  mock.state = await status.json();
  mock.login = async () => {
    const { data } = await browser('login', {});
    const url = new URL(data.url);
    assert.equal(url.origin, issuer);
    mock.auth = url.searchParams;
    assert.equal(mock.auth.get('code_challenge_method'), 'S256');
    assert.equal(mock.auth.get('resource'), resource);
    assert.match(mock.auth.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+\/oauth\/callback$/);
    return mock.auth;
  };
  mock.complete = async (params = {}, headers = { cookie }) => {
    const url = new URL(mock.auth.get('redirect_uri'));
    url.search = new URLSearchParams({ state: mock.auth.get('state'), iss: issuer, ...params });
    return fetch(url, { headers, redirect: 'manual' });
  };
  return mock;
}

test('loopback login is explicit, issuer/state/browser are bound, rejection does not reconnect', async t => {
  const m = await dashboard(t);
  assert.equal(m.calls.length, 0);
  assert.equal((await m.browser('status', null, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await m.browser('login', {}, { origin: 'https://other.invalid' })).status, 403);
  assert.equal((await m.browser('call', { tool: 'query_schools' })).status, 401);
  assert.equal(m.calls.length, 0);
  await m.login();
  assert.equal((await m.complete({ state: 'wrong' })).status, 400);
  assert.equal((await m.complete({ iss: 'https://other.invalid' })).status, 400);
  assert.equal((await m.complete({ code: secret('a') }, {})).status, 403);
  assert.equal((await m.complete({ error: 'access_denied' })).status, 303);
  assert.equal((await m.browser('status')).data.status, 'denied');
  assert.equal(m.calls.length, 2);
  m.badIssuer = true;
  assert.equal((await m.browser('login', {})).status, 502);
});

test('partial consent, JSON and SSE, refresh single-flight, rejection and revocation', async t => {
  const m = await dashboard(t);
  await m.login();
  const response = await m.complete({ code: secret('a') });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), m.origin + '/');
  assert.deepEqual((await m.browser('status')).data.tools, ['query_schools']);
  assert.equal(m.tokens, 1);
  const listed = await fetch(m.origin + '/api/verification', { headers: { 'x-yanbot-check': '1' } });
  assert.equal((await listed.json()).level, 'listed');
  assert.equal((await m.browser('call', { tool: 'query_feeds' })).status, 403);
  m.clock += 35000;
  const calls = await Promise.all(Array.from({ length: 3 }, () => m.browser('call', { tool: 'query_schools' })));
  assert(calls.every(r => r.data.data?.list[0]?.name === '浙江大学'));
  assert.equal(m.tokens, 2);
  const proof = await fetch(m.origin + '/api/verification', { headers: { 'x-yanbot-check': '1' } });
  assert.equal((await proof.json()).level, 'queried');
  const before = m.calls.length;
  m.challenge = true;
  assert.equal((await m.browser('call', { tool: 'query_schools' })).status, 401);
  assert.equal((await m.browser('status')).data.status, 'expired');
  assert.equal(m.calls.length, before + 1);
  await m.login();
  await m.complete({ code: secret('b') });
  await m.browser('status');
  assert.equal((await m.browser('logout', {})).status, 200);
  assert.equal(m.calls.at(-1)[0], issuer + '/oauth/revoke');
  assert.equal((await m.browser('status')).data.ready, false);
});

test('switch removes previous browser state and clears stale requests even when new login is cancelled', async t => {
  const m = await dashboard(t);
  await m.login();
  await m.complete({ code: secret('a') });
  const previous = (await m.browser('status')).data;
  await m.login();
  assert.equal((await m.browser('call', { tool: 'query_schools' })).status, 409);
  await m.browser('status');
  assert.notEqual(m.state.generation, previous.generation);
  assert.deepEqual(m.state.tools, []);
  assert.equal((await m.browser('cancel', {})).status, 200);
  assert.equal((await m.browser('status')).data.ready, false);
});
