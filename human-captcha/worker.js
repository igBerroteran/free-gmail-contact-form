/**
 * HumanGate — Lightweight Human-in-the-Loop CAPTCHA on Cloudflare Workers (Zero dependencies)
 * - Stops form spam with a stateless HMAC-SHA256 SVG challenge (protects 100/day Gmail quota)
 * - Collects transparent crowd-validated labels for your own dataset (D1 SQLite)
 * - Embeds a subtle "Protected by" attribution link on every site that installs it
 */

const CONTROL_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Ambiguous 0/O/1/I excluded

// Fallback sample tasks when D1 `tasks` table is not bound yet (replace with your own OCR/language/data items in D1)
const DEFAULT_TASKS = [
  { id: "ocr-001", prompt: "Is this scanned word readable as 'GACETA'?", options: ["Yes", "No / Unclear"] },
  { id: "ocr-002", prompt: "Does 'RESOLUCIÓN' look spelled correctly?", options: ["Yes", "No"] },
  { id: "lang-001", prompt: "In French, does 'Bonjour' mean 'Hello'?", options: ["Yes", "No"] }
];

// shortcut: fallback secret only for local dev without env.HMAC_SECRET, set `wrangler secret put HMAC_SECRET` in prod
function getSecret(env) {
  return (env && env.HMAC_SECRET) || "dev-local-secret-change-me";
}

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Admin-Key"
  };
}

function json(data, status = 200, origin = "*") {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json;charset=utf-8", ...corsHeaders(origin) }
  });
}

function b64uEncode(bytes) {
  let bin = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64uDecode(str) {
  const pad = str.length % 4 ? "=".repeat(4 - (str.length % 4)) : "";
  const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmacSign(payloadObj, secret) {
  const payload = b64uEncode(new TextEncoder().encode(JSON.stringify(payloadObj)));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return `${payload}.${b64uEncode(sig)}`;
}

async function hmacVerify(token, secret) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [payload, sigB64] = token.split(".");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const ok = await crypto.subtle.verify(
    "HMAC",
    key,
    b64uDecode(sigB64),
    new TextEncoder().encode(payload)
  );
  if (!ok) return null;
  const data = JSON.parse(new TextDecoder().decode(b64uDecode(payload)));
  if (typeof data.exp === "number" && Date.now() > data.exp) return null;
  return data;
}

function randomCode(len = 5) {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < len; i++) out += CONTROL_CHARS[bytes[i] % CONTROL_CHARS.length];
  return out;
}

function renderControlSvg(code) {
  const r = new Uint8Array(code.length * 3 + 6);
  crypto.getRandomValues(r);
  const letters = code
    .split("")
    .map((ch, i) => {
      const x = 18 + i * 28 + (r[i] % 7) - 3;
      const y = 33 + (r[i + 5] % 9) - 4;
      const rot = (r[i + 10] % 34) - 17;
      return `<text x="${x}" y="${y}" transform="rotate(${rot} ${x} ${y})" font-family="ui-monospace,Consolas,monospace" font-size="24" font-weight="700" fill="#f4f4f5">${ch}</text>`;
    })
    .join("");
  const lines = [0, 1, 2]
    .map((i) => {
      const y1 = 8 + (r[i] % 34);
      const y2 = 8 + (r[i + 3] % 34);
      return `<line x1="6" y1="${y1}" x2="164" y2="${y2}" stroke="rgba(161,161,170,0.45)" stroke-width="1.3"/>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 170 48" width="170" height="48"><rect width="170" height="48" rx="8" fill="#18181b"/>${lines}${letters}</svg>`;
}

async function pickDatasetTask(env) {
  if (env && env.DB) {
    try {
      const row = await env.DB.prepare(
        "SELECT id, prompt, options_json FROM tasks WHERE active = 1 ORDER BY RANDOM() LIMIT 1"
      ).first();
      if (row) {
        return { id: row.id, prompt: row.prompt, options: JSON.parse(row.options_json) };
      }
    } catch (_) {}
  }
  const idx = Math.floor(Math.random() * DEFAULT_TASKS.length);
  return DEFAULT_TASKS[idx];
}

function renderWidgetJs(baseUrl, brandName, brandUrl) {
  return `(function(){
  const API = ${JSON.stringify(baseUrl)};
  const BRAND = ${JSON.stringify(brandName)};
  const BRAND_URL = ${JSON.stringify(brandUrl)};

  function mount(box){
    if(box.dataset.hgMounted) return;
    box.dataset.hgMounted = "1";
    const site = box.dataset.site || location.hostname || "local";
    box.innerHTML = '<div style="font-family:system-ui,sans-serif;border:1px solid #d4d4d8;border-radius:12px;padding:12px;background:#fafafa;color:#18181b;max-width:340px">'
      + '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">'
      + '<span style="font-size:12px;font-weight:700;letter-spacing:.02em">HUMAN CHECK</span>'
      + '<button type="button" data-hg-refresh style="border:1px solid #d4d4d8;background:#fff;border-radius:6px;padding:2px 8px;font-size:11px;cursor:pointer">New</button>'
      + '</div>'
      + '<div data-hg-svg style="margin-bottom:8px"></div>'
      + '<input type="text" data-hg-code placeholder="Type the 5 characters above" autocomplete="off" style="width:100%;box-sizing:border-box;padding:7px 9px;border:1px solid #d4d4d8;border-radius:8px;font-size:13px;margin-bottom:8px"/>'
      + '<div data-hg-task style="font-size:12px;color:#3f3f46;margin-bottom:6px"></div>'
      + '<div data-hg-opts style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px"></div>'
      + '<div data-hg-msg style="font-size:12px;min-height:16px;color:#52525b"></div>'
      + '<div style="margin-top:6px;padding-top:6px;border-top:1px solid #e4e4e7;display:flex;justify-content:space-between;align-items:center;font-size:10px;color:#71717a">'
      + '<span>Helps train open datasets</span>'
      + '<a href="'+BRAND_URL+'" target="_blank" rel="noopener" style="color:#18181b;font-weight:600;text-decoration:none">Protected by '+BRAND+' ↗</a>'
      + '</div></div><input type="hidden" name="human_token" data-hg-token value=""/>';

    const svgEl = box.querySelector("[data-hg-svg]");
    const codeIn = box.querySelector("[data-hg-code]");
    const taskEl = box.querySelector("[data-hg-task]");
    const optsEl = box.querySelector("[data-hg-opts]");
    const msgEl = box.querySelector("[data-hg-msg]");
    const tokenIn = box.querySelector("[data-hg-token]");
    const refBtn = box.querySelector("[data-hg-refresh]");
    let challengeToken = "";

    async function load(){
      tokenIn.value = "";
      codeIn.value = "";
      msgEl.style.color = "#52525b";
      msgEl.textContent = "Loading challenge...";
      const res = await fetch(API + "/challenge");
      const data = await res.json();
      challengeToken = data.challengeToken;
      svgEl.innerHTML = data.svg;
      taskEl.textContent = data.task.prompt;
      optsEl.innerHTML = "";
      data.task.options.forEach((opt) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = opt;
        b.style.cssText = "flex:1;padding:6px 10px;border:1px solid #18181b;border-radius:8px;background:#18181b;color:#fff;font-size:12px;font-weight:600;cursor:pointer";
        b.onclick = () => verify(opt);
        optsEl.appendChild(b);
      });
      msgEl.textContent = "Type the code, then pick an answer to verify.";
    }

    async function verify(datasetAnswer){
      const controlAnswer = codeIn.value.trim();
      if(!controlAnswer){ msgEl.style.color="#dc2626"; msgEl.textContent="Type the 5 characters first."; codeIn.focus(); return; }
      msgEl.style.color="#52525b"; msgEl.textContent="Verifying...";
      const res = await fetch(API + "/verify", {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ challengeToken, controlAnswer, datasetAnswer, site })
      });
      const data = await res.json();
      if(!data.ok){
        msgEl.style.color="#dc2626";
        msgEl.textContent = data.error || "Wrong code, try again.";
        load();
        return;
      }
      tokenIn.value = data.passToken;
      msgEl.style.color="#15803d";
      msgEl.textContent = "✓ Verified human — ready to submit";
      box.dispatchEvent(new CustomEvent("humangate:verified", { bubbles: true, detail: { token: data.passToken } }));
    }

    refBtn.onclick = load;
    load();
  }

  document.querySelectorAll(".human-gate").forEach(mount);
})();`;
}

function renderDemoHtml(baseUrl) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>HumanGate — Live Demo</title>
  <style>
    body{font-family:system-ui,sans-serif;max-width:460px;margin:3rem auto;padding:0 1rem;background:#09090b;color:#f4f4f5}
    h1{font-size:1.35rem;margin-bottom:.35rem}
    p.sub{color:#a1a1aa;font-size:.9rem;margin-top:0}
    label{display:block;margin:.85rem 0 .25rem;font-size:.82rem;color:#d4d4d8}
    input,textarea{width:100%;box-sizing:border-box;padding:.6rem;border-radius:8px;border:1px solid #27272a;background:#18181b;color:#f4f4f5}
    .btn{margin-top:1rem;padding:.7rem 1.2rem;border:0;border-radius:999px;background:#f4f4f5;color:#09090b;font-weight:700;cursor:pointer}
    pre{background:#18181b;border:1px solid #27272a;border-radius:10px;padding:.75rem;overflow:auto;font-size:.75rem;color:#86efac}
  </style>
</head>
<body>
  <h1>HumanGate CAPTCHA — Live Demo</h1>
  <p class="sub">Stops bots before they consume your 100/day Gmail quota while crowdsourcing transparent dataset labels.</p>
  <form id="demo-form">
    <label>Message</label>
    <textarea name="msg" rows="2" required>Testing HumanGate anti-spam + dataset validation</textarea>
    <div style="margin-top:1rem" class="human-gate" data-site="demo"></div>
    <button class="btn" type="submit">Test Backend Token Check</button>
  </form>
  <pre id="out">Solve the widget above, then click Test Backend Token Check.</pre>
  <script src="${baseUrl}/widget.js" defer></script>
  <script>
    document.getElementById("demo-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const token = e.target.human_token.value;
      const out = document.getElementById("out");
      if (!token) { out.textContent = "Please complete the Human Check first."; return; }
      const res = await fetch("${baseUrl}/check", {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ token })
      });
      out.textContent = JSON.stringify(await res.json(), null, 2);
    });
  </script>
</body>
</html>`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "*";
    const secret = getSecret(env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    // 1. Live demo page
    if (request.method === "GET" && url.pathname === "/") {
      return new Response(renderDemoHtml(url.origin), {
        headers: { "Content-Type": "text/html;charset=utf-8" }
      });
    }

    // 2. Embeddable widget script
    if (request.method === "GET" && url.pathname === "/widget.js") {
      const brand = (env && env.BRAND_NAME) || "HumanGate";
      const brandUrl = (env && env.BRAND_URL) || "https://github.com/igBerroteran/free-gmail-contact-form";
      return new Response(renderWidgetJs(url.origin, brand, brandUrl), {
        headers: {
          "Content-Type": "application/javascript;charset=utf-8",
          "Cache-Control": "public, max-age=300",
          ...corsHeaders(origin)
        }
      });
    }

    // 3. Issue a signed 2-part challenge (control anti-bot SVG + 1 dataset question)
    if (request.method === "GET" && url.pathname === "/challenge") {
      const code = randomCode(5);
      const task = await pickDatasetTask(env);
      const challengeToken = await hmacSign(
        { expected: code, taskId: task.id, exp: Date.now() + 5 * 60 * 1000 },
        secret
      );
      return json({ challengeToken, svg: renderControlSvg(code), task }, 200, origin);
    }

    // 4. Verify human answer, record dataset validation in D1, issue short-lived passToken
    if (request.method === "POST" && url.pathname === "/verify") {
      try {
        const body = JSON.parse(await request.text());
        const claims = await hmacVerify(body.challengeToken, secret);
        if (!claims) return json({ ok: false, error: "Challenge expired or invalid" }, 400, origin);

        const given = String(body.controlAnswer || "").trim().toUpperCase();
        if (given !== claims.expected) {
          return json({ ok: false, error: "Incorrect code" }, 400, origin);
        }

        const answer = String(body.datasetAnswer || "").trim().slice(0, 120);
        const site = String(body.site || origin || "unknown").slice(0, 120);

        if (answer && env && env.DB) {
          try {
            await env.DB.prepare(
              "INSERT INTO validations (task_id, answer, site, created_at) VALUES (?, ?, ?, ?)"
            )
              .bind(claims.taskId, answer, site, new Date().toISOString())
              .run();
          } catch (_) {}
        }

        const passToken = await hmacSign(
          { verified: true, site, exp: Date.now() + 2 * 60 * 1000 },
          secret
        );
        return json({ ok: true, passToken }, 200, origin);
      } catch (err) {
        return json({ ok: false, error: "Bad request" }, 400, origin);
      }
    }

    // 5. Backend verification endpoint (called by Code.gs / Node / Python before sending email)
    if (request.method === "POST" && url.pathname === "/check") {
      try {
        const body = JSON.parse(await request.text());
        const claims = await hmacVerify(body.token, secret);
        if (!claims || claims.verified !== true) {
          return json({ valid: false }, 200, origin);
        }
        return json({ valid: true, site: claims.site }, 200, origin);
      } catch (_) {
        return json({ valid: false }, 400, origin);
      }
    }

    // 6. Export dataset consensus stats (requires X-Admin-Key matching env.ADMIN_KEY)
    if (request.method === "GET" && url.pathname === "/stats") {
      if (!env || !env.ADMIN_KEY || request.headers.get("X-Admin-Key") !== env.ADMIN_KEY) {
        return json({ ok: false, error: "Unauthorized" }, 401, origin);
      }
      if (!env.DB) return json({ ok: true, note: "D1 not bound yet", rows: [] }, 200, origin);
      const { results } = await env.DB.prepare(
        "SELECT task_id, answer, COUNT(*) AS votes FROM validations GROUP BY task_id, answer ORDER BY task_id, votes DESC"
      ).all();
      return json({ ok: true, rows: results }, 200, origin);
    }

    return json({ ok: false, error: "Not found" }, 404, origin);
  }
};
