/**
 * Currency selection for explicit per-currency prices.
 * Legacy USD-only prices remain supported until the insurance page is retired.
 */
(function () {
  'use strict';

  var CHOICE_KEY = 'gk_currency_choice';
  var OLD_KEY = 'gk_currency';
  var CURRENCIES = ['CHF', 'EUR', 'USD'];
  var RATES = { USD: 1, CHF: 0.90, EUR: 0.92 };
  var LABELS = { en: 'Currency', de: 'Währung', fr: 'Devise' };
  var selectedChoice = null;

  function valid(currency) { return CURRENCIES.indexOf(currency) !== -1; }
  function language() { return (document.documentElement.lang || 'en').slice(0, 2); }
  function getChoice() {
    try {
      var choice = localStorage.getItem(CHOICE_KEY);
      return valid(choice) ? choice : null;
    } catch (error) { return null; }
  }
  function removeOldChoice() { try { localStorage.removeItem(OLD_KEY); } catch (error) {} }
  function saveChoice(currency) { try { localStorage.setItem(CHOICE_KEY, currency); } catch (error) {} }

  function number(value, currency) {
    var separator = currency === 'CHF' || language() === 'de' ? '’' : language() === 'fr' ? '\u00a0' : ',';
    return Math.round(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, separator);
  }
  function formatted(currency, value) { return currency + '\u00a0' + number(value, currency); }
  function update(currency) {
    var attribute = 'data-price-' + currency.toLowerCase();
    document.querySelectorAll('[data-price-chf]').forEach(function (element) {
      var source = element.getAttribute(attribute);
      var value = source === null ? NaN : Number(source);
      var suffix = element.getAttribute('data-price-suffix') || '';
      if (Number.isFinite(value)) element.textContent = formatted(currency, value) + suffix;
    });

    // These are only present on pages that remain during Part A.
    document.querySelectorAll('[data-price-usd]:not([data-price-chf])').forEach(function (element) {
      var usd = Number(element.getAttribute('data-price-usd'));
      var suffix = element.getAttribute('data-price-usd-suffix') || '';
      if (Number.isFinite(usd)) element.textContent = formatted(currency, usd * RATES[currency]) + suffix;
    });
    document.querySelectorAll('.gk-currency-btn').forEach(function (button) {
      var active = button.dataset.currency === currency;
      button.setAttribute('aria-pressed', String(active));
      button.classList.toggle('active', active);
    });
  }
  function setCurrency(currency) {
    if (!valid(currency)) return;
    selectedChoice = currency;
    saveChoice(currency);
    update(currency);
  }

  function legacyStyles() {
    var style = document.createElement('style');
    style.id = 'gk-currency-styles';
    style.textContent = '.gk-currency-switcher{display:inline-flex;align-items:center;gap:.25rem}.gk-currency-label{margin-right:.3rem}.gk-currency-btn{min-height:44px;min-width:44px;border:1px solid rgba(255,255,255,.35);background:transparent;color:inherit;padding:.28rem .45rem;cursor:pointer;font:inherit}.gk-currency-btn.active{border-color:#c9a84c;color:#c9a84c}';
    document.head.appendChild(style);
  }
  function switcher() {
    var wrap = document.createElement('div');
    wrap.className = 'gk-currency-switcher';
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-labelledby', 'site-currency-label');
    CURRENCIES.forEach(function (currency) {
      var button = document.createElement('button');
      button.className = 'gk-currency-btn';
      button.dataset.currency = currency;
      button.textContent = currency;
      button.type = 'button';
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', function () { setCurrency(currency); });
      wrap.appendChild(button);
    });
    return wrap;
  }
  function injectSwitcher() {
    var slot = document.querySelector('[data-currency-slot]');
    if (slot) { slot.appendChild(switcher()); return; }
    var footer = document.querySelector('footer');
    if (!footer) return;
    var label = document.createElement('span');
    label.id = 'site-currency-label';
    label.className = 'gk-currency-label';
    label.setAttribute('data-i18n', 'site.footer.currency');
    label.textContent = LABELS[language()] || LABELS.en;
    var wrap = switcher();
    var copy = footer.querySelector ? footer.querySelector('.footer-copy') : null;
    footer.insertBefore(label, copy || null);
    footer.insertBefore(wrap, copy || null);
  }
  function detect() {
    if (!document.querySelector('[data-price-chf]')) return;
    fetch('/api/currency')
      .then(function (response) {
        if (!response.ok) throw new Error('Currency lookup failed');
        return response.json();
      })
      .then(function (data) {
        if (!valid(data && data.currency) || selectedChoice) return;
        update(data.currency);
      })
      .catch(function () {});
  }
  function init() {
    removeOldChoice();
    var usdOnly = document.body && document.body.getAttribute('data-gk-currency-page') === 'usd';
    if (usdOnly) { update('USD'); return; }
    if (!document.querySelector('[data-currency-slot]')) legacyStyles();
    injectSwitcher();
    selectedChoice = getChoice();
    if (selectedChoice) { update(selectedChoice); return; }
    update('CHF');
    detect();
  }

  document.addEventListener('DOMContentLoaded', init);
  window.GK_setCurrency = setCurrency;
}());
