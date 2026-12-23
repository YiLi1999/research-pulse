import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { sanitizeDashboard } from '../services/publicDashboard.js';

// One immutable public file per Vercel deployment. Never fetch caller URLs
// or load the local paper store, visitor preferences or AI configuration here.
let published;
function publishedSnapshot() {
  published ??= readFile(path.join(process.cwd(), 'public-data', 'dashboard.json'), 'utf8')
    .then(JSON.parse).then(sanitizeDashboard)
    .catch(error => { published = undefined; throw error; });
  return published;
}

const allowed = 'GET, HEAD, OPTIONS';
export function createAgentHandler(resource, loadSnapshot = publishedSnapshot) {
  return async (request, response) => {
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'no-store');
    if (request.method === 'OPTIONS') {
      response.setHeader('Access-Control-Allow-Methods', allowed);
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      return response.status(204).end();
    }
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.setHeader('Allow', allowed);
      return response.status(405).json({ error: 'Read-only endpoint. Use GET.' });
    }
    try {
      const params = new URL(request.url, 'http://localhost').searchParams;
      if (resource !== 'papers' && params.size) {
        return response.status(400).json({ error: 'This endpoint takes no parameters.' });
      }
      const { agentFields, agentStatus, queryAgentPapers } = await import('../services/agentPapers.js');
      if (resource === 'fields') return response.status(200).json(agentFields());
      const snapshot = await loadSnapshot(resource);
      const data = resource === 'status' ? agentStatus(snapshot) : queryAgentPapers(snapshot, params);
      return response.status(200).json(data);
    } catch (error) {
      if ([400, 409].includes(error.statusCode)) {
        return response.status(error.statusCode).json({ error: error.message });
      }
      return response.status(503).json({ error: 'Paper data temporarily unavailable.' });
    }
  };
}
