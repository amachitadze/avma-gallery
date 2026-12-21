// 1) "What's new": after the app was updated, shows the notes of the versions the user has not seen yet (once).
// 2) Installed Windows app only: the launcher opens the app at once, updates the files in the background and writes
//    update-ready.js next to index.html. This script notices it and offers "Reload" / "Later" (with the notes of the new version).
(function () {
  const cmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
  const sorted = (l) => (Array.isArray(l) ? l.filter((e) => e && e.v).slice().sort((a, b) => cmp(b.v, a.v)) : []);
  const log = sorted(window.AVMA_CHANGELOG);
  const current = log[0] ? log[0].v : '0.0.0';
  const KEY = 'avmaSeenVersion';
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; return e; };
  function list(entries, max) {
    const ul = el('ul', 'upd-list');
    let n = 0;
    entries.forEach((e) => (e.notes || []).forEach((t) => { if (n++ < max) ul.appendChild(el('li', '', t)); }));
    return ul;
  }

  /* ---- what's new (after an update) ---- */
  function whatsNew() {
    let seen = null;
    try { seen = localStorage.getItem(KEY); } catch (e) { return; }
    if (seen === current) return;
    const done = () => { try { localStorage.setItem(KEY, current); } catch (e) { /* ignore */ } };
    // first visit: nothing to explain. Someone who used the app before this feature existed counts as "had 1.0.0".
    if (!seen) { let used = false; try { used = localStorage.length > 0; } catch (e) { /* ignore */ } if (!used) return done(); seen = '1.0.0'; }
    const fresh = log.filter((e) => cmp(e.v, seen) > 0 && cmp(e.v, current) <= 0).slice(0, 4);
    if (!fresh.length) return done();
    const ov = el('div', 'tr-ov fixed inset-0');
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    const box = el('div', 'tr-box tr-small');
    const head = el('div', 'tr-head'); const h = el('h3'); h.appendChild(el('i', 'fa-solid fa-wand-magic-sparkles')); h.appendChild(document.createTextNode('რა შეიცვალა')); head.appendChild(h);
    const body = el('div', 'upd-wn');
    fresh.forEach((e) => { if (fresh.length > 1) body.appendChild(el('div', 'upd-v', 'ვერსია ' + e.v)); body.appendChild(list([e], 8)); });
    const foot = el('div', 'upd-wn-foot'); const ok = el('button', 'tr-btn primary', 'გასაგებია'); ok.type = 'button'; foot.appendChild(ok);
    box.append(head, body, foot); ov.appendChild(box);
    const close = () => { done(); ov.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = (ev) => { if (ev.key === 'Escape') close(); };
    ok.onclick = close; ov.onclick = (ev) => { if (ev.target === ov) close(); }; document.addEventListener('keydown', onKey, true);
    setTimeout(() => { document.body.appendChild(ov); ok.focus(); }, 1200);
  }
  whatsNew();

  /* ---- installed app: "new version ready" ---- */
  const build = window.AVMA_BUILD;
  if (!build || build === 'web' || location.protocol !== 'file:') return;
  let shown = false;
  function banner(sha, notes) {
    if (shown || sessionStorage.getItem('avmaUpdLater') === sha) return;
    shown = true;
    const b = el('div', 'upd-banner'); b.setAttribute('role', 'status');
    const txt = el('div', 'upd-txt'); txt.appendChild(el('b', '', 'ახალი ვერსია მზადაა'));
    txt.appendChild(el('span', '', 'განახლება უკვე ჩამოტვირთულია. გადატვირთვის შემდეგ ახალი ვერსია გაიხსნება.'));
    if (notes && notes.length) txt.appendChild(list(notes, 4));
    const btns = el('div', 'upd-btns'); const later = el('button', 'upd-later', 'მოგვიანებით'); const go = el('button', 'upd-go', 'გადატვირთვა');
    later.type = go.type = 'button';
    later.onclick = () => { sessionStorage.setItem('avmaUpdLater', sha); b.remove(); };
    go.onclick = () => location.reload();
    btns.append(later, go); b.append(txt, btns); document.body.appendChild(b);
  }
  function loadScript(src, cb) {
    const s = document.createElement('script'); s.src = src + '?t=' + Date.now();
    s.onload = () => { s.remove(); cb(true); }; s.onerror = () => { s.remove(); cb(false); };
    document.head.appendChild(s);
  }
  function poll() {
    delete window.AVMA_READY;
    loadScript('update-ready.js', (ok) => {
      if (!ok || !window.AVMA_READY || window.AVMA_READY === build) return;
      const sha = window.AVMA_READY;
      loadScript('assets/js/changelog.js', () => {            // the new copy is already on disk: read what it changed
        const notes = sorted(window.AVMA_CHANGELOG).filter((e) => cmp(e.v, current) > 0);
        window.AVMA_CHANGELOG = log;                // keep this page's own list
        banner(sha, notes);
      });
    });
  }
  setTimeout(poll, 5000);
  setInterval(poll, 20000);
})();
