// Cloudflare Worker: forwards Jarvis requests to the Chimege API and adds CORS headers,
// because api.chimege.com does not allow calls from a web page directly.
// Deploy: dash.cloudflare.com -> Workers & Pages -> Create -> "Hello World" worker ->
// Edit code -> paste this file -> Deploy. Copy the *.workers.dev URL into Jarvis Settings.
const ALLOWED_ORIGIN = 'https://muugiimunkhtuvshin955-code.github.io';
const PATHS = ['/synthesize', '/transcribe', '/normalize-text'];
const FORWARD = ['token', 'content-type', 'voice-id', 'speed', 'pitch', 'sample-rate', 'punctuate'];

const cors = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': FORWARD.join(', '),
  'Access-Control-Max-Age': '86400',
};

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    const url = new URL(request.url);
    if (request.method !== 'POST' || !PATHS.includes(url.pathname))
      return new Response('Not found', { status: 404, headers: cors });
    const headers = new Headers();
    for (const h of FORWARD) { const v = request.headers.get(h); if (v) headers.set(h, v); }
    const res = await fetch('https://api.chimege.com/v1.2' + url.pathname, {
      method: 'POST', headers, body: await request.arrayBuffer(),
    });
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  },
};
