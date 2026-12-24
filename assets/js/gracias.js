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
  var modo = null; try { modo = sessionStorage.getItem('ep3d_envio'); } catch (e) { /* sin almacenamiento */ }
  if (modo) {
    document.getElementById('gracias-texto').textContent = modo === 'cuenta' ? 'Vamos a revisar tu pieza. En menos de un día hábil verás en tu cuenta el valor final y cómo pagar.' : 'Vamos a revisar tu pieza. Crea tu cuenta y ahí verás, en menos de un día hábil, el valor final y cómo pagar.';
    var ir = document.getElementById('gracias-cuenta'); ir.textContent = modo === 'cuenta' ? 'Ir a mi cuenta' : 'Crear mi cuenta'; ir.hidden = false;
    if (modo === 'invitado') { try { sessionStorage.setItem('ep3d_vincular', codigo); } catch (e) { /* se agrega a mano */ } }
  }
  document.getElementById('codigo-copiar').addEventListener('click', function () {
    var b = this;
    if (navigator.clipboard) navigator.clipboard.writeText(codigo).then(function () { b.textContent = 'Copiado'; });
  });
})();
