# Free Gmail Contact Form (Zero Backend · Zero SaaS · No CORS Issues)

Turn any static website (Cloudflare Pages, GitHub Pages, Vercel, Netlify, plain HTML) into a working contact form that sends emails straight to your Gmail — **100% owned by you, free, no Formspree/FormSubmit/EmailJS account required**.

> **Español:** Convierte cualquier web estática en un formulario de contacto real que envía directo a tu Gmail usando tu propia cuenta de Google Apps Script, gratis y sin depender de servicios de terceros.

---

## Why this works (the CORS trick)

Most static contact forms fail when calling Google Apps Script from `fetch()` because sending `Content-Type: application/json` triggers a browser **CORS preflight (`OPTIONS`)** request, which Apps Script rejects.

The fix is one line:

```js
fetch(YOUR_EXEC_URL, {
  method: "POST",
  headers: { "Content-Type": "text/plain;charset=utf-8" },
  body: JSON.stringify({ name, email, message, website })
});
```

`text/plain;charset=utf-8` is a **CORS simple request** — the browser skips `OPTIONS`, Google Apps Script parses the JSON body cleanly with `JSON.parse(e.postData.contents)`, sends the email with `MailApp.sendEmail`, and returns `{"ok": true}`.

---

## Setup in 2 minutes (100% self-hosted on your Google account)

### 1. Create the Apps Script project
1. Go to [script.google.com](https://script.google.com/) and click **New project**.
2. Delete the default code and paste the full contents of [`Code.gs`](./Code.gs).
   - By default it sends to the Gmail account you are logged into (`Session.getEffectiveUser().getEmail()`).
   - Optional: set `TO_EMAIL` and `SUBJECT_PREFIX` at the top of `Code.gs`.
3. Click **Save** (`Ctrl+S`).

### 2. Deploy as a public Web App
1. Click **Deploy → New deployment**.
2. Click the gear icon → choose **Web app**.
3. Configure:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
4. Click **Deploy**, authorize permissions once (click *Advanced → Go to project* if Google shows the unverified personal script screen), and copy the **Web app URL** ending in `/exec`.

> Note: Whenever you edit `Code.gs`, go to **Deploy → Manage deployments → Edit → New version** so the live `/exec` URL updates.

### 3. Test your endpoint

**curl (macOS / Linux / Git Bash):**
```bash
curl -L -X POST "https://script.google.com/macros/s/YOUR_SCRIPT_ID/exec" \
  -H "Content-Type: text/plain;charset=utf-8" \
  -d '{"name":"Test","email":"test@example.com","message":"Hello from curl","website":""}'
```

**PowerShell (Windows):**
```powershell
Invoke-RestMethod -Method Post `
  -Uri "https://script.google.com/macros/s/YOUR_SCRIPT_ID/exec" `
  -ContentType "text/plain;charset=utf-8" `
  -Body '{"name":"Test","email":"test@example.com","message":"Hello from PowerShell","website":""}'
```

Expected response:
```json
{"ok":true}
```

### 4. Drop into your frontend
- Plain HTML / JS: [`examples/vanilla.html`](./examples/vanilla.html)
- React / Next.js: [`examples/react.tsx`](./examples/react.tsx)

Replace `YOUR_SCRIPT_ID` with your own `/exec` URL.

---

## Optional: Deploy via CLI (`clasp`)

If you prefer terminal deployment instead of the browser editor:

```bash
npm install -g @google/clasp
clasp login
# Enable Apps Script API once at: https://script.google.com/home/usersettings
clasp create --type webapp --title "Gmail Contact Form"
clasp push
clasp deploy --description "v1"
```

---

## Payload contract

| Field | Alias | Max length | Notes |
| --- | --- | --- | --- |
| `name` | `nombre` | 120 | Defaults to `"Anonymous"` |
| `email` | `correo` | 160 | Used as `replyTo` if valid email format |
| `message` | `mensaje` | 5000 | **Required** |
| `website` | — | — | Optional hidden honeypot (if filled, returns `{"ok":true}` without emailing) |

---

## Optional: Self-Hosted Anti-Spam CAPTCHA (`human-captcha/`)

Want to protect your 100 emails/day Gmail quota from bots **without** relying on reCAPTCHA — and optionally crowdsource transparent dataset validations or show a `"Protected by YourBrand"` badge?

See [`human-captcha/`](./human-captcha/): a zero-dependency **Cloudflare Worker** (`~5 KB` gzip, free tier 100,000 req/day) with:
- Stateless HMAC-SHA256 distorted SVG human check (`/challenge`, `/verify`, `/check`)
- Drop-in `<script>` widget (`/widget.js`) + live demo (`/`)
- Optional Cloudflare D1 SQLite storage (`schema.sql`) to collect human-verified dataset labels (`/stats`)

```bash
cd human-captcha
npx wrangler secret put HMAC_SECRET
npx wrangler deploy
```

Then embed in any form:
```html
<div class="human-gate" data-site="my-site"></div>
<script src="https://YOUR-WORKER.workers.dev/widget.js" defer></script>
```
And optionally set `HUMANGATE_CHECK_URL = "https://YOUR-WORKER.workers.dev/check"` inside `Code.gs` to enforce server-side verification before sending emails.

---

## Limits & Security

- **Quota:** Google's free `@gmail.com` daily limit is **100 emails/day** (~1,500/day on Google Workspace) — plenty for portfolios and personal landing pages.
- **Public URL safety:** Your `/exec` URL can only call `doPost` / `doGet` in that script — it cannot read your inbox or Drive.
- **Spam protection:** The included hidden `website` honeypot stops basic bots; if you get heavy traffic, add Cloudflare Turnstile or rate limiting via `CacheService`.

---

## License

MIT — use freely in personal or commercial projects.
