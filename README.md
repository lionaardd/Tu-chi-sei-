# Tu chi sei?

Party game da browser per 3-8 amici. Un'AI, il Mimo, impara durante la partita come scrive ognuno di voi e prova a sostituirvi: a ogni round compaiono due risposte con lo stesso nome e dovete capire qual è quella vera.

**Gioca:** https://lionaardd.github.io/Tu-chi-sei-/

Stato: **M2**, partita completa di 8 round con un clone "stupido" che pesca frasi da una banca (il Mimo AI arriva in M3).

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
