// Emailuri către clienți prin Brevo (planul gratuit: 300 emailuri/zi).
// Cheia se pune ca secret în Cloudflare Pages: BREVO_API_KEY. Fără cheie, funcția nu face nimic.
const SENDER = { name: "ArtDeco – Artă și artizanat", email: "comenzi@art-deco.ro" };
const REPLY = { email: "contact@art-deco.ro", name: "ArtDeco" };
const okEmail = e => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(String(e || ""));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export async function mailCustomer(env, { to, name, subject, intro, text }) {
  if (!env.BREVO_API_KEY || !okEmail(to)) return { skipped: true };
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222;max-width:620px">
    <p style="font-size:20px;color:#1B4A9C;font-weight:bold;margin:0 0 12px">ArtDeco – Artă și artizanat</p>
    <p>${esc(intro)}</p>
    <pre style="white-space:pre-wrap;font-family:Arial,sans-serif;background:#F6F8FC;border-radius:8px;padding:14px">${esc(text)}</pre>
    <p style="color:#666;font-size:13px">Pentru orice întrebare ne găsești la 0763 605 252 sau la contact@art-deco.ro.<br>
    Burlacov-Iordache A. Constantin Întreprindere Familială · CUI 19732210 · www.art-deco.ro</p></div>`;
  try {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sender: SENDER, replyTo: REPLY, to: [{ email: to, name: name || undefined }], subject, htmlContent: html, textContent: intro + "\n\n" + text }),
    });
    let msg = "";
    if (!r.ok) { try { const j = await r.json(); msg = String(j.message || j.code || "").slice(0, 200); } catch {} }
    return { ok: r.ok, status: r.status, msg };
  } catch (e) { return { ok: false, error: String(e) }; }
}
