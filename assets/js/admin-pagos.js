/* EasyPrint3D — pestaña Pagos del panel: tu QR de Bre-B, precios por enviar y pagos por revisar.
   Nada avanza solo: cada pago se confirma a mano después de verlo en el banco. */
(function () {
  'use strict';
  var A = window.EP3DApi, el = window.EPel, G = window.EPPago;
  function $(id) { return document.getElementById(id); }
  window.EPPagosPanel = function (x) { // x: { puedeQr, hace, fallo, aviso, cambio, contar }
    var visto = '', fotos = {}, qrId = '', elegido = null, ultimo = null;
    function cifras(i) { var n = i.value.replace(/\D/g, '').slice(0, 8); i.value = n ? G.pesos(Number(n)).slice(1) : ''; return Number(n); }
    function ver(src, nombre) { $('visor-foto').src = src; $('visor-foto').alt = nombre; $('visor-bajar').href = src; $('visor-bajar').setAttribute('download', nombre); $('visor').showModal(); }
    function quien(p) { var d = el('div', { 'class': 'cobro__quien' }); d.appendChild(el('strong', null, p.cliente)); if (p.resumen) d.appendChild(el('span', null, p.resumen)); d.appendChild(el('span', { 'class': 'fila__codigo' }, p.codigo)); return d; }
    function hecho(promesa, texto, b) { b.disabled = true; return promesa.then(function () { visto = ''; if (texto) x.aviso(texto); return Promise.all([cargar(true), x.cambio()]); }).catch(function (e) { b.disabled = false; x.fallo(e); }); }

    function precio(p, valor) {
      var f = el('form', { 'class': 'cobro__precio', novalidate: '' }), i = el('input', { type: 'text', inputmode: 'numeric', id: 'precio-' + p.codigo, autocomplete: 'off', placeholder: '85.000' }), b = el('button', { type: 'submit', 'class': 'boton boton--peq' }, valor ? 'Cambiar' : 'Enviar precio');
      if (valor) { i.value = String(valor); cifras(i); }
      f.appendChild(el('label', { 'for': i.id }, 'Total con envío')); f.appendChild(i); f.appendChild(b);
      i.addEventListener('input', function () { cifras(i); });
      f.addEventListener('submit', function (e) { e.preventDefault(); var v = cifras(i); if (!v) { i.focus(); return; } document.activeElement.blur(); hecho(A.post('admin/pago/cotizar', { codigo: p.codigo, valor: v }), p.cliente + ' ya puede ver el valor y pagar.', b); });
      return f;
    }
    function revisar(p) {
      var li = el('li', { 'class': 'revision' }), n = p.comprobantes.length - 1, c = p.comprobantes[n], marco = el('button', { type: 'button', 'class': 'revision__foto', 'aria-label': 'Ver el comprobante de ' + p.cliente }), im = el('img', { alt: '' }), t = el('div', { 'class': 'revision__datos' }), k = p.codigo + ':' + (c && c.fecha);
      marco.appendChild(im);
      if (c && c.foto) { (fotos[k] = fotos[k] || G.foto('admin/pago/comprobante?codigo=' + p.codigo + '&n=' + n)).then(function (u) { im.src = u; }, function () { delete fotos[k]; marco.appendChild(el('span', null, 'No se pudo abrir')); }); marco.addEventListener('click', function () { if (im.src) ver(im.src, 'comprobante-' + p.codigo + '.jpg'); }); } else { marco.disabled = true; marco.appendChild(el('span', null, 'No subió comprobante')); }
      t.appendChild(el('p', { 'class': 'revision__valor' }, G.pesos(p.valor))); t.appendChild(quien(p));
      t.appendChild(el('p', null, 'Avisó ' + x.hace(p.avisado) + (p.llave ? ', a la llave ' + p.llave : '')));
      if (c && c.nota) t.appendChild(el('p', { 'class': 'revision__nota' }, c.nota));
      if (c && c.repetido) t.appendChild(el('p', { 'class': 'revision__ojo' }, 'Ojo: esta misma foto está en el pedido ' + c.repetido + '.'));
      if (n > 0) t.appendChild(el('p', null, 'Es la vez número ' + (n + 1) + ' que avisa.'));
      var acc = el('div', { 'class': 'botones' }), si = el('button', { type: 'button', 'class': 'boton' }, 'Pago recibido'), no = el('button', { type: 'button', 'class': 'boton boton--borde' }, 'No ha llegado');
      si.addEventListener('click', function () {
        if (!si.getAttribute('data-seguro')) { si.setAttribute('data-seguro', '1'); si.textContent = '¿Lo viste en tu banco? Toca otra vez'; setTimeout(function () { si.removeAttribute('data-seguro'); si.textContent = 'Pago recibido'; }, 5000); return; }
        hecho(A.post('admin/pago/resolver', { codigo: p.codigo, llego: true }), 'Pago confirmado. El pedido de ' + p.cliente + ' pasó a la fila de impresión.', si);
      });
      no.addEventListener('click', function () {
        acc.hidden = true;
        var f = el('form', { 'class': 'revision__no', novalidate: '' }), i = el('input', { type: 'text', maxlength: '200', id: 'motivo-' + p.codigo, autocomplete: 'off', placeholder: 'Ej.: llegó un valor menor' }), b = el('button', { type: 'submit', 'class': 'boton boton--peq' }, 'Avisarle'), v = el('button', { type: 'button', 'class': 'enlace-boton' }, 'Volver'), l = el('label', { 'for': 'motivo-' + p.codigo }, 'Mensaje para el cliente ');
        l.appendChild(el('span', { 'class': 'opcional' }, '(opcional)')); [l, i, b, v].forEach(function (z) { f.appendChild(z); });
        v.addEventListener('click', function () { f.remove(); acc.hidden = false; });
        f.addEventListener('submit', function (e) { e.preventDefault(); document.activeElement.blur(); hecho(A.post('admin/pago/resolver', { codigo: p.codigo, llego: false, motivo: i.value }), p.cliente + ' verá que el pago no ha llegado.', b); });
        t.appendChild(f); i.focus();
      });
      acc.appendChild(si); acc.appendChild(no); t.appendChild(acc); li.appendChild(marco); li.appendChild(t); return li;
    }
    function grupo(titulo, lista, fila, clase) {
      if (!lista.length) return;
      var s = el('section', { 'class': 'grupo' }), h = el('h2', null, titulo), ul = el('ul', { 'class': clase || 'cobros' });
      h.appendChild(el('span', null, String(lista.length))); s.appendChild(h); lista.forEach(function (p) { ul.appendChild(fila(p)); }); s.appendChild(ul); $('pagos-listas').appendChild(s);
    }
    function pintar(r) {
      $('pagos-titulo').textContent = r.porRevisar.length ? (r.porRevisar.length === 1 ? '1 pago por revisar' : r.porRevisar.length + ' pagos por revisar') : 'Nada por revisar';
      $('pagos-bajada').textContent = r.mes ? 'Recibido este mes: ' + G.pesos(r.mes) : '';
      $('pagos-listas').textContent = '';
      grupo('Dicen que pagaron', r.porRevisar, revisar, 'revisiones');
      grupo('Por ponerles precio', r.porCotizar, function (p) { var li = el('li'); li.appendChild(quien(p)); if (p.contacto) li.appendChild(el('span', { 'class': 'cobro__suelto' }, 'Sin cuenta. ' + p.contacto.telefono + ', ' + p.contacto.email)); else if (r.cobro) li.appendChild(precio(p)); else li.appendChild(el('span', null, 'Falta cargar el QR')); return li; });
      grupo('Esperando que paguen', r.esperando, function (p) { var li = el('li'), q = quien(p); q.appendChild(el('span', null, p.estado === 'recibido' && p.avisado ? 'Le avisaste que no ha llegado' : 'Precio enviado ' + x.hace(p.cotizado))); li.appendChild(q); li.appendChild(precio(p, p.valor)); return li; });
      grupo('Recibidos', r.recibidos, function (p) {
        var li = el('li'), v = el('p', { 'class': 'cobro__listo' }), n = p.comprobantes.length - 1; v.appendChild(el('strong', null, G.pesos(p.valor))); v.appendChild(el('span', null, 'Confirmó ' + p.confirmado.por.split(' ')[0] + ' ' + x.hace(p.confirmado.fecha)));
        if (n >= 0 && p.comprobantes[n].foto) { var b = el('button', { type: 'button', 'class': 'enlace-boton' }, 'Comprobante'); b.addEventListener('click', function () { b.disabled = true; G.foto('admin/pago/comprobante?codigo=' + p.codigo + '&n=' + n).then(function (u) { ver(u, 'comprobante-' + p.codigo + '.jpg'); }).catch(x.fallo).then(function () { b.disabled = false; }); }); v.appendChild(b); }
        li.appendChild(quien(p)); li.appendChild(v); return li;
      });
      $('form-cobro').hidden = !x.puedeQr();
      if (!r.cobro) $('cobro-estado').textContent = 'Sin QR todavía. Los clientes no pueden pagar por la página.';
      else {
        $('cobro-estado').textContent = (r.cobro.yo ? 'Lo cambiaste ' : 'Lo cambió ' + r.cobro.por + ' ') + x.hace(r.cobro.cambiado) + '.';
        if (qrId !== r.cobro.qr) { qrId = r.cobro.qr; $('cobro-llave').value = r.cobro.llave; $('cobro-titular').value = r.cobro.titular; if (x.puedeQr()) G.foto('admin/pago/qr').then(function (u) { if (!elegido) mostrarQr(u); }).catch(x.fallo); }
      }
    }
    function mostrarQr(u) { $('cobro-foto').src = u; $('cobro-foto').hidden = false; $('cobro-elegir').textContent = 'Cambiar imagen'; }
    // No se repinta mientras escribes un precio o un motivo
    function escribiendo() { var a = document.activeElement; return $('pagos-listas').contains(a) && a.tagName === 'INPUT' || !!$('pagos-listas').querySelector('.revision__no, [data-seguro]'); }
    function cargar(forzar) {
      return A.get('admin/pagos').then(function (r) {
        var antes = ultimo; ultimo = r; x.contar(r.porRevisar.length);
        if (antes && r.porRevisar.some(function (p) { return !antes.porRevisar.some(function (q) { return q.codigo === p.codigo; }); })) x.aviso('Un cliente dice que ya pagó. Revísalo en Pagos.');
        if (antes && r.cobro && !r.cobro.yo && (!antes.cobro || antes.cobro.cambiado !== r.cobro.cambiado)) x.aviso(r.cobro.por + ' cambió el QR de Bre-B. Revísalo en Pagos.');
        var t = JSON.stringify(r); if (t === visto || (!forzar && escribiendo())) return;
        visto = t; pintar(r);
      }).catch(function (e) { if (e.status !== 404) return x.fallo(e); $('pagos-titulo').textContent = 'Falta actualizar la Raspberry'; $('pagos-bajada').textContent = 'cd ~/EasyPrint3D && git pull origin main && sudo bash servidor/instalar.sh --solo-app'; $('form-cobro').hidden = true; });
    }
    $('cobro-archivo').addEventListener('change', function () {
      var f = this.files[0]; if (!f) return; $('cobro-mensaje').textContent = '';
      G.reducir(f).then(function (j) { elegido = j; mostrarQr(URL.createObjectURL(j)); }, function (e) { $('cobro-mensaje').textContent = e.message; });
    });
    $('form-cobro').addEventListener('submit', function (e) {
      e.preventDefault();
      var b = this.querySelector('[type=submit]'), m = $('cobro-mensaje'); b.disabled = true; m.textContent = '';
      (elegido ? A.subir('admin/cobro/foto', elegido) : Promise.resolve({ id: '' })).then(function (r) { return A.post('admin/cobro/guardar', { foto: r.id, llave: $('cobro-llave').value, titular: $('cobro-titular').value, clave: $('cobro-clave').value }); })
        .then(function () { elegido = null; $('cobro-archivo').value = ''; visto = ''; x.aviso('QR guardado. Es el que ven tus clientes desde ahora.'); scrollTo(0, 0); return cargar(true); })
        .catch(function (err) { if (err.datos && err.datos.sinSesion) return x.fallo(err); m.textContent = err.message; }).then(function () { b.disabled = false; $('cobro-clave').value = ''; });
    });
    return { cargar: cargar };
  };
})();
