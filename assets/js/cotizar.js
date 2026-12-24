/* EasyPrint3D — cotizador. Todo se calcula en el navegador, sin APIs. */
(function () {
  'use strict';
  var C = window.EP_CONFIG, S = window.EPSeguridad, P = window.EPPrecio, STL = window.EPStl;
  var el = window.EPel, pesos = window.EPFormato.pesos;
  var form = document.getElementById('cotizacion');
  if (!form || !C || !S || !P) return;

  var inicio = Date.now();
  var stl = null;              // resultado del análisis del STL
  var archivoValido = true;    // false si el archivo elegido fue rechazado
  var ultimo = null;           // último cálculo

  function $(id) { return document.getElementById(id); }

  function nodo(tag, attrs, padre) {
    var n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (padre) padre.appendChild(n);
    return n;
  }
  // La misma curva hecha con capas de distinto grosor: se ve el escalón que deja cada calidad
  function dibujoCapas(capa) {
    var s = nodo('svg', { viewBox: '0 0 120 54', 'class': 'capa-dibujo', 'aria-hidden': 'true', preserveAspectRatio: 'xMinYMax meet' });
    var h = capa * 36, n = Math.floor(54 / h);
    for (var i = 0; i < n; i++) {
      var y = (i + 0.5) * h, w = 58 * Math.sqrt(Math.max(0, 1 - Math.pow(y / 56, 2)));
      nodo('rect', { x: 60 - w, y: 54 - (i + 1) * h, width: w * 2, height: h * 0.84, rx: h * 0.42 }, s);
    }
    return s;
  }
  // Corte de la pieza: dos paredes y el relleno en ondas, más apretado entre más porcentaje
  function dibujarRelleno(pct) {
    var s = $('relleno-dibujo');
    s.textContent = '';
    nodo('rect', { x: 6, y: 6, width: 118, height: 118, rx: 22, 'class': 'relleno__fondo' }, s);
    var c = nodo('clipPath', { id: 'corte-relleno' }, s);
    nodo('rect', { x: 8, y: 8, width: 114, height: 114, rx: 20 }, c);
    var g = nodo('g', { 'clip-path': 'url(#corte-relleno)' }, s), paso = 260 / pct, amp = Math.min(5, paso * 0.36);
    for (var x = 8; x < 130; x += paso) {
      var d = '';
      for (var y = 0; y <= 130; y += 5) d += (d ? 'L' : 'M') + (x + amp * Math.sin(y / 9)).toFixed(1) + ' ' + y;
      nodo('path', { d: d, 'class': 'relleno__hilo' }, g);
    }
    nodo('rect', { x: 6, y: 6, width: 118, height: 118, rx: 22, 'class': 'relleno__pared' }, s);
  }

  // ---------- Construir opciones desde config.js ----------
  function tarjetas(contenedor, nombre, datos, detalle, marcado) {
    Object.keys(datos).forEach(function (k) {
      var lab = el('label', { 'class': 'opcion' });
      var inp = el('input', { type: 'radio', name: nombre, value: k });
      if (k === marcado) inp.checked = true;
      var caja = el('span');
      if (datos[k].capa) caja.appendChild(dibujoCapas(datos[k].capa));
      caja.appendChild(el('strong', null, datos[k].nombre.split(' (')[0]));
      caja.appendChild(el('small', null, detalle(datos[k])));
      lab.appendChild(inp); lab.appendChild(caja);
      contenedor.appendChild(lab);
    });
  }
  // Permite llegar con un material ya elegido: cotizar.html?material=petg (solo valores de la lista)
  var pedidoMat = new URLSearchParams(location.search).get('material');
  if (!S.validar.opcion(pedidoMat, C.materiales).ok) pedidoMat = 'pla';
  // El asistente también puede traer las medidas (mm). Solo números dentro del rango del formulario.
  ['largo', 'ancho', 'alto'].forEach(function (k) {
    var v = new URLSearchParams(location.search).get(k);
    if (v && /^\d{1,4}$/.test(v) && S.validar.numero(v, 1, 1000).ok) $(k).value = v;
  });
  tarjetas($('opciones-material'), 'material', C.materiales, function (m) { return m.uso; }, pedidoMat);
  tarjetas($('opciones-calidad'), 'calidad', C.calidades, function (c) { return 'Capa de ' + c.capa.toFixed(2).replace('.', ',') + ' mm'; }, 'estandar');

  Object.keys(C.acabados).forEach(function (k) {
    var o = el('option', { value: k }, C.acabados[k].nombre + (C.acabados[k].recargo ? ' (+' + Math.round(C.acabados[k].recargo * 100) + ' %)' : ''));
    $('acabado').appendChild(o);
  });

  var selDepto = $('departamento');
  selDepto.appendChild(el('option', { value: 'Bogotá D.C. (express)' }, 'Bogotá express: sale apenas esté lista'));
  selDepto.appendChild(el('option', { value: 'Recoger en Bogotá' }, 'Recoger en Bogotá (sin costo)'));
  Object.keys(C.departamentos).sort(function (a, b) { return a.localeCompare(b, 'es'); }).forEach(function (d) {
    selDepto.appendChild(el('option', { value: d }, d));
  });

  // Si la persona trazó su ruta en el mapa de Bogotá, llega con la dirección lista
  try {
    var dirMapa = sessionStorage.getItem('ep3d_direccion');
    var dirOk = dirMapa && S.validar.direccion(dirMapa, true);
    if (dirOk && dirOk.ok) {
      selDepto.value = 'Bogotá D.C.';
      $('ciudad').value = 'Bogotá';
      $('direccion').value = dirOk.valor;
    }
  } catch (e) { /* sin almacenamiento */ }

  // Dirección de regreso tras enviar (FormSubmit exige URL completa)
  $('campo-next').value = new URL('gracias.html', window.location.href).href;

  // ---------- Lectura de valores ----------
  function radio(nombre) { var r = form.querySelector('input[name="' + nombre + '"]:checked'); return r ? r.value : ''; }
  function zonaActual() {
    var d = selDepto.value;
    if (d === 'Recoger en Bogotá') return 'recoger';
    if (d === 'Bogotá D.C. (express)') return 'express';
    return C.departamentos[d] || 'nacional';
  }
  function medidas() { return { x: Number($('largo').value), y: Number($('ancho').value), z: Number($('alto').value) }; }

  // ---------- Errores accesibles ----------
  function marcarError(id, mensaje) {
    var campo = $(id), err = $(id + '-error');
    if (campo) campo.setAttribute('aria-invalid', mensaje ? 'true' : 'false');
    if (campo && err) {
      if (mensaje) campo.setAttribute('aria-describedby', id + '-error'); else campo.removeAttribute('aria-describedby');
    }
    if (err) err.textContent = mensaje || '';
  }

  // ---------- Resumen ----------
  function fila(dl, titulo, valor) {
    var f = el('div', { 'class': 'resumen__fila' });
    f.appendChild(el('dt', null, titulo)); f.appendChild(el('dd', null, valor));
    dl.appendChild(f);
  }

  function recalcular() {
    var m = medidas();
    var medidasOk = ['x', 'y', 'z'].every(function (k) { return S.validar.numero(m[k], 1, 1000).ok; });
    ['largo', 'ancho', 'alto'].forEach(function (id, i) {
      marcarError(id, S.validar.numero(m[['x', 'y', 'z'][i]], 1, 1000).ok ? '' : 'Entre 1 y 1000 mm.');
    });
    var cant = S.validar.numero($('cantidad').value, 1, 500, true);
    marcarError('cantidad', cant.ok ? '' : 'Entre 1 y 500 piezas.');

    var dl = $('resumen-filas');
    dl.textContent = '';
    if (!medidasOk || !cant.ok) {
      $('total').textContent = '—'; $('total-movil').textContent = '—';
      dl.appendChild(el('p', { 'class': 'resumen__vacio' }, 'Revisa las medidas y la cantidad para ver el precio.'));
      ultimo = null;
      return;
    }

    var volumen = stl ? stl.volumenCm3 : P.volumenDesdeMedidas(m.x, m.y, m.z, C);
    var r = P.calcular({
      volumenCm3: volumen,
      material: radio('material'), calidad: radio('calidad'),
      relleno: Number($('relleno').value) / 100,
      cantidad: cant.valor, acabado: $('acabado').value, zona: zonaActual()
    }, C);
    ultimo = r;

    fila(dl, 'Material', C.materiales[radio('material')].nombre + ', ' + Math.round(r.gramosUnidad) + ' g por pieza');
    fila(dl, 'Tiempo de máquina', formatoHoras(r.horasTotal));
    fila(dl, 'Precio por pieza', pesos(r.precioUnidad));
    if (r.descuento) fila(dl, 'Descuento por cantidad', '−' + pesos(r.ahorro) + ' (' + Math.round(r.descuento * 100) + ' %)');
    if (r.ajusteMinimo) fila(dl, 'Incluye ajuste al pedido mínimo', pesos(r.ajusteMinimo));
    fila(dl, 'Impresión', pesos(r.impresion));
    fila(dl, 'Envío', !selDepto.value ? 'Elige departamento'
      : r.envioPorConfirmar ? 'Por confirmar' : (r.envio ? pesos(r.envio) : 'Sin costo'));
    if (selDepto.value) fila(dl, 'Entrega', r.diasEnvio);
    if (!P.cabeEnImpresora(m, C)) fila(dl, 'Nota', 'Se imprime en partes');

    var conEnvio = selDepto.value && !r.envioPorConfirmar;
    var total = conEnvio ? r.total : r.impresion;
    $('total-etiqueta').textContent = conEnvio ? 'Total estimado con envío'
      : (selDepto.value ? 'Total estimado sin envío (te cotizamos el envío)' : 'Total estimado sin envío');
    $('total').textContent = pesos(total);
    $('total-movil').textContent = pesos(total);
    actualizarWhatsapp();
  }

  function formatoHoras(h) {
    if (h < 1) return Math.max(5, Math.round(h * 60 / 5) * 5) + ' min';
    return (Math.round(h * 2) / 2).toString().replace('.', ',') + ' h';
  }

  function textoResumen() {
    if (!ultimo) return '';
    var m = medidas();
    var lineas = [
      'Cotización EasyPrint 3D',
      'Medidas: ' + Math.round(m.x) + ' × ' + Math.round(m.y) + ' × ' + Math.round(m.z) + ' mm' + (stl ? ' (desde STL, ' + stl.volumenCm3.toFixed(1) + ' cm³)' : ''),
      'Material: ' + C.materiales[radio('material')].nombre + ' / ' + $('color').value,
      'Calidad: ' + C.calidades[radio('calidad')].nombre,
      'Relleno: ' + $('relleno').value + ' %',
      'Cantidad: ' + $('cantidad').value,
      'Acabado: ' + C.acabados[$('acabado').value].nombre,
      'Destino: ' + (selDepto.value === 'Recoger en Bogotá' ? 'Recoger en Bogotá' : selDepto.value === 'Bogotá D.C. (express)' ? 'Bogotá express' : (selDepto.value || 'sin elegir')),
      'Total estimado: ' + $('total').textContent
    ];
    return lineas.join('\n');
  }

  function actualizarWhatsapp() {
    var a = $('whatsapp');
    if (!/^\d{10,15}$/.test(C.negocio.whatsapp)) { a.hidden = true; return; }
    a.hidden = false;
    a.href = 'https://wa.me/' + C.negocio.whatsapp + '?text=' + encodeURIComponent(textoResumen());
  }

  // ---------- Visor 3D ----------
  var COLORES = { Negro: '#2B2F33', Blanco: '#ECECEA', Gris: '#8A9199', Rojo: '#C8302C', Azul: '#2852C8', Verde: '#2E8B57', Amarillo: '#E8B517' };
  var visor = null;
  function colorVisor() { return COLORES[$('color').value] || '#7A8796'; }
  function mostrarVisor(a) {
    if (!window.EPVisor || !a.vertices || a.triangulos > 1500000) { $('visor').hidden = true; return; }
    $('visor').hidden = false;
    if (!visor) visor = window.EPVisor.crear($('visor-lienzo'));
    if (!visor) { $('visor').hidden = true; return; }
    visor.color(colorVisor());
    visor.capa(C.calidades[radio('calidad')].capa);
    visor.cargar(a.vertices, a.min, a.max);
    a.vertices = null; // libera memoria
  }
  // Muestras de color. El valor que se envía sigue en el campo "color"
  Array.prototype.forEach.call($('color').options, function (o, i) {
    var nombre = o.value.split(' (')[0];
    var l = el('label', { 'class': 'color' + (COLORES[nombre] ? '' : ' color--otro'), title: o.value });
    var r = el('input', { type: 'radio', name: 'muestra-color', form: 'sin-envio', 'aria-label': o.value });
    r.checked = i === 0;
    r.addEventListener('change', function () {
      $('color').value = o.value;
      $('color-nombre').textContent = o.value;
      $('color').dispatchEvent(new Event('change', { bubbles: true }));
    });
    var m = el('span');
    if (COLORES[nombre]) m.style.background = COLORES[nombre];
    l.appendChild(r); l.appendChild(m);
    $('colores').appendChild(l);
  });
  dibujarRelleno(Number($('relleno').value));
  $('relleno').addEventListener('input', function () { dibujarRelleno(Number(this.value)); });
  $('color').addEventListener('change', function () { if (visor) visor.color(colorVisor()); });
  form.addEventListener('change', function (e) {
    if (visor && e.target.name === 'calidad') visor.capa(C.calidades[e.target.value].capa);
  });

  // ---------- Archivo ----------
  var zona = $('zona-archivo'), info = $('archivo-info'), entrada = $('archivo');

  function mostrarInfo(estado, titulo, datos) {
    info.hidden = false;
    info.setAttribute('data-estado', estado);
    info.textContent = '';
    info.appendChild(el('strong', null, titulo));
    if (datos) {
      var dl = el('dl');
      datos.forEach(function (d) { dl.appendChild(el('dt', null, d[0])); dl.appendChild(el('dd', null, d[1])); });
      info.appendChild(dl);
    }
  }

  function procesarArchivo(archivo) {
    stl = null; archivoValido = true;
    $('visor').hidden = true;
    if (!archivo) { info.hidden = true; recalcular(); return; }
    archivo.arrayBuffer().then(function (buf) {
      var v = S.validarArchivo(archivo.name, new Uint8Array(buf));
      if (!v.ok) {
        archivoValido = false;
        entrada.value = '';
        mostrarInfo('error', v.error);
        recalcular();
        return;
      }
      if (window.EPVisita) window.EPVisita.evento('archivo');
      if (/\.stl$/i.test(archivo.name) && STL) {
        try {
          var a = STL.analizarSTL(buf, true);
          var mm = a.medidasMm;
          if (Math.max(mm.x, mm.y, mm.z) < 2) {
            mostrarInfo('aviso', v.valor + ': el modelo mide menos de 2 mm. Puede estar en metros o pulgadas; escribe las medidas reales abajo.');
          } else {
            stl = a;
            $('largo').value = Math.round(mm.x); $('ancho').value = Math.round(mm.y); $('alto').value = Math.round(mm.z);
            var datos = [
              ['Medidas', Math.round(mm.x) + ' × ' + Math.round(mm.y) + ' × ' + Math.round(mm.z) + ' mm'],
              ['Volumen', a.volumenCm3.toFixed(1).replace('.', ',') + ' cm³'],
              ['Triángulos', a.triangulos.toLocaleString('es-CO')]
            ];
            var cabe = P.cabeEnImpresora(mm, C);
            mostrarInfo(cabe ? 'ok' : 'aviso', cabe ? v.valor + ' listo' : v.valor + ': supera el tamaño máximo, lo imprimiremos en partes', datos);
            mostrarVisor(a);
          }
        } catch (e) {
          mostrarInfo('aviso', v.valor + ': no pudimos leer el volumen (' + e.message + '). Escribe las medidas abajo.');
        }
      } else {
        mostrarInfo('ok', v.valor + ' listo. Escribe las medidas abajo para estimar el precio.');
      }
      recalcular();
    }).catch(function () {
      archivoValido = false;
      mostrarInfo('error', 'No pudimos abrir el archivo. Intenta de nuevo.');
    });
  }

  entrada.addEventListener('change', function () { procesarArchivo(entrada.files[0]); });
  ['dragenter', 'dragover'].forEach(function (t) { zona.addEventListener(t, function () { zona.setAttribute('data-arrastrando', 'true'); }); });
  ['dragleave', 'drop'].forEach(function (t) { zona.addEventListener(t, function () { zona.setAttribute('data-arrastrando', 'false'); }); });

  // Si la persona cambia las medidas a mano, deja de usar el volumen del STL
  ['largo', 'ancho', 'alto'].forEach(function (id) {
    $(id).addEventListener('input', function () { stl = null; });
  });

  // ---------- Eventos que recalculan ----------
  $('relleno').addEventListener('input', function () { $('relleno-valor').textContent = this.value + ' %'; });
  form.addEventListener('input', recalcular);
  form.addEventListener('change', function (e) {
    if (e.target === selDepto) {
      var recoger = selDepto.value === 'Recoger en Bogotá';
      $('caja-direccion').hidden = recoger;
      if (recoger || selDepto.value === 'Bogotá D.C. (express)' || selDepto.value === 'Bogotá D.C.') $('ciudad').value = 'Bogotá';
    }
    recalcular();
  });

  $('copiar').addEventListener('click', function () {
    var t = textoResumen();
    var b = this;
    if (!t || !navigator.clipboard) return;
    navigator.clipboard.writeText(t).then(function () {
      b.textContent = 'Resumen copiado';
      setTimeout(function () { b.textContent = 'Copiar resumen'; }, 2000);
    });
  });

  // ---------- Envío ----------
  form.addEventListener('submit', function (e) {
    var aviso = $('aviso-envio');
    aviso.textContent = ''; aviso.removeAttribute('data-tipo');
    var errores = [];

    function revisar(id, r) {
      marcarError(id, r.ok ? '' : r.error);
      if (r.ok) { if (typeof r.valor === 'string') $(id).value = r.valor; }
      else errores.push(id);
    }

    var recoger = selDepto.value === 'Recoger en Bogotá';
    var especial = recoger || selDepto.value === 'Bogotá D.C. (express)';
    revisar('departamento', especial ? { ok: true, valor: selDepto.value } : S.validar.opcion(selDepto.value, C.departamentos));
    revisar('ciudad', S.validar.ciudad($('ciudad').value));
    revisar('direccion', S.validar.direccion($('direccion').value, !recoger));
    revisar('nombre', S.validar.nombre($('nombre').value));
    revisar('telefono', S.validar.telefono($('telefono').value));
    revisar('email', S.validar.email($('email').value));
    revisar('mensaje', S.validar.mensaje($('mensaje').value));
    if (!S.validar.opcion(radio('material'), C.materiales).ok) errores.push('opciones-material');
    if (!S.validar.opcion(radio('calidad'), C.calidades).ok) errores.push('opciones-calidad');
    if (!S.validar.opcion($('acabado').value, C.acabados).ok) errores.push('acabado');
    if (!ultimo) errores.push('largo');
    if (!archivoValido) errores.push('archivo');
    if ($('campo-honey').value) errores.push('campo-honey'); // bot

    if (errores.length) {
      e.preventDefault();
      aviso.setAttribute('data-tipo', 'error');
      aviso.textContent = errores.length === 1 ? 'Hay 1 campo por corregir.' : 'Hay ' + errores.length + ' campos por corregir.';
      var primero = $(errores[0]);
      if (primero) primero.focus();
      return;
    }

    var permiso = S.puedeEnviar(window.localStorage, Date.now(), inicio);
    if (!permiso.ok) {
      e.preventDefault();
      aviso.setAttribute('data-tipo', 'error');
      aviso.textContent = permiso.error;
      return;
    }

    e.preventDefault();
    $('enviar').disabled = true;
    $('enviar').textContent = 'Enviando…';
    enviar(aviso);
  });

  // La cotización va directo a nuestro servidor. El correo (FormSubmit) queda solo para la copia de la página en GitHub,
  // que no tiene servidor.
  var enCurso = null; // ya se guardó y solo falta el archivo
  function libre(texto, boton) { $('aviso-envio').setAttribute('data-tipo', 'error'); $('aviso-envio').textContent = texto; $('enviar').disabled = false; $('enviar').textContent = boton || 'Enviar cotización'; }
  function terminar(codigo) {
    try { sessionStorage.setItem('ep3d_codigo', codigo); sessionStorage.setItem('ep3d_envio', conSesion ? 'cuenta' : 'invitado'); } catch (err) { /* sin almacenamiento */ }
    location.href = 'gracias.html';
  }
  function subirArchivo(intento) {
    var f = enCurso.archivo;
    $('enviar').textContent = 'Subiendo tu archivo…';
    return window.EP3DApi.subir('cotizacion/archivo?t=' + encodeURIComponent(enCurso.subir), f).then(function () { terminar(enCurso.codigo); }, function (err) {
      if (intento < 2 && (err.sinServidor || err.status === 429)) return new Promise(function (ok) { setTimeout(ok, 2000 * (intento + 1)); }).then(function () { return subirArchivo(intento + 1); });
      if (err.status === 404 || err.status === 507 || err.status === 400) enCurso = null; // reintentar no sirve
      libre('Tu cotización sí nos llegó, pero el archivo no. ' + (enCurso ? 'Toca el botón para subirlo otra vez.' : 'Envíanoslo por Instagram.'), enCurso ? 'Subir el archivo' : null);
    });
  }
  function enviar(aviso) {
    if (enCurso) { subirArchivo(0); return; }
    var A = window.EP3DApi, f = $('archivo').files[0] || null;
    if (!A || /\.github\.io$/i.test(location.hostname)) { porCorreo(); return; }
    A.post('cotizacion', { nombre: $('nombre').value, telefono: $('telefono').value, email: $('email').value, departamento: selDepto.value, ciudad: $('ciudad').value,
      direccion: $('direccion').value, mensaje: $('mensaje').value, trampa: $('campo-honey').value, detalle: textoResumen(),
      resumen: $('cantidad').value + ' en ' + C.materiales[radio('material')].nombre + ', ' + $('color').value.toLowerCase().replace(/ \(.*/, '') + '. Estimado ' + $('total').textContent,
      archivo: f && { nombre: f.name, tam: f.size } }).then(function (r) {
      S.registrarEnvio(window.localStorage, Date.now());
      if (window.EPVisita) window.EPVisita.evento('envio');
      if (!r.subir) { terminar(r.codigo); return null; }
      enCurso = { codigo: r.codigo, subir: r.subir, archivo: f };
      return subirArchivo(0);
    }).catch(function (err) {
      if (err.status === 404) { porCorreo(); return; } // servidor con el programa anterior
      libre(err.sinServidor ? 'No pudimos enviarla. Revisa tu internet e intenta otra vez: tus datos siguen aquí.' : err.message);
      var c = err.datos && err.datos.campo; if (c && $(c + '-error')) { marcarError(c, err.message); $(c).focus(); }
    });
  }
  function porCorreo() {
    var codigo = window.EPPedido.generar();
    var urlPedido = new URL('pedido.html', location.href).href;
    $('campo-codigo').value = codigo;
    form.querySelector('input[name="_subject"]').value = 'Cotización ' + codigo + ' - ' + $('total').textContent;
    $('campo-autorespuesta').value = 'Recibimos tu cotización. Tu código de pedido es ' + codigo +
      '. Con él puedes ver en qué va tu pedido en ' + urlPedido + ' . Te escribiremos pronto con el valor final.';
    try { sessionStorage.setItem('ep3d_codigo', codigo); sessionStorage.removeItem('ep3d_envio'); } catch (err) { /* sin almacenamiento */ }
    $('campo-precio').value = $('total').textContent;
    $('campo-detalle').value = S.neutralizarFormula(textoResumen());
    S.registrarEnvio(window.localStorage, Date.now());
    if (window.EPVisita) window.EPVisita.evento('envio');
    // Con la sesión abierta, el pedido queda guardado en "Mi cuenta"
    if (conSesion) {
      window.EP3DApi.post('pedidos/vincular', { codigo: codigo, desdeCotizador: true,
        resumen: 'Estimado ' + $('total').textContent }, { keepalive: true }).catch(function () { /* se puede agregar a mano con el código */ });
    }
    form.submit();
  }

  // Con la sesión abierta, los datos de envío llegan escritos
  var conSesion = false;
  if (window.EP3DApi && !/\.github\.io$/i.test(location.hostname)) {
    window.EP3DApi.sesion().then(function (r) {
      if (!r.sesion) return;
      conSesion = true;
      var u = r.usuario;
      [['nombre', u.nombre], ['email', u.correo], ['telefono', u.telefono]].forEach(function (d) {
        if (!$(d[0]).value && d[1]) $(d[0]).value = d[1];
      });
      var dirs = (u.direcciones || []).slice().sort(function (x, y) { return y.favorita - x.favorita; });
      var usar = function (d) {
        $('departamento').value = d.departamento;
        if (!$('departamento').value) $('departamento').value = '';
        $('ciudad').value = d.ciudad;
        $('direccion').value = d.direccion + (d.indicaciones && (d.direccion + d.indicaciones).length < 116 ? ', ' + d.indicaciones : '');
        $('departamento').dispatchEvent(new Event('change', { bubbles: true }));
        Array.prototype.forEach.call($('mis-direcciones').children, function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-id') === d.id)); });
      };
      dirs.forEach(function (d) {
        var b = el('button', { type: 'button', 'data-id': d.id, 'aria-pressed': 'false' }, d.nombre);
        b.addEventListener('click', function () { usar(d); });
        $('mis-direcciones').appendChild(b);
      });
      $('mis-direcciones').hidden = dirs.length < 2;
      if (dirs.length && !$('direccion').value) usar(dirs[0]);
      $('aviso-cuenta').hidden = false;
    }).catch(function () { /* sin cuentas en esta dirección */ });
  }

  // Si la persona vuelve con el botón Atrás, el botón debe funcionar de nuevo
  window.addEventListener('pageshow', function () { enCurso = null; $('enviar').disabled = false; $('enviar').textContent = 'Enviar cotización'; });

  recalcular();
})();
