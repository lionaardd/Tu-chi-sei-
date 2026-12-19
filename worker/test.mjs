// Test locale del Worker con un'AI finta: node test.mjs
import worker, { clean, buildMessages, buildCasaMessages, finish } from './src/index.js';
import assert from 'node:assert/strict';

const env = (fn) => ({ ALLOWED_ORIGINS: 'https://lionaardd.github.io', AI: { run: fn } });
const post = (body, origin = 'https://lionaardd.github.io') =>
  new Request('https://x.workers.dev', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const base = { name: 'Marco', question: 'Cosa faresti con 1 milione?', history: ['boh tipo dormire 3 giorni', 'mia nonna sicuro 😂'] };

// pulizia output
assert.equal(clean('Marco: "boh tipo una vespa rossa 😂"', 'Marco', 12), 'boh tipo una vespa rossa 😂');
assert.equal(clean('Risposta di Marco: ciao', 'Marco', 12), 'ciao');
assert.equal(clean('uno due tre quattro', 'X', 2), 'uno due');
assert.equal(clean('\n\nprima riga\nseconda', 'X', 12), 'prima riga');

// prompt
const m = buildMessages({ ...base, profile: { style: 'niente maiuscole', samples: ['ciao raga'] }, maxWords: 8 });
assert.match(m[1].content, /al massimo 8 parole/);
assert.match(m[1].content, /Profilo di Marco/);
assert.match(m[1].content, /- boh tipo dormire 3 giorni/);
assert.match(m[0].content, /farti passare per Marco/);
const m2 = buildMessages({ name: 'Ada', question: 'Q?', history: [{ q: 'Pizza?', a: 'si cazzo' }], others: ['boh', 'mare'], words: 4, emoji: false });
assert.match(m2[1].content, /D: Pizza\?\n  R: si cazzo/);
assert.match(m2[1].content, /circa 4 parole \(mai più di 7\); nessuna emoji/);
assert.match(m2[1].content, /tono del gruppo/);
assert.match(buildMessages({ name: 'Ada', question: 'Q' })[1].content, /non sai ancora niente/);
assert.equal(finish('ciao bello 😂🔥', { emoji: false }), 'ciao bello');
assert.equal(finish('ciao 😂 bello 🔥', { emoji: true }), 'ciao 😂 bello');
assert.equal(finish('a b c d e f g h i', { words: 3 }), 'a b c d e f');

// risposta AI ok
let seen;
let r = await worker.fetch(post(base), env(async (model, input) => { seen = { model, input }; return { response: 'Marco: comprerei tipo un divano gigante 😂' }; }));
let j = await r.json();
assert.equal(r.status, 200);
assert.equal(j.text, 'comprerei tipo un divano gigante 😂');
assert.equal(j.source, 'ai');
assert.equal(seen.model, '@cf/google/gemma-4-26b-a4b-it');
assert.equal(r.headers.get('Access-Control-Allow-Origin'), 'https://lionaardd.github.io');

// formato stile OpenAI
r = await worker.fetch(post(base), env(async () => ({ choices: [{ message: { content: 'boh' } }] })));
assert.equal((await r.json()).text, 'boh');

// errore AI (429 / quota) -> fallback
r = await worker.fetch(post(base), env(async () => { throw new Error('4006: daily free allocation exceeded'); }));
j = await r.json();
assert.equal(j.text, null);
assert.equal(j.source, 'fallback');

// origine non autorizzata
r = await worker.fetch(post(base, 'https://evil.example'), env(async () => ({ response: 'x' })));
assert.equal(r.status, 403);

// localhost ammesso
r = await worker.fetch(post(base, 'http://localhost:8765'), env(async () => ({ response: 'ok' })));
assert.equal(r.status, 200);

// campi mancanti
r = await worker.fetch(post({ name: 'x' }), env(async () => ({ response: 'x' })));
assert.equal(r.status, 400);

// altre forme di risposta
for (const shape of [{ response: { response: 'ciao' } }, { result: { response: 'ciao' } }, { output_text: 'ciao' }, { choices: [{ text: 'ciao' }] }, { output: [{ content: [{ type: 'output_text', text: 'ciao' }] }] }]) {
  r = await worker.fetch(post(base), env(async () => shape));
  assert.equal((await r.json()).text, 'ciao', JSON.stringify(shape));
}
// ragionamento che consuma tutto: primo tentativo vuoto, secondo con testo
let calls = 0;
r = await worker.fetch(post(base), env(async (m, input) => { calls++; return input.chat_template_kwargs ? { choices: [{ message: { content: '', reasoning_content: 'pensa...' } }] } : { choices: [{ message: { content: 'boh tipo una vespa' } }] }; }));
assert.equal((await r.json()).text, 'boh tipo una vespa'); assert.equal(calls, 2);
// parametro non supportato: il primo tentativo lancia, il secondo risponde
r = await worker.fetch(post(base), env(async (m, input) => { if (input.chat_template_kwargs) throw new Error('bad param'); return { response: 'ok vado' }; }));
assert.equal((await r.json()).text, 'ok vado');
// modalità casa
const mc = buildCasaMessages({ question: 'Q?', others: ['boh', 'mare'], history: [{ q: 'A?', a: 'si' }], group: { tastes: 'mare, cane', samples: ['ciao'] }, words: 3, emoji: false });
assert.match(mc[0].content, /impostore sei tu/);
assert.match(mc[1].content, /QUESTA domanda/); assert.match(mc[1].content, /Gusti più comuni: mare, cane/); assert.match(mc[1].content, /D: A\? → si/);
seen = null;
r = await worker.fetch(post({ mode: 'casa', question: 'Q?', others: ['boh'] }), env(async (mm, input) => { seen = input; return { response: 'boh dipende' }; }));
assert.equal((await r.json()).text, 'boh dipende'); assert.match(seen.messages[0].content, /impostore/);
// risposta identica a un'altra -> secondo tentativo
let k = 0;
r = await worker.fetch(post({ mode: 'casa', question: 'Chi è il più scemo?', others: ['pippo', 'Pippo!', 'leo'] }), env(async () => ({ response: ++k === 1 ? 'pippo' : 'sempre pippo' })));
assert.equal((await r.json()).text, 'sempre pippo');
import('./src/index.js');
const { consensus } = await import('./src/index.js');
assert.equal(consensus(['quel babbo di Pippo', 'pippo', 'leo <3']), 'pippo');
assert.equal(consensus(['dormo', 'gta tutto il giorno', 'che cazzo ne so']), null);
assert.match(buildCasaMessages({ question: 'q', others: ['pippo', 'Pippo!', 'leo'] })[1].content, /quasi tutti hanno risposto "pippo"/);
assert.match(buildCasaMessages({ question: 'q', others: ['dormo', 'gta'] })[1].content, /risposta tua/);
console.log('Worker: tutti i test passati');
