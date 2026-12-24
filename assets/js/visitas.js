/* EasyPrint3D — estadísticas propias: sin cookies, sin terceros y sin guardar la IP.
   Solo avisa al servidor de EasyPrint qué página se abrió. Si el navegador pide no ser medido, no se envía nada. */
(function () {
  'use strict';
  var local = /\.github\.io$/i.test(location.hostname) || location.protocol === 'file:';
  function avisar(datos) {
    if (local || navigator.globalPrivacyControl) return;
    try {
      fetch('/api/visita', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-EP3D': '1' }, credentials: 'same-origin',
        keepalive: true, body: JSON.stringify(datos)
      }).catch(function () { /* las estadísticas nunca estorban */ });
    } catch (e) { /* nada */ }
  }
  window.EPVisita = Object.freeze({ evento: function (nombre) { avisar({ evento: nombre }); } });
  var pagina = document.documentElement.getAttribute('data-pagina') ||
    (location.pathname.split('/').pop() || 'index.html').replace(/\.html$/, '');
  avisar({ pagina: pagina, referente: document.referrer });
})();
