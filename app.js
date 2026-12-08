import { firebaseConfig } from "./config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, setDoc, deleteDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

/* ---------- outils ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const days = s => { if (!s) return null; const [y, m, d] = s.split("-").map(Number); return Math.round((new Date(y, m - 1, d) - today()) / 864e5); };
const expTxt = n => n == null ? "" : n < 0 ? `périmé depuis ${-n} j` : n === 0 ? "à manger aujourd'hui" : n === 1 ? "demain" : `dans ${n} j`;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const fmtQ = q => Number.isInteger(q) ? q : Math.round(q * 100) / 100;
const cleanCode = c => String(c || "").replace(/[^0-9A-Za-z]/g, "");
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };

/* ---------- pièces et emplacements ---------- */
const ROOMS = { cuisine: { n: "Cuisine", i: "🍳" }, cave: { n: "Cave", i: "🪜" } };
const LOCS = {
  cu_frigo:   { r: "cuisine", n: "Frigo",             c: "var(--frigo)" },
  cu_congel:  { r: "cuisine", n: "Petit congélateur", c: "var(--congel)" },
  cu_placard: { r: "cuisine", n: "Placards",          c: "var(--cave)" },
  ca_etag:    { r: "cave",    n: "Étagère",           c: "var(--cave)" },
  ca_frigo:   { r: "cave",    n: "Frigo",             c: "var(--frigo)" },
  ca_congel:  { r: "cave",    n: "Congélateur",       c: "var(--congel)" },
  ca_pcongel: { r: "cave",    n: "Petit congélateur", c: "var(--congel)" }
};
const OLD_LOC = { frigo: "cu_frigo", congel: "cu_congel", cave: "ca_etag" };
const locKey = k => LOCS[k] ? k : OLD_LOC[k] || "cu_frigo";
const locName = k => { const l = LOCS[locKey(k)]; return `${ROOMS[l.r].n} · ${l.n}`; };
const roomLocs = r => Object.keys(LOCS).filter(k => LOCS[k].r === r);

/* ---------- catégories (dans l'ordre d'affichage) ---------- */
const CATS = [["Fromage", "🧀"], ["Produits laitiers", "🥛"], ["Œufs", "🥚"], ["Viande & charcuterie", "🥩"], ["Poisson & fruits de mer", "🐟"], ["Légumes", "🥦"], ["Fruits", "🍎"], ["Pain & boulangerie", "🥖"], ["Plats préparés", "🍲"], ["Pâtes, riz & céréales", "🍝"], ["Conserves & bocaux", "🥫"], ["Sauces & épices", "🧂"], ["Sucré & snacks", "🍫"], ["Boissons", "🧃"], ["Vin & alcool", "🍷"], ["Surgelés", "🧊"], ["Autre", "📦"]];
const CAT_ICON = Object.fromEntries(CATS);
const OLD_CAT = { "Viande & poisson": "Viande & charcuterie", "Viande": "Viande & charcuterie", "Charcuterie": "Viande & charcuterie", "Fruits & légumes": "Légumes" };
const catKey = c => CAT_ICON[c] ? c : OLD_CAT[c] || "Autre";

/* ---------- code famille ---------- */
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = () => { const a = new Uint32Array(12); crypto.getRandomValues(a); return [...a].map(x => ALPHA[x % ALPHA.length]).join("").replace(/(.{4})(?=.)/g, "$1-"); };
const normCode = s => { const c = String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); return c.length === 12 ? c.replace(/(.{4})(?=.)/g, "$1-") : null; };
const inviteLink = code => location.origin + location.pathname + "#famille=" + code;

const TABS = ["tout", "cuisine", "cave", "courses", "notes"];
let fam = null, db = null, items = [], codes = {}, courses = [], notes = [], who = store.get("gm_who") || "", editing = null, reuse = null, curLoc = "cu_frigo", unsub = [];
let tab = TABS.includes(store.get("gm_tab")) ? store.get("gm_tab") : "tout", sub = LOCS[store.get("gm_sub")] ? store.get("gm_sub") : "";

/* ---------- démarrage ---------- */
const fromHash = normCode((location.hash.match(/famille=([A-Za-z0-9-]+)/) || [])[1]);
if (fromHash) { store.set("gm_fam", fromHash); history.replaceState(null, "", location.pathname); }
fam = normCode(store.get("gm_fam"));

if (firebaseConfig.apiKey.startsWith("COLLE")) {
  document.body.innerHTML = `<div class="setup"><h1>Presque prêt !</h1><p>Il manque la configuration Firebase. Ouvre le fichier <b>config.js</b> et colle la configuration de ton projet (étape 4 du guide).</p></div>`;
  throw new Error("config manquante");
}
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });

onAuthStateChanged(auth, u => { if (u) start(); });
signInAnonymously(auth).catch(e => {
  console.error(e);
  $("vSetup").hidden = false;
  $("setupErr").textContent = "Connexion impossible. Vérifie que la connexion « Anonyme » est activée dans Firebase (étape 3 du guide).";
});

function start() {
  if (!fam) { $("vSetup").hidden = false; $("vApp").hidden = true; return; }
  $("vSetup").hidden = true; $("vApp").hidden = false;
  unsub.forEach(f => f()); unsub = [];
  const base = `familles/${fam.replace(/-/g, "")}`;
  unsub.push(onSnapshot(collection(db, base + "/produits"), s => {
    items = s.docs.map(d => { const v = d.data(); return { id: d.id, ...v, loc: locKey(v.loc), cat: catKey(v.cat) }; });
    $("mode").textContent = s.metadata.fromCache ? "Hors ligne : les changements seront envoyés au retour du réseau." : "Inventaire partagé : toute la famille voit les mêmes produits en direct.";
    if (!s.metadata.fromCache) translateSaved();
    render();
  }, err));
  unsub.push(onSnapshot(collection(db, base + "/courses"), s => { courses = s.docs.map(d => ({ id: d.id, ...d.data() })); render(); }, err));
  unsub.push(onSnapshot(collection(db, base + "/notes"), s => { notes = s.docs.map(d => ({ id: d.id, ...d.data() })); render(); }, err));
  unsub.push(onSnapshot(collection(db, base + "/codes"), s => { codes = {}; s.docs.forEach(d => codes[d.id] = d.data()); if (!s.metadata.fromCache) translateSaved(); }, () => {}));
  render();
}
// Une seule fois par produit : traduit en français les noms enregistrés avant la v4 (« Vorderschinken » → « Jambon d'épaule »)
// et range dans la bonne catégorie ce qui était dans « Autre ». Les noms choisis ou corrigés dans le formulaire portent fr: 1 et ne sont jamais touchés.
const seen = new Set();
function frOnce(name) { const t = frenchName(name); return t !== name && frenchName(t) === t ? t : null; }
function translateSaved() {
  items.forEach(i => {
    if (i.fr || seen.has("p" + i.id)) return; seen.add("p" + i.id);
    const name = frOnce(i.name || ""), cat = i.cat === "Autre" ? guess(i.name, []).cat : i.cat;
    if (name || cat !== i.cat) putItem({ ...i, name: name || i.name, cat, fr: 1 });
  });
  Object.entries(codes).forEach(([k, c]) => {
    if (c.fr || seen.has("c" + k)) return; seen.add("c" + k);
    const name = frOnce(c.name || ""), cat = catKey(c.cat) === "Autre" ? guess(c.name, []).cat : catKey(c.cat);
    if (name || cat !== c.cat) saveCode(k, { ...c, name: name || c.name, cat, fr: 1 });
  });
}
function err(e) { console.error(e); $("mode").textContent = "⚠ Accès refusé par la base de données. Vérifie les règles Firestore (étape 2 du guide)."; }
const base = () => `familles/${fam.replace(/-/g, "")}`;
const put = (col, o) => { const { id, ...v } = o; return setDoc(doc(db, base() + "/" + col, id), v).catch(err); };
const del = (col, id) => deleteDoc(doc(db, base() + "/" + col, id)).catch(err);
const putItem = it => put("produits", it), delItem = id => del("produits", id);
const onList = name => courses.some(c => !c.done && c.text.toLowerCase() === String(name).toLowerCase());
function addCourse(text, extra = {}) {
  text = text.trim().slice(0, 80); if (!text) return false;
  if (onList(text)) return false;
  const c = { id: uid(), text, by: who, done: false, at: Date.now(), ...extra };
  courses.push(c); put("courses", c); render(); return true;
}
function addNote(text) {
  text = text.trim().slice(0, 120); if (!text) return false;
  const n = { id: uid(), text, by: who, done: false, at: Date.now() };
  notes.push(n); put("notes", n); render(); return true;
}
const saveCode = (c, v) => { c = cleanCode(c); if (!c) return; codes[c] = v; setDoc(doc(db, base() + "/codes", c), v).catch(() => {}); };

/* ---------- écran d'accueil ---------- */
const saveWho = v => { who = v.trim().slice(0, 30); store.set("gm_who", who || null); };
$("iWho").value = who; $("iWho").addEventListener("change", e => saveWho(e.target.value));
$("iWho2").addEventListener("change", e => saveWho(e.target.value));
$("bNew").onclick = () => { fam = newCode(); store.set("gm_fam", fam); start(); openFam(); };
$("bJoin").onclick = () => {
  const c = normCode($("iJoin").value);
  if (!c) { $("setupErr").textContent = "Le code doit avoir 12 lettres et chiffres, comme ABCD-EFGH-JK23."; return; }
  fam = c; store.set("gm_fam", c); start();
};

/* ---------- affichage ---------- */
function itemRow(i, showLoc) {
  const d = days(i.exp), L = LOCS[i.loc];
  const meta = [showLoc, d != null ? `<span class="${d <= 1 ? "x" : ""}">${expTxt(d)}</span>` : ""].filter(Boolean).join(" · ");
  return `<li class="it"><span class="tag" style="background:${L.c}"></span><span class="ico" aria-hidden="true">${CAT_ICON[i.cat]}</span><div><button class="nm" data-e="${esc(i.id)}">${esc(i.name)}<span class="meta">${meta}</span></button></div>
    <div class="qty"><button data-m="${esc(i.id)}" aria-label="Retirer un ${esc(i.name)}">−</button><output>${fmtQ(Number(i.qty) || 0)} ${esc((i.unit || "").replace(/\(.*?\)|\/aux/g, ""))}</output><button data-p="${esc(i.id)}" aria-label="Ajouter un ${esc(i.name)}">+</button></div></li>`;
}
function render() {
  const all = items.filter(i => i.qty > 0), out = items.filter(i => !(i.qty > 0));
  const inRoom = r => all.filter(i => LOCS[i.loc].r === r);
  $("sum").textContent = all.length ? `${all.length} produit${all.length > 1 ? "s" : ""} · ${inRoom("cuisine").length} cuisine · ${inRoom("cave").length} cave` : "Rien d'enregistré pour l'instant.";
  const tabs = [["tout", "Tout", all.length], ["cuisine", "🍳 Cuisine", inRoom("cuisine").length], ["cave", "🪜 Cave", inRoom("cave").length], ["courses", "🛒 Courses", courses.filter(c => !c.done).length], ["notes", "📝 Notes", notes.filter(n => !n.done).length]];
  $("tabs").innerHTML = tabs.map(([k, n, c]) => `<button class="tab" data-t="${k}" aria-pressed="${tab === k}">${n} <small>${c}</small></button>`).join("");
  const isRoom = tab in ROOMS;
  if (isRoom && sub && LOCS[sub].r !== tab) sub = "";
  $("subs").hidden = !isRoom;
  if (isRoom) $("subs").innerHTML = `<button class="sub" data-s="" aria-pressed="${!sub}">Tout</button>` + roomLocs(tab).map(k => `<button class="sub" data-s="${k}" aria-pressed="${sub === k}">${LOCS[k].n} <small>${all.filter(i => i.loc === k).length}</small></button>`).join("");
  const soon = all.filter(i => { const d = days(i.exp); return d != null && d <= 3; }).sort((a, b) => days(a.exp) - days(b.exp));
  $("soonBox").hidden = !soon.length;
  $("soon").innerHTML = soon.map(i => { const d = days(i.exp); return `<button class="chip${d < 0 ? " late" : ""}" data-e="${esc(i.id)}"><b>${CAT_ICON[i.cat]} ${esc(i.name)}</b><span>${esc(locName(i.loc))} · ${expTxt(d)}</span></button>`; }).join("");
  const isC = tab === "courses", isN = tab === "notes";
  $("vCourses").hidden = !isC; $("vNotes").hidden = !isN; $("list").hidden = isC || isN; $("q").hidden = isC || isN;
  if (isC) { renderCourses(out); return; }
  if (isN) { renderNotes(); return; }
  const q = $("q").value.trim().toLowerCase();
  let list = tab === "tout" ? all : all.filter(i => LOCS[i.loc].r === tab && (!sub || i.loc === sub));
  if (q) list = list.filter(i => (i.name || "").toLowerCase().includes(q) || i.cat.toLowerCase().includes(q));
  const byExp = (a, b) => { const x = days(a.exp), y = days(b.exp); if (x != null && y != null && x !== y) return x - y; if (x != null && y == null) return -1; if (y != null && x == null) return 1; return (a.name || "").localeCompare(b.name || "", "fr"); };
  const showLoc = i => tab === "tout" ? esc(locName(i.loc)) : !sub ? esc(LOCS[i.loc].n) : "";
  const html = CATS.map(([cat, ic]) => {
    const g = list.filter(i => i.cat === cat).sort(byExp);
    return g.length ? `<li class="grp">${ic} ${esc(cat)} <small>${g.length}</small></li>` + g.map(i => itemRow(i, showLoc(i))).join("") : "";
  }).join("");
  $("list").innerHTML = html || `<li class="empty"><b>${q ? "Aucun résultat" : "C'est vide ici"}</b>${q ? "Essaie un autre mot." : "Scanne un produit ou ajoute-le à la main pour commencer."}</li>`;
}

/* ---------- listes à cocher (courses et notes) ---------- */
function ago(t) { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} j`; }
function cRow(c, kind) {
  const by = c.done && c.doneBy ? `fait par ${esc(c.doneBy)}` : c.auto ? "fini dans l'inventaire" : c.by ? `ajouté par ${esc(c.by)}` : "ajouté";
  return `<li class="ci${c.done ? " done" : ""}"><button class="ck" data-ck="${kind}:${esc(c.id)}" aria-label="${c.done ? "Décocher" : "Cocher"} ${esc(c.text)}"><span>${c.done ? "✓" : ""}</span></button>
    <div><b>${esc(c.text)}${c.qty ? `<span class="qt">${esc(c.qty)}</span>` : ""}</b><small>${by} · ${ago(c.at || Date.now())}</small></div><button class="x" data-cx="${kind}:${esc(c.id)}" aria-label="Supprimer ${esc(c.text)}">×</button></li>`;
}
function renderCourses(out) {
  const todo = courses.filter(c => !c.done).sort((a, b) => (b.at || 0) - (a.at || 0)), done = courses.filter(c => c.done);
  $("cList").innerHTML = todo.length ? todo.map(c => cRow(c, "c")).join("") : `<li class="empty"><b>Liste vide</b>Ajoute ce dont tu as besoin : toute la famille le verra. Quand tu coches un article, l'app te propose de le ranger dans l'inventaire.</li>`;
  $("cDoneHd").hidden = !done.length; $("cDone").innerHTML = done.map(c => cRow(c, "c")).join("");
}
function renderNotes() {
  const todo = notes.filter(n => !n.done).sort((a, b) => (b.at || 0) - (a.at || 0)), done = notes.filter(n => n.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  $("nList").innerHTML = todo.length ? todo.map(n => cRow(n, "n")).join("") : `<li class="empty"><b>Aucune note</b>Un petit mot pour la famille, par exemple « Plus de PQ dans la salle de bain ». Coche-le quand c'est fait.</li>`;
  $("nDoneHd").hidden = !done.length; $("nDone").innerHTML = done.map(n => cRow(n, "n")).join("");
}
$("cForm").addEventListener("submit", e => { e.preventDefault(); const t = $("cText").value, qty = $("cQty").value.trim().slice(0, 15); if (addCourse(t, qty ? { qty } : {})) { $("cText").value = ""; $("cQty").value = ""; } else if (t.trim()) toast("C'est déjà sur la liste."); $("cText").focus(); });
$("nForm").addEventListener("submit", e => { e.preventDefault(); if (addNote($("nText").value)) $("nText").value = ""; $("nText").focus(); });
$("bClear").onclick = () => { courses.filter(c => c.done).forEach(c => del("courses", c.id)); courses = courses.filter(c => !c.done); render(); };
$("bNClear").onclick = () => { notes.filter(n => n.done).forEach(n => del("notes", n.id)); notes = notes.filter(n => !n.done); render(); };
document.addEventListener("click", e => {
  const ck = e.target.closest("[data-ck]"), cx = e.target.closest("[data-cx]");
  if (ck || cx) {
    const [kind, id] = (ck || cx).dataset[ck ? "ck" : "cx"].split(":"), col = kind === "n" ? "notes" : "courses", arr = kind === "n" ? notes : courses;
    const c = arr.find(x => x.id === id); if (!c) return;
    if (cx) { if (kind === "n") notes = notes.filter(x => x !== c); else courses = courses.filter(x => x !== c); del(col, c.id); render(); return; }
    c.done = !c.done; c.doneBy = c.done ? who : ""; c.doneAt = c.done ? Date.now() : 0; render(); put(col, { ...c });
    if (kind === "c" && c.done) storeBought(c);
  }
});
// Produit fini : une fenêtre demande tout de suite s'il faut le mettre sur la liste de courses.
let asked = null;
function askFinished(it) {
  if (onList(it.name)) { toast(`${it.name} est fini. Il est déjà sur la liste de courses.`); return; }
  asked = it;
  $("aIcon").textContent = CAT_ICON[it.cat] || "📦";
  $("aTitle").textContent = `${it.name} est fini`;
  $("ovAsk").hidden = false; setTimeout(() => $("aYes").focus(), 60);
}
const closeAsk = () => { $("ovAsk").hidden = true; asked = null; };
$("aYes").onclick = () => { const it = asked; closeAsk(); if (it && addCourse(it.name, { auto: true, itemId: it.id })) toast(`🛒 ${it.name} ajouté à la liste de courses.`); };
$("aNo").onclick = closeAsk;
$("ovAsk").addEventListener("click", e => { if (e.target === $("ovAsk")) closeAsk(); });
// Article acheté : on propose de le ranger, avec l'emplacement qu'il avait déjà si on le connaît.
function storeBought(c) {
  const low = c.text.toLowerCase();
  const it = items.find(i => i.id === c.itemId) || items.find(i => (i.name || "").toLowerCase() === low && !(i.qty > 0)) || items.find(i => (i.name || "").toLowerCase() === low);
  const n = parseFloat(String(c.qty || "").replace(",", ".")), g = guess(c.text, []);
  openForm(null, {
    name: it ? it.name : c.text, qty: n > 0 ? n : 1, loc: it?.loc || g.loc, cat: it?.cat || g.cat, unit: it?.unit, code: it?.code, reuse: it,
    title: "Ranger dans l'inventaire",
    note: it ? `Acheté ! D'habitude : ${locName(it.loc)}. Change si besoin, ou Annuler si tu ne veux pas le ranger.` : "Acheté ! Choisis où le ranger, ou Annuler si ça ne va pas dans l'inventaire."
  });
}

/* ---------- formulaire ---------- */
$("iCat").innerHTML = CATS.map(([n, i]) => `<option value="${esc(n)}">${i} ${esc(n)}</option>`).join("");
function segRender() {
  $("seg").innerHTML = Object.entries(ROOMS).map(([r, R]) => `<h3>${R.i} ${R.n}</h3><div class="seg">` + roomLocs(r).map(k => `<button type="button" data-l="${k}" aria-pressed="${curLoc === k}" style="${curLoc === k ? `background:${LOCS[k].c}` : ""}">${LOCS[k].n}</button>`).join("") + `</div>`).join("");
}
function note(t) { $("fNote").hidden = !t; $("fNote").textContent = t || ""; }
function openForm(it, pre = {}) {
  editing = it || null; reuse = pre.reuse || null; locTouched = false; const v = it || pre;
  $("fTitle").textContent = it ? "Modifier" : pre.title || "Ajouter un produit";
  $("iName").value = v.name || ""; $("iQty").value = v.qty ?? 1; $("iUnit").value = v.unit || "pièce(s)";
  $("iExp").value = it ? v.exp || "" : ""; $("iCat").value = catKey(v.cat); $("iCode").value = v.code || "";
  curLoc = v.loc ? locKey(v.loc) : sub || (tab in ROOMS ? roomLocs(tab)[0] : "cu_frigo"); segRender(); note(pre.note);
  $("bDel").hidden = !it; $("ovForm").hidden = false;
  setTimeout(() => (v.name ? $("iExp") : $("iName")).focus(), 60);
}
const closeForm = () => { $("ovForm").hidden = true; editing = null; reuse = null; };

$("form").addEventListener("submit", e => {
  e.preventDefault(); const name = $("iName").value.trim(); if (!name) return;
  const code = $("iCode").value.trim(), qty = Math.max(0, parseFloat($("iQty").value) || 0);
  const v = { name, loc: curLoc, qty, unit: $("iUnit").value, exp: $("iExp").value, cat: $("iCat").value, code, at: Date.now(), fr: 1 };
  let id = editing?.id;
  if (!editing && reuse) {
    // On réutilise la fiche existante (épuisée, ou encore en stock au même endroit) au lieu d'en créer une deuxième.
    if (!(reuse.qty > 0)) id = reuse.id;
    else if (reuse.loc === curLoc) { id = reuse.id; v.qty = (Number(reuse.qty) || 0) + qty; v.exp = v.exp || reuse.exp || ""; }
  }
  if (!id && !editing && code) { const s = items.find(i => i.code === code && i.loc === curLoc && (i.exp || "") === v.exp); if (s) { id = s.id; v.qty = (Number(s.qty) || 0) + qty; } }
  if (!id && !editing && !code) { const s = items.find(i => !(i.qty > 0) && i.name.toLowerCase() === name.toLowerCase() && i.loc === curLoc); if (s) id = s.id; }
  id = id || uid(); putItem({ id, ...v });
  if (code) saveCode(code, { name, unit: v.unit, cat: v.cat, loc: curLoc, fr: 1 });
  const finished = editing && editing.qty > 0 && v.qty === 0;
  closeForm();
  if (finished) askFinished({ id, ...v });
});
$("bDel").onclick = () => { if (!editing) return; const it = editing; delItem(it.id); closeForm(); toast(`${it.name} supprimé.`, [{ t: "Annuler", f: () => putItem(it) }]); };
$("bCancel").onclick = closeForm;
$("ovForm").addEventListener("click", e => { if (e.target === $("ovForm")) closeForm(); });
$("seg").addEventListener("click", e => { const b = e.target.closest("[data-l]"); if (b) { curLoc = b.dataset.l; locTouched = true; segRender(); } });
// Nom tapé à la main : on devine la catégorie (et l'emplacement si tu ne l'as pas déjà choisi). Tu peux toujours changer.
let locTouched = false;
$("iName").addEventListener("change", () => {
  if (editing || $("iCat").value !== "Autre") return;
  const g = guess($("iName").value, []);
  if (g.cat !== "Autre") { $("iCat").value = g.cat; if (g.loc && !locTouched) { curLoc = g.loc; segRender(); } }
});

/* ---------- reconnaître l'aliment : nom en français, catégorie, emplacement ----------
   Chaque ligne : [mot (allemand, italien, anglais ou français, sans accents), nom français (ou "" s'il est déjà en français), catégorie, emplacement].
   L'ordre compte : les mots plus précis d'abord (« apfelsaft » avant « apfel »). */
const C = { fro: "Fromage", lai: "Produits laitiers", oeu: "Œufs", via: "Viande & charcuterie", poi: "Poisson & fruits de mer", leg: "Légumes", fru: "Fruits", pai: "Pain & boulangerie", pla: "Plats préparés", pat: "Pâtes, riz & céréales", con: "Conserves & bocaux", sau: "Sauces & épices", suc: "Sucré & snacks", boi: "Boissons", vin: "Vin & alcool", sur: "Surgelés" };
const FR = "cu_frigo", PL = "cu_placard", CG = "cu_congel", CV = "ca_etag";
const FOODS = [
  // surgelés et plats préparés
  ["glace|glaces|speiseeis|gelato|ice ?cream", "Glace", "sur", CG], ["fischstabchen", "Bâtonnets de poisson", "sur", CG], ["tiefkuhl\\w*|surgel\\w*|frozen", "", "sur", CG],
  ["pizza|pizze", "Pizza", "pla", CG], ["lasagne|lasagnes", "Lasagnes", "pla", FR], ["suppe|zuppa|soup", "Soupe", "pla", PL], ["soupe|potage", "", "pla", PL], ["fertiggericht\\w*", "Plat préparé", "pla", FR], ["ravioli|tortellini|gnocchi", "", "pla", FR],
  // sucré
  ["milchschokolade", "Chocolat au lait", "suc", PL], ["schokolade|cioccolato|chocolate|schoggi", "Chocolat", "suc", PL], ["chocolat", "", "suc", PL], ["kuchen|torte", "Gâteau", "suc", FR], ["gateau|tarte", "", "suc", FR],
  ["guetzli|kekse|biscotti|cookies|biscuits?", "Biscuits", "suc", PL], ["chips|crisps", "Chips", "suc", PL], ["zucker|zucchero|sugar", "Sucre", "suc", PL], ["sucre|bonbons?", "", "suc", PL], ["honig|miele|honey", "Miel", "con", PL], ["miel", "", "con", PL],
  // boissons
  ["apfelsaft", "Jus de pomme", "boi", PL], ["orangensaft", "Jus d'orange", "boi", PL], ["saft|succo|juice", "Jus", "boi", PL], ["jus", "", "boi", PL],
  ["mineralwasser", "Eau minérale", "boi", PL], ["wasser|acqua|water", "Eau", "boi", PL], ["eau", "", "boi", PL], ["kaffee|caffe|coffee", "Café", "boi", PL], ["cafe", "", "boi", PL],
  ["tee|te|tea", "Thé", "boi", PL], ["tisane|infusion", "", "boi", PL], ["limonade|cola|eistee|ice ?tea|sirup|sirop", "", "boi", PL],
  ["rotwein", "Vin rouge", "vin", CV], ["weisswein", "Vin blanc", "vin", CV], ["wein|vino|wine", "Vin", "vin", CV], ["vin|prosecco|champagne|cidre|whisky|rhum|vodka|gin", "", "vin", CV], ["bier|birra|beer", "Bière", "vin", CV], ["biere", "", "vin", CV],
  // sauces et épices
  ["senf|senape|mustard", "Moutarde", "sau", PL], ["moutarde|ketchup|mayonnaise|mayo|pesto", "", "sau", FR], ["essig|aceto|vinegar", "Vinaigre", "sau", PL], ["vinaigre", "", "sau", PL],
  ["gewurz\\w*|spezie|spices?", "Épices", "sau", PL], ["epices?", "", "sau", PL], ["bouillon|brühe|bruhe|brodo", "Bouillon", "sau", PL], ["sauce|salsa", "Sauce", "sau", FR],
  // pain
  ["gipfeli|croissants?", "Croissants", "pai", PL], ["brotchen|semmel|weggli", "Petits pains", "pai", PL], ["zopf", "Tresse", "pai", PL], ["toastbrot|toast", "Pain toast", "pai", PL], ["brot|pane|bread", "Pain", "pai", PL], ["pain|baguette|tresse", "", "pai", PL],
  // pâtes, riz, céréales
  ["teigwaren|nudeln|pasta|noodles", "Pâtes", "pat", PL], ["spaghetti|penne|fusilli|macaroni|tagliatelle|cornettes", "", "pat", PL], ["pates", "", "pat", PL], ["reis|riso|rice", "Riz", "pat", PL], ["riz|risotto", "", "pat", PL],
  ["mehl|farina|flour", "Farine", "pat", PL], ["farine", "", "pat", PL], ["haferflocken", "Flocons d'avoine", "pat", PL], ["muesli|musli|birchermuesli|cornflakes|cereales?|cereals", "", "pat", PL], ["polenta|couscous|quinoa", "", "pat", PL],
  // conserves
  ["konfiture|marmelade|confettura|jam", "Confiture", "con", PL], ["confiture", "", "con", PL], ["konserve\\w*|dose", "Conserve", "con", PL], ["conserve", "", "con", PL],
  // poisson
  ["thunfisch|tonno|tuna", "Thon", "con", PL], ["thon", "", "con", PL], ["raucherlachs", "Saumon fumé", "poi", FR], ["lachs|salmone|salmon", "Saumon", "poi", FR], ["saumon", "", "poi", FR], ["forelle\\w*|trota", "Truite", "poi", FR], ["truite", "", "poi", FR],
  ["crevetten|garnelen|gamberi|shrimps?|prawns?", "Crevettes", "poi", FR], ["crevettes?", "", "poi", FR], ["fisch|pesce|fish", "Poisson", "poi", FR], ["poisson|cabillaud|colin|sardines?|maquereau|moules", "", "poi", FR],
  // viande et charcuterie
  ["vorderschinken", "Jambon d'épaule", "via", FR], ["hinterschinken|kochschinken", "Jambon", "via", FR], ["rohschinken|prosciutto crudo|crudo", "Jambon cru", "via", FR], ["schinken|prosciutto|ham", "Jambon", "via", FR], ["jambon", "", "via", FR],
  ["bundnerfleisch|trockenfleisch", "Viande séchée", "via", FR], ["speck|bacon|pancetta", "Lard", "via", FR], ["lard|lardons", "", "via", FR], ["aufschnitt", "Charcuterie", "via", FR], ["charcuterie", "", "via", FR],
  ["bratwurst", "Saucisse à rôtir", "via", FR], ["cervelat|cervelas", "Cervelas", "via", FR], ["wienerli|wiener|wurstchen|wurst|salsiccia|sausages?", "Saucisse", "via", FR], ["saucisses?|saucisson|salami|chorizo", "", "via", FR],
  ["hackfleisch|gehacktes|macinata", "Viande hachée", "via", FR], ["rindfleisch|rind|manzo|beef", "Bœuf", "via", FR], ["boeuf|steak|entrecote", "", "via", FR], ["schweinefleisch|schwein|maiale|pork", "Porc", "via", FR], ["porc", "", "via", FR],
  ["pouletbrust|hahnchen|huhn|pollo|chicken|poulet", "Poulet", "via", FR], ["volaille", "", "via", FR], ["truthahn|trute|tacchino|turkey", "Dinde", "via", FR], ["dinde", "", "via", FR], ["kalb\\w*|vitello|veal", "Veau", "via", FR], ["veau", "", "via", FR],
  ["lamm|agnello|lamb", "Agneau", "via", FR], ["agneau", "", "via", FR], ["fleisch|carne|meat", "Viande", "via", FR], ["viande|escalope|cordon bleu", "", "via", FR],
  // fromage
  ["huttenkase|cottage", "Cottage cheese", "fro", FR], ["frischkase", "Fromage frais", "fro", FR], ["reibkase|parmesan|sbrinz|grana", "Fromage râpé", "fro", FR], ["kase|kaese|formaggio|cheese", "Fromage", "fro", FR],
  ["fromage|gruyere|emmentaler?|appenzeller|raclette|tilsiter|vacherin|tete de moine|mozzarella|parmigiano|feta|brie|camembert|gorgonzola|mascarpone|ricotta|tomme|comte|cheddar", "", "fro", FR],
  // produits laitiers
  ["joghurt|jogurt|yogurt|yoghurt|yogourt|yaourt|yoghourt", "Yogourt", "lai", FR], ["butter|burro", "Beurre", "lai", FR], ["beurre", "", "lai", FR], ["rahm|sahne|panna|cream", "Crème", "lai", FR], ["creme", "", "lai", FR],
  ["quark", "Séré", "lai", FR], ["sere", "", "lai", FR], ["vollmilch", "Lait entier", "lai", FR], ["milch|latte|milk", "Lait", "lai", FR], ["lait", "", "lai", FR],
  ["eier|ei|uova|eggs?", "Œufs", "oeu", FR], ["oeufs?", "", "oeu", FR],
  // légumes
  ["kartoffeln?|patate|potatoes?", "Pommes de terre", "leg", PL], ["pommes de terre", "", "leg", PL], ["karotten|rubli|ruebli|carote|carrots?", "Carottes", "leg", FR], ["carottes?", "", "leg", FR],
  ["tomaten|pomodori|tomatoes", "Tomates", "leg", FR], ["tomates?", "", "leg", FR], ["zwiebeln?|cipolle|onions?", "Oignons", "leg", PL], ["oignons?|ail|echalotes?", "", "leg", PL], ["gurken?|cetriolo|cucumber", "Concombre", "leg", FR], ["concombres?", "", "leg", FR],
  ["spinat|spinaci|spinach", "Épinards", "leg", FR], ["epinards", "", "leg", FR], ["brokkoli|broccoli", "Brocoli", "leg", FR], ["brocolis?", "", "leg", FR], ["pilze|funghi|mushrooms?", "Champignons", "leg", FR], ["champignons?", "", "leg", FR],
  ["lauch", "Poireau", "leg", FR], ["poireaux?", "", "leg", FR], ["zucchetti|zucchini", "Courgettes", "leg", FR], ["courgettes?", "", "leg", FR], ["salat|insalata|lettuce|salad", "Salade", "leg", FR], ["salade|laitue|roquette", "", "leg", FR],
  ["gemuse|verdure|vegetables", "Légumes", "leg", FR], ["legumes|poivrons?|aubergines?|choux?|haricots|petits pois", "", "leg", FR],
  // fruits
  ["erdbeeren|fragole|strawberr\\w+", "Fraises", "fru", FR], ["fraises?", "", "fru", FR], ["himbeeren", "Framboises", "fru", FR], ["heidelbeeren", "Myrtilles", "fru", FR], ["beeren", "Baies", "fru", FR], ["framboises?|myrtilles?", "", "fru", FR],
  ["apfel|mele|apples?", "Pommes", "fru", PL], ["pommes?", "", "fru", PL], ["birnen?|pere|pears?", "Poires", "fru", PL], ["poires?", "", "fru", PL], ["bananen?|banane|bananas?", "Bananes", "fru", PL], ["bananes?", "", "fru", PL],
  ["orangen|arance|oranges?", "Oranges", "fru", PL], ["zitronen?|limoni|lemons?", "Citrons", "fru", PL], ["citrons?", "", "fru", PL], ["trauben|uva|grapes", "Raisin", "fru", PL], ["raisins?|kiwis?|abricots?|peches?|cerises?|prunes?|mangue|ananas|melon", "", "fru", PL],
  ["fruchte|frutta|fruits?", "Fruits", "fru", PL],
  // en dernier : mots qui accompagnent souvent un autre aliment (« Thunfisch in Öl » est du thon, pas de l'huile)
  ["olivenol|olio|oil|ol", "Huile", "sau", PL], ["huile", "", "sau", PL], ["salz|sale|salt", "Sel", "sau", PL], ["sel", "", "sau", PL], ["pfeffer|pepe|pepper", "Poivre", "sau", PL], ["poivre", "", "sau", PL]
].map(([p, fr, c, loc]) => {
  // Pour les mots composés, on ne cherche que les mots d'au moins 5 lettres (sinon « ol » trouverait de l'huile partout).
  const long = p.split("|").filter(a => a.replace(/\\w\*|[?\\]/g, "").length >= 5);
  return { re: new RegExp("^(?:" + p + ")$"), part: long.length ? new RegExp(long.join("|")) : null, fr, cat: C[c], loc };
});

const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss");
const capital = s => s.charAt(0).toUpperCase() + s.slice(1);
// Cherche l'aliment dans le nom : d'abord un mot entier (ou deux mots, comme « pommes de terre »), puis un morceau de mot composé allemand (« Vorderschinken »).
function findFood(name) {
  const words = norm(name).split(/[^a-z0-9]+/).filter(Boolean);
  const pairs = words.flatMap((w, i) => [i + 2 < words.length ? `${w} ${words[i + 1]} ${words[i + 2]}` : null, i + 1 < words.length ? `${w} ${words[i + 1]}` : null, w]).filter(Boolean);
  for (const f of FOODS) { const w = pairs.find(x => f.re.test(x)); if (w) return { ...f, word: w, exact: true }; }
  for (const f of FOODS) { const w = f.part && words.find(x => x.length > 4 && f.part.test(x)); if (w) return { ...f, word: w, exact: false }; }
  return null;
}
// Met le nom en français quand il ne l'est pas : « Vorderschinken Terrasuisse » → « Jambon d'épaule Terrasuisse ».
function frenchName(name) {
  const f = findFood(name); if (!f || !f.fr) return name;
  const tokens = name.trim().split(/\s+/), n = f.word.split(" ").length, key = t => norm(t).replace(/[^a-z0-9]/g, "");
  const k = tokens.findIndex((t, i) => tokens.slice(i, i + n).map(key).join(" ") === f.word);
  if (k < 0) return name;
  tokens.splice(k, n, f.exact ? f.fr : `${f.fr} (${tokens[k]})`);
  return capital(tokens.join(" "));
}
function guessTags(tags = []) {
  const t = tags.join(" ");
  return /frozen/.test(t) ? "Surgelés"
    : /cheeses/.test(t) ? "Fromage"
    : /yogurts|milks|butters|creams|dairies|desserts-lactes/.test(t) ? "Produits laitiers"
    : /eggs/.test(t) ? "Œufs"
    : /fishes|seafood|fish-and-seafood/.test(t) ? "Poisson & fruits de mer"
    : /hams|sausages|charcuteries|salamis|bacons|meats|poultries/.test(t) ? "Viande & charcuterie"
    : /meals|prepared-dishes|pizzas|soups/.test(t) ? "Plats préparés"
    : /vegetables|legumes|salads/.test(t) ? "Légumes"
    : /fruits/.test(t) ? "Fruits"
    : /breads|viennoiseries|pastries/.test(t) ? "Pain & boulangerie"
    : /wines|beers|alcoholic|spirits|ciders/.test(t) ? "Vin & alcool"
    : /beverages|waters|juices|sodas|coffees|teas/.test(t) ? "Boissons"
    : /pastas|rices|cereals|breakfast|flours/.test(t) ? "Pâtes, riz & céréales"
    : /canned|jams|preserves|spreads/.test(t) ? "Conserves & bocaux"
    : /sauces|condiments|spices|oils|vinegars/.test(t) ? "Sauces & épices"
    : /snacks|chocolates|sweets|biscuits|confectioneries|cakes/.test(t) ? "Sucré & snacks"
    : null;
}
const LOC_OF = { "Surgelés": CG, "Vin & alcool": CV, "Fromage": FR, "Produits laitiers": FR, "Œufs": FR, "Viande & charcuterie": FR, "Poisson & fruits de mer": FR, "Légumes": FR, "Plats préparés": FR };
// Catégorie et emplacement : d'abord d'après le nom, sinon d'après les catégories d'Open Food Facts.
function guess(name, tags) {
  const f = findFood(name);
  if (f) return { cat: f.cat, loc: f.loc };
  const cat = guessTags(tags);
  return cat ? { cat, loc: LOC_OF[cat] || PL } : { cat: "Autre", loc: null };
}
async function lookup(code) {
  const k = cleanCode(code);
  if (codes[k]) return { ...codes[k], src: "famille" };
  try {
    const ctl = new AbortController(); setTimeout(() => ctl.abort(), 6000);
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${k}.json?fields=product_name_fr,generic_name_fr,product_name,brands,categories_tags`, { signal: ctl.signal });
    const j = await r.json(); const p = j.product;
    if (j.status === 1 && p && (p.product_name_fr || p.product_name)) {
      const brand = (p.brands || "").split(",")[0].trim();
      const orig = (p.product_name || "").trim(), fr = (p.product_name_fr || "").trim();
      let name = fr || frenchName(orig);
      if (brand && !norm(name).includes(norm(brand))) name += " " + brand;
      return { name: name.slice(0, 80), ...guess(`${fr} ${orig} ${p.generic_name_fr || ""}`, p.categories_tags), src: "off" };
    }
  } catch (e) {}
  return null;
}
async function handleCode(code) {
  closeCam();
  openForm(null, { code, note: "Recherche du produit…" });
  const p = await lookup(code);
  const inStock = items.find(i => i.code === code && i.qty > 0);
  if (p) {
    $("iName").value = p.name || ""; if (p.unit) $("iUnit").value = p.unit; $("iCat").value = catKey(p.cat); curLoc = p.loc ? locKey(p.loc) : curLoc; segRender();
    note(inStock ? `Déjà en stock (${fmtQ(inStock.qty)}). Enregistrer en ajoute un.` : p.src === "off" ? "Produit trouvé. Vérifie le nom, l'emplacement, et ajoute la date si tu veux." : "Produit connu. Ajoute la date si tu veux.");
    $("iExp").focus();
  } else { note("Produit inconnu : donne-lui un nom, l'app s'en souviendra pour toute la famille."); $("iName").focus(); }
}

/* ---------- caméra ---------- */
let reader = null, camOn = false;
async function openCam() {
  if (!window.ZXing) { toast("Le scanner charge encore, réessaie dans un instant."); return; }
  $("vCam").hidden = false; $("camMsg").textContent = "Vise le code-barres"; camOn = true;
  const hints = new Map(); const F = ZXing.BarcodeFormat;
  hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128, F.QR_CODE]);
  reader = new ZXing.BrowserMultiFormatReader(hints, 250);
  try {
    await reader.decodeFromConstraints({ video: { facingMode: "environment" } }, $("video"), (res) => {
      if (res && camOn) { camOn = false; if (navigator.vibrate) navigator.vibrate(60); const t = res.getText(); const fc = normCode((t.match(/famille=([A-Za-z0-9-]+)/) || [])[1]); fc ? (closeCam(), toast("C'est un QR code d'invitation, pas un produit.")) : handleCode(t); }
    });
  } catch (e) { $("camMsg").textContent = "Caméra inaccessible. Autorise la caméra pour ce site dans les réglages, ou tape le code."; }
}
function closeCam() { camOn = false; try { reader?.reset(); } catch (e) {} $("vCam").hidden = true; }
$("bScan").onclick = openCam;
$("bAdd").onclick = () => openForm(null);
$("bCamClose").onclick = closeCam;
$("bCamManual").onclick = () => { closeCam(); openForm(null, { note: "Tape le nombre sous le code-barres dans le dernier champ, ou remplis simplement le nom." }); setTimeout(() => $("iCode").focus(), 80); };
$("iCode").addEventListener("change", async () => { const c = $("iCode").value.trim(); if (c.length >= 8 && !$("iName").value) { const p = await lookup(c); if (p) { $("iName").value = p.name; $("iCat").value = catKey(p.cat); curLoc = p.loc ? locKey(p.loc) : curLoc; segRender(); note("Produit trouvé."); } } });

/* ---------- partage famille ---------- */
function openFam() {
  $("famCode").textContent = fam; $("iWho2").value = who; $("qr").innerHTML = "";
  if (window.qrcode) { const q = qrcode(0, "M"); q.addData(inviteLink(fam)); q.make(); $("qr").innerHTML = q.createImgTag(6, 0); }
  $("ovFam").hidden = false;
}
$("bFam").onclick = openFam;
$("bFamClose").onclick = () => $("ovFam").hidden = true;
$("ovFam").addEventListener("click", e => { if (e.target === $("ovFam")) $("ovFam").hidden = true; });
$("bCopy").onclick = async () => { const l = inviteLink(fam); try { if (navigator.share) await navigator.share({ title: "Notre garde-manger", text: "Rejoins l'inventaire de la famille :", url: l }); else { await navigator.clipboard.writeText(l); toast("Lien copié !"); } } catch (e) {} };
$("bLeave").onclick = () => { if ($("bLeave").dataset.sure) { store.set("gm_fam", null); location.reload(); } else { $("bLeave").dataset.sure = "1"; $("bLeave").textContent = "Appuie encore pour confirmer (l'inventaire reste pour les autres)"; } };

/* ---------- liste et boutons ---------- */
$("q").addEventListener("input", render);
$("tabs").addEventListener("click", e => { const b = e.target.closest("[data-t]"); if (b) { tab = b.dataset.t; sub = ""; store.set("gm_tab", tab); store.set("gm_sub", null); render(); } });
$("subs").addEventListener("click", e => { const b = e.target.closest("[data-s]"); if (b) { sub = b.dataset.s; store.set("gm_sub", sub || null); render(); } });
document.addEventListener("click", e => {
  const ed = e.target.closest("[data-e]"), p = e.target.closest("[data-p]"), m = e.target.closest("[data-m]");
  if (ed) { const it = items.find(i => i.id === ed.dataset.e); if (it) openForm(it); }
  if (p || m) {
    const it = items.find(i => i.id === (p ? p.dataset.p : m.dataset.m)); if (!it) return;
    const q = Math.max(0, (Number(it.qty) || 0) + (p ? 1 : -1)); it.qty = q; render(); putItem({ ...it, at: Date.now() });
    if (q === 0 && m) askFinished(it);
  }
});
document.addEventListener("keydown", e => { if (e.key === "Escape") { closeForm(); closeCam(); closeAsk(); $("ovFam").hidden = true; } });

/* ---------- petit message en bas, avec jusqu'à deux boutons ---------- */
let tt, tActs = [];
function toast(msg, acts = [], ms = 5000) {
  tActs = acts; $("tMsg").textContent = msg;
  ["tA", "tB"].forEach((id, k) => { $(id).hidden = !acts[k]; $(id).textContent = acts[k]?.t || ""; });
  $("toast").hidden = false; clearTimeout(tt); tt = setTimeout(() => $("toast").hidden = true, ms);
}
["tA", "tB"].forEach((id, k) => $(id).onclick = () => { const a = tActs[k]; $("toast").hidden = true; tActs = []; a?.f(); });

/* ---------- installation hors ligne ---------- */
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
