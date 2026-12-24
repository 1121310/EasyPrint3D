/* EasyPrint3D — Mi cuenta: pedidos y envíos, datos de envío y seguridad. Todo se pinta con textContent. */
(function () {
  'use strict';
  var A = window.EP3DApi, el = window.EPel, P = window.EPPedido;
  function $(id) { return document.getElementById(id); }
  if (!A || !$('lista-pedidos')) return;

  var usuario = null;
  var PASOS = {
    recibido: ['Cotización recibida', 'Estamos revisando tu archivo. Aquí te aparecerá el valor final para pagar.'],
    confirmado: ['Pago confirmado', 'Tu pieza entró a la fila de impresión.'],
    impresion: ['En impresión', 'La impresora está construyendo tu pieza capa por capa.'],
    calidad: ['Control de calidad', 'Retiramos soportes, aplicamos el acabado y verificamos medidas.'],
    enviado: ['Enviado', 'Tu paquete va en camino.'],
    entregado: ['Entregado', 'Tu pieza llegó. Gracias por imprimir con nosotros.'],
    cancelado: ['Cancelado', 'Este pedido se canceló. Escríbenos si tienes dudas.']
  };
  var TRANSPORTADORAS = {
    servientrega: 'https://www.servientrega.com/', interrapidisimo: 'https://www.interrapidisimo.com/',
    coordinadora: 'https://www.coordinadora.com/', envia: 'https://envia.co/', deprisa: 'https://www.deprisa.com/', tcc: 'https://tcc.com.co/'
  };
  var fechaCorta = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  var fechaBogota = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' });
  var fechaHora = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  function fecha(iso) { return /^\d{4}-\d{2}-\d{2}/.test(iso || '') ? fechaCorta.format(new Date(iso.slice(0, 10) + 'T12:00:00Z')) : ''; }

  function fallo(err) {
    if (err && err.datos && err.datos.sinSesion) { A.pedirSesion('mi-cuenta.html'); return true; }
    if (err && err.sinServidor) { aviso(err.message, 'error'); return true; }
    return false;
  }
  function aviso(texto, tipo) {
    var a = $('aviso');
    a.textContent = texto;
    a.setAttribute('data-tipo', tipo || 'ok');
    a.hidden = !texto;
  }
  function mensaje(id, texto, tipo) { $(id).textContent = texto || ''; $(id).setAttribute('data-tipo', tipo || 'error'); }
  function ocupado(form, si) { var b = form.querySelector('button[type="submit"]'); if (b) b.disabled = si; }

  // ---------- Secciones (con el # de la dirección) ----------
  function verSeccion() {
    var id = (location.hash || '#pedidos').slice(1);
    if (['pedidos', 'datos', 'seguridad'].indexOf(id) < 0) id = 'pedidos';
    ['pedidos', 'datos', 'seguridad'].forEach(function (s) { $(s).hidden = s !== id; });
    Array.prototype.forEach.call(document.querySelectorAll('[data-seccion]'), function (a) {
      if (a.getAttribute('data-seccion') === id) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
    if (id === 'seguridad' && usuario) cargarSesiones();
  }
  window.addEventListener('hashchange', verSeccion);

  // ---------- Pedidos ----------
  function tarjetaPedido(p) {
    var orden = P.ESTADOS;
    var actual = orden.indexOf(p.estado);
    var cancelado = p.estado === 'cancelado';
    var li = el('li', { 'class': 'pedido', 'data-estado': p.estado });
    li.appendChild(cancelado ? window.EPTriste() : window.EPCapas(actual + 1, orden.length));
    var cuerpo = el('div');
    var cabeza = el('div', { 'class': 'pedido__cabeza' });
    cabeza.appendChild(el('p', { 'class': 'pedido__codigo' }, p.codigo));
    cabeza.appendChild(el('span', { 'class': 'pedido__fecha' }, 'Desde el ' + fechaBogota.format(new Date(p.creado))));
    cuerpo.appendChild(cabeza);
    var cobro = p.estado === 'recibido' && p.pago, dice = !cobro ? PASOS[p.estado] || PASOS.recibido
      : cobro.estado === 'avisado' ? ['Estamos revisando tu pago', 'Recibimos tu aviso. Aquí verás cuando lo confirmemos.'] : ['Tu pieza cuesta ' + window.EPPago.pesos(cobro.valor), 'Ya revisamos tu archivo. Escanea el QR desde la app de tu banco o copia la llave.'];
    cuerpo.appendChild(el('h2', { 'class': 'pedido__titulo' }, dice[0]));
    cuerpo.appendChild(el('p', { 'class': 'pedido__texto' }, dice[1]));
    if (cobro && cobro.estado !== 'avisado') cuerpo.appendChild(window.EPPago.tarjeta(p, cargarPedidos));

    if (!cancelado) {
      var fechas = {};
      (p.historial || []).forEach(function (h) { fechas[h.estado] = fecha(h.fecha); });
      var pasos = el('ol', { 'class': 'pedido__pasos', 'aria-label': 'Avance del pedido' });
      orden.forEach(function (k, i) {
        var paso = el('li', { 'data-estado': i < actual ? 'hecho' : i === actual ? 'actual' : 'pendiente' });
        if (i === actual) paso.setAttribute('aria-current', 'step');
        paso.appendChild(el('span', { 'class': 'pedido__nombre' }, PASOS[k][0]));
        paso.appendChild(el('span', { 'class': 'pedido__dia' }, fechas[k] || ''));
        pasos.appendChild(paso);
      });
      var det = el('details');
      det.appendChild(el('summary', null, 'Ver etapas y fechas'));
      det.appendChild(pasos);
      cuerpo.appendChild(det);
    }

    var guia = String(p.guia || '').replace(/[^A-Za-z0-9-]/g, '');
    if (guia) {
      var g = el('div', { 'class': 'pedido__guia' });
      g.appendChild(el('span', null, (p.transportadora || 'Transportadora') + ', guía'));
      g.appendChild(el('strong', null, guia));
      var url = TRANSPORTADORAS[String(p.transportadora || '').toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')];
      if (url) {
        var a = el('a', { 'class': 'enlace', rel: 'noopener noreferrer', target: '_blank' }, 'Rastrear');
        a.href = url;
        g.appendChild(a);
      }
      var copiar = el('button', { type: 'button', 'class': 'enlace-boton' }, 'Copiar guía');
      copiar.addEventListener('click', function () {
        if (navigator.clipboard) navigator.clipboard.writeText(guia).then(function () { copiar.textContent = 'Copiada'; });
      });
      g.appendChild(copiar);
      cuerpo.appendChild(g);
    }
    if (p.nota) cuerpo.appendChild(el('p', { 'class': 'pedido__nota' }, p.nota));
    if (p.resumen) cuerpo.appendChild(el('p', { 'class': 'pedido__resumen' }, p.resumen));
    li.appendChild(cuerpo);
    return li;
  }

  function cargarPedidos() {
    return A.get('mis-pedidos').then(function (r) {
      var lista = $('lista-pedidos');
      lista.textContent = '';
      r.pedidos.forEach(function (p) { lista.appendChild(tarjetaPedido(p)); });
      $('sin-pedidos').hidden = r.pedidos.length > 0;
      $('resumen-pedidos').hidden = r.pedidos.length === 0;
      var c = { activos: 0, camino: 0, entregados: 0 };
      r.pedidos.forEach(function (p) {
        if (p.estado === 'enviado') c.camino++; else if (p.estado === 'entregado') c.entregados++; else if (p.estado !== 'cancelado') c.activos++;
      });
      $('cuenta-activos').textContent = c.activos;
      $('cuenta-camino').textContent = c.camino;
      $('cuenta-entregados').textContent = c.entregados;
    }).catch(fallo);
  }

  // Al volver a la página (por ejemplo, desde la app del banco) se mira si algo cambió, sin tocar un comprobante a medias
  document.addEventListener('visibilitychange', function () { if (!document.hidden && usuario && !document.querySelector('.pago__form')) cargarPedidos(); });

  $('form-vincular').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = this;
    var codigo = P.normalizar($('vincular-codigo').value);
    if (!codigo) { mensaje('vincular-mensaje', 'El código se ve así: EP-XXXXX-XXXXX.'); return; }
    ocupado(f, true);
    A.post('pedidos/vincular', { codigo: codigo }).then(function () {
      $('vincular-codigo').value = '';
      mensaje('vincular-mensaje', 'Pedido ' + codigo + ' agregado.', 'ok');
      return cargarPedidos();
    }).catch(function (err) { if (!fallo(err)) mensaje('vincular-mensaje', err.message); })
      .then(function () { ocupado(f, false); });
  });

  // Alguien falló la contraseña varias veces: se avisa una sola vez, al entrar
  function pintarAlerta() {
    var a = usuario.alerta, vieja = $('alerta-intentos');
    if (vieja) vieja.remove();
    if (!a) return;
    var caja = el('div', { id: 'alerta-intentos', 'class': 'alerta-intentos', role: 'alert' }), t = el('p'), acc = el('div');
    var pais = ''; try { pais = a.pais ? new Intl.DisplayNames(['es'], { type: 'region' }).of(a.pais) : ''; } catch (x) { /* sin nombre */ }
    var lugar = [a.ciudad, pais].filter(Boolean).join(', ');
    t.appendChild(el('strong', null, 'Escribieron mal tu contraseña ' + a.n + ' veces'));
    t.appendChild(document.createTextNode(('Fue el ' + fechaHora.format(new Date(a.fecha)) + (lugar ? ', cerca de ' + lugar : '') + '. No lograron entrar con esos intentos. Si no fuiste tú, cambia tu contraseña.').replace('..', '.')));
    var ok = el('button', { type: 'button', 'class': 'boton boton--borde boton--peq' }, 'Fui yo'), cambiar = el('a', { 'class': 'boton boton--peq', href: '#seguridad' }, 'Cambiar contraseña');
    [ok, cambiar].forEach(function (b) { b.addEventListener('click', function () { A.post('alerta/vista', {}).then(function () { delete usuario.alerta; caja.remove(); }).catch(fallo); }); acc.appendChild(b); });
    caja.appendChild(t); caja.appendChild(acc);
    $('aviso').parentNode.insertBefore(caja, $('aviso'));
  }

  // ---------- Direcciones ----------
  function llenarPerfil(u) {
    $('perfil-nombre').value = u.nombre || '';
    $('perfil-telefono').value = u.telefono || '';
  }
  $('form-perfil').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = this;
    ocupado(f, true);
    A.post('perfil', { nombre: $('perfil-nombre').value, telefono: $('perfil-telefono').value })
      .then(function (r) { usuario = r.usuario; pintarUsuario(); mensaje('perfil-mensaje', 'Guardado.', 'ok'); })
      .catch(function (err) { if (!fallo(err)) mensaje('perfil-mensaje', err.message); })
      .then(function () { ocupado(f, false); });
  });

  function cambio(promesa) {
    return promesa.then(function (r) { usuario = r.usuario; pintarDirecciones(); }).catch(function (err) { if (!fallo(err)) aviso(err.message, 'error'); });
  }
  function pintarDirecciones() {
    var lista = $('lista-direcciones'), todas = (usuario.direcciones || []).slice().sort(function (x, y) { return y.favorita - x.favorita; });
    lista.textContent = '';
    $('direcciones-ayuda').textContent = todas.length ? 'La predilecta aparece escrita cuando cotizas.' : 'Guarda la primera y aparecerá escrita cuando cotices.';
    $('direccion-nueva').hidden = todas.length >= 6;
    todas.forEach(function (d) {
      var li = el('li', { 'class': 'direccion', 'data-favorita': String(d.favorita) }), t = el('div');
      t.appendChild(el('strong', null, d.nombre));
      if (d.favorita) t.appendChild(el('em', null, 'Predilecta'));
      t.appendChild(el('p', null, d.direccion));
      t.appendChild(el('p', null, (d.departamento === 'Bogotá D.C.' ? [d.departamento] : [d.ciudad, d.departamento]).filter(Boolean).join(', ')));
      if (d.indicaciones) t.appendChild(el('p', { 'class': 'direccion__nota' }, d.indicaciones));
      li.appendChild(t);
      var acc = el('div', { 'class': 'direccion__acciones' });
      var boton = function (texto, fn) { var b = el('button', { type: 'button', 'class': 'enlace-boton' }, texto); b.addEventListener('click', fn); acc.appendChild(b); return b; };
      if (!d.favorita) boton('Hacer predilecta', function () { cambio(A.post('direcciones/favorita', { id: d.id })); });
      boton('Editar', function () { editarDireccion(d); });
      boton('Borrar', function () { // segundo toque para confirmar
        var b = this;
        if (b.getAttribute('data-seguro')) { cambio(A.post('direcciones/borrar', { id: d.id })); return; }
        b.setAttribute('data-seguro', '1'); b.textContent = '¿Borrar? Toca otra vez';
        setTimeout(function () { b.removeAttribute('data-seguro'); b.textContent = 'Borrar'; }, 4000);
      });
      li.appendChild(acc);
      lista.appendChild(li);
    });
  }
  var editando = null;
  Object.keys((window.EP_CONFIG || { departamentos: {} }).departamentos).sort(function (x, y) { return x.localeCompare(y, 'es'); }).forEach(function (n) { $('dir-departamento').appendChild(el('option', { value: n }, n)); });
  function editarDireccion(d) {
    editando = d ? d.id : null;
    $('form-direccion').reset();
    mensaje('direccion-mensaje', '');
    $('direccion-titulo').textContent = d ? 'Editar dirección' : 'Dirección nueva';
    if (d) ['nombre', 'departamento', 'ciudad', 'direccion', 'indicaciones'].forEach(function (k) { $('dir-' + k).value = d[k] || ''; });
    $('dir-favorita').checked = d ? d.favorita : !(usuario.direcciones || []).length;
    $('dir-favorita').disabled = !!(d && d.favorita);
    $('ficha-direccion').showModal();
  }
  $('direccion-nueva').addEventListener('click', function () { editarDireccion(null); });
  $('dir-departamento').addEventListener('change', function () { if (this.value === 'Bogotá D.C.' && !$('dir-ciudad').value) $('dir-ciudad').value = 'Bogotá'; });
  $('form-direccion').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = this, datos = { favorita: $('dir-favorita').checked };
    if (editando) datos.id = editando;
    ['nombre', 'departamento', 'ciudad', 'direccion', 'indicaciones'].forEach(function (k) { datos[k] = $('dir-' + k).value; $('dir-' + k).removeAttribute('aria-invalid'); });
    ocupado(f, true);
    A.post('direcciones/guardar', datos).then(function (r) { usuario = r.usuario; $('ficha-direccion').close(); pintarDirecciones(); })
      .catch(function (err) {
        if (fallo(err)) return;
        mensaje('direccion-mensaje', err.message);
        var c = err.datos && $('dir-' + err.datos.campo);
        if (c) { c.setAttribute('aria-invalid', 'true'); c.focus(); }
      }).then(function () { ocupado(f, false); });
  });

  // ---------- Paisaje del encabezado: cambia solo con la hora del cliente ----------
  var PAISAJES = [[5, 'tatacoa'], [8, 'cerros'], [16, 'cocora'], [18.5, 'caribe'], [20, 'sierra'], [24, 'ciudad']]; // [hasta qué hora, imagen]
  function pintarPortada() {
    var d = new Date(), h = d.getHours() + d.getMinutes() / 60;
    $('portada').setAttribute('data-imagen', PAISAJES.filter(function (p) { return h < p[0]; })[0][1]);
  }
  pintarPortada();
  setInterval(pintarPortada, 60000);

  Array.prototype.forEach.call(document.querySelectorAll('dialog'), function (d) {
    d.addEventListener('click', function (e) { if (e.target === d || e.target.closest('[data-cerrar]')) d.close(); });
  });

  // ---------- Seguridad ----------
  function pintarDosPasos() {
    var activo = usuario.dosPasos;
    $('dos-pasos-estado').textContent = activo ? 'Activa. Al entrar te pediremos un código de tu celular.' : 'Desactivada.';
    $('dos-pasos-apagado').hidden = activo;
    $('form-dos-pasos-quitar').hidden = !activo;
    $('dos-pasos-configurar').hidden = true;
  }

  $('dos-pasos-iniciar').addEventListener('click', function () {
    var b = this;
    b.disabled = true;
    A.post('dos-pasos/iniciar').then(function (r) {
      $('dos-pasos-secreto').textContent = r.secreto.match(/.{1,4}/g).join(' ');
      $('dos-pasos-uri').href = r.uri;
      window.EPQr.dibujar($('dos-pasos-qr'), r.uri);
      $('dos-pasos-apagado').hidden = true;
      $('dos-pasos-configurar').hidden = false;
      $('activar-codigo').focus();
    }).catch(function (err) { if (!fallo(err)) aviso(err.message, 'error'); }).then(function () { b.disabled = false; });
  });

  var respaldoTexto = '';
  $('form-dos-pasos-activar').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = this;
    ocupado(f, true);
    A.post('dos-pasos/activar', { codigo: $('activar-codigo').value }).then(function (r) {
      usuario.dosPasos = true;
      $('dos-pasos-configurar').hidden = true;
      var lista = $('respaldo-lista');
      lista.textContent = '';
      r.respaldo.forEach(function (c) { lista.appendChild(el('li', null, c)); });
      respaldoTexto = 'Códigos de respaldo de EasyPrint 3D (' + usuario.correo + ')\nCada uno sirve una sola vez.\n\n' + r.respaldo.join('\n') + '\n';
      $('dos-pasos-respaldo').hidden = false;
      pintarDosPasos();
      $('dos-pasos-apagado').hidden = true;
      cargarSesiones();
      if (usuario.rol !== 'cliente') $('ir-panel').hidden = false;
    }).catch(function (err) { if (!fallo(err)) mensaje('activar-mensaje', err.message); }).then(function () { ocupado(f, false); });
  });

  $('respaldo-descargar').addEventListener('click', function () {
    var url = URL.createObjectURL(new Blob([respaldoTexto], { type: 'text/plain' }));
    var a = el('a', { download: 'easyprint3d-codigos-respaldo.txt' });
    a.href = url;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  });

  $('form-dos-pasos-quitar').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = this;
    ocupado(f, true);
    A.post('dos-pasos/desactivar', { clave: $('quitar-clave').value }).then(function () {
      usuario.dosPasos = false;
      f.reset();
      $('dos-pasos-respaldo').hidden = true;
      pintarDosPasos();
      cargarSesiones();
    }).catch(function (err) { if (!fallo(err)) mensaje('quitar-mensaje', err.message); }).then(function () { ocupado(f, false); });
  });

  $('form-clave').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = this;
    ocupado(f, true);
    A.post('clave', { actual: $('clave-actual').value, nueva: $('clave-nueva').value }).then(function () {
      f.reset();
      mensaje('clave-mensaje', 'Contraseña cambiada. Cerramos tus otras sesiones.', 'ok');
      cargarSesiones();
    }).catch(function (err) { if (!fallo(err)) mensaje('clave-mensaje', err.message); }).then(function () { ocupado(f, false); });
  });

  function nombreAgente(a) {
    a = String(a || '');
    var nav = /Edg\//.test(a) ? 'Edge' : /OPR\//.test(a) ? 'Opera' : /Chrome\//.test(a) ? 'Chrome' : /Firefox\//.test(a) ? 'Firefox' : /Safari\//.test(a) ? 'Safari' : 'Navegador';
    var so = /Android/.test(a) ? 'Android' : /iPhone|iPad/.test(a) ? 'iPhone' : /Windows/.test(a) ? 'Windows' : /Mac OS/.test(a) ? 'Mac' : /Linux/.test(a) ? 'Linux' : '';
    return nav + (so ? ' en ' + so : '');
  }
  var paises; try { paises = new Intl.DisplayNames(['es'], { type: 'region' }); } catch (x) { paises = null; }
  function lugar(l) { // aproximado: sale de la red, no del GPS
    if (!l || !l.pais) return '';
    return (l.ciudad ? l.ciudad + ', ' : '') + (paises ? paises.of(l.pais) : l.pais);
  }
  function cargarSesiones() {
    return A.get('sesiones').then(function (r) {
      var lista = $('lista-sesiones');
      lista.textContent = '';
      r.sesiones.forEach(function (s) {
        var li = el('li', { 'class': 'sesion' }), t = el('div');
        t.appendChild(el('strong', null, nombreAgente(s.agente)));
        t.appendChild(el('span', null, (lugar(s.lugar) ? lugar(s.lugar) + '. ' : '') + (s.actual ? 'En uso ahora' : 'Última vez: ' + fechaHora.format(new Date(s.vista)))));
        li.appendChild(t);
        if (s.actual) li.appendChild(el('b', null, 'Este dispositivo'));
        else {
          var c = el('button', { type: 'button', 'class': 'enlace-boton' }, 'Cerrar');
          c.addEventListener('click', function () { A.post('sesiones/cerrar', { id: s.id }).then(cargarSesiones).catch(function (err) { if (!fallo(err)) aviso(err.message, 'error'); }); });
          li.appendChild(c);
        }
        lista.appendChild(li);
      });
      $('cerrar-otras').hidden = r.sesiones.length < 2;
    }).catch(fallo);
  }
  $('cerrar-otras').addEventListener('click', function () {
    A.post('sesiones/cerrar-otras').then(cargarSesiones).catch(fallo);
  });

  $('form-borrar').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = this;
    ocupado(f, true);
    A.post('cuenta/borrar', { clave: $('borrar-clave').value }).then(function () {
      location.replace('index.html');
    }).catch(function (err) { if (!fallo(err)) mensaje('borrar-mensaje', err.message); }).then(function () { ocupado(f, false); });
  });

  $('salir').addEventListener('click', function () {
    A.post('salir').catch(function () { /* igual sale */ }).then(function () { location.replace('cuenta.html'); });
  });

  // ---------- Inicio ----------
  function pintarUsuario() {
    var primer = String(usuario.nombre || '').split(' ')[0];
    $('hola').textContent = 'Hola, ' + primer;
    $('correo-usuario').textContent = usuario.correo;
    $('ir-panel').hidden = usuario.rol === 'cliente';
    if (usuario.rol === 'equipo') $('ir-panel').textContent = 'Panel del equipo';
    pintarAlerta();
  }

  A.sesion().then(function (r) {
    if (!r.sesion) { A.pedirSesion('mi-cuenta.html' + location.hash); return; }
    usuario = r.usuario;
    pintarUsuario();
    llenarPerfil(usuario);
    pintarDirecciones();
    pintarDosPasos();
    try {
      var m = sessionStorage.getItem('ep3d_aviso');
      if (m) { aviso(m, 'error'); sessionStorage.removeItem('ep3d_aviso'); }
    } catch (x) { /* nada */ }
    if (usuario.rol !== 'cliente' && !usuario.dosPasos && !usuario.sinDosPasos) {
      aviso((usuario.rol === 'admin' ? 'Eres administrador' : 'Ya haces parte del equipo') + ': activa la verificación en dos pasos para poder usar el panel.', 'error');
      if (!location.hash) location.hash = '#seguridad';
    }
    verSeccion();
    $('contenido').setAttribute('aria-busy', 'false');
    // Cotizó sin cuenta y la acaba de crear: el pedido se agrega solo
    var suelto = null; try { suelto = sessionStorage.getItem('ep3d_vincular'); sessionStorage.removeItem('ep3d_vincular'); } catch (x) { /* nada */ }
    var antes = suelto && P.normalizar(suelto) ? A.post('pedidos/vincular', { codigo: suelto }).catch(function () { /* se agrega a mano */ }) : Promise.resolve();
    return antes.then(function () { return Promise.all([cargarPedidos(), cargarSesiones()]); });
  }).catch(fallo);
})();
