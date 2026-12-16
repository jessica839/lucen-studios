/**
 * Gamper Klimmek — Cookie Consent (Google Consent Mode v2)
 * GDPR / Swiss FADP compliant: analytics denied by default,
 * only granted after explicit user acceptance.
 *
 * Gates behind consent:
 *   - FEA Create external-tracking.js (CRM pixel)
 *   - FEA Create form_embed.js (booking/contact forms)
 *   - Any element with class="gk-consent-gate" and data-consent-src="<url>"
 *     (renders as iframe after acceptance, placeholder before)
 *
 * Public API:
 *   window.GK_openCookieSettings()  — reopen the banner / reset choice
 *   window.GK_consentGranted()      — returns true if consent was granted
 */
(function () {
  'use strict';

  var CONSENT_KEY = 'gk_cookie_consent';
  var CONSENT_VERSION = '1';
  var CONSENT_TTL_MS = 180 * 24 * 60 * 60 * 1000; /* 6 months */
  var bannerRemovalTimer = null;
  var focusReturnTarget = null;
  var focusGateTarget = null;
  var activated = false;
  var renderWhenReady = false;
  var LANG = ((document.documentElement.lang || 'en').toLowerCase().split('-')[0]);
  if (['en', 'de', 'fr'].indexOf(LANG) === -1) LANG = 'en';
  var COPY = {
    en: { dialog: 'Cookie consent', embedded: 'Embedded content', contact: 'Contact', newsletter: 'Newsletter', thirdParty: 'This content is provided by a third-party service. Accept cookies to load it.', contactGate: 'This contact form is provided by GoHighLevel and only loads after you accept cookies.', newsletterGate: 'This newsletter form is provided by GoHighLevel and only loads after you accept cookies.', acceptForm: 'Accept cookies to load form', email: 'Or email us directly:', heading: 'Cookie &amp; Analytics Notice', banner: 'We use Google Analytics and a CRM tool (GoHighLevel) to understand site usage and manage contact requests. No data is shared for advertising. These only load after you accept.', privacy: 'Privacy Policy', accept: 'Accept', decline: 'Decline' },
    de: { dialog: 'Cookie-Einwilligung', embedded: 'Eingebetteter Inhalt', contact: 'Kontakt', newsletter: 'Newsletter', thirdParty: 'Dieser Inhalt wird von einem Drittanbieter bereitgestellt. Akzeptieren Sie Cookies, um ihn zu laden.', contactGate: 'Dieses Kontaktformular wird von GoHighLevel bereitgestellt und erst geladen, nachdem Sie Cookies akzeptiert haben.', newsletterGate: 'Dieses Newsletter-Formular wird von GoHighLevel bereitgestellt und erst geladen, nachdem Sie Cookies akzeptiert haben.', acceptForm: 'Cookies akzeptieren und Formular laden', email: 'Oder schreiben Sie uns direkt:', heading: 'Hinweis zu Cookies &amp; Analytics', banner: 'Wir nutzen Google Analytics und ein CRM-Tool (GoHighLevel), um die Nutzung der Website zu verstehen und Kontaktanfragen zu verwalten. Es werden keine Daten für Werbung weitergegeben. Beides wird erst nach Ihrer Zustimmung geladen.', privacy: 'Datenschutzerklärung', accept: 'Akzeptieren', decline: 'Ablehnen' },
    fr: { dialog: 'Consentement aux cookies', embedded: 'Contenu intégré', contact: 'Contact', newsletter: 'Newsletter', thirdParty: 'Ce contenu est fourni par un service tiers. Acceptez les cookies pour le charger.', contactGate: 'Ce formulaire de contact est fourni par GoHighLevel et ne se charge qu’après votre acceptation des cookies.', newsletterGate: 'Ce formulaire de newsletter est fourni par GoHighLevel et ne se charge qu’après votre acceptation des cookies.', acceptForm: 'Accepter les cookies pour charger le formulaire', email: 'Ou écrivez-nous directement :', heading: 'Information sur les cookies et l’analyse', banner: 'Nous utilisons Google Analytics et un outil CRM (GoHighLevel) pour comprendre l’utilisation du site et gérer les demandes de contact. Aucune donnée n’est partagée à des fins publicitaires. Ils ne se chargent qu’après votre acceptation.', privacy: 'Politique de confidentialité', accept: 'Accepter', decline: 'Refuser' }
  }[LANG];

  function getConsent() {
    try {
      if (window.name === 'gk-consent-denied') return 'denied';
      var raw = localStorage.getItem(CONSENT_KEY);
      if (!raw) return null;
      /* Legacy: plain string stored before versioned format */
      if (raw === 'granted' || raw === 'denied') return raw;
      var obj = JSON.parse(raw);
      if (!obj || obj.v !== CONSENT_VERSION || (obj.value !== 'granted' && obj.value !== 'denied') || typeof obj.ts !== 'number' || !isFinite(obj.ts)) return null;
      /* Expire after 6 months */
      if (Date.now() - obj.ts > CONSENT_TTL_MS) {
        localStorage.removeItem(CONSENT_KEY);
        return null;
      }
      return obj.value;
    } catch (e) { return null; }
  }

  function saveConsent(value) {
    try {
      localStorage.setItem(CONSENT_KEY, JSON.stringify({
        value: value,
        ts: Date.now(),
        v: CONSENT_VERSION
      }));
    } catch (e) {}
  }

  function startTracking() {
    if (!activated) {
      activated = true;
      loadGa();
      loadFeaTracking();
      loadFeaFormEmbed();
    }
    renderConsentGatedElements(true);
    if (document.readyState === 'loading' && !renderWhenReady) {
      renderWhenReady = true;
      document.addEventListener('DOMContentLoaded', function () {
        renderWhenReady = false;
        if (activated && getConsent() === 'granted') renderConsentGatedElements(true);
      });
    }
  }

  /* ── Google Analytics (post-consent load) ────────────────────── */
  var GA_ID = 'G-J1Z1TC3H4R';

  function loadGa() {
    if (document.querySelector('script[src*="googletagmanager.com/gtag"]')) return;
    var s = document.createElement('script');
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    s.async = true;
    document.head.appendChild(s);
    /* gtag() and consent defaults are already defined inline in <head> */
    if (typeof window.gtag === 'function') {
      window.gtag('js', new Date());
      window.gtag('config', GA_ID);
    }
  }

  /* ── FEA Create external tracking (CRM pixel) ────────────────── */
  var FEA_SRC = 'https://link.gamperklimmek.com/js/external-tracking.js';
  var FEA_TID = 'tk_ae9529981d674c5ebbdeb28a95ac2143';

  function loadFeaTracking() {
    if (document.querySelector('script[data-tracking-id="' + FEA_TID + '"]')) return;
    if (document.querySelector('script[src*="external-tracking"]')) return;
    var s = document.createElement('script');
    s.src = FEA_SRC;
    s.setAttribute('data-tracking-id', FEA_TID);
    s.async = true;
    document.head.appendChild(s);
  }

  /* ── FEA Create form embed (booking / contact forms) ─────────── */
  var FEA_FORM_SRC = 'https://link.gamperklimmek.com/js/form_embed.js';
  var _formEmbedLoaded = false;

  function loadFeaFormEmbed() {
    if (_formEmbedLoaded) return;
    if (document.querySelector('script[src*="form_embed"]')) {
      _formEmbedLoaded = true;
      return;
    }
    var s = document.createElement('script');
    s.src = FEA_FORM_SRC;
    s.async = true;
    document.head.appendChild(s);
    _formEmbedLoaded = true;
  }

  /* ── Consent-gated iframe rendering ──────────────────────────── */
  /**
   * Elements with class="gk-consent-gate" and data-consent-src="<url>"
   * are rendered as iframes when consent is granted, or shown as
   * explanatory placeholders when consent is denied / not yet given.
   *
   * Optional attributes on the container:
   *   data-consent-title   — iframe title (accessibility)
   *   data-consent-height  — iframe height hint (passed as data-height)
   *   data-consent-id      — id to assign to the rendered iframe
   *   data-consent-form-id — GoHighLevel form ID (sets data-form-id etc.)
   *   data-consent-msg     — custom placeholder message text
   */
  function renderConsentGatedElements(granted) {
    document.querySelectorAll('.gk-consent-gate').forEach(function (container) {
      if (granted) {
        if (container.querySelector('iframe')) return; /* already rendered */

        var src    = container.getAttribute('data-consent-src')    || '';
        var title  = container.getAttribute('data-consent-title')  || COPY.embedded;
        if (title === 'Contact') title = COPY.contact;
        if (title === 'Newsletter') title = COPY.newsletter;
        var height = container.getAttribute('data-consent-height') || '';
        var formId = container.getAttribute('data-consent-form-id') || '';
        var elemId = container.getAttribute('data-consent-id')     || '';

        var iframe = document.createElement('iframe');
        iframe.src   = src;
        iframe.title = title;
        var minH = height ? (parseInt(height, 10) + 'px') : '700px';
        iframe.style.cssText = 'width:100%;border:none;border-radius:3px;display:block;min-height:' + minH + ';background:transparent;';
        iframe.setAttribute('loading', 'lazy');
        iframe.setAttribute('allowtransparency', 'true');
        if (height) iframe.setAttribute('data-height', height);
        if (formId) {
          iframe.setAttribute('data-form-id', formId);
          iframe.setAttribute('data-layout', "{'id':'INLINE'}");
          iframe.setAttribute('data-trigger-type', 'alwaysShow');
          iframe.setAttribute('data-activation-type', 'alwaysActivated');
          iframe.setAttribute('data-deactivation-type', 'neverDeactivate');
          iframe.setAttribute('data-form-name', title);
        }
        if (elemId) {
          iframe.id = elemId;
          iframe.setAttribute('data-layout-iframe-id', elemId);
        }

        container.innerHTML = '';
        container.appendChild(iframe);
      } else {
        if (container.querySelector('iframe') || container.querySelector('.gk-cp')) return;
        var consentTitle = container.getAttribute('data-consent-title');
        var msg = (consentTitle === 'Contact' || container.closest('.contact-form')) ? COPY.contactGate :
          (consentTitle === 'Newsletter' ? COPY.newsletterGate : COPY.thirdParty);
        container.innerHTML = buildPlaceholder(msg);
      }
    });
  }

  function buildPlaceholder(msg) {
    return '<div class="gk-cp" style="' +
      'border:1px solid rgba(249,246,241,.35);border-radius:0;' +
      'padding:2.5rem 2rem;text-align:center;background:#0D3D47;color:#F9F6F1;">' +
      '<p style="font-family:\'Libre Franklin\',Arial,sans-serif;font-size:16px;' +
        'color:inherit;line-height:1.6;margin:0 auto 1rem;' +
        'max-width:420px;">' + msg + '</p>' +
      '<button onclick="window.GK_openCookieSettings(this);return false;" style="' +
        'font-family:\'Libre Franklin\',Arial,sans-serif;font-size:16px;font-weight:600;' +
        'min-height:44px;border:none;cursor:pointer;padding:0.65rem 1.5rem;' +
        'border-radius:0;transition:background-color 0.15s;display:block;' +
        'margin:0 auto 1.25rem;">' +
      COPY.acceptForm + '</button>' +
      '<p style="font-family:\'Libre Franklin\',Arial,sans-serif;font-size:14px;' +
        'color:inherit;margin:0 auto;">' + COPY.email + ' ' +
        '<a href="mailto:hello@gamperklimmek.com" style="text-decoration:underline;' +
        'font-weight:500;">hello@gamperklimmek.com →</a>' +
      '</p>' +
      '</div>';
  }

  /* ── gtag consent update ─────────────────────────────────────── */
  function updateGtag(storage) {
    if (typeof window.gtag === 'function') {
      window.gtag('consent', 'update', {
        analytics_storage: storage,
        ad_storage: 'denied'
      });
    }
  }

  /* ── GA event helper (only fires when consent granted) ───────── */
  function gkEvent(name, params) {
    if (getConsent() === 'granted' && typeof window.gtag === 'function') {
      window.gtag('event', name, params || {});
    }
  }

  /* ── Banner ──────────────────────────────────────────────────── */
  function restoreFocusAfterChoice() {
    var target = focusReturnTarget;
    var gate = focusGateTarget;
    focusReturnTarget = null;
    focusGateTarget = null;
    if (target && target.isConnected) {
      target.focus();
      return;
    }
    if (gate && gate.isConnected) {
      gate.setAttribute('tabindex', '-1');
      gate.focus();
      return;
    }
    if (target || gate) {
      var main = document.querySelector('main');
      if (main) {
        main.setAttribute('tabindex', '-1');
        main.focus();
      }
    }
  }

  function removeBanner() {
    var el = document.getElementById('gk-cb');
    if (el) {
      el.style.transform = 'translateY(110%)';
      el.style.opacity = '0';
      bannerRemovalTimer = setTimeout(function () {
        bannerRemovalTimer = null;
        if (el.parentNode) el.parentNode.removeChild(el);
        restoreFocusAfterChoice();
      }, 400);
    }
  }

  function rememberFocusTarget(opener) {
    if (!opener || !opener.isConnected) return;
    focusReturnTarget = opener;
    focusGateTarget = opener.closest ? opener.closest('.gk-consent-gate') : null;
  }

  function focusBanner() {
    document.getElementById('gk-cb-accept')?.focus();
  }

  function ensureStyles() {
    if (document.getElementById('gk-cb-css')) return;

    var css = document.createElement('style');
    css.id = 'gk-cb-css';
    css.textContent = [
      '#gk-cb{',
        'position:fixed;bottom:0;left:0;right:0;z-index:99999;',
        'background:#0a0a0f;border-top:3px solid #c9a84c;',
        'padding:1.1rem 1.5rem;',
        'transform:translateY(100%);opacity:0;',
        'transition:transform .38s cubic-bezier(.4,0,.2,1),opacity .38s ease;',
        'font-family:"Libre Franklin",Arial,sans-serif;',
        'font-size:14px;line-height:1.5;',
      '}',
      '#gk-cb.gk-cb--visible{transform:translateY(0);opacity:1;}',
      '#gk-cb-inner{',
        'max-width:960px;margin:0 auto;',
        'display:flex;align-items:center;gap:1.5rem;flex-wrap:wrap;',
      '}',
      '#gk-cb-text{flex:1;min-width:0;color:#F9F6F1;}',
      '#gk-cb-text strong{',
        'display:block;color:#F9F6F1;',
        'font-family:"Libre Franklin",Arial,sans-serif;',
        'font-size:16px;font-weight:600;margin-bottom:.25rem;',
      '}',
      '#gk-cb-text a{color:#F9F6F1;text-decoration:underline;text-underline-offset:2px;}',
      '#gk-cb-text a:hover{color:#EFE7D8;}',
      '#gk-cb-btns{display:flex;gap:.6rem;flex-shrink:0;align-items:center;}',
      '.gk-cb-btn{',
        'cursor:pointer;border:1px solid #F9F6F1;border-radius:0;min-height:44px;',
        'font-family:"Libre Franklin",Arial,sans-serif;',
        'font-size:16px;font-weight:600;',
        'padding:.55rem 1.15rem;transition:background-color .2s,color .2s,border-color .2s;white-space:nowrap;',
      '}',
      '.gk-cb-btn--accept{background:#F9F6F1;color:#0D3D47;}',
      '.gk-cb-btn--accept:hover{background:#EFE7D8;}',
      '.gk-cb-btn--decline{',
        'background:#F9F6F1;color:#0D3D47;',
        'border:1px solid #F9F6F1;',
      '}',
      '.gk-cb-btn--decline:hover{background:#EFE7D8;}',
      '#gk-cb :focus-visible,.gk-cp :focus-visible{outline:2px solid #C9A84C;outline-offset:3px;}',
      '.gk-cp button{background:#F9F6F1;color:#0D3D47;}',
      '.gk-cp button:hover{background:#EFE7D8;}',
      '.gk-cp a{color:#F9F6F1;}',
      '.gk-cp a:hover{color:#EFE7D8;}',
      '@media(prefers-reduced-motion:reduce){#gk-cb{transition:none;}}',
      '@media(min-width:960px){',
        '#gk-cb{left:auto;width:min(440px,34vw);padding:1.5rem;}',
        '#gk-cb-inner{display:block;}',
        '#gk-cb-btns{margin-top:1rem;}',
        '.gk-cb-btn{flex:1;}',
      '}',
      '@media(max-width:560px){',
        '#gk-cb{padding:10px 20px calc(10px + env(safe-area-inset-bottom));border-top-width:2px;font-size:13px;line-height:1.4;}',
        '#gk-cb-text{flex:1 0 100%;}',
        '#gk-cb-text strong{position:absolute;width:1px;height:1px;margin:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;}',
        '#gk-cb-inner{gap:8px;}',
        '#gk-cb-btns{width:100%;}',
        '.gk-cb-btn{flex:1;text-align:center;}',
      '}'
    ].join('');
    document.head.appendChild(css);
  }

  function showBanner(opener) {
    ensureStyles();
    if (opener) rememberFocusTarget(opener);
    var existing = document.getElementById('gk-cb');
    if (existing) {
      if (bannerRemovalTimer) {
        clearTimeout(bannerRemovalTimer);
        bannerRemovalTimer = null;
        existing.style.transform = '';
        existing.style.opacity = '';
        existing.classList.add('gk-cb--visible');
      }
      if (opener) focusBanner();
      return existing;
    }

    var banner = document.createElement('div');
    banner.id = 'gk-cb';
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-modal', 'false');
    banner.setAttribute('aria-label', COPY.dialog);

    var legalPage = LANG === 'en' ? '/legal#cookies' : '/' + LANG + '/legal#cookies';

    banner.innerHTML =
      '<div id="gk-cb-inner">' +
        '<div id="gk-cb-text">' +
          '<strong>' + COPY.heading + '</strong>' +
          COPY.banner +
          ' <a href="' + legalPage + '">' + COPY.privacy + '</a>' +
        '</div>' +
        '<div id="gk-cb-btns">' +
          '<button class="gk-cb-btn gk-cb-btn--accept" id="gk-cb-accept">' + COPY.accept + '</button>' +
          '<button class="gk-cb-btn gk-cb-btn--decline" id="gk-cb-decline">' + COPY.decline + '</button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(banner);

    if (opener) focusBanner();

    requestAnimationFrame(function () {
      requestAnimationFrame(function () { banner.classList.add('gk-cb--visible'); });
    });

    document.getElementById('gk-cb-accept').addEventListener('click', function () {
      if (window.name === 'gk-consent-denied') window.name = '';
      saveConsent('granted');
      updateGtag('granted');
      startTracking();
      removeBanner();
    });

    document.getElementById('gk-cb-decline').addEventListener('click', function () {
      saveConsent('denied');
      updateGtag('denied');
      if (getConsent() === 'granted') window.name = 'gk-consent-denied';
      renderConsentGatedElements(false);
      if (activated) {
        window.location.reload();
        return;
      }
      removeBanner();
    });
  }

  /* ── Public API ──────────────────────────────────────────────── */
  window.GK_openCookieSettings = function () {
    var candidate = arguments[0] || document.activeElement;
    var opener = candidate && candidate !== document.body ? candidate : null;
    try { localStorage.removeItem(CONSENT_KEY); } catch (e) {}
    showBanner(opener);
  };

  window.GK_consentGranted = function () {
    return getConsent() === 'granted';
  };

  /* Exposed so inline GA event calls can check consent first */
  window.GK_event = gkEvent;

  /* ── Init ────────────────────────────────────────────────────── */
  ensureStyles();
  var stored = getConsent();

  if (stored === 'granted') {
    updateGtag('granted');
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        if (getConsent() === 'granted') startTracking();
      });
    } else {
      startTracking();
    }
  } else if (stored === 'denied') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () { renderConsentGatedElements(false); });
    } else {
      renderConsentGatedElements(false);
    }
  } else {
    /* No choice yet — show banner and render placeholders */
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        showBanner();
        renderConsentGatedElements(false);
      });
    } else {
      showBanner();
      renderConsentGatedElements(false);
    }
  }

  // A failed localStorage write cannot tell other tabs about a withdrawn consent.
  function reloadAfterExternalConsentLoss() {
    if (activated && getConsent() !== 'granted') window.location.reload();
  }
  window.addEventListener('storage', function (event) {
    if (event.key === null || (event.key === CONSENT_KEY && event.newValue !== null)) reloadAfterExternalConsentLoss();
  });
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) reloadAfterExternalConsentLoss();
  });

}());
