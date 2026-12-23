import { DateTime } from 'luxon';
import { classifyPaper, researchFields, validateScope } from '../analyzer/researchFields.js';
import { paperMatchesCategory } from '../fetcher/arxivCategories.js';
import { journalIdentity } from '../web/public/journalIdentity.js';
import { selectPapers } from '../web/public/paperSelection.js';

export function agentFields() {
  const fields = researchFields.map(({ id, label, children }) => ({
    id, label, children: children.map(({ id, label }) => ({ id, label }))
  }));
  return { version: 1, fields };
}

export function agentStatus({ state = {} }) {
  // Never pass through upstream URLs or error messages.
  const warnings = (state.arxivCollections || [])
    .filter(item => item.warning || ['partial', 'cached', 'failed'].includes(item.status))
    .map(item => `arXiv ${item.category} 的数据可能不完整，请以论文原始来源为准。`);
  return { version: 1, lastRefreshAt: state.lastRefreshAt || null, warnings };
}

const parameters = new Set(['days', 'field', 'subfield', 'category', 'journal', 'q', 'page', 'limit', 'snapshot']);
const lower = text => (text || '').toLowerCase();

function reject(message, statusCode = 400) {
  throw Object.assign(new Error(message), { statusCode });
}

function parseQuery(searchParams) {
  const values = {};
  for (const [key, value] of searchParams) {
    if (!parameters.has(key)) reject('未知参数。支持 days、field、subfield、category、journal、q、page、limit 和 snapshot。');
    if (Object.hasOwn(values, key)) reject(`${key} 只能指定一次。`);
    if (!value.trim() || value.length > 200 || /[\x00-\x1f\x7f]/.test(value)) {
      reject(`${key} 应为 1 至 200 个字符，不能包含控制字符。`);
    }
    values[key] = value.trim();
  }
  function integer(key, fallback, max) {
    if (!(key in values)) return fallback;
    if (!/^[1-9]\d*$/.test(values[key]) || Number(values[key]) > max) {
      reject(`${key} 应为 1 至 ${max} 之间的整数。`);
    }
    return Number(values[key]);
  }
  const { field, subfield, snapshot } = values;
  validateScope({ majorField: field, minorField: subfield });
  if (values.category && !/^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)?$/i.test(values.category)) {
    reject('category 应为 arXiv 分类代码，例如 quant-ph、math 或 math.PR。');
  }
  return { days: integer('days', 7, 7), page: integer('page', 1, 100000), limit: integer('limit', 20, 100),
    field, subfield, snapshot, category: lower(values.category), journal: lower(values.journal), q: lower(values.q) };
}

function matchesJournal(paper, journal) {
  const { key, name } = journalIdentity(paper);
  return lower(paper.journal) === journal || lower(paper.journal_display) === journal
    || lower(name) === journal || (key !== 'other' && key === journal);
}

function matchesCategory(paper, category) {
  if (category === 'math' && paperMatchesCategory(paper, 'math')) return true;
  return [paper.primaryCategory, ...(paper.categories || []), ...(paper.arxivCollections || [])]
    .some(code => lower(code) === category);
}

// Published snapshots are immutable. Cache the expensive classification across
// pages, but always re-evaluate the time window with the current site clock.
const classifications = new WeakMap();
function matchesField(paper, field, subfield) {
  if (!classifications.has(paper)) classifications.set(paper, classifyPaper(paper));
  return classifications.get(paper).some(item => item.id === field && (!subfield || item.children.includes(subfield)));
}

function newestFirst(papers, timezone) {
  const timestamps = new Map();
  function timestamp(paper) {
    const value = paper.date || paper.submittedAt;
    if (!timestamps.has(value)) {
      // Most arXiv records have explicit offsets. Interpret date-only and
      // timezone-free strings in the same site zone used for selection.
      const instant = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) ? Date.parse(value)
        : DateTime.fromISO(value.replace(' ', 'T'), { zone: timezone }).toMillis();
      timestamps.set(value, instant);
    }
    return timestamps.get(value);
  }
  return papers.sort((a, b) => timestamp(b) - timestamp(a)
    || String(a.id || a.title).localeCompare(String(b.id || b.title), 'en'));
}

function publicPaper(paper) {
  return {
    id: paper.id || '', title: paper.title || '', abstract: paper.abstract || '', authors: paper.authors || [],
    source: paper.source || '', journal: paper.journal || '', journal_display: paper.journal_display || '',
    status: paper.status || '', date: paper.date || paper.submittedAt, doi: paper.doi || '',
    url: paper.url || paper.arxivUrl || '', primaryCategory: paper.primaryCategory || '',
    categories: paper.categories || [], arxivCollections: paper.arxivCollections || []
  };
}

/** Queries an already sanitized public dashboard. No visitor state or model access. */
export function queryAgentPapers(dashboard, searchParams, now = new Date()) {
  const { days, field, subfield, category, journal, q, page, limit, snapshot } = parseQuery(searchParams);
  const status = agentStatus(dashboard);
  if (snapshot && snapshot !== status.lastRefreshAt) reject('论文数据已更新，请移除 snapshot 并从第一页重新读取。', 409);

  const { papers, window } = selectPapers(dashboard.papers, { days, now, timezone: dashboard.config?.timezone });
  const matching = papers.filter(paper =>
    (!category || matchesCategory(paper, category)) && (!journal || matchesJournal(paper, journal))
    && (!q || lower(paper.title).includes(q) || lower(paper.abstract).includes(q))
    && (!field || matchesField(paper, field, subfield)));
  const total = matching.length;
  const start = (page - 1) * limit;
  const results = start < total ? newestFirst(matching, window.timezone).slice(start, start + limit) : [];
  return { ...status, window, total, page, limit, nextPage: start + limit < total ? page + 1 : null,
    papers: results.map(publicPaper) };
}
