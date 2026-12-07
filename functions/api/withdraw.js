import { json, fail, db, isAdmin, denied } from "../_lib.js";
import { mailCustomer } from "../_mail.js";

// Retragerea din contract (OUG 34/2014, OUG 18/2026 – „butonul de retragere”).
// POST /api/withdraw – public: înregistrează declarația de retragere și anunță magazinul pe email
// GET  /api/withdraw – admin: lista declarațiilor
const str = (v, max = 200) => String(v ?? "").trim().slice(0, max);
const digits = s => String(s || "").replace(/\D/g, "").slice(-9);

async function ensure(d) {
  await d.prepare("CREATE TABLE IF NOT EXISTS withdrawals (id TEXT PRIMARY KEY, data TEXT NOT NULL, created TEXT NOT NULL)").run();
  await d.prepare("CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, data TEXT NOT NULL, created TEXT NOT NULL)").run();
}

export function withdrawalText(w) {
  return [
    `Declarație de retragere din contract – ${w.id}`,
    `Înregistrată la: ${new Date(w.created).toLocaleString("ro-RO", { timeZone: "Europe/Bucharest" })}`,
    "",
    `Comanda: ${w.order}${w.orderFound ? "" : " (nu a fost găsită automat în sistem – de verificat)"}`,
    `Nume: ${w.nume}`,
    `Telefon: ${w.tel}`,
    `Email: ${w.email || "-"}`,
    `Produse returnate: ${w.produse}`,
    `Motiv (opțional): ${w.motiv || "-"}`,
    "",
    "Prin prezenta, clientul notifică retragerea din contractul de vânzare a produselor de mai sus.",
  ].join("\n");
}

export async function onRequestPost({ request, env, waitUntil }) {
  let b;
  try { b = await request.json(); } catch { return json({ error: "Date invalide." }, 400); }
  if (b.website) return json({ ok: true, id: "RT-0" }); // câmp-capcană pentru roboți
  const w = {
    order: str(b.order, 40).toUpperCase(), nume: str(b.nume, 100), tel: str(b.tel, 30), email: str(b.email, 120),
    produse: b.toate ? "toate produsele din comandă" : str(b.produse, 1000), motiv: str(b.motiv, 1000),
  };
  if (!w.order || !w.nume || !/^[+0-9 ().-]{8,20}$/.test(w.tel) || !w.produse)
    return json({ error: "Completează numărul comenzii, numele, telefonul și produsele returnate." }, 400);
  try {
    const d = await db(env); await ensure(d);
    const now = new Date();
    const r = await d.prepare("SELECT data FROM orders WHERE id = ?").bind(w.order).first();
    let order = r ? JSON.parse(r.data) : null;
    w.orderFound = !!(order && digits(order.customer.tel) === digits(w.tel));
    const day = now.toISOString().slice(0, 10).replace(/-/g, "");
    const cnt = await d.prepare("SELECT COUNT(*) AS n FROM withdrawals WHERE id LIKE ?").bind(`RT-${day}-%`).first();
    w.id = `RT-${day}-${String((cnt?.n || 0) + 1).padStart(3, "0")}`;
    w.created = now.toISOString();
    w.status = "nouă";
    await d.prepare("INSERT INTO withdrawals (id, data, created) VALUES (?, ?, ?)").bind(w.id, JSON.stringify(w), w.created).run();
    if (w.orderFound) {
      order = { ...order, withdrawal: w.id, updated: w.created };
      await d.prepare("UPDATE orders SET data = ? WHERE id = ?").bind(JSON.stringify(order), order.id).run();
    }
    const text = withdrawalText(w);
    if (env.MAILER) {
      const send = env.MAILER.fetch("https://mailer/send", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ subject: `Retragere din contract ${w.id} – comanda ${w.order} – ${w.nume}`, text, replyTo: w.email || "" }) }).catch(() => {});
      waitUntil ? waitUntil(send) : await send;
    }
    const conf = mailCustomer(env, { to: w.email, name: w.nume, subject: `Confirmare retragere din contract ${w.id} – ArtDeco`,
      intro: `Bună ziua, ${w.nume}! Confirmăm că am înregistrat declarația ta de retragere din contract. Te contactăm în curând pentru predarea coletului; banii îți sunt returnați în cel mult 14 zile de la data declarației.`, text });
    const mail = await conf;
    return json({ ok: true, id: w.id, created: w.created, text, mailed: !!mail.ok, mailInfo: mail.ok || mail.skipped ? undefined : `${mail.status || ""} ${mail.msg || mail.error || ""}`.trim() }, 201);
  } catch (e) { return fail(e); }
}

export async function onRequestGet({ request, env }) {
  if (!isAdmin(request, env)) return denied();
  try {
    const d = await db(env); await ensure(d);
    const { results } = await d.prepare("SELECT data FROM withdrawals ORDER BY created DESC LIMIT 500").all();
    return json(results.map(r => JSON.parse(r.data)));
  } catch (e) { return fail(e); }
}
