import test from 'node:test';
import assert from 'node:assert/strict';
import { agentFields, agentStatus, queryAgentPapers } from './agentPapers.js';

const now = new Date('2026-09-20T17:00:00Z'); // September 21, 01:00 in Shanghai.
const lastRefreshAt = '2026-09-20T16:59:00Z';
const paper = (id, date, extra) => ({ id, date, title: `Paper ${id}`, ...extra });
const dashboard = papers => ({ config: { timezone: 'Asia/Shanghai' }, state: { lastRefreshAt }, papers });
const query = (data, params = '', clock = now) => queryAgentPapers(data, new URLSearchParams(params), clock);
const ids = result => result.papers.map(p => p.id);

test('agent queries use the current site calendar, including midnight, and omit future or invalid dates', () => {
  const data = dashboard([
    paper('expired', '2026-09-14T15:59:59Z'),
    paper('start', '2026-09-14T16:00:00Z'),
    paper('today', '2026-09-21'),
    paper('now', now.toISOString()),
    paper('yesterday', undefined, { submittedAt: '2026-09-20T15:59:59Z' }),
    paper('later', '2026-09-21T01:00:01'),
    paper('invalid', '2026-09-31'),
    paper('missing')
  ]);
  const result = query(data);
  assert.equal(result.window.days, 7);
  assert.equal(result.window.start, '2026-09-15');
  assert.equal(result.window.end, '2026-09-21');
  assert.deepEqual(ids(result), ['now', 'today', 'yesterday', 'start']);
  assert.equal(result.papers[2].date, '2026-09-20T15:59:59Z');
  assert.deepEqual(ids(query(data, 'days=1')), ['now', 'today']);
  assert.equal(query(data, 'days=1', new Date('2026-09-21T16:00:00Z')).total, 0);
  assert.equal(query(data, '', new Date('2026-10-01')).total, 0);
});

test('the public status and response omit raw warnings, rankings, private fields and source configuration', () => {
  const data = dashboard([paper('1', '2026-09-20', { arxivUrl: 'https://arxiv.org/abs/test',
    summary: 'private', recommendation: { score: 17 }, keywords: ['private'], extra: 'private' })]);
  data.config.apiKey = 'private';
  data.state.knownPaperIds = ['private'];
  data.state.arxivCollections = [
    { category: 'math', status: 'updated' }, { category: 'quant-ph', status: 'partial', warning: 'private' },
    { category: 'cs.AI', status: 'cached' }
  ];
  const status = agentStatus({ state: data.state });
  assert.deepEqual(Object.keys(status).sort(), ['lastRefreshAt', 'version', 'warnings']);
  assert.equal(status.version, 1);
  assert.equal(status.lastRefreshAt, lastRefreshAt);
  assert.equal(status.warnings.length, 2);
  assert.match(status.warnings[0], /quant-ph/);
  const result = query(data);
  assert.deepEqual(result.warnings, status.warnings);
  assert.doesNotMatch(JSON.stringify(result), /private|recommendation|apiKey|knownPaperIds/);
  assert.equal(result.papers[0].url, 'https://arxiv.org/abs/test');
  assert.equal(result.papers[0].abstract, '');
  assert.equal(agentStatus({}).lastRefreshAt, null);
});

test('the catalog and field queries use the same nested taxonomy and allow overlapping fields', () => {
  const { fields } = agentFields();
  assert.deepEqual(fields.find(field => field.id === 'quantum').children.find(item => item.id === 'error-correction'),
    { id: 'error-correction', label: '量子纠错与容错' });
  assert.doesNotMatch(JSON.stringify(fields), /pattern|metadata|question/);
  const data = dashboard([
    paper('qubit', '2026-09-21', { title: 'Entanglement in quantum error correction', abstract: 'A new decoder.' }),
    paper('algorithm', '2026-09-20', { title: 'Quantum algorithms' }),
    paper('algebra', '2026-09-19', { categories: ['math.NT'] })
  ]);
  assert.deepEqual(ids(query(data, 'field=quantum')), ['qubit', 'algorithm']);
  assert.deepEqual(ids(query(data, 'field=quantum&subfield=error-correction')), ['qubit']);
  assert.deepEqual(ids(query(data, 'field=quantum-information&subfield=resources')), ['qubit']);
  assert.deepEqual(ids(query(data, 'field=mathematics&subfield=algebra-number')), ['algebra']);
});

test('filters combine by intersection, with literal text matching and journal aliases', () => {
  const data = dashboard([
    paper('letters', '2026-09-20', { journal: 'prl', title: 'Quantum computing', abstract: 'Cost C++ [x].' }),
    paper('other', '2026-09-19', { journal: 'pra', title: 'Cost analysis' }),
    paper('math', '2026-09-19', { categories: ['math.AG'], source: 'arxiv', arxivCollections: ['quant-ph'] }),
    paper('cross-listed', '2026-09-18', { primaryCategory: 'quant-ph', categories: ['math.PR'] })
  ]);
  assert.deepEqual(ids(query(data, 'journal=PRL&q=cost&field=quantum')), ['letters']);
  assert.deepEqual(ids(query(data, 'journal=Physical+Review+Letters')), ['letters']);
  assert.deepEqual(ids(query(data, { q: 'c++ [x]' })), ['letters']);
  assert.deepEqual(ids(query(data, { q: '.*' })), []);
  assert.deepEqual(ids(query(data, 'q=analysis')), ['other']);
  assert.deepEqual(ids(query(data, 'category=math')), ['math', 'cross-listed']);
  assert.deepEqual(ids(query(data, 'category=math.pr')), ['cross-listed']);
  assert.deepEqual(ids(query(data, 'category=quant-ph')), ['math', 'cross-listed']);
  assert.deepEqual(ids(query(data, 'category=quant')), []);
});

test('deduplication and stable sorting precede pagination without changing the snapshot', () => {
  const data = dashboard([paper('c', '2026-09-20'), paper('b', '2026-09-20'),
    paper('av1', '2026-09-20'), paper('av2', '2026-09-20', { abstract: 'Long abstract.' })]);
  const before = structuredClone(data);
  assert.equal(query(data).limit, 20);
  const first = query(data, 'limit=2');
  assert.equal(first.total, 3);
  assert.equal(first.page, 1);
  assert.equal(first.limit, 2);
  assert.equal(first.nextPage, 2);
  assert.deepEqual(ids(first), ['av2', 'b']);
  const second = query(data, { page: first.nextPage, limit: 2, snapshot: first.lastRefreshAt });
  assert.deepEqual(ids(second), ['c']);
  assert.equal(second.nextPage, null);
  assert.deepEqual(ids(query(data, 'page=3&limit=2')), []);
  assert.deepEqual(data, before);
  assert.deepEqual(ids(query(dashboard([...data.papers].reverse()), 'limit=2')), ids(first));
  assert.throws(() => query(data, 'snapshot=stale'), { statusCode: 409 });
});

test('reject invalid, repeated and unsupported options before selecting data', () => {
  for (const params of ['days=0', 'days=8', 'days=30', 'days=9999', 'days=1e0', 'days=1.5',
    'page=-2', 'page=0', 'page=100001', 'limit=0', 'limit=101', 'limit=', 'q=%00', 'q=+++',
    'q=' + 'x'.repeat(201), 'field=unknown', 'subfield=resources', 'field=quantum&subfield=galaxies',
    'category=some+words', 'days=1&days=7', 'q=a&q=b', 'sort=score', '__proto__=x']) {
    assert.throws(() => query(dashboard([]), params), { statusCode: 400 }, params);
  }
  assert.equal(query(dashboard([]), 'days=7&limit=100').limit, 100);
});
