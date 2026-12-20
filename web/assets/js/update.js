// Installed Windows app only: the launcher opens the app at once, updates the files in the background and writes
// update-ready.js next to index.html. This script notices it and offers "Reload" / "Later". (On the website AVMA_BUILD is 'web'.)
(function () {
  const build = window.AVMA_BUILD;
  if (!build || build === 'web' || location.protocol !== 'file:') return;
  let shown = false;
  const T = (s) => (window.t ? window.t(s) : s);
  function banner(sha) {
    if (shown || sessionStorage.getItem('avmaUpdLater') === sha) return;
    shown = true;
    const el = document.createElement('div');
    el.className = 'upd-banner';
    el.setAttribute('role', 'status');
    el.innerHTML = '<div class="upd-txt"><b></b><span></span></div><div class="upd-btns"><button type="button" class="upd-later"></button><button type="button" class="upd-go"></button></div>';
    el.querySelector('b').textContent = T('ახალი ვერსია მზადაა');
    el.querySelector('span').textContent = T('განახლება უკვე ჩამოტვირთულია. გადატვირთვის შემდეგ ახალი ვერსია გაიხსნება.');
    el.querySelector('.upd-later').textContent = T('მოგვიანებით');
    el.querySelector('.upd-go').textContent = T('გადატვირთვა');
    el.querySelector('.upd-later').onclick = () => { sessionStorage.setItem('avmaUpdLater', sha); el.remove(); };
    el.querySelector('.upd-go').onclick = () => location.reload();
    document.body.appendChild(el);
  }
  function poll() {
    delete window.AVMA_READY;
    const s = document.createElement('script');
    s.src = 'update-ready.js?t=' + Date.now();
    s.onload = () => { if (window.AVMA_READY && window.AVMA_READY !== build) banner(window.AVMA_READY); s.remove(); };
    s.onerror = () => s.remove();
    document.head.appendChild(s);
  }
  setTimeout(poll, 5000);
  setInterval(poll, 20000);
})();
