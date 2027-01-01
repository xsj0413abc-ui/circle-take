// Picks the interface language: ?lang=, then the last choice made with the switch, then the browser's.
(() => {
  let saved = null;
  try { saved = localStorage.getItem('circletake.v1.lang'); } catch (e) {}
  const asked = new URLSearchParams(location.search).get('lang');
  const lang = /^zh/i.test(asked || saved || navigator.language || 'en') ? 'zh' : 'en';
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  const script = document.createElement('script');
  script.src = 'viewer.' + lang + '.js';
  document.body.append(script);
})();
