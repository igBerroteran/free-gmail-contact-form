/**
 * Free Gmail Contact Form Backend — Google Apps Script Web App
 * Zero servers, zero API keys, zero third-party SaaS limits.
 *
 * Deploy: script.google.com -> New project -> paste this file ->
 *         Deploy -> New deployment -> Web app -> Execute as: Me -> Who has access: Anyone.
 */

// Optional: leave empty to automatically send to the Gmail account that deploys this script.
const TO_EMAIL = "";
const SUBJECT_PREFIX = "[Website Contact]";
// Optional: set to your HumanGate Worker `/check` URL to verify `human_token` before sending email.
const HUMANGATE_CHECK_URL = "";

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ ok: false, error: "Empty request body" });
    }

    const data = JSON.parse(e.postData.contents);

    // Honeypot anti-bot field: silently succeed without sending an email
    const website = String(data.website || "").trim();
    if (website) {
      return jsonResponse({ ok: true });
    }

    // Optional server-side HumanGate CAPTCHA check (protects your 100/day Gmail quota)
    if (HUMANGATE_CHECK_URL) {
      const token = String(data.human_token || "").trim();
      if (!token) return jsonResponse({ ok: false, error: "Human verification required" });
      const res = UrlFetchApp.fetch(HUMANGATE_CHECK_URL, {
        method: "post",
        contentType: "text/plain;charset=utf-8",
        payload: JSON.stringify({ token }),
        muteHttpExceptions: true
      });
      const check = JSON.parse(res.getContentText() || "{}");
      if (!check.valid) return jsonResponse({ ok: false, error: "Invalid or expired human token" });
    }

    const name = String(data.name || data.nombre || "Anonymous").trim().slice(0, 120);
    const email = String(data.email || data.correo || "").trim().slice(0, 160);
    const message = String(data.message || data.mensaje || "").trim().slice(0, 5000);

    if (!message) {
      return jsonResponse({ ok: false, error: "Message is required" });
    }

    const recipient = TO_EMAIL || Session.getEffectiveUser().getEmail();
    const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

    const subject = `${SUBJECT_PREFIX} ${name}`;
    const body = [
      `Name: ${name}`,
      `Email: ${email || "(not provided)"}`,
      "",
      "Message:",
      message
    ].join("\n");

    const mailOptions = {
      to: recipient,
      subject,
      body
    };
    if (validEmail) {
      mailOptions.replyTo = email;
    }

    MailApp.sendEmail(mailOptions);
    return jsonResponse({ ok: true });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doGet() {
  return jsonResponse({ ok: true, status: "Contact form endpoint ready (use POST)" });
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
