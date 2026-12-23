import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { build } from 'esbuild';
import { chromium } from 'playwright';

test('browser ranking saves a weighted synonym group and preserves the last valid rule across reloads', { timeout: 45000 }, async t => {
  const bundle = await build({ entryPoints: [fileURLToPath(new URL('../browser/visitorClient.js', import.meta.url))],
    bundle: true, platform: 'browser', format: 'esm', target: 'es2022', write: false });
  const index = (await readFile(new URL('./public/index.html', import.meta.url), 'utf8'))
    .replace('<head>', '<head><meta name="rp-runtime" content="vercel">');
  const date = new Date().toISOString();
  const papers = [
    { title: 'Machine learning with a neural network', abstract: 'A review' },
    { title: 'Machine learning' },
    { title: 'New models', abstract: 'A neural network' },
    { title: 'Unrelated work' }
  ].map((p, id) => ({ ...p, id: String(id), date, source: 'arxiv' }));
  const app = express();
  app.get('/', (_, res) => res.type('html').send(index));
  app.get('/visitorClient.js', (_, res) => res.type('js').send(bundle.outputFiles[0].text));
  app.get('/data/dashboard.json', (_, res) => res.json({ papers, config: { timezone: 'Asia/Shanghai' } }));
  app.use(express.static(fileURLToPath(new URL('./public/', import.meta.url))));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.addInitScript(() => {
    if (!localStorage.getItem('rp-visitor-weights')) localStorage.setItem('rp-visitor-weights', '{"legacy":3}');
  });
  const readWeights = () => page.evaluate(() => JSON.parse(localStorage.getItem('rp-visitor-weights')));
  const scores = async () => {
    await page.locator('#rankSaveStatus[data-state=saved]').waitFor();
    await page.locator('.score-badge').first().waitFor();
    return (await page.locator('.score-badge').allTextContents()).map(text => Number(text.match(/[\d.]+/)[0]));
  };
  await page.goto(origin);
  assert.deepEqual(await scores(), [0, 0, 0, 0]);
  const draft = page.locator('#keywordInput');
  await page.locator('#keywordExample').click();
  assert.equal(await draft.inputValue(), 'machine learning OR neural network');
  assert.deepEqual(await readWeights(), { legacy: 3 });
  await page.locator('#keywordWeight').fill('2');
  await page.locator('#keywordAdd').click();
  assert.deepEqual(await scores(), [4, 4, 2, 0]);
  assert.equal(await page.locator('.paper').first().locator('.score-table tbody tr').count(), 1);

  const rule = page.locator('.keyword-name').last();
  await rule.selectText();
  await page.locator('#keywordLogicTools [data-operator="()"]').click();
  assert.match(await rule.inputValue(), /^\(\s*machine learning OR neural network\s*\)$/);
  await rule.fill('(machine learning OR neural network) NOT review');
  assert.deepEqual(await scores(), [4, 2, 0, 0]);
  const valid = await readWeights();
  assert.equal(valid.legacy, 3);
  await page.setViewportSize({ width: 375, height: 740 });
  await page.reload();
  assert.deepEqual(await scores(), [4, 2, 0, 0]);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await draft.fill('qubit AND OR photon');
  await page.locator('#keywordAdd').click();
  await page.locator('#keywordInput[aria-invalid=true]').waitFor();
  await draft.fill('');
  await rule.fill('machine learning OR');
  await page.locator('#rankSaveStatus[data-state=invalid]').waitFor();
  await page.locator('#keywordFeedback').waitFor();
  await page.waitForTimeout(600); // Wait past the editor's 450 ms save debounce.
  assert.deepEqual(await readWeights(), valid);
  await rule.fill('machine learning');
  assert.deepEqual(await scores(), [4, 4, 0, 0]);
  assert.deepEqual(errors, []);
});
