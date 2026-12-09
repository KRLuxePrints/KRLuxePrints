/* onboarding.html: the form clients fill in after booking. Needs the client to be signed in (from their dashboard).
   With no Supabase settings, or onboarding.html?demo, it works as an example and saves only in this browser. */
(async () => {
  const P = window.PORTAL || {};
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const form = $("ob");
  const demo = new URLSearchParams(location.search).has("demo") || !window.siteLive;
  if (demo) $("ob-dash").href = "dashboard.html?demo";
  let sb = null, clientId = null, row = { data: {}, files: [], submitted_at: null };

  if (!demo) {
    await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "js/supabase.js"; s.onload = ok; s.onerror = no; document.head.append(s); });
    sb = window.supabase.createClient(P.supabaseUrl, P.supabaseAnonKey);
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { form.innerHTML = `<section><h2>Please sign in first</h2><p class="muted">Open your client dashboard and sign in, then come back to this form from there.</p><a class="btn go" href="dashboard.html" style="justify-self:start">Go to your dashboard</a></section>`; return; }
    const { data: prof } = await sb.from("profiles").select("client_id").eq("id", session.user.id).single();
    clientId = prof && prof.client_id;
    if (!clientId) { form.innerHTML = `<section><h2>No project linked yet</h2><p class="muted">Your login isn't linked to a project yet. Please message us and we'll sort it out.</p></section>`; return; }
    const { data } = await sb.from("onboarding").select("*").eq("client_id", clientId).maybeSingle();
    if (data) row = data;
  } else {
    try { row = JSON.parse(localStorage.getItem("onboarding-demo")) || row; } catch (e) { /* start fresh */ }
  }

  const fieldHtml = (f) => {
    const v = row.data[f.k] ?? "", id = "ob-" + f.k, hint = f.hint ? `<small>${esc(f.hint)}</small>` : "";
    if (f.type === "file") return `<div class="drop"><label for="${id}">${esc(f.label)} ${hint}</label><input type="file" id="${id}" data-kind="${f.kind}" multiple accept=".png,.jpg,.jpeg,.gif,.webp,.pdf,.csv,.xlsx,.xls,.zip"><ul class="files" id="${id}-list"></ul></div>`;
    if (f.type === "select") return `<label for="${id}">${esc(f.label)}<select id="${id}" data-k="${f.k}"><option value="">Choose…</option>${f.options.map((o) => `<option${o === v ? " selected" : ""}>${esc(o)}</option>`).join("")}</select>${hint}</label>`;
    if (f.type === "area") return `<label for="${id}">${esc(f.label)} ${hint}<textarea id="${id}" data-k="${f.k}" rows="3">${esc(v)}</textarea></label>`;
    return `<label for="${id}">${esc(f.label)} ${hint}<input type="${f.type === "date" ? "date" : "text"}" id="${id}" data-k="${f.k}" value="${esc(v)}"></label>`;
  };
  form.innerHTML = `${demo ? `<span class="demo-flag">Example: answers are only saved in this browser</span>` : ""}
    ${row.submitted_at ? `<section><p class="note" style="border-color:var(--green)"><b style="color:var(--ink)">Sent on ${new Date(row.submitted_at).toLocaleDateString("en-US", { month: "long", day: "numeric" })}. Thank you!</b> You can still update anything below and send it again.</p></section>` : ""}
    ${window.ONBOARDING.map((s) => `<section><h2>${esc(s.title)}</h2>${s.note ? `<p class="note">${esc(s.note)}</p>` : ""}${s.fields.map(fieldHtml).join("")}</section>`).join("")}
    <div class="ob-bar"><p id="ob-msg" role="status">${row.updated_at ? "Last saved " + new Date(row.updated_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "Nothing saved yet."}</p><button type="button" class="btn" id="ob-save">Save and finish later</button><button type="submit" class="btn go">Send to the team</button></div>`;

  const drawFiles = () => document.querySelectorAll("input[type=file][data-kind]").forEach((inp) => {
    $(inp.id + "-list").innerHTML = row.files.filter((f) => f.kind === inp.dataset.kind).map((f) => `<li><span>${esc(f.name)}</span><button type="button" data-rm="${esc(f.path)}">Remove</button></li>`).join("");
  });
  drawFiles();
  const msg = (t) => { $("ob-msg").textContent = t; };
  form.addEventListener("click", (e) => { const b = e.target.closest("[data-rm]"); if (!b) return; row.files = row.files.filter((f) => f.path !== b.dataset.rm); drawFiles(); save(false); });
  form.addEventListener("change", async (e) => {
    const inp = e.target.closest("input[type=file]"); if (!inp) return;
    for (const file of inp.files) {
      if (file.size > 25 * 1024 * 1024) { msg(`${file.name} is over 25 MB. Please share it with a link instead.`); continue; }
      const path = `${clientId || "demo"}/onboarding/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, "_").slice(-80)}`;
      if (!demo) {
        msg(`Uploading ${file.name}…`);
        const { error } = await sb.storage.from("uploads").upload(path, file, { upsert: false });
        if (error) { msg(`Couldn't upload ${file.name}: ${error.message}`); continue; }
      }
      row.files.push({ path, name: file.name, kind: inp.dataset.kind, size: file.size });
    }
    inp.value = ""; drawFiles(); save(false);
  });
  const collect = () => { form.querySelectorAll("[data-k]").forEach((i) => { row.data[i.dataset.k] = i.value.trim(); }); };
  async function save(submit) {
    collect();
    const now = new Date().toISOString();
    const rec = { client_id: clientId, data: row.data, files: row.files, updated_at: now, ...(submit ? { submitted_at: now } : {}) };
    if (demo) { localStorage.setItem("onboarding-demo", JSON.stringify({ ...row, ...rec })); Object.assign(row, rec); }
    else {
      const { error } = await sb.from("onboarding").upsert(rec, { onConflict: "client_id" });
      if (error) { msg("Couldn't save: " + error.message); return false; }
      Object.assign(row, rec);
    }
    msg(submit ? "Sent. Thank you! We'll be in touch if we have any questions." : "Saved " + new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) + ".");
    return true;
  }
  $("ob-save").onclick = () => save(false);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!(await save(true))) return;
    if (!demo) {
      const { data: { user } } = await sb.auth.getUser();
      const { data: m } = await sb.from("messages").insert({ client_id: clientId, sender: user.id, from_role: "client", body: "I've sent my onboarding form." }).select().single();
      if (m) sb.functions.invoke("notify", { body: { kind: "message", id: m.id } });
    } else msg("Example only: in a real project this goes straight to your team.");
    window.track("onboarding_sent");
  });
})();
