/* Panel para preparar pedidos.json. No envía nada a ningún lado. */
(function () {
  'use strict';
  var P = window.EPPedido;
  function $(id) { return document.getElementById(id); }
  var db = { actualizado: '', pedidos: {} };
  var enlace = null;
  var hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
  $('a-fecha').value = hoy;

  function pintar(mensaje) {
    var txt = JSON.stringify(db, null, 2) + '\n';
    $('a-json').value = txt;
    if (enlace) URL.revokeObjectURL(enlace);
    enlace = URL.createObjectURL(new Blob([txt], { type: 'application/json' }));
    $('a-descargar').href = enlace;
    $('a-resumen').textContent = (mensaje ? mensaje + ' ' : '') + Object.keys(db.pedidos).length + (Object.keys(db.pedidos).length === 1 ? ' pedido' : ' pedidos') + ' en el archivo.';
  }

  fetch('../pedidos.json', { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : { pedidos: {} }; })
    .then(function (j) { if (j && typeof j.pedidos === 'object') db = j; pintar(); })
    .catch(function () { pintar('No se pudo leer el archivo actual; se creará uno nuevo.'); });

  $('a-generar').addEventListener('click', function () {
    $('a-codigo').value = P.generar();
    $('a-estado').value = 'recibido';
  });

  $('admin').addEventListener('submit', function (e) {
    e.preventDefault();
    $('a-error').textContent = '';
    var codigo = P.normalizar($('a-codigo').value);
    if (!codigo) { $('a-error').textContent = 'Escribe un código válido (EP-XXXXX-XXXXX).'; return; }
    var nota = window.EPSeguridad.limpiarTexto($('a-nota').value, 200);
    if (window.EPSeguridad.pareceMalicioso(nota)) { $('a-error').textContent = 'La nota no puede llevar código.'; return; }
    P.huella(codigo).then(function (clave) {
      P.aplicar(db, clave, {
        estado: $('a-estado').value, fecha: $('a-fecha').value.trim(),
        transportadora: $('a-transportadora').value, guia: $('a-guia').value,
        nota: nota || undefined, recoger: $('a-recoger').checked
      });
      $('a-codigo').value = codigo;
      pintar(codigo + ' quedó en "' + $('a-estado').selectedOptions[0].textContent + '".');
    }).catch(function (err) { $('a-error').textContent = err.message; });
  });

  $('a-copiar').addEventListener('click', function () {
    var b = this;
    navigator.clipboard.writeText($('a-json').value).then(function () {
      b.textContent = 'Copiado';
      setTimeout(function () { b.textContent = 'Copiar'; }, 2000);
    });
  });
})();
