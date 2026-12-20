/* AvmaDrive: trash bin and rename for real files on disk (File System Access API).
   - "Delete" never erases a file. It moves it into the hidden-from-the-app folder ".AvmaDrive-Trash" inside the connected folder.
   - Only "Delete forever" inside the trash erases a file for good (after a confirmation).
   - Tags, favourites and notes of a trashed file are kept next to it (".avma-trash.json") and come back on restore.
   Globals from app.js used here: folders, albums, rootHandles, accessGranted, sessionFiles, thumbCache, toast, pushUndo,
   persistData, renderFolders, recountFolder, clearSelection, selected, selKeyParts, currentGalleryItem, mediaType,
   makeThumbBlob, choiceDialog, joinPath, fmtSize, fmtDate. */
(function () {
    'use strict';
    const TRASH = '.AvmaDrive-Trash';
    const META = '.avma-trash.json';
    const AK = '\u0001';
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const clone = (o) => JSON.parse(JSON.stringify(o));
    const rootFolder = (rid) => folders.find((f) => f.id === rid);
    const handleOf = (rid) => rootHandles.get(rid);

    /* ---------- permission + low-level disk helpers ---------- */
    async function writeAccess(rid) {
        const h = handleOf(rid);
        if (!h || !h.queryPermission) return false;
        try {
            if ((await h.queryPermission({ mode: 'readwrite' })) === 'granted') { accessGranted.add(rid); return true; }
            if ((await h.requestPermission({ mode: 'readwrite' })) === 'granted') { accessGranted.add(rid); return true; }
        } catch (e) { console.warn(e); }
        return false;
    }
    async function dirAt(root, segs, create) {
        let d = root;
        for (const s of segs) d = await d.getDirectoryHandle(s, create ? { create: true } : undefined);
        return d;
    }
    async function fileExists(dir, name) {
        try { await dir.getFileHandle(name); return true; }
        catch (e) { if (e.name === 'NotFoundError') return false; if (e.name === 'TypeMismatchError') return true; throw e; }
    }
    async function freeName(dir, name) {
        if (!(await fileExists(dir, name))) return name;
        const m = name.match(/^(.*?)(\.[^.]*)?$/);
        const base = m[1], ext = m[2] || '';
        for (let i = 2; i < 1000; i++) {
            const n = base + ' (' + i + ')' + ext;
            if (!(await fileExists(dir, n))) return n;
        }
        throw new Error('name');
    }
    // Moves a file inside one connected folder. exact=true: use the exact target name or fail with ExistsError.
    async function moveFile(root, from, to, exact) {
        const srcDir = await dirAt(root, from.slice(0, -1), false);
        const srcName = from[from.length - 1];
        const fh = await srcDir.getFileHandle(srcName);
        const dstDir = await dirAt(root, to.slice(0, -1), true);
        let dstName = to[to.length - 1];
        const same = await srcDir.isSameEntry(dstDir);
        const caseOnly = same && dstName.toLowerCase() === srcName.toLowerCase();
        if (exact) {
            if (!caseOnly && (await fileExists(dstDir, dstName))) { const e = new Error('exists'); e.name = 'ExistsError'; throw e; }
        } else {
            dstName = await freeName(dstDir, dstName);
        }
        let moved = false;
        if (typeof fh.move === 'function') {
            try { if (same) await fh.move(dstName); else await fh.move(dstDir, dstName); moved = true; }
            catch (e) { if (e.name === 'NotAllowedError' || e.name === 'NoModificationAllowedError') throw e; /* not supported for this folder: copy instead */ }
        }
        if (!moved) {
            if (caseOnly) throw new Error('case-rename-unsupported');
            const file = await fh.getFile();
            const nfh = await dstDir.getFileHandle(dstName, { create: true });
            const w = await nfh.createWritable();
            try { await file.stream().pipeTo(w); }
            catch (e) { try { await dstDir.removeEntry(dstName); } catch (_) { /* ignore */ } throw e; }
            const chk = await nfh.getFile();
            if (chk.size !== file.size) { try { await dstDir.removeEntry(dstName); } catch (_) { /* ignore */ } throw new Error('copy-mismatch'); }
            await srcDir.removeEntry(srcName);
        }
        return to.slice(0, -1).concat(dstName);
    }
    async function readMeta(root) {
        try {
            const d = await root.getDirectoryHandle(TRASH);
            const f = await (await d.getFileHandle(META)).getFile();
            return JSON.parse(await f.text()) || {};
        } catch (e) { return {}; }
    }
    async function writeMeta(root, obj) {
        const d = await root.getDirectoryHandle(TRASH, { create: true });
        const w = await (await d.getFileHandle(META, { create: true })).createWritable();
        await w.write(JSON.stringify(obj));
        await w.close();
    }
    // removes empty folders inside the trash; removes the trash folder itself when nothing is left
    async function prune(dir) {
        let left = 0;
        for await (const [name, h] of dir.entries()) {
            if (h.kind === 'directory') {
                if (await prune(h)) { try { await dir.removeEntry(name); } catch (e) { left++; } } else left++;
            } else if (name !== META) left++;
        }
        return left === 0;
    }
    async function tidyTrash(root) {
        try {
            const d = await root.getDirectoryHandle(TRASH);
            if (await prune(d)) await root.removeEntry(TRASH, { recursive: true });
        } catch (e) { /* no trash folder */ }
    }
    function dropCaches(rid, path) {
        const key = rid + '|' + path.join('/');
        const u = thumbCache.get(key);
        if (u) { try { URL.revokeObjectURL(u); } catch (e) { /* ignore */ } thumbCache.delete(key); }
        sessionFiles.delete(key);
    }
    function diskError(e) {
        const n = e && e.name;
        if (n === 'NotAllowedError' || n === 'SecurityError') return 'წვდომა არ დადასტურდა. ბრაუზერის ფანჯარაში აირჩიე „ფაილების რედაქტირების“ დაშვება';
        if (n === 'NoModificationAllowedError' || n === 'InvalidStateError') return 'ფაილი სხვა პროგრამაშია გახსნილი. დახურე და ცადე ისევ';
        if (n === 'NotFoundError') return 'ფაილი დისკზე ვერ მოიძებნა. განაახლე საქაღალდე';
        if (n === 'QuotaExceededError') return 'დისკზე თავისუფალი ადგილი არ არის';
        if (n === 'ExistsError') return 'ამ სახელით ფაილი უკვე არსებობს';
        return (e && (e.message || e.name)) || 'უცნობი შეცდომა';
    }
    const releaseViewer = () => { try { if (typeof clearGalleryMedia === 'function') clearGalleryMedia(); } catch (e) { /* ignore */ } };

    /* ---------- put a restored file back into the library ---------- */
    async function addToLibrary(rid, path, saved) {
        const rootF = rootFolder(rid);
        if (!rootF) return;
        let target = rootF;
        if (path.length > 1) {
            const seg = path[0];
            target = folders.find((f) => {
                if (f.rootId !== rid || f === rootF || f.parentId !== rid) return false;
                const first = (f.mediaFiles || []).find((m) => m.path && m.path.length > 1);
                return (f.subKey || (first ? first.path[0] : f.name)) === seg;
            });
            if (!target) {
                target = { id: rid + '_' + Math.random().toString(36).substr(2, 5), rootId: rid, parentId: rid, name: seg, subKey: seg, link: joinPath(rootF.link || '', seg), image: '', category: rootF.category, photosCount: 0, videosCount: 0, mediaFiles: [] };
                folders.push(target);
            }
        }
        let size = 0, mtime = 0;
        try {
            const dir = await dirAt(handleOf(rid), path.slice(0, -1), false);
            const f = await (await dir.getFileHandle(path[path.length - 1])).getFile();
            size = f.size; mtime = f.lastModified;
        } catch (e) { /* keep zeros */ }
        const name = path[path.length - 1];
        const item = Object.assign({ type: mediaType(name) || 'image', tags: [], date: fmtDate(mtime) }, saved || {}, { name, path: path.slice(), local: true, size });
        if (!item.mtime) item.mtime = mtime;
        target.mediaFiles = target.mediaFiles || [];
        if (!target.mediaFiles.some((m) => m.path && m.path.join('/') === path.join('/'))) target.mediaFiles.push(item);
        recountFolder(target);
    }

    /* ---------- move to trash ---------- */
    async function trashItems(list) {
        list = (list || []).filter((x) => x && x.item);
        const ok = list.filter((x) => x.item.local && x.item.path && x.folder && handleOf(x.folder.rootId));
        if (!ok.length) { toast('ეს ფაილი დისკზე არ არის მიერთებული, ამიტომ სანაგვეში ვერ გადავა. ბიბლიოთეკიდან ამოსაღებად გამოიყენე „ამოღება“', 7000); return []; }
        const byRoot = new Map();
        ok.forEach((x) => { const r = x.folder.rootId; if (!byRoot.has(r)) byRoot.set(r, []); byRoot.get(r).push(x); });
        const done = [];
        let failed = 0, lastErr = null;
        releaseViewer();
        for (const [rid, arr] of byRoot) {
            if (!(await writeAccess(rid))) { failed += arr.length; lastErr = { name: 'NotAllowedError' }; continue; }
            const root = handleOf(rid);
            const meta = await readMeta(root);
            let n = 0;
            for (const x of arr) {
                try {
                    const dst = await moveFile(root, x.item.path, [TRASH].concat(x.item.path), false);
                    const saved = clone(x.item);
                    meta[dst.join('/')] = { at: Date.now(), orig: x.item.path.slice(), item: saved };
                    done.push({ rid, folder: x.folder, item: x.item, trash: dst, orig: x.item.path.slice(), saved });
                    n++;
                    if (arr.length > 4) toast('სანაგვეში გადადის… ' + n + '/' + arr.length, 0);
                } catch (e) { failed++; lastErr = e; console.warn(e); }
            }
            if (n) { try { await writeMeta(root, meta); } catch (e) { console.warn('trash meta', e); } }
        }
        if (done.length) {
            const gone = new Set(done.map((d) => d.item));
            new Set(done.map((d) => d.folder)).forEach((f) => { f.mediaFiles = (f.mediaFiles || []).filter((m) => !gone.has(m)); recountFolder(f); });
            done.forEach((d) => dropCaches(d.rid, d.orig));
            clearSelection();
            await persistData();
            renderFolders();
            const label = done.length === 1 ? '„' + done[0].item.name + '“ გადავიდა სანაგვეში' : done.length + ' ფაილი გადავიდა სანაგვეში';
            pushUndo(label + (failed ? ' (' + failed + ' ვერ გადავიდა)' : ''), () => {
                restoreRecords(done.map((d) => ({ rid: d.rid, trash: d.trash, orig: d.orig, saved: d.saved })));
            }, null, '');
        } else if (failed) {
            toast('ვერ გადავიდა სანაგვეში: ' + diskError(lastErr), 8000);
        }
        if (done.length && failed) toast(done.length + ' გადავიდა, ' + failed + ' ვერ გადავიდა: ' + diskError(lastErr), 8000);
        return done;
    }
    async function trashSelected() {
        const list = [...selected].map((k) => {
            const p = selKeyParts(k);
            const f = folders.find((x) => String(x.id) === p.fid);
            const m = f && f.mediaFiles && f.mediaFiles[p.idx];
            return m ? { folder: f, item: m } : null;
        }).filter(Boolean);
        if (list.length) await trashItems(list);
    }
    async function trashCurrent() {
        const cur = currentGalleryItem();
        if (!cur) return;
        const idx = currentGalleryIndex;
        const res = await trashItems([cur]);
        if (res && res.length) {
            const n = (cur.folder.mediaFiles || []).length;
            if (!n) closeGalleryModal();
            else { currentGalleryIndex = Math.min(idx, n - 1); renderGalleryViewer(); }
        }
    }

    /* ---------- restore / delete forever ---------- */
    async function restoreRecords(recs) {
        const byRoot = new Map();
        recs.forEach((r) => { if (!byRoot.has(r.rid)) byRoot.set(r.rid, []); byRoot.get(r.rid).push(r); });
        let ok = 0, failed = 0, lastErr = null;
        for (const [rid, arr] of byRoot) {
            if (!(await writeAccess(rid))) { failed += arr.length; lastErr = { name: 'NotAllowedError' }; continue; }
            const root = handleOf(rid);
            const meta = await readMeta(root);
            for (const r of arr) {
                try {
                    const key = r.trash.join('/');
                    const saved = r.saved || (meta[key] && meta[key].item) || null;
                    const dst = await moveFile(root, r.trash, r.orig, false);
                    delete meta[key];
                    await addToLibrary(rid, dst, saved);
                    ok++;
                } catch (e) { failed++; lastErr = e; console.warn(e); }
            }
            try { await writeMeta(root, meta); } catch (e) { /* ignore */ }
            await tidyTrash(root);
        }
        if (ok) { await persistData(); renderFolders(); }
        if (ok && !failed) toast(ok === 1 ? 'ფაილი დაბრუნდა თავის ადგილას' : ok + ' ფაილი დაბრუნდა თავის ადგილას', 4000);
        else if (failed) toast((ok ? ok + ' დაბრუნდა, ' : '') + failed + ' ვერ დაბრუნდა: ' + diskError(lastErr), 8000);
        return ok;
    }
    async function purgeRecords(recs) {
        const byRoot = new Map();
        recs.forEach((r) => { if (!byRoot.has(r.rid)) byRoot.set(r.rid, []); byRoot.get(r.rid).push(r); });
        let ok = 0, failed = 0, lastErr = null;
        for (const [rid, arr] of byRoot) {
            if (!(await writeAccess(rid))) { failed += arr.length; lastErr = { name: 'NotAllowedError' }; continue; }
            const root = handleOf(rid);
            const meta = await readMeta(root);
            for (const r of arr) {
                try {
                    const dir = await dirAt(root, r.trash.slice(0, -1), false);
                    await dir.removeEntry(r.trash[r.trash.length - 1]);
                    delete meta[r.trash.join('/')];
                    ok++;
                } catch (e) { if (e.name === 'NotFoundError') { delete meta[r.trash.join('/')]; ok++; } else { failed++; lastErr = e; } }
            }
            try { await writeMeta(root, meta); } catch (e) { /* ignore */ }
            await tidyTrash(root);
        }
        if (failed) toast((ok ? ok + ' წაიშალა, ' : '') + failed + ' ვერ წაიშალა: ' + diskError(lastErr), 8000);
        else toast(ok === 1 ? 'ფაილი სამუდამოდ წაიშალა' : ok + ' ფაილი სამუდამოდ წაიშალა', 4000);
        return ok;
    }

    /* ---------- trash window ---------- */
    let trItems = [];          // { rid, rootName, trash, orig, name, size, at, type, h }
    const trSel = new Set();
    let trUrls = [];
    let trQueue = Promise.resolve();

    function trClose() {
        const m = $('trashModal');
        if (m) m.remove();
        trUrls.forEach((u) => { try { URL.revokeObjectURL(u); } catch (e) { /* ignore */ } });
        trUrls = []; trSel.clear();
    }
    async function walkTrash(dir, prefix, out) {
        for await (const [name, h] of dir.entries()) {
            if (h.kind === 'directory') await walkTrash(h, prefix.concat(name), out);
            else if (name !== META) out.push({ segs: prefix.concat(name), h });
        }
    }
    async function loadTrash() {
        const items = [];
        let noAccess = 0;
        const roots = folders.filter((f) => f.id === f.rootId && handleOf(f.id));
        for (const rf of roots) {
            if (!(await writeAccess(rf.id))) { noAccess++; continue; }
            const root = handleOf(rf.id);
            let tdir;
            try { tdir = await root.getDirectoryHandle(TRASH); } catch (e) { continue; }
            const meta = await readMeta(root);
            const found = [];
            await walkTrash(tdir, [], found);
            for (const x of found) {
                let size = 0, mtime = 0;
                try { const f = await x.h.getFile(); size = f.size; mtime = f.lastModified; } catch (e) { /* ignore */ }
                const trash = [TRASH].concat(x.segs);
                const m = meta[trash.join('/')];
                items.push({ rid: rf.id, rootName: rf.name, trash, orig: x.segs, name: x.segs[x.segs.length - 1], size, at: m ? m.at : mtime, type: mediaType(x.segs[x.segs.length - 1]) || 'other', h: x.h, saved: m ? m.item : null });
            }
        }
        items.sort((a, b) => b.at - a.at);
        return { items, noAccess };
    }
    function trRender(noAccess) {
        const box = $('trashModal');
        if (!box) return;
        const body = box.querySelector('.tr-body');
        const foot = box.querySelector('.tr-foot');
        if (!trItems.length) {
            body.innerHTML = '<div class="tr-empty"><i class="fa-solid fa-trash-can"></i><h4>სანაგვე ცარიელია</h4><p>აქ გამოჩნდება წაშლილი ფაილები. დისკზე ისინი რჩება, სანამ აქედან სამუდამოდ არ წაშლი.</p>' + (noAccess ? '<p class="tr-warn">' + noAccess + ' საქაღალდეზე წვდომა არ დადასტურდა.</p>' : '') + '</div>';
            foot.innerHTML = '';
            return;
        }
        body.innerHTML = '<div class="tr-grid">' + trItems.map((it, i) => '<button type="button" class="tr-card' + (trSel.has(i) ? ' on' : '') + '" data-i="' + i + '"><span class="tr-thumb">' + (it.type === 'other' ? '<i class="fa-solid fa-file"></i>' : '<i class="fa-solid ' + (it.type === 'video' ? 'fa-film' : 'fa-image') + '"></i>') + '</span><span class="tr-check"><i class="fa-solid fa-check"></i></span><span class="tr-name" title="' + esc(it.orig.join(' / ')) + '">' + esc(it.name) + '</span><span class="tr-sub">' + esc(it.orig.length > 1 ? it.orig.slice(0, -1).join(' / ') : it.rootName) + ' · ' + esc(fmtSize(it.size) || '') + '</span></button>').join('') + '</div>';
        body.querySelectorAll('.tr-card').forEach((c) => {
            c.onclick = () => { const i = +c.dataset.i; if (trSel.has(i)) trSel.delete(i); else trSel.add(i); c.classList.toggle('on', trSel.has(i)); trFoot(); };
        });
        trFoot();
        trThumbs();
    }
    function trThumbs() {
        const box = $('trashModal');
        if (!box) return;
        const io = new IntersectionObserver((es) => {
            es.forEach((e) => {
                if (!e.isIntersecting) return;
                io.unobserve(e.target);
                const it = trItems[+e.target.dataset.i];
                if (!it || it.type === 'other') return;
                trQueue = trQueue.then(async () => {
                    if (!$('trashModal')) return;
                    try {
                        const f = await it.h.getFile();
                        const blob = await makeThumbBlob(f, it.type, 240);
                        if (!blob || !$('trashModal')) return;
                        const u = URL.createObjectURL(blob);
                        trUrls.push(u);
                        const t = e.target.querySelector('.tr-thumb');
                        t.style.backgroundImage = 'url("' + u + '")';
                        t.classList.add('has-img');
                    } catch (err) { /* keep the icon */ }
                });
            });
        }, { root: box.querySelector('.tr-body'), rootMargin: '200px' });
        box.querySelectorAll('.tr-card').forEach((c) => io.observe(c));
    }
    function trFoot() {
        const foot = $('trashModal').querySelector('.tr-foot');
        const n = trSel.size;
        foot.innerHTML = '<div class="tr-foot-l"><button type="button" class="tr-link" data-a="all">' + (n === trItems.length ? 'მონიშვნის მოხსნა' : 'ყველას მონიშვნა') + '</button><span class="tr-count">' + (n ? n + ' მონიშნული' : trItems.length + ' ფაილი') + '</span></div>' +
            '<div class="tr-foot-r"><button type="button" class="tr-btn" data-a="restore"' + (n ? '' : ' disabled') + '>აღდგენა</button>' +
            '<button type="button" class="tr-btn danger" data-a="purge"' + (n ? '' : ' disabled') + '>სამუდამოდ წაშლა</button>' +
            '<button type="button" class="tr-btn danger ghost" data-a="empty">სანაგვის დაცლა</button></div>';
        foot.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => trAction(b.dataset.a); });
    }
    async function trAction(a) {
        if (a === 'all') {
            if (trSel.size === trItems.length) trSel.clear(); else trItems.forEach((_, i) => trSel.add(i));
            trRender(0); return;
        }
        const pick = a === 'empty' ? trItems.slice() : [...trSel].map((i) => trItems[i]).filter(Boolean);
        if (!pick.length) return;
        if (a === 'restore') {
            await restoreRecords(pick.map((p) => ({ rid: p.rid, trash: p.trash, orig: p.orig, saved: p.saved })));
        } else {
            const n = pick.length;
            const go = await choiceDialog(
                a === 'empty' ? 'სანაგვის დაცლა' : 'სამუდამოდ წაშლა',
                (n === 1 ? '„' + pick[0].name + '“ სამუდამოდ წაიშლება' : n + ' ფაილი სამუდამოდ წაიშლება') + ' დისკიდან. მათი დაბრუნება ვეღარ მოხერხდება.',
                [{ label: 'გაუქმება', value: false, primary: true }, { label: n === 1 ? 'წაშლა სამუდამოდ' : 'წაშლა სამუდამოდ (' + n + ')', value: true, danger: true }]
            );
            if (!go) return;
            await purgeRecords(pick.map((p) => ({ rid: p.rid, trash: p.trash })));
        }
        trSel.clear();
        const r = await loadTrash();
        trItems = r.items;
        trRender(r.noAccess);
    }
    async function openTrash() {
        if ($('trashModal')) return;
        const ov = document.createElement('div');
        ov.id = 'trashModal';
        ov.className = 'tr-ov fixed inset-0';
        ov.innerHTML = '<div class="tr-box"><div class="tr-head"><h3><i class="fa-solid fa-trash-can"></i>სანაგვე</h3><button type="button" class="tr-x" aria-label="დახურვა"><i class="fa-solid fa-xmark"></i></button></div>' +
            '<div class="tr-note">წაშლილი ფაილები ინახება შენს საქაღალდეში, ფარულ საქაღალდე „' + TRASH + '“-ში. აქედან წაშლა სამუდამოა.</div>' +
            '<div class="tr-body"><div class="tr-empty"><p>იტვირთება…</p></div></div><div class="tr-foot"></div></div>';
        document.body.appendChild(ov);
        ov.onclick = (e) => { if (e.target === ov) trClose(); };
        ov.querySelector('.tr-x').onclick = trClose;
        const esc1 = (e) => { if (e.key === 'Escape' && $('trashModal')) { e.preventDefault(); e.stopPropagation(); trClose(); document.removeEventListener('keydown', esc1, true); } };
        document.addEventListener('keydown', esc1, true);
        if (typeof closeSettings === 'function') { try { closeSettings(); } catch (e) { /* ignore */ } }
        const r = await loadTrash();
        trItems = r.items;
        trRender(r.noAccess);
    }

    /* ---------- rename ---------- */
    function validName(n, item) {
        if (!n) return 'სახელი ცარიელია';
        if (/[\\/:*?"<>|\u0000-\u001f]/.test(n)) return 'სახელში ვერ გამოიყენება: \\ / : * ? " < > |';
        if (/[. ]$/.test(n)) return 'სახელი არ უნდა მთავრდებოდეს წერტილით ან გამოტოვებით';
        if (n.charAt(0) === '.') return 'სახელი არ უნდა იწყებოდეს წერტილით, ასეთ ფაილს აპი ვერ ნახავს';
        if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(n)) return 'ეს სახელი Windows-ში დაცულია';
        if (n.length > 200) return 'სახელი ძალიან გრძელია';
        if (mediaType(n) !== item.type) return 'ფაილმა უნდა შეინარჩუნოს ' + (item.type === 'video' ? 'ვიდეოს' : 'ფოტოს') + ' გაფართოება (მაგ. ' + (item.type === 'video' ? '.mp4' : '.jpg') + ')';
        return '';
    }
    function askName(item) {
        return new Promise((resolve) => {
            const ov = document.createElement('div');
            ov.id = 'trRename';
            ov.className = 'tr-ov fixed inset-0';
            ov.innerHTML = '<form class="tr-box tr-small" autocomplete="off"><div class="tr-head"><h3>გადარქმევა</h3></div><div class="tr-form"><input type="text" spellcheck="false" aria-label="ახალი სახელი"><div class="tr-err" aria-live="polite"></div></div><div class="tr-foot"><div class="tr-foot-l"></div><div class="tr-foot-r"><button type="button" class="tr-btn" data-a="x">გაუქმება</button><button type="submit" class="tr-btn primary">შენახვა</button></div></div></form>';
            document.body.appendChild(ov);
            const inp = ov.querySelector('input'), err = ov.querySelector('.tr-err');
            inp.value = item.name;
            const close = (v) => { document.removeEventListener('keydown', key, true); ov.remove(); resolve(v); };
            const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); } };
            document.addEventListener('keydown', key, true);
            ov.querySelector('[data-a="x"]').onclick = () => close(null);
            ov.onclick = (e) => { if (e.target === ov) close(null); };
            inp.oninput = () => { err.textContent = ''; };
            ov.querySelector('form').onsubmit = (e) => {
                e.preventDefault();
                const v = inp.value.trim();
                const bad = v === item.name ? '' : validName(v, item);
                if (bad) { err.textContent = bad; return; }
                close(v === item.name ? null : v);
            };
            inp.focus();
            const dot = item.name.lastIndexOf('.');
            inp.setSelectionRange(0, dot > 0 ? dot : item.name.length);
        });
    }
    async function renameItem(folder, item, newName) {
        if (!item.local || !item.path || !handleOf(folder.rootId)) { toast('ეს ფაილი დისკზე არ არის მიერთებული, ამიტომ ვერ გადაერქმევა', 6000); return false; }
        releaseViewer();
        if (!(await writeAccess(folder.rootId))) { toast('გადარქმევა ვერ მოხერხდა: ' + diskError({ name: 'NotAllowedError' }), 8000); return false; }
        const root = handleOf(folder.rootId);
        const dirSegs = item.path.slice(0, -1);
        const oldPath = item.path.slice();
        try {
            const dst = await moveFile(root, oldPath, dirSegs.concat(newName), true);
            const rn = (rootFolder(folder.rootId) || {}).name || '';
            const oldKey = rn + AK + oldPath.join('/'), newKey = rn + AK + dst.join('/');
            (albums || []).forEach((a) => { a.items = (a.items || []).map((k) => (k === oldKey ? newKey : k)); });
            dropCaches(folder.rootId, oldPath);
            item.name = dst[dst.length - 1];
            item.path = dst;
            await persistData();
            renderFolders();
            if (typeof renderAlbumsNav === 'function') { try { renderAlbumsNav(); } catch (e) { /* ignore */ } }
            toast('გადაერქვა: „' + item.name + '“', 3500);
            return true;
        } catch (e) {
            console.warn(e);
            toast('გადარქმევა ვერ მოხერხდა: ' + diskError(e), 8000);
            return false;
        }
    }
    async function renameCurrent() {
        const cur = currentGalleryItem();
        if (!cur) return;
        const v = await askName(cur.item);
        if (!v) return;
        if (await renameItem(cur.folder, cur.item, v)) renderGalleryViewer();
    }
    async function renameSelected() {
        if (selected.size !== 1) return;
        const p = selKeyParts([...selected][0]);
        const f = folders.find((x) => String(x.id) === p.fid);
        const m = f && f.mediaFiles && f.mediaFiles[p.idx];
        if (!m) return;
        const v = await askName(m);
        if (v) await renameItem(f, m, v);
    }

    window.trashSelected = trashSelected;
    window.trashCurrent = trashCurrent;
    window.renameCurrent = renameCurrent;
    window.renameSelected = renameSelected;
    window.openTrash = openTrash;
    window.AvmaFiles = { trashItems, renameItem, TRASH };
})();
