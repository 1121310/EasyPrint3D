/* EasyPrint3D — el color de la página es el color del filamento. Se elige en la portada o en el pie
   y se recuerda en este navegador. Se carga antes de pintar para que no haya parpadeo. */
(function () {
  'use strict';
  var COLORES = { amarillo: '#FFC21A', rojo: '#FF5A4A', azul: '#6AA5FF', verde: '#35CF86', gris: '#C4C9CD' };
  var raiz = document.documentElement;
  function valido(n) { return Object.prototype.hasOwnProperty.call(COLORES, n); }
  function pintar(n) {
    raiz.setAttribute('data-filamento', n);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', COLORES[n]);
  }
  var actual = 'amarillo';
  try { var g = localStorage.getItem('ep3d_filamento'); if (valido(g)) actual = g; } catch (e) { /* sin almacenamiento */ }
  pintar(actual);

  function elegir(n) {
    if (!valido(n)) return;
    actual = n;
    pintar(n);
    try { localStorage.setItem('ep3d_filamento', n); } catch (e) { /* sin almacenamiento */ }
    marcar();
    document.dispatchEvent(new Event('filamento'));
  }
  function marcar() {
    document.querySelectorAll('[data-carrete]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-carrete') === actual));
    });
  }
  document.addEventListener('DOMContentLoaded', function () {
    document.querySelectorAll('[data-carretes]').forEach(function (caja) {
      Object.keys(COLORES).forEach(function (n) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'carrete';
        b.setAttribute('data-carrete', n);
        b.setAttribute('aria-label', 'Filamento ' + n);
        b.title = n.charAt(0).toUpperCase() + n.slice(1);
        b.addEventListener('click', function () { elegir(n); });
        caja.appendChild(b);
      });
    });
    marcar();
  });
  window.EPFilamento = Object.freeze({ elegir: elegir, hex: function () { return COLORES[actual]; } });
})();
