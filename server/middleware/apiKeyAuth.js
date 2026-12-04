
function parseKeys() {
  const raw = process.env.DELIVERY_API_KEYS || process.env.DELIVERY_API_KEY || '';
  const map = new Map();
  raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .forEach((entry) => {
      const idx = entry.indexOf(':');
      if (idx > 0) {
        map.set(entry.slice(idx + 1), entry.slice(0, idx));
      } else {
        map.set(entry, 'default');
      }
    });
  return map;
}

export const apiKeyAuth = (req, res, next) => {
  const keys = parseKeys();
  if (keys.size === 0) {
    return res.status(503).json({ success: false, message: 'External delivery API is not configured' });
  }

  const headerKey = req.headers['x-api-key'];
  const bearer = (req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  const provided = headerKey || (bearer && bearer[1]) || '';

  if (!provided || !keys.has(provided)) {
    return res.status(401).json({ success: false, message: 'Invalid or missing API key' });
  }

  req.apiClient = keys.get(provided);
  next();
};

export function isReportingApiClient(req, env = process.env) {
  return typeof req.apiClient === 'string'
    && (env.MATTER_REPORTING_API_CLIENTS || '').split(',').map(label => label.trim()).filter(Boolean).includes(req.apiClient);
}
