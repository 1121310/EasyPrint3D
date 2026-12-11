/*
 * Mapa animado de Bogotá: dibuja la ciudad en SVG y anima la ruta desde la
 * Estación Universidades hasta la dirección que escribe la persona.
 * Todo ocurre en el navegador. Sin APIs, sin mapas de terceros.
 */
(function () {
  'use strict';
  var R = window.EPRuta, C = window.EP_CONFIG, S = window.EPSeguridad;
  var svg = document.getElementById('mapa');
  var form = document.getElementById('ruta-form');
  if (!svg || !form || !R || !C) return;

  var NS = 'http://www.w3.org/2000/svg';
  var ESC = 4; // unidades del SVG por número de calle/carrera
  var reducir = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var pesos = window.EPFormato.pesos;
  function $(id) { return document.getElementById(id); }
  function X(carrera) { return -carrera * ESC; }
  function Y(calle) { return -calle * ESC; }
  function nodo(tag, attrs, padre, texto) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (texto != null) n.textContent = texto;
    if (padre) padre.appendChild(n);
    return n;
  }
  // Los elementos SVG no respetan el atributo hidden: se ocultan con display
  function ver(n, si) { n.setAttribute('display', si ? 'inline' : 'none'); }
  function poli(pts) { return pts.map(function (p, i) { return (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1); }).join(''); }

  // ---------- Geografía estilizada ----------
  var CIUDAD = [[-3, 192], [20, 200], [60, 198], [95, 178], [122, 150], [130, 110], [122, 72], [132, 35], [124, -5],
    [112, -30], [104, -68], [72, -88], [30, -93], [6, -86], [-9, -62], [-11, -22], [-6, 18], [-4, 62], [-7, 104], [-6, 150]];
  var RIO = [[122, 205], [134, 150], [140, 108], [133, 72], [142, 34], [133, -6], [121, -32], [114, -70], [92, -100]];
  var VISTA_CIUDAD = { x: -575, y: -830, w: 640, h: 1230 };

  var capaCalles, capaAvenidas, capaEtiquetas, capaRuta, capaMarcas;
  var rutaFondo, rutaBrillo, rutaLinea, paquete, pin, origenG, etiquetas = [];

  function dibujarCiudad() {
    var defs = nodo('defs', {}, svg);
    var clip = nodo('clipPath', { id: 'mapa-ciudad' }, defs);
    nodo('path', { d: poli(CIUDAD) + 'Z' }, clip);

    // Cerros orientales: una franja ondulada al oriente de la ciudad
    var cerro = [];
    for (var c = 205; c >= -100; c -= 5) cerro.push([-8 - 6 * Math.sin(c / 17) - 3 * Math.sin(c / 7), c]);
    cerro = cerro.concat([[-40, -100], [-40, 205]]);
    nodo('path', { 'class': 'mapa__cerros', d: poli(cerro) + 'Z' }, svg);
    for (var r = 1; r <= 3; r++) {
      var curva = [];
      for (var c2 = 200; c2 >= -95; c2 -= 5) curva.push([-12 - r * 5 - 5 * Math.sin(c2 / 17 + r) - 2 * Math.sin(c2 / 6), c2]);
      nodo('path', { 'class': 'mapa__curva', d: poli(curva), 'vector-effect': 'non-scaling-stroke' }, svg);
    }

    nodo('path', { 'class': 'mapa__ciudad', d: poli(CIUDAD) + 'Z' }, svg);
    nodo('path', { 'class': 'mapa__rio', d: poli(RIO), 'vector-effect': 'non-scaling-stroke' }, svg);

    capaCalles = nodo('g', { 'class': 'mapa__calles', 'clip-path': 'url(#mapa-ciudad)' }, svg);
    var d = '';
    for (var k = -100; k <= 205; k += 5) d += 'M' + X(-20) + ' ' + Y(k) + 'H' + X(145);
    for (var j = -20; j <= 145; j += 5) d += 'M' + X(j) + ' ' + Y(-100) + 'V' + Y(205);
    nodo('path', { d: d, 'vector-effect': 'non-scaling-stroke' }, capaCalles);

    capaAvenidas = nodo('g', { 'class': 'mapa__avenidas', 'clip-path': 'url(#mapa-ciudad)' }, svg);
    R.CALLES.forEach(function (n) {
      nodo('path', { 'class': R.RAPIDAS_CALLE[n] ? 'rapida' : '', d: 'M' + X(-20) + ' ' + Y(n) + 'H' + X(145), 'vector-effect': 'non-scaling-stroke' }, capaAvenidas);
    });
    R.CARRERAS.forEach(function (n) {
      nodo('path', { 'class': R.RAPIDAS_CARRERA[n] ? 'rapida' : '', d: 'M' + X(n) + ' ' + Y(-100) + 'V' + Y(205), 'vector-effect': 'non-scaling-stroke' }, capaAvenidas);
    });

    capaEtiquetas = nodo('g', { 'class': 'mapa__etiquetas' }, svg);
    [[14, 150, 'Av. Caracas', 'v'], [30, -70, 'NQS', 'v'], [68, 120, 'Av. 68', 'v'], [72, -30, 'Av. Boyacá', 'v'], [45, 160, 'Autopista Norte', 'v'],
     [7, 185, 'Séptima', 'v'],
     [100, 26, 'Av. El Dorado', 'h'], [100, 80, 'Calle 80', 'h'], [60, 100, 'Calle 100', 'h'], [60, -22, 'Primero de Mayo', 'h'], [70, 170, 'Calle 170', 'h']
    ].forEach(function (e) {
      var t = nodo('text', { x: X(e[0]), y: Y(e[1]), 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, capaEtiquetas, e[2]);
      if (e[3] === 'v') t.setAttribute('transform', 'rotate(-90 ' + X(e[0]) + ' ' + Y(e[1]) + ')');
      etiquetas.push(t);
    });
    var cer = nodo('text', { 'class': 'mapa__etiqueta-cerros', x: X(-22), y: Y(60), 'text-anchor': 'middle', transform: 'rotate(-90 ' + X(-22) + ' ' + Y(60) + ')' }, capaEtiquetas, 'Cerros Orientales');
    etiquetas.push(cer);
    var rio = nodo('text', { 'class': 'mapa__etiqueta-rio', x: X(144), y: Y(70), 'text-anchor': 'middle', transform: 'rotate(-90 ' + X(144) + ' ' + Y(70) + ')' }, capaEtiquetas, 'Río Bogotá');
    etiquetas.push(rio);

    capaRuta = nodo('g', { 'class': 'mapa__ruta' }, svg);
    rutaFondo = nodo('path', { 'class': 'mapa__ruta-fondo' }, capaRuta);
    rutaBrillo = nodo('path', { 'class': 'mapa__ruta-brillo' }, capaRuta);
    rutaLinea = nodo('path', { 'class': 'mapa__ruta-linea' }, capaRuta);

    capaMarcas = nodo('g', {}, svg);
    var o = C.origenRutas;
    origenG = nodo('g', { 'class': 'mapa__origen' }, capaMarcas);
    var oi = nodo('g', { 'class': 'escalable' }, origenG);
    nodo('circle', { 'class': 'mapa__onda', r: 10 }, oi);
    nodo('circle', { 'class': 'mapa__onda mapa__onda--2', r: 10 }, oi);
    nodo('rect', { x: -9, y: -9, width: 18, height: 18, rx: 5 }, oi);
    nodo('text', { x: 0, y: 1, 'text-anchor': 'middle', 'dominant-baseline': 'middle', 'class': 'mapa__origen-letra' }, oi, 'U');
    nodo('text', { x: 15, y: 4, 'class': 'mapa__nombre' }, oi, o.nombre);
    origenG.setAttribute('transform', 'translate(' + X(o.carrera) + ' ' + Y(o.calle) + ')');

    pin = nodo('g', { 'class': 'mapa__pin' }, capaMarcas);
    var pi = nodo('g', { 'class': 'escalable' }, pin);
    nodo('circle', { 'class': 'mapa__llegada', r: 8 }, pi);
    nodo('circle', { 'class': 'mapa__llegada mapa__llegada--2', r: 8 }, pi);
    var cae = nodo('g', { 'class': 'mapa__pin-cuerpo' }, pi);
    nodo('path', { d: 'M0 0C-3-7-11-11-11-20a11 11 0 1 1 22 0c0 9-8 13-11 20z' }, cae);
    nodo('circle', { cx: 0, cy: -20, r: 4.2, 'class': 'mapa__pin-centro' }, cae);
    ver(pin, false);

    paquete = nodo('g', { 'class': 'mapa__paquete' }, capaMarcas);
    var pq = nodo('g', { 'class': 'escalable' }, paquete);
    nodo('circle', { r: 14, 'class': 'mapa__paquete-halo' }, pq);
    nodo('rect', { x: -8, y: -8, width: 16, height: 16, rx: 2.5 }, pq);
    nodo('path', { d: 'M-8-2H8M0-8v6', 'class': 'mapa__paquete-cinta' }, pq);
    ver(paquete, false);
  }

  // ---------- Cámara (viewBox) ----------
  var vista = { x: VISTA_CIUDAD.x, y: VISTA_CIUDAD.y, w: VISTA_CIUDAD.w, h: VISTA_CIUDAD.h };
  function aplicarVista() {
    svg.setAttribute('viewBox', vista.x.toFixed(2) + ' ' + vista.y.toFixed(2) + ' ' + vista.w.toFixed(2) + ' ' + vista.h.toFixed(2));
    // Mantiene textos y marcas del mismo tamaño en pantalla aunque la cámara se acerque
    var px = svg.getBoundingClientRect();
    var k = Math.max(vista.w / Math.max(px.width, 1), vista.h / Math.max(px.height, 1));
    svg.style.setProperty('--k', k);
    var tam = (12 * k).toFixed(2);
    etiquetas.forEach(function (t) { t.setAttribute('font-size', tam); });
    svg.querySelectorAll('.escalable').forEach(function (g) { g.setAttribute('transform', 'scale(' + k.toFixed(3) + ')'); });
    if (rutaLinea) {
      rutaLinea.setAttribute('stroke-width', (4 * k).toFixed(2));
      rutaBrillo.setAttribute('stroke-width', (13 * k).toFixed(2));
      rutaFondo.setAttribute('stroke-width', (2 * k).toFixed(2));
      rutaFondo.setAttribute('stroke-dasharray', (2 * k).toFixed(2) + ' ' + (6 * k).toFixed(2));
    }
  }
  function encuadre(pts) {
    var xs = pts.map(function (p) { return X(p[0]); }), ys = pts.map(function (p) { return Y(p[1]); });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var caja = svg.getBoundingClientRect(), asp = caja.width / Math.max(caja.height, 1);
    var w = Math.max(x1 - x0, 60), h = Math.max(y1 - y0, 60);
    w = w * 1.4 + 160; h = h * 1.3 + 60; // margen extra a la derecha para el nombre de la estación
    if (w / h > asp) h = w / asp; else w = h * asp;
    return { x: (x0 + x1) / 2 - w / 2 + 45, y: (y0 + y1) / 2 - h / 2 - h * 0.03, w: w, h: h };
  }

  function suave(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function suaveSeno(t) { return -(Math.cos(Math.PI * t) - 1) / 2; }

  var animando = 0;
  function tween(ms, paso, fin) {
    var id = ++animando, t0 = null;
    function f(t) {
      if (id !== animando) return;
      if (t0 === null) t0 = t;
      var p = Math.min(1, (t - t0) / ms);
      paso(p);
      if (p < 1) requestAnimationFrame(f); else if (fin) fin();
    }
    requestAnimationFrame(f);
  }
  function moverCamara(destino, ms, fin) {
    var a = { x: vista.x, y: vista.y, w: vista.w, h: vista.h };
    if (reducir) { vista = destino; aplicarVista(); return fin && fin(); }
    tween(ms, function (p) {
      var e = suave(p);
      vista = { x: a.x + (destino.x - a.x) * e, y: a.y + (destino.y - a.y) * e, w: a.w + (destino.w - a.w) * e, h: a.h + (destino.h - a.h) * e };
      aplicarVista();
    }, fin);
  }

  // ---------- Animación de la ruta ----------
  function contar(el, hasta, ms) {
    if (reducir) { el.textContent = hasta.toFixed(1).replace('.', ','); return; }
    var t0 = performance.now();
    (function f(t) {
      var p = Math.min(1, (t - t0) / ms);
      el.textContent = (hasta * suave(p)).toFixed(1).replace('.', ',');
      if (p < 1) requestAnimationFrame(f);
    })(t0);
  }

  function mostrarResultado(dir, ruta) {
    var caja = $('ruta-resultado');
    $('ruta-destino').textContent = dir.texto;
    $('ruta-vias').textContent = 'Por ' + ruta.vias.join(', ');
    caja.hidden = false;
    caja.classList.remove('aparece'); void caja.offsetWidth; caja.classList.add('aparece');
    contar($('ruta-km'), ruta.km, 900);
    var ins = $('mapa-insignia');
    ins.textContent = ruta.km.toFixed(1).replace('.', ',') + ' km desde ' + C.origenRutas.nombre;
    ins.hidden = false;
    ins.classList.remove('aparece'); void ins.offsetWidth; ins.classList.add('aparece');
    svg.setAttribute('aria-label', 'Ruta de ' + ruta.km.toFixed(1).replace('.', ',') + ' kilómetros desde ' + C.origenRutas.nombre + ' hasta ' + dir.texto + ' por ' + ruta.vias.join(', '));
    try { sessionStorage.setItem('ep3d_direccion', dir.texto); } catch (e) { /* sin almacenamiento */ }
  }

  function animarRuta(dir) {
    var ruta = R.trazarRuta(C.origenRutas, dir);
    var d = poli(ruta.puntos);
    [rutaFondo, rutaBrillo, rutaLinea].forEach(function (p) { p.setAttribute('d', d); });
    var L = rutaLinea.getTotalLength();
    [rutaBrillo, rutaLinea].forEach(function (p) { p.style.strokeDasharray = L + ' ' + L; p.style.strokeDashoffset = L; });
    rutaFondo.classList.remove('visible');
    ver(pin, false); pin.classList.remove('llego');
    ver(paquete, false);
    var fin = ruta.puntos[ruta.puntos.length - 1];
    pin.setAttribute('transform', 'translate(' + X(fin[0]) + ' ' + Y(fin[1]) + ')');
    $('ruta-resultado').hidden = true;
    $('mapa-insignia').hidden = true;

    function llegar() {
      ver(paquete, false);
      ver(pin, true);
      void pin.getBoundingClientRect();
      pin.classList.add('llego');
      svg.classList.add('con-ruta');
      mostrarResultado(dir, ruta);
    }

    if (reducir) {
      vista = encuadre(ruta.puntos.concat([[C.origenRutas.carrera, C.origenRutas.calle]]));
      aplicarVista();
      [rutaBrillo, rutaLinea].forEach(function (p) { p.style.strokeDashoffset = 0; });
      rutaFondo.classList.add('visible');
      return llegar();
    }

    // 1) La cámara se acerca a la ruta  2) la ruta se dibuja y el paquete la recorre  3) llega
    moverCamara(encuadre(ruta.puntos.concat([[C.origenRutas.carrera, C.origenRutas.calle]])), 1100, function () {
      rutaFondo.classList.add('visible');
      ver(paquete, true);
      var dur = Math.min(3200, 1300 + L * 1.6);
      tween(dur, function (p) {
        var e = suaveSeno(p), largo = L * e;
        rutaLinea.style.strokeDashoffset = L - largo;
        rutaBrillo.style.strokeDashoffset = L - largo;
        var q = rutaLinea.getPointAtLength(largo);
        paquete.setAttribute('transform', 'translate(' + q.x.toFixed(1) + ' ' + q.y.toFixed(1) + ')');
      }, llegar);
    });
  }

  // ---------- Formulario ----------
  function trazar(texto) {
    var err = $('ruta-error');
    err.textContent = '';
    $('ruta-direccion').removeAttribute('aria-invalid');
    var limpio = S ? S.limpiarTexto(texto, 80) : String(texto).slice(0, 80);
    if (S && S.pareceMalicioso(limpio)) { err.textContent = 'Escribe solo la dirección, sin código.'; return; }
    var dir = R.leerDireccion(limpio);
    if (!dir.ok) {
      err.textContent = dir.error;
      $('ruta-direccion').setAttribute('aria-invalid', 'true');
      return;
    }
    // En celular el mapa queda debajo del formulario: lo trae a la vista
    var caja = svg.parentNode.getBoundingClientRect();
    if (caja.top > window.innerHeight * 0.6 || caja.bottom < 0) {
      svg.parentNode.scrollIntoView({ behavior: reducir ? 'auto' : 'smooth', block: 'start' });
      setTimeout(function () { animarRuta(dir); }, reducir ? 0 : 450);
    } else animarRuta(dir);
  }

  form.addEventListener('submit', function (e) { e.preventDefault(); trazar($('ruta-direccion').value); });
  document.querySelectorAll('[data-dir]').forEach(function (b) {
    b.addEventListener('click', function () { $('ruta-direccion').value = b.getAttribute('data-dir'); trazar(b.getAttribute('data-dir')); });
  });
  $('ruta-ciudad').addEventListener('click', function () {
    $('ruta-resultado').hidden = true;
    $('mapa-insignia').hidden = true;
    ver(pin, false); ver(paquete, false);
    [rutaBrillo, rutaLinea].forEach(function (p) { p.style.strokeDashoffset = rutaLinea.getTotalLength(); });
    rutaFondo.classList.remove('visible');
    svg.classList.remove('con-ruta');
    moverCamara(VISTA_CIUDAD, 900);
  });

  // Precios de Bogotá desde config.js
  document.querySelectorAll('[data-zona-precio]').forEach(function (n) {
    var z = C.zonasEnvio[n.getAttribute('data-zona-precio')];
    if (z) n.textContent = pesos(z.base);
  });
  document.querySelectorAll('[data-zona-dias]').forEach(function (n) {
    var z = C.zonasEnvio[n.getAttribute('data-zona-dias')];
    if (z) n.textContent = z.dias;
  });

  dibujarCiudad();
  aplicarVista();
  if ('ResizeObserver' in window) new ResizeObserver(aplicarVista).observe(svg);
})();
