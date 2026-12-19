# Tu chi sei?

Party game da browser per 3-8 amici. Un'AI, il Mimo, impara durante la partita come scrive ognuno di voi e prova a sostituirvi: a ogni round compaiono due risposte con lo stesso nome e dovete capire qual è quella vera.

**Gioca:** https://lionaardd.github.io/Tu-chi-sei-/

Due modalità, scelte dall'host in lobby:

- **Casa** (predefinita): le risposte sono anonime e mescolate, il Mimo scrive per ultimo leggendo le vostre e si mette in mezzo. Votate quale voce non far entrare: si scopre solo chi è stato cacciato. Round 1 di prova, poi un ban a round. Chi è fuori non risponde più e scommette per i punti. Vincete se cacciate il Mimo; vince lui se in casa restano lui e 2 giocatori o se arriva all'ultimo round. Ogni tanto c'è un round evento in cui un giocatore scrive la domanda. A fine partita si scopre chi ha scritto cosa.
- **Sosia**: la modalità originale qui sotto.

Stato: **M3**, partita completa di 8 round con il Mimo AI. Più la partita va avanti, più risposte del bersaglio riceve il Mimo (Risveglio: solo il nome; Studio: le ultime 1-3 risposte; Sostituzione: tutte). Se il Worker non risponde, il clone pesca da una banca di frasi.

Calibrazione ("Fatti studiare"): risata, emoji, espressioni, gusti e 3 risposte libere. Il Mimo la riceve un pezzo alla volta: gusti dal round 3, stile dal 4, frasi libere dal 6.

241 domande (confessioni, piccanti, ipotetici assurdi, opinioni impopolari, sul gruppo, completa la frase).

Personaggi a busto personalizzabili (viso, pelle, occhi, naso, bocca, orecchie, capelli, vestiti), animati e con regia a luci tra le fasi. Musica e suoni generati dal browser (WebAudio), con tasto ♪ per spegnerli. Durante il voto il clone è identico al vero: si decide solo dalle risposte.

## Provare da soli

- **Bot di prova**: in lobby l'host tocca *+ Aggiungi bot di prova*. I bot rispondono con frasi della banca e votano a caso. Tu + 2 bot = partita completa.
- **Più schede**: aggiungi `?tab=1`, `?tab=2`… all'indirizzo e ogni scheda dello stesso browser conta come un giocatore diverso.
- **Tempi veloci**: `?fast=1` accorcia tutti i timer (utile per i test).

## Struttura

- `index.html`: tutto il gioco, HTML/CSS/JS senza build.
- Online: relay MQTT sui broker pubblici (stesso schema di PALLE!). Ogni giocatore pubblica il proprio stato; l'host farà da arbitro della partita.
- `worker/`: Cloudflare Worker del Mimo (Workers AI, `gemma-4-26b-a4b-it`). Lo chiama solo il telefono dell'host, una volta per round.

## Pubblicare il gioco (GitHub Pages)

Settings → Pages → Build and deployment → **Deploy from a branch**, branch `main`, cartella `/ (root)` → Save.

## Pubblicare il Mimo (Cloudflare)

### Automatico da GitHub (anche da telefono)

1. Cloudflare → My Profile → **API Tokens** → Create Token → template **Edit Cloudflare Workers**. Nei permessi aggiungi anche *Account → Workers AI → Edit*. Crea e copia il token.
2. Cloudflare → Workers & Pages: copia l'**Account ID** (colonna a destra). Se è la prima volta, scegli anche il sottodominio `workers.dev`.
3. GitHub → repo → Settings → Secrets and variables → Actions → New repository secret: `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`.
4. GitHub → Actions → *Deploy Mimo* → Run workflow. Nel riepilogo trovi l'indirizzo del Mimo (oggi `https://tu-chi-sei-mimo.nardog.workers.dev`, già impostato in `MIMO_URL` dentro `index.html`).

Ogni modifica a `worker/` viene poi pubblicata da sola.

### Manuale dal PC

```bash
cd worker
npm install
npx wrangler login      # apre il browser, accedi con l'account Cloudflare
npx wrangler deploy     # stampa l'indirizzo https://tu-chi-sei-mimo.<tuo-subdomain>.workers.dev
```

Prova:

```bash
curl -X POST https://tu-chi-sei-mimo.<tuo-subdomain>.workers.dev \
  -H "Origin: http://localhost" -H "Content-Type: application/json" \
  -d '{"name":"Marco","history":["la pizza con l ananas e un crimine","boh tipo dormire 3 giorni"],"question":"Cosa faresti con 1 milione di euro?"}'
```

Risposta attesa: `{"text":"...","source":"ai"}`. Con `"text":null` il gioco usa il fallback.

Sul piano Free di Cloudflare non ci sono costi: superati i 10.000 neurons al giorno il Worker risponde `source: "fallback"` fino al giorno dopo. Il Worker accetta richieste solo da `https://lionaardd.github.io` e da `localhost` (vedi `ALLOWED_ORIGINS` in `wrangler.toml`).

Test locale con AI finta: `cd worker && node test.mjs`.

## Test in locale

`?broker=ws://localhost:8888` nell'indirizzo sostituisce i broker pubblici con uno locale.
