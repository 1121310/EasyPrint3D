/* EasyPrint3D — pago por Bre-B en la cuenta del cliente. También trae lo que comparte con la pestaña Pagos del panel. */
(function () {
  'use strict';
  var A = window.EP3DApi, el = window.EPel, num = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
  function pesos(n) { return '$' + num.format(n); }
  // Se reduce aquí mismo: viaja liviana y sin los datos ocultos de la cámara
  function reducir(f) {
    return createImageBitmap(f).then(function (b) {
      var k = Math.min(1, 1800 / Math.max(b.width, b.height)), c = el('canvas', { width: Math.max(1, Math.round(b.width * k)), height: Math.max(1, Math.round(b.height * k)) }), x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height);
      return new Promise(function (ok, mal) { c.toBlob(function (j) { if (j) ok(j); else mal(); }, 'image/jpeg', 0.9); });
    }).catch(function () { throw new Error('No pude leer esa foto. Prueba con otra o con una captura de pantalla.'); });
  }
  function foto(ruta) { return A.get(ruta).then(function (b) { return URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })); }); }

  // Lo que ve el cliente desde que se confirma su cotización
  function tarjeta(p, recargar) {
    var caja = el('div', { 'class': 'pago' }), g = p.pago, id = p.codigo.toLowerCase();
    if (g.estado === 'avisado') return caja; // ya envió el comprobante: el título del pedido lo cuenta
    if (g.estado === 'rechazado') {
      var no = el('div', { 'class': 'pago__no', role: 'status' });
      no.appendChild(el('strong', null, 'Tu pago no nos ha llegado')); no.appendChild(el('p', null, g.motivo || 'Revisa en tu banco si salió y envíanos otra vez el comprobante.'));
      caja.appendChild(no);
    }
    var cuerpo = el('div', { 'class': 'pago__cuerpo' }), qr = el('div', { 'class': 'pago__qr' }), im = el('img', { alt: 'Código QR de Bre-B para pagar' }), datos = el('div', { 'class': 'pago__datos' }), error = el('p', { 'class': 'mensaje', role: 'alert' });
    im.hidden = true; qr.appendChild(im); cuerpo.appendChild(qr); cuerpo.appendChild(datos); caja.appendChild(cuerpo); caja.appendChild(error);
    A.get('pago/datos?codigo=' + p.codigo).then(function (d) {
      var dl = el('dl');
      [['Valor exacto', pesos(d.valor)], ['Llave Bre-B', d.llave], ['A nombre de', d.titular]].forEach(function (x) {
        var f = el('div'), dd = el('dd', null, x[1]); f.appendChild(el('dt', null, x[0])); f.appendChild(dd);
        if (x[0] === 'Llave Bre-B' && navigator.clipboard) { var c = el('button', { type: 'button', 'class': 'enlace-boton' }, 'Copiar'); c.addEventListener('click', function () { navigator.clipboard.writeText(d.llave).then(function () { c.textContent = 'Copiada'; }); }); dd.appendChild(c); }
        dl.appendChild(f);
      });
      datos.appendChild(dl);
      datos.appendChild(el('p', { 'class': 'pago__ojo' }, 'Antes de pagar, mira que tu banco muestre ese nombre.'));
      return foto('pago/qr?codigo=' + p.codigo).then(function (u) { var b = el('a', { 'class': 'enlace-boton', download: 'qr-easyprint3d.jpg' }, 'Guardar el QR'); im.src = u; im.hidden = false; b.href = u; qr.appendChild(b); });
    }).catch(function (e) { error.textContent = e.datos && e.datos.huellaNueva ? 'No pudimos abrir el pago de forma segura. No pagues y escríbenos.' : e.message; });

    var elegida = null, f = el('form', { 'class': 'pago__form', novalidate: '' }), entrada = el('input', { type: 'file', accept: 'image/*', id: 'comprobante-' + id }), marco = el('label', { 'class': 'pago__foto', 'for': 'comprobante-' + id }), mini = el('img', { alt: '' }), rot = el('span', null, 'Elegir la foto del comprobante');
    var nota = el('input', { type: 'text', maxlength: '200', id: 'nota-' + id, autocomplete: 'off' }), campo = el('div', { 'class': 'campo' }), et = el('label', { 'for': 'nota-' + id }, 'Mensaje '), ir = el('button', { type: 'submit', 'class': 'boton' }, 'Confirmar mi pago'), m = el('p', { 'class': 'mensaje', role: 'alert' });
    entrada.className = 'solo-lectores'; mini.hidden = true; marco.appendChild(mini); marco.appendChild(rot);
    et.appendChild(el('span', { 'class': 'opcional' }, '(opcional)')); campo.appendChild(et); campo.appendChild(nota);
    [el('h3', null, '¿Ya pagaste?'), entrada, marco, campo, m, ir].forEach(function (n) { f.appendChild(n); });
    entrada.addEventListener('change', function () {
      var a = entrada.files[0]; if (!a) return;
      m.textContent = ''; reducir(a).then(function (j) { elegida = j; if (mini.src) URL.revokeObjectURL(mini.src); mini.src = URL.createObjectURL(j); mini.hidden = false; rot.textContent = 'Cambiar la foto'; f.setAttribute('data-lista', 'true'); }, function (e) { elegida = null; m.textContent = e.message; });
    });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!elegida) { m.textContent = 'Falta la foto del comprobante.'; entrada.focus(); return; }
      ir.disabled = true; ir.textContent = 'Enviando…'; m.textContent = '';
      A.subir('pago/avisar?codigo=' + p.codigo + '&valor=' + g.valor + '&nota=' + encodeURIComponent(nota.value.trim()), elegida).then(recargar)
        .catch(function (err) { m.textContent = err.message; ir.disabled = false; ir.textContent = 'Confirmar mi pago'; });
    });
    caja.appendChild(f);
    return caja;
  }
  window.EPPago = Object.freeze({ pesos: pesos, reducir: reducir, foto: foto, tarjeta: tarjeta });
})();
