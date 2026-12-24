/* EasyPrint3D — panel de administración (pedidos, clientes y auditoría). Solo funciona con sesión de
   administrador y verificación en dos pasos; el servidor lo vuelve a comprobar en cada petición. */
(function () {
  'use strict';
  var A = window.EP3DApi, el = window.EPel, P = window.EPPedido;
  function $(id) { return document.getElementById(id); }
  if (!A || !$('tabla-pedidos')) return;

  var NOMBRES = { recibido: 'Por revisar', confirmado: 'Pago confirmado', impresion: 'Imprimiendo', calidad: 'Control de calidad',
    enviado: 'Enviado', entregado: 'Entregado', cancelado: 'Cancelado' };
  var EVENTOS = { registro: 'Creó su cuenta', entrar: 'Entró', entrar_fallo: 'Contraseña errada', dos_pasos_fallo: 'Código de dos pasos errado',
    entrar_con_respaldo: 'Entró con código de respaldo', clave_cambiada: 'Cambió su contraseña', dos_pasos_activado: 'Activó dos pasos',
    dos_pasos_desactivado: 'Desactivó dos pasos', cuenta_borrada: 'Borró su cuenta', pedido_vinculado: 'Agregó un pedido',
    admin_pedido: 'Actualizó un pedido', admin_bloqueo: 'Bloqueó una cuenta', admin_desbloqueo: 'Desbloqueó una cuenta',
    admin_restablecer: 'Generó código de clave', clave_restablecida: 'Restableció su contraseña', admin_creado_en_la_pi: 'Admin creado en la Pi',
    clave_admin_en_la_pi: 'Clave de admin cambiada en la Pi', dos_pasos_quitado_en_la_pi: 'Dos pasos quitado en la Pi' };
  var fechaCorta = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short' });
  var fechaHora = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  var pedidos = [], estados = [], yo = null;

  function aviso(texto, tipo) { var a = $('aviso'); a.textContent = texto || ''; a.setAttribute('data-tipo', tipo || 'ok'); a.hidden = !texto; }
  function fallo(err) {
    if (err.datos && err.datos.sinSesion) { A.pedirSesion('admin/panel.html'); return; }
    if (err.datos && err.datos.necesitaDosPasos) { location.replace('../mi-cuenta.html#seguridad'); return; }
    if (err.status === 403) { location.replace('../mi-cuenta.html'); return; }
    aviso(err.message, 'error');
  }

  // En el celular cada fila se muestra como ficha: cada dato lleva su nombre
  function etiquetar(tr, nombres) { nombres.forEach(function (n, i) { tr.children[i].setAttribute('data-etiqueta', n); }); }

  // ---------- Pestañas ----------
  var tabs = ['pedidos', 'estadisticas', 'clientes', 'auditoria'];
  function pestana(id) {
    tabs.forEach(function (t) {
      $('vista-' + t).hidden = t !== id;
      $('tab-' + t).setAttribute('aria-selected', String(t === id));
      $('tab-' + t).tabIndex = t === id ? 0 : -1;
    });
    if (id === 'estadisticas') cargarEstadisticas();
    if (id === 'clientes') cargarClientes();
    if (id === 'auditoria') cargarAuditoria();
  }
  tabs.forEach(function (t) { $('tab-' + t).addEventListener('click', function () { pestana(t); }); });
  $('pestanas').addEventListener('keydown', function (e) {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].indexOf(e.key) < 0) return;
    e.preventDefault();
    var i = tabs.findIndex(function (t) { return $('tab-' + t).getAttribute('aria-selected') === 'true'; });
    var n = tabs[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : tabs.length - 1)) % tabs.length];
    pestana(n); $('tab-' + n).focus();
  });

  // ---------- Resumen ----------
  function cargarResumen() {
    return A.get('admin/resumen').then(function (r) {
      $('ind-pedidos').textContent = r.pedidos || '';
      $('ind-usuarios').textContent = r.usuarios || '';
      $('ind-integridad').textContent = r.auditoria.ok ? '' : 'Alterada';
      $('ind-integridad').setAttribute('data-tipo', r.auditoria.ok ? 'ok' : 'error');
      pintarEtapas(r.porEstado, r.pedidos);
    });
  }

  // ---------- Pedidos ----------
  var filtro = '', abierto = '';
  function contar(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }
  function pintarEtapas(por, total) {
    var frases = [];
    if (por.recibido) frases.push(contar(por.recibido, 'pedido por revisar', 'pedidos por revisar'));
    if (por.confirmado) frases.push(contar(por.confirmado, 'por imprimir', 'por imprimir'));
    if (por.calidad) frases.push(contar(por.calidad, 'por despachar', 'por despachar'));
    $('pendientes').textContent = frases.length
      ? 'Tienes ' + (frases.length > 1 ? frases.slice(0, -1).join(', ') + ' y ' + frases[frases.length - 1] : frases[0])
      : total ? 'Estás al día: nada por revisar ni despachar' : 'Aquí van a llegar tus pedidos';
    var caja = $('etapas');
    caja.textContent = '';
    [''].concat(Object.keys(NOMBRES)).forEach(function (e) {
      var n = e ? por[e] || 0 : total;
      var b = el('button', { type: 'button', 'aria-pressed': String(filtro === e), 'data-vacio': String(!n) });
      b.appendChild(el('strong', null, String(n)));
      b.appendChild(document.createTextNode(e ? NOMBRES[e] : 'Todos'));
      b.addEventListener('click', function () {
        filtro = e;
        Array.prototype.forEach.call(caja.children, function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        pintarPedidos();
      });
      caja.appendChild(b);
    });
  }
  function etapa(e) {
    var s = el('span', { 'class': 'etapa' }), i = el('i', { 'aria-hidden': 'true' }), n = P.ESTADOS.indexOf(e);
    P.ESTADOS.forEach(function (x, k) { i.appendChild(el('b', k <= n ? { 'data-hecha': '' } : null)); });
    s.appendChild(i);
    s.appendChild(document.createTextNode(NOMBRES[e] || e));
    return s;
  }
  function pintarPedidos() {
    var q = $('filtro-texto').value.trim().toLowerCase();
    var est = filtro;
    var cuerpo = $('tabla-pedidos');
    cuerpo.textContent = '';
    var visibles = pedidos.filter(function (p) {
      var cliente = p.cliente ? (p.cliente.nombre + ' ' + p.cliente.correo).toLowerCase() : '';
      return (!est || p.estado === est) && (!q || p.codigo.toLowerCase().indexOf(q) >= 0 || cliente.indexOf(q) >= 0 || (p.guia || '').toLowerCase().indexOf(q) >= 0);
    });
    visibles.forEach(function (p) {
      var tr = el('tr', { tabindex: '0', 'data-codigo': p.codigo, 'aria-selected': String(p.codigo === abierto) });
      tr.appendChild(el('td', { 'class': 'mono' }, p.codigo));
      tr.appendChild(el('td', null, p.cliente ? p.cliente.nombre : 'Sin cuenta'));
      var td = el('td');
      td.appendChild(etapa(p.estado));
      tr.appendChild(td);
      tr.appendChild(el('td', null, p.creado ? fechaCorta.format(new Date(p.creado)) : ''));
      tr.appendChild(el('td', null, p.guia || 'Sin guía'));
      etiquetar(tr, ['Código', 'Cliente', 'Etapa', 'Llegó', 'Guía']);
      tr.addEventListener('click', function () { editar(p); });
      tr.addEventListener('keydown', function (e) { if (e.key === 'Enter') editar(p); });
      cuerpo.appendChild(tr);
    });
    $('pedidos-vacio').hidden = visibles.length > 0;
  }
  function cargarPedidos() {
    return A.get('admin/pedidos').then(function (r) {
      pedidos = r.pedidos;
      if (!estados.length) {
        estados = r.estados;
        estados.forEach(function (e) {
          $('pedido-estado').appendChild(el('option', { value: e }, NOMBRES[e] || e));
        });
      }
      pintarPedidos();
    });
  }
  $('filtro-texto').addEventListener('input', pintarPedidos);

  function editar(p) {
    abierto = p.codigo;
    document.querySelectorAll('#tabla-pedidos tr').forEach(function (t) { t.setAttribute('aria-selected', String(t.getAttribute('data-codigo') === abierto)); });
    $('editor-titulo').textContent = p.cliente ? 'Pedido de ' + p.cliente.nombre.split(' ')[0] : 'Pedido sin cuenta';
    $('pedido-codigo').value = p.codigo;
    $('pedido-estado').value = p.estado;
    $('pedido-transportadora').value = p.transportadora || '';
    $('pedido-guia').value = p.guia || '';
    $('pedido-correo').value = p.cliente ? p.cliente.correo : '';
    $('pedido-resumen').value = p.resumen || '';
    $('pedido-nota').value = p.nota || '';
    $('pedido-mensaje').textContent = '';
    $('pedido-estado').focus();
  }
  $('pedido-nuevo').addEventListener('click', function () {
    $('form-pedido').reset();
    $('editor-titulo').textContent = 'Nuevo pedido';
    $('pedido-codigo').value = P.generar();
    $('pedido-estado').value = 'recibido';
  });

  $('form-pedido').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = this, b = f.querySelector('button[type="submit"]');
    var datos = {
      codigo: $('pedido-codigo').value, estado: $('pedido-estado').value,
      transportadora: $('pedido-transportadora').value, guia: $('pedido-guia').value,
      resumen: $('pedido-resumen').value, nota: $('pedido-nota').value
    };
    if ($('pedido-correo').value.trim()) datos.correoCliente = $('pedido-correo').value.trim();
    b.disabled = true;
    A.post('admin/pedido', datos).then(function (r) {
      $('pedido-mensaje').setAttribute('data-tipo', 'ok');
      $('pedido-mensaje').textContent = 'Guardado. El cliente ya lo puede ver.';
      abierto = r.pedido.codigo;
      $('editor-titulo').textContent = r.pedido.cliente ? 'Pedido de ' + r.pedido.cliente.nombre.split(' ')[0] : 'Pedido sin cuenta';
      return Promise.all([cargarPedidos(), cargarResumen()]);
    }).catch(function (err) {
      if (err.status === 401) return fallo(err);
      $('pedido-mensaje').setAttribute('data-tipo', 'error');
      $('pedido-mensaje').textContent = err.message;
    }).then(function () { b.disabled = false; });
  });

  // ---------- Estadísticas ----------
  function cargarEstadisticas() {
    return A.get('admin/estadisticas?dias=' + encodeURIComponent($('periodo').value)).then(window.EPGraficas.pintar).catch(fallo);
  }
  $('periodo').addEventListener('change', cargarEstadisticas);

  // ---------- Clientes ----------
  function cargarClientes() {
    return A.get('admin/usuarios').then(function (r) {
      var cuerpo = $('tabla-clientes');
      cuerpo.textContent = '';
      r.usuarios.forEach(function (u) {
        var tr = el('tr', u.bloqueado ? { 'data-bloqueado': 'true' } : null);
        tr.appendChild(el('td', null, u.nombre + (u.rol === 'admin' ? ' (admin)' : '')));
        tr.appendChild(el('td', null, u.correo));
        tr.appendChild(el('td', null, String(u.pedidos)));
        tr.appendChild(el('td', null, u.dosPasos ? 'Sí' : 'No'));
        tr.appendChild(el('td', null, u.ultimoAcceso ? fechaHora.format(new Date(u.ultimoAcceso)) : 'Nunca'));
        var acc = el('td', { 'class': 'acciones-tabla' });
        if (u.rol !== 'admin') {
          var bloq = el('button', { type: 'button', 'class': 'enlace-boton' }, u.bloqueado ? 'Desbloquear' : 'Bloquear');
          bloq.addEventListener('click', function () {
            A.post('admin/usuario/bloquear', { id: u.id, bloqueado: !u.bloqueado }).then(cargarClientes).catch(fallo);
          });
          var rest = el('button', { type: 'button', 'class': 'enlace-boton' }, 'Código de nueva clave');
          rest.addEventListener('click', function () {
            A.post('admin/usuario/restablecer', { id: u.id }).then(function (x) {
              $('restablecer-para').textContent = u.correo;
              $('restablecer-codigo').textContent = x.codigo;
              $('caja-restablecer').hidden = false;
              $('caja-restablecer').scrollIntoView({ block: 'nearest' });
            }).catch(fallo);
          });
          acc.appendChild(bloq);
          acc.appendChild(rest);
        }
        tr.appendChild(acc);
        etiquetar(tr, ['Nombre', 'Correo', 'Pedidos', 'Dos pasos', 'Último acceso', 'Acciones']);
        cuerpo.appendChild(tr);
      });
    }).catch(fallo);
  }
  $('restablecer-copiar').addEventListener('click', function () {
    var b = this;
    if (navigator.clipboard) navigator.clipboard.writeText($('restablecer-codigo').textContent).then(function () { b.textContent = 'Copiado'; });
  });

  // ---------- Auditoría ----------
  function cargarAuditoria() {
    return A.get('admin/auditoria').then(function (r) {
      $('auditoria-integridad').textContent = r.integridad.ok
        ? 'Registro íntegro: ' + r.integridad.lineas + ' eventos encadenados, ninguno alterado.'
        : 'ALERTA: el registro fue alterado en el evento ' + r.integridad.rota + '. Revisa la Raspberry.';
      $('auditoria-integridad').setAttribute('data-tipo', r.integridad.ok ? 'ok' : 'error');
      var lista = $('lista-auditoria');
      lista.textContent = '';
      r.eventos.forEach(function (e) {
        var li = el('li', { 'data-evento': e.evento });
        li.appendChild(el('time', null, fechaHora.format(new Date(e.fecha))));
        li.appendChild(el('strong', null, EVENTOS[e.evento] || e.evento));
        li.appendChild(el('span', null, e.quien + (e.pedido ? ', ' + e.pedido : '') + (e.ip ? ', red ' + e.ip : '')));
        lista.appendChild(li);
      });
    }).catch(fallo);
  }

  $('salir').addEventListener('click', function () {
    A.post('salir').catch(function () { /* igual sale */ }).then(function () { location.replace('../cuenta.html'); });
  });

  // ---------- Inicio ----------
  A.sesion().then(function (r) {
    if (!r.sesion) { A.pedirSesion('admin/panel.html'); return; }
    yo = r.usuario;
    if (yo.rol !== 'admin') { location.replace('../mi-cuenta.html'); return; }
    if (!yo.dosPasos) { location.replace('../mi-cuenta.html#seguridad'); return; }
    return Promise.all([cargarResumen(), cargarPedidos()]).then(function () {
      $('contenido').setAttribute('aria-busy', 'false');
    });
  }).catch(fallo);
  // Las sesiones de administrador se cierran tras 15 minutos sin uso; se refresca mientras la página está abierta y visible
  setInterval(function () { if (!document.hidden && yo) cargarResumen().catch(fallo); }, 4 * 60 * 1000);
})();
