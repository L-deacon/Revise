# Revise

Flashcards and revision games that work on your phone and your PC. No build step, no server, no login:
it's plain HTML, CSS and JavaScript, so GitHub Pages can host it for free.

## Revision modes

**Short answers (cards)**

| Mode | What it does |
| --- | --- |
| 🃏 Flashcards | Flip a card, rate Again / Hard / Good / Easy. Spaced repetition brings tricky cards back sooner and easy ones later. |
| ✍️ Write it | Type the answer from memory. Key words you got go green, missed ones go red. |
| 🅰️ Multiple choice | Pick the right answer out of four (wrong answers come from your other cards). |
| 🧩 Match up | Pair 6 questions with their answers against the clock. Saves your best time. |

**Long answers (notes)**

| Mode | What it does |
| --- | --- |
| 🕳️ Fill the gaps | Your note with words blanked out. Wrap words in `[square brackets]` to pick the gaps, or let it pick random ones (Light / Medium / Heavy). |
| 🔤 First letters | Three levels: read it, first letter of each word only, then fully blank. Tap a word to check it. |
| 🧠 Blurt | Write everything you remember, then see which key words you missed and your % score. |

Also: paste lots of cards at once (`question | answer`, `question - answer`, `question: answer`, or two columns from Excel),
a daily streak, dark mode, works offline, and installs to your home screen.

## Where your data lives (read this!)

Everything is saved **in the browser on that device** (`localStorage`). Your phone and PC don't share it automatically.
To move things across: **⋯ → Download backup** on one device, then **⋯ → Import** on the other ("Merge" keeps the newest version of each card).

On iPhone, **add it to your Home Screen**: Safari can wipe data for websites you haven't opened for 7 days, but not for Home Screen apps.

## Run it on your PC

Double-clicking `index.html` works, but offline mode needs a proper web address. For that:

```powershell
python -m http.server 8743
```

then open http://localhost:8743

## Publish with GitHub Pages

1. Create an empty repository on github.com (e.g. `revise`). It must be **public** for free GitHub Pages.
2. In this folder:

   ```powershell
   git init
   git add .
   git commit -m "Revise flashcard app"
   git branch -M main
   git remote add origin https://github.com/YOUR-USERNAME/revise.git
   git push -u origin main
   ```

3. On GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main`, folder `/ (root)` → Save**.
4. After a minute or two it's live at `https://YOUR-USERNAME.github.io/revise/`.
5. Open that on your phone and add it to your Home Screen.

Updates: commit and push, and the site updates in a minute or two. The app checks for the newest version every time it opens with signal.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The page shell |
| `styles.css` | All the styling (light + dark mode) |
| `app.js` | Everything else: saving, pages, the 7 revision modes |
| `sw.js` | Service worker: offline support, always tries the newest version first |
| `manifest.webmanifest` | Lets phones install it as an app (name, icon, colours) |
| `icons/` | App icons |
