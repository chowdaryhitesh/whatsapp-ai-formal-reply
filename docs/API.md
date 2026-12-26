# Backend HTTP API Reference

Zero-dependency Node.js HTTP server (`backend/server.js`, factory `createApp()` in `backend/app.js`). Default bind: `http://127.0.0.1:8787`.

## Global Security Headers & CORS

Every response sets:
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: no-referrer`
- `Cache-Control: no-store`
- `Content-Security-Policy: default-src 'none'`

When an `Origin` header is present, it is checked against `ALLOWED_ORIGINS` (`chrome-extension://*`, `http://localhost:8787`, `http://127.0.0.1:8787` by default). Disallowed origins receive `403 CORS_FORBIDDEN`. Preflight `OPTIONS` requests return `204`.

Wildcard rules:
- `chrome-extension://*` accepts `chrome-extension://<id>` (`[a-z0-9-]+`).
- `http://127.0.0.1:*` matches any port on that exact protocol + hostname.
- Patterns ending in `/*` match that exact origin (protocol + hostname + port).
- Patterns without a `:` or `/` boundary (such as `https://example.com*`) never permit arbitrary hostname-suffix matches (`https://example.com.evil.com` is rejected).

---

## Endpoints

### `GET /api/health`

Reports server health, active provider configuration status (never secrets), supported styles, and active limits.

**Authentication:** None.

**Response `200 OK`:**
```json
{
  "ok": true,
  "status": "healthy",
  "provider": "openai",
  "model": "gpt-4o-mini",
  "configured": true,
  "supportedProviders": ["openai", "gemini", "anthropic", "ollama", "custom"],
  "styles": [
    {
      "id": "highly_formal",
      "label": "Highly Formal",
      "description": "Executive, polished, and formally structured phrasing."
    }
  ],
  "limits": {
    "maxMessages": 50,
    "maxMessageChars": 1500,
    "maxTotalChars": 16000,
    "maxCustomInstructionChars": 500
  }
}
```

---

### `GET /api/styles`

Returns the 7 public reply style definitions.

**Authentication:** None.

**Response `200 OK`:**
```json
{
  "ok": true,
  "styles": [
    { "id": "highly_formal", "label": "Highly Formal", "description": "..." },
    { "id": "professional", "label": "Professional", "description": "..." },
    { "id": "polite_respectful", "label": "Polite and Respectful", "description": "..." },
    { "id": "short_direct", "label": "Short and Direct", "description": "..." },
    { "id": "friendly_professional", "label": "Friendly Professional", "description": "..." },
    { "id": "apologetic", "label": "Apologetic", "description": "..." },
    { "id": "request_followup", "label": "Request / Follow-up", "description": "..." }
  ]
}
```

---

### `POST /api/generate-reply`

Generates a single context-aware reply from anonymized `{ role, text }` turns.

**Headers:**
- `Content-Type: application/json` (required)
- `Authorization: Bearer <BACKEND_AUTH_TOKEN>` (required when `BACKEND_AUTH_TOKEN` is set; scheme match is case-insensitive and verified via SHA-256 + `crypto.timingSafeEqual`)

**Request Body:**
```json
{
  "messages": [
    { "role": "incoming", "text": "Can you share the Q4 update by Friday?" },
    { "role": "outgoing", "text": "Sure, reviewing the numbers now." }
  ],
  "style": "professional",
  "customInstructions": "Confirm delivery before 4 PM.",
  "regenerate": false,
  "channel": "whatsapp",
  "subject": "",
  "provider": "gemini",
  "model": "gemini-3.5-flash-lite"
}
```

| Field | Type | Required | Constraints / Default |
| --- | --- | --- | --- |
| `messages` | array | Yes | Non-empty, max `MAX_MESSAGES` (`50`). Each item requires `role` (`"incoming"` \| `"outgoing"`) and `text` (string, max `MAX_MESSAGE_CHARS` = `1500`). Total chars capped at `MAX_TOTAL_CHARS` (`16000`). Extra fields are dropped. |
| `style` | string | No | One of the 7 style IDs. Default: `"professional"`. |
| `customInstructions` | string | No | Max `MAX_CUSTOM_INSTRUCTION_CHARS` (`500`). |
| `regenerate` | boolean | No | Default: `false`. Increases temperature slightly and requests fresh phrasing. |
| `channel` | string | No | `"gmail"` enables email prompt formatting and `subject`; anything else defaults to `"whatsapp"`. |
| `subject` | string | No | Gmail only. Control characters (CR/LF) stripped, whitespace collapsed, max `200` chars. |
| `provider` | string | No | Optional override: `openai` \| `gemini` \| `anthropic` \| `ollama` \| `custom`. |
| `model` | string | No | Optional override matching `/^[a-zA-Z0-9._:/-]{1,100}$/`. |

**Response `200 OK`:**
```json
{
  "ok": true,
  "reply": "Certainly. I will share the Q4 update before 4 PM on Friday.",
  "style": "professional",
  "provider": "gemini",
  "model": "gemini-3.5-flash-lite",
  "messagesUsed": 2
}
```

## Error Codes

All errors return `{ "ok": false, "error": "...", "code": "..." }`:

| HTTP Status | `code` | Cause |
| --- | --- | --- |
| `400` | `INVALID_JSON` / `INVALID_BODY` / `READ_ERROR` | Empty, malformed, or non-object JSON body. |
| `400` | `INVALID_MESSAGES` / `TOO_MANY_MESSAGES` / `INVALID_MESSAGE_ITEM` / `INVALID_MESSAGE_ROLE` / `INVALID_MESSAGE_TEXT` / `MESSAGE_TOO_LONG` / `CONVERSATION_TOO_LARGE` / `EMPTY_MESSAGES` | Message array validation failure. |
| `400` | `INVALID_STYLE` / `INSTRUCTIONS_TOO_LONG` | Unsupported style ID or instructions over limit. |
| `400` | `INVALID_PROVIDER` / `UNSUPPORTED_PROVIDER` / `INVALID_MODEL` | Invalid provider or model override format. |
| `401` | `UNAUTHORIZED` | Missing or invalid Bearer token when `BACKEND_AUTH_TOKEN` is configured. |
| `403` | `CORS_FORBIDDEN` | Request `Origin` is not matched by `ALLOWED_ORIGINS`. |
| `404` | `NOT_FOUND` | Unknown method or route path. |
| `413` | `PAYLOAD_TOO_LARGE` | Request body exceeds `MAX_BODY_BYTES` (default `65536` bytes); socket stream destroyed immediately. |
| `429` | `RATE_LIMITED` / `PROVIDER_RATE_LIMITED` | Sliding-window backend limit exceeded (includes `Retry-After` header) or upstream provider rate limit. |
| `502` | `PROVIDER_HTTP_ERROR` / `PROVIDER_AUTH_ERROR` / `PROVIDER_NETWORK_ERROR` / `INVALID_PROVIDER_RESPONSE` / `EMPTY_PROVIDER_REPLY` | Upstream provider error or malformed/empty response (secrets redacted). |
| `503` | `PROVIDER_NOT_CONFIGURED` | Provider API key or required endpoint is missing/placeholder. |
| `504` | `PROVIDER_TIMEOUT` | Upstream AI request (or retry budget) exceeded `REQUEST_TIMEOUT_MS`. |
| `500` | `INTERNAL_ERROR` / `FETCH_UNAVAILABLE` | Unexpected server error. |

## Default Limits (`backend/config.js`)

| Env Var | Default | Clamped Range |
| --- | ---: | --- |
| `MAX_MESSAGES` | `50` | `1–50` |
| `MAX_MESSAGE_CHARS` | `1500` | `100–4000` |
| `MAX_TOTAL_CHARS` | `16000` | `500–64000` |
| `MAX_CUSTOM_INSTRUCTION_CHARS` | `500` | `50–1500` |
| `MAX_BODY_BYTES` | `65536` | `1024–262144` |
| `REQUEST_TIMEOUT_MS` | `25000` | `1000–60000` |
| `RATE_LIMIT_WINDOW_MS` | `60000` | `1000–600000` |
| `RATE_LIMIT_MAX_REQUESTS` | `30` | `1–500` |
