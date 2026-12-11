/* Muestra el código de pedido recién creado (guardado solo en esta pestaña). */
(function () {
  'use strict';
  var codigo = null;
  try { codigo = sessionStorage.getItem('ep3d_codigo'); } catch (e) { return; }
  codigo = window.EPPedido && window.EPPedido.normalizar(codigo);
  var caja = document.getElementById('codigo-caja');
  if (!codigo || !caja) return;
  document.getElementById('codigo-valor').textContent = codigo;
  document.getElementById('codigo-enlace').href = 'pedido.html#' + codigo;
  caja.hidden = false;
  document.getElementById('codigo-copiar').addEventListener('click', function () {
    var b = this;
    if (navigator.clipboard) navigator.clipboard.writeText(codigo).then(function () { b.textContent = 'Copiado'; });
  });
})();
