/* Briefline — light interactions only: mobile nav and live briefing refresh. */
(() => {
  'use strict';

  /* 0. Thumbnail fallback ----------------------------------------- */
  // If a publisher photo fails to load (or is blocked), reveal the original
  // Briefline illustration underneath instead of a broken-image icon.
  document.addEventListener(
    'error',
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement) || !target.classList.contains('news-thumb-img')) return;
      const box = target.closest('.news-thumb');
      if (box) box.classList.add('news-thumb-fallback');
    },
    true,
  );
  document.querySelectorAll('.news-thumb-img').forEach((img) => {
    if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) {
      const box = img.closest('.news-thumb');
      if (box) box.classList.add('news-thumb-fallback');
    }
  });

  /* 1. Mobile navigation ------------------------------------------- */
  const toggle = document.querySelector('[data-menu-toggle]');
  const mobileNav = document.getElementById('mobile-nav');
  if (toggle && mobileNav) {
    const openIcon = toggle.querySelector('[data-icon-open]');
    const closeIcon = toggle.querySelector('[data-icon-close]');
    const setOpen = (open) => {
      mobileNav.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      if (openIcon) openIcon.toggleAttribute('hidden', open);
      if (closeIcon) closeIcon.toggleAttribute('hidden', !open);
    };
    toggle.addEventListener('click', () => setOpen(mobileNav.hidden));
    mobileNav.addEventListener('click', (event) => {
      if (event.target.closest('a')) setOpen(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !mobileNav.hidden) {
        setOpen(false);
        toggle.focus();
      }
    });
  }

  /* 2. Live briefing refresh (latest page only) -------------------- */
  // Mirrors the /news live page: while visible, check every two minutes and
  // quietly swap in the new briefing when the published edition changes.
  const state = window.__BRIEFLINE__;
  const LIVE_REFRESH_MS = 120_000;
  if (state && state.isLatest) {
    let checking = false;
    let lastCheck = Date.now();
    const readStateFromDoc = (doc) => {
      const scripts = Array.from(doc.querySelectorAll('script'));
      for (const s of scripts) {
        const m = (s.textContent || '').match(/window\.__BRIEFLINE__=(\{[\s\S]*?\});/);
        if (m) {
          try { return JSON.parse(m[1]); } catch { /* keep looking */ }
        }
      }
      return null;
    };
    const refresh = async () => {
      if (checking || document.visibilityState !== 'visible') return;
      checking = true;
      lastCheck = Date.now();
      try {
        const res = await fetch(location.pathname, { cache: 'no-store' });
        if (!res.ok) return;
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const nextState = readStateFromDoc(doc);
        if (!nextState) return;
        const changed =
          (state.updatedAt && nextState.updatedAt !== state.updatedAt) ||
          (state.today && nextState.today !== state.today);
        if (!changed) return;
        const nextMain = doc.getElementById('main-content');
        const currentMain = document.getElementById('main-content');
        if (nextMain && currentMain) {
          currentMain.innerHTML = nextMain.innerHTML;
          state.updatedAt = nextState.updatedAt;
          state.today = nextState.today;
        } else {
          location.reload();
        }
      } catch {
        /* offline or transient error: try again on the next tick */
      } finally {
        checking = false;
      }
    };
    window.setInterval(refresh, LIVE_REFRESH_MS);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheck >= LIVE_REFRESH_MS) refresh();
    });
  }
})();
