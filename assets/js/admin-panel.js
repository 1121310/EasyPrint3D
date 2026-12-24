/* EasyPrint3D — panel de administración. Cada pedido muestra su siguiente paso en un botón.
   Solo funciona con sesión de administrador y dos pasos; el servidor lo vuelve a comprobar en cada petición. */
(function () {
  'use strict';
  var A = window.EP3DApi, el = window.EPel, P = window.EPPedido;
  function $(id) { return document.getElementById(id); }
  if (!A || !$('lista-pedidos')) return;

  var ETAPAS = {
    recibido: { nombre: 'Por revisar', boton: 'Ya pagó', sigue: 'confirmado' },
    confirmado: { nombre: 'Por imprimir', boton: 'Empezar a imprimir', sigue: 'impresion' },
    impresion: { nombre: 'Imprimiendo', boton: 'Ya se imprimió', sigue: 'calidad' },
    calidad: { nombre: 'Por despachar', boton: 'Despachar', sigue: 'enviado' },
    enviado: { nombre: 'En camino', boton: 'Ya le llegó', sigue: 'entregado' },
    entregado: { nombre: 'Entregados' },
    cancelado: { nombre: 'Cancelados' }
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
    equipo_archivo_borrado: 'eliminó del chat un archivo que envió', equipo_agregado: 'sumó al equipo a', equipo_permisos: 'cambió los permisos de', equipo_quitado: 'quitó del equipo a', equipo_cargo: 'cambió el cargo de',
    admin_cotizacion: 'envió el precio del pedido', pago_avisado: 'dice que pagó el pedido', admin_pago_recibido: 'confirmó el pago del pedido', admin_pago_no_llego: 'avisó que no ha llegado el pago del pedido', cobro_cambiado: 'cambió el QR y la llave de Bre-B', cotizacion: 'envió la cotización', pruebas_creadas: 'creó las cuentas de prueba (desde la Raspberry)', pruebas_borradas: 'borró las cuentas de prueba (desde la Raspberry)' };
  var TZ = 'America/Bogota';
  var fechaCorta = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'long', timeZone: TZ });
  var fechaDia = new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ });
  var hora = new Intl.DateTimeFormat('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
  var fechaMini = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', timeZone: TZ });
  var claveDia = new Intl.DateTimeFormat('en-CA', { timeZone: TZ });
  var pedidos = [], vista = 'hacer', yo = null, pendiente = null, conocidos = null, estrenar = true, movido = '', nEliminados = 0, conPagos = false;

  function dias(iso) { return Math.round((Date.parse(claveDia.format(new Date())) - Date.parse(claveDia.format(new Date(iso)))) / 86400000); }
  function hace(iso) { var d = dias(iso); return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : 'hace ' + d + ' días'; }
  function nombre(p) { return p.cliente ? p.cliente.nombre : p.cotizacion ? p.cotizacion.nombre : 'Cliente sin cuenta'; }
  function aviso(texto, tipo) { var a = $('aviso'); a.textContent = texto || ''; a.setAttribute('data-tipo', tipo || 'ok'); a.hidden = !texto; }
  function fallo(err) {
    if (err.datos && err.datos.sinSesion) { A.pedirSesion('admin/panel.html'); return; }
    if (err.datos && err.datos.necesitaDosPasos) { location.replace('../mi-cuenta.html#seguridad'); return; }
    if (err.status === 403 && !(err.datos && err.datos.sinPermiso)) { location.replace('../mi-cuenta.html'); return; }
    aviso(err.message, 'error');
    if (err.datos && err.datos.huellaNueva) {
      var si = el('button', { type: 'button', 'class': 'boton' }, 'Coincide, confiar');
      si.addEventListener('click', function () { A.confiar(err.datos.huellaNueva); location.reload(); }); $('aviso').appendChild(document.createTextNode(' ')); $('aviso').appendChild(si);
    }
  }

  // ---------- Estado del taller, como los mensajes de arranque de Linux ----------
  var senal = { males: [], integridad: true, tarde: 0, hacer: 0 };
  function torre() {
    var rojo = senal.males.length || !senal.integridad, ambar = senal.tarde > 0;
    $('torre').setAttribute('data-estado', rojo ? 'rojo' : ambar ? 'ambar' : 'verde');
    $('torre-marca').textContent = rojo ? 'Falla' : ambar ? 'Aviso' : 'Todo bien';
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
  // El paisaje cambia con la hora
  paisaje(); setInterval(paisaje, 60000);

  // ---------- Pestañas ----------
  var tabs = ['pedidos', 'pagos', 'mensajes', 'estadisticas', 'clientes', 'equipo', 'auditoria', 'servidor'];
  var PERMISO = { pedidos: 'pedidos', pagos: 'pagos', estadisticas: 'visitas', clientes: 'clientes', auditoria: 'actividad', servidor: 'servidor' };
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
    if (id === 'pagos') cobros.cargar(true);
    if (id === 'equipo') cargarEquipo();
    if (id === 'servidor') cargarServidor();
  }
  tabs.forEach(function (t) { $('tab-' + t).addEventListener('click', function () { aviso(''); if (t === 'mensajes') $('charla').setAttribute('data-vista', 'lista'); pestana(t); }); });
  $('pestanas').addEventListener('keydown', function (e) {
    var d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    var i = tabs.findIndex(function (t) { return $('tab-' + t).getAttribute('aria-selected') === 'true'; });
    do i = (i + d + tabs.length) % tabs.length; while (!permitida(tabs[i]));
    var n = tabs[i];
    aviso(''); pestana(n); $('tab-' + n).focus();
  });

  var cobros = window.EPPagosPanel({ puedeQr: function () { return puede('cobro'); }, hace: hace, fallo: fallo, aviso: aviso, cambio: function () { return cargarPedidos(); }, contar: function (n) { $('ind-pagos').textContent = n; $('ind-pagos').hidden = !n; } });

  // ---------- Pedidos ----------
  // Atrasado: lleva más de un día esperándote a ti, no al cliente
  function atrasado1(p) { return p.estado === 'recibido' && (!p.pago ? dias(p.creado) > 1 : p.pago.estado === 'avisado' && dias(p.pago.avisado) > 1); }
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
    var tarde = atrasado1(p), g = p.estado === 'recibido' && p.pago;
    li.appendChild(el('span', { 'class': 'fila__tiempo', 'data-tarde': String(tarde) }, g ? (g.estado === 'avisado' ? 'Dice que pagó ' : 'Espera su pago de ') + window.EPPago.pesos(g.valor) : (tarde ? 'Sin respuesta, llegó ' : 'Llegó ') + hace(p.creado)));
    if (p.estado === 'recibido' && (g || (p.cliente && conPagos))) { // el pago se maneja en su pestaña
      if (puede('pagos') && (!g || g.estado === 'avisado')) { var ir = el('button', { type: 'button', 'class': 'boton boton--peq fila__siguiente' }, g ? 'Revisar pago' : 'Poner precio'); ir.addEventListener('click', function () { aviso(''); pestana('pagos'); }); li.appendChild(ir); }
    } else if (e.sigue && (p.estado !== 'recibido' || puede('pagos') || !conPagos)) {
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
    senal.hacer = porHacer; senal.tarde = pedidos.filter(atrasado1).length;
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
      var ul = el('ul');
      deEtapa.forEach(function (p) { var li = fila(p); li.style.setProperty('--i', n++); ul.appendChild(li); });
      g.appendChild(ul);
      lista.appendChild(g);
    });
    $('pedidos-vacio').hidden = hay > 0;
    $('vacio-titulo').textContent = q ? 'No encontré nada con "' + q + '"' : vista === 'hacer' ? 'Nada pendiente' : 'Nada por aquí todavía';
    $('vacio-texto').textContent = q ? 'Prueba con el nombre, el código o la guía.' : '';
  }
  function cargarPedidos() {
    return A.get('admin/pedidos').then(function (r) {
      if (pendiente) return; // no pisar un cambio que se puede deshacer
      if (!$('pedido-estado').options.length) r.estados.forEach(function (e) { $('pedido-estado').appendChild(el('option', { value: e }, { entregado: 'Entregado', cancelado: 'Cancelado' }[e] || ETAPAS[e].nombre)); });
      var nuevos = conocidos ? r.pedidos.filter(function (p) { return !conocidos[p.codigo]; }) : [];
      conocidos = {};
      r.pedidos.forEach(function (p) { conocidos[p.codigo] = true; });
      conPagos = !!r.pagos; pedidos = r.pedidos; nEliminados = r.eliminados || 0;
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
      aviso('Pedido ' + codigo + ' eliminado.');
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
          A.post('admin/pedido/restaurar', { codigo: p.codigo }).then(function () { papelera.close(); aviso('Pedido ' + p.codigo + ' restaurado.'); if (conocidos) conocidos[p.codigo] = true; return cargarPedidos(); }).catch(fallo);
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
    $('editor-bajada').textContent = p ? 'Llegó el ' + fechaCorta.format(new Date(p.creado)) : '';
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
    var z = p && p.cotizacion, c = p && (p.cliente || (z && { nombre: z.nombre, telefono: z.telefono })), d = c && c.direccion;
    if (z) { d = z.departamento === 'Recoger en Bogotá' ? null : { direccion: z.direccion, indicaciones: '', ciudad: z.ciudad, departamento: z.departamento }; c = { nombre: z.nombre, telefono: z.telefono }; } // manda la dirección que escribió en este pedido
    $('cotizado').hidden = !z;
    if (z) {
      $('cotizado-texto').textContent = z.detalle.split('\n').slice(1).join('\n'); $('cotizado-mensaje').textContent = z.mensaje || ''; $('cotizado-contacto').textContent = [z.telefono, z.email].join('\n');
      var bz = $('cotizado-bajar'); bz.disabled = !z.archivo; bz.textContent = z.archivo ? 'Descargar ' + z.archivo.nombre + ' (' + peso(z.archivo.tam) + ')' : z.falta ? 'Su archivo no alcanzó a subir' : 'No envió archivo';
      bz.onclick = function () { bz.disabled = true; bajarModelo(p.codigo, z.archivo).catch(function (e) { $('pedido-mensaje').textContent = e.message; }).then(function () { bz.disabled = false; }); };
    }
    $('eliminar').hidden = !p || !puede('eliminar'); $('eliminar').open = false;
    $('despacho').hidden = !d;
    $('despacho-copiar').textContent = 'Copiar';
    if (d) $('despacho-texto').textContent = [c.nombre, c.telefono, d.direccion, d.indicaciones, (d.departamento === 'Bogotá D.C.' ? [d.departamento] : [d.ciudad, d.departamento]).filter(Boolean).join(', ')].filter(Boolean).join('\n');
    ficha.showModal();
    $(estado === 'enviado' ? 'pedido-transportadora' : p ? 'pedido-estado' : 'pedido-codigo').focus();
    if (z && !estado) ficha.scrollTop = 0; // primero, lo que pidió
  }
  $('pedido-nuevo').addEventListener('click', function () { editar(null); });
  function bajarModelo(codigo, a) {
    var trozos = [];
    return (function sigue(n) { return A.get('admin/pedido/archivo?codigo=' + codigo + '&n=' + n).then(function (b) { trozos.push(new Blob([b])); if (n + 1 < a.partes) return sigue(n + 1); var u = URL.createObjectURL(new Blob(trozos, { type: 'application/octet-stream' })); guardarComo(u, codigo + '-' + a.nombre); setTimeout(function () { URL.revokeObjectURL(u); }, 60000); }); })(0);
  }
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
      aviso('Guardado.');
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
  var atrasado = 0, canal = 'todos', hilo = [], hayMas = false, canales = [], modo = 'chats';
  function cargarBuzon() {
    return A.get('equipo/buzon').then(function (r) {
      // La conversación con el mensaje más nuevo va de primera. Se usa el número de llegada: no falla aunque el reloj cambie
      canales = r.conversaciones.sort(function (a, b) { return (b.ultimo ? b.ultimo.n : 0) - (a.ultimo ? a.ultimo.n : 0); }); miId = r.yo || ''; gente = r.gente || {};
      var c0 = $('mi-cara'); c0.textContent = ''; c0.appendChild(cara(miId, yo.nombre)); $('mi-nombre').textContent = yo.nombre.split(' ')[0]; $('mi-cargo').textContent = cargo(miId);
      if (r.archivos) { espacio = r.archivos; $('charla-espacio').textContent = dueno() ? 'Archivos: ' + peso(espacio.usado) + ' de ' + peso(espacio.usado + espacio.cupo) : ''; }
      var nuevos = canales.reduce(function (s, c) { return s + c.nuevos; }, 0);
      $('ind-mensajes').textContent = nuevos; $('ind-mensajes').hidden = !nuevos;
      $('mensajes-bajada').textContent = !r.integro ? 'Atención: alguien alteró el archivo de mensajes. Los anteriores al daño siguen bien.' : '';
      pintarCanales();
    }).catch(function (err) { if (err.status !== 404 && err.status !== 426) return fallo(err); atrasado = err.status; $('charla').hidden = true; $('mensajes-bajada').textContent = atrasado === 426 ? 'Recarga la página para ver los mensajes.' : 'Falta actualizar la Raspberry: cd ~/EasyPrint3D && git pull origin main && sudo bash servidor/instalar.sh --solo-app'; });
  }
  function cargo(id) { return (gente[id] && gente[id].cargo) || ''; }
  function persona(c) { return c.cara || c.id; }
  function simple(t) { return t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  // Chats: lo hablado, con lo último que llegó de primero. Empresa: todas las personas con su cargo. Buscar mira en las dos
  function pintarCanales() {
    var ul = $('canales'), q = simple($('buscar-persona').value.trim()), foco = ul.contains(document.activeElement) && document.activeElement.getAttribute('data-id');
    var gentes = canales.filter(function (c) { return c.id !== 'todos' && !c.salio && !c.ajena; });
    ul.textContent = '';
    $('modo-chats').setAttribute('aria-pressed', String(!q && modo === 'chats')); $('modo-empresa').setAttribute('aria-pressed', String(!q && modo === 'empresa'));
    function titulo(t) { ul.appendChild(el('li', { 'class': 'charla__grupo' }, t)); }
    function fila(c, ficha) {
      var li = el('li'), b = el('button', { type: 'button', 'data-id': c.id, 'aria-current': String(c.id === canal) });
      b.appendChild(c.id === 'todos' || c.ajena ? el('span', { 'class': 'cara cara--todos', 'aria-hidden': 'true' }, c.ajena ? '2' : String(Object.keys(gente).length)) : cara(persona(c), c.nombre));
      b.appendChild(el('strong', null, c.nombre + (c.salio ? ' (ya no está)' : '')));
      b.appendChild(el('span', null, ficha ? cargo(persona(c)) || 'Sin cargo' : c.ultimo ? c.ultimo.nombre.split(' ')[0] + ': ' + c.ultimo.texto : 'Sin mensajes'));
      if (c.ultimo && !ficha) { var cu = new Date(c.ultimo.fecha), dd = dias(c.ultimo.fecha); b.appendChild(el('time', null, dd === 0 ? hora.format(cu) : dd === 1 ? 'Ayer' : fechaMini.format(cu))); }
      if (c.nuevos) b.appendChild(el('em', null, String(c.nuevos)));
      b.addEventListener('click', function () { abrirCanal(c.id); });
      li.appendChild(b); ul.appendChild(li);
      if (foco === c.id) b.focus({ preventScroll: true });
    }
    if (q) {
      canales.filter(function (c) { return simple(c.nombre + ' ' + cargo(persona(c))).indexOf(q) >= 0; }).forEach(function (c) { fila(c, gentes.indexOf(c) >= 0); });
      if (!ul.children.length) titulo('Nadie con ese nombre o cargo');
    } else if (modo === 'empresa') {
      var yoLi = el('li'), y = el('div'); y.appendChild(cara(miId, yo.nombre)); y.appendChild(el('strong', null, yo.nombre + ' (tú)')); y.appendChild(el('span', null, cargo(miId) || 'Sin cargo')); yoLi.appendChild(y);
      if (dueno()) ul.appendChild(yoLi);
      gentes.sort(function (a, b) { return (b.id === 'dueno') - (a.id === 'dueno') || a.nombre.localeCompare(b.nombre, 'es'); }).forEach(function (c) { fila(c, true); });
      if (!dueno()) ul.appendChild(yoLi);
    } else {
      canales.filter(function (c) { return !c.ajena && (c.ultimo || c.id === 'todos' || c.id === canal); }).forEach(function (c) { fila(c); });
      var ajenas = canales.filter(function (c) { return c.ajena; });
      if (ajenas.length) { titulo('Entre trabajadores'); ajenas.forEach(function (c) { fila(c); }); }
    }
  }
  function abrirCanal(id) { canal = id; hilo = []; $('mensaje-error').textContent = ''; $('buscar-persona').value = ''; modo = 'chats'; $('charla').setAttribute('data-vista', 'hilo'); return abrirMensajes(); }
  $('buscar-persona').addEventListener('input', pintarCanales);
  $('buscar-persona').addEventListener('keydown', function (e) { var b = $('canales').querySelector('button'); if (e.key === 'Enter' && this.value.trim() && b) { e.preventDefault(); b.click(); } });
  ['chats', 'empresa'].forEach(function (m) { $('modo-' + m).addEventListener('click', function () { modo = m; $('buscar-persona').value = ''; pintarCanales(); $('canales').scrollTop = 0; }); });
  // En el celular se ve la lista o la conversación, no las dos: mientras se ve la lista, nada queda como leído
  var chica = matchMedia('(max-width: 900px)');
  function enLista() { return chica.matches && $('charla').getAttribute('data-vista') !== 'hilo'; }
  $('charla-volver').addEventListener('click', function () { $('charla').setAttribute('data-vista', 'lista'); cargarBuzon(); });
  // Foto de la persona o sus iniciales, siempre del mismo color
  var miId = '', gente = {}, caras = {}, TONOS = ['#FFC21A', '#9ED8B4', '#A9CBFF', '#FFB8A3', '#DCC2FF', '#A5E0DD'];
  function cara(id, nombre) {
    var c = el('span', { 'class': 'cara', 'aria-hidden': 'true' }), p = nombre.split(' '), t = 0, i;
    if (gente[id] && gente[id].foto) { var im = el('img', { alt: '' }), v = id + gente[id].foto; c.appendChild(im); (caras[v] = caras[v] || A.get('equipo/foto?id=' + encodeURIComponent(id)).then(function (b) { return URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })); })).then(function (u) { im.src = u; }, function () { delete caras[v]; }); return c; }
    for (i = 0; i < nombre.length; i++) t = (t * 31 + nombre.charCodeAt(i)) % 997;
    c.style.background = TONOS[t % TONOS.length]; c.textContent = (p[0].charAt(0) + (p[1] ? p[1].charAt(0) : '')).toUpperCase(); return c;
  }
  function paisaje() { var d = new Date(), h = d.getHours() + d.getMinutes() / 60; var i = [[5, 'tatacoa'], [8, 'cerros'], [16, 'cocora'], [18.5, 'caribe'], [20, 'sierra'], [24, 'ciudad']].filter(function (p) { return h < p[0]; })[0][1]; $('charla-portada').setAttribute('data-imagen', i); $('panel-portada').setAttribute('data-imagen', i); }
  function pintarHilo(abajo) {
    var caja = $('hilo-mensajes'), c = canales.filter(function (x) { return x.id === canal; })[0], dia = '', antes = null;
    var pegado = abajo || caja.scrollHeight - caja.scrollTop - caja.clientHeight < 60;
    paisaje(); $('charla-titulo').textContent = c ? c.nombre : ''; $('charla-cargo').textContent = !c || c.id === 'todos' ? '' : c.ajena ? 'Solo lectura' : cargo(persona(c));
    var cs = $('charla-caras'); cs.textContent = '';
    if (canal === 'todos') Object.keys(gente).slice(0, 6).forEach(function (id) { cs.appendChild(cara(id, gente[id].nombre)); });
    else if (c) (c.personas || [{ id: persona(c), nombre: c.nombre }]).forEach(function (x) { cs.appendChild(cara(x.id, x.nombre)); });
    $('form-mensaje').hidden = !!(c && (c.salio || c.ajena));
    caja.textContent = '';
    if (hayMas) { var m = el('button', { type: 'button', 'class': 'enlace-boton charla__mas' }, 'Ver anteriores'); m.addEventListener('click', function () { traer(hilo[0].n); }); caja.appendChild(m); }
    if (!hilo.length) caja.appendChild(el('p', { 'class': 'charla__nada' }, 'Sin mensajes'));
    hilo.sort(function (a, b) { return a.n - b.n; }).forEach(function (x) {
      var f = new Date(x.fecha), k = claveDia.format(f), seguido;
      if (k !== dia) { dia = k; antes = null; caja.appendChild(el('p', { 'class': 'charla__dia' }, dias(x.fecha) === 0 ? 'Hoy' : dias(x.fecha) === 1 ? 'Ayer' : fechaDia.format(f))); }
      seguido = !!antes && antes.de === x.de && f - new Date(antes.fecha) < 5 * 60000; antes = x;
      var p = el('div', { 'class': 'msj', 'data-mio': String(x.mio), 'data-seguido': String(seguido) }), g = el('div', { 'class': 'msj__caja' });
      if (!x.mio) p.appendChild(seguido ? el('span', { 'class': 'cara cara--hueco' }) : cara(x.de, x.nombre));
      if (!x.mio && !seguido) { var de = el('b', null, x.nombre.split(' ')[0]); if (canal === 'todos' && cargo(x.de)) de.appendChild(el('span', null, cargo(x.de))); g.appendChild(de); }
      if (x.archivo) g.appendChild(pieza(x));
      if (x.texto) {
        var t = el('p'); // los códigos de pedido se pueden tocar
        x.texto.split(/(\bEP-[A-Z0-9]{5}-[A-Z0-9]{5}\b)/).forEach(function (parte, i) {
          var ped = i % 2 && pedidos.filter(function (q) { return q.codigo === parte; })[0];
          if (!ped) { t.appendChild(document.createTextNode(parte)); return; }
          var b = el('button', { type: 'button', 'class': 'enlace-boton' }, parte); b.addEventListener('click', function () { editar(ped); }); t.appendChild(b);
        });
        g.appendChild(t);
      }
      g.appendChild(el('time', null, hora.format(f))); p.appendChild(g); caja.appendChild(p);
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
  function abrirMensajes() { return cargarBuzon().then(function () { if (atrasado) return; hilo = []; pintarHilo(true); return enLista() ? null : traer(); }); }

  // Fotos y archivos
  var espacio = { max: 500 * 1048576, parte: 4 * 1048576 }, porEnviar = [], piezas = {}, cancelado = false;
  // Llega por partes cerradas y se abre aquí, en el navegador
  function bajar(a, tipo, avance) {
    var total = Math.ceil(a.tam / espacio.parte), trozos = [];
    return (function sigue(n, intento) {
      return A.get('equipo/archivo?id=' + encodeURIComponent(a.id) + '&n=' + n).then(function (b) {
        trozos.push(new Blob([b])); uso = Date.now(); if (avance) avance((n + 1) / total);
        return n + 1 < total ? sigue(n + 1, 0) : URL.createObjectURL(new Blob(trozos, { type: tipo || 'application/octet-stream' }));
      }, function (e) { if (intento < 3 && (e.sinServidor || e.status === 429)) return new Promise(function (ok) { setTimeout(ok, 1500 * (intento + 1)); }).then(function () { return sigue(n, intento + 1); }); throw e; });
    })(0, 0);
  }
  function guardarComo(url, nombre) { var l = el('a', { href: url, download: nombre }); document.body.appendChild(l); l.click(); l.remove(); }
  var asomo = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { asomo.unobserve(e.target); e.target.dispatchEvent(new Event('asomo')); } }); }, { rootMargin: '300px' });
  function pieza(x) {
    var a = x.archivo;
    if (a.borrado) return el('p', { 'class': 'pieza__fuera' }, a.nombre + ' (eliminado)');
    if (piezas[a.id]) return piezas[a.id]; // se reutiliza: así una foto no se descarga otra vez con cada mensaje nuevo
    var c = piezas[a.id] = el('div', { 'class': 'pieza' }), foto = a.tipo && a.tam < 15e6;
    if (foto) {
      var ver = el('button', { type: 'button', 'class': 'pieza__foto', 'aria-label': 'Ver ' + a.nombre }), im = el('img', { alt: '' });
      var estado = el('span', { 'class': 'pieza__estado' }, 'Abriendo…'); ver.appendChild(estado);
      var abrirla = function () { estado.hidden = false; estado.textContent = 'Abriendo…'; bajar(a, a.tipo).then(function (u) { im.src = u; im.alt = a.nombre; estado.hidden = true; }, function (e) { estado.textContent = e.message + ' Toca para intentar otra vez.'; }); };
      ver.addEventListener('asomo', abrirla); asomo.observe(ver);
      im.addEventListener('load', function () { var h = $('hilo-mensajes'); if (h.scrollHeight - h.scrollTop - h.clientHeight < im.offsetHeight + 90) h.scrollTop = h.scrollHeight; });
      ver.addEventListener('click', function () { if (!im.src) { if (estado.textContent !== 'Abriendo…') abrirla(); return; } $('visor-foto').src = im.src; $('visor-foto').alt = a.nombre; $('visor-bajar').href = im.src; $('visor-bajar').setAttribute('download', a.nombre); $('visor').showModal(); });
      ver.appendChild(im); c.appendChild(ver);
    } else {
      var en = el('button', { type: 'button', 'class': 'pieza__archivo' }), n = el('span'), pesa = el('small', null, peso(a.tam));
      en.addEventListener('click', function () {
        en.disabled = true;
        bajar(a, '', function (p) { pesa.textContent = Math.round(p * 100) + ' %'; }).then(function (u) { guardarComo(u, a.nombre); setTimeout(function () { URL.revokeObjectURL(u); }, 60000); }, fallo).then(function () { en.disabled = false; pesa.textContent = peso(a.tam); });
      });
      en.appendChild(el('b', { 'aria-hidden': 'true' }, ((a.nombre.match(/\.([A-Za-z0-9]{1,5})$/) || [])[1] || 'doc').toUpperCase()));
      n.appendChild(el('strong', null, a.nombre)); n.appendChild(pesa); en.appendChild(n); c.appendChild(en);
    }
    if (dueno()) {
      var q = el('button', { type: 'button', 'class': 'pieza__quitar' }, 'Eliminar');
      q.addEventListener('click', function () {
        if (q.textContent === 'Eliminar') { q.textContent = '¿Seguro?'; setTimeout(function () { q.textContent = 'Eliminar'; }, 4000); return; }
        A.post('equipo/archivo/borrar', { id: a.id }).then(function () { a.borrado = true; delete piezas[a.id]; pintarHilo(); return cargarBuzon(); }).catch(fallo);
      });
      c.appendChild(q);
    }
    return c;
  }
  $('ver-codigo').addEventListener('click', function () { this.textContent = this.textContent === 'Código de seguridad' && A.codigo() ? A.codigo() : 'Código de seguridad'; });
  $('visor-cerrar').addEventListener('click', function () { $('visor').close(); });
  $('visor').addEventListener('click', function (e) { if (e.target === this) this.close(); });

  // Foto de perfil: se recorta y reduce aquí mismo, así viaja liviana y sin los datos ocultos de la cámara
  $('cambiar-foto').addEventListener('click', function () { $('mi-foto').click(); });
  $('mi-foto').addEventListener('change', function () {
    var f = this.files[0]; this.value = ''; if (!f) return;
    createImageBitmap(f).then(function (b) {
      var l = Math.min(b.width, b.height), c = el('canvas', { width: 96, height: 96 }), q = 0.8, d;
      c.getContext('2d').drawImage(b, (b.width - l) / 2, (b.height - l) / 2, l, l, 0, 0, 96, 96);
      do { d = c.toDataURL('image/jpeg', q).split(',')[1]; q -= 0.12; } while (d.length > 7000 && q > 0.1);
      return A.post('equipo/foto', { foto: d }).then(cargarBuzon).then(function () { pintarHilo(); });
    }, function () { throw new Error('No pude leer esa foto. Prueba con otra.'); }).catch(function (e) { $('mensaje-error').textContent = e.message; });
  });
  function agregarArchivos(lista) {
    var e = '', pend = [];
    Array.prototype.forEach.call(lista, function (f) {
      // El iPhone guarda en HEIC, que casi ningún computador abre: si este equipo puede leerla, se convierte a JPG
      if (/hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name)) { pend.push(aJpg(f)); return; }
      if (f.size > espacio.max) e = f.name + ' pesa más de ' + Math.round(espacio.max / 1048576) + ' MB.'; else if (!f.size) e = f.name + ' está vacío.'; else if (porEnviar.length >= 10) e = 'Máximo 10 archivos a la vez.'; else porEnviar.push(f);
    });
    $('mensaje-error').textContent = e; pintarPorEnviar();
    if (pend.length) Promise.all(pend).then(function (fs) { fs.forEach(function (f) { if (porEnviar.length < 10 && f.size <= espacio.max) porEnviar.push(f); }); pintarPorEnviar(); });
  }
  function aJpg(f) {
    return createImageBitmap(f).then(function (b) {
      var c = el('canvas', { width: b.width, height: b.height }); c.getContext('2d').drawImage(b, 0, 0);
      return new Promise(function (ok, mal) { c.toBlob(function (j) { if (j) ok(new File([j], f.name.replace(/\.[^.]*$/, '') + '.jpg', { type: 'image/jpeg' })); else mal(); }, 'image/jpeg', 0.9); });
    }).catch(function () { return f; }); // si no se puede, va como archivo
  }
  function pintarPorEnviar(avance) {
    var ul = $('por-enviar'); ul.textContent = ''; ul.hidden = !porEnviar.length;
    porEnviar.forEach(function (f, i) {
      var li = el('li'), b = el('button', { type: 'button', 'class': 'enlace-boton' }, avance === undefined ? 'Quitar' : 'Cancelar');
      li.appendChild(el('span', null, f.name)); li.appendChild(el('small', null, i === 0 && avance !== undefined ? Math.round(avance * 100) + ' %' : peso(f.size)));
      if (avance === undefined || i === 0) li.appendChild(b);
      b.addEventListener('click', function () { if (avance === undefined) { porEnviar.splice(i, 1); pintarPorEnviar(); } else cancelado = true; });
      if (i === 0 && avance !== undefined) { var n = el('i'); n.style.width = avance * 100 + '%'; li.appendChild(n); }
      ul.appendChild(li);
    });
  }
  // Uno por uno y parte por parte; si se cae la conexión, cada parte se intenta cuatro veces
  function enviarArchivos(con, texto, campo) {
    var f = porEnviar[0]; cancelado = false; uso = Date.now();
    pintarPorEnviar(0);
    return A.post('equipo/archivo/iniciar', { con: con, nombre: f.name, tam: f.size, texto: texto }).then(function (r) {
      var total = Math.ceil(f.size / r.parte);
      function sigue(n, intento) {
        if (cancelado) return A.post('equipo/archivo/cancelar', { id: r.id }).then(function () { throw new Error('Envío cancelado.'); });
        uso = Date.now();
        return A.subir('equipo/archivo/parte?id=' + r.id + '&n=' + n, f.slice(n * r.parte, (n + 1) * r.parte)).then(function (x) {
          pintarPorEnviar((n + 1) / total); return x.listo ? x : sigue(n + 1, 0);
        }, function (err) {
          if (intento >= 3 || !(err.sinServidor || err.status === 429 || (err.datos && err.datos.reintentar))) throw err;
          return new Promise(function (ok) { setTimeout(ok, 1500 * (intento + 1)); }).then(function () { return sigue(n, intento + 1); });
        });
      }
      return sigue(0, 0);
    }).then(function () { porEnviar.shift(); campo.value = ''; pintarPorEnviar(); return porEnviar.length ? enviarArchivos(con, '', campo) : null; },
      function (err) { if (cancelado) porEnviar.shift(); pintarPorEnviar(); throw err; });
  }
  $('adjuntar').addEventListener('click', function () { $('mensaje-archivos').click(); });
  $('mensaje-archivos').addEventListener('change', function () { agregarArchivos(this.files); this.value = ''; });
  $('mensaje-texto').addEventListener('paste', function (e) { if (e.clipboardData && e.clipboardData.files.length) { e.preventDefault(); agregarArchivos(e.clipboardData.files); } });
  var zona = document.querySelector('.charla__caja');
  ['dragover', 'dragleave', 'drop'].forEach(function (t) { zona.addEventListener(t, function (e) {
    if (!e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') < 0) return;
    e.preventDefault(); zona.classList.toggle('charla__caja--suelta', t === 'dragover');
    if (t === 'drop' && !$('form-mensaje').hidden && !$('form-mensaje').querySelector('[type=submit]').disabled) agregarArchivos(e.dataTransfer.files);
  }); });

  function refrescarHilo() { if (atrasado) return Promise.resolve(); if (enLista()) return cargarBuzon(); return traer().then(cargarBuzon); }
  $('form-mensaje').addEventListener('submit', function (e) {
    e.preventDefault();
    var i = $('mensaje-texto'), b = this.querySelector('[type=submit]'), t = i.value.trim();
    if ((!t && !porEnviar.length) || b.disabled) return;
    b.disabled = true; $('mensaje-error').textContent = '';
    (porEnviar.length ? enviarArchivos(canal, t, i) : A.post('equipo/mensaje', { con: canal, texto: t }).then(function () { i.value = ''; })).then(function () { return traer(); })
      .catch(function (err) { if (err.status === 401) return fallo(err); $('mensaje-error').textContent = err.message; }).then(function () { b.disabled = false; i.focus(); });
  });
  $('mensaje-texto').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('form-mensaje').requestSubmit(); } });

  // ---------- Equipo ----------
  var TEXTOS = { pedidos: 'Pedidos', pagos: 'Precios y pagos', cobro: 'Cambiar el QR', eliminar: 'Eliminar pedidos', clientes: 'Clientes', claves: 'Contraseñas', visitas: 'Visitas', actividad: 'Actividad', servidor: 'Servidor' };
  Object.keys(TEXTOS).forEach(function (k) {
    var l = el('label'), i = el('input', { type: 'checkbox', value: k }), t = el('span');
    t.textContent = TEXTOS[k];
    if (k === 'pedidos') i.setAttribute('checked', '');
    l.appendChild(i); l.appendChild(t); $('equipo-permisos').appendChild(l);
    i.addEventListener('change', function () { // unos permisos necesitan otros
      var q = function (v) { return $('equipo-permisos').querySelector('[value="' + v + '"]'); };
      if (i.checked && k === 'cobro') q('pagos').checked = true; if (i.checked && /^(eliminar|pagos|cobro)$/.test(k)) q('pedidos').checked = true; if (i.checked && k === 'claves') q('clientes').checked = true;
      if (!i.checked && k === 'pedidos') { q('eliminar').checked = false; q('pagos').checked = false; q('cobro').checked = false; } if (!i.checked && k === 'pagos') q('cobro').checked = false; if (!i.checked && k === 'clientes') q('claves').checked = false;
    });
  });
  function formEquipo(p) {
    $('form-equipo').reset(); $('equipo-mensaje').textContent = '';
    $('equipo-form-titulo').textContent = p ? 'Permisos de ' + p.nombre : 'Dar acceso a alguien';
    $('equipo-correo').value = p ? p.correo : ''; $('equipo-correo').readOnly = !!p;
    $('equipo-guardar').textContent = p ? 'Guardar permisos' : 'Dar acceso'; $('equipo-cancelar').hidden = !p; $('equipo-campo-cargo').hidden = !!p; // el de quien ya está se cambia en su tarjeta
    $('equipo-sin-pasos').checked = !!(p && p.sinDosPasos);
    if (p) Array.prototype.forEach.call($('equipo-permisos').querySelectorAll('input'), function (i) { i.checked = p.permisos.indexOf(i.value) >= 0; });
  }
  // El cargo se guarda solo al salir del campo o con Enter
  function campoCargo(p) {
    var c = el('div', { 'class': 'campo equipo__cargo' }), i = el('input', { type: 'text', id: 'cargo-' + p.id, maxlength: '40', list: 'cargos', autocomplete: 'off', placeholder: 'Sin cargo' }), ok = el('span', { 'class': 'campo__pista', role: 'status' });
    i.value = p.cargo || '';
    i.addEventListener('change', function () {
      A.post('admin/equipo/cargo', { id: p.id, cargo: i.value }).then(function (r) { i.value = r.cargo; ok.textContent = 'Guardado'; setTimeout(function () { ok.textContent = ''; }, 2500); return cargarBuzon(); })
        .catch(function (err) { if (err.status === 401) return fallo(err); ok.textContent = err.status === 404 && !(err.datos && err.datos.error) ? 'Falta actualizar la Raspberry.' : err.message; });
    });
    i.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); i.blur(); } });
    c.appendChild(el('label', { 'for': 'cargo-' + p.id }, 'Cargo')); c.appendChild(i); c.appendChild(ok); return c;
  }
  function cargarEquipo() {
    return A.get('admin/equipo').then(function (r) {
      $('equipo-titulo').textContent = !r.equipo.length ? 'Trabajas solo por ahora' : r.equipo.length === 1 ? '1 persona en tu equipo' : r.equipo.length + ' personas en tu equipo';
      var ul = $('lista-equipo'); ul.textContent = '';
      if (r.dueno) { var mio = el('li', { 'class': 'grupo' }); mio.appendChild(el('h2', null, r.dueno.nombre + ' (tú)')); mio.appendChild(el('p', { 'class': 'grupo__ayuda' }, r.dueno.correo)); mio.appendChild(campoCargo(r.dueno)); ul.appendChild(mio); }
      r.equipo.forEach(function (p) {
        var li = el('li', { 'class': 'grupo' }), h = el('h2', null, p.nombre), acc = el('div', { 'class': 'botones' });
        li.appendChild(h); li.appendChild(el('p', { 'class': 'grupo__ayuda' }, p.correo));
        li.appendChild(el('p', { 'class': 'equipo__estado', 'data-ok': String(p.dosPasos && !p.bloqueado) }, p.bloqueado ? 'Bloqueada. No puede entrar' : !p.dosPasos && !p.sinDosPasos ? 'Falta activar la verificación en dos pasos' : p.conectado ? 'En línea' : (p.ultimoAcceso ? 'Entró ' + hace(p.ultimoAcceso) : 'No ha entrado')));
        li.appendChild(el('p', null, p.permisos.map(function (k) { return TEXTOS[k]; }).join(', ') || 'Solo mensajes'));
        if (p.sinDosPasos && !p.dosPasos) li.appendChild(el('p', { 'class': 'equipo__sin' }, 'Entra solo con la contraseña'));
        li.appendChild(campoCargo(p));
        [['Cambiar permisos', function () { formEquipo(p); $('form-equipo').scrollIntoView({ block: 'center', behavior: quieto ? 'auto' : 'smooth' }); $('equipo-clave').focus({ preventScroll: true }); }],
          ['Escribirle', function () { canal = p.id; $('charla').setAttribute('data-vista', 'hilo'); pestana('mensajes'); }],
          ['Quitar del equipo', function (b) {
            if (!b.getAttribute('data-seguro')) { b.setAttribute('data-seguro', '1'); b.textContent = '¿Seguro? Toca otra vez'; setTimeout(function () { b.removeAttribute('data-seguro'); b.textContent = 'Quitar del equipo'; }, 4000); return; }
            A.post('admin/equipo/quitar', { id: p.id }).then(function () { aviso(p.nombre + ' ya no tiene acceso.'); formEquipo(null); return cargarEquipo(); }).catch(fallo);
          }]].forEach(function (x) { var b = el('button', { type: 'button', 'class': 'boton boton--borde boton--peq' }, x[0]); b.addEventListener('click', function () { x[1](b); }); acc.appendChild(b); });
        li.appendChild(acc); ul.appendChild(li);
      });
    }).catch(fallo);
  }
  $('equipo-cancelar').addEventListener('click', function () { formEquipo(null); });
  $('form-equipo').addEventListener('submit', function (e) {
    e.preventDefault();
    var b = $('equipo-guardar'), permisos = Array.prototype.filter.call($('equipo-permisos').querySelectorAll('input'), function (i) { return i.checked; }).map(function (i) { return i.value; }), sin = $('equipo-sin-pasos').checked;
    b.disabled = true; $('equipo-mensaje').textContent = '';
    A.post('admin/equipo/guardar', { correo: $('equipo-correo').value, permisos: permisos, sinDosPasos: $('equipo-sin-pasos').checked, clave: $('equipo-clave').value, cargo: $('equipo-campo-cargo').hidden ? undefined : $('equipo-cargo').value }).then(function (r) {
      formEquipo(null);
      aviso(r.nuevo && !sin ? 'Listo. Falta que active la verificación en dos pasos en su cuenta.' : 'Permisos guardados.');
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
        : '';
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
  // Barras de uso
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
    m.valor.textContent = f[1].replace(' en uso', ''); m.texto.textContent = f[3] ? f[2] : ''; m.texto.hidden = !f[3];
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
      $('espacio-estimacion').textContent = !e.listo ? ''
        : 'Alcanza para ' + alcance(e.dias);
      var filas = [
        ['Tus datos', peso(r.datos), ''],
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
          !u.conectada ? 'Conéctalo: se vuelve a usar solo en menos de una hora.' : !u.copia ? 'Todavía no tiene copias.' : 'Copia hace ' + lapso(Date.now() - u.copia) + '. Guarda ' + u.copias + (u.copias === 1 ? ' día' : ' días') + ' de copias y ' + u.archivos + (u.archivos === 1 ? ' archivo.' : ' archivos.') + (u.sinEspacio ? ' No le cupieron ' + u.sinEspacio + ' archivos del equipo: usa un disco más grande.' : ''),
          !u.conectada || viejo || !!u.sinEspacio || usado > 0.92, usado]);
      });
      if (r.unidades && !us.length) filas.push(['Disco USB', 'Sin conectar', '']);
      filas.filter(function (f) { return f[4] !== undefined; }).forEach(medidor);
      var lista = $('salud'), males = poco ? ['Queda poco espacio'] : [];
      lista.textContent = '';
      filas.forEach(function (f) {
        var li = el('li', { 'data-mal': String(!!f[3]) });
        li.appendChild(el('span', null, f[0])); li.appendChild(el('strong', null, f[1])); if (f[3]) li.appendChild(el('p', null, f[2]));
        if (f[3]) males.push(f[0] + ': ' + f[1].toLowerCase());
        if (f[4] === undefined) lista.appendChild(li);
      });
      senal.males = males; torre();
      $('ind-servidor').hidden = !males.length;
      $('servidor-titulo').textContent = males.length ? 'La Raspberry necesita atención' : 'La Raspberry está bien';
      $('servidor-bajada').textContent = males.length ? males.join('. ') + '.' : '';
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
    if (!yo.dosPasos && !yo.sinDosPasos) { location.replace('../mi-cuenta.html#seguridad'); return; }
    var h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: TZ }).format(new Date()));
    $('saludo').textContent = (h < 5 ? 'Buenas noches' : h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches') + ', ' + yo.nombre.split(' ')[0];
    tabs.forEach(function (t) { $('tab-' + t).hidden = !permitida(t); });
    if (!dueno()) $('form-ajustes').hidden = true;
    if (!puede('pedidos')) pestana('mensajes');
    return Promise.all([cargarResumen(), puede('pedidos') && cargarPedidos(), puede('pagos') && cobros.cargar(), cargarBuzon()]).then(function () { $('contenido').setAttribute('aria-busy', 'false'); return puede('servidor') && cargarServidor(); });
  }).catch(fallo);

  // Busca pedidos nuevos cada minuto, solo mientras estés usando el panel: si lo dejas quieto,
  // la sesión de administrador se cierra sola a los 15 minutos.
  var uso = Date.now();
  ['pointerdown', 'pointermove', 'keydown', 'scroll'].forEach(function (n) { window.addEventListener(n, function () { uso = Date.now(); }, { passive: true }); });
  setInterval(function () { if (!document.hidden && yo && !$('vista-servidor').hidden && Date.now() - uso < 5 * 60000) cargarServidor(); }, 10000);
  setInterval(function () { if (!document.hidden && yo && !ficha.open && !papelera.open && Date.now() - uso < 5 * 60000) (puede('pedidos') ? cargarPedidos() : Promise.resolve()).then(cargarResumen).then(function () { return puede('pagos') && cobros.cargar(); }).catch(fallo); }, 60000);
  setInterval(function () { if (!document.hidden && yo && Date.now() - uso < 5 * 60000) { if (!$('vista-mensajes').hidden) refrescarHilo(); else cargarBuzon(); } }, 8000);
})();
