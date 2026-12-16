(() => {
  'use strict';

  const header = document.querySelector('.site-header');
  const menu = document.querySelector('.site-menu');
  const toggle = document.querySelector('.site-menu-toggle');
  const desktop = window.matchMedia('(min-width: 1100px)');
  const phone = window.matchMedia('(max-width: 719px)');
  const bar = document.querySelector('.site-bar');
  const heroButton = document.querySelector('.site-hero .site-button');
  const closeSection = document.querySelector('.site-close');
  const main = document.querySelector('main');
  const bookingButtons = main ? [...main.querySelectorAll('.site-button[href*="link.gamperklimmek.com"]')] : [];
  const bookingButtonsInView = new Set();
  const background = new Map();
  let menuOpen = false;
  let previousOverflow = '';
  let heroPassed = false;
  let closeReached = false;
  const onMediaChange = (media, handler) => {
    if (typeof media.addEventListener === 'function') media.addEventListener('change', handler);
    else media.addListener?.(handler);
  };

  function updateBar() {
    if (!bar) return;
    const visible = phone.matches && heroPassed && !closeReached && bookingButtonsInView.size === 0 && !menuOpen && !document.getElementById('gk-cb');
    bar.classList.toggle('site-bar-visible', visible);
    bar.inert = !visible;
  }

  function intersectsViewport(element) {
    const rect = element.getBoundingClientRect();
    return rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth;
  }

  function refreshBarGeometry() {
    if (!bar || !heroButton) return;
    heroPassed = heroButton.getBoundingClientRect().bottom <= 0;
    // Once the closing section ends, the footer is entering the viewport and
    // the fixed bar must stay out of the way.
    closeReached = Boolean(closeSection && closeSection.getBoundingClientRect().bottom <= window.innerHeight);
    updateBar();
  }

  function refreshBookingButtons() {
    bookingButtonsInView.clear();
    for (const button of bookingButtons) {
      if (intersectsViewport(button)) bookingButtonsInView.add(button);
    }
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
    onMediaChange(desktop, () => { if (desktop.matches) setMenu(false); });
  }

  // One delegated click handler keeps action tracking independent of page markup.
  document.addEventListener('click', event => {
    const settings = event.target.closest('[data-site-cookie-settings]');
    if (settings && typeof window.GK_openCookieSettings === 'function') window.GK_openCookieSettings(settings);
    const link = event.target.closest('a[href]');
    if (!link) return;
    const url = new URL(link.href, window.location.href);
    if (url.origin === window.location.origin && url.pathname === window.location.pathname && url.hash) openHashDetails(url.hash);
    if (typeof GK_event === 'function') {
      const location = url.searchParams.get('utm_content');
      if (url.hostname === 'link.gamperklimmek.com') GK_event('booking_cta_clicked', { location });
      else if (url.hostname === 'check.gamperklimmek.com') GK_event('self_check_clicked', { location });
      else if (url.hostname === 'audit.gamperklimmek.com') GK_event('ai_check_clicked', { location });
    }
    if (menuOpen && menu.contains(link)) setMenu(false, true);
  });

  if (bar && heroButton && 'IntersectionObserver' in window) {
    document.body.classList.add('site-has-bar');
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (bookingButtons.includes(entry.target)) {
          if (entry.isIntersecting) bookingButtonsInView.add(entry.target);
          else bookingButtonsInView.delete(entry.target);
        }
      }
      refreshBarGeometry();
    });
    for (const button of bookingButtons) observer.observe(button);
    refreshBookingButtons();
    refreshBarGeometry();
    onMediaChange(phone, () => {
      refreshBookingButtons();
      refreshBarGeometry();
    });
    window.addEventListener('scroll', refreshBarGeometry, { passive: true });
    window.addEventListener('resize', refreshBarGeometry);
    window.addEventListener('pageshow', () => {
      refreshBookingButtons();
      refreshBarGeometry();
    });
  }

  // Consent settings can remove and reinsert the banner after page load.
  new MutationObserver(() => {
    if (menuOpen) makeBackgroundInert();
    updateBar();
  }).observe(document.body, { childList: true });
  updateBar();

  function openHashDetails(hash = window.location.hash) {
    if (!hash) return;
    let id;
    try { id = decodeURIComponent(hash.slice(1)); } catch { return; }
    const details = document.getElementById(id);
    if (details?.tagName === 'DETAILS') details.open = true;
  }

  window.addEventListener('hashchange', () => {
    openHashDetails();
    refreshBookingButtons();
    refreshBarGeometry();
  });
  requestAnimationFrame(() => openHashDetails());

  function isVisibleOverlay(element) {
    if (!element || !element.getClientRects().length) return false;
    const style = window.getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0;
  }

  document.addEventListener('focusin', event => {
    const focused = event.target;
    if (!(focused instanceof Element)) return;
    // A tap focuses too: moving the page between press and release would lose the tap.
    if (!focused.matches(':focus-visible')) return;
    const build = document.documentElement.classList.contains('scenes') && focused.closest('.site-build, .site-xolo');
    if (build) window.scrollTo({ top: build.getBoundingClientRect().bottom + window.scrollY - window.innerHeight, behavior: 'instant' });
    const overlays = [
      bar?.classList.contains('site-bar-visible') ? bar : null,
      document.getElementById('gk-cb')?.classList.contains('gk-cb--visible') ? document.getElementById('gk-cb') : null
    ];
    if (overlays.some(overlay => overlay?.contains(focused))) return;
    for (const overlay of overlays) {
      if (!overlay || !isVisibleOverlay(overlay)) continue;
      const focusRect = focused.getBoundingClientRect();
      const overlayRect = overlay.getBoundingClientRect();
      const overlapsHorizontally = focusRect.right > overlayRect.left && focusRect.left < overlayRect.right;
      const overlapsVertically = focusRect.bottom > overlayRect.top && focusRect.top < overlayRect.bottom;
      if (overlapsHorizontally && overlapsVertically) {
        window.scrollBy({ top: focusRect.bottom - overlayRect.top + 16, behavior: 'instant' });
        break;
      }
    }
  });

  const caseForm = document.getElementById('case-study-form');
  if (caseForm) {
    const done = document.getElementById('caseform-done');
    const sending = document.getElementById('caseform-sending');
    const submit = caseForm.querySelector('[type="submit"]');
    const fields = {
      cases: caseForm.querySelectorAll('input[name="cases"]'),
      firstName: caseForm.elements.firstName,
      email: caseForm.elements.email,
      company: caseForm.elements.company,
      website: caseForm.elements.website
    };
    const errors = {
      cases: document.getElementById('caseform-cases-error'),
      firstName: document.getElementById('caseform-first-error'),
      email: document.getElementById('caseform-email-error'),
      server: document.getElementById('caseform-server-error')
    };
    const casesFieldset = fields.cases[0]?.closest('fieldset');
    const casesLegend = casesFieldset?.querySelector('legend');
    let submitting = false;

    if (errors.cases && casesFieldset && errors.cases.parentElement !== casesFieldset) casesLegend?.after(errors.cases);
    if (sending) sending.setAttribute('role', 'status');
    if (fields.email) fields.email.spellcheck = false;

    const showError = (name, show) => {
      const error = errors[name];
      if (!error) return;
      error.hidden = !show;
      if (name === 'cases') {
        if (show) {
          casesFieldset?.setAttribute('aria-invalid', 'true');
          casesFieldset?.setAttribute('aria-describedby', error.id);
        } else {
          casesFieldset?.removeAttribute('aria-invalid');
          casesFieldset?.removeAttribute('aria-describedby');
        }
        for (const input of fields.cases) {
          if (show) {
            input.setAttribute('aria-invalid', 'true');
            input.setAttribute('aria-describedby', error.id);
          } else {
            input.removeAttribute('aria-invalid');
            input.removeAttribute('aria-describedby');
          }
        }
        return;
      }
      const input = fields[name];
      if (!input) return;
      if (show) {
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', error.id);
      } else {
        input.removeAttribute('aria-invalid');
        input.removeAttribute('aria-describedby');
      }
    };

    const validCases = () => [...fields.cases].some(input => input.checked);
    const validFirstName = () => fields.firstName.value.trim().length > 0;
    const validEmail = () => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email.value.trim());
    showError('cases', false);
    showError('firstName', false);
    showError('email', false);
    fields.cases.forEach(input => input.addEventListener('change', () => {
      if (validCases()) showError('cases', false);
    }));
    fields.firstName?.addEventListener('input', () => {
      if (validFirstName()) showError('firstName', false);
    });
    fields.email?.addEventListener('input', () => {
      if (validEmail()) showError('email', false);
    });

    caseForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (submitting) return;
      const cases = [...fields.cases].filter(input => input.checked).map(input => input.value);
      const firstName = fields.firstName.value.trim();
      const email = fields.email.value.trim();
      const invalid = {
        cases: cases.length === 0,
        firstName: firstName.length === 0,
        email: !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      };
      for (const [name, isInvalid] of Object.entries(invalid)) showError(name, isInvalid);
      errors.server.hidden = true;
      const firstInvalid = Object.keys(invalid).find(name => invalid[name]);
      if (firstInvalid) {
        (firstInvalid === 'cases' ? fields.cases[0] : fields[firstInvalid]).focus();
        return;
      }
      submitting = true;
      submit?.setAttribute('aria-disabled', 'true');
      sending.hidden = false;
      try {
        const response = await fetch('/api/submit-case-study', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ firstName: firstName, email: email, company: fields.company.value.trim(), cases: cases, website: fields.website.value })
        });
        if (!response.ok) throw new Error('Case study submission failed');
        caseForm.replaceWith(done);
        done.hidden = false;
        done.focus();
      } catch {
        errors.server.hidden = false;
        submitting = false;
        submit?.removeAttribute('aria-disabled');
        sending.hidden = true;
        submit?.focus();
      }
    });
    // The contact fields only become usable after the handler above exists.
    for (const input of fields.cases) input.disabled = false;
    document.getElementById('caseform-contact').hidden = false;
    document.getElementById('caseform-fallback').hidden = true;
    submit?.removeAttribute('disabled');
  }
})();

// The pen: an edit below the first screen is drawn when the reader gets there. Without this script it is simply there.
(() => {
  if (!('IntersectionObserver' in window)) return;
  // Scroll scenes run in CSS. The head switches them on where scroll timelines exist. Elsewhere this block does, once it can drive them:
  // the same animations stay paused and take their time from the scroll position.
  const scenesWanted = matchMedia('(prefers-reduced-motion: no-preference) and (min-height: 480px)');
  const timelines = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('animation-timeline: view()');
  const onMediaChange = (media, handler) => {
    if (typeof media.addEventListener === 'function') media.addEventListener('change', handler);
    else media.addListener?.(handler);
  };
  let scenes = [], sceneFrame = 0;
  function playScenes() {
    sceneFrame = 0;
    for (const { element, moves } of scenes) {
      const { top, height, bottom } = element.getBoundingClientRect(), view = innerHeight;
      if (bottom < -view || top > 2 * view) continue;
      const progress = element.dataset.scene === 'pin' ? -top / (height - view) : (view - top) / (view + height);
      for (const move of moves) move.currentTime = Math.min(1, Math.max(0, progress)) * 1000;
    }
  }
  let printing = false;
  function setScenes() {
    const wanted = scenesWanted.matches && !printing;
    if (timelines) {
      document.documentElement.classList.toggle('scenes', wanted);
      return;
    }
    const elements = wanted ? [...document.querySelectorAll('[data-scene]')] : [];
    if (!wanted || !elements.every(element => typeof element.getAnimations === 'function')) {
      scenes = [];
      document.documentElement.classList.remove('scenes');
      return;
    }
    document.documentElement.classList.add('scenes');
    try {
      scenes = elements.map(element => {
        const moves = element.getAnimations({ subtree: true }).filter(move => move.animationName?.startsWith('sc-'));
        // Some partial WAAPI implementations ignore subtree. Keeping scenes off is safer than hiding their unmoved content.
        if (!moves.length && (element.matches('[data-move], [data-moves]') || element.querySelector('[data-move], [data-moves]'))) throw new Error('Scene animations unavailable');
        return { element, moves };
      });
    } catch {
      scenes = [];
      document.documentElement.classList.remove('scenes');
      return;
    }
    playScenes();
  }
  if (document.querySelector('[data-scene]')) {
    setScenes();
    onMediaChange(scenesWanted, setScenes);
    // Paper has no scroll position: print the still page.
    addEventListener('beforeprint', () => { printing = true; setScenes(); });
    addEventListener('afterprint', () => { printing = false; setScenes(); });
    if (!timelines) {
      addEventListener('resize', setScenes);
      // Late fonts and pictures move scenes without a scroll or resize event.
      if ('ResizeObserver' in window) {
        const sizes = new ResizeObserver(() => playScenes());
        for (const section of document.querySelectorAll('main > section')) sizes.observe(section);
      }
      addEventListener('scroll', () => { if (scenes.length) sceneFrame ||= requestAnimationFrame(playScenes); }, { passive: true });
    }
    // Browser search can select a hidden step or a sentence that is not written yet.
    // Growing a selection keeps its anchor and therefore does not move the page again.
    let anchor;
    function showFound() {
      const step = anchor?.parentElement;
      const scene = step?.closest('[data-scene="pin"]');
      if (!scene || !document.documentElement.classList.contains('scenes')) return;
      const rawAt = getComputedStyle(step).getPropertyValue('--at').trim();
      const at = Number(rawAt);
      if (!rawAt || !Number.isFinite(at)) return;
      const { top, bottom } = step.getBoundingClientRect();
      const added = step.closest('ins');
      const backgroundWidth = added ? Number.parseFloat(getComputedStyle(added).backgroundSize.replace('calc(', '')) : 100;
      const written = !added || backgroundWidth >= 100;
      let visible = bottom > 0 && top < innerHeight && step.checkVisibility?.({ checkOpacity: true }) !== false;
      let opacity = 1;
      for (let element = step; visible && element; element = element.parentElement) {
        const style = getComputedStyle(element);
        opacity *= Number(style.opacity);
        const clipped = (style.clipPath.match(/-?[\d.]+/g) ?? []).some(inset => inset > 0);
        if (style.display === 'none' || style.visibility === 'hidden' || opacity < .9 || clipped) visible = false;
        if (element === scene) break;
      }
      if (written && visible) return;
      scrollTo({ top: scene.getBoundingClientRect().top + scrollY + at * (scene.offsetHeight - innerHeight), behavior: 'instant' });
    }
    document.addEventListener('selectionchange', () => {
      const node = getSelection()?.anchorNode;
      if (node === anchor) return;
      anchor = node;
      // Search scrolls first; the scene follows two frames later.
      requestAnimationFrame(() => requestAnimationFrame(showFound));
    });
    // The pinned showcases need their layers before they are reached; Safari loads lazy images late.
    addEventListener('scroll', () => { for (const image of document.querySelectorAll('.site-build img, .site-xolo img')) image.loading = 'eager'; }, { once: true, passive: true });
  }

  const edits = scenesWanted.matches ? [...document.querySelectorAll('.site-edit')] : [];
  const watch = new IntersectionObserver(entries => {
    for (const { isIntersecting, target } of entries) if (isIntersecting) { watch.unobserve(target); target.classList.remove('pen-wait'); target.classList.add('pen-go'); }
  }, { rootMargin: '0px 0px -22% 0px' });
  for (const edit of edits) if (edit.getBoundingClientRect().top > innerHeight) { edit.classList.add('pen-wait'); watch.observe(edit); } else edit.classList.add('pen-go');
})();
