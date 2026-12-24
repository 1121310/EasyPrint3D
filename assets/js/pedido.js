/* EasyPrint3D — consulta de pedidos. Lee pedidos.json del propio sitio; sin APIs. */
(function () {
  'use strict';
  var P = window.EPPedido, el = window.EPel;
  var form = document.getElementById('consulta');
  if (!form || !P) return;
  function $(id) { return document.getElementById(id); }

  var PASOS = {
    recibido:   ['Cotización recibida', 'Revisamos tu archivo y te escribimos con el valor final.'],
    confirmado: ['Pago confirmado', 'Tu pieza entró a la fila de impresión.'],
    impresion:  ['En impresión', 'La impresora está construyendo tu pieza capa por capa.'],
    calidad:    ['Control de calidad', 'Retiramos soportes, aplicamos el acabado y verificamos medidas.'],
    enviado:    ['Enviado', 'Tu paquete va en camino con la transportadora.'],
    entregado:  ['Entregado', 'Tu pieza llegó. Gracias por imprimir con nosotros.']
  };
  var RECOGER = { enviado: ['Listo para recoger', 'Te escribimos para coordinar la entrega en Bogotá.'] };
  var TITULOS = {
    recibido: 'Estamos revisando tu archivo', confirmado: 'Tu pedido está en fila',
    impresion: 'Tu pieza se está imprimiendo', calidad: 'Estamos revisando tu pieza',
    enviado: 'Tu pedido va en camino', entregado: 'Tu pedido fue entregado'
  };
  var TRANSPORTADORAS = {
    servientrega: 'https://www.servientrega.com/',
    interrapidisimo: 'https://www.interrapidisimo.com/',
    coordinadora: 'https://www.coordinadora.com/',
    envia: 'https://envia.co/',
    deprisa: 'https://www.deprisa.com/',
    tcc: 'https://tcc.com.co/'
  };

  var fechaLarga = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  function fecha(iso) {
    return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? fechaLarga.format(new Date(iso + 'T12:00:00Z')) : '';
  }
  function texto(v, max) { return typeof v === 'string' ? window.EPSeguridad.limpiarTexto(v, max) : ''; }

  var db = null;
  function cargar() {
    if (db) return Promise.resolve(db);
    return fetch('pedidos.json', { cache: 'no-store', credentials: 'omit' })
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (j) { db = (j && typeof j.pedidos === 'object') ? j : { pedidos: {} }; return db; });
  }

  function error(msg) {
    $('codigo-error').textContent = msg;
    $('codigo').setAttribute('aria-invalid', msg ? 'true' : 'false');
  }

  function mostrar(codigo, p) {
    var cancelado = p.estado === 'cancelado';
    $('estado').setAttribute('data-cancelado', String(cancelado));
    $('estado-progreso').hidden = $('linea').hidden = cancelado;
    $('estado-triste').hidden = !cancelado;
    $('estado-triste').textContent = '';
    if (cancelado) {
      $('estado-codigo').textContent = codigo;
      $('estado-titulo').textContent = 'Este pedido se canceló';
      $('estado-texto').textContent = 'Lo sentimos. Si crees que es un error o quieres retomarlo, escríbenos y lo revisamos.';
      $('guia').hidden = true;
      $('estado-nota').textContent = texto(p.nota, 300);
      $('estado-nota').hidden = !p.nota;
      $('estado-triste').appendChild(window.EPTriste(true));
      $('estado').hidden = false;
      $('estado').scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    var estado = P.ESTADOS.indexOf(p.estado) >= 0 ? p.estado : 'recibido';
    var actual = P.ESTADOS.indexOf(estado);
    var recoger = p.entrega === 'recoger';
    var fechas = {};
    (Array.isArray(p.historial) ? p.historial : []).forEach(function (h) {
      if (h && P.ESTADOS.indexOf(h.estado) >= 0) fechas[h.estado] = fecha(h.fecha);
    });

    $('estado-codigo').textContent = codigo;
    $('estado-titulo').textContent = recoger && estado === 'enviado' ? 'Tu pedido está listo para recoger' : TITULOS[estado];
    var info = (recoger && RECOGER[estado]) || PASOS[estado];
    $('estado-texto').textContent = info[1];
    var pct = Math.round((actual + 1) / P.ESTADOS.length * 100);
    $('estado-progreso').setAttribute('aria-valuenow', String(pct));
    $('estado-capas').textContent = '';
    $('estado-capas').appendChild(window.EPCapas(actual + 1, P.ESTADOS.length));

    var linea = $('linea');
    linea.textContent = '';
    P.ESTADOS.forEach(function (k, i) {
      var paso = (recoger && RECOGER[k]) || PASOS[k];
      var li = el('li', { 'class': 'linea__paso', 'data-estado': i < actual ? 'hecho' : i === actual ? 'actual' : 'pendiente' });
      if (i === actual) li.setAttribute('aria-current', 'step');
      var cuerpo = el('div');
      cuerpo.appendChild(el('h3', null, paso[0]));
      cuerpo.appendChild(el('p', null, i <= actual ? paso[1] : 'Pendiente'));
      li.appendChild(cuerpo);
      li.appendChild(el('span', { 'class': 'linea__fecha' }, fechas[k] || ''));
      linea.appendChild(li);
    });

    var guia = texto(p.guia, 40).replace(/[^A-Za-z0-9-]/g, '');
    var transp = texto(p.transportadora, 40);
    $('guia').hidden = !(guia && actual >= 4 && !recoger);
    if (guia) {
      $('guia-numero').textContent = guia;
      $('guia-transportadora').textContent = transp || 'Transportadora';
      var clave = transp.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');
      var url = TRANSPORTADORAS[clave];
      $('guia-enlace').hidden = !url;
      if (url) $('guia-enlace').href = url;
    }
    var nota = texto(p.nota, 200);
    $('estado-nota').hidden = !nota;
    $('estado-nota').textContent = nota;

    $('estado').hidden = false;
    if (window.EPPieza) window.EPPieza.imprimirHasta((actual + 1) / P.ESTADOS.length);
    $('estado').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }

  var intentos = [];
  function consultar() {
    error('');
    $('estado').hidden = true;
    var codigo = P.normalizar($('codigo').value);
    if (!codigo) { error('El código tiene la forma EP-XXXXX-XXXXX (10 letras y números después de EP).'); return; }
    var ahora = Date.now();
    intentos = intentos.filter(function (t) { return ahora - t < 60000; });
    if (intentos.length >= 10) { error('Demasiados intentos. Espera un minuto.'); return; }
    intentos.push(ahora);
    $('codigo').value = codigo;
    $('buscar').disabled = true;
    enVivo(codigo).then(function (vivo) {
      if (vivo && vivo.quitado) { error('No encontramos ese código. Si crees que es un error, escríbenos.'); return; }
      if (vivo) { mostrar(codigo, vivo); return; }
      return enArchivo(codigo);
    }).catch(function () {
      error('No pudimos consultar en este momento. Intenta de nuevo en unos minutos.');
    }).then(function () { $('buscar').disabled = false; });
  }

  // En la Raspberry el estado se consulta en vivo; si no hay servidor, se usa pedidos.json
  function enVivo(codigo) {
    if (!window.EP3DApi || /\.github\.io$/i.test(location.hostname)) return Promise.resolve(null);
    return window.EP3DApi.post('pedido', { codigo: codigo }).then(function (r) {
      return r.pedido;
    }, function (e) {
      if (e.datos && e.datos.sinArchivo) return { quitado: true };
      return null;
    });
  }
  function enArchivo(codigo) {
    return Promise.all([cargar(), P.huella(codigo)]).then(function (r) {
      var datos = r[0].pedidos;
      var p = Object.prototype.hasOwnProperty.call(datos, r[1]) ? datos[r[1]] : null;
      if (!p || typeof p !== 'object') error('No encontramos ese código. Si enviaste la cotización hoy, puede tardar unas horas en aparecer.');
      else mostrar(codigo, p);
    });
  }

  form.addEventListener('submit', function (e) { e.preventDefault(); consultar(); });
  $('ejemplo').addEventListener('click', function () { $('codigo').value = this.textContent; consultar(); });
  $('guia-copiar').addEventListener('click', function () {
    var b = this;
    if (navigator.clipboard) navigator.clipboard.writeText($('guia-numero').textContent).then(function () {
      b.textContent = 'Guía copiada';
      setTimeout(function () { b.textContent = 'Copiar guía'; }, 2000);
    });
  });

  // Enlace directo desde el correo: pedido.html#EP-XXXXX-XXXXX (el # no se envía a ningún servidor)
  if (location.hash.length > 1) {
    var c = P.normalizar(decodeURIComponent(location.hash.slice(1)));
    if (c) { $('codigo').value = c; consultar(); history.replaceState(null, '', location.pathname); }
  }
})();
