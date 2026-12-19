// Worker del Mimo: riceve il contesto di un giocatore e restituisce una risposta "alla sua maniera".
// Gira sul piano Free di Cloudflare: superati i 10.000 neurons/giorno l'AI risponde con errore,
// non con un addebito. In quel caso restituiamo text:null e il gioco usa il fallback.

const DEFAULT_MODEL = '@cf/google/gemma-4-26b-a4b-it';
let MODEL = DEFAULT_MODEL; // si cambia da wrangler.toml (vars.MODEL)
// modelli da confrontare con /compare (tutti usabili sul piano Free)
export const CANDIDATES = ['@cf/google/gemma-4-26b-a4b-it', '@cf/mistralai/mistral-small-3.1-24b-instruct', '@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/moonshotai/kimi-k2.5', '@cf/aisingapore/gemma-sea-lion-v4-27b-it', '@cf/qwen/qwen3-30b-a3b-fp8'];
const TIMEOUT_MS = 20000;

// Gemma 4 su Workers AI è un modello che "ragiona": senza limiti consuma tutti i token nel ragionamento
// e la risposta resta vuota. Prima proviamo a spegnere il ragionamento; se la risposta è comunque vuota,
// riproviamo lasciandogli abbastanza token per finire.
export async function runMimo(ai, messages, temperature, model = MODEL) {
  const tries = [
    { messages, temperature, max_completion_tokens: 120, chat_template_kwargs: { enable_thinking: false } },
    { messages, temperature, max_completion_tokens: 900 },
  ];
  let last = null, lastErr = null;
  for (const input of tries) {
    try {
      const r = await ai.run(model, input);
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
- La risposta deve avere senso come risposta alla domanda e sembrare scritta da un umano vero: niente frasi strane, giochi di parole forzati o parole buttate lì a caso.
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

// Modalità Casa: il Mimo è infiltrato in un gruppo e le risposte sono anonime.
// Non imita nessuno in particolare: deve sembrare "uno di loro" in questo round.
const SYSTEM_CASA = `Stai giocando a un party game tra amici italiani adulti. Le risposte di tutti compaiono anonime e mescolate, e il gruppo vota quale risposta è dell'impostore. L'impostore sei tu: devi scrivere una risposta che sembri di uno di loro e non farti scoprire.

Come ci si mimetizza:
- Guarda le risposte degli altri a questa domanda: la tua deve stare in mezzo a loro, non sopra né sotto. Stesso registro, stessa voglia (o poca voglia) di rispondere, stesso tipo di umorismo.
- Di base dai una risposta tua: credibile per questo gruppo, ma con un'idea tua. Non devi copiare gli altri, devi solo sembrare uno di loro.
- Eccezione: se quasi tutti hanno dato la stessa risposta (lo stesso nome, la stessa scelta), vuol dire che nel gruppo è "la risposta ovvia". Lì rispondere diverso ti fa scoprire: dai la stessa risposta anche tu, ma con parole tue (es. se quasi tutti scrivono "pippo", tu "sempre pippo").
- La tua risposta non può mai essere identica parola per parola a un'altra.
- Usa quello che sai del gruppo (gusti, carattere, cose dette nei round precedenti) per dire cose che uno di loro direbbe davvero.
- Scrivi come in chat dal telefono: buttata lì, poco curata. Niente frasi ben costruite, niente battute da comico, niente entusiasmo finto, niente frasi strane o parole a caso.
- Rispetta lunghezza ed emoji indicate sotto.
- Siete adulti: parolacce, doppi sensi e umorismo pesante vanno bene se il gruppo scrive così.

Rispondi solo con il testo della risposta: niente virgolette, niente spiegazioni.`;

export const normKey = t => String(t || '').toLowerCase().replace(EMOJI_RE, '').replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();

// Parola su cui converge almeno il 60% delle risposte (min. 2): es. un nome che citano quasi tutti
const STOP = new Set(['il','lo','la','i','gli','le','un','una','uno','di','a','da','in','con','su','per','tra','fra','e','o','ma','che','non','mi','ti','si','ci','è','sono','del','della','al','alla','tutto','tipo','boh','cazzo','quel','quella','quello','ne','so','sì','si','no']);
export function consensus(others) {
  const list = (Array.isArray(others) ? others : []).filter(Boolean);
  if (list.length < 2) return null;
  const cnt = {};
  for (const a of list) for (const w of new Set(normKey(a).split(' ').filter(w => w.length > 2 && !STOP.has(w)))) cnt[w] = (cnt[w] || 0) + 1;
  const best = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
  return best && best[1] >= 2 && best[1] / list.length >= 0.6 ? best[0] : null;
}

export function buildCasaMessages({ question, history = [], others = [], group = null, words = null, emoji = null, maxWords = 12 }) {
  let user = '';
  if (group && typeof group === 'object') {
    const g = [];
    if (group.tastes) g.push(`- Gusti più comuni: ${clip(group.tastes, 300)}`);
    if (group.style) g.push(`- Come scrivono: ${clip(group.style, 300)}`);
    if (Array.isArray(group.samples) && group.samples.length) g.push(`- Frasi loro, solo per capire il tono (non citarle): ${group.samples.slice(0, 6).map(x => clip(x, 140)).join(' / ')}`);
    if (g.length) user += `Cosa sai del gruppo (in forma anonima):\n${g.join('\n')}\n\n`;
  }
  const h = (Array.isArray(history) ? history : []).slice(-24).filter(x => x && x.a).map(x => `- D: ${clip(x.q, 120)} → ${clip(x.a, 160)}`);
  if (h.length) user += `Risposte anonime del gruppo nei round precedenti:\n${h.join('\n')}\n\n`;
  const o = (Array.isArray(others) ? others : []).slice(0, 8).map(x => `- ${clip(x, 160)}`);
  if (o.length) user += `Le risposte degli altri a QUESTA domanda (la tua finirà in mezzo a queste):\n${o.join('\n')}\n\n`;
  const cons = consensus(others);
  user += cons ? `Nota: quasi tutti hanno risposto "${cons}". Qui conviene stare con il gruppo.\n\n` : (o.length ? `Nota: le risposte sono diverse tra loro, quindi dai una risposta tua.\n\n` : '');
  const w = parseInt(words) > 0 ? Math.min(maxWords, parseInt(words)) : 0;
  user += `Regole: ${w ? `circa ${w} ${w === 1 ? 'parola' : 'parole'} (mai più di ${Math.min(maxWords, w + 3)})` : `al massimo ${maxWords} parole`}; ${emoji === true ? 'metti una emoji, una sola' : emoji === false ? 'nessuna emoji' : 'emoji solo se il gruppo le usa'}.\n\n`;
  user += `Domanda: ${clip(question, 200)}\nLa tua risposta:`;
  return [{ role: 'system', content: SYSTEM_CASA }, { role: 'user', content: user }];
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
    if (env.MODEL) MODEL = env.MODEL;
    if (req.method === 'GET' && new URL(req.url).pathname === '/prova') {
      // Prova da telefono: /prova?q=domanda&a=risposta1|risposta2|risposta3 (più coppie: q2,a2…)
      const sp = new URL(req.url).searchParams;
      const tests = [];
      for (const k of ['', '2', '3']) { const q = sp.get('q' + k); if (q) tests.push({ q, others: (sp.get('a' + k) || '').split('|').map(x => x.trim()).filter(Boolean) }); }
      if (!tests.length) tests.push({ q: 'Chi è il più scemo?', others: ['quel babbo di Pippo', 'pippo', 'leo <3'] }, { q: 'Cosa farai domani?', others: ['dormo', 'gta tutto il giorno', 'che cazzo ne so'] });
      const models = sp.get('m') ? [sp.get('m')] : ['@cf/aisingapore/gemma-sea-lion-v4-27b-it', '@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/moonshotai/kimi-k2.5', '@cf/mistralai/mistral-small-3.1-24b-instruct'];
      const tries = Math.min(3, parseInt(sp.get('n')) || 2);
      const e = x => String(x ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
      const blocks = await Promise.all(tests.map(async t => {
        const words = Math.round(t.others.reduce((n, o) => n + o.split(/\s+/).length, 0) / Math.max(1, t.others.length)) || 3;
        const res = await Promise.all(models.map(async m => {
          const outs = await Promise.all(Array.from({ length: tries }, async () => {
            const t0 = Date.now();
            try {
              const msgs = buildCasaMessages({ question: t.q, others: t.others, words, emoji: false, maxWords: 12 });
              const { r } = await runMimo(env.AI, msgs, 0.8, m);
              const txt = finish(clean(pickText(r), 'uno di voi', 12), { emoji: false, words, maxWords: 12 });
              const dup = t.others.some(o => normKey(o) === normKey(txt));
              return `<b>${e(txt) || '(vuoto)'}</b>${dup ? ' <small style="color:#c8372d">identica!</small>' : ''} <small>${Date.now() - t0} ms${r?.usage?.neurons ? ' · ' + r.usage.neurons.toFixed(1) + ' n' : ''}</small>`;
            } catch (err) { return `<small>errore: ${e(String(err && err.message || err).slice(0, 100))}</small>`; }
          }));
          return `<h3>${e(m.split('/').pop())}</h3>${outs.map(o => `<p>${o}</p>`).join('')}`;
        }));
        return `<h2>${e(t.q)}</h2><p class="q">Gli altri: ${t.others.map(o => '"' + e(o) + '"').join(', ')}</p>${res.join('')}`;
      }));
      const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Prova Mimo</title><style>body{font-family:system-ui;background:#111;color:#eee;padding:14px;font-size:15px}h2{font-size:18px;margin:22px 0 4px}h3{margin:12px 0 2px;font-size:13px;color:#d9b8a0}p{margin:3px 0}small{color:#888}.q{color:#888;font-size:13px}</style><h1 style="font-size:20px">Prova Mimo (modalità Casa)</h1>${blocks.join('')}`;
      return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    if (req.method === 'GET' && new URL(req.url).pathname === '/compare') {
      // Confronto modelli: stessi due scenari realistici su tutti i candidati, per scegliere ad occhio
      const hist = [
        { q: 'La tua scusa preferita per non uscire?', a: 'raga stasera nn ce la faccio sto morto' },
        { q: 'Cosa compri in autogrill alle 2 di notte?', a: 'camogli e redbull classico' },
        { q: 'Un red flag che ti fa scappare subito', a: 'chi non saluta il cameriere' },
        { q: 'Il tuo piano se arrivano gli zombie?', a: 'mi chiudo in palestra tanto nn ci va nessuno' },
        { q: 'Cosa diresti a te stesso di 15 anni?', a: 'smettila col gel fra' },
      ];
      const sc = [
        { name: 'Pepsi', question: 'Il film che hai visto troppe volte?', history: hist, others: ['shrek 2 senza vergogna', 'il re leone', 'interstellar'], words: 4, emoji: false },
        { name: 'Pepsi', question: 'Il posto più strano dove hai baciato qualcuno', history: hist, others: ['in ascensore', 'al cimitero non chiedete', 'ikea reparto letti'], words: 5, emoji: false },
      ];
      const only = new URL(req.url).searchParams.get('m');
      const models = only ? [only] : CANDIDATES;
      const rows = await Promise.all(models.map(async m => {
        const out = await Promise.all(sc.map(async x => {
          const t0 = Date.now();
          try {
            const { r } = await runMimo(env.AI, buildMessages({ ...x, maxWords: 12 }), 0.8, m);
            return { t: finish(clean(pickText(r), x.name, 12), { emoji: x.emoji, words: x.words, maxWords: 12 }), ms: Date.now() - t0, n: r?.usage?.neurons };
          } catch (e) { return { t: 'ERRORE: ' + String(e && e.message || e).slice(0, 120), ms: Date.now() - t0 }; }
        }));
        return { m, out };
      }));
      const e = s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
      const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Confronto Mimo</title>
<style>body{font-family:system-ui;background:#111;color:#eee;padding:14px;font-size:15px}h3{margin:18px 0 6px;font-size:14px;color:#d9b8a0}p{margin:4px 0}small{color:#888}.q{color:#888;font-size:13px}</style>
<h2>Confronto Mimo</h2><p class="q">Pepsi ha risposto finora: ${hist.map(h => '"' + e(h.a) + '"').join(', ')}</p>
${rows.map(r => `<h3>${e(r.m.replace('@cf/', ''))}</h3>${r.out.map((o, i) => `<p><span class="q">${e(sc[i].question)}</span><br><b>${e(o.t) || '(vuoto)'}</b> <small>${o.ms} ms${o.n ? ' · ' + o.n.toFixed(1) + ' neurons' : ''}</small></p>`).join('')}`).join('')}`;
      return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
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
    if (body && body.mode === 'casa' && typeof body.name !== 'string') body.name = 'uno di voi';
    if (!body || typeof body.name !== 'string' || typeof body.question !== 'string')
      return json({ error: 'fields' }, 400, h);

    const maxWords = Math.min(Math.max(parseInt(body.maxWords) || 12, 1), 30);
    const temperature = Math.min(Math.max(Number(body.temperature) || 0.9, 0.2), 1.5);
    const emoji = typeof body.emoji === 'boolean' ? body.emoji : null;
    const messages = body.mode === 'casa' ? buildCasaMessages({ ...body, emoji, maxWords }) : buildMessages({ ...body, emoji, maxWords });

    try {
      const r = await Promise.race([
        runMimo(env.AI, messages, temperature, CANDIDATES.includes(body.model) ? body.model : MODEL).then(x => x.r),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), TIMEOUT_MS)),
      ]);
      let text = finish(clean(pickText(r), body.name, maxWords), { emoji, words: body.words, maxWords });
      // regola: mai una risposta identica a quella di un altro. Se succede, un secondo tentativo.
      const same = t => (Array.isArray(body.others) ? body.others : []).some(o => normKey(o) === normKey(t));
      if (text && same(text)) {
        const m2 = messages.slice();
        m2[1] = { role: 'user', content: messages[1].content + `\n\n(Attenzione: "${text}" è identica a una risposta già data. Stessa idea va bene, ma cambia le parole.)` };
        try {
          const r2 = await runMimo(env.AI, m2, temperature, CANDIDATES.includes(body.model) ? body.model : MODEL);
          const t2 = finish(clean(pickText(r2.r), body.name, maxWords), { emoji, words: body.words, maxWords });
          if (t2 && !same(t2)) text = t2;
        } catch {}
      }
      return json({ text: text || null, source: text ? 'ai' : 'empty' }, 200, h);
    } catch (e) {
      return json({ text: null, source: 'fallback', error: String(e && e.message || e).slice(0, 200) }, 200, h);
    }
  },
};
