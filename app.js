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
let listener = null;  // the microphone (speech-to-text) while you answer out loud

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
  if (typeof data.settings.goal !== "number") { data.settings.goal = 150; }
  if (typeof data.settings.confidence !== "boolean") { data.settings.confidence = true; }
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

/* "All subjects": a pretend subject built on the fly from every ticked
   subject's cards and notes. The cards are the SAME objects as in their
   real subjects, so ratings and scores save back to where they live. */
const ALL_ID = "all";

function mixDeck() {
  const excluded = new Set(db.settings.mixExclude || []);
  const sources = db.decks.filter(d => !excluded.has(d.id));
  const deck = {
    id: ALL_ID,
    name: "All subjects",
    virtual: true,
    sources: sources,
    cards: [],
    notes: [],
    bestMatch: db.stats.bestMatchAll
  };
  sources.forEach(d => {
    deck.cards = deck.cards.concat(d.cards);
    deck.notes = deck.notes.concat(d.notes);
  });
  return deck;
}

/* "Distinction questions": another pretend subject, built from every card
   and note (in any subject) that's a distinction trigger (communication,
   reuse / patterns, test frameworks) or is about the D1-D3 answers. */
const DIST_ID = "distinction";

function isDistinctionItem(text) {
  if (distinctionHint(text)) { return true; }
  return /^(d[123]\b|trigger|distinction|the 3 distinction)/i.test(text.trim());
}

function distinctionDeck() {
  const deck = {
    id: DIST_ID,
    name: "Distinction questions",
    virtual: true,
    distinction: true,
    sources: [],
    cards: [],
    notes: [],
    bestMatch: db.stats.bestMatchDist
  };
  db.decks.forEach(d => {
    const cards = d.cards.filter(c => isDistinctionItem(c.front));
    const notes = d.notes.filter(n => isDistinctionItem(n.title));
    if (cards.length > 0 || notes.length > 0) { deck.sources.push(d); }
    deck.cards = deck.cards.concat(cards);
    deck.notes = deck.notes.concat(notes);
  });
  return deck;
}

function findDeck(id) {
  if (id === ALL_ID) { return mixDeck(); }
  if (id === DIST_ID) { return distinctionDeck(); }
  return db.decks.find(d => d.id === id);
}

// Which real subject a note belongs to (shown in the note list when mixing)
function subjectOfNote(note) {
  const d = db.decks.find(x => x.notes.includes(note));
  if (d) { return d.name; }
  return "";
}

function progressBar(done, total) {
  let pct = 0;
  if (total > 0) { pct = Math.round((done / total) * 100); }
  return `<div class="progress"><div class="bar"><i style="width:${pct}%"></i></div><span>${done} / ${total}</span></div>`;
}

function clearTimers() {
  timers.forEach(t => clearInterval(t));
  timers = [];
  if (listener) {
    listener.abort();
    listener = null;
  }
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
  if (!db.stats.today || db.stats.today.day !== k) { db.stats.today = { day: k, count: 0 }; }
  db.stats.today.count++;
  saveDb();
}

function reviewsToday() {
  if (db.stats.today && db.stats.today.day === dayKey()) { return db.stats.today.count; }
  return 0;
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

const MINUTE_IN_DAYS = 1 / 1440;

// Cram day: with only a day to go, "come back in 3 days" is useless.
// Space cards out over minutes and hours instead, so each one comes back
// several times today (spaced retrieval inside one day).
function cramIntervalDays(card, rating) {
  let base = 10 * MINUTE_IN_DAYS;
  let mult = 2.5;
  if (rating === 1) {
    base = 4 * MINUTE_IN_DAYS;
    mult = 1.5;
  }
  if (rating === 3) {
    base = 30 * MINUTE_IN_DAYS;
    mult = 4;
  }
  const interval = card.interval || 0;
  // first time today (or coming off the normal days-long schedule)
  if (!card.reps || interval <= 0 || interval >= 1) { return base; }
  return Math.min(0.5, Math.max(base, interval * mult));   // never more than 12 hours
}

function nextIntervalDays(card, rating) {
  if (rating === 0) { return 0; }
  if (db.settings.cramDay) { return cramIntervalDays(card, rating); }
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
  if (days < 1 / 24) { return Math.max(1, Math.round(days * 1440)) + "m"; }
  if (days < 1) { return Math.round(days * 24) + "h"; }
  if (days < 30) { return Math.round(days) + "d"; }
  if (days < 365) { return Math.round(days / 30) + "mo"; }
  return (days / 365).toFixed(1) + "y";
}

function dueText(card, now) {
  if (!card.reps && !card.due) { return "new"; }
  if (isDue(card, now)) { return "due now"; }
  if (card.due - now < DAY) { return "due in " + intervalLabel((card.due - now) / DAY); }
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
    // the mix has nothing of its own to edit, only study pages
    if (deck.virtual && page !== "pick" && page !== "study") { go("/deck/" + deck.id); return; }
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

  html += planHtml();

  if (db.decks.length === 0) {
    html += `<div class="empty">No subjects yet. Make one to start adding cards and notes.</div>`;
  }

  if (db.decks.length > 1) {
    const mix = mixDeck();
    const mixDue = mix.cards.filter(c => isDue(c, now)).length;
    let mixBadge = `<span class="badge">${mixDue} due</span>`;
    if (mixDue === 0) { mixBadge = `<span class="badge done">✓ done</span>`; }
    let mixInfo = `${plural(mix.sources.length, "subject")} · ${plural(mix.cards.length, "card")} · ${plural(mix.notes.length, "note")}`;
    html += `<a class="deck-row mix-row" href="#/deck/${ALL_ID}" style="margin-bottom:10px">
      <div><div class="deck-name">🔀 All subjects</div><div class="muted small">${mixInfo}</div></div>${mixBadge}</a>`;
  }

  const dist = distinctionDeck();
  if (dist.cards.length + dist.notes.length > 0) {
    const distDue = dist.cards.filter(c => isDue(c, now)).length;
    let distBadge = `<span class="badge">${distDue} due</span>`;
    if (distDue === 0) { distBadge = `<span class="badge done">✓ done</span>`; }
    html += `<a class="deck-row mix-row dist-row" href="#/deck/${DIST_ID}" style="margin-bottom:10px">
      <div><div class="deck-name">🎯 Distinction questions</div>
      <div class="muted small">Communication, reuse, testing · ${plural(dist.cards.length, "card")} · ${plural(dist.notes.length, "note")}</div></div>${distBadge}</a>`;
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
  wirePlan();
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
  { id: "interview", icon: "🎤", name: "Mock interview", desc: "Random question, answer OUT LOUD against the clock (60-90s), then check.", needs: "either", min: 1 },
  { id: "explain", icon: "🗣️", name: "Explain it simply", desc: "Explain a term to a receptionist who's never coded. Flags your jargon.", needs: "cards", min: 1, section: "exam" },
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
  if (m.needs === "either") {
    have = deck.cards.length + deck.notes.length;
    what = "card or note";
  }
  if (have < m.min) {
    return `<div class="mode disabled"><span class="ico">${m.icon}</span><span class="name">${m.name}</span>
      <span class="desc">Add ${plural(m.min - have, what)} first.</span></div>`;
  }
  let href = `#/deck/${deck.id}/study/${m.id}`;
  if (m.needs === "notes" && deck.notes.length > 1) { href = `#/deck/${deck.id}/pick/${m.id}`; }
  // Fill the gaps goes straight to a random note (you can still choose one from inside)
  if (m.id === "gaps" && deck.notes.length > 1) { href = `#/deck/${deck.id}/study/gaps/random`; }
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

  html += `<h2>Exam practice <span class="muted small">(say it out loud)</span></h2><div class="modes">`;
  MODES.filter(m => m.needs === "either" || m.section === "exam").forEach(m => { html += modeTile(deck, m); });
  html += `</div><h2>Short answers <span class="muted small">(cards)</span></h2><div class="modes">`;
  MODES.filter(m => m.needs === "cards" && m.section !== "exam").forEach(m => { html += modeTile(deck, m); });
  html += `</div><h2>Long answers <span class="muted small">(notes)</span></h2><div class="modes">`;
  MODES.filter(m => m.needs === "notes").forEach(m => { html += modeTile(deck, m); });
  html += `</div>`;

  if (deck.distinction) {
    html += `<div class="panel" style="margin-top:16px">
      <h3>What's in here</h3>
      <p class="muted small" style="margin:0">Every question from your subjects that should trigger a distinction answer, plus your D1-D3 notes:</p>
      <ul class="small" style="margin:8px 0 0;padding-left:20px">
        <li><b>D1 Communication</b>: compare and contrast. No winner needed.</li>
        <li><b>D2 Reuse / patterns</b>: evaluate and recommend. Pick a winner.</li>
        <li><b>D3 Test frameworks</b>: evaluate and justify. Pick a winner.</li>
      </ul>
      <p class="muted small" style="margin:8px 0 0">From: ${deck.sources.map(d => esc(d.name)).join(", ")}</p>
    </div>`;
    app.innerHTML = html;
    return;
  }

  if (deck.virtual) {
    renderMixPicker(html);
    return;
  }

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
  let hook = "";
  if (card) {
    front = card.front;
    back = card.back;
    hook = card.hook || "";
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
    <label class="field" for="hook">🔗 Memory hook <span class="muted small">(optional: a mnemonic, picture or Pearl example, shown after you answer)</span></label>
    <textarea id="hook" rows="2" placeholder="e.g. The key, the whole key and nothing but the key">${esc(hook)}</textarea>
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
    const h = $("#hook").value.trim();
    if (isNew) {
      card = { id: uid(), front: f, back: b, updated: Date.now() };
      deck.cards.push(card);
    } else {
      card.front = f;
      card.back = b;
      card.updated = Date.now();
    }
    if (h) {
      card.hook = h;
    } else {
      delete card.hook;
    }
    saveDb();
    if (addAnother) {
      toast("Saved. Next one!");
      card = null;
      $("#front").value = "";
      $("#back").value = "";
      $("#hook").value = "";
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

// The "All subjects" page: stats + modes (already in html), then tick boxes
function renderMixPicker(html) {
  const excluded = new Set(db.settings.mixExclude || []);
  html += `<h2>Subjects in the mix</h2><div class="panel">` + db.decks.map(d => {
    let checked = "checked";
    if (excluded.has(d.id)) { checked = ""; }
    return `<label class="toggle" style="margin:6px 0;color:var(--text)">
      <input type="checkbox" data-deck="${d.id}" ${checked}> ${esc(d.name)}
      <span class="muted small">(${d.cards.length} · ${d.notes.length})</span></label>`;
  }).join("") + `</div>
    <div class="row"><button class="btn" id="mixAll">Tick all</button><button class="btn" id="mixNone">Untick all</button></div>`;
  app.innerHTML = html;

  const saveMix = () => {
    db.settings.mixExclude = $all("[data-deck]").filter(b => !b.checked).map(b => b.dataset.deck);
    saveDb();
    render();
  };
  $all("[data-deck]").forEach(b => { b.onchange = saveMix; });
  $("#mixAll").onclick = () => {
    $all("[data-deck]").forEach(b => { b.checked = true; });
    saveMix();
  };
  $("#mixNone").onclick = () => {
    $all("[data-deck]").forEach(b => { b.checked = false; });
    saveMix();
  };
}

function renderNotePicker(deck, mode) {
  const m = MODES.find(x => x.id === mode);
  if (!m) { go("/deck/" + deck.id); return; }
  setHeader(m.name + " · pick a note", "/deck/" + deck.id);
  app.innerHTML = `<button class="btn primary block" id="random" style="margin:0 0 14px">🎲 Surprise me (random note)</button>
    <input type="search" id="search" placeholder="Search notes..." style="margin-bottom:14px">
    <div class="list" id="noteList"></div>`;

  const draw = () => {
    const q = norm($("#search").value);
    const list = deck.notes.filter(n => !q || norm(n.title + " " + n.text).includes(q));
    if (list.length === 0) {
      $("#noteList").innerHTML = `<div class="empty">Nothing matches that search.</div>`;
      return;
    }
    $("#noteList").innerHTML = list.map(n => {
      let extra = "";
      if (typeof n.lastBlurt === "number") { extra = `<span class="badge">last blurt ${n.lastBlurt}%</span>`; }
      let subject = "";
      if (deck.virtual) { subject = `<div class="muted small">${esc(subjectOfNote(n))}</div>`; }
      return `<a class="item-row" href="#/deck/${deck.id}/study/${mode}/${n.id}">
        <div>${subject}<div class="front">${esc(n.title)}</div><div class="back">${esc(stripBrackets(n.text))}</div></div>${extra}</a>`;
    }).join("");
  };
  $("#search").addEventListener("input", draw);
  $("#random").onclick = () => {
    const pick = deck.notes[Math.floor(Math.random() * deck.notes.length)];
    go(`/deck/${deck.id}/study/${mode}/${pick.id}`);
  };
  draw();
}

/* ---------------------------------------------------------------------
   Study: pick the right mode
   --------------------------------------------------------------------- */
function startStudy(deck, mode, noteId) {
  if (mode === "flash") { flashStart(deck, false); return; }
  if (mode === "write") { writeStart(deck); return; }
  if (mode === "quiz") { quizStart(deck); return; }
  if (mode === "match") { matchStart(deck); return; }
  if (mode === "interview") { interviewStart(deck); return; }
  if (mode === "explain") { explainStart(deck); return; }
  let note = deck.notes.find(n => n.id === noteId);
  if (noteId === "random") { note = randomNote(deck); }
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

/* ---------- Memory hooks (shown after you answer) ---------- */
function hookHtml(card) {
  if (!card || !card.hook) { return ""; }
  return `<div class="hook"><span class="hook-label">🔗 Memory hook</span>${fmt(card.hook)}</div>`;
}

// The cue card whose front matches a note's title (from any subject)
function findCueCard(title) {
  for (const d of db.decks) {
    const c = d.cards.find(x => x.front === title);
    if (c) { return c; }
  }
  return null;
}

// AM2 distinction triggers. Only shows when the question matches.
function distinctionHint(question) {
  const t = question.toLowerCase();
  if (/communicat|stakeholder|less technical|non-technical/.test(t)) {
    return "🎯 Distinction trigger (D1): compare and contrast the methods. No winner needed.";
  }
  if (/reus|design pattern|component/.test(t)) {
    return "🎯 Distinction trigger (D2): evaluate the options and recommend one. Pick a winner.";
  }
  if (/test framework|frameworks|nunit|jasmine|which is better/.test(t)) {
    return "🎯 Distinction trigger (D3): evaluate, pick a winner, justify it.";
  }
  return "";
}

function clockText(secs) {
  return Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0");
}

/* ---------- Mock interview: answer out loud against the clock ----------
   Saying it out loud (the "production effect") sticks better than reading,
   and it's exactly what the real interview is. */
const INTERVIEW_ROUND = 10;

function interviewStart(deck) {
  setHeader("Mock interview", backPathFor(deck));
  let items = deck.notes.map(n => ({ q: n.title, answer: stripBrackets(n.text), note: n, cue: findCueCard(n.title) }));
  if (items.length === 0) {
    items = deck.cards.map(c => ({ q: c.front, answer: c.back, note: null, cue: c }));
  }
  const queue = shuffle(items).slice(0, INTERVIEW_ROUND);
  session = { deck: deck, queue: queue, total: queue.length, done: 0, scores: [], marks: [], times: [], retried: new Set() };
  interviewAsk();
}

function interviewAsk() {
  const s = session;
  clearTimers();
  if (s.queue.length === 0) {
    interviewFinish();
    return;
  }
  const item = s.queue[0];
  let hint = "";
  if (distinctionHint(item.q)) { hint = `<div class="verdict close">${distinctionHint(item.q)}</div>`; }

  app.innerHTML = `
    ${progressBar(s.done, s.total)}
    <div class="narrow" style="margin-top:14px">
      <div class="panel"><div class="face-label">The assessor asks…</div><div class="question big">${fmt(item.q)}</div></div>
      ${hint}
      <div class="panel talk">
        <div class="talk-time" id="talkTime">0:00</div>
        <div class="bar talk-bar"><i id="talkBar" style="width:0%"></i></div>
        <div class="help center" id="talkTip">Answer → why → my example → stop. Aim for 60-90 seconds, OUT LOUD.</div>
      </div>
      <div class="panel heard" id="heard" hidden><div class="face-label">🎙️ What I'm hearing</div><div id="heardText" class="muted"></div></div>
      <button class="btn primary block" id="go">▶ Start talking</button>
      <button class="btn ghost block" id="skip">Skip this one</button>
      ${speechSupported() ? "" : `<p class="help center">This browser can't listen, so you'll type a summary of your answer afterwards for feedback. Chrome, Edge and Safari can listen.</p>`}
    </div>`;

  let started = 0;
  let finishing = false;
  const done = async () => {
    if (finishing) { return; }
    finishing = true;
    const secs = Math.round((Date.now() - started) / 1000);
    clearInterval(timers.pop());
    let transcript = "";
    if (listener) {
      $("#go").textContent = "Finishing…";
      $("#go").disabled = true;
      const mic = listener;
      listener = null;
      transcript = await mic.stop();
      if (session !== s) { return; }   // left the page while it finished
    }
    interviewReveal(secs, transcript);
  };
  const start = () => {
    started = Date.now();
    $("#go").textContent = "⏹ Done talking";
    $("#go").onclick = done;
    listener = startListening((text, interim, problem) => {
      const box = $("#heard");
      if (!box) { return; }
      box.hidden = false;
      if (problem) {
        $("#heardText").textContent = problem;
        return;
      }
      $("#heardText").innerHTML = esc(text) + `<span class="interim">${esc(interim)}</span>`;
    });
    timers.push(setInterval(() => {
      const secs = Math.floor((Date.now() - started) / 1000);
      const bar = $("#talkBar");
      if (!bar) { return; }
      $("#talkTime").textContent = clockText(secs);
      bar.style.width = Math.min(100, (secs / 90) * 100) + "%";
      let zone = "warm";
      let tip = "Keep going: what you did and why.";
      if (secs >= 30) { tip = "Now give a real example from your work."; }
      if (secs >= 60) {
        zone = "sweet";
        tip = "Sweet spot ✅ Wrap up when you're ready.";
      }
      if (secs >= 90) {
        zone = "over";
        tip = "Wrap it up 🛑 Stop and let them dig in.";
      }
      bar.className = zone;
      $("#talkTip").textContent = tip;
    }, 250));
  };
  $("#go").onclick = start;
  $("#skip").onclick = () => {
    s.queue.shift();
    s.done++;
    interviewAsk();
  };
  session.onKey = e => {
    if (e.key === " " && !isTyping(e)) {
      e.preventDefault();
      $("#go").click();
    }
  };
}

function interviewReveal(secs, transcript) {
  const s = session;
  clearTimers();
  const item = s.queue[0];
  s.times.push(secs);
  transcript = transcript || "";

  let lengthMsg = "Good length 👌";
  let cls = "good";
  if (secs < 45) {
    lengthMsg = "A bit short. Add the why and a real example.";
    cls = "close";
  }
  if (secs > 100) {
    lengthMsg = "Too long. The assessor would cut in. Answer, why, example, stop.";
    cls = "close";
  }

  let cue = "";
  if (item.cue) {
    cue = `<div class="panel"><div class="face-label">Your cue points</div><div>${fmt(item.cue.back)}</div>${hookHtml(item.cue)}</div>`;
  }
  let full = "";
  if (item.note) {
    // open straight away when there are no cue points to look at instead
    let openAttr = "open";
    if (item.cue) { openAttr = ""; }
    full = `<details class="panel" ${openAttr}><summary><b>Your full answer</b></summary><div style="margin-top:8px">${fmt(item.answer)}</div></details>`;
  } else if (!item.cue) {
    full = `<div class="panel"><div class="face-label">Answer</div><div>${fmt(item.answer)}</div></div>`;
  }

  app.innerHTML = `
    ${progressBar(s.done, s.total)}
    <div class="split">
      <div>
        <div class="panel"><div class="face-label">Question</div><div class="question">${fmt(item.q)}</div></div>
        <div class="verdict ${cls}">You talked for ${clockText(secs)}. ${lengthMsg}</div>
        <div class="panel">
          <div class="face-label">What you said</div>
          <textarea id="said" rows="4" placeholder="Nothing was picked up. Type roughly what you said to get feedback.">${esc(transcript)}</textarea>
          <p class="help">Speech-to-text gets words wrong sometimes. Fix anything that matters, then mark it again.</p>
          <button class="btn block" id="mark">📝 Mark my answer</button>
        </div>
        <div id="feedback"></div>
        <p class="help">Did you hit your cue points? Be honest, it only helps you.</p>
        <div class="options" style="margin-top:4px">
          <button class="option" data-score="3"><span class="num">😎</span><span><b>Nailed it</b><br><span class="muted small">Hit the points, gave an example</span></span></button>
          <button class="option" data-score="2"><span class="num">🙂</span><span><b>Most of it</b><br><span class="muted small">Missed a point or two</span></span></button>
          <button class="option" data-score="1"><span class="num">😬</span><span><b>Missed loads</b><br><span class="muted small">It'll come back round this session</span></span></button>
        </div>
      </div>
      <div>${cue}${full}</div>
    </div>`;

  $all("[data-score]").forEach(b => {
    b.onclick = () => {
      const score = Number(b.dataset.score);
      s.queue.shift();
      markStudied();
      if (item.note) {
        item.note.interview = { score: score, secs: secs, at: Date.now() };
        if (marked) { item.note.interview.outOf10 = marked.score; }
        saveDb();
      }
      if (marked) { s.marks.push(marked.score); }
      if (score === 1 && !s.retried.has(item.q)) {
        s.retried.add(item.q);
        s.queue.push(item);   // another go at the end
      } else {
        s.scores.push(score);
        s.done++;
      }
      interviewAsk();
    };
  });

  let marked = null;
  let markNo = 0;
  const mark = async () => {
    const said = $("#said").value.trim();
    if (!said) {
      $("#feedback").innerHTML = `<div class="verdict close">Type roughly what you said first, then I can mark it.</div>`;
      return;
    }
    const myNo = ++markNo;
    $("#mark").disabled = true;
    $("#feedback").innerHTML = `<div class="panel muted">⏳ Marking your answer…</div>`;
    const result = await markAnswer(item, said, secs);
    if (session !== s || myNo !== markNo || !$("#feedback")) { return; }   // moved on already
    $("#mark").disabled = false;
    $("#mark").textContent = "🔁 Mark it again";
    marked = result;
    $("#feedback").innerHTML = feedbackHtml(result);
    // point at the self-rating that matches the mark
    let suggest = 1;
    if (result.score >= 5) { suggest = 2; }
    if (result.score >= 8) { suggest = 3; }
    $all("[data-score]").forEach(b => b.classList.toggle("suggested", Number(b.dataset.score) === suggest));
  };
  $("#mark").onclick = mark;
  if (transcript.trim()) { mark(); }

  session.onKey = e => {
    if (isTyping(e)) { return; }
    if (["1", "2", "3"].includes(e.key)) {
      const btn = $(`[data-score="${4 - Number(e.key)}"]`);
      if (btn) { btn.click(); }
    }
  };
}

function interviewFinish() {
  const s = session;
  const nailed = s.scores.filter(x => x === 3).length;
  const most = s.scores.filter(x => x === 2).length;
  const missed = s.scores.filter(x => x === 1).length;
  let avg = 0;
  if (s.times.length > 0) { avg = Math.round(s.times.reduce((a, b) => a + b, 0) / s.times.length); }
  let emoji = "💪";
  if (nailed >= s.total * 0.7) { emoji = "🏆"; }
  let markMsg = "";
  if (s.marks.length > 0) {
    const avgMark = s.marks.reduce((a, b) => a + b, 0) / s.marks.length;
    markMsg = ` Average mark: ${Math.round(avgMark * 10) / 10}/10.`;
  }
  finishScreen(s.deck, emoji, `${nailed} / ${s.total} nailed`,
    `${most} mostly there, ${missed} still shaky. Average answer: ${clockText(avg)} (aim for 1:00-1:30).${markMsg}`);
}

/* ---------- Interview feedback: listen, then mark out of 10 ----------
   The microphone turns what you say into text (the browser's own
   speech-to-text, free). Then it's marked: by Claude if you've added an
   API key on the ⋯ page, otherwise by a quick built-in check. */
const CLAUDE_KEY_STORE = "revise.claudeKey";   // kept apart from db so backups never contain it

function getClaudeKey() {
  try { return localStorage.getItem(CLAUDE_KEY_STORE) || ""; } catch (e) { return ""; }
}

function setClaudeKey(key) {
  try {
    if (key) { localStorage.setItem(CLAUDE_KEY_STORE, key); } else { localStorage.removeItem(CLAUDE_KEY_STORE); }
  } catch (e) { /* storage blocked: nothing to do */ }
}

function speechSupported() {
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

// onText(finalText, interimText, problem) is called as words come in.
// Returns { stop() -> Promise<transcript>, abort() } or null if it can't listen.
function startListening(onText) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { return null; }
  const rec = new SR();
  rec.lang = navigator.language || "en-GB";
  rec.continuous = true;
  rec.interimResults = true;
  let finalText = "";
  let interim = "";
  let stopping = false;
  let finished = null;

  rec.onresult = e => {
    interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) { finalText += r[0].transcript.trim() + " "; } else { interim += r[0].transcript; }
    }
    onText(finalText, interim);
  };
  rec.onerror = e => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") {
      stopping = true;
      onText(finalText, "", "🎙️ Microphone is blocked. Allow it in the browser to get feedback on what you say, or type it afterwards.");
    }
  };
  // browsers stop listening after a pause, so keep it going until you're done
  rec.onend = () => {
    if (finished) { finished(); return; }
    if (!stopping) {
      try { rec.start(); } catch (e) { /* already starting */ }
    }
  };
  try { rec.start(); } catch (e) { return null; }

  return {
    stop() {
      stopping = true;
      return new Promise(resolve => {
        let done = false;
        finished = () => {
          if (done) { return; }
          done = true;
          resolve((finalText + " " + interim).replace(/\s+/g, " ").trim());
        };
        setTimeout(finished, 1500);   // don't hang if the browser never says it's finished
        try { rec.stop(); } catch (e) { finished(); }
      });
    },
    abort() {
      stopping = true;
      try { rec.abort(); } catch (e) { /* not running */ }
    }
  };
}

async function markAnswer(item, said, secs) {
  if (getClaudeKey()) {
    try {
      return await claudeMark(item, said, secs);
    } catch (e) {
      const quick = quickMark(item, said, secs);
      quick.by = "Quick check (offline)";
      quick.note = "Claude couldn't mark this one (" + e.message + "), so this is the quick check instead.";
      return quick;
    }
  }
  return quickMark(item, said, secs);
}

function referenceFor(item) {
  const parts = [];
  if (item.cue) { parts.push("Cue points:\n" + item.cue.back); }
  if (item.answer && (!item.cue || item.answer !== item.cue.back)) { parts.push("Model answer:\n" + item.answer); }
  return parts.join("\n\n");
}

const MARK_SYSTEM = `You are an experienced assessor running a practice interview (for example an apprenticeship end-point assessment professional discussion). The candidate answered a question out loud; you get their words as an automatic speech-to-text transcript.

Mark the answer out of 10 and coach them:
- Judge the content: does it answer the question, cover the key points in the reference answer, explain why, and give a real, specific example from their own work?
- Judge the delivery: clear structure (answer, why, example, stop), concise, 60-90 seconds is ideal, little waffle or filler.
- If the question asks them to evaluate, compare or recommend, check they actually did that (and picked and justified a winner where asked).
- The transcript is from speech recognition: ignore missing punctuation, odd capitals and obviously misheard words. Never mark them down for transcription errors.
- The reference answer is a guide, not a script. Credit correct points said in their own words.
- 9-10: would impress a real assessor. 7-8: solid with small gaps. 5-6: partly there. 3-4: big gaps. 0-2: off topic or almost nothing.

Write in plain, friendly UK English, speaking to the candidate as "you". Keep every point short and specific to what they actually said. Give 0 improvements only if it really was a 10.`;

const MARK_SCHEMA = {
  type: "object",
  properties: {
    score: { type: "integer", description: "Mark out of 10" },
    summary: { type: "string", description: "One sentence verdict" },
    strengths: { type: "array", items: { type: "string" } },
    improvements: { type: "array", items: { type: "string" } },
    better_answer: { type: "string", description: "A stronger version of their answer, in their voice, about 60-90 seconds spoken" }
  },
  required: ["score", "summary", "strengths", "improvements", "better_answer"],
  additionalProperties: false
};

async function claudeMark(item, said, secs) {
  let task = `Question: ${item.q}\n\nThey spoke for ${clockText(secs)}.`;
  const hint = distinctionHint(item.q);
  if (hint) { task += `\n\nAssessor note: ${hint.replace(/^🎯\s*/, "")}`; }
  const ref = referenceFor(item);
  if (ref) { task += `\n\n<reference>\n${ref}\n</reference>`; }
  task += `\n\n<transcript>\n${said}\n</transcript>`;

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": getClaudeKey(),
      "anthropic-version": "2026-10-21",
      "anthropic-beta": "server-side-fallback-2026-07-01",
      "anthropic-dangerous-direct-browser-access": "true"
    },
    body: JSON.stringify({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      system: MARK_SYSTEM,
      messages: [{ role: "user", content: task }],
      output_config: { effort: "medium", format: { type: "json_schema", schema: MARK_SCHEMA } },
      fallbacks: "default"
    })
  });
  if (!res.ok) {
    let msg = "error " + res.status;
    if (res.status === 401) { msg = "the API key was rejected"; }
    try {
      const err = await res.json();
      if (res.status !== 401 && err.error && err.error.message) { msg = err.error.message; }
    } catch (e) { /* not JSON */ }
    throw new Error(msg);
  }
  const data = await res.json();
  if (data.stop_reason === "refusal") { throw new Error("it declined to mark this answer"); }
  const text = data.content.filter(b => b.type === "text").map(b => b.text).join("");
  const out = JSON.parse(text);
  return {
    score: Math.max(0, Math.min(10, Math.round(Number(out.score) || 0))),
    summary: out.summary,
    strengths: out.strengths || [],
    improvements: out.improvements || [],
    better: out.better_answer || "",
    by: "Marked by Claude"
  };
}

const FILLERS = ["um", "uh", "erm", "er", "like", "basically", "literally", "obviously", "you know", "sort of", "kind of", "i mean"];

// Offline marking: key points covered, why, example, length, waffle.
function quickMark(item, said, secs) {
  const lower = " " + norm(said) + " ";
  const words = lower.trim().split(" ").filter(Boolean);
  const refText = [item.cue ? item.cue.back : "", item.answer || ""].join(" ");
  const want = keywordStems(refText);
  const got = keywordStems(said);
  let hits = 0;
  const missed = [];
  want.forEach(k => {
    if (got.has(k)) { hits++; }
  });
  norm(refText).split(" ").forEach(w => {
    if (isKeyword(w) && !got.has(stem(w)) && !missed.includes(w) && missed.length < 8) { missed.push(w); }
  });
  let coverage = 1;
  if (want.size > 0) { coverage = Math.min(1, hits / (want.size * 0.6)); }   // 60% of the key words counts as full marks

  const hasWhy = /\b(because|so that|which means|this means|the reason|so we|so it|that way)\b/.test(lower);
  const hasExample = /\b(for example|for instance|in my (job|role|work|team|last)|at work|when i|i (built|made|used|wrote|worked|did|had|created|fixed|tested)|we (built|made|used|had|did|created))\b/.test(lower);
  let fillerCount = 0;
  FILLERS.forEach(f => {
    const m = lower.match(new RegExp(" " + f + " ", "g"));
    if (m) { fillerCount += m.length; }
  });
  const fillerRate = words.length ? fillerCount / words.length : 0;

  let score = coverage * 5;
  if (hasWhy) { score += 1.5; }
  if (hasExample) { score += 1.5; }
  if (secs >= 45 && secs <= 100) { score += 1; } else if (secs >= 30 && secs <= 120) { score += 0.5; }
  if (fillerRate < 0.03) { score += 1; } else if (fillerRate < 0.06) { score += 0.5; }
  if (words.length < 25) { score = Math.min(score, 4); }
  score = Math.max(0, Math.min(10, Math.round(score)));

  const strengths = [];
  const improvements = [];
  const pct = Math.round(Math.min(1, want.size ? hits / want.size : 1) * 100);
  if (coverage >= 0.8) { strengths.push(`You covered most of the key points (${pct}% of the key words).`); } else {
    improvements.push(`You only hit ${pct}% of the key words. Work in: ${missed.slice(0, 6).join(", ")}.`);
  }
  if (hasWhy) { strengths.push("You explained why, not just what."); } else { improvements.push("Say why it matters: add a \"because…\" or \"so that…\"."); }
  if (hasExample) { strengths.push("You backed it up with your own example."); } else { improvements.push("Give a real example from your work: \"For example, when I…\"."); }
  if (secs < 45) { improvements.push("Too short. Aim for 60-90 seconds: answer, why, example, stop."); }
  if (secs > 100) { improvements.push("Too long. Cut to the answer, the why and one example, then stop."); }
  if (secs >= 45 && secs <= 100) { strengths.push("Good length for an interview answer."); }
  if (fillerRate >= 0.04) { improvements.push(`Quite a few filler words (${fillerCount}). Pause instead of saying "um" or "like".`); }

  let summary = "Good foundations, keep building.";
  if (score >= 8) { summary = "Strong answer. An assessor would be happy with that."; }
  if (score <= 4) { summary = "Not there yet. Look at the cue points and have another go."; }
  return { score, summary, strengths, improvements, better: "", by: "Quick check (offline). Add a Claude API key on the ⋯ page for detailed feedback." };
}

function feedbackHtml(r) {
  let cls = "bad";
  if (r.score >= 5) { cls = "close"; }
  if (r.score >= 8) { cls = "good"; }
  const list = (items) => `<ul class="fb-list">${items.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`;
  let html = `<div class="panel feedback">
    <div class="fb-head">
      <div class="fb-score ${cls}">${r.score}<span>/10</span></div>
      <div><b>${esc(r.summary)}</b><div class="muted small">${esc(r.by)}</div></div>
    </div>`;
  if (r.note) { html += `<p class="help">${esc(r.note)}</p>`; }
  if (r.strengths.length) { html += `<h4>✅ What was good</h4>${list(r.strengths)}`; }
  if (r.improvements.length) { html += `<h4>🔧 How to improve</h4>${list(r.improvements)}`; } else { html += `<h4>🔧 How to improve</h4><p class="small">Nothing to change. Say it exactly like that on the day.</p>`; }
  if (r.better) { html += `<details><summary><b>💬 A stronger way to say it</b></summary><div style="margin-top:8px">${fmt(r.better)}</div></details>`; }
  return html + `</div>`;
}

/* ---------- Explain it simply (the Feynman technique) ----------
   If you can explain it to someone with no tech background, you
   really know it. Also trains the "less technical people" answer. */
const JARGON = new Set(("api apis database databases sql schema server servers client query queries function functions " +
  "method methods class classes object objects variable variables parameter parameters parameterised framework " +
  "frameworks algorithm algorithms backend frontend deploy deployed deployment repository repo branch branches merge " +
  "merged commit commits pipeline migration migrations orm linq ui ux json http https interface interfaces instance " +
  "instances null boolean integer compile compiler runtime debug debugger syntax cache caching encryption encrypted " +
  "hash hashed hashing token tokens authentication authorisation authorization mvvm xaml wpf nunit xunit regression " +
  "iteration sprint backlog stakeholder stakeholders scalability scalable latency config configuration dependency " +
  "dependencies refactor refactoring polymorphism inheritance encapsulation abstraction normalisation normalised " +
  "relational nosql crud index indexes async asynchronous synchronous viewmodel codebase").split(" "));

function explainStart(deck) {
  setHeader("Explain it simply", backPathFor(deck));
  const queue = shuffle(deck.cards).slice(0, 10);
  session = { deck: deck, queue: queue, total: queue.length, done: 0, good: 0, retried: new Set() };
  explainAsk();
}

function explainAsk() {
  const s = session;
  if (s.queue.length === 0) {
    finishScreen(s.deck, "🗣️", `${s.good} / ${s.total}`, "explained in plain English. That's your D1 communication answer getting stronger too.");
    return;
  }
  const card = s.queue[0];
  app.innerHTML = `
    ${progressBar(s.done, s.total)}
    <div class="split">
      <div class="panel">
        <div class="face-label">Explain this to a receptionist who's never coded</div>
        <div class="question big">${fmt(card.front)}</div>
        <p class="help">2-3 sentences, no jargon. Use an everyday comparison and say why it matters.</p>
      </div>
      <div>
        <textarea id="explain" rows="5" placeholder="Say it out loud, or type it here so I can check your jargon..."></textarea>
        <button class="btn primary block" id="reveal">Show the real answer</button>
      </div>
    </div>`;
  $("#reveal").onclick = () => explainReveal($("#explain").value);
}

function explainReveal(given) {
  const s = session;
  const card = s.queue[0];
  let feedback = "";
  if (given.trim()) {
    const words = norm(given).split(" ").filter(Boolean);
    const jargon = Array.from(new Set(words.filter(w => JARGON.has(w))));
    let jargonHtml = `<div class="verdict good">✅ No jargon. Receptionist-approved.</div>`;
    if (jargon.length > 0) {
      jargonHtml = `<div class="verdict close">Jargon spotted. Could you swap these for everyday words?
        <div class="chips">${jargon.map(w => `<span class="chip">${esc(w)}</span>`).join("")}</div></div>`;
    }
    const lower = given.toLowerCase();
    const checks = [
      [words.length <= 60, `Short and sweet (${words.length} words)`],
      [/\blike\b|imagine|as if|similar to|think of|same as/.test(lower), "Used an everyday comparison"],
      [/\bso\b|so that|which means|\bmeans\b|because/.test(lower), "Said why it matters"]
    ];
    feedback = jargonHtml + `<div class="panel">` + checks.map(c => {
      let mark = "⬜";
      if (c[0]) { mark = "✅"; }
      return `<div>${mark} ${c[1]}</div>`;
    }).join("") + `</div>`;
  }

  app.innerHTML = `
    ${progressBar(s.done, s.total)}
    <div class="split">
      <div>
        <div class="panel"><div class="face-label">Explain</div><div class="question">${fmt(card.front)}</div></div>
        ${feedback}
      </div>
      <div>
        <div class="panel"><div class="face-label">The real answer</div><div>${fmt(card.back)}</div>${hookHtml(card)}</div>
        <div class="row">
          <button class="btn" id="bad">😬 Couldn't explain it</button>
          <button class="btn primary" id="ok">✓ Explained it well</button>
        </div>
      </div>
    </div>`;

  const next = (ok) => {
    s.queue.shift();
    markStudied();
    if (ok) {
      s.good++;
      s.done++;
    } else if (!s.retried.has(card.id)) {
      s.retried.add(card.id);
      s.queue.push(card);
    } else {
      s.done++;
    }
    explainAsk();
  };
  $("#ok").onclick = () => next(true);
  $("#bad").onclick = () => next(false);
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
    flipped: false,
    conf: null,
    confMisses: []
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
    if (s.confMisses.length > 0) {
      detail = detail + `<br><br>🚩 <b>Confident misses</b> (you were sure, but wrong). Read these twice:<br>` +
        s.confMisses.map(f => "• " + esc(f)).join("<br>");
    }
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
  let confChecked = "";
  if (db.settings.confidence) { confChecked = "checked"; }
  s.conf = null;

  // Confidence check: say how sure you are BEFORE you see the answer.
  // Confident-but-wrong answers ("hypercorrection") stick best once corrected.
  let controls = `<button class="btn primary block" id="show">Show answer</button>`;
  if (db.settings.confidence) {
    controls = `<p class="help center" style="margin:0 0 6px">How sure are you? (then it flips)</p>
      <div class="row conf">
        <button class="btn" data-c="guess">😬 Guess</button>
        <button class="btn" data-c="think">🤔 Think so</button>
        <button class="btn" data-c="sure">😎 Sure</button>
      </div>`;
  }

  app.innerHTML = `
    ${progressBar(s.done, s.total)}
    <div class="split flash-split">
      <div class="flip" id="flip" role="button" tabindex="0" aria-label="Flip card">
        <div class="flip-inner">
          <div class="face front"><div class="face-label">Question</div><div class="face-text">${fmt(q)}</div><div class="hint">Tap to flip</div></div>
          <div class="face back"><div class="face-label">Answer</div><div class="face-text">${fmt(a)}</div>${hookHtml(card)}</div>
        </div>
      </div>
      <div>
        <div id="controls">${controls}</div>
        <label class="toggle"><input type="checkbox" id="conf" ${confChecked}> Confidence check (say how sure you are first)</label>
        <label class="toggle"><input type="checkbox" id="rev" ${checked}> Reverse (show the answer side first)</label>
      </div>
    </div>`;

  $("#flip").onclick = () => {
    if (!s.flipped) { flashFlip(); }
  };
  if (db.settings.confidence) {
    $all("[data-c]").forEach(b => {
      b.onclick = () => {
        s.conf = b.dataset.c;
        flashFlip();
      };
    });
  } else {
    $("#show").onclick = flashFlip;
  }
  $("#rev").onchange = e => {
    db.settings.reverse = e.target.checked;
    saveDb();
    s.flipped = false;
    flashShow();
  };
  $("#conf").onchange = e => {
    db.settings.confidence = e.target.checked;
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
  let r = rating;
  let comeBackAfter = 3;
  if (s.conf === "sure" && rating === 0) {
    // hypercorrection: you were sure and wrong. Flag it and bring it back fast.
    card.confMisses = (card.confMisses || 0) + 1;
    if (!s.confMisses.includes(card.front)) { s.confMisses.push(card.front); }
    comeBackAfter = 1;
    toast("🚩 Confident miss! Read it twice. These stick best once fixed.");
  }
  if (s.conf === "guess" && rating >= 2) {
    // a lucky guess isn't knowing it yet
    r = 1;
    toast("🎲 Lucky guess counts as Hard, so it comes back sooner.");
  }
  if (!s.cram) { schedule(card, r); }
  markStudied();
  if (rating === 0) {
    // put it back a few cards later so you see it again this round
    s.queue.splice(Math.min(s.queue.length, comeBackAfter), 0, card);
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
  let rows = 4;
  let placeholder = "Type the answer from memory...";
  let padButton = "";
  let areaClass = "";
  if (pencilOn()) {
    rows = 6;
    areaClass = "pen-area";
    placeholder = "Write here with your Pencil, or use the pad...";
    padButton = `<button class="btn block" id="pad">✍️ Write it on the pad</button>`;
  }
  app.innerHTML = `
    ${progressBar(s.done, s.total)}
    <div class="split">
      <div class="panel"><div class="face-label">Question</div><div class="question">${fmt(card.front)}</div></div>
      <div>
        <textarea id="ans" class="${areaClass}" rows="${rows}" placeholder="${placeholder}"></textarea>
        ${padButton}
        <button class="btn primary block" id="check">Check</button>
        <button class="btn ghost block" id="idk">No idea, show me</button>
        ${pencilToggleHtml()}
      </div>
    </div>`;
  wirePencilToggle(writeShow);
  if (pencilOn()) {
    $("#pad").onclick = () => {
      openPad("Your answer", text => {
        const box = $("#ans");
        if (!box) { return; }
        if (box.value.trim()) {
          box.value = box.value.trim() + " " + text;
        } else {
          box.value = text;
        }
      });
    };
  } else {
    $("#ans").focus();
  }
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
          <p class="help">Green = key words you got. Red = ones you missed.</p>${hookHtml(card)}</div>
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
    $("#next").innerHTML = hookHtml(card) + `<button class="btn primary block" id="nextBtn">${label}</button>`;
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
    if (s.deck.id === ALL_ID) { db.stats.bestMatchAll = ms; }
    if (s.deck.id === DIST_ID) { db.stats.bestMatchDist = ms; }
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

// Random note that isn't one of the last few you had (so no instant repeats)
let recentNotes = [];
function randomNote(deck) {
  if (deck.notes.length === 0) { return null; }
  const keep = Math.min(5, deck.notes.length - 1);
  let pool = deck.notes.filter(n => !recentNotes.slice(-keep).includes(n.id));
  if (pool.length === 0) { pool = deck.notes; }
  const pick = pool[Math.floor(Math.random() * pool.length)];
  recentNotes.push(pick.id);
  recentNotes = recentNotes.slice(-20);
  return pick;
}

function gapsStart(deck, note) {
  setHeader("Fill the gaps", backPathFor(deck));
  const built = buildGaps(note.text, db.settings.density || 0.3);
  session = { deck: deck, note: note, parts: built.parts, auto: built.auto, complete: false, firstScore: null };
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
    let width = Math.min(30, Math.max(4, p.gap.length + 2));
    let gapClass = "gap";
    if (pencilOn()) {
      // handwriting needs room: never narrower than 9 letters
      width = Math.max(9, width);
      gapClass = "gap pen";
    }
    const html = `<input class="${gapClass}" data-g="${gapNo}" style="width:${width}ch" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Gap ${gapNo + 1}">`;
    gapNo++;
    return html;
  }).join("");
  s.answers = s.parts.filter(p => p.gap !== undefined).map(p => p.gap);
  s.misses = s.answers.map(() => 0);

  let newGaps = "";
  if (s.auto) { newGaps = `<button class="btn" id="reshuffle">🔀 New gaps</button>`; }

  let padButton = "";
  let penHelp = "";
  if (pencilOn()) {
    padButton = `<button class="btn primary block" id="pad">✍️ Write the next gap</button>`;
    penHelp = `<p class="help">Write straight in a gap with your Pencil, or tap <b>Write the next gap</b> to use the pad. Right answers tick green on their own.</p>`;
  }

  app.innerHTML = `
    <h2 style="margin-top:4px">${esc(note.title)}</h2>
    <div class="split wide-left">
      <div class="passage">${passage}</div>
      <div>
        ${densityPicker}
        <div id="result"></div>
        ${penHelp}
        ${padButton}
        <div class="row">
          <button class="btn" id="hint">💡 First letters</button>
          ${newGaps}
        </div>
        <button class="btn primary block" id="check">Check answers</button>
        ${pencilToggleHtml()}
        ${nextNoteButtons(deck)}
      </div>
    </div>`;
  wireNextNote(deck);
  wirePencilToggle(() => gapsStart(deck, note));

  const inputs = $all(".gap");
  // in Pencil mode don't focus a gap straight away: on a phone that pops the keyboard up
  if (inputs.length > 0 && !pencilOn()) { inputs[0].focus(); }
  if (pencilOn()) {
    s.lastGap = null;
    $("#pad").onclick = () => gapsPad(inputs);
  }
  inputs.forEach((inp, i) => {
    inp.addEventListener("focus", () => { s.lastGap = inp; });
    if (pencilOn()) {
      // Scribble (Apple Pencil handwriting) has no Enter key, so tick right answers on their own
      inp.addEventListener("input", () => {
        clearTimeout(inp.penTimer);
        inp.penTimer = setTimeout(() => gapsAutoTick(inputs, i), 700);
      });
    }
    inp.addEventListener("keydown", e => {
      if (e.key !== "Enter") { return; }
      e.preventDefault();
      if (s.complete) {
        gapsNext();
        return;
      }
      // jump to the next gap that isn't already right; after the last one, check
      const next = inputs.find((x, j) => j > i && !x.readOnly);
      if (next) {
        next.focus();
      } else {
        gapsCheck();
      }
    });
    // once you start retyping a wrong gap, drop the red
    inp.addEventListener("input", () => inp.classList.remove("wrong"));
  });

  $("#check").onclick = () => {
    if (s.complete) {
      gapsNext();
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

function nextNoteButtons(deck) {
  if (deck.notes.length < 2) { return ""; }
  return `<div class="row" style="margin-top:10px">
    <button class="btn" id="nextNote">🎲 Next note</button>
    <a class="btn ghost" href="#/deck/${deck.id}/pick/gaps">Choose a note</a>
  </div>`;
}

function wireNextNote(deck) {
  const btn = $("#nextNote");
  if (btn) {
    btn.onclick = () => {
      window.scrollTo(0, 0);
      gapsStart(deck, randomNote(deck));
    };
  }
}

// After all gaps are right: a new random note (or fresh gaps if there's only one note)
function gapsNext() {
  const s = session;
  window.scrollTo(0, 0);
  if (s.deck.notes.length > 1) {
    gapsStart(s.deck, randomNote(s.deck));
  } else {
    gapsStart(s.deck, s.note);
  }
}

// Right gaps lock green. Wrong ones CLEAR so you type them again:
// 1st miss = first-letter hint, 2nd miss = the answer is shown next to it.
function gapsCheck() {
  const s = session;
  markStudied();
  const inputs = $all(".gap");
  let right = 0;
  inputs.forEach((inp, i) => {
    if (inp.readOnly) {
      right++;
      return;
    }
    const answer = s.answers[i];
    if (gapIsRight(inp.value, answer)) {
      gapLock(inp);
      right++;
      return;
    }
    s.misses[i]++;
    inp.value = "";
    inp.classList.add("wrong");
    if (s.misses[i] === 1) {
      inp.placeholder = answer.charAt(0) + "…";
    } else {
      inp.placeholder = "";
      const label = inp.nextElementSibling;
      if (!label || !label.classList.contains("fix")) {
        inp.insertAdjacentHTML("afterend", `<span class="fix">${esc(answer)}</span>`);
      }
    }
  });

  const total = s.answers.length;
  if (s.firstScore === null) { s.firstScore = right; }

  if (right === total) {
    s.complete = true;
    let firstTry = `${s.firstScore} / ${total} first time.`;
    if (s.firstScore === total) { firstTry = "All first time. Clean 🔥"; }
    $("#result").innerHTML = `<div class="verdict good">✅ All ${total} gaps right! ${firstTry}<br><span class="small">Press Enter for the next one.</span></div>`;
    let label = "Next note →";
    if (s.deck.notes.length < 2) { label = "Go again →"; }
    $("#check").textContent = label;
    $("#check").focus();
    return;
  }

  let cls = "bad";
  if (right / total >= 0.5) { cls = "close"; }
  $("#result").innerHTML = `<div class="verdict ${cls}">${right} / ${total} right. The wrong ones are cleared: type them again and press Enter.</div>`;
  const firstWrong = inputs.find(x => !x.readOnly);
  if (firstWrong && !pencilOn()) { firstWrong.focus(); }
}

// A right gap goes green and can't be changed any more
function gapLock(inp) {
  inp.readOnly = true;
  inp.classList.remove("wrong");
  inp.classList.remove("target");
  inp.classList.add("right");
  const label = inp.nextElementSibling;
  if (label && label.classList.contains("fix")) { label.remove(); }
}

// Pencil mode: a gap that's right ticks itself once you stop writing.
// Wrong ones are left alone (you might still be writing) until you press Check.
function gapsAutoTick(inputs, i) {
  const s = session;
  const inp = inputs[i];
  if (!inp || inp.readOnly || s.complete) { return; }
  if (!gapIsRight(inp.value, s.answers[i])) { return; }
  gapLock(inp);
  const left = inputs.filter(x => !x.readOnly);
  if (left.length === 0) {
    gapsCheck();   // all done: shows the score and the Next note button
  }
}

// Pencil mode: write the next empty gap on the pad, Claude turns it into text
function gapsPad(inputs) {
  const s = session;
  let target = null;
  if (s.lastGap && !s.lastGap.readOnly && !s.lastGap.value.trim()) {
    target = s.lastGap;
  }
  if (!target) { target = inputs.find(x => !x.readOnly && !x.value.trim()); }
  if (!target) { target = inputs.find(x => !x.readOnly); }
  if (!target) {
    toast("Every gap is filled in. Press Check answers.");
    return;
  }
  inputs.forEach(x => x.classList.remove("target"));
  target.classList.add("target");
  target.scrollIntoView({ block: "center", behavior: "smooth" });
  const n = Number(target.dataset.g) + 1;
  openPad(`Gap ${n}`, text => {
    target.value = text;
    s.lastGap = null;
    target.classList.remove("wrong");
    gapsAutoTick(inputs, n - 1);
  }, () => target.classList.remove("target"));
}

/* ---------- Pencil mode: write instead of type ----------
   Two ways to write:
   1. Straight into a box. On iPad, Apple's own "Scribble" turns Apple Pencil
      writing in any text box into text (free, works offline). Pencil mode just
      makes the boxes big enough and ticks right answers on their own.
   2. On the pad: a drawing area. Your writing is sent as a picture to Claude
      (needs the API key from the ⋯ page) and comes back as text. */
function pencilOn() {
  return Boolean(db.settings.pencil);
}

function pencilToggleHtml() {
  let checked = "";
  if (pencilOn()) { checked = "checked"; }
  return `<label class="toggle"><input type="checkbox" id="pencil" ${checked}> ✍️ Pencil mode (write instead of type)</label>`;
}

function wirePencilToggle(restart) {
  const box = $("#pencil");
  if (!box) { return; }
  box.onchange = () => {
    db.settings.pencil = box.checked;
    saveDb();
    restart();
  };
}

// Opens the writing pad. onText(text) gets what Claude read; onClose() runs however it closes.
function openPad(title, onText, onClose) {
  const old = document.querySelector(".pad-wrap");
  if (old) { old.remove(); }
  const wrap = document.createElement("div");
  wrap.className = "pad-wrap";
  let keyNote = "";
  if (!getClaudeKey()) {
    keyNote = `<p class="pad-msg warn">The pad needs a Claude API key (⋯ page) to read your writing. On an iPad you can skip the pad and write straight in the box instead.</p>`;
  }
  wrap.innerHTML = `
    <div class="pad-box" role="dialog" aria-label="Writing pad">
      <div class="pad-head">
        <b>✍️ ${esc(title)}</b>
        <button class="icon-btn" id="padClose" aria-label="Close">✕</button>
      </div>
      <canvas class="pad-canvas" id="padCanvas"></canvas>
      ${keyNote}
      <p class="pad-msg" id="padMsg">Write the answer, then tap Turn into text.</p>
      <div class="row">
        <button class="btn" id="padUndo">↩ Undo</button>
        <button class="btn" id="padClear">Clear</button>
        <button class="btn primary" id="padDone">Turn into text</button>
      </div>
    </div>`;
  document.body.appendChild(wrap);

  const canvas = wrap.querySelector("#padCanvas");
  const ctx = canvas.getContext("2d");
  const ratio = Math.min(2, window.devicePixelRatio || 1);   // sharp, but not a huge picture to send
  const size = { w: 0, h: 0 };

  const strokes = [];
  let current = null;
  let penSeen = false;
  let busy = false;

  // match the drawing surface to the pad's size on screen (again if the screen changes, e.g. unfolding the Duo)
  function fitCanvas() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === size.w && h === size.h) { return; }
    size.w = w;
    size.h = h;
    canvas.width = Math.max(1, Math.round(w * ratio));
    canvas.height = Math.max(1, Math.round(h * ratio));
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    redraw();
  }
  function onResize() {
    if (!document.body.contains(wrap)) {
      window.removeEventListener("resize", onResize);
      return;
    }
    fitCanvas();
  }
  window.addEventListener("resize", onResize);

  function redraw() {
    ctx.fillStyle = "#ffffff";   // always dark ink on white, so it reads clearly
    ctx.fillRect(0, 0, size.w, size.h);
    ctx.strokeStyle = "#111111";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    strokes.forEach(st => {
      ctx.beginPath();
      st.forEach((pt, k) => {
        if (k === 0) {
          ctx.moveTo(pt[0], pt[1]);
          ctx.lineTo(pt[0] + 0.1, pt[1] + 0.1);   // so a dot still shows
        } else {
          ctx.lineTo(pt[0], pt[1]);
        }
      });
      ctx.stroke();
    });
  }
  fitCanvas();

  function point(e) {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left - canvas.clientLeft, e.clientY - r.top - canvas.clientTop];
  }

  canvas.addEventListener("pointerdown", e => {
    if (e.pointerType === "pen") { penSeen = true; }
    // palm rejection: once the Pencil has been used, ignore fingers on the pad
    if (e.pointerType === "touch" && penSeen) { return; }
    e.preventDefault();
    fitCanvas();
    canvas.setPointerCapture(e.pointerId);
    current = [point(e)];
    strokes.push(current);
    redraw();
  });
  canvas.addEventListener("pointermove", e => {
    if (!current) { return; }
    let events = [e];
    if (e.getCoalescedEvents) { events = e.getCoalescedEvents(); }   // smoother lines from fast pens
    events.forEach(ev => current.push(point(ev)));
    redraw();
  });
  function endStroke() { current = null; }
  canvas.addEventListener("pointerup", endStroke);
  canvas.addEventListener("pointercancel", endStroke);

  function close() {
    wrap.remove();
    if (onClose) { onClose(); }
  }
  const msg = wrap.querySelector("#padMsg");
  wrap.querySelector("#padClose").onclick = close;
  wrap.querySelector("#padUndo").onclick = () => {
    strokes.pop();
    redraw();
  };
  wrap.querySelector("#padClear").onclick = () => {
    strokes.length = 0;
    redraw();
  };
  wrap.querySelector("#padDone").onclick = async () => {
    if (busy) { return; }
    if (strokes.length === 0) {
      msg.textContent = "Write something first 👀";
      return;
    }
    if (!getClaudeKey()) {
      msg.textContent = "Add a Claude API key on the ⋯ page first, or write straight in the box on an iPad.";
      return;
    }
    busy = true;
    const done = wrap.querySelector("#padDone");
    done.disabled = true;
    msg.textContent = "Reading your writing…";
    try {
      const picture = canvas.toDataURL("image/png").split(",")[1];
      const text = await claudeReadHandwriting(picture);
      if (!text) {
        msg.textContent = "Couldn't make out any words. Try writing a bit bigger.";
        busy = false;
        done.disabled = false;
        return;
      }
      wrap.remove();
      onText(text);
      if (onClose) { onClose(); }
    } catch (err) {
      msg.textContent = "Claude couldn't read it (" + err.message + "). Try again.";
      busy = false;
      done.disabled = false;
    }
  };
}

const READ_SYSTEM = `You transcribe handwriting from a revision app. The picture is someone's handwritten answer to a revision question.
Return exactly the words they wrote, in reading order, as plain text on one line.
- Do NOT correct spelling, finish words, or change what they wrote: the app is testing whether they remembered it, so a misspelling must stay misspelled.
- Ignore crossed-out words and stray marks.
- If a letter is genuinely unclear, pick the most likely one.
- If there is no readable writing, return an empty string.`;

const READ_SCHEMA = {
  type: "object",
  properties: {
    text: { type: "string", description: "Exactly what was written" }
  },
  required: ["text"],
  additionalProperties: false
};

async function claudeReadHandwriting(pngBase64) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": getClaudeKey(),
      "anthropic-version": "2026-10-21",
      "anthropic-beta": "server-side-fallback-2026-07-01",
      "anthropic-dangerous-direct-browser-access": "true"
    },
    body: JSON.stringify({
      model: "claude-opus-5-5",
      max_tokens: 8000,
      system: READ_SYSTEM,
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/png", data: pngBase64 } },
          { type: "text", text: "Transcribe this handwriting." }
        ]
      }],
      output_config: { effort: "low", format: { type: "json_schema", schema: READ_SCHEMA } },
      fallbacks: "default"
    })
  });
  if (!res.ok) {
    let problem = "error " + res.status;
    if (res.status === 401) { problem = "the API key was rejected"; }
    try {
      const err = await res.json();
      if (res.status !== 401 && err.error && err.error.message) { problem = err.error.message; }
    } catch (e) { /* not JSON */ }
    throw new Error(problem);
  }
  const data = await res.json();
  if (data.stop_reason === "refusal") { throw new Error("it declined to read this one"); }
  const text = data.content.filter(b => b.type === "text").map(b => b.text).join("");
  const out = JSON.parse(text);
  return String(out.text || "").replace(/\s+/g, " ").trim();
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
      <h3>🎤 Interview feedback</h3>
      <p class="muted small">In Mock interview, what you say is turned into text and marked out of 10 with tips.
        Without a key you get a quick built-in check. Add a Claude API key (from console.anthropic.com, you pay per use,
        roughly a penny or two per answer) for proper feedback from Claude. The key stays on this device only and is never put in backups.</p>
      <input type="password" id="claudeKey" placeholder="sk-ant-..." autocomplete="off" spellcheck="false" value="${esc(getClaudeKey())}">
      <div class="row" style="margin-top:10px">
        <button class="btn primary" id="saveKey">Save key</button>
        <button class="btn" id="clearKey">Remove key</button>
      </div>
    </div>

    <div class="panel">
      <h3>🧹 Start fresh</h3>
      <p class="muted small">Deletes everything on this device and puts the sample subject back.</p>
      <button class="btn danger" id="reset">Reset app</button>
    </div>`;

  $("#saveKey").onclick = () => {
    const key = $("#claudeKey").value.trim();
    setClaudeKey(key);
    if (key) { toast("Key saved. Interview answers will be marked by Claude ✅"); } else { toast("No key, using the quick check."); }
  };
  $("#clearKey").onclick = () => {
    setClaudeKey("");
    $("#claudeKey").value = "";
    toast("Key removed.");
  };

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
    } else {
      // yours is newer, but still pick up anything new the backup adds (e.g. a memory hook)
      Object.keys(item).forEach(k => {
        if (existing[k] === undefined) { existing[k] = item[k]; }
      });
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
   Focus timer (Pomodoro): 25 minutes on, 5 off. Short focused blocks with
   breaks beat one long slog. Lives in the top bar, keeps going across pages.
   --------------------------------------------------------------------- */
const FOCUS_MIN = 25;
const BREAK_MIN = 5;
const focusBtn = document.getElementById("focusBtn");

function focusTick() {
  const f = db.settings.focus;
  if (!f) {
    focusBtn.textContent = "⏱️ Focus";
    focusBtn.className = "focus-chip";
    return;
  }
  const left = Math.max(0, Math.round((f.end - Date.now()) / 1000));
  if (left === 0) {
    if (f.mode === "focus") {
      db.stats.focusBlocks = (db.stats.focusBlocks || 0) + 1;
      db.settings.focus = { mode: "break", end: Date.now() + BREAK_MIN * 60000 };
      toast("☕ Block done! 5 minute break. Get up, drink some water.");
    } else {
      db.settings.focus = null;
      toast("🔔 Break's over. Start the next block when you're ready.");
    }
    if (navigator.vibrate) { navigator.vibrate([200, 100, 200]); }
    saveDb();
    focusTick();
    return;
  }
  let icon = "🎯";
  let cls = "focus-chip on";
  if (f.mode === "break") {
    icon = "☕";
    cls = "focus-chip break";
  }
  focusBtn.textContent = icon + " " + clockText(left);
  focusBtn.className = cls;
}

focusBtn.addEventListener("click", () => {
  if (db.settings.focus) {
    if (confirm("Stop the timer?")) { db.settings.focus = null; }
  } else {
    db.settings.focus = { mode: "focus", end: Date.now() + FOCUS_MIN * 60000 };
    toast("🎯 25 minutes of focus. Phone on silent, go!");
  }
  saveDb();
  focusTick();
});
setInterval(focusTick, 1000);

/* ---------------------------------------------------------------------
   One-day plan + daily goal (home screen)
   --------------------------------------------------------------------- */
function dayPlan() {
  const steps = [];
  const dist = distinctionDeck();
  if (dist.cards.length + dist.notes.length > 0) {
    steps.push(["🎯 Distinction questions: Flashcards", `#/deck/${DIST_ID}/study/flash`]);
    steps.push(["🎤 Distinction questions: Mock interview", `#/deck/${DIST_ID}/study/interview`]);
  }
  steps.push(["🃏 Flashcards on everything due", "#/deck/all/study/flash"]);
  steps.push(["🎤 Mock interview: 10 random questions", "#/deck/all/study/interview"]);
  steps.push(["🗣️ Explain it simply ×10", "#/deck/all/study/explain"]);
  steps.push(["🧠 Blurt 3 answers you're shakiest on", "#/deck/all/pick/blurt"]);
  steps.push(["🕳️ Fill the gaps on random notes", "#/deck/all/study/gaps/random"]);
  steps.push(["🌙 Evening: Flashcards again (whatever's due)", "#/deck/all/study/flash"]);
  return steps;
}

function planHtml() {
  if (db.decks.length === 0) { return ""; }
  const today = dayKey();
  let done = [];
  if (db.stats.plan && db.stats.plan.day === today) { done = db.stats.plan.done; }
  const count = reviewsToday();
  const goal = db.settings.goal;
  let cramChecked = "";
  if (db.settings.cramDay) { cramChecked = "checked"; }
  let open = "open";
  if (db.settings.planClosed) { open = ""; }

  return `<details class="panel plan" id="plan" ${open}>
    <summary><b>📅 Today's plan</b> <span class="muted small">${count} / ${goal} reviews · ${done.length} / ${dayPlan().length} blocks</span></summary>
    <div class="progress" style="margin:10px 0"><div class="bar"><i style="width:${Math.min(100, Math.round((count / goal) * 100))}%"></i></div>
      <button class="btn ghost small" id="goal" style="min-height:0;padding:2px 8px">Goal: ${goal}</button></div>
    <label class="toggle" style="color:var(--text)"><input type="checkbox" id="cramDay" ${cramChecked}>
      <span>⚡ <b>Cram day mode</b>: cards come back after minutes and hours, not days (turn it off after the exam)</span></label>
    <ol class="plan-steps">` + dayPlan().map((step, i) => {
      let checked = "";
      let cls = "";
      if (done.includes(i)) {
        checked = "checked";
        cls = "done";
      }
      return `<li class="${cls}"><input type="checkbox" data-step="${i}" ${checked} aria-label="Done">
        <a href="${step[1]}">${step[0]}</a></li>`;
    }).join("") + `</ol>
    <p class="help">One block per ⏱️ Focus timer (25 min), then take the 5 minute break. Mix topics, say answers out loud, and get a proper sleep: that's when it sticks.</p>
  </details>`;
}

function wirePlan() {
  const plan = $("#plan");
  if (!plan) { return; }
  plan.addEventListener("toggle", () => {
    db.settings.planClosed = !plan.open;
    saveDb();
  });
  $("#cramDay").onchange = e => {
    db.settings.cramDay = e.target.checked;
    saveDb();
    if (e.target.checked) {
      toast("⚡ Cram day on. Cards will come back several times today.");
    } else {
      toast("Back to normal spacing (days).");
    }
  };
  $("#goal").onclick = () => {
    const g = Number(prompt("How many reviews today?", db.settings.goal));
    if (g > 0) {
      db.settings.goal = Math.round(g);
      saveDb();
      render();
    }
  };
  $all("[data-step]").forEach(box => {
    box.onchange = () => {
      const today = dayKey();
      if (!db.stats.plan || db.stats.plan.day !== today) { db.stats.plan = { day: today, done: [] }; }
      const i = Number(box.dataset.step);
      db.stats.plan.done = db.stats.plan.done.filter(x => x !== i);
      if (box.checked) { db.stats.plan.done.push(i); }
      saveDb();
      render();
    };
  });
}

/* ---------------------------------------------------------------------
   Start up
   --------------------------------------------------------------------- */
focusTick();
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
