// Logins a client sends us for accounts that can't add us as a user.
//   { action: "save", request_id, login, password, extra? }   client: encrypts and stores it, marks the request given
//   { action: "reveal", request_id }                           staff: decrypts it to show once, notes when
//   { action: "forget", request_id }                           staff or that client: deletes it for good
// Encrypted with AES-256-GCM. The key is the VAULT_KEY secret (32 random bytes, base64), set with
// `supabase secrets set`, never in the code or the database. The request id is bound in as extra data,
// so a stored login can't be moved onto another request. Logins are never put in emails or messages.
import { admin, caller, cors, env, json, sendEmail } from "../_shared/util.ts";

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
let KEY: CryptoKey | null = null;
async function key() {
  if (KEY) return KEY;
  const raw = unb64(env("VAULT_KEY"));
  if (raw.length !== 32) throw new Error("VAULT_KEY must be 32 bytes, base64");
  return (KEY = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]));
}
const aad = (id: number) => new TextEncoder().encode("access_request:" + id);
async function seal(id: number, v: unknown) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(id) }, await key(), new TextEncoder().encode(JSON.stringify(v)));
  return { iv: b64(iv), data: b64(new Uint8Array(ct)) };
}
async function open(id: number, s: { iv: string; data: string }) {
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(s.iv), additionalData: aad(id) }, await key(), unb64(s.data));
  return JSON.parse(new TextDecoder().decode(pt));
}
const clean = (v: unknown, max: number) => String(v ?? "").slice(0, max);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const me = await caller(req);
    if (!me) return json({ error: "Please sign in again" }, 401);
    const body = await req.json().catch(() => ({}));
    const id = Number(body.request_id);
    const db = admin();
    const { data: r } = await db.from("access_requests").select("*").eq("id", id).maybeSingle();
    const mine = !!r && me.role === "client" && me.client_id === r.client_id;
    if (!r || (me.role !== "staff" && !mine)) return json({ error: "Not allowed" }, 403);
    const site = env("SITE_URL").replace(/\/$/, "");

    if (body.action === "save") {
      if (!mine) return json({ error: "Only the client sends their login" }, 403);
      if (r.kind !== "login" || r.status === "confirmed") return json({ error: "This request doesn't need a login" }, 400);
      const login = clean(body.login, 300).trim(), password = clean(body.password, 500), extra = clean(body.extra, 2000).trim();
      if (!login || !password) return json({ error: "Add the email or username and the password" }, 400);
      const s = await seal(id, { login, password, extra });
      const { error } = await db.from("access_secrets").upsert({ request_id: id, client_id: r.client_id, ...s, created_at: new Date().toISOString() });
      if (error) throw error;
      const now = new Date().toISOString();
      await db.from("access_requests").update({ status: "granted", granted_at: now, login_saved_at: now, login_deleted_at: null }).eq("id", id);
      await db.from("messages").insert({ client_id: r.client_id, sender: me.id, sender_name: me.full_name || "", from_role: "client", body: `I've sent the login for ${r.account}. It's stored encrypted.` });
      const { data: c } = await db.from("clients").select("name").eq("id", r.client_id).maybeSingle();
      await sendEmail(env("STUDIO_EMAIL"), `${c?.name ?? "A client"} sent a login: ${r.account}`, [
        `${me.full_name || me.email} (${c?.name ?? ""}) sent the login for ${r.account}. It's stored encrypted; open it in the control center.`,
        "Once you've set up your own access, or finished, delete the stored login there."],
        { url: `${site}/control-center?client=${r.client_id}#site`, label: "Open the control center" });
      return json({ ok: true });
    }

    if (body.action === "reveal") {
      if (me.role !== "staff") return json({ error: "Not allowed" }, 403);
      const { data: s } = await db.from("access_secrets").select("iv, data").eq("request_id", id).maybeSingle();
      if (!s) return json({ error: "No login stored for this one" }, 404);
      const v = await open(id, s);
      await db.from("access_requests").update({ login_viewed_at: new Date().toISOString() }).eq("id", id);
      console.log(`vault: ${me.email} opened the login for request ${id}`);
      return json({ ok: true, ...v });
    }

    if (body.action === "forget") {
      await db.from("access_secrets").delete().eq("request_id", id);
      await db.from("access_requests").update({ login_deleted_at: new Date().toISOString() }).eq("id", id);
      if (mine) await db.from("messages").insert({ client_id: r.client_id, sender: me.id, sender_name: me.full_name || "", from_role: "client", body: `I deleted the stored login for ${r.account}.` });
      return json({ ok: true });
    }
    return json({ error: "Bad action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: /VAULT_KEY/.test(String(e)) ? "The vault key isn't set up yet (VAULT_KEY secret)." : "Something went wrong" }, 500);
  }
});
