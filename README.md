# contact-bot

Backend for the contact form of [fercbrt.es](https://fercbrt.es). A Cloudflare Worker receives the form, filters spam, rate-limits
each IP and delivers the message to me on Telegram. The same Telegram bot is the admin interface.

- **Runtime:** Cloudflare Workers (TypeScript) + D1 (SQLite)
- **Notifications and admin:** Telegram Bot API in webhook mode (nothing runs 24/7)
- **Anti-spam:** honeypot field, Cloudflare Turnstile, per-IP and global rate limits, IP blocking
- **Privacy:** IPs stored only as HMAC-SHA256 hashes; form content is never stored

## How it works

```mermaid
flowchart LR
    U[Visitor on fercbrt.es] -- POST /contact --> W[Worker]
    W -- siteverify --> T[Cloudflare Turnstile]
    W -- hash IP, check block and limits --> D[(D1)]
    W -- sendMessage --> TG[Telegram Bot API]
    TG --> M[My Telegram chat]
    M -- /stats /blocked /unblock --> TG
    TG -- POST /telegram webhook --> W
    C[Cron 03:00 UTC] -- delete rows older than 30 days --> D
```

`POST /contact` runs these checks in order; the first one that fails decides the response:

```mermaid
flowchart TD
    A[Request] --> B{POST + JSON + valid fields?}
    B -- no --> E400[400 invalid]
    B -- yes --> H{Honeypot filled?}
    H -- yes --> S200[200 ok, nothing sent]
    H -- no --> T{Turnstile token valid?}
    T -- no --> EC[400 captcha_failed]
    T -- yes --> K{IP blocked?}
    K -- yes --> E403[403 blocked]
    K -- no --> L{Limits}
    L -- monthly limit reached --> BL[Block IP, 403 blocked]
    L -- other limit reached --> E429[429 rate_limited]
    L -- ok --> TG{Telegram delivers?}
    TG -- no --> E502[502 delivery_failed]
    TG -- yes --> R[Record submission, 200 ok]
```

## API

### `POST /contact`

Body (JSON, `Content-Type: application/json` is required):

| field            | rules                                                 |
| ---------------- | ----------------------------------------------------- |
| `name`           | 1–100 characters (trimmed)                            |
| `email`          | up to 254 characters, `x@y.z` shape                   |
| `message`        | 5–3000 characters (trimmed)                           |
| `turnstileToken` | token from the Turnstile widget                       |
| `website`        | honeypot: hidden in the form, must be empty or absent |

| status | body                                      | meaning                                  |
| ------ | ----------------------------------------- | ---------------------------------------- |
| 200    | `{ ok: true }`                            | delivered (or honeypot filled, silently) |
| 400    | `{ ok: false, error: 'invalid' }`         | server-side validation failed            |
| 400    | `{ ok: false, error: 'captcha_failed' }`  | missing or rejected Turnstile token      |
| 403    | `{ ok: false, error: 'blocked' }`         | IP blocked                               |
| 429    | `{ ok: false, error: 'rate_limited' }`    | a limit was reached                      |
| 502    | `{ ok: false, error: 'delivery_failed' }` | Telegram did not accept the message      |

CORS allows only `ALLOWED_ORIGIN` (the portfolio). Every `/contact` response carries the header, errors included.

### `POST /telegram`

Telegram webhook. Requests without the right `X-Telegram-Bot-Api-Secret-Token` get `401`. Only messages from `TELEGRAM_CHAT_ID`
are answered; everything else gets `200 { ok: true }` and is ignored, so Telegram does not retry. Replies are sent in the webhook
response (`{ method: 'sendMessage', ... }`), without `parse_mode`.

| command         | reply                                                             |
| --------------- | ----------------------------------------------------------------- |
| `/stats`        | submissions in the last 24 h (vs. the global cap) and blocked IPs |
| `/blocked`      | latest 20 blocked IPs: 8-character id and block date (UTC)        |
| `/unblock <id>` | unblocks that IP and deletes its submissions, so it starts fresh  |

## Rate limits

- Per IP, sliding windows: **2/hour, 3/day, 4/week, 5 per 30 days**.
- Reaching the 30-day limit **blocks** the IP. Only `/unblock` removes a block.
- Global cap: **20 submissions per 24 h** across all IPs.
- Only messages actually delivered to Telegram count. Invalid requests and Telegram failures do not.

## Privacy

- The form content (name, email, message) is forwarded to Telegram and **never stored** by this service.
- The client IP is only used as an HMAC-SHA256 hash with a secret key (`IP_HASH_KEY`). The plain IP is never written to the
  database or to logs. This is pseudonymised data, so it is kept only as long as needed:
  - submissions (hash + timestamp) are deleted by a daily cron once they are 30 days old, the longest rate-limit window;
  - blocked IPs (hash + block date) are kept until unblocked from the bot.
- The IP and the Turnstile token are sent to Cloudflare Turnstile to verify the request.

## Development

Requirements: Node 22.12+ and a Cloudflare account for deploying.

```sh
npm install
cp .dev.vars.example .dev.vars   # then fill in real values (see below)
npx wrangler d1 migrations apply contact-bot-db --local
npm run dev                      # http://localhost:8787
```

`.dev.vars` (git-ignored):

| variable                  | how to get it                                             |
| ------------------------- | --------------------------------------------------------- |
| `ALLOWED_ORIGIN`          | `http://localhost:4200` for local Angular                 |
| `TELEGRAM_BOT_TOKEN`      | from @BotFather                                           |
| `TELEGRAM_CHAT_ID`        | your chat id (`getUpdates` after writing to the bot)      |
| `IP_HASH_KEY`             | `openssl rand -hex 32`                                    |
| `TELEGRAM_WEBHOOK_SECRET` | `openssl rand -hex 32`                                    |
| `TURNSTILE_SECRET_KEY`    | Cloudflare's test secret locally (already in the example) |

Checks (the same ones CI runs):

```sh
npm run check      # prettier, tsc for src and test, vitest
npm test           # vitest in watch mode
```

The cron can be tried locally with `npx wrangler dev --test-scheduled` and `curl "http://localhost:8787/__scheduled?cron=0+3+*+*+*"`.

## Deploy

```sh
npx wrangler login
npx wrangler d1 migrations apply contact-bot-db --remote

# Secrets: generate new values for production, never reuse the local ones
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
openssl rand -hex 32 | npx wrangler secret put IP_HASH_KEY
WEBHOOK_SECRET=$(openssl rand -hex 32)   # kept in the shell for setWebhook below
echo "$WEBHOOK_SECRET" | npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
npx wrangler secret put TURNSTILE_SECRET_KEY   # from the Turnstile widget in the dashboard

npx wrangler deploy
```

Then register the webhook with the same secret (`<TOKEN>` and `<WORKER_URL>` are placeholders):

```sh
curl "https://api.telegram.org/bot<TOKEN>/setWebhook" \
  -d url=https://<WORKER_URL>/telegram \
  -d secret_token="$WEBHOOK_SECRET" \
  -d allowed_updates='["message"]'
```

## License

[MIT](LICENSE)
