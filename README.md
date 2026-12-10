# Slimme Video-Schouw (MVP)

Mobiele web-app voor hoveniersbedrijven waarmee klanten in ca. 60 seconden (zonder app te installeren) een begeleide video- en fotoschouw door de tuin doen op Cloudflare.

## Architectuur
- **Cloudflare Workers + Static Assets** (`src/worker/index.ts`, Hono API + Preact frontend)
- **Cloudflare D1** (`migrations/0001_init.sql`) voor schouw-sessies en checkpoints
- **Cloudflare R2** (`MEDIA_BUCKET`) voor goedgekeurde foto's en korte overzichtsclips
- **Cloudflare AI Gateway** (`src/worker/ai.ts`) met configureerbaar vision-model in `wrangler.jsonc`

## Lokaal starten
1. Maak lokaal een D1-migratie aan en start de dev-omgeving:
   ```bash
   npm run db:migrate:local
   npm run dev:worker
   ```
2. Open `http://127.0.0.1:8787` (standaard pincode lokaal: `1234`, tenzij `ADMIN_PIN` in `.dev.vars` of als secret is gezet).

## Productie-setup op Cloudflare
1. Maak D1 database en R2 bucket aan:
   ```bash
   npx wrangler d1 create schouw-db
   npx wrangler r2 bucket create schouw-media
   ```
   Vul het verkregen `database_id` in `wrangler.jsonc` in en draai:
   ```bash
   npm run db:migrate:remote
   ```
2. Stel de hoveniers-pincode in als secret:
   ```bash
   npx wrangler secret put ADMIN_PIN
   ```
3. (Optioneel) Extern vision-model via AI Gateway `/compat` gebruiken (zoals Gemini Flash of GPT):
   - Pas `AI_MODEL` aan in `wrangler.jsonc`
   - Zet `AI_GATEWAY_COMPAT_URL` en `AI_GATEWAY_TOKEN` (of `AI_PROVIDER_API_KEY`) als Worker secret
4. Deploy:
   ```bash
   npm run deploy
   ```
