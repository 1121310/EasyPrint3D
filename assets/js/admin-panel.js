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
    dos_pasos_quitado_en_la_pi: 'quitó la verificación en dos pasos (desde la Raspberry)' };
  var TZ = 'America/Bogota';
  var fechaCorta = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'long', timeZone: TZ });
  var fechaDia = new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ });
  var hora = new Intl.DateTimeFormat('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
  var claveDia = new Intl.DateTimeFormat('en-CA', { timeZone: TZ });
  var pedidos = [], vista = 'hacer', yo = null, pendiente = null, conocidos = null;

  function dias(iso) { return Math.round((Date.parse(claveDia.format(new Date())) - Date.parse(claveDia.format(new Date(iso)))) / 86400000); }
  function hace(iso) { var d = dias(iso); return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : 'hace ' + d + ' días'; }
  function nombre(p) { return p.cliente ? p.cliente.nombre : 'Cliente sin cuenta'; }
  function aviso(texto, tipo) { var a = $('aviso'); a.textContent = texto || ''; a.setAttribute('data-tipo', tipo || 'ok'); a.hidden = !texto; }
  function fallo(err) {
    if (err.datos && err.datos.sinSesion) { A.pedirSesion('admin/panel.html'); return; }
    if (err.datos && err.datos.necesitaDosPasos) { location.replace('../mi-cuenta.html#seguridad'); return; }
    if (err.status === 403) { location.replace('../mi-cuenta.html'); return; }
    aviso(err.message, 'error');
  }

  // ---------- Torre de luces: el estado del taller de un vistazo ----------
  var senal = { males: [], integridad: true, tarde: 0, hacer: 0 };
  function torre() {
    var rojo = senal.males.length || !senal.integridad, ambar = senal.tarde > 0;
    $('torre').setAttribute('data-estado', rojo ? 'rojo' : ambar ? 'ambar' : 'verde');
    $('torre-titulo').textContent = rojo ? 'Requiere atención' : ambar ? 'Hay pedidos atrasados' : 'Taller en marcha';
    $('torre-texto').textContent = !senal.integridad ? 'Alguien alteró el registro' : senal.males.length ? senal.males[0] : ambar ? senal.tarde + ' sin respuesta' : senal.hacer ? senal.hacer + ' por atender' : 'Nada pendiente';
  }
  // Línea de producción: cada etapa es una estación con los pedidos que tiene encima
  function linea(cuenta) {
    var caja = $('linea');
    caja.textContent = '';
    ['recibido', 'confirmado', 'impresion', 'calidad', 'enviado'].forEach(function (e, i) {
      var n = cuenta[e] || 0, li = el('li'), b = el('button', { type: 'button', 'data-llena': String(n > 0), 'aria-label': ETAPAS[e].nombre + ': ' + n });
      b.appendChild(el('span', { 'class': 'linea__num' }, String(i + 1)));
      b.appendChild(el('strong', null, String(n)));
      b.appendChild(el('span', { 'class': 'linea__nombre' }, ETAPAS[e].nombre));
      b.addEventListener('click', function () {
        vista = e === 'enviado' ? 'camino' : 'hacer'; $('filtro-texto').value = ''; pintar();
        var g = document.getElementById('grupo-' + e);
        if (g) g.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      });
      li.appendChild(b); caja.appendChild(li);
    });
  }

  // ---------- Pestañas ----------
  var tabs = ['pedidos', 'estadisticas', 'clientes', 'auditoria', 'servidor'];
  function pestana(id) {
    tabs.forEach(function (t) {
      $('vista-' + t).hidden = t !== id;
      $('tab-' + t).setAttribute('aria-selected', String(t === id));
      $('tab-' + t).tabIndex = t === id ? 0 : -1;
    });
    scrollTo(0, 0);
    if (id === 'estadisticas') cargarEstadisticas();
    if (id === 'clientes') cargarClientes();
    if (id === 'auditoria') cargarActividad();
    if (id === 'servidor') cargarServidor();
  }
  tabs.forEach(function (t) { $('tab-' + t).addEventListener('click', function () { pestana(t); }); });
  $('pestanas').addEventListener('keydown', function (e) {
    var d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    var i = tabs.findIndex(function (t) { return $('tab-' + t).getAttribute('aria-selected') === 'true'; });
    var n = tabs[(i + d + tabs.length) % tabs.length];
    pestana(n); $('tab-' + n).focus();
  });

  // ---------- Pedidos ----------
  function fila(p) {
    var e = ETAPAS[p.estado], n = P.ESTADOS.indexOf(p.estado);
    var li = el('li', { 'class': 'fila', 'data-codigo': p.codigo });
    li.appendChild(window.EPCapas(n + 1, P.ESTADOS.length));
    var abrir = el('button', { type: 'button', 'class': 'fila__abrir' });
    abrir.appendChild(el('strong', null, nombre(p)));
    if (p.resumen) abrir.appendChild(el('span', { 'class': 'fila__que' }, p.resumen));
    abrir.appendChild(el('span', { 'class': 'fila__codigo' }, p.codigo + (p.guia ? ', guía ' + p.guia : '')));
    abrir.addEventListener('click', function () { editar(p); });
    li.appendChild(abrir);
    var tarde = p.estado === 'recibido' && dias(p.creado) > 1;
    li.appendChild(el('span', { 'class': 'fila__tiempo', 'data-tarde': String(tarde) }, (tarde ? 'Sin respuesta: llegó ' : 'Llegó ') + hace(p.creado)));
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
      b.addEventListener('click', function () { vista = v.id; $('filtro-texto').value = ''; pintar(); });
      caja.appendChild(b);
    });

    var lista = $('lista-pedidos'), hay = 0;
    lista.textContent = '';
    var etapas = q ? Object.keys(ETAPAS) : VISTAS.filter(function (v) { return v.id === vista; })[0].etapas;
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
      deEtapa.forEach(function (p) { ul.appendChild(fila(p)); });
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
      pedidos = r.pedidos;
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
    p.estado = a;
    pintar();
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
      var lista = $('lista-clientes'), clientes = r.usuarios.filter(function (u) { return u.rol !== 'admin'; });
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
        li.appendChild(acc);
        lista.appendChild(li);
      });
    }).catch(fallo);
  }
  $('restablecer-copiar').addEventListener('click', function () {
    var b = this;
    if (navigator.clipboard) navigator.clipboard.writeText($('restablecer-codigo').textContent).then(function () { b.textContent = 'Copiado'; });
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
        t.appendChild(document.createTextNode(' ' + (ACTIVIDAD[e.evento] || e.evento) + (e.pedido ? ' ' + e.pedido : '') + (e.evento === 'admin_pedido' && ETAPAS[e.estado] ? ' a "' + (e.estado === 'entregado' ? 'Entregado' : ETAPAS[e.estado].nombre) + '"' : '')));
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
  // Reloj de aguja, como los de una máquina. La zona roja empieza donde el dato ya es un problema.
  function medidor(f) {
    var v = Math.max(0, Math.min(1, f[4])), rojo = f[0] === 'Temperatura' ? 0.786 : 0.9, NS = 'http://www.w3.org/2000/svg';
    function s(t, a) { var n = document.createElementNS(NS, t); Object.keys(a).forEach(function (k) { n.setAttribute(k, a[k]); }); return n; }
    function pt(x, r) { var a = (-210 + x * 240) * Math.PI / 180; return (100 + r * Math.cos(a)).toFixed(1) + ' ' + (100 + r * Math.sin(a)).toFixed(1); }
    function arco(a, b, r) { return 'M' + pt(a, r) + 'A' + r + ' ' + r + ' 0 ' + ((b - a) * 240 > 180 ? 1 : 0) + ' 1 ' + pt(b, r); }
    var caja = el('div', { 'class': 'medidor', 'data-mal': String(!!f[3]) }), g = s('svg', { viewBox: '0 0 200 158', 'aria-hidden': 'true' });
    g.appendChild(s('path', { 'class': 'm-arco', d: arco(0, rojo, 80) }));
    g.appendChild(s('path', { 'class': 'm-rojo', d: arco(rojo, 1, 80) }));
    for (var i = 0; i <= 20; i++) g.appendChild(s('path', { 'class': i % 5 ? 'm-raya' : 'm-raya m-raya--larga', d: 'M' + pt(i / 20, 70) + 'L' + pt(i / 20, i % 5 ? 64 : 58) }));
    g.appendChild(s('path', { 'class': 'm-aguja', d: 'M' + pt(v - 0.5, 0) + 'L' + pt(v, 74) }));
    g.appendChild(s('circle', { 'class': 'm-eje', cx: 100, cy: 100, r: 9 }));
    caja.appendChild(el('h2', null, f[0])); caja.appendChild(g); caja.appendChild(el('strong', null, f[1].replace(' en uso', ''))); caja.appendChild(el('p', null, f[2]));
    return caja;
  }
  function cargarServidor() {
    return A.get('admin/servidor').then(function (r) {
      $('servidor-cuerpo').hidden = false;
      var lleno = 1 - r.disco.libre / r.disco.total, poco = r.disco.libre < 2e9 || lleno > 0.9, e = r.estimacion, mem = 1 - r.memoria.libre / r.memoria.total;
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
        r.temperatura !== null && ['Temperatura', decimal.format(r.temperatura) + ' °C', r.temperatura >= 75 ? 'Muy caliente. Ponla en un lugar ventilado o con disipador.' : r.temperatura >= 65 ? 'Tibia, pero normal si está trabajando.' : 'Normal.', r.temperatura >= 75, (r.temperatura - 20) / 70],
        r.corriente && ['Corriente', { bien: 'Estable', hubo: 'Tuvo bajones', baja: 'Muy baja' }[r.corriente], r.corriente === 'bien' ? 'El cargador da suficiente energía.' : 'Usa un cargador de 5 V y 2,5 A. Los bajones pueden dañar la microSD.', r.corriente !== 'bien'],
        ['Encendida', 'Hace ' + lapso(Date.now() - r.encendida), 'Se reinicia sola de madrugada cuando instala parches de seguridad.'],
        r.pagina.fecha && ['Página', 'Versión ' + r.pagina.version, 'Publicada hace ' + lapso(Date.now() - r.pagina.fecha) + '.'],
        r.antivirus && ['Antivirus', Date.now() - r.antivirus > 7 * 864e5 ? 'Desactualizado' : 'Al día', 'Se actualizó hace ' + lapso(Date.now() - r.antivirus) + '.', Date.now() - r.antivirus > 7 * 864e5],
        r.copia && ['Última copia', 'Hace ' + lapso(Date.now() - r.copia), 'Está en la misma microSD: guarda otra copia fuera de la Raspberry.'],
        r.modelo && ['Equipo', r.modelo.replace(/ Model| Rev.*$/g, ''), r.sistema || '']
      ].filter(Boolean);
      var tableros = $('medidores'); tableros.textContent = '';
      filas.filter(function (f) { return f[4] !== undefined; }).forEach(function (f) { tableros.appendChild(medidor(f)); });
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
    if (yo.rol !== 'admin') { location.replace('../mi-cuenta.html'); return; }
    if (!yo.dosPasos) { location.replace('../mi-cuenta.html#seguridad'); return; }
    var h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: TZ }).format(new Date()));
    $('saludo').textContent = (h < 5 ? 'Buenas noches' : h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches') + ', ' + yo.nombre.split(' ')[0];
    return Promise.all([cargarResumen(), cargarPedidos()]).then(function () { $('contenido').setAttribute('aria-busy', 'false'); return cargarServidor(); });
  }).catch(fallo);

  // Busca pedidos nuevos cada minuto, solo mientras estés usando el panel: si lo dejas quieto,
  // la sesión de administrador se cierra sola a los 15 minutos.
  var uso = Date.now();
  ['pointerdown', 'pointermove', 'keydown', 'scroll'].forEach(function (n) { window.addEventListener(n, function () { uso = Date.now(); }, { passive: true }); });
  setInterval(function () { if (!document.hidden && yo && !$('vista-servidor').hidden && Date.now() - uso < 5 * 60000) cargarServidor(); }, 10000);
  setInterval(function () { if (!document.hidden && yo && !ficha.open && Date.now() - uso < 5 * 60000) cargarPedidos().then(cargarResumen).catch(fallo); }, 60000);
})();
