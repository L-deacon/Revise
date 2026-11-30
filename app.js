"use strict";

/* =====================================================================
   Revise: flashcards + revision games.
   Everything is saved in THIS browser (localStorage). To move your
   stuff between phone and PC use the Backup page (the ⋯ button).
   ===================================================================== */

const STORE_KEY = "revise.v1";
const DAY = 24 * 60 * 60 * 1000;

const app = document.getElementById("app");
const titleEl = document.getElementById("title");
const backBtn = document.getElementById("backBtn");
const menuBtn = document.getElementById("menuBtn");

let db = loadDb();
let session = null;   // the study session that's running right now
let timers = [];      // setInterval ids, cleared whenever the page changes

/* ---------------------------------------------------------------------
   Saving + loading
   --------------------------------------------------------------------- */
function loadDb() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      return upgradeDb(JSON.parse(raw));
    }
  } catch (e) {
    console.warn("Couldn't read saved data", e);
  }
  return upgradeDb(seedDb());
}

function upgradeDb(data) {
  if (!data || !Array.isArray(data.decks)) {
    data = { decks: [] };
  }
  if (!data.stats) { data.stats = { days: [], reviews: 0, lastBackup: 0 }; }
  if (!Array.isArray(data.stats.days)) { data.stats.days = []; }
  if (!data.settings) { data.settings = { reverse: false, density: 0.3 }; }
  data.decks.forEach(d => {
    if (!Array.isArray(d.cards)) { d.cards = []; }
    if (!Array.isArray(d.notes)) { d.notes = []; }
  });
  return data;
}

function saveDb() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(db));
  } catch (e) {
    toast("Couldn't save! Storage might be full or blocked.");
  }
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function seedDb() {
  const c = (front, back) => ({ id: uid(), front, back, updated: Date.now() });
  return {
    decks: [{
      id: uid(),
      name: "AM2 sample (delete me whenever)",
      cards: [
        c("What is normalisation?", "Storing each fact once and pointing to it with a key, so data can't get out of sync."),
        c("First normal form (1NF)", "One value per box, no repeating groups like Treatment1/2/3, and a primary key."),
        c("Second normal form (2NF)", "Every column depends on the whole key, not just part of it."),
        c("Third normal form (3NF)", "No column depends on a non-key column. The key, the whole key, nothing but the key."),
        c("Document database (example?)", "MongoDB. Records stored like JSON, and each one can look different."),
        c("Key-value database (example?)", "Redis. Look up a value by its key. Great for caching."),
        c("Graph database (example?)", "Neo4j. Stores things and the links between them."),
        c("Wide-column database (example?)", "Cassandra. Huge amounts of data spread over many servers."),
        c("Unit test", "Checks one small piece of code on its own with no database. Fast and pinpoints the problem."),
        c("Integration test", "Checks parts working together, e.g. save to SQL then reload. Slower but catches problems between parts."),
        c("Arrange, Act, Assert", "Set things up, call the method, check the result."),
        c("NUnit vs xUnit", "xUnit makes a fresh test class instance for every test. NUnit makes one per class, so shared fields can leak between tests.")
      ],
      notes: [
        {
          id: uid(),
          title: "Normalisation",
          text: "Normalisation means storing each [fact] once and pointing to it with a [key], so the data can't get out of [sync]. " +
            "First normal form means one value per box, no [repeating groups], and a [primary key]. " +
            "Second normal form means every column depends on the [whole key]. " +
            "Third normal form means nothing depends on a [non-key] column. " +
            "The trade-off is more [joins] when you read the data back.",
          updated: Date.now()
        },
        {
          id: uid(),
          title: "Unit vs integration tests",
          text: "A unit test checks one small piece of code on its own, without a database. It is fast and points straight at the problem. " +
            "An integration test checks several parts working together, for example saving a treatment plan name to SQL Server and loading it back. " +
            "It is slower and harder to pinpoint, but it catches problems between the parts that unit tests miss.",
          updated: Date.now()
        }
      ]
    }],
    stats: { days: [], reviews: 0, lastBackup: 0 },
    settings: { reverse: false, density: 0.3 }
  };
}

/* ---------------------------------------------------------------------
   Little helpers
   --------------------------------------------------------------------- */
function $(sel, root) { return (root || document).querySelector(sel); }
function $all(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }

function esc(s) {
  const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(s).replace(/[&<>"']/g, ch => map[ch]);
}

// Escape, then keep line breaks
function fmt(s) { return esc(s).replace(/\n/g, "<br>"); }

function plural(n, word) {
  if (n === 1) { return n + " " + word; }
  return n + " " + word + "s";
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = a[i];
    a[i] = a[j];
    a[j] = tmp;
  }
  return a;
}

// "Café, Tests!" -> "cafe tests"
function norm(s) {
  return String(s)
    .toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// How many single-letter edits to turn a into b (typo checker)
function levenshtein(a, b) {
  if (a === b) { return 0; }
  if (!a.length) { return b.length; }
  if (!b.length) { return a.length; }
  let prev = [];
  for (let j = 0; j <= b.length; j++) { prev.push(j); }
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      let cost = 1;
      if (a[i - 1] === b[j - 1]) { cost = 0; }
      cur.push(Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost));
    }
    prev = cur;
  }
  return prev[b.length];
}

function similarity(a, b) {
  const longest = Math.max(a.length, b.length);
  if (longest === 0) { return 1; }
  return 1 - levenshtein(a, b) / longest;
}

const STOP = new Set(("the a an and or but of to in on at for with is are was were be been being it its this that " +
  "these those as by from into so than then them they their there what which who whom will would can could " +
  "not no yes you your we our us i me my he she his her has have had do does did just also more most very " +
  "each one any all if when where how why about out up down over only own same such too should may might " +
  "must like e g eg ie etc get got gets cant dont doesnt isnt arent wont its thats").split(" "));

// Rough word "root" so "tests"/"test" and "normalise"/"normalisation" count as the same
function stem(word) {
  let w = word;
  if (w.length > 3 && w.endsWith("s")) { w = w.slice(0, -1); }
  if (w.length > 5) { w = w.slice(0, 5); }
  return w;
}

function isKeyword(word) {
  return word.length > 2 && !STOP.has(word);
}

function keywordStems(text) {
  const out = new Set();
  norm(text).split(" ").forEach(w => {
    if (isKeyword(w)) { out.add(stem(w)); }
  });
  return out;
}

function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { el.hidden = true; }, 2600);
}

function go(path) { location.hash = "#" + path; }

function setHeader(title, backPath) {
  titleEl.textContent = title;
  document.title = title + " · Revise";
  if (backPath === null) {
    backBtn.hidden = true;
    backBtn.onclick = null;
  } else {
    backBtn.hidden = false;
    backBtn.onclick = () => go(backPath);
  }
}

function findDeck(id) { return db.decks.find(d => d.id === id); }

function progressBar(done, total) {
  let pct = 0;
  if (total > 0) { pct = Math.round((done / total) * 100); }
  return `<div class="progress"><div class="bar"><i style="width:${pct}%"></i></div><span>${done} / ${total}</span></div>`;
}

function clearTimers() {
  timers.forEach(t => clearInterval(t));
  timers = [];
}

// In notes, [word] marks a gap. Write \[Test\] for real square brackets
// (e.g. NUnit attributes). These swap them out of the way and back again.
function protectEscapes(text) { return text.replace(/\\\[/g, "\u0001").replace(/\\\]/g, "\u0002"); }
function restoreEscapes(text) { return text.replace(/\u0001/g, "[").replace(/\u0002/g, "]"); }

function stripBrackets(text) {
  return restoreEscapes(protectEscapes(text).replace(/\[([^\]]+)\]/g, "$1"));
}

/* ---------------------------------------------------------------------
   Streak (days you studied in a row)
   --------------------------------------------------------------------- */
function dayKey(date) {
  const d = date || new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function markStudied() {
  const k = dayKey();
  if (!db.stats.days.includes(k)) {
    db.stats.days.push(k);
    db.stats.days = db.stats.days.slice(-400);
  }
  db.stats.reviews = (db.stats.reviews || 0) + 1;
  saveDb();
}

function currentStreak() {
  const days = new Set(db.stats.days);
  const d = new Date();
  if (!days.has(dayKey(d))) { d.setDate(d.getDate() - 1); }
  let n = 0;
  while (days.has(dayKey(d))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

/* ---------------------------------------------------------------------
   Spaced repetition (a simple version of what Anki does)
   Again = see it again in a minute. Hard/Good/Easy push it further away.
   --------------------------------------------------------------------- */
function isDue(card, now) {
  if (!card.due) { return true; }
  return card.due <= now;
}

function nextIntervalDays(card, rating) {
  if (rating === 0) { return 0; }
  const ease = card.ease || 2.5;
  const interval = card.interval || 0;
  if (!card.reps) {
    if (rating === 3) { return 4; }
    return 1;
  }
  if (rating === 1) { return Math.max(1, Math.round(interval * 1.2)); }
  if (rating === 2) { return Math.max(2, Math.round(interval * ease)); }
  return Math.max(4, Math.round(interval * ease * 1.3));
}

function schedule(card, rating) {
  const now = Date.now();
  let ease = card.ease || 2.5;
  if (rating === 0) {
    card.reps = 0;
    card.lapses = (card.lapses || 0) + 1;
    card.interval = 0;
    card.ease = Math.max(1.3, ease - 0.2);
    card.due = now + 60 * 1000;
  } else {
    const days = nextIntervalDays(card, rating);
    if (rating === 1) { ease = Math.max(1.3, ease - 0.15); }
    if (rating === 3) { ease = ease + 0.15; }
    card.ease = ease;
    card.interval = days;
    card.reps = (card.reps || 0) + 1;
    card.due = now + days * DAY;
  }
  card.updated = now;
}

function intervalLabel(days) {
  if (days === 0) { return "<1m"; }
  if (days < 30) { return days + "d"; }
  if (days < 365) { return Math.round(days / 30) + "mo"; }
  return (days / 365).toFixed(1) + "y";
}

function dueText(card, now) {
  if (!card.reps && !card.due) { return "new"; }
  if (isDue(card, now)) { return "due now"; }
  const days = Math.ceil((card.due - now) / DAY);
  if (days <= 1) { return "due tomorrow"; }
  return "due in " + days + " days";
}

/* ---------------------------------------------------------------------
   Router: the bit after # in the address decides which page shows
   --------------------------------------------------------------------- */
function routeParts() {
  return location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
}

function render() {
  clearTimers();
  session = null;
  window.scrollTo(0, 0);
  const p = routeParts();

  if (p.length === 0) { renderHome(); return; }
  if (p[0] === "backup") { renderBackup(); return; }
  if (p[0] === "deck") {
    const deck = findDeck(p[1]);
    if (!deck) { go("/"); return; }
    const page = p[2];
    if (!page) { renderDeck(deck); return; }
    if (page === "cards") { renderCards(deck); return; }
    if (page === "card") { renderCardEditor(deck, p[3]); return; }
    if (page === "bulk") { renderBulk(deck); return; }
    if (page === "notes") { renderNotes(deck); return; }
    if (page === "note") { renderNoteEditor(deck, p[3]); return; }
    if (page === "pick") { renderNotePicker(deck, p[3]); return; }
    if (page === "study") { startStudy(deck, p[3], p[4]); return; }
  }
  go("/");
}

window.addEventListener("hashchange", render);
menuBtn.addEventListener("click", () => go("/backup"));

// One keyboard listener; each study mode plugs its own handler in
document.addEventListener("keydown", e => {
  if (session && session.onKey) { session.onKey(e); }
});

function isTyping(e) {
  const tag = e.target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/* ---------------------------------------------------------------------
   Home
   --------------------------------------------------------------------- */
function renderHome() {
  setHeader("Revise", null);
  const now = Date.now();
  let html = "";

  const streak = currentStreak();
  if (streak > 0) {
    let msg = "Keep it going today!";
    if (db.stats.days.includes(dayKey())) { msg = "Done today. Absolute W."; }
    html += `<div class="streak"><span style="font-size:1.8rem">🔥</span><div><b>${plural(streak, "day")}</b><div class="small">${msg}</div></div></div>`;
  }

  if (db.decks.length === 0) {
    html += `<div class="empty">No subjects yet. Make one to start adding cards and notes.</div>`;
  }

  html += `<div class="list two-up">`;
  db.decks.forEach(d => {
    const due = d.cards.filter(c => isDue(c, now)).length;
    let badge = `<span class="badge">${due} due</span>`;
    if (due === 0) { badge = `<span class="badge done">✓ done</span>`; }
    if (d.cards.length === 0) { badge = ""; }
    html += `<a class="deck-row" href="#/deck/${d.id}">
      <div><div class="deck-name">${esc(d.name)}</div>
      <div class="muted small">${plural(d.cards.length, "card")} · ${plural(d.notes.length, "note")}</div></div>
      ${badge}</a>`;
  });
  html += `</div><button class="btn primary block" id="newDeck">+ New subject</button>`;

  app.innerHTML = html;
  $("#newDeck").onclick = () => {
    const name = prompt("Name your new subject (e.g. AM2, Databases, Testing)");
    if (name && name.trim()) {
      const d = { id: uid(), name: name.trim(), cards: [], notes: [] };
      db.decks.push(d);
      saveDb();
      go("/deck/" + d.id);
    }
  };
}

/* ---------------------------------------------------------------------
   Subject (deck) page: pick how to revise
   --------------------------------------------------------------------- */
const MODES = [
  { id: "flash", icon: "🃏", name: "Flashcards", desc: "Flip, rate yourself. Tricky ones come back sooner.", needs: "cards", min: 1 },
  { id: "write", icon: "✍️", name: "Write it", desc: "See the question, type the answer from memory.", needs: "cards", min: 1 },
  { id: "quiz", icon: "🅰️", name: "Multiple choice", desc: "Pick the right answer out of four.", needs: "cards", min: 2 },
  { id: "match", icon: "🧩", name: "Match up", desc: "Race the clock pairing questions with answers.", needs: "cards", min: 2 },
  { id: "gaps", icon: "🕳️", name: "Fill the gaps", desc: "Your notes with key words blanked out.", needs: "notes", min: 1 },
  { id: "letters", icon: "🔤", name: "First letters", desc: "Just the first letter of each word. Learn long answers word for word.", needs: "notes", min: 1 },
  { id: "blurt", icon: "🧠", name: "Blurt", desc: "Write everything you remember, then see what you missed.", needs: "notes", min: 1 }
];

function modeTile(deck, m) {
  let have = deck.cards.length;
  let what = "card";
  if (m.needs === "notes") {
    have = deck.notes.length;
    what = "note";
  }
  if (have < m.min) {
    return `<div class="mode disabled"><span class="ico">${m.icon}</span><span class="name">${m.name}</span>
      <span class="desc">Add ${plural(m.min - have, what)} first.</span></div>`;
  }
  let href = `#/deck/${deck.id}/study/${m.id}`;
  if (m.needs === "notes" && deck.notes.length > 1) { href = `#/deck/${deck.id}/pick/${m.id}`; }
  if (m.needs === "notes" && deck.notes.length === 1) { href = `#/deck/${deck.id}/study/${m.id}/${deck.notes[0].id}`; }
  return `<a class="mode" href="${href}"><span class="ico">${m.icon}</span><span class="name">${m.name}</span><span class="desc">${m.desc}</span></a>`;
}

function renderDeck(deck) {
  setHeader(deck.name, "/");
  const now = Date.now();
  const due = deck.cards.filter(c => isDue(c, now)).length;

  let html = `<div class="stats">
    <div class="stat"><b>${due}</b><span>due today</span></div>
    <div class="stat"><b>${deck.cards.length}</b><span>cards</span></div>
    <div class="stat"><b>${deck.notes.length}</b><span>notes</span></div>
  </div>`;

  html += `<h2>Short answers <span class="muted small">(cards)</span></h2><div class="modes">`;
  MODES.filter(m => m.needs === "cards").forEach(m => { html += modeTile(deck, m); });
  html += `</div><h2>Long answers <span class="muted small">(notes)</span></h2><div class="modes">`;
  MODES.filter(m => m.needs === "notes").forEach(m => { html += modeTile(deck, m); });
  html += `</div>`;

  html += `<h2>Your stuff</h2>
    <div class="row">
      <a class="btn" href="#/deck/${deck.id}/cards">🃏 Cards (${deck.cards.length})</a>
      <a class="btn" href="#/deck/${deck.id}/notes">📝 Notes (${deck.notes.length})</a>
    </div>
    <div class="row" style="margin-top:10px">
      <button class="btn ghost" id="rename">Rename subject</button>
      <button class="btn ghost danger" id="del">Delete subject</button>
    </div>`;

  app.innerHTML = html;

  $("#rename").onclick = () => {
    const name = prompt("New name", deck.name);
    if (name && name.trim()) {
      deck.name = name.trim();
      saveDb();
      render();
    }
  };
  $("#del").onclick = () => {
    const sure = confirm(`Delete "${deck.name}" and all its ${plural(deck.cards.length, "card")} and ${plural(deck.notes.length, "note")}? This can't be undone (unless you've got a backup).`);
    if (sure) {
      db.decks = db.decks.filter(d => d.id !== deck.id);
      saveDb();
      go("/");
    }
  };
}

/* ---------------------------------------------------------------------
   Managing cards
   --------------------------------------------------------------------- */
function renderCards(deck) {
  setHeader("Cards · " + deck.name, "/deck/" + deck.id);
  app.innerHTML = `
    <div class="row">
      <a class="btn primary" href="#/deck/${deck.id}/card/new">+ Add card</a>
      <a class="btn" href="#/deck/${deck.id}/bulk">Paste lots at once</a>
    </div>
    <input type="search" id="search" placeholder="Search cards..." style="margin:14px 0">
    <div class="list" id="cardList"></div>`;

  const now = Date.now();
  const draw = () => {
    const q = norm($("#search").value);
    const list = deck.cards.filter(c => !q || norm(c.front + " " + c.back).includes(q));
    if (list.length === 0) {
      let msg = "No cards yet. Add one, or paste a whole list in one go.";
      if (deck.cards.length > 0) { msg = "Nothing matches that search."; }
      $("#cardList").innerHTML = `<div class="empty">${msg}</div>`;
      return;
    }
    $("#cardList").innerHTML = list.map(c => `
      <a class="item-row" href="#/deck/${deck.id}/card/${c.id}">
        <div><div class="front">${esc(c.front)}</div><div class="back">${esc(c.back)}</div></div>
        <span class="muted small">${dueText(c, now)}</span>
      </a>`).join("");
  };
  $("#search").addEventListener("input", draw);
  draw();
}

function renderCardEditor(deck, cardId) {
  let card = deck.cards.find(c => c.id === cardId);
  const isNew = !card;
  let title = "Edit card";
  if (isNew) { title = "New card"; }
  setHeader(title, "/deck/" + deck.id + "/cards");

  let front = "";
  let back = "";
  if (card) {
    front = card.front;
    back = card.back;
  }

  let buttons = `<button class="btn primary" id="save">Save</button><button class="btn" id="saveMore">Save + add another</button>`;
  if (!isNew) {
    buttons = `<button class="btn primary" id="save">Save</button><button class="btn danger" id="delete">Delete</button>`;
  }

  app.innerHTML = `
    <div class="split">
      <div><label class="field" for="front">Question / front</label>
      <textarea id="front" rows="4" placeholder="e.g. What is 3NF?">${esc(front)}</textarea></div>
      <div><label class="field" for="back">Answer / back</label>
      <textarea id="back" rows="4" placeholder="e.g. No column depends on a non-key column">${esc(back)}</textarea></div>
    </div>
    <p class="help">Tip: press Ctrl + Enter to save.</p>
    <div class="row" style="margin-top:10px">${buttons}</div>`;

  $("#front").focus();

  const save = (addAnother) => {
    const f = $("#front").value.trim();
    const b = $("#back").value.trim();
    if (!f || !b) {
      toast("Fill in both sides first 👀");
      return;
    }
    if (isNew) {
      card = { id: uid(), front: f, back: b, updated: Date.now() };
      deck.cards.push(card);
    } else {
      card.front = f;
      card.back = b;
      card.updated = Date.now();
    }
    saveDb();
    if (addAnother) {
      toast("Saved. Next one!");
      card = null;
      $("#front").value = "";
      $("#back").value = "";
      $("#front").focus();
    } else {
      go("/deck/" + deck.id + "/cards");
    }
  };

  $("#save").onclick = () => save(false);
  if (isNew) {
    $("#saveMore").onclick = () => save(true);
  } else {
    $("#delete").onclick = () => {
      if (confirm("Delete this card?")) {
        deck.cards = deck.cards.filter(c => c.id !== card.id);
        saveDb();
        go("/deck/" + deck.id + "/cards");
      }
    };
  }
  // Ctrl + Enter saves (and stays on the page for new cards)
  session = {
    onKey: e => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        save(isNew);
      }
    }
  };
}

// Turn pasted text into cards. One card per line.
function parseBulk(text) {
  const out = [];
  text.split(/\r?\n/).forEach(line => {
    const l = line.trim();
    if (!l) { return; }
    let parts = null;
    if (l.includes("\t")) {
      parts = splitOnce(l, "\t");
    } else if (l.includes("|")) {
      parts = splitOnce(l, "|");
    } else if (l.includes(" - ")) {
      parts = splitOnce(l, " - ");
    } else if (l.includes(":")) {
      parts = splitOnce(l, ":");
    }
    if (parts && parts[0] && parts[1]) {
      out.push({ front: parts[0], back: parts[1] });
    }
  });
  return out;
}

function splitOnce(s, sep) {
  const i = s.indexOf(sep);
  return [s.slice(0, i).trim(), s.slice(i + sep.length).trim()];
}

function renderBulk(deck) {
  setHeader("Paste cards · " + deck.name, "/deck/" + deck.id + "/cards");
  app.innerHTML = `
    <p>One card per line. Split the question and answer with a <code>|</code>, a <code> - </code>, a colon, or paste two columns straight from Excel.</p>
    <textarea id="bulk" rows="10" placeholder="Unit test | Checks one small piece of code on its own&#10;Integration test - Checks parts working together&#10;3NF: Nothing depends on a non-key column"></textarea>
    <p class="help" id="found">Found 0 cards.</p>
    <button class="btn primary block" id="add" disabled>Add cards</button>`;

  const update = () => {
    const n = parseBulk($("#bulk").value).length;
    $("#found").textContent = "Found " + plural(n, "card") + ".";
    $("#add").disabled = n === 0;
    $("#add").textContent = "Add " + plural(n, "card");
  };
  $("#bulk").addEventListener("input", update);
  $("#add").onclick = () => {
    const cards = parseBulk($("#bulk").value);
    cards.forEach(c => deck.cards.push({ id: uid(), front: c.front, back: c.back, updated: Date.now() }));
    saveDb();
    toast("Added " + plural(cards.length, "card") + " 🙌");
    go("/deck/" + deck.id + "/cards");
  };
  $("#bulk").focus();
}

/* ---------------------------------------------------------------------
   Managing notes (long text)
   --------------------------------------------------------------------- */
function renderNotes(deck) {
  setHeader("Notes · " + deck.name, "/deck/" + deck.id);
  let html = `<a class="btn primary block" href="#/deck/${deck.id}/note/new" style="margin:0 0 14px">+ Add note</a>`;
  if (deck.notes.length === 0) {
    html += `<div class="empty">Notes are for long answers: definitions, paragraphs, things you need to explain.
      You can revise them with Fill the gaps, First letters and Blurt.</div>`;
  }
  html += `<div class="list">` + deck.notes.map(n => `
    <a class="item-row" href="#/deck/${deck.id}/note/${n.id}">
      <div><div class="front">${esc(n.title)}</div><div class="back">${esc(stripBrackets(n.text))}</div></div>
    </a>`).join("") + `</div>`;
  app.innerHTML = html;
}

function renderNoteEditor(deck, noteId) {
  let note = deck.notes.find(n => n.id === noteId);
  const isNew = !note;
  let title = "Edit note";
  if (isNew) { title = "New note"; }
  setHeader(title, "/deck/" + deck.id + "/notes");

  let t = "";
  let body = "";
  if (note) {
    t = note.title;
    body = note.text;
  }

  let del = "";
  if (!isNew) { del = `<button class="btn danger" id="delete">Delete</button>`; }

  app.innerHTML = `
    <label class="field" for="ntitle">Title / question</label>
    <input type="text" id="ntitle" placeholder="e.g. Explain normalisation" value="${esc(t)}">
    <label class="field" for="ntext">The answer you want to learn</label>
    <textarea id="ntext" rows="12" placeholder="Paste or type your notes here...">${esc(body)}</textarea>
    <p class="help">Want to choose the gaps yourself? Wrap words in square brackets, like <code>store each [fact] once</code>.
      No brackets? Fill the gaps picks words for you, different ones every go.
      Need real square brackets (like <code>\[Test\]</code>)? Put a backslash before each one.</p>
    <div class="row" style="margin-top:10px"><button class="btn primary" id="save">Save</button>${del}</div>`;

  $("#save").onclick = () => {
    const nt = $("#ntitle").value.trim();
    const nx = $("#ntext").value.trim();
    if (!nt || !nx) {
      toast("Give it a title and some text first 👀");
      return;
    }
    if (isNew) {
      note = { id: uid(), title: nt, text: nx, updated: Date.now() };
      deck.notes.push(note);
    } else {
      note.title = nt;
      note.text = nx;
      note.updated = Date.now();
    }
    saveDb();
    go("/deck/" + deck.id + "/notes");
  };
  if (!isNew) {
    $("#delete").onclick = () => {
      if (confirm("Delete this note?")) {
        deck.notes = deck.notes.filter(n => n.id !== note.id);
        saveDb();
        go("/deck/" + deck.id + "/notes");
      }
    };
  }
  $("#ntitle").focus();
}

function renderNotePicker(deck, mode) {
  const m = MODES.find(x => x.id === mode);
  if (!m) { go("/deck/" + deck.id); return; }
  setHeader(m.name + " · pick a note", "/deck/" + deck.id);
  app.innerHTML = `<div class="list">` + deck.notes.map(n => {
    let extra = "";
    if (typeof n.lastBlurt === "number") { extra = `<span class="badge">last blurt ${n.lastBlurt}%</span>`; }
    return `<a class="item-row" href="#/deck/${deck.id}/study/${mode}/${n.id}">
      <div><div class="front">${esc(n.title)}</div><div class="back">${esc(stripBrackets(n.text))}</div></div>${extra}</a>`;
  }).join("") + `</div>`;
}

/* ---------------------------------------------------------------------
   Study: pick the right mode
   --------------------------------------------------------------------- */
function startStudy(deck, mode, noteId) {
  if (mode === "flash") { flashStart(deck, false); return; }
  if (mode === "write") { writeStart(deck); return; }
  if (mode === "quiz") { quizStart(deck); return; }
  if (mode === "match") { matchStart(deck); return; }
  const note = deck.notes.find(n => n.id === noteId);
  if (!note) { go("/deck/" + deck.id); return; }
  if (mode === "gaps") { gapsStart(deck, note); return; }
  if (mode === "letters") { lettersStart(deck, note); return; }
  if (mode === "blurt") { blurtStart(deck, note); return; }
  go("/deck/" + deck.id);
}

function backPathFor(deck) {
  return "/deck/" + deck.id;
}

function finishScreen(deck, emoji, headline, detail) {
  session = null;
  app.innerHTML = `<div class="narrow">
    <div class="panel center" style="padding:32px 20px">
      <div style="font-size:3rem">${emoji}</div>
      <div class="score-big">${headline}</div>
      <p class="muted">${detail}</p>
    </div>
    <button class="btn primary block" id="again">Go again</button>
    <a class="btn block" href="#/deck/${deck.id}">Back to ${esc(deck.name)}</a></div>`;
  $("#again").onclick = () => render();
}

/* ---------- 1. Flashcards ---------- */
function flashStart(deck, cram) {
  setHeader("Flashcards", backPathFor(deck));
  const now = Date.now();
  let pool = deck.cards;
  if (!cram) { pool = deck.cards.filter(c => isDue(c, now)); }

  if (pool.length === 0) {
    app.innerHTML = `<div class="narrow">
      <div class="panel center" style="padding:32px 20px">
        <div style="font-size:3rem">🎉</div>
        <h2 style="margin-top:8px">All caught up</h2>
        <p class="muted">Nothing's due right now. The app will bring cards back when you're about to forget them.</p>
      </div>
      <button class="btn primary block" id="cram">Practise them all anyway</button>
      <a class="btn block" href="#/deck/${deck.id}">Back</a></div>`;
    $("#cram").onclick = () => flashStart(deck, true);
    return;
  }

  session = {
    deck: deck,
    cram: cram,
    queue: shuffle(pool),
    total: pool.length,
    done: 0,
    again: 0,
    flipped: false
  };
  session.onKey = e => {
    if (isTyping(e)) { return; }
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      if (!session.flipped) { flashFlip(); }
      return;
    }
    if (session.flipped && ["1", "2", "3", "4"].includes(e.key)) {
      flashRate(Number(e.key) - 1);
    }
  };
  flashShow();
}

function flashShow() {
  const s = session;
  if (s.queue.length === 0) {
    let detail = "Every card done.";
    if (s.again > 0) { detail = `You hit "Again" ${plural(s.again, "time")}. Those cards will come back soon.`; }
    if (s.cram) { detail = detail + " (Practice round, so your schedule wasn't changed.)"; }
    finishScreen(s.deck, "🃏", plural(s.total, "card"), detail);
    return;
  }
  const card = s.queue[0];
  let q = card.front;
  let a = card.back;
  if (db.settings.reverse) {
    q = card.back;
    a = card.front;
  }
  let checked = "";
  if (db.settings.reverse) { checked = "checked"; }

  app.innerHTML = `
    ${progressBar(s.done, s.total)}
    <div class="split flash-split">
      <div class="flip" id="flip" role="button" tabindex="0" aria-label="Flip card">
        <div class="flip-inner">
          <div class="face front"><div class="face-label">Question</div><div class="face-text">${fmt(q)}</div><div class="hint">Tap to flip</div></div>
          <div class="face back"><div class="face-label">Answer</div><div class="face-text">${fmt(a)}</div></div>
        </div>
      </div>
      <div>
        <div id="controls"><button class="btn primary block" id="show">Show answer</button></div>
        <label class="toggle"><input type="checkbox" id="rev" ${checked}> Reverse (show the answer side first)</label>
      </div>
    </div>`;

  $("#flip").onclick = () => {
    if (!s.flipped) { flashFlip(); }
  };
  $("#show").onclick = flashFlip;
  $("#rev").onchange = e => {
    db.settings.reverse = e.target.checked;
    saveDb();
    s.flipped = false;
    flashShow();
  };
}

function flashFlip() {
  const s = session;
  s.flipped = true;
  $("#flip").classList.add("flipped");
  const card = s.queue[0];
  if (s.cram) {
    $("#controls").innerHTML = `<div class="row">
      <button class="btn" data-r="0">✗ Again</button>
      <button class="btn primary" data-r="2">✓ Got it</button></div>`;
  } else {
    const labels = [["Again", "again"], ["Hard", "hard"], ["Good", "good"], ["Easy", "easy"]];
    $("#controls").innerHTML = `<div class="rate">` + labels.map((l, i) =>
      `<button class="btn ${l[1]}" data-r="${i}">${l[0]}<small>${intervalLabel(nextIntervalDays(card, i))}</small></button>`
    ).join("") + `</div><p class="help center">How well did you know it? (keys 1-4)</p>`;
  }
  $all("#controls [data-r]").forEach(b => {
    b.onclick = () => flashRate(Number(b.dataset.r));
  });
}

function flashRate(rating) {
  const s = session;
  const card = s.queue.shift();
  if (!s.cram) { schedule(card, rating); }
  markStudied();
  if (rating === 0) {
    // put it back a few cards later so you see it again this round
    s.queue.splice(Math.min(s.queue.length, 3), 0, card);
    s.again++;
  } else {
    s.done++;
  }
  s.flipped = false;
  flashShow();
}

/* ---------- 2. Write it ---------- */

// 0..1: how close is what they typed to the real answer?
function answerScore(given, correct) {
  const g = norm(given);
  const c = norm(correct);
  if (!g) { return 0; }
  if (g === c) { return 1; }
  const spelling = similarity(g, c);
  const want = keywordStems(correct);
  let cover = 0;
  if (want.size > 0) {
    const got = keywordStems(given);
    let hits = 0;
    want.forEach(k => {
      if (got.has(k)) { hits++; }
    });
    cover = hits / want.size;
  }
  return Math.max(spelling, cover);
}

// The real answer with the key words you got in green and missed in red
function highlightAnswer(correct, given) {
  const got = keywordStems(given);
  return correct.split(/([A-Za-zÀ-ÿ0-9’']+)/).map((tok, i) => {
    if (i % 2 === 0) { return fmt(tok); }
    const w = norm(tok);
    if (!isKeyword(w)) { return esc(tok); }
    if (got.has(stem(w))) { return `<mark class="hit">${esc(tok)}</mark>`; }
    return `<mark class="miss">${esc(tok)}</mark>`;
  }).join("");
}

function writeStart(deck) {
  setHeader("Write it", backPathFor(deck));
  session = {
    deck: deck,
    queue: shuffle(deck.cards),
    total: deck.cards.length,
    done: 0,
    right: 0,
    retried: new Set()
  };
  writeShow();
}

function writeShow() {
  const s = session;
  if (s.queue.length === 0) {
    const pct = Math.round((s.right / s.total) * 100);
    let emoji = "💪";
    if (pct >= 80) { emoji = "🏆"; }
    finishScreen(s.deck, emoji, pct + "%", `${s.right} of ${plural(s.total, "card")} right first time.`);
    return;
  }
  const card = s.queue[0];
  app.innerHTML = `
    ${progressBar(s.done, s.total)}
    <div class="split">
      <div class="panel"><div class="face-label">Question</div><div class="question">${fmt(card.front)}</div></div>
      <div>
        <textarea id="ans" rows="4" placeholder="Type the answer from memory..."></textarea>
        <button class="btn primary block" id="check">Check</button>
        <button class="btn ghost block" id="idk">No idea, show me</button>
      </div>
    </div>`;
  $("#ans").focus();
  $("#check").onclick = () => writeCheck($("#ans").value);
  $("#idk").onclick = () => writeCheck("");
  session.onKey = e => {
    if (e.key === "Enter" && !e.shiftKey && $("#ans")) {
      e.preventDefault();
      writeCheck($("#ans").value);
    }
  };
}

function writeCheck(given) {
  const s = session;
  const card = s.queue[0];
  const score = answerScore(given, card.back);
  let cls = "bad";
  let msg = "Not quite. Have a look at the answer.";
  let likelyRight = false;
  if (score >= 0.8) {
    cls = "good";
    msg = "Nailed it! ✅";
    likelyRight = true;
  } else if (score >= 0.5) {
    cls = "close";
    msg = "Close! You decide if that counts.";
  }
  if (!given.trim()) { msg = "Here's the answer. It'll come back round."; }

  let yourAnswer = "";
  if (given.trim()) {
    yourAnswer = `<div class="panel"><div class="face-label">You wrote</div><div>${fmt(given)}</div></div>`;
  }

  let buttons = `<button class="btn" id="wrong">✗ Not quite</button><button class="btn primary" id="right">✓ I got it</button>`;
  if (!likelyRight) {
    buttons = `<button class="btn primary" id="wrong">✗ Not quite</button><button class="btn" id="right">✓ I got it</button>`;
  }

  app.innerHTML = `
    ${progressBar(s.done, s.total)}
    <div class="split">
      <div>
        <div class="panel"><div class="face-label">Question</div><div class="question">${fmt(card.front)}</div></div>
        <div class="verdict ${cls}">${msg}</div>
        ${yourAnswer}
      </div>
      <div>
        <div class="panel"><div class="face-label">Answer</div><div>${highlightAnswer(card.back, given)}</div>
          <p class="help">Green = key words you got. Red = ones you missed.</p></div>
        <div class="row">${buttons}</div>
      </div>
    </div>`;

  let moved = false;
  const next = (gotIt) => {
    if (moved) { return; }   // stop Enter + click both counting
    moved = true;
    s.queue.shift();
    markStudied();
    if (gotIt) {
      if (!s.retried.has(card.id)) { s.right++; }
      s.done++;
    } else if (!s.retried.has(card.id)) {
      s.retried.add(card.id);
      s.queue.push(card);   // one more go at the end
    } else {
      s.done++;
    }
    writeShow();
  };
  $("#right").onclick = () => next(true);
  $("#wrong").onclick = () => next(false);
  session.onKey = e => {
    if (e.key === "Enter") {
      e.preventDefault();
      next(likelyRight);
    }
  };
}

/* ---------- 3. Multiple choice ---------- */
function quizStart(deck) {
  setHeader("Multiple choice", backPathFor(deck));
  session = {
    deck: deck,
    qs: shuffle(deck.cards).slice(0, 20),
    i: 0,
    right: 0,
    answered: false
  };
  quizShow();
}

function quizShow() {
  const s = session;
  if (s.i >= s.qs.length) {
    const pct = Math.round((s.right / s.qs.length) * 100);
    let emoji = "💪";
    if (pct >= 80) { emoji = "🏆"; }
    finishScreen(s.deck, emoji, `${s.right} / ${s.qs.length}`, `That's ${pct}%.`);
    return;
  }
  const card = s.qs[s.i];
  const others = shuffle(s.deck.cards.filter(c => c.id !== card.id && norm(c.back) !== norm(card.back))).slice(0, 3);
  const options = shuffle([card].concat(others));
  s.answered = false;

  app.innerHTML = `
    ${progressBar(s.i, s.qs.length)}
    <div class="split">
      <div class="panel"><div class="face-label">Question</div><div class="question">${fmt(card.front)}</div></div>
      <div><div class="options">` + options.map((o, n) =>
        `<button class="option" data-id="${o.id}"><span class="num">${n + 1}</span><span>${fmt(o.back)}</span></button>`
      ).join("") + `</div><div id="next"></div></div>
    </div>`;

  const pick = (btn) => {
    if (s.answered) { return; }
    s.answered = true;
    markStudied();
    const correct = btn.dataset.id === card.id;
    if (correct) { s.right++; }
    $all(".option").forEach(b => {
      if (b.dataset.id === card.id) {
        b.classList.add("right");
      } else if (b === btn) {
        b.classList.add("wrong");
      } else {
        b.classList.add("faded");
      }
    });
    let label = "Next →";
    if (s.i === s.qs.length - 1) { label = "See score"; }
    $("#next").innerHTML = `<button class="btn primary block" id="nextBtn">${label}</button>`;
    $("#nextBtn").onclick = () => {
      s.i++;
      quizShow();
    };
    $("#nextBtn").focus();
  };
  $all(".option").forEach(b => {
    b.onclick = () => pick(b);
  });
  session.onKey = e => {
    const n = Number(e.key);
    if (!s.answered && n >= 1 && n <= options.length) {
      pick($all(".option")[n - 1]);
    }
  };
}

/* ---------- 4. Match up ---------- */
function shorten(text, max) {
  if (text.length <= max) { return text; }
  return text.slice(0, max - 1).trim() + "…";
}

function matchStart(deck) {
  setHeader("Match up", backPathFor(deck));
  const picks = shuffle(deck.cards).slice(0, 6);
  const tiles = [];
  picks.forEach(c => {
    tiles.push({ id: c.id, side: "q", text: c.front });
    tiles.push({ id: c.id, side: "a", text: c.back });
  });
  session = {
    deck: deck,
    tiles: shuffle(tiles),
    pairs: picks.length,
    matched: 0,
    mistakes: 0,
    selected: null,
    start: Date.now()
  };
  const s = session;

  let best = "";
  if (deck.bestMatch) { best = `Best: ${(deck.bestMatch / 1000).toFixed(1)}s`; }

  app.innerHTML = `
    <div class="match-head"><span class="timer" id="timer">0.0s</span><span class="muted small">${best}</span></div>
    <div class="match-grid">` + s.tiles.map((t, i) =>
      `<button class="tile ${t.side}" data-i="${i}">${esc(shorten(t.text, 110))}</button>`
    ).join("") + `</div>
    <p class="help center">Tap a question, then its answer. Wrong guesses add 2 seconds.</p>`;

  timers.push(setInterval(() => {
    const el = $("#timer");
    if (el) { el.textContent = ((Date.now() - s.start + s.mistakes * 2000) / 1000).toFixed(1) + "s"; }
  }, 100));

  $all(".tile").forEach(btn => {
    btn.onclick = () => {
      const t = s.tiles[Number(btn.dataset.i)];
      if (s.selected === null) {
        s.selected = btn;
        btn.classList.add("sel");
        return;
      }
      if (s.selected === btn) {
        btn.classList.remove("sel");
        s.selected = null;
        return;
      }
      const first = s.tiles[Number(s.selected.dataset.i)];
      const other = s.selected;
      s.selected = null;
      other.classList.remove("sel");
      if (first.id === t.id && first.side !== t.side) {
        other.classList.add("gone");
        btn.classList.add("gone");
        s.matched++;
        markStudied();
        if (s.matched === s.pairs) { matchDone(); }
      } else {
        s.mistakes++;
        [other, btn].forEach(b => {
          b.classList.remove("shake");
          void b.offsetWidth;   // restart the animation
          b.classList.add("shake");
        });
      }
    };
  });
}

function matchDone() {
  const s = session;
  clearTimers();
  const ms = Date.now() - s.start + s.mistakes * 2000;
  let detail = `${plural(s.mistakes, "wrong guess")} (+${s.mistakes * 2}s).`;
  if (s.mistakes === 0) { detail = "No wrong guesses. Clean."; }
  if (!s.deck.bestMatch || ms < s.deck.bestMatch) {
    s.deck.bestMatch = ms;
    saveDb();
    detail = detail + " New personal best! 🏅";
  }
  finishScreen(s.deck, "🧩", (ms / 1000).toFixed(1) + "s", detail);
}

/* ---------- 5. Fill the gaps ---------- */

// Returns pieces like [{text:"The "}, {gap:"key"}, {text:", the whole "} ...]
function buildGaps(rawText, density) {
  const parts = [];
  const safe = protectEscapes(rawText);
  if (/\[[^\]]+\]/.test(safe)) {
    safe.split(/\[([^\]]+)\]/).forEach((bit, i) => {
      if (i % 2 === 1) {
        parts.push({ gap: restoreEscapes(bit) });
      } else if (bit) {
        parts.push({ text: restoreEscapes(bit) });
      }
    });
    return { parts: parts, auto: false };
  }
  const text = restoreEscapes(safe);

  const tokens = text.split(/([A-Za-zÀ-ÿ0-9’'-]+)/);
  const eligible = [];
  tokens.forEach((tok, i) => {
    const w = norm(tok);
    if (i % 2 === 1 && w.length >= 4 && !STOP.has(w)) { eligible.push(i); }
  });
  const count = Math.max(1, Math.round(eligible.length * density));
  const chosen = new Set(shuffle(eligible).slice(0, count));
  let buffer = "";
  tokens.forEach((tok, i) => {
    if (chosen.has(i)) {
      if (buffer) { parts.push({ text: buffer }); }
      buffer = "";
      parts.push({ gap: tok });
    } else {
      buffer += tok;
    }
  });
  if (buffer) { parts.push({ text: buffer }); }
  return { parts: parts, auto: true };
}

function gapIsRight(typed, answer) {
  const t = norm(typed);
  const a = norm(answer);
  if (!t) { return false; }
  if (t === a) { return true; }
  if (a.length >= 5 && levenshtein(t, a) <= 1) { return true; }   // allow one typo
  if (a.includes(" ") && similarity(t, a) >= 0.85) { return true; }
  return false;
}

function gapsStart(deck, note) {
  setHeader("Fill the gaps", backPathFor(deck));
  const built = buildGaps(note.text, db.settings.density || 0.3);
  session = { deck: deck, note: note, parts: built.parts, auto: built.auto, checked: false };
  const s = session;

  let densityPicker = "";
  if (s.auto) {
    const opts = [["Light", 0.15], ["Medium", 0.3], ["Heavy", 0.5]];
    densityPicker = `<div class="seg" id="density">` + opts.map(o => {
      let on = "";
      if (Math.abs((db.settings.density || 0.3) - o[1]) < 0.01) { on = "on"; }
      return `<button class="${on}" data-d="${o[1]}">${o[0]}</button>`;
    }).join("") + `</div>`;
  }

  let gapNo = 0;
  const passage = s.parts.map(p => {
    if (p.text !== undefined) { return fmt(p.text); }
    const width = Math.min(30, Math.max(4, p.gap.length + 2));
    const html = `<input class="gap" data-g="${gapNo}" style="width:${width}ch" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Gap ${gapNo + 1}">`;
    gapNo++;
    return html;
  }).join("");
  s.answers = s.parts.filter(p => p.gap !== undefined).map(p => p.gap);

  let newGaps = "";
  if (s.auto) { newGaps = `<button class="btn" id="reshuffle">🔀 New gaps</button>`; }

  app.innerHTML = `
    <h2 style="margin-top:4px">${esc(note.title)}</h2>
    <div class="split wide-left">
      <div class="passage">${passage}</div>
      <div>
        ${densityPicker}
        <div id="result"></div>
        <div class="row">
          <button class="btn" id="hint">💡 First letters</button>
          ${newGaps}
        </div>
        <button class="btn primary block" id="check">Check answers</button>
      </div>
    </div>`;

  const inputs = $all(".gap");
  if (inputs.length > 0) { inputs[0].focus(); }
  inputs.forEach((inp, i) => {
    inp.addEventListener("keydown", e => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (i < inputs.length - 1) {
          inputs[i + 1].focus();
        } else {
          gapsCheck();
        }
      }
    });
  });

  $("#check").onclick = () => {
    if (s.checked) {
      gapsStart(deck, note);
    } else {
      gapsCheck();
    }
  };
  $("#hint").onclick = () => {
    inputs.forEach((inp, i) => { inp.placeholder = s.answers[i].charAt(0) + "…"; });
  };
  if (s.auto) {
    $("#reshuffle").onclick = () => gapsStart(deck, note);
    $all("#density button").forEach(b => {
      b.onclick = () => {
        db.settings.density = Number(b.dataset.d);
        saveDb();
        gapsStart(deck, note);
      };
    });
  }
}

function gapsCheck() {
  const s = session;
  s.checked = true;
  markStudied();
  let right = 0;
  $all(".gap").forEach((inp, i) => {
    const answer = s.answers[i];
    inp.readOnly = true;
    if (gapIsRight(inp.value, answer)) {
      inp.classList.add("right");
      right++;
    } else {
      inp.classList.add("wrong");
      if (!inp.value) { inp.value = "…"; }
      inp.insertAdjacentHTML("afterend", `<span class="fix">${esc(answer)}</span>`);
    }
  });
  const total = s.answers.length;
  const pct = Math.round((right / total) * 100);
  let cls = "bad";
  if (pct >= 80) {
    cls = "good";
  } else if (pct >= 50) {
    cls = "close";
  }
  $("#result").innerHTML = `<div class="verdict ${cls}">${right} / ${total} gaps (${pct}%)</div>`;
  let label = "Try again";
  if (s.auto) { label = "Go again with new gaps"; }
  $("#check").textContent = label;
}

/* ---------- 6. First letters ---------- */
function lettersStart(deck, note) {
  setHeader("First letters", backPathFor(deck));
  session = { deck: deck, note: note, level: "letters" };
  lettersShow();
}

function lettersShow() {
  const s = session;
  const text = stripBrackets(s.note.text);
  const tokens = text.split(/([A-Za-zÀ-ÿ0-9’'-]+)/);
  const levels = [["read", "1 · Read"], ["letters", "2 · Letters"], ["blank", "3 · Blank"]];

  const passage = tokens.map((tok, i) => {
    if (i % 2 === 0) { return fmt(tok); }
    if (s.level === "read") { return esc(tok); }
    let cls = "word";
    let shown = esc(tok.charAt(0));
    if (s.level === "blank") {
      cls = "word blank";
      shown = esc(tok);
    }
    return `<button class="${cls}" data-full="${esc(tok)}" data-short="${shown}">${shown}</button>`;
  }).join("");

  let tip = "Say each word out loud before you tap it. Tap a letter to check the word.";
  if (s.level === "read") { tip = "Read it through a couple of times, then move on to level 2."; }
  if (s.level === "blank") { tip = "No help now. Say the whole thing, tapping blanks to check as you go."; }

  app.innerHTML = `
    <h2 style="margin-top:4px">${esc(s.note.title)}</h2>
    <div class="split wide-left">
      <div class="passage">${passage}</div>
      <div>
        <div class="seg" id="levels">` + levels.map(l => {
          let on = "";
          if (l[0] === s.level) { on = "on"; }
          return `<button class="${on}" data-l="${l[0]}">${l[1]}</button>`;
        }).join("") + `</div>
        <p class="help">${tip}</p>
        <div class="row" style="margin-top:12px">
          <button class="btn" id="showAll">Show all</button>
          <button class="btn" id="hideAll">Hide all</button>
        </div>
      </div>
    </div>`;

  $all("#levels button").forEach(b => {
    b.onclick = () => {
      s.level = b.dataset.l;
      if (s.level !== "read") { markStudied(); }
      lettersShow();
    };
  });
  $all(".word").forEach(w => {
    w.onclick = () => toggleWord(w, !w.classList.contains("shown"));
  });
  $("#showAll").onclick = () => $all(".word").forEach(w => toggleWord(w, true));
  $("#hideAll").onclick = () => $all(".word").forEach(w => toggleWord(w, false));
}

function toggleWord(btn, show) {
  if (show) {
    btn.classList.add("shown");
    btn.textContent = btn.dataset.full;
  } else {
    btn.classList.remove("shown");
    btn.textContent = btn.dataset.short;
  }
}

/* ---------- 7. Blurt ---------- */
function blurtStart(deck, note) {
  setHeader("Blurt", backPathFor(deck));
  session = { deck: deck, note: note, start: Date.now() };
  const s = session;

  let last = "";
  if (typeof note.lastBlurt === "number") { last = ` Last time you got <b>${note.lastBlurt}%</b>.`; }

  app.innerHTML = `
    <div class="split">
      <div>
        <div class="panel"><div class="face-label">Write everything you know about</div>
          <div class="question">${esc(note.title)}</div></div>
        <p class="muted small">No peeking. Spelling and order don't matter, just get it all down.${last}</p>
        <div class="match-head"><span class="muted small">Time</span><span class="timer" id="timer">0:00</span></div>
      </div>
      <div>
        <textarea id="blurt" rows="10" placeholder="Brain dump time..."></textarea>
        <button class="btn primary block" id="done">Done, show me what I missed</button>
      </div>
    </div>`;
  $("#blurt").focus();

  timers.push(setInterval(() => {
    const secs = Math.floor((Date.now() - s.start) / 1000);
    const el = $("#timer");
    if (el) { el.textContent = Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0"); }
  }, 500));

  $("#done").onclick = () => blurtResult($("#blurt").value);
}

function blurtResult(given) {
  const s = session;
  clearTimers();
  const text = stripBrackets(s.note.text);
  const want = keywordStems(text);
  const got = keywordStems(given);
  const missed = [];
  const missedSeen = new Set();
  let hits = 0;
  want.forEach(k => {
    if (got.has(k)) { hits++; }
  });
  // collect the missed words as they're written in the note (not as stems)
  norm(text).split(" ").forEach(w => {
    if (isKeyword(w) && !got.has(stem(w)) && !missedSeen.has(stem(w))) {
      missedSeen.add(stem(w));
      missed.push(w);
    }
  });

  let pct = 0;
  if (want.size > 0) { pct = Math.round((hits / want.size) * 100); }
  s.note.lastBlurt = pct;
  markStudied();
  saveDb();

  let emoji = "🌱";
  let msg = "Good start. Read the red bits, then blurt again.";
  if (pct >= 50) {
    emoji = "💪";
    msg = "Solid. Lock in the red bits and go again.";
  }
  if (pct >= 80) {
    emoji = "🏆";
    msg = "That's basically all of it. Aura.";
  }

  let chips = "";
  if (missed.length > 0) {
    chips = `<h3 style="margin-top:12px">Key words you missed</h3><div class="chips">` +
      missed.slice(0, 40).map(w => `<span class="chip">${esc(w)}</span>`).join("") + `</div>`;
  }

  app.innerHTML = `
    <div class="split wide-right">
      <div>
        <div class="panel center">
          <div style="font-size:2.4rem">${emoji}</div>
          <div class="score-big">${pct}%</div>
          <p class="muted">You covered ${hits} of ${want.size} key words. ${msg}</p>
        </div>
        ${chips}
        <button class="btn primary block" id="again">Blurt again</button>
        <a class="btn block" href="#/deck/${s.deck.id}/study/letters/${s.note.id}">Practise with First letters</a>
        <a class="btn ghost block" href="#/deck/${s.deck.id}">Back to ${esc(s.deck.name)}</a>
      </div>
      <div class="passage">${highlightAnswer(text, given)}</div>
    </div>`;
  $("#again").onclick = () => render();
}

/* ---------------------------------------------------------------------
   Backup / install page
   --------------------------------------------------------------------- */
function backupFileName() {
  return "revise-backup-" + dayKey() + ".json";
}

function renderBackup() {
  setHeader("Backup & install", "/");

  let lastBackup = "You haven't made a backup yet.";
  if (db.stats.lastBackup) {
    const days = Math.floor((Date.now() - db.stats.lastBackup) / DAY);
    lastBackup = "Last backup: today.";
    if (days === 1) { lastBackup = "Last backup: yesterday."; }
    if (days > 1) { lastBackup = "Last backup: " + days + " days ago."; }
  }

  app.innerHTML = `
    <div class="panel">
      <h3>📱 Your stuff lives on this device</h3>
      <p class="muted small">Cards and notes are saved in this browser only. To get them onto your phone (or PC),
        download a backup here, then import it on the other device. Do a backup every so often anyway, so nothing gets lost.</p>
      <p class="small"><b>${lastBackup}</b></p>
      <div class="row">
        <button class="btn primary" id="export">⬇️ Download backup</button>
        <button class="btn" id="copy">📋 Copy as text</button>
      </div>
    </div>

    <div class="panel">
      <h3>⬆️ Import a backup</h3>
      <p class="muted small">Pick a backup file, or paste the copied text below.</p>
      <input type="file" id="file" accept=".json,application/json" style="margin-bottom:10px">
      <textarea id="paste" rows="4" placeholder="...or paste backup text here"></textarea>
      <div class="seg" id="how" style="margin-top:10px">
        <button class="on" data-how="merge">Merge with what's here</button>
        <button data-how="replace">Replace everything</button>
      </div>
      <button class="btn primary block" id="import">Import</button>
    </div>

    <div class="panel">
      <h3>📲 Put it on your home screen</h3>
      <p class="small"><b>iPhone:</b> open this site in Safari → Share button → <i>Add to Home Screen</i>.
        Do this on iPhone for sure: Safari can wipe saved data for websites you haven't visited in a week, but not for home screen apps.</p>
      <p class="small"><b>Android:</b> Chrome menu (⋮) → <i>Install app</i> / <i>Add to Home screen</i>.</p>
      <p class="small" style="margin:0"><b>PC:</b> in Chrome or Edge, click the install icon at the right of the address bar.</p>
    </div>

    <div class="panel">
      <h3>🧹 Start fresh</h3>
      <p class="muted small">Deletes everything on this device and puts the sample subject back.</p>
      <button class="btn danger" id="reset">Reset app</button>
    </div>`;

  $("#export").onclick = () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = backupFileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    db.stats.lastBackup = Date.now();
    saveDb();
    toast("Backup downloaded ✅");
  };

  $("#copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(db));
      db.stats.lastBackup = Date.now();
      saveDb();
      toast("Copied! Paste it into Import on your other device.");
    } catch (e) {
      $("#paste").value = JSON.stringify(db);
      $("#paste").select();
      toast("Couldn't copy automatically. It's in the box below, copy it from there.");
    }
  };

  let how = "merge";
  $all("#how button").forEach(b => {
    b.onclick = () => {
      how = b.dataset.how;
      $all("#how button").forEach(x => x.classList.toggle("on", x === b));
    };
  });

  $("#file").onchange = async e => {
    const f = e.target.files[0];
    if (f) { $("#paste").value = await f.text(); }
  };

  $("#import").onclick = () => {
    let incoming;
    try {
      incoming = JSON.parse($("#paste").value);
    } catch (e) {
      toast("That doesn't look like a backup 🤔");
      return;
    }
    if (!incoming || !Array.isArray(incoming.decks)) {
      toast("That doesn't look like a backup 🤔");
      return;
    }
    incoming = upgradeDb(incoming);
    if (how === "replace") {
      if (!confirm("Replace EVERYTHING on this device with the backup?")) { return; }
      db = incoming;
    } else {
      mergeInto(db, incoming);
    }
    saveDb();
    toast("Imported 🙌");
    go("/");
  };

  $("#reset").onclick = () => {
    if (confirm("Delete all your subjects, cards and notes on this device? Make a backup first if you want to keep them.")) {
      db = upgradeDb(seedDb());
      saveDb();
      go("/");
    }
  };
}

// Merge: same subject/card/note (by id) keeps whichever was changed most recently
function mergeList(mine, theirs) {
  theirs.forEach(item => {
    const existing = mine.find(x => x.id === item.id);
    if (!existing) {
      mine.push(item);
    } else if ((item.updated || 0) > (existing.updated || 0)) {
      Object.assign(existing, item);
    }
  });
}

function mergeInto(target, source) {
  source.decks.forEach(d => {
    const existing = target.decks.find(x => x.id === d.id);
    if (!existing) {
      target.decks.push(d);
      return;
    }
    mergeList(existing.cards, d.cards);
    mergeList(existing.notes, d.notes);
  });
  const days = new Set(target.stats.days.concat(source.stats.days));
  target.stats.days = Array.from(days).sort().slice(-400);
}

/* ---------------------------------------------------------------------
   Start up
   --------------------------------------------------------------------- */
saveDb();
render();

// Ask the browser not to clear our data when space runs low
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().catch(() => {});
}

// Offline support + installable app (only works over http/https, not file://)
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
