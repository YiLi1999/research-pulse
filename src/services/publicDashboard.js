const paperStrings = ['id', 'title', 'abstract', 'source', 'journal', 'journal_display', 'status', 'date', 'submittedAt', 'updatedAt', 'fetched_at', 'primaryCategory', 'doi'];
const paperUrls = ['url', 'arxivUrl', 'pdfUrl'];
const paperArrays = ['authors', 'categories', 'arxivCollections'];
const text = value => typeof value === 'string' ? value : '';
const publicUrl = value => {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''; }
  catch { return ''; }
};

// Whitelist only public paper metadata; never spread a stored paper object.
export function sanitizeDashboard(input) {
  if (!Array.isArray(input?.papers)) throw new Error('Public snapshot must contain a papers array.');
  const papers = input.papers.filter(paper => paper && typeof paper === 'object').map(paper => {
    const clean = {};
    for (const key of paperStrings) if (typeof paper[key] === 'string') clean[key] = paper[key];
    for (const key of paperUrls) if (publicUrl(paper[key])) clean[key] = publicUrl(paper[key]);
    for (const key of paperArrays) clean[key] = Array.isArray(paper[key]) ? paper[key].filter(value => typeof value === 'string') : [];
    clean.authorCount = clean.authors.length;
    return clean;
  });
  const state = input.state || {};
  return { papers, state: {
    lastRefreshAt: text(state.lastRefreshAt) || null,
    arxivCollections: Array.isArray(state.arxivCollections) ? state.arxivCollections.map(collection => ({
      category: text(collection.category), status: text(collection.status), source: text(collection.source),
      count: Number.isFinite(collection.count) ? collection.count : 0,
      // Provider warnings can contain request URLs. Publish only fixed status text.
      warning: collection.warning ? '此分类的数据可能不完整，请以论文原始来源为准。' : ''
    })) : []
  }, config: { timezone: text(input.config?.timezone) || 'Asia/Shanghai' } };
}
