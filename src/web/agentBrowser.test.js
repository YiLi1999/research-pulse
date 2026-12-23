import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { createServer } from './server.js';

test('Agent access generates working one-off and recurring queries without sharing visitor settings', { timeout: 60000 }, async t => {
  const date = new Date().toISOString();
  const papers = [
    { id: 'q1', title: 'Quantum error correction', abstract: 'Logical qubits.', date, source: 'arxiv' },
    { id: 'q2', title: 'Quantum communication networks', abstract: 'Entanglement.', date, source: 'arxiv' }
  ];
  const server = createServer({
    dashboard: async () => ({ papers, state: { lastRefreshAt: date }, config: { timezone: 'Asia/Shanghai' } }),
    scoring: { get: async () => ({ keywordWeights: {} }) },
    concerns: { getOptions: async () => ({ catalog: [], coverage: { selectedCount: 0 }, window: {} }) }
  }).listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const request = route.request();
    requests.push(`${request.method()} ${request.url()}`);
    return new URL(request.url()).origin === origin ? route.continue() : route.abort();
  });
  await page.addInitScript(() => {
    localStorage.setItem('rp-trend-api', JSON.stringify({
      apiKey: 'private-key', baseUrl: 'https://private-host.example/v1', model: 'private-model'
    }));
    // Avoid touching the operating system's clipboard.
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async text => { window.copied = text; }
    } });
    document.execCommand = () => false;
  });
  await page.goto(origin);
  assert.equal(await page.locator('#trendApiKey').inputValue(), 'private-key');
  await page.getByRole('button', { name: 'Agent接入' }).click();
  await page.locator('#agentDialog').waitFor();
  assert.equal(await page.locator('#agentOnce').isChecked(), true);
  assert.equal(await page.locator('#agentTime').isVisible(), false);
  assert.equal(await page.locator('#agentDays').inputValue(), '7');
  assert.deepEqual(await page.locator('#agentDays option').evaluateAll(options =>
    options.map(o => Number(o.value)).sort()), [1, 2, 3, 4, 5, 6, 7]);
  await page.locator('#agentField').selectOption('quantum');
  await page.locator('#agentSubfield').selectOption('error-correction');
  await page.locator('#agentDays').selectOption('3');
  const query = new URL(await page.locator('#agentQuery').getAttribute('href'));
  assert.equal(query.origin, 'https://research-pulse-zeta.vercel.app');
  assert.equal(query.pathname, '/api/v1/papers');
  assert.equal(query.searchParams.get('days'), '3');
  assert.equal(query.searchParams.get('field'), 'quantum');
  assert.equal(query.searchParams.get('subfield'), 'error-correction');
  // Validate the generated query against this fixture, never the production site.
  const result = await fetch(origin + query.pathname + query.search);
  assert.equal(result.status, 200);
  assert.deepEqual((await result.json()).papers.map(p => p.id), ['q1']);
  const preview = page.locator('#agentPrompt');
  const oncePrompt = await preview.inputValue();
  assert.ok(oncePrompt.includes(query.href));
  assert.match(oncePrompt, /nextPage/);
  assert.doesNotMatch(oncePrompt, /private-|127\.0\.0\.1|localhost|\/api\/v1\/status/);
  await page.locator('#agentCopy').click();
  assert.equal(await page.evaluate(() => window.copied), oncePrompt);
  await page.keyboard.press('Escape');
  await page.locator('#agentDialog').waitFor({ state: 'hidden' });

  await page.setViewportSize({ width: 375, height: 720 });
  await page.goto(origin + '/?view=agent');
  await page.locator('#agentDialog').waitFor();
  await page.locator('#agentField').selectOption('quantum-information');
  await page.locator('label:has(#agentDaily)').click();
  await page.locator('#agentTime').fill('');
  assert.ok(await page.locator('#agentCopy').isDisabled());
  await page.locator('#agentTime').fill('18:35');
  const dailyPrompt = await preview.inputValue();
  assert.match(dailyPrompt, /18:35/);
  assert.match(dailyPrompt, /Asia\/Shanghai/);
  assert.match(dailyPrompt, /\/api\/v1\/status/);
  assert.match(dailyPrompt, /lastRefreshAt/);
  assert.match(dailyPrompt, /field=quantum-information/);
  assert.doesNotMatch(dailyPrompt, /private-|127\.0\.0\.1|localhost/);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.ok(await page.locator('#agentDialog').evaluate(el =>
    el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().height <= innerHeight));
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new DOMException('Denied', 'NotAllowedError'); };
  });
  await page.locator('#agentCopy').click();
  assert.ok(await preview.evaluate(el => el.selectionStart === 0 && el.selectionEnd === el.value.length));
  assert.match(await page.locator('#agentStatus').innerText(), /手动/);
  await page.locator('#agentClose').click();
  assert.equal(await page.locator('#agentDialog').isVisible(), false);
  assert.ok(requests.every(request => request.startsWith('GET ') && !request.includes('private-')));
  assert.deepEqual(errors, []);
});
