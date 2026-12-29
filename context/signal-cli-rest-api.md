# signal-cli-rest-api Reference

Reference extracted from the official docs (bbernhard/signal-cli-rest-api). Marnie uses **json-rpc mode** with the `RECEIVE_WEBHOOK_URL` environment variable.

## Modes

| Mode | Speed | Memory | Notes |
|------|-------|--------|-------|
| `normal` | Slow | Normal | Invokes signal-cli per request |
| `native` | Fast | Normal | GraalVM precompiled binary |
| `json-rpc` | Fastest | Higher | Daemon process, persistent JVM |
| `json-rpc-native` | Ultra-fast | Normal | Native + daemon |

Marnie uses `json-rpc` for lowest latency on message receive.

## Key Environment Variables

| Variable | Marnie's Value | Description |
|---|---|---|
| `MODE` | `json-rpc` | Execution mode |
| `RECEIVE_WEBHOOK_URL` | `http://host.docker.internal:3000/api/signal/webhook` | Where incoming messages are POSTed |
| `PORT` | `8080` (default) | API port |
| `LOG_LEVEL` | `info` (default) | debug/info/warn/error |
| `JSON_RPC_TRUST_NEW_IDENTITIES` | `on-first-use` (default) | Identity verification |

## Endpoints Used by Marnie

### Send Message (v2)
```
POST /v2/send
{
  "message": "Hello!",
  "number": "+1BOT_NUMBER",
  "recipients": ["+1RECIPIENT"]
}
```

### Registration
```
POST /v1/register/{number}
Body: {"use_voice": false, "captcha": "signal-hcaptcha.xxx..."}

POST /v1/register/{number}/verify/{code}
```

### Profile
```
PUT /v1/profiles/{number}
Body: {"name": "Marnie"}
```

### Health Check
```
GET /v1/about
Response: {"versions":["v1","v2"],"build":2,"mode":"json-rpc","version":"0.98",...}
```

## Webhook Payload Format (JSON-RPC mode)

```json
{
  "jsonrpc": "2.0",
  "method": "receive",
  "params": {
    "envelope": {
      "source": "uuid-string",
      "sourceNumber": "+1SENDER" | null,
      "sourceUuid": "uuid-string",
      "sourceName": "User",
      "sourceDevice": 1,
      "timestamp": 1700000000000,
      "dataMessage": {
        "timestamp": 1700000000000,
        "message": "Hello Marnie",
        "expiresInSeconds": 0,
        "viewOnce": false
      }
    },
    "account": "+1BOT_NUMBER"
  }
}
```

**Note:** `sourceNumber` is often `null` in json-rpc mode. Marnie authenticates on `sourceUuid` alone, compared with the configured `USER_SIGNAL_UUID`.

## Full Endpoint Reference

### General
- `GET /v1/about` — API versions, build, mode
- `GET /v1/health` — Container health (204 = healthy)
- `GET/POST /v1/configuration` — REST API config
- `GET/POST /v1/configuration/{number}/settings` — Per-account settings

### Accounts
- `GET /v1/accounts` — List registered accounts
- `POST/DELETE /v1/accounts/{number}/pin` — Set/remove Signal PIN
- `POST /v1/accounts/{number}/rate-limit-challenge` — CAPTCHA bypass
- `PUT /v1/accounts/{number}/settings` — Update account attributes
- `POST/DELETE /v1/accounts/{number}/username` — Set/remove username

### Devices & Registration
- `GET /v1/devices/{number}` — List linked devices
- `POST /v1/devices/{number}` — Link device
- `DELETE /v1/devices/{number}/{deviceId}` — Remove device
- `POST /v1/register/{number}` — Register number (+ captcha)
- `POST /v1/register/{number}/verify/{token}` — Verify code
- `POST /v1/unregister/{number}` — Unregister
- `GET /v1/qrcodelink` — QR code for device linking

### Messages
- `POST /v2/send` — **Send message** (supports bold, italic, strikethrough, spoiler, monospace)
- `GET /v1/receive/{number}` — WebSocket message stream
- `DELETE /v1/remote-delete/{number}` — Delete sent message
- `PUT/DELETE /v1/typing-indicator/{number}` — Show/hide typing

### Contacts & Profiles
- `GET /v1/contacts/{number}` — List contacts
- `PUT /v1/contacts/{number}` — Update contact
- `PUT /v1/profiles/{number}` — Set profile name/avatar

### Groups
- `GET/POST /v1/groups/{number}` — List/create groups
- `GET/PUT/DELETE /v1/groups/{number}/{groupid}` — Get/update/delete group
- `POST/DELETE /v1/groups/{number}/{groupid}/members` — Add/remove members
- `POST/DELETE /v1/groups/{number}/{groupid}/admins` — Add/remove admins

### Reactions, Receipts, Polls
- `POST/DELETE /v1/reactions/{number}` — Send/remove reaction
- `POST /v1/receipts/{number}` — Send read/viewed receipt
- `POST /v1/polls/{number}` — Create poll
- `POST /v1/polls/{number}/vote` — Vote on poll

### Attachments & Stickers
- `GET /v1/attachments` — List attachments
- `GET/DELETE /v1/attachments/{attachment}` — Serve/delete attachment
- `GET/POST /v1/sticker-packs/{number}` — List/add sticker packs

### Search
- `GET /v1/search/{number}` — Check if numbers are registered on Signal

## Potential Future Use
- **Reactions** — Marnie could react to the user's messages with emoji to acknowledge receipt
- **Typing indicator** — Show typing while Claude is processing
- **Read receipts** — Confirm message was processed
- **Attachments** — Recipe tracker could store recipe images
- **`json-rpc-native` mode** — Lower memory than `json-rpc` on Railway (same speed)

## Docker Compose (Marnie)

```yaml
services:
  signal-api:
    image: bbernhard/signal-cli-rest-api:latest
    ports:
      - "127.0.0.1:8080:8080"
    environment:
      - MODE=json-rpc
      - RECEIVE_WEBHOOK_URL=http://host.docker.internal:3000/api/signal/webhook
    volumes:
      - signal-data:/home/.local/share/signal-cli
    restart: unless-stopped
volumes:
  signal-data:
```

## Registration Gotchas

1. First registration attempt usually requires a captcha from https://signalcaptchas.org/registration/generate.html
2. Right-click "Open Signal" link, copy the token after `signalcaptcha://`
3. Verification code is sent via SMS to the registered number
4. Codes expire quickly — complete verification within ~60 seconds
