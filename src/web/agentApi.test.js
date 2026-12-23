import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { createServer } from './server.js';
import { weeklySnapshot } from '../../scripts/export-public-data.js';
import fields from '../../api/v1/fields.js';
import status from '../../api/v1/status.js';
import papers from '../../api/v1/papers.js';

async function listen(t, app) {
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  return (path, init) => fetch(origin + '/api/v1/' + path, init);
}

test('weekly publication filters by site date while preserving separate source caches', () => {
  const now = new Date('2026-12-22T16:15:00Z');
  const { papers } = weeklySnapshot({ papers: [
    { id: 'old', date: '2026-12-16T15:59:59Z' },
    { id: 'start', title: 'Equal', date: '2026-12-16T16:00:00Z', source: 'arxiv' },
    { id: 'today', title: 'Equal', date: '2026-12-23', source: 'aps', summary: 'private' },
    { id: 'future', date: '2026-12-23T00:15:01+08:00' },
    { id: 'missing' }
  ] }, now);
  assert.deepEqual(papers.map(p => p.id), ['start', 'today']);
  assert.equal(papers[1].summary, undefined);
});

test('public Node routes are cookie-free and never trigger refresh, ranking or model access', async t => {
  const date = new Date().toISOString();
  let reads = 0;
  const api = await listen(t, createServer({
    dashboard: async () => {
      reads++;
      return { papers: [{ id: '1', date, title: 'Test', authors: ['A', { private: 'test' }],
        url: 'https://user:private@example.org/', summary: 'private', keywords: ['private'] }],
        state: { lastRefreshAt: date }, config: { apiKey: 'private' } };
    },
    scoring: {}, concerns: {}, refresh: () => assert.fail('unexpected refresh')
  }));
  const catalog = await api('fields');
  assert.equal((await catalog.json()).fields.length, 14);
  assert.equal(reads, 0);
  const method = await api('papers', { method: 'POST' });
  assert.equal(method.status, 405);
  assert.match(method.headers.get('allow'), /GET/);
  assert.equal((await api('status', { method: 'OPTIONS' })).status, 204);
  assert.equal((await api('status?unknown=1')).status, 400);
  assert.equal(reads, 0);
  const result = await api('papers?days=7&limit=1', { headers: { Origin: 'https://example.org' } });
  assert.equal(result.headers.get('set-cookie'), null);
  assert.equal(result.headers.get('access-control-allow-origin'), '*');
  const body = await result.json();
  assert.equal(body.total, 1);
  assert.doesNotMatch(JSON.stringify(body), /private|recommendation|summary/);
  assert.equal((await api('papers?days=8')).status, 400);
  assert.equal((await api('papers?snapshot=old')).status, 409);
});

test('Vercel entries serve the published snapshot and work with empty calendar windows', async t => {
  const app = express();
  app.all('/api/v1/fields', fields);
  app.all('/api/v1/status', status);
  app.all('/api/v1/papers', papers);
  const api = await listen(t, app);
  assert.ok((await (await api('fields')).json()).fields.some(f => f.id === 'quantum'));
  const meta = await (await api('status')).json();
  assert.equal(meta.version, 1);
  assert.equal(meta.papers, undefined);
  const result = await api('papers?limit=2');
  assert.equal(result.status, 200);
  const body = await result.json();
  assert.equal(body.lastRefreshAt, meta.lastRefreshAt);
  assert.equal(body.window.days, 7);
  assert.equal(body.papers.length, Math.min(2, body.total));
  assert.equal((await api('papers?limit=1&limit=2')).status, 400);
});
