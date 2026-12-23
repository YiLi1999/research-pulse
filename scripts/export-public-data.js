import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { sanitizeDashboard } from '../src/services/publicDashboard.js';
import { selectPapers } from '../src/web/public/paperSelection.js';

export { sanitizeDashboard };

export function weeklySnapshot(input, now = new Date()) {
  const snapshot = sanitizeDashboard(input);
  const { papers } = selectPapers(snapshot.papers, {
    now, timezone: snapshot.config.timezone, days: 7, deduplicate: false
  });
  return { ...snapshot, papers };
}

async function readJson(file) { return JSON.parse(await readFile(file, 'utf8')); }
async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(value)}\n`, 'utf8');
}

export async function exportPublicData(root = process.cwd()) {
  const [papers, state] = await Promise.all([readJson(path.join(root, 'data/papers.json')), readJson(path.join(root, 'data/cache/state.json')).catch(error => {
    if (error.code === 'ENOENT') return {}; throw error;
  })]);
  const snapshot = weeklySnapshot({ papers, state, config: { timezone: process.env.APP_TIMEZONE || 'Asia/Shanghai' } });
  await writeJson(path.join(root, 'public-data/dashboard.json'), snapshot);
  return snapshot;
}

export async function seedPublicData(root = process.cwd()) {
  const snapshot = sanitizeDashboard(await readJson(path.join(root, 'public-data/dashboard.json')));
  const { papers, state } = snapshot;
  await Promise.all([
    writeJson(path.join(root, 'data/papers.json'), papers),
    writeJson(path.join(root, 'data/arxiv-papers.json'), papers.filter(p => p.source === 'arxiv')),
    writeJson(path.join(root, 'data/aps/normalized.json'), papers.filter(p => p.source === 'aps')),
    writeJson(path.join(root, 'data/aps/local-accepted.json'), papers.filter(p => p.source === 'aps' && p.status === 'accepted')),
    writeJson(path.join(root, 'data/nature/normalized.json'), papers.filter(p => p.source === 'nature')),
    writeJson(path.join(root, 'data/cache/state.json'), { ...state, knownPaperIds: papers.map(p => p.id).filter(Boolean) })
  ]);
  return snapshot;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = process.argv.includes('--seed') ? await seedPublicData() : await exportPublicData();
  console.log(`${process.argv.includes('--seed') ? 'Seeded' : 'Exported'} ${result.papers.length} public paper records; private summaries, rankings and credentials excluded.`);
}
