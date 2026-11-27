// Small relay between the Sketch Guess page and the Anthropic API.
// The key stays on the server: set ANTHROPIC_API_KEY in the Vercel project's environment variables.
const FULL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const QUICK = process.env.CLAUDE_QUICK_MODEL || 'claude-haiku-5-5';

module.exports = async (req, res) => {
  const key = process.env.ANTHROPIC_API_KEY;
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') return res.status(200).json({ ok: !!key });
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!key) return res.status(503).json({ error: 'not_configured' });

  // Only the page served from this same site may call the relay.
  let same = false;
  try { same = new URL(req.headers.origin || '').host === req.headers.host; } catch (e) {}
  if (!same) return res.status(403).json({ error: 'forbidden' });

  let b = req.body;
  try { if (typeof b === 'string') b = JSON.parse(b); } catch (e) { b = null; }
  const prompt = b && typeof b.prompt === 'string' ? b.prompt : '';
  const image = b && typeof b.image === 'string' ? b.image : '';
  if (!prompt || prompt.length > 30000) return res.status(400).json({ error: 'prompt' });
  if (image && (image.length > 600000 || !/^[A-Za-z0-9+/=]+$/.test(image))) return res.status(400).json({ error: 'image' });

  const quick = b.quick === true;
  const content = [];
  if (image) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: image } });
  content.push({ type: 'text', text: prompt + '\n\nYour reply is parsed by a program. Output the JSON only, with no code fence and no commentary.' });

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: quick ? QUICK : FULL, max_tokens: quick ? 300 : 12000, messages: [{ role: 'user', content }] })
    });
    if (r.status === 429 || r.status === 529) return res.status(429).json({ error: 'busy' });
    if (!r.ok) return res.status(502).json({ error: 'upstream', status: r.status });
    const d = await r.json();
    const text = (d.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
    return res.status(200).json({ text, truncated: d.stop_reason === 'max_tokens' });
  } catch (e) {
    return res.status(502).json({ error: 'upstream' });
  }
};
