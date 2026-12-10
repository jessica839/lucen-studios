(() => {
  'use strict';

  document.documentElement.classList.add('js');
  const header = document.querySelector('.site-header');
  const menu = document.querySelector('.site-menu');
  const toggle = document.querySelector('.site-menu-toggle');
  const desktop = window.matchMedia('(min-width: 960px)');
  const phone = window.matchMedia('(max-width: 719px)');
  const bar = document.querySelector('.site-bar');
  const heroButton = document.querySelector('.site-hero .site-button');
  const closeButton = document.querySelector('.site-close .site-button');
  const background = new Map();
  let menuOpen = false;
  let previousOverflow = '';
  let heroPassed = false;
  let closeVisible = false;

  function updateBar() {
    if (!bar) return;
    const visible = phone.matches && heroPassed && !closeVisible && !menuOpen && !document.getElementById('gk-cb');
    bar.classList.toggle('site-bar-visible', visible);
    bar.inert = !visible;
  }

  function makeBackgroundInert() {
    function makeInert(element) {
      if (!background.has(element)) background.set(element, element.inert);
      element.inert = true;
    }
    function isolateMenu(element) {
      if (element === menu || element === toggle) return;
      if (element.contains(menu) || element.contains(toggle)) {
        for (const child of element.children) isolateMenu(child);
      } else makeInert(element);
    }
    for (const element of document.body.children) {
      if (element === header || ['SCRIPT', 'STYLE'].includes(element.tagName)) continue;
      makeInert(element);
    }
    for (const element of header.children) isolateMenu(element);
  }

  function setMenu(open, returnFocus = false) {
    if (!menu || !toggle) return;
    menuOpen = open && !desktop.matches;
    toggle.setAttribute('aria-expanded', String(menuOpen));
    menu.classList.toggle('site-menu-open', menuOpen);
    menu.inert = !menuOpen;
    if (menuOpen) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      makeBackgroundInert();
      menu.querySelector('a, button')?.focus();
    } else {
      for (const [element, wasInert] of background) element.inert = wasInert;
      background.clear();
      document.body.style.overflow = previousOverflow;
      if (returnFocus) toggle.focus();
    }
    updateBar();
  }

  if (menu && toggle) {
    setMenu(false);
    toggle.addEventListener('click', () => setMenu(!menuOpen));
    document.addEventListener('keydown', event => {
      if (!menuOpen) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenu(false, true);
      } else if (event.key === 'Tab') {
        const focusable = [toggle, ...menu.querySelectorAll('a, button')].filter(element => element.getClientRects().length && !element.closest('[inert]'));
        const first = focusable[0], last = focusable.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    });
    desktop.addEventListener('change', () => { if (desktop.matches) setMenu(false); });
  }

  // One delegated click handler keeps action tracking independent of page markup.
  document.addEventListener('click', event => {
    const settings = event.target.closest('[data-site-cookie-settings]');
    if (settings && typeof window.GK_openCookieSettings === 'function') window.GK_openCookieSettings();
    const link = event.target.closest('a[href]');
    if (!link) return;
    const url = new URL(link.href, window.location.href);
    if (typeof GK_event === 'function') {
      const location = url.searchParams.get('utm_content');
      if (url.hostname === 'link.gamperklimmek.com') GK_event('booking_cta_clicked', { location });
      else if (url.hostname === 'audit.gamperklimmek.com') GK_event('ai_check_clicked', { location });
    }
    if (menuOpen && menu.contains(link)) setMenu(false, true);
  });

  if (bar && heroButton && 'IntersectionObserver' in window) {
    document.body.classList.add('site-has-bar');
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.target === heroButton) heroPassed = !entry.isIntersecting && entry.boundingClientRect.bottom <= 0;
        if (entry.target === closeButton) closeVisible = entry.isIntersecting;
      }
      updateBar();
    });
    observer.observe(heroButton);
    if (closeButton) observer.observe(closeButton);
    phone.addEventListener('change', updateBar);
  }

  // Consent settings can remove and reinsert the banner after page load.
  new MutationObserver(() => {
    if (menuOpen) makeBackgroundInert();
    updateBar();
  }).observe(document.body, { childList: true });
  updateBar();
})();
