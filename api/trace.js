const axios = require('axios');

const USER_AGENTS = {
  desktop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.6367.82 Mobile Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  bot: 'Googlebot/2.1 (+http://www.google.com/bot.html)'
};

const STATUS_TEXTS = {
  200: 'OK', 301: 'Moved Permanently', 302: 'Found',
  303: 'See Other', 307: 'Temporary Redirect', 308: 'Permanent Redirect',
  400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden',
  404: 'Not Found', 500: 'Internal Server Error', 503: 'Service Unavailable'
};

export default async function handler(req, res) {
  // Allow CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { url, device = 'desktop', maxHops = 15 } = req.body;

  if (!url) return res.status(400).json({ error: 'URL is required' });

  const userAgent = USER_AGENTS[device] || USER_AGENTS.desktop;
  const hops = [];
  let currentUrl = url;
  const seen = new Set();
  const startTime = Date.now();

  for (let i = 0; i < maxHops; i++) {
    if (seen.has(currentUrl)) {
      hops.push({ url: currentUrl, status: 0, statusText: 'Loop detected', duration: 0, isLoop: true });
      break;
    }
    seen.add(currentUrl);

    const hopStart = Date.now();

    try {
      const response = await axios({
        method: 'GET',
        url: currentUrl,
        maxRedirects: 0,
        validateStatus: () => true,
        timeout: 10000,
        headers: {
          'User-Agent': userAgent,
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.5',
          'Accept-Encoding': 'gzip, deflate, br',
          'Connection': 'keep-alive',
        }
      });

      const duration = Date.now() - hopStart;
      const status = response.status;
      const isRedirect = [301, 302, 303, 307, 308].includes(status);
      const location = response.headers['location'] || null;

      hops.push({
        url: currentUrl,
        status,
        statusText: STATUS_TEXTS[status] || `HTTP ${status}`,
        duration,
        isRedirect,
        nextUrl: isRedirect ? location : null,
        headers: {
          'content-type': response.headers['content-type'] || null,
          'server': response.headers['server'] || null,
          'location': location,
        }
      });

      if (!isRedirect) break;
      if (!location) break;

      try {
        currentUrl = new URL(location, currentUrl).href;
      } catch (e) {
        hops.push({ url: location, status: 0, statusText: 'Invalid redirect URL', duration: 0, isError: true });
        break;
      }

    } catch (err) {
      const duration = Date.now() - hopStart;
      let statusText = 'Network error';
      if (err.code === 'ECONNABORTED') statusText = 'Request timed out';
      else if (err.code === 'ENOTFOUND') statusText = 'Domain not found';
      else if (err.code === 'ECONNREFUSED') statusText = 'Connection refused';
      else if (err.message) statusText = err.message;

      hops.push({ url: currentUrl, status: 0, statusText, duration, isError: true });
      break;
    }
  }

  return res.json({
    hops,
    totalTime: Date.now() - startTime,
    totalHops: hops.length,
    finalUrl: hops[hops.length - 1]?.url || url,
    finalStatus: hops[hops.length - 1]?.status || 0,
  });
}