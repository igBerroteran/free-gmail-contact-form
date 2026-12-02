import { useState, FormEvent } from "react";

// Replace with YOUR own Google Apps Script Web App URL (/exec)
const ENDPOINT = "https://script.google.com/macros/s/YOUR_SCRIPT_ID/exec";

export function ContactForm() {
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const website = String(fd.get("website") || "");
    if (website) return;

    setStatus("sending");
    try {
      // text/plain avoids CORS preflight (OPTIONS) rejected by Google Apps Script
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          name: String(fd.get("name") || "").trim(),
          email: String(fd.get("email") || "").trim(),
          message: String(fd.get("message") || "").trim(),
          website
        })
      });
      const data = await res.json();
      if (!res.ok || data.ok !== true) throw new Error(data.error || "Send failed");

      form.reset();
      setStatus("sent");
    } catch {
      setStatus("error");
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <input type="text" name="website" tabIndex={-1} autoComplete="off" style={{ display: "none" }} aria-hidden="true" />
      <input name="name" placeholder="Your name" required maxLength={120} />
      <input name="email" type="email" placeholder="Your email" required maxLength={160} />
      <textarea name="message" placeholder="Message" required maxLength={5000} />
      <button type="submit" disabled={status === "sending"}>
        {status === "sending" ? "Sending..." : "Send"}
      </button>
      {status === "sent" && <p>Message sent!</p>}
      {status === "error" && <p>Could not send right now.</p>}
    </form>
  );
}
