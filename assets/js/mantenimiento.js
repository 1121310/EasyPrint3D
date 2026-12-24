/* EasyPrint3D — modo mantenimiento.
   Solo aplica en la dirección de GitHub; en la Raspberry (y en el dominio propio) la página se ve completa.
   Para quitarlo: cambia ACTIVO a false. */
(function () {
  'use strict';
  var ACTIVO = true;
  var SIGUEN_ABIERTAS = /\/(mantenimiento|pedido|gracias|privacidad)\.html$/; // quien ya tiene pedido lo puede consultar
  if (!ACTIVO || !/\.github\.io$/i.test(location.hostname) || SIGUEN_ABIERTAS.test(location.pathname)) return;
  document.documentElement.hidden = true; // evita que se alcance a ver la página
  location.replace(new URL('../../mantenimiento.html', document.currentScript.src).href);
})();
