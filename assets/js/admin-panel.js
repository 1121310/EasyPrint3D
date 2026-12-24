/* EasyPrint3D — panel de administración. Cada pedido muestra su siguiente paso en un botón.
   Solo funciona con sesión de administrador y dos pasos; el servidor lo vuelve a comprobar en cada petición. */
(function () {
  'use strict';
  var A = window.EP3DApi, el = window.EPel, P = window.EPPedido;
  function $(id) { return document.getElementById(id); }
  if (!A || !$('lista-pedidos')) return;

  var ETAPAS = {
    recibido: { nombre: 'Por revisar', ayuda: 'Abre el archivo del correo y confírmale el precio al cliente.', boton: 'Ya pagó', sigue: 'confirmado' },
    confirmado: { nombre: 'Por imprimir', ayuda: 'Ya pagaron y esperan turno en la máquina.', boton: 'Empezar a imprimir', sigue: 'impresion' },
    impresion: { nombre: 'Imprimiendo', ayuda: 'Están en la máquina.', boton: 'Ya se imprimió', sigue: 'calidad' },
    calidad: { nombre: 'Por despachar', ayuda: 'Quita soportes, mide la pieza y envíala.', boton: 'Despachar', sigue: 'enviado' },
    enviado: { nombre: 'En camino', ayuda: 'Ya salieron hacia el cliente.', boton: 'Ya le llegó', sigue: 'entregado' },
    entregado: { nombre: 'Entregados', ayuda: '' },
    cancelado: { nombre: 'Cancelados', ayuda: '' }
  };
  var VISTAS = [
    { id: 'hacer', nombre: 'Por hacer', etapas: ['recibido', 'confirmado', 'impresion', 'calidad'] },
    { id: 'camino', nombre: 'En camino', etapas: ['enviado'] },
    { id: 'listos', nombre: 'Terminados', etapas: ['entregado', 'cancelado'] }
  ];
  var ACTIVIDAD = { registro: 'creó su cuenta', entrar: 'entró', entrar_fallo: 'escribió mal la contraseña', dos_pasos_fallo: 'escribió mal el código del celular',
    entrar_con_respaldo: 'entró con un código de respaldo', clave_cambiada: 'cambió su contraseña', dos_pasos_activado: 'activó la verificación en dos pasos',
    dos_pasos_desactivado: 'desactivó la verificación en dos pasos', cuenta_borrada: 'borró su cuenta', pedido_vinculado: 'agregó el pedido',
    admin_pedido: 'actualizó el pedido', admin_bloqueo: 'bloqueó una cuenta', admin_desbloqueo: 'desbloqueó una cuenta', admin_restablecer: 'generó un código de contraseña',
    clave_restablecida: 'puso una contraseña nueva', admin_creado_en_la_pi: 'quedó como administrador (desde la Raspberry)', clave_admin_en_la_pi: 'cambió su contraseña (desde la Raspberry)',
    dos_pasos_quitado_en_la_pi: 'quitó la verificación en dos pasos (desde la Raspberry)',
    admin_pedido_eliminado: 'eliminó el pedido', admin_pedido_restaurado: 'restauró el pedido', admin_ajustes: 'cambió los intentos de contraseña', aviso_intentos: 'recibió un aviso por contraseñas erradas',
    equipo_agregado: 'sumó al equipo a', equipo_permisos: 'cambió los permisos de', equipo_quitado: 'quitó del equipo a' };
  var TZ = 'America/Bogota';
  var fechaCorta = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'long', timeZone: TZ });
  var fechaDia = new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ });
  var hora = new Intl.DateTimeFormat('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
  var claveDia = new Intl.DateTimeFormat('en-CA', { timeZone: TZ });
  var pedidos = [], vista = 'hacer', yo = null, pendiente = null, conocidos = null, estrenar = true, movido = '', nEliminados = 0;

  function dias(iso) { return Math.round((Date.parse(claveDia.format(new Date())) - Date.parse(claveDia.format(new Date(iso)))) / 86400000); }
  function hace(iso) { var d = dias(iso); return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : 'hace ' + d + ' días'; }
  function nombre(p) { return p.cliente ? p.cliente.nombre : 'Cliente sin cuenta'; }
  function aviso(texto, tipo) { var a = $('aviso'); a.textContent = texto || ''; a.setAttribute('data-tipo', tipo || 'ok'); a.hidden = !texto; }
  function fallo(err) {
    if (err.datos && err.datos.sinSesion) { A.pedirSesion('admin/panel.html'); return; }
    if (err.datos && err.datos.necesitaDosPasos) { location.replace('../mi-cuenta.html#seguridad'); return; }
    if (err.status === 403 && !(err.datos && err.datos.sinPermiso)) { location.replace('../mi-cuenta.html'); return; }
    aviso(err.message, 'error');
  }

  // ---------- Estado del taller, como los mensajes de arranque de Linux ----------
  var senal = { males: [], integridad: true, tarde: 0, hacer: 0 };
  function torre() {
    var rojo = senal.males.length || !senal.integridad, ambar = senal.tarde > 0;
    $('torre').setAttribute('data-estado', rojo ? 'rojo' : ambar ? 'ambar' : 'verde');
    $('torre-marca').textContent = rojo ? '[FALLA]' : ambar ? '[AVISO]' : '[  OK  ]';
    $('torre-titulo').textContent = rojo ? 'Requiere atención' : ambar ? 'Hay pedidos atrasados' : 'Taller en marcha';
    $('torre-texto').textContent = !senal.integridad ? 'Alguien alteró el registro' : senal.males.length ? senal.males[0] : ambar ? senal.tarde + ' sin respuesta' : senal.hacer ? senal.hacer + ' por atender' : 'Nada pendiente';
  }
  var quieto = matchMedia('(prefers-reduced-motion: reduce)').matches, estaciones = null;
  function linea(cuenta) {
    if (!estaciones) estaciones = ['recibido', 'confirmado', 'impresion', 'calidad', 'enviado'].map(function (e) {
      var li = el('li'), b = el('button', { type: 'button' }), n = el('strong', null, '0');
      b.appendChild(n); b.appendChild(el('span', null, ETAPAS[e].nombre));
      b.addEventListener('click', function () {
        vista = e === 'enviado' ? 'camino' : 'hacer'; $('filtro-texto').value = ''; estrenar = true; pintar();
        var g = document.getElementById('grupo-' + e);
        if (g) g.scrollIntoView({ block: 'start', behavior: quieto ? 'auto' : 'smooth' });
      });
      li.appendChild(b); $('linea').appendChild(li);
      return { e: e, b: b, n: n };
    });
    estaciones.forEach(function (x) {
      var n = cuenta[x.e] || 0, cambio = x.n.textContent !== String(n);
      x.n.textContent = n; x.b.setAttribute('data-llena', String(n > 0)); x.b.setAttribute('aria-label', ETAPAS[x.e].nombre + ': ' + n);
      if (cambio) { x.n.classList.remove('cambio'); void x.n.offsetWidth; x.n.classList.add('cambio'); }
    });
  }
  // Hora de Bogotá
  (function () {
    var f = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZone: TZ });
    function poner() { $('reloj').textContent = claveDia.format(new Date()) + ' ' + f.format(new Date()); }
    poner(); setInterval(function () { if (!document.hidden) poner(); }, 1000);
  })();

  // ---------- Pestañas ----------
  var tabs = ['pedidos', 'mensajes', 'estadisticas', 'clientes', 'equipo', 'auditoria', 'servidor'];
  var PERMISO = { pedidos: 'pedidos', estadisticas: 'visitas', clientes: 'clientes', auditoria: 'actividad', servidor: 'servidor' };
  function dueno() { return yo && yo.rol === 'admin'; }
  function puede(p) { return dueno() || (yo && (yo.permisos || []).indexOf(p) >= 0); }
  function permitida(t) { return t === 'mensajes' || (t === 'equipo' ? dueno() : puede(PERMISO[t])); }
  function pestana(id) {
    if (!permitida(id)) return;
    tabs.forEach(function (t) {
      $('vista-' + t).hidden = t !== id;
      $('tab-' + t).setAttribute('aria-selected', String(t === id));
      $('tab-' + t).tabIndex = t === id ? 0 : -1;
    });
    scrollTo(0, 0);
    if (id === 'estadisticas') cargarEstadisticas();
    if (id === 'clientes') cargarClientes();
    if (id === 'auditoria') { cargarActividad(); if (dueno()) cargarAjustes(); }
    if (id === 'mensajes') abrirMensajes();
    if (id === 'equipo') cargarEquipo();
    if (id === 'servidor') cargarServidor();
  }
  tabs.forEach(function (t) { $('tab-' + t).addEventListener('click', function () { aviso(''); pestana(t); }); });
  $('pestanas').addEventListener('keydown', function (e) {
    var d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    var i = tabs.findIndex(function (t) { return $('tab-' + t).getAttribute('aria-selected') === 'true'; });
    do i = (i + d + tabs.length) % tabs.length; while (!permitida(tabs[i]));
    var n = tabs[i];
    aviso(''); pestana(n); $('tab-' + n).focus();
  });

  // ---------- Pedidos ----------
  function fila(p) {
    var e = ETAPAS[p.estado], n = P.ESTADOS.indexOf(p.estado);
    var li = el('li', { 'class': 'fila' + (p.codigo === movido ? ' fila--sellada' : ''), 'data-codigo': p.codigo });
    li.appendChild(window.EPCapas(n + 1, P.ESTADOS.length));
    var abrir = el('button', { type: 'button', 'class': 'fila__abrir' });
    abrir.appendChild(el('strong', null, nombre(p)));
    if (p.resumen) abrir.appendChild(el('span', { 'class': 'fila__que' }, p.resumen));
    abrir.appendChild(el('span', { 'class': 'fila__codigo' }, p.codigo + (p.guia ? ', guía ' + p.guia : '')));
    abrir.addEventListener('click', function () { editar(p); });
    li.appendChild(abrir);
    var tarde = p.estado === 'recibido' && dias(p.creado) > 1;
    li.appendChild(el('span', { 'class': 'fila__tiempo', 'data-tarde': String(tarde) }, (tarde ? 'Sin respuesta, llegó ' : 'Llegó ') + hace(p.creado)));
    if (e.sigue) {
      var b = el('button', { type: 'button', 'class': 'boton boton--peq fila__siguiente' }, e.boton);
      b.addEventListener('click', function () { if (e.sigue === 'enviado') editar(p, 'enviado'); else avanzar(p, e.sigue); });
      li.appendChild(b);
    }
    return li;
  }
  function pintar() {
    var cuenta = {};
    pedidos.forEach(function (p) { cuenta[p.estado] = (cuenta[p.estado] || 0) + 1; });
    var total = function (v) { return v.etapas.reduce(function (s, e) { return s + (cuenta[e] || 0); }, 0); };
    var porHacer = total(VISTAS[0]);
    senal.hacer = porHacer; senal.tarde = pedidos.filter(function (p) { return p.estado === 'recibido' && dias(p.creado) > 1; }).length;
    linea(cuenta); torre();
    $('ind-pendientes').textContent = porHacer; $('ind-pendientes').hidden = !porHacer;
    document.title = (porHacer ? '(' + porHacer + ') ' : '') + 'Panel | EasyPrint 3D';
    $('pendientes').textContent = porHacer ? 'Tienes ' + porHacer + (porHacer === 1 ? ' pedido por atender' : ' pedidos por atender') : pedidos.length ? 'Todo está al día' : 'Aquí llegan tus pedidos';

    var q = $('filtro-texto').value.trim().toLowerCase();
    var caja = $('vistas');
    caja.textContent = '';
    VISTAS.forEach(function (v) {
      var b = el('button', { type: 'button', 'aria-pressed': String(!q && vista === v.id), 'data-vista': v.id }, v.nombre);
      b.appendChild(el('span', null, String(total(v))));
      b.addEventListener('click', function () { vista = v.id; $('filtro-texto').value = ''; estrenar = true; pintar(); });
      caja.appendChild(b);
    });

    var lista = $('lista-pedidos'), hay = 0;
    lista.textContent = '';
    lista.classList.toggle('estreno', estrenar); // las fichas caen solo al cambiar de vista, no en cada refresco
    if (estrenar) { estrenar = false; setTimeout(function () { lista.classList.remove('estreno'); }, 1200); }
    $('caja-eliminados').hidden = !nEliminados || !puede('eliminar'); $('ver-eliminados').textContent = 'Ver eliminados (' + nEliminados + ')';
    var n = 0, etapas = q ? Object.keys(ETAPAS) : VISTAS.filter(function (v) { return v.id === vista; })[0].etapas;
    etapas.forEach(function (e) {
      var deEtapa = pedidos.filter(function (p) {
        return p.estado === e && (!q || [p.codigo, p.guia, p.resumen, nombre(p), p.cliente && p.cliente.correo].join(' ').toLowerCase().indexOf(q) >= 0);
      });
      if (!deEtapa.length) return;
      if (ETAPAS[e].sigue) deEtapa.reverse(); // lo que lleva más tiempo esperando va primero
      hay += deEtapa.length;
      var g = el('section', { 'class': 'grupo', id: 'grupo-' + e });
      var h = el('h2', null, ETAPAS[e].nombre);
      h.appendChild(el('span', null, String(deEtapa.length)));
      g.appendChild(h);
      if (ETAPAS[e].ayuda) g.appendChild(el('p', { 'class': 'grupo__ayuda' }, ETAPAS[e].ayuda));
      var ul = el('ul');
      deEtapa.forEach(function (p) { var li = fila(p); li.style.setProperty('--i', n++); ul.appendChild(li); });
      g.appendChild(ul);
      lista.appendChild(g);
    });
    $('pedidos-vacio').hidden = hay > 0;
    $('vacio-titulo').textContent = q ? 'No encontré nada con "' + q + '"' : vista === 'hacer' ? 'Nada pendiente' : 'Nada por aquí todavía';
    $('vacio-texto').textContent = q ? 'Prueba con el nombre, el código o la guía.' : vista === 'hacer' ? 'Los pedidos de clientes con cuenta aparecen solos. Los demás te llegan al correo: agrégalos con el código del asunto.' : '';
  }
  function cargarPedidos() {
    return A.get('admin/pedidos').then(function (r) {
      if (pendiente) return; // no pisar un cambio que se puede deshacer
      if (!$('pedido-estado').options.length) r.estados.forEach(function (e) { $('pedido-estado').appendChild(el('option', { value: e }, { entregado: 'Entregado', cancelado: 'Cancelado' }[e] || ETAPAS[e].nombre)); });
      var nuevos = conocidos ? r.pedidos.filter(function (p) { return !conocidos[p.codigo]; }) : [];
      conocidos = {};
      r.pedidos.forEach(function (p) { conocidos[p.codigo] = true; });
      pedidos = r.pedidos; nEliminados = r.eliminados || 0;
      pintar();
      if (nuevos.length) aviso(nuevos.length === 1 ? 'Llegó un pedido nuevo de ' + nombre(nuevos[0]) + '.' : 'Llegaron ' + nuevos.length + ' pedidos nuevos.');
    });
  }
  function cargarResumen() {
    return A.get('admin/resumen').then(function (r) { $('ind-integridad').hidden = r.auditoria.ok; senal.integridad = r.auditoria.ok; torre(); });
  }
  $('filtro-texto').addEventListener('input', pintar);

  // Avanzar de etapa: se ve de inmediato y se guarda a los 6 segundos, por si fue un error
  function confirmar(alSalir) {
    if (!pendiente) return Promise.resolve();
    var c = pendiente;
    pendiente = null;
    clearTimeout(c.reloj);
    $('deshacer').hidden = true;
    return A.post('admin/pedido', { codigo: c.p.codigo, estado: c.a }, { keepalive: !!alSalir }).catch(function (err) {
      c.p.estado = c.de; pintar(); fallo(err);
    });
  }
  function avanzar(p, a) {
    confirmar();
    aviso('');
    pendiente = { p: p, de: p.estado, a: a, reloj: setTimeout(confirmar, 6000) };
    p.estado = a; movido = p.codigo;
    pintar();
    movido = '';
    $('deshacer-texto').textContent = nombre(p) + ' pasó a "' + (a === 'entregado' ? 'Entregado' : ETAPAS[a].nombre) + '"';
    $('deshacer').hidden = false;
  }
  $('deshacer-boton').addEventListener('click', function () {
    if (!pendiente) return;
    clearTimeout(pendiente.reloj);
    pendiente.p.estado = pendiente.de;
    pendiente = null;
    $('deshacer').hidden = true;
    pintar();
  });
  window.addEventListener('pagehide', function () { confirmar(true); });

  // ---------- Eliminar y restaurar ----------
  var papelera = $('papelera');
  $('eliminar-boton').addEventListener('click', function () {
    var b = this, codigo = $('pedido-codigo').value, motivo = $('eliminar-motivo').value.trim();
    if (motivo.length < 3) { $('pedido-mensaje').textContent = 'Escribe por qué lo eliminas.'; $('eliminar-motivo').focus(); return; }
    b.disabled = true;
    A.post('admin/pedido/eliminar', { codigo: codigo, motivo: motivo }).then(function () {
      ficha.close();
      aviso('Pedido ' + codigo + ' eliminado. Quedó registrado y el cliente ya no lo ve.');
      return cargarPedidos();
    }).catch(function (err) { if (err.status === 401) return fallo(err); $('pedido-mensaje').textContent = err.status === 404 && !err.datos.error ? 'Falta actualizar el programa de cuentas.' : err.message; }).then(function () { b.disabled = false; });
  });
  $('ver-eliminados').addEventListener('click', function () {
    A.get('admin/eliminados').then(function (r) {
      var ul = $('lista-eliminados'); ul.textContent = '';
      r.pedidos.forEach(function (p) {
        var li = el('li'), b = el('button', { type: 'button', 'class': 'boton boton--borde boton--peq' }, 'Restaurar');
        li.appendChild(el('span', { 'class': 'sello', 'aria-hidden': 'true' }, 'Eliminado'));
        li.appendChild(el('strong', null, nombre(p)));
        if (p.resumen) li.appendChild(el('span', null, p.resumen));
        li.appendChild(el('span', { 'class': 'fila__codigo' }, p.codigo + ', iba en "' + ({ entregado: 'Entregado', cancelado: 'Cancelado' }[p.estado] || ETAPAS[p.estado].nombre) + '"'));
        li.appendChild(el('p', null, 'Motivo: ' + p.eliminado.motivo));
        li.appendChild(el('p', null, p.eliminado.por + ', ' + fechaCorta.format(new Date(p.eliminado.fecha)) + ' a las ' + hora.format(new Date(p.eliminado.fecha))));
        b.addEventListener('click', function () {
          b.disabled = true;
          A.post('admin/pedido/restaurar', { codigo: p.codigo }).then(function () { papelera.close(); aviso('Pedido ' + p.codigo + ' restaurado. El cliente lo vuelve a ver.'); if (conocidos) conocidos[p.codigo] = true; return cargarPedidos(); }).catch(fallo);
        });
        li.appendChild(b); ul.appendChild(li);
      });
      papelera.showModal();
    }).catch(fallo);
  });
  $('papelera-cerrar').addEventListener('click', function () { papelera.close(); });
  papelera.addEventListener('click', function (e) { if (e.target === papelera) papelera.close(); });

  // ---------- Ficha ----------
  var ficha = $('ficha');
  function editar(p, estado) {
    confirmar();
    $('form-pedido').reset();
    $('pedido-mensaje').textContent = '';
    $('editor-titulo').textContent = p ? nombre(p) : 'Pedido nuevo';
    $('editor-bajada').textContent = p ? 'Llegó el ' + fechaCorta.format(new Date(p.creado)) : 'Para cotizaciones que te llegaron al correo.';
    $('pedido-codigo').value = p ? p.codigo : '';
    $('pedido-codigo').readOnly = !!p;
    $('codigo-ayuda').hidden = !!p;
    $('pedido-estado').value = estado || (p ? p.estado : 'recibido');
    if (p) {
      $('pedido-transportadora').value = p.transportadora || '';
      $('pedido-guia').value = p.guia || '';
      $('pedido-correo').value = p.cliente ? p.cliente.correo : '';
      $('pedido-resumen').value = p.resumen || '';
      $('pedido-nota').value = p.nota || '';
    }
    var c = p && p.cliente, d = c && c.direccion;
    $('eliminar').hidden = !p || !puede('eliminar'); $('eliminar').open = false;
    $('despacho').hidden = !d;
    $('despacho-copiar').textContent = 'Copiar';
    if (d) $('despacho-texto').textContent = [c.nombre, c.telefono, d.direccion, d.indicaciones, (d.departamento === 'Bogotá D.C.' ? [d.departamento] : [d.ciudad, d.departamento]).filter(Boolean).join(', ')].filter(Boolean).join('\n');
    ficha.showModal();
    $(estado === 'enviado' ? 'pedido-transportadora' : p ? 'pedido-estado' : 'pedido-codigo').focus();
  }
  $('pedido-nuevo').addEventListener('click', function () { editar(null); });
  $('despacho-copiar').addEventListener('click', function () {
    var b = this;
    if (navigator.clipboard) navigator.clipboard.writeText($('despacho-texto').textContent).then(function () { b.textContent = 'Copiado'; });
  });
  $('ficha-cerrar').addEventListener('click', function () { ficha.close(); });
  ficha.addEventListener('click', function (e) { if (e.target === ficha) ficha.close(); });
  $('form-pedido').addEventListener('submit', function (e) {
    e.preventDefault();
    var b = this.querySelector('button[type="submit"]');
    var datos = { codigo: $('pedido-codigo').value, estado: $('pedido-estado').value, transportadora: $('pedido-transportadora').value,
      guia: $('pedido-guia').value, resumen: $('pedido-resumen').value, nota: $('pedido-nota').value };
    if ($('pedido-correo').value.trim()) datos.correoCliente = $('pedido-correo').value.trim();
    b.disabled = true;
    A.post('admin/pedido', datos).then(function (r) {
      ficha.close();
      if (conocidos) conocidos[r.pedido.codigo] = true;
      aviso('Guardado. El cliente ya lo puede ver.');
      return cargarPedidos();
    }).catch(function (err) {
      if (err.status === 401) return fallo(err);
      $('pedido-mensaje').textContent = err.message;
    }).then(function () { b.disabled = false; });
  });

  // ---------- Visitas ----------
  function cargarEstadisticas() { return A.get('admin/estadisticas?dias=' + encodeURIComponent($('periodo').value)).then(window.EPGraficas.pintar).catch(fallo); }
  $('periodo').addEventListener('change', cargarEstadisticas);

  // ---------- Clientes ----------
  function cargarClientes() {
    return A.get('admin/usuarios').then(function (r) {
      var lista = $('lista-clientes'), clientes = r.usuarios.filter(function (u) { return u.rol === 'cliente'; });
      $('clientes-titulo').textContent = !clientes.length ? 'Aún no hay clientes con cuenta' : clientes.length === 1 ? '1 cliente con cuenta' : clientes.length + ' clientes con cuenta';
      lista.textContent = '';
      clientes.forEach(function (u) {
        var li = el('li', { 'class': 'persona', 'data-bloqueado': String(u.bloqueado) }), quien = el('div');
        quien.appendChild(el('strong', null, u.nombre));
        quien.appendChild(el('span', null, u.correo));
        li.appendChild(quien);
        var datos = el('p');
        datos.appendChild(el('b', null, u.pedidos === 1 ? '1 pedido' : u.pedidos + ' pedidos'));
        datos.appendChild(document.createElement('br'));
        datos.appendChild(document.createTextNode(u.bloqueado ? 'Cuenta bloqueada' : u.ultimoAcceso ? 'Entró ' + hace(u.ultimoAcceso) : 'No ha entrado'));
        li.appendChild(datos);
        var acc = el('div', { 'class': 'persona__acciones' });
        var rest = el('button', { type: 'button', 'class': 'boton boton--borde boton--peq' }, 'Olvidó su contraseña');
        rest.addEventListener('click', function () {
          A.post('admin/usuario/restablecer', { id: u.id }).then(function (x) {
            $('restablecer-para').textContent = u.nombre + ' (' + u.correo + ')';
            $('restablecer-codigo').textContent = x.codigo;
            $('restablecer-copiar').textContent = 'Copiar código';
            $('caja-restablecer').hidden = false;
            scrollTo(0, 0);
          }).catch(fallo);
        });
        var bloq = el('button', { type: 'button', 'class': 'enlace-boton' }, u.bloqueado ? 'Desbloquear' : 'Bloquear');
        bloq.addEventListener('click', function () { A.post('admin/usuario/bloquear', { id: u.id, bloqueado: !u.bloqueado }).then(cargarClientes).catch(fallo); });
        acc.appendChild(rest); acc.appendChild(bloq);
        if (puede('claves')) li.appendChild(acc);
        lista.appendChild(li);
      });
    }).catch(fallo);
  }
  $('restablecer-copiar').addEventListener('click', function () {
    var b = this;
    if (navigator.clipboard) navigator.clipboard.writeText($('restablecer-codigo').textContent).then(function () { b.textContent = 'Copiado'; });
  });

  // ---------- Mensajes internos ----------
  var canal = 'todos', hilo = [], hayMas = false, canales = [];
  function cargarBuzon() {
    return A.get('equipo/buzon').then(function (r) {
      canales = r.conversaciones;
      var nuevos = canales.reduce(function (s, c) { return s + c.nuevos; }, 0);
      $('ind-mensajes').textContent = nuevos; $('ind-mensajes').hidden = !nuevos;
      $('mensajes-bajada').textContent = !r.integro ? 'Atención: alguien alteró el archivo de mensajes. Los anteriores al daño siguen bien.' : canales.length < 2 ? 'Aún no hay nadie más en el equipo. Dale acceso a alguien en Equipo.' : '';
      var ul = $('canales'); ul.textContent = '';
      canales.forEach(function (c) {
        var li = el('li'), b = el('button', { type: 'button', 'aria-current': String(c.id === canal) });
        b.appendChild(el('strong', null, (c.id === 'todos' ? '#' : '@') + c.nombre + (c.salio ? ' (ya no está)' : '')));
        b.appendChild(el('span', null, c.ultimo ? c.ultimo.nombre.split(' ')[0] + ': ' + c.ultimo.texto : 'Sin mensajes'));
        if (c.nuevos) b.appendChild(el('em', null, String(c.nuevos)));
        b.addEventListener('click', function () { canal = c.id; hilo = []; $('mensaje-error').textContent = ''; abrirMensajes(); });
        li.appendChild(b); ul.appendChild(li);
      });
    }).catch(function (err) { if (err.status !== 404) return fallo(err); $('tab-mensajes').hidden = true; });
  }
  function pintarHilo(abajo) {
    var caja = $('hilo-mensajes'), c = canales.filter(function (x) { return x.id === canal; })[0], dia = '';
    var pegado = abajo || caja.scrollHeight - caja.scrollTop - caja.clientHeight < 60;
    $('charla-titulo').textContent = c ? (canal === 'todos' ? '#' : '@') + c.nombre : '';
    $('form-mensaje').hidden = !!(c && c.salio);
    caja.textContent = '';
    if (hayMas) { var m = el('button', { type: 'button', 'class': 'enlace-boton' }, 'Ver anteriores'); m.addEventListener('click', function () { traer(hilo[0].n); }); caja.appendChild(m); }
    if (!hilo.length) caja.appendChild(el('p', { 'class': 'charla__nada' }, 'Aquí no hay mensajes todavía.'));
    hilo.forEach(function (x) {
      var f = new Date(x.fecha), k = claveDia.format(f), p = el('p', { 'data-mio': String(x.mio) });
      if (k !== dia) { dia = k; caja.appendChild(el('p', { 'class': 'charla__dia' }, dias(x.fecha) === 0 ? 'Hoy' : dias(x.fecha) === 1 ? 'Ayer' : fechaDia.format(f))); }
      p.appendChild(el('time', null, hora.format(f))); p.appendChild(el('b', null, '<' + x.nombre.split(' ')[0] + '>'));
      var t = el('span'); // los códigos de pedido se pueden tocar
      x.texto.split(/(\bEP-[A-Z0-9]{5}-[A-Z0-9]{5}\b)/).forEach(function (parte, i) {
        var ped = i % 2 && pedidos.filter(function (q) { return q.codigo === parte; })[0];
        if (!ped) { t.appendChild(document.createTextNode(parte)); return; }
        var b = el('button', { type: 'button', 'class': 'enlace-boton' }, parte); b.addEventListener('click', function () { editar(ped); }); t.appendChild(b);
      });
      p.appendChild(t); caja.appendChild(p);
    });
    if (pegado) caja.scrollTop = caja.scrollHeight;
  }
  function traer(antes) {
    var de = canal;
    return A.get('equipo/mensajes?con=' + encodeURIComponent(de) + (antes ? '&antes=' + antes : '')).then(function (r) {
      if (de !== canal) return;
      if (antes) { hilo = r.mensajes.concat(hilo); hayMas = r.hayMas; pintarHilo(); return; }
      var ult = hilo.length ? hilo[hilo.length - 1].n : 0, nuevos = r.mensajes.filter(function (m) { return m.n > ult; });
      if (!hilo.length) { hilo = r.mensajes; hayMas = r.hayMas; pintarHilo(true); }
      else if (nuevos.length) { hilo = hilo.concat(nuevos); pintarHilo(); }
      if (r.mensajes.length && nuevos.length) return A.post('equipo/leido', { con: de, n: r.mensajes[r.mensajes.length - 1].n }).then(cargarBuzon);
    }).catch(fallo);
  }
  function abrirMensajes() { return cargarBuzon().then(function () { hilo = []; pintarHilo(true); return traer(); }); }
  function refrescarHilo() { return traer().then(cargarBuzon); }
  $('form-mensaje').addEventListener('submit', function (e) {
    e.preventDefault();
    var i = $('mensaje-texto'), b = this.querySelector('button'), t = i.value.trim();
    if (!t || b.disabled) return;
    b.disabled = true; $('mensaje-error').textContent = '';
    A.post('equipo/mensaje', { con: canal, texto: t }).then(function () { i.value = ''; return traer(); })
      .catch(function (err) { if (err.status === 401) return fallo(err); $('mensaje-error').textContent = err.message; }).then(function () { b.disabled = false; i.focus(); });
  });
  $('mensaje-texto').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('form-mensaje').requestSubmit(); } });

  // ---------- Equipo ----------
  var TEXTOS = { pedidos: ['Pedidos', 'ver los pedidos, moverlos de etapa y ver a dónde se envían'], eliminar: ['Eliminar pedidos', 'quitarlos de la lista y restaurarlos'], clientes: ['Clientes', 'ver nombres, correos y cuántos pedidos tienen'],
    claves: ['Contraseñas', 'dar códigos para cambiarlas y bloquear cuentas. Nadie puede verlas'], visitas: ['Visitas', 'ver las estadísticas de la página'], actividad: ['Actividad', 'ver quién hizo qué'], servidor: ['Servidor', 'ver cómo está la Raspberry, sin cambiar nada'] };
  Object.keys(TEXTOS).forEach(function (k) {
    var l = el('label'), i = el('input', { type: 'checkbox', value: k }), t = el('span');
    t.appendChild(el('strong', null, TEXTOS[k][0])); t.appendChild(document.createTextNode(': ' + TEXTOS[k][1] + '.'));
    if (k === 'pedidos') i.setAttribute('checked', '');
    l.appendChild(i); l.appendChild(t); $('equipo-permisos').appendChild(l);
    i.addEventListener('change', function () { // unos permisos necesitan otros
      var q = function (v) { return $('equipo-permisos').querySelector('[value="' + v + '"]'); };
      if (i.checked && k === 'eliminar') q('pedidos').checked = true; if (i.checked && k === 'claves') q('clientes').checked = true;
      if (!i.checked && k === 'pedidos') q('eliminar').checked = false; if (!i.checked && k === 'clientes') q('claves').checked = false;
    });
  });
  function formEquipo(p) {
    $('form-equipo').reset(); $('equipo-mensaje').textContent = '';
    $('equipo-form-titulo').textContent = p ? 'Permisos de ' + p.nombre : 'Dar acceso a alguien';
    $('equipo-correo').value = p ? p.correo : ''; $('equipo-correo').readOnly = !!p;
    $('equipo-guardar').textContent = p ? 'Guardar permisos' : 'Dar acceso'; $('equipo-cancelar').hidden = !p;
    if (p) Array.prototype.forEach.call($('equipo-permisos').querySelectorAll('input'), function (i) { i.checked = p.permisos.indexOf(i.value) >= 0; });
  }
  function cargarEquipo() {
    return A.get('admin/equipo').then(function (r) {
      $('equipo-titulo').textContent = !r.equipo.length ? 'Trabajas solo por ahora' : r.equipo.length === 1 ? '1 persona en tu equipo' : r.equipo.length + ' personas en tu equipo';
      var ul = $('lista-equipo'); ul.textContent = '';
      r.equipo.forEach(function (p) {
        var li = el('li', { 'class': 'grupo' }), h = el('h2', null, p.nombre), acc = el('div', { 'class': 'botones' });
        li.appendChild(h); li.appendChild(el('p', { 'class': 'grupo__ayuda' }, p.correo));
        li.appendChild(el('p', { 'class': 'equipo__estado', 'data-ok': String(p.dosPasos && !p.bloqueado) }, p.bloqueado ? '[BLOQUEADA] No puede entrar' : !p.dosPasos ? '[FALTA] Tiene que activar la verificación en dos pasos en su cuenta' : p.conectado ? '[EN LÍNEA]' : '[  OK  ] ' + (p.ultimoAcceso ? 'Entró ' + hace(p.ultimoAcceso) : 'No ha entrado')));
        li.appendChild(el('p', null, 'Puede: ' + (p.permisos.map(function (k) { return TEXTOS[k][0].toLowerCase(); }).join(', ') || 'solo mensajes') + '.'));
        [['Cambiar permisos', function () { formEquipo(p); $('form-equipo').scrollIntoView({ block: 'center', behavior: quieto ? 'auto' : 'smooth' }); $('equipo-clave').focus({ preventScroll: true }); }],
          ['Escribirle', function () { canal = p.id; pestana('mensajes'); }],
          ['Quitar del equipo', function (b) {
            if (!b.getAttribute('data-seguro')) { b.setAttribute('data-seguro', '1'); b.textContent = '¿Seguro? Toca otra vez'; setTimeout(function () { b.removeAttribute('data-seguro'); b.textContent = 'Quitar del equipo'; }, 4000); return; }
            A.post('admin/equipo/quitar', { id: p.id }).then(function () { aviso(p.nombre + ' ya no tiene acceso al panel. Su cuenta de cliente sigue igual.'); formEquipo(null); return cargarEquipo(); }).catch(fallo);
          }]].forEach(function (x) { var b = el('button', { type: 'button', 'class': 'boton boton--borde boton--peq' }, x[0]); b.addEventListener('click', function () { x[1](b); }); acc.appendChild(b); });
        li.appendChild(acc); ul.appendChild(li);
      });
    }).catch(fallo);
  }
  $('equipo-cancelar').addEventListener('click', function () { formEquipo(null); });
  $('form-equipo').addEventListener('submit', function (e) {
    e.preventDefault();
    var b = $('equipo-guardar'), permisos = Array.prototype.filter.call($('equipo-permisos').querySelectorAll('input'), function (i) { return i.checked; }).map(function (i) { return i.value; });
    b.disabled = true; $('equipo-mensaje').textContent = '';
    A.post('admin/equipo/guardar', { correo: $('equipo-correo').value, permisos: permisos, clave: $('equipo-clave').value }).then(function (r) {
      formEquipo(null);
      aviso(r.nuevo ? 'Listo. Pídele que entre a su cuenta y active la verificación en dos pasos: sin eso no abre el panel.' : 'Permisos guardados. Ya están funcionando.');
      scrollTo(0, 0);
      return cargarEquipo();
    }).catch(function (err) { if (err.datos && err.datos.sinSesion) return fallo(err); $('equipo-mensaje').textContent = err.message; $('equipo-clave').value = ''; }).then(function () { b.disabled = false; });
  });

  // ---------- Intentos de contraseña ----------
  var limitesAj = null;
  function cargarAjustes() {
    return A.get('admin/ajustes').then(function (r) {
      limitesAj = r.limites;
      Object.keys(r.ajustes).forEach(function (k) { $('aj-' + k).value = r.ajustes[k]; });
      $('ajustes-correo').textContent = r.correo ? 'El aviso le llega por correo, máximo uno al día.' : 'Por ahora el cliente ve el aviso al entrar a su cuenta. Cuando conectes el correo, también le llegará por ahí.';
      var ul = $('lista-avisos'); ul.textContent = '';
      r.avisos.slice(0, 5).forEach(function (a) {
        var li = el('li'), t = el('p');
        li.appendChild(el('time', null, fechaCorta.format(new Date(a.fecha))));
        t.appendChild(el('strong', null, a.correo)); t.appendChild(document.createTextNode(': ' + a.fallos + ' intentos seguidos'));
        li.appendChild(t); li.appendChild(el('span', null, a.enviado ? 'Correo enviado' : 'Correo en espera')); ul.appendChild(li);
      });
      $('form-ajustes').hidden = false;
    }).catch(function (err) { if (err.status === 404) $('form-ajustes').hidden = true; else fallo(err); });
  }
  Array.prototype.forEach.call(document.querySelectorAll('.perilla'), function (caja) {
    var k = caja.getAttribute('data-ajuste'), i = $('aj-' + k);
    caja.addEventListener('click', function (e) {
      var paso = Number(e.target.getAttribute && e.target.getAttribute('data-paso'));
      if (!paso || !limitesAj) return;
      i.value = Math.max(limitesAj[k].min, Math.min(limitesAj[k].max, (parseInt(i.value, 10) || 0) + paso));
      i.classList.remove('gira'); void i.offsetWidth; i.classList.add('gira');
      $('ajustes-mensaje').textContent = '';
    });
  });
  $('form-ajustes').addEventListener('submit', function (e) {
    e.preventDefault();
    var m = $('ajustes-mensaje'), datos = {};
    ['intentos', 'minutos', 'avisarDesde'].forEach(function (k) { datos[k] = parseInt($('aj-' + k).value, 10); });
    A.post('admin/ajustes', datos).then(function () { m.setAttribute('data-tipo', 'ok'); m.textContent = 'Guardado. Ya está funcionando.'; cargarActividad(); })
      .catch(function (err) { if (err.status === 401) return fallo(err); m.setAttribute('data-tipo', 'error'); m.textContent = err.message; });
  });

  // ---------- Actividad ----------
  function cargarActividad() {
    return A.get('admin/auditoria').then(function (r) {
      var malos = r.eventos.filter(function (e) { return /_fallo$/.test(e.evento) && Date.now() - Date.parse(e.fecha) < 86400000; }).length;
      $('actividad-titulo').textContent = !r.integridad.ok ? 'Alguien alteró el registro' : malos ? malos + (malos === 1 ? ' intento fallido' : ' intentos fallidos') + ' en las últimas 24 horas' : 'Sin nada raro';
      $('auditoria-integridad').textContent = !r.integridad.ok ? 'La cadena se rompe en el evento ' + r.integridad.rota + '. Cambia tus contraseñas y revisa la Raspberry.'
        : malos ? 'Uno o dos suelen ser errores al escribir. Si son muchos con el mismo correo, avísale a esa persona.' : 'Nadie ha fallado la contraseña en las últimas 24 horas y el registro está completo.';
      var lista = $('lista-auditoria'), ultimo = '', ul;
      lista.textContent = '';
      r.eventos.forEach(function (e) {
        var f = new Date(e.fecha), k = claveDia.format(f), d = dias(e.fecha);
        if (k !== ultimo) {
          ultimo = k;
          var g = el('section', { 'class': 'grupo' });
          g.appendChild(el('h2', null, d === 0 ? 'Hoy' : d === 1 ? 'Ayer' : fechaDia.format(f)));
          ul = el('ul', { 'class': 'actividad' });
          g.appendChild(ul);
          lista.appendChild(g);
        }
        var li = el('li', { 'data-malo': String(/_fallo$/.test(e.evento)) }), t = el('p');
        li.appendChild(el('time', null, hora.format(f)));
        t.appendChild(el('strong', null, e.quien && e.quien.length > 1 ? e.quien : 'Alguien'));
        t.appendChild(document.createTextNode(' ' + (ACTIVIDAD[e.evento] || e.evento) + (e.pedido ? ' ' + e.pedido : '') + (e.aQuien ? ' ' + (/^admin_/.test(e.evento) ? '(' + e.aQuien + ')' : e.aQuien) : '') + (e.evento === 'admin_pedido' && ETAPAS[e.estado] ? ' a "' + (e.estado === 'entregado' ? 'Entregado' : ETAPAS[e.estado].nombre) + '"' : '')));
        li.appendChild(t);
        li.appendChild(el('span', null, e.ip ? 'Red ' + e.ip : ''));
        ul.appendChild(li);
      });
    }).catch(fallo);
  }

  // ---------- Servidor ----------
  var decimal = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 1 });
  function peso(b) { var u = ['B', 'KB', 'MB', 'GB'], i = 0; while (b >= 1000 && i < 3) { b /= 1000; i++; } return decimal.format(b) + ' ' + u[i]; }
  function lapso(ms) { var h = ms / 3600000; return h < 1 ? Math.max(1, Math.round(h * 60)) + ' min' : h < 48 ? Math.round(h) + ' h' : Math.round(h / 24) + ' días'; }
  function alcance(d) { return d === null || d > 3650 ? 'más de 10 años' : d > 730 ? 'unos ' + Math.floor(d / 365) + ' años' : d > 60 ? 'unos ' + Math.floor(d / 30) + ' meses' : 'unos ' + d + ' días'; }
  // Barras como las de htop: [||||||      ] 43 %
  var barras = {};
  function medidor(f) {
    var m = barras[f[0]];
    if (!m) {
      m = barras[f[0]] = { caja: el('div', { 'class': 'medidor' }), nivel: el('i'), valor: el('strong'), texto: el('p') };
      var b = el('span', { 'class': 'medidor__barra', 'aria-hidden': 'true' });
      b.appendChild(m.nivel);
      [el('h2', null, f[0]), b, m.valor, m.texto].forEach(function (n) { m.caja.appendChild(n); });
      $('medidores').appendChild(m.caja);
    }
    m.caja.setAttribute('data-mal', String(!!f[3]));
    m.valor.textContent = f[1].replace(' en uso', ''); m.texto.textContent = f[2];
    requestAnimationFrame(function () { m.nivel.style.width = Math.max(0, Math.min(1, f[4])) * 100 + '%'; });
  }
  function cargarServidor() {
    return A.get('admin/servidor').then(function (r) {
      $('servidor-cuerpo').hidden = false;
      var us = r.unidades || [], lleno = 1 - r.disco.libre / r.disco.total, poco = r.disco.libre < 2e9 || lleno > 0.9, e = r.estimacion, mem = 1 - r.memoria.libre / r.memoria.total;
      $('espacio-libre').textContent = peso(r.disco.libre);
      $('espacio-total').textContent = 'libres de ' + peso(r.disco.total);
      $('espacio-usado').style.width = (lleno * 100) + '%';
      $('espacio-barra').setAttribute('data-mal', String(poco));
      $('espacio-estimacion').textContent = !e.listo ? 'Estoy midiendo cuánto crece. En ' + e.faltan + (e.faltan === 1 ? ' día' : ' días') + ' te digo para cuánto alcanza.'
        : 'Al ritmo de ahora alcanza para ' + alcance(e.dias) + (e.porDia > 100000 ? '. Crece ' + peso(e.porDia) + ' al día.' : '. Casi no crece.');
      var filas = [
        ['Tus datos', peso(r.datos), r.clientes + ' cuentas y ' + r.pedidos + ' pedidos, con sus copias diarias.'],
        ['Memoria', Math.round(mem * 100) + ' % en uso', mem > 0.9 ? 'Está casi llena. Reinicia la Raspberry si la página va lenta.' : 'Tiene ' + peso(r.memoria.libre) + ' disponibles.', mem > 0.9, mem],
        ['Procesador', Math.round(r.carga * 100) + ' % en uso', r.carga > 0.9 ? 'Muy ocupado ahora mismo. Suele ser el antivirus o una actualización.' : 'Trabaja tranquilo.', false, r.carga],
        r.temperatura !== null && ['Temperatura', decimal.format(r.temperatura) + ' °C', r.temperatura >= 75 ? 'Muy caliente. Ponla en un lugar ventilado o con disipador.' : r.temperatura >= 65 ? 'Tibia, pero normal si está trabajando.' : 'Normal.', r.temperatura >= 75, (r.temperatura - 20) / 80],
        r.corriente && ['Corriente', { bien: 'Estable', hubo: 'Tuvo bajones', baja: 'Muy baja' }[r.corriente], r.corriente === 'bien' ? 'El cargador da suficiente energía.' : 'Usa un cargador de 5 V y 2,5 A. Los bajones pueden dañar la microSD.', r.corriente !== 'bien'],
        ['Encendida', 'Hace ' + lapso(Date.now() - r.encendida), 'Se reinicia sola de madrugada cuando instala parches de seguridad.'],
        r.pagina.fecha && ['Página', 'Versión ' + r.pagina.version, 'Publicada hace ' + lapso(Date.now() - r.pagina.fecha) + '.'],
        r.antivirus && ['Antivirus', Date.now() - r.antivirus > 7 * 864e5 ? 'Desactualizado' : 'Al día', 'Se actualizó hace ' + lapso(Date.now() - r.antivirus) + '.', Date.now() - r.antivirus > 7 * 864e5],
        r.copia && ['Última copia', 'Hace ' + lapso(Date.now() - r.copia), us.some(function (u) { return u.copia; }) ? 'En la microSD, y también en tus discos USB.' : 'Está en la misma microSD: conecta un disco USB para tener otra.'],
        r.modelo && ['Equipo', r.modelo.replace(/ Model| Rev.*$/g, ''), r.sistema || '']
      ].filter(Boolean);
      // Discos USB, como los muestra df
      us.forEach(function (u) {
        var viejo = !u.copia || Date.now() - u.copia > 864e5, usado = u.conectada ? 1 - u.disco.libre / u.disco.total : 0;
        filas.push(['Disco ' + u.nombre, u.conectada ? peso(u.disco.libre) + ' libres' : 'Desconectado',
          !u.conectada ? 'Conéctalo: se vuelve a usar solo en menos de una hora.' : !u.copia ? 'Todavía no tiene copias.' : 'Copia hace ' + lapso(Date.now() - u.copia) + '. Guarda ' + u.copias + (u.copias === 1 ? ' día' : ' días') + ' de copias y ' + u.archivos + (u.archivos === 1 ? ' archivo 3D.' : ' archivos 3D.'),
          !u.conectada || viejo || usado > 0.92, usado]);
      });
      if (r.unidades && !us.length) filas.push(['Disco USB', 'Sin conectar', 'Conecta un SSD y en la Raspberry escribe: sudo bash ~/EasyPrint3D/servidor/disco.sh ver']);
      filas.filter(function (f) { return f[4] !== undefined; }).forEach(medidor);
      var lista = $('salud'), males = poco ? ['Queda poco espacio'] : [];
      lista.textContent = '';
      filas.forEach(function (f) {
        var li = el('li', { 'data-mal': String(!!f[3]) });
        li.appendChild(el('span', null, f[0])); li.appendChild(el('strong', null, f[1])); li.appendChild(el('p', null, f[2]));
        if (f[3]) males.push(f[0] + ': ' + f[1].toLowerCase());
        if (f[4] === undefined) lista.appendChild(li);
      });
      senal.males = males; torre();
      $('ind-servidor').hidden = !males.length;
      $('servidor-titulo').textContent = males.length ? 'La Raspberry necesita atención' : 'La Raspberry está bien';
      $('servidor-bajada').textContent = males.length ? males.join('. ') + '.' : r.temperatura === null ? 'Tiene espacio y memoria de sobra.' : 'Tiene espacio, memoria y buena temperatura.';
    }).catch(function (err) {
      if (err.status !== 404) return fallo(err);
      $('servidor-cuerpo').hidden = true;
      $('servidor-titulo').textContent = 'Falta actualizar el programa de cuentas';
      $('servidor-bajada').textContent = 'En la Raspberry escribe: cd ~/EasyPrint3D && git pull origin main && sudo bash servidor/instalar.sh --solo-app';
    });
  }

  $('salir').addEventListener('click', function () {
    confirmar().then(function () { return A.post('salir'); }).catch(function () { /* igual sale */ }).then(function () { location.replace('../cuenta.html'); });
  });

  // ---------- Inicio ----------
  A.sesion().then(function (r) {
    if (!r.sesion) { A.pedirSesion('admin/panel.html'); return; }
    yo = r.usuario;
    if (yo.rol !== 'admin' && yo.rol !== 'equipo') { location.replace('../mi-cuenta.html'); return; }
    if (!yo.dosPasos) { location.replace('../mi-cuenta.html#seguridad'); return; }
    var h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: TZ }).format(new Date()));
    $('saludo').textContent = (h < 5 ? 'Buenas noches' : h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches') + ', ' + yo.nombre.split(' ')[0];
    $('quien-soy').textContent = yo.nombre.split(' ')[0].toLowerCase().normalize('NFD').replace(/[^a-z]/g, '') || 'easyprint';
    tabs.forEach(function (t) { $('tab-' + t).hidden = !permitida(t); });
    if (!dueno()) $('form-ajustes').hidden = true;
    if (!puede('pedidos')) pestana('mensajes');
    return Promise.all([cargarResumen(), puede('pedidos') && cargarPedidos(), cargarBuzon()]).then(function () { $('contenido').setAttribute('aria-busy', 'false'); return puede('servidor') && cargarServidor(); });
  }).catch(fallo);

  // Busca pedidos nuevos cada minuto, solo mientras estés usando el panel: si lo dejas quieto,
  // la sesión de administrador se cierra sola a los 15 minutos.
  var uso = Date.now();
  ['pointerdown', 'pointermove', 'keydown', 'scroll'].forEach(function (n) { window.addEventListener(n, function () { uso = Date.now(); }, { passive: true }); });
  setInterval(function () { if (!document.hidden && yo && !$('vista-servidor').hidden && Date.now() - uso < 5 * 60000) cargarServidor(); }, 10000);
  setInterval(function () { if (!document.hidden && yo && !ficha.open && !papelera.open && Date.now() - uso < 5 * 60000) (puede('pedidos') ? cargarPedidos() : Promise.resolve()).then(cargarResumen).catch(fallo); }, 60000);
  setInterval(function () { if (!document.hidden && yo && Date.now() - uso < 5 * 60000) { if (!$('vista-mensajes').hidden) refrescarHilo(); else cargarBuzon(); } }, 8000);
})();
