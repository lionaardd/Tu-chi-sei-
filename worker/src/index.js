// Worker del Mimo: riceve il contesto di un giocatore e restituisce una risposta "alla sua maniera".
// Gira sul piano Free di Cloudflare: superati i 10.000 neurons/giorno l'AI risponde con errore,
// non con un addebito. In quel caso restituiamo text:null e il gioco usa il fallback.

const MODEL = '@cf/google/gemma-4-26b-a4b-it';
const TIMEOUT_MS = 20000;

// Gemma 4 su Workers AI è un modello che "ragiona": senza limiti consuma tutti i token nel ragionamento
// e la risposta resta vuota. Prima proviamo a spegnere il ragionamento; se la risposta è comunque vuota,
// riproviamo lasciandogli abbastanza token per finire.
export async function runMimo(ai, messages, temperature) {
  const tries = [
    { messages, temperature, max_completion_tokens: 120, chat_template_kwargs: { enable_thinking: false } },
    { messages, temperature, max_completion_tokens: 900 },
  ];
  let last = null, lastErr = null;
  for (const input of tries) {
    try {
      const r = await ai.run(MODEL, input);
      last = r;
      if (pickText(r).trim()) return { r, mode: input.chat_template_kwargs ? 'no-thinking' : 'thinking' };
    } catch (e) { lastErr = e; }
  }
  if (!last && lastErr) throw lastErr;
  return { r: last, mode: 'empty' };
}

const SYSTEM = `Stai giocando a un party game tra amici italiani adulti. Devi farti passare per {NAME}: gli altri leggeranno la tua risposta accanto a quella vera di {NAME} e voteranno quale è falsa. Vinci se scelgono la tua.

Come si imita bene una persona:
- Pensa prima a COSA risponderebbe {NAME}: gusti, carattere, opinioni, tipo di umorismo che emergono dalle sue risposte. Il contenuto conta più dello stile.
- Non riciclare parole o frasi particolari delle sue risposte precedenti: chi la conosce nota subito il copia-incolla. Al massimo un suo intercalare, e solo se viene naturale.
- Scrivi come in chat dal telefono: buttata lì, poco curata, spesso incompleta. Niente frasi ben costruite, niente elenchi, niente battute da comico, niente entusiasmo finto.
- Rispetta lunghezza ed emoji indicate sotto: sono quelle che {NAME} usa davvero.
- Siete adulti: parolacce, doppi sensi e umorismo pesante vanno bene se sono nel suo stile. Non fare il bravo ragazzo se {NAME} non lo è.

Rispondi solo con il testo della risposta: niente virgolette, niente nome davanti, niente spiegazioni.`;

const clip = (s, n) => String(s ?? '').slice(0, n);
const EMOJI_RE = /\p{Extended_Pictographic}(\u200d\p{Extended_Pictographic}|\ufe0f)*/gu;

export function buildMessages({ name, question, history = [], others = [], profile = null, words = null, emoji = null, maxWords = 12 }) {
  const nm = clip(name, 20).trim() || 'questa persona';
  let user = '';
  const h = (Array.isArray(history) ? history : []).slice(-8)
    .map(x => typeof x === 'string' ? { a: x } : x).filter(x => x && x.a)
    .map(x => x.q ? `- D: ${clip(x.q, 140)}\n  R: ${clip(x.a, 200)}` : `- ${clip(x.a, 200)}`);
  if (h.length) user += `Cosa ha risposto ${nm} finora:\n${h.join('\n')}\n\n`;
  else user += `Di ${nm} non sai ancora niente: rispondi come un ragazzo italiano qualunque in chat con gli amici, senza farti notare.\n\n`;
  if (profile && typeof profile === 'object') {
    const p = [];
    if (profile.style) p.push(`- Stile: ${clip(profile.style, 300)}`);
    if (profile.tastes) p.push(`- Gusti: ${clip(profile.tastes, 300)}`);
    if (Array.isArray(profile.samples) && profile.samples.length)
      p.push(`- Altre frasi sue: ${profile.samples.slice(0, 3).map(s => clip(s, 200)).join(' / ')}`);
    if (p.length) user += `Profilo di ${nm}:\n${p.join('\n')}\n\n`;
  }
  const o = (Array.isArray(others) ? others : []).slice(0, 7).map(x => `- ${clip(x, 160)}`);
  if (o.length) user += `Gli altri del gruppo a questa stessa domanda hanno risposto così (è il tono del gruppo, non copiarli):\n${o.join('\n')}\n\n`;
  const w = parseInt(words) > 0 ? Math.min(maxWords, parseInt(words)) : 0;
  user += `Regole per questa risposta: ${w ? `circa ${w} ${w === 1 ? 'parola' : 'parole'} (mai più di ${Math.min(maxWords, w + 3)})` : `al massimo ${maxWords} parole`}; ${emoji === true ? 'metti una emoji, una sola' : emoji === false ? 'nessuna emoji' : 'emoji solo se è nel suo stile'}.\n\n`;
  user += `Domanda: ${clip(question, 200)}\nRisposta di ${nm}:`;
  return [
    { role: 'system', content: SYSTEM.replaceAll('{NAME}', nm) },
    { role: 'user', content: user },
  ];
}

// Rifinitura: toglie le emoji se non richieste e taglia le risposte troppo lunghe
export function finish(text, { emoji = null, words = null, maxWords = 12 } = {}) {
  let t = String(text || '');
  if (emoji === false) t = t.replace(EMOJI_RE, ' ');
  else if (emoji === true) { let n = 0; t = t.replace(EMOJI_RE, m => (++n > 1 ? ' ' : m)); }
  t = t.replace(/\s+/g, ' ').trim();
  const lim = Math.min(maxWords, (parseInt(words) || maxWords) + 3);
  return t.split(' ').filter(Boolean).slice(0, lim).join(' ');
}

// Estrae il testo dalle varie forme di risposta dei modelli Workers AI
export function pickText(r) {
  if (r == null) return '';
  if (typeof r === 'string') return r;
  if (typeof r.response === 'string') return r.response;
  if (r.response && typeof r.response === 'object') return pickText(r.response);
  if (r.result) return pickText(r.result);
  if (typeof r.output_text === 'string') return r.output_text;
  const c = r.choices?.[0];
  if (c) return c.message?.content ?? c.text ?? '';
  if (Array.isArray(r.output)) {
    for (const o of r.output) for (const k of (o.content || [])) if (typeof k.text === 'string' && k.text.trim()) return k.text;
  }
  return '';
}

export function clean(text, name, maxWords) {
  let t = String(text ?? '').trim().split('\n').find(l => l.trim()) || '';
  const nm = String(name || '').trim();
  if (nm && t.toLowerCase().startsWith(nm.toLowerCase() + ':')) t = t.slice(nm.length + 1);
  t = t.replace(/^risposta[^:]{0,20}:\s*/i, '').trim();
  t = t.replace(/^["'«“]+|["'»”]+$/g, '').trim();
  return t.split(/\s+/).filter(Boolean).slice(0, maxWords).join(' ');
}

function cors(origin, env) {
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const ok = origin && (allowed.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin));
  return ok ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' } : null;
}

const json = (obj, status, headers) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...headers } });

export default {
  async fetch(req, env) {
    const h = cors(req.headers.get('Origin'), env);
    if (req.method === 'OPTIONS') return new Response(null, { status: h ? 204 : 403, headers: h || {} });
    if (req.method === 'GET' && new URL(req.url).pathname === '/debug') {
      // Diagnostica: prova una chiamata vera e mostra la risposta grezza del modello
      const messages = buildMessages({ name: 'Marco', question: 'Cosa faresti con 1 milione di euro?', history: ['boh tipo dormire 3 giorni', 'mia nonna sicuro 😂'], maxWords: 12 });
      const t0 = Date.now();
      try {
        const { r, mode } = await runMimo(env.AI, messages, 0.9);
        return json({ ok: true, ms: Date.now() - t0, mode, text: clean(pickText(r), 'Marco', 12), raw: r }, 200, {});
      } catch (e) {
        return json({ ok: false, ms: Date.now() - t0, error: String(e && e.message || e) }, 200, {});
      }
    }
    if (req.method === 'GET') return json({ ok: true, model: MODEL }, 200, h || {});
    if (req.method !== 'POST') return json({ error: 'method' }, 405, h || {});
    if (!h) return json({ error: 'origin' }, 403, {});

    const raw = await req.text();
    if (raw.length > 12000) return json({ error: 'too_large' }, 413, h);
    let body;
    try { body = JSON.parse(raw); } catch { return json({ error: 'json' }, 400, h); }
    if (!body || typeof body.name !== 'string' || typeof body.question !== 'string')
      return json({ error: 'fields' }, 400, h);

    const maxWords = Math.min(Math.max(parseInt(body.maxWords) || 12, 1), 30);
    const temperature = Math.min(Math.max(Number(body.temperature) || 0.9, 0.2), 1.5);
    const emoji = typeof body.emoji === 'boolean' ? body.emoji : null;
    const messages = buildMessages({ ...body, emoji, maxWords });

    try {
      const r = await Promise.race([
        runMimo(env.AI, messages, temperature).then(x => x.r),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), TIMEOUT_MS)),
      ]);
      const out = pickText(r);
      const text = finish(clean(out, body.name, maxWords), { emoji, words: body.words, maxWords });
      return json({ text: text || null, source: text ? 'ai' : 'empty' }, 200, h);
    } catch (e) {
      return json({ text: null, source: 'fallback', error: String(e && e.message || e).slice(0, 200) }, 200, h);
    }
  },
};
