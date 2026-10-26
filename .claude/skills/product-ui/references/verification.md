# Verification

Run all of this before saying the UI works. Report "tested with X" with the real results.

## 1. Syntax
```bash
node --check <ui-folder>/app.js
```

## 2. Screenshots (headless Chrome)
```bash
CH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"   # Linux: google-chrome / chromium
"$CH" --headless=new --disable-gpu --hide-scrollbars --window-size=1440,900 --virtual-time-budget=4000 \
  --screenshot=/path/to/scratch/queue.png "file://$PWD/<ui-folder>/index.html#/cases"
```
Take one screenshot for each page, for the drawer on a "bad" row and a "good" row, and for each drawer tab. Read
every image yourself. Look for:
- overlapping or truncated labels
- wrapped meta rows
- empty states
- counts that don't reconcile
- a grey gap at the top (a sign that the window scrolled)

## 3. Scripted interaction test
Copy `index.html` to a temp file **in the same folder**, so relative paths still work. Append a script that drives
the UI and logs each step into an attribute, then read the DOM:
```html
<div id="o2" hidden></div>
<script>
const o2 = document.getElementById('o2'), P = (s) => o2.setAttribute('data-log', (o2.getAttribute('data-log') || '') + ' || ' + s);
const W = (ms) => new Promise(r => setTimeout(r, ms));
const key = (k) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
(async () => { try {
  try { localStorage.clear(); } catch (e) {}
  location.hash = '#/cases'; await W(300); P('start');
  key('j'); key('j'); await W(50); P('kb=' + document.querySelector('tr.kb').dataset.id);
  key('Enter'); await W(300); P('open=' + location.hash);
  // assign, status, comment, j in the drawer, Esc, view tab, bulk select, sort, full page, KPI -> view ...
} catch (e) { P('ERR ' + e.message); } })();
</script>
```
```bash
"$CH" --headless=new --disable-gpu --virtual-time-budget=10000 --dump-dom "file://$PWD/<ui-folder>/_test.html" | grep -o 'data-log="[^"]*"'
rm <ui-folder>/_test.html
```
Log progressively. Replacing `body` at the end loses everything if the virtual time runs out.

## 4. Checklist
- [ ] Every number on Overview opens a view whose count matches it.
- [ ] Every claim or finding links to its evidence; evidence shows the source lines or the image.
- [ ] Derived fields explain their formula; local fields say "saved in this browser".
- [ ] Placeholder pages say they are not built.
- [ ] No console errors (open once in a real browser, or add `window.onerror` to the test).
- [ ] Narrow width (≤1100px): sidebar collapses to icons, drawer full width.
