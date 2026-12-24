/* EasyPrint3D — comportamiento común de todas las páginas.
   Regla de seguridad: nunca se usa innerHTML con datos; todo se crea con textContent. */
(function () {
  'use strict';
  var C = window.EP_CONFIG;
  document.documentElement.classList.add('js');

  var pesos = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
  window.EPFormato = { pesos: function (n) { return pesos.format(n); } };

  function el(tag, attrs, texto) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (texto != null) n.textContent = texto;
    return n;
  }
  window.EPel = el;

  // Menú móvil
  var boton = document.querySelector('.menu-boton');
  var menu = document.getElementById('menu');
  if (boton && menu) {
    menu.setAttribute('data-abierto', 'false');
    boton.addEventListener('click', function () {
      var abierto = boton.getAttribute('aria-expanded') === 'true';
      boton.setAttribute('aria-expanded', String(!abierto));
      menu.setAttribute('data-abierto', String(!abierto));
    });
    menu.addEventListener('click', function (e) {
      if (e.target.tagName === 'A') { boton.setAttribute('aria-expanded', 'false'); menu.setAttribute('data-abierto', 'false'); }
    });
  }

  // Año del pie de página
  document.querySelectorAll('[data-anio]').forEach(function (n) { n.textContent = String(new Date().getFullYear()); });

  // Enlaces de Instagram y WhatsApp desde la configuración
  if (C) {
    document.querySelectorAll('[data-instagram]').forEach(function (a) {
      a.href = 'https://www.instagram.com/' + encodeURIComponent(C.negocio.instagram) + '/';
      if (!a.textContent.trim()) a.textContent = '@' + C.negocio.instagram;
    });
    document.querySelectorAll('[data-whatsapp]').forEach(function (a) {
      if (/^\d{10,15}$/.test(C.negocio.whatsapp)) {
        a.href = 'https://wa.me/' + C.negocio.whatsapp;
        a.hidden = false;
      } else {
        (a.closest('li') || a).hidden = true;
      }
    });
  }

  // Una pieza de capas apiladas: cada capa hecha es una etapa cumplida
  window.EPCapas = function (hechas, total) {
    var caja = el('div', { 'class': 'capas', 'aria-hidden': 'true' });
    for (var i = 0; i < total; i++) caja.appendChild(el('span', i < hechas ? { 'data-hecha': '' } : null));
    return caja;
  };
  function svg(tag, attrs, padre) {
    var n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (padre) padre.appendChild(n);
    return n;
  }

  // Cara triste impresa en rojo, para los pedidos cancelados
  window.EPTriste = function (grande) {
    var caja = el('div', { 'class': 'triste', role: 'img', 'aria-label': 'Cara triste: pedido cancelado' });
    if (grande && window.EPTriste3D) {
      var lienzo = el('canvas');
      if (window.EPTriste3D(lienzo)) { caja.appendChild(lienzo); caja.classList.add('triste--3d'); return caja; }
    }
    var s = svg('svg', { viewBox: '-100 -92 200 184', 'aria-hidden': 'true' });
    var n = 11, h = 172 / n;
    for (var i = 0; i < n; i++) {
      var y = 86 - (i + 0.5) * h, w = Math.sqrt(90 * 90 - y * y);
      svg('rect', { x: -w, y: y - h * 0.45, width: w * 2, height: h * 0.9, rx: h * 0.45, 'class': 'triste__capa' }, s);
    }
    svg('path', { d: 'M-28-22v13M28-22v13M-23 40Q0 20 23 40', 'class': 'triste__gesto' }, s);
    caja.appendChild(s);
    return caja;
  };

  // Materiales: el largo del cordón es la temperatura que aguanta (datos de config.js)
  var listaMateriales = document.getElementById('materiales-lista');
  if (C && listaMateriales) {
    var grados = function (m) { return Number((m.calor.match(/\d+/) || [0])[0]); };
    var tope = Math.max.apply(null, Object.keys(C.materiales).map(function (k) { return grados(C.materiales[k]); }));
    Object.keys(C.materiales).forEach(function (k) {
      var m = C.materiales[k], a = el('a', { 'class': 'material' });
      a.href = 'cotizar.html?material=' + k;
      a.appendChild(el('span', { 'class': 'material__nombre' }, m.nombre));
      var pista = el('span', { 'class': 'material__cordon' }), c = el('span', null, grados(m) + ' °C');
      c.style.width = (grados(m) / tope * 100) + '%';
      pista.appendChild(c);
      a.appendChild(pista);
      a.appendChild(el('span', { 'class': 'material__precio' }, pesos.format(m.precioGramo) + ' / g'));
      a.appendChild(el('span', { 'class': 'material__uso' }, m.uso + '. ' + m.acabado + '.'));
      a.appendChild(el('span', { 'class': 'material__pedir' }, 'Cotizar'));
      listaMateriales.appendChild(a);
    });
  }

  // Zonas de envío
  var zonas = document.getElementById('zonas');
  if (C && zonas) {
    var porZona = {};
    Object.keys(C.departamentos).forEach(function (d) { var z = C.departamentos[d]; (porZona[z] = porZona[z] || []).push(d); });
    ['recoger', 'bogota', 'express', 'centro', 'nacional', 'especial'].forEach(function (k) {
      var z = C.zonasEnvio[k], caja = el('div', { 'class': 'zona' });
      caja.appendChild(el('h4', null, z.nombre));
      if (z.publico === false) {
        caja.setAttribute('data-espera', 'true');
        caja.appendChild(el('p', { 'class': 'zona__precio' }, 'Por confirmar'));
        caja.appendChild(el('p', null, (porZona[k] || []).sort(function (x, y) { return x.localeCompare(y, 'es'); }).join(', ')));
      } else {
        caja.appendChild(el('p', { 'class': 'zona__precio' }, z.base ? 'Desde ' + pesos.format(z.base) : 'Gratis'));
        caja.appendChild(el('p', null, z.dias));
      }
      zonas.appendChild(caja);
    });
  }

  // La frase que recomienda material
  var formElegir = document.getElementById('elegir-form');
  if (C && formElegir) {
    var RAZONES = {
      tpu: 'Se dobla como el caucho y vuelve a su forma. Sirve para fundas, topes y empaques.',
      abs: 'Aguanta hasta unos 95 °C sin deformarse, así que va bien cerca de motores o dentro del carro.',
      petg: 'Resiste agua, sol y uso diario sin volverse quebradizo. Es el más equilibrado para piezas que trabajan.',
      pla: 'Da el mejor detalle y es el más económico, siempre que la pieza no esté al sol ni al calor.'
    };
    var recomendar = function () {
      var v = function (n) { return formElegir.elements[n].value; };
      var mat = v('flexible') === 'si' ? 'tpu'
        : v('lugar') === 'calor' ? 'abs'
        : (v('lugar') === 'exterior' || v('prioridad') === 'uso') ? 'petg' : 'pla';
      var m = C.materiales[mat];
      document.getElementById('rec-material').textContent = m.nombre;
      document.getElementById('rec-razon').textContent = RAZONES[mat] + ' Desde ' + pesos.format(m.precioGramo) + ' por gramo.';
      var b = document.getElementById('rec-boton');
      b.textContent = 'Cotizar en ' + m.nombre;
      b.href = 'cotizar.html?material=' + mat;
      var caja = document.getElementById('recomendacion');
      caja.classList.remove('recomendacion--nueva'); void caja.offsetWidth; caja.classList.add('recomendacion--nueva');
    };
    formElegir.addEventListener('change', recomendar);
    formElegir.addEventListener('submit', function (e) { e.preventDefault(); });
    recomendar();
  }

  // Descuentos: se dibujan tantos cubos como piezas pide cada escalón
  var escalones = document.getElementById('escalones');
  if (C && escalones) {
    C.descuentos.slice().reverse().forEach(function (d) {
      var li = el('li', { 'class': 'escalon' });
      var base = d.desde >= 25 ? 3 : 2, puestos = [], z = 0;
      while (puestos.length < d.desde) {
        for (var y = 0; y < base; y++) for (var x = 0; x < base; x++) if (puestos.length < d.desde) puestos.push([x, y, z]);
        z++;
      }
      var L = 26, k = L * 0.866, alto = base * L + z * L + 6;
      var s = svg('svg', { viewBox: (-3 * k - 3) + ' ' + (-z * L - 3) + ' ' + (6 * k + 6) + ' ' + alto, 'aria-hidden': 'true' });
      puestos.forEach(function (p, n) {
        var cubo = svg('g', { 'class': 'cubo' }, s);
        cubo.style.animationDelay = (n * 0.045).toFixed(3) + 's';
        var cx = (p[0] - p[1]) * k, cy = (p[0] + p[1]) * L / 2 - p[2] * L, q = function (a) { return a.map(function (o) { return (cx + o[0]) + ',' + (cy + o[1]); }).join(' '); };
        svg('polygon', { 'class': 'cubo-a', points: q([[0, -L], [k, -L / 2], [0, 0], [-k, -L / 2]]) }, cubo);
        svg('polygon', { 'class': 'cubo-b', points: q([[-k, -L / 2], [0, 0], [0, L], [-k, L / 2]]) }, cubo);
        svg('polygon', { 'class': 'cubo-c', points: q([[k, -L / 2], [0, 0], [0, L], [k, L / 2]]) }, cubo);
      });
      li.appendChild(s);
      li.appendChild(el('strong', null, '−' + Math.round(d.porcentaje * 100) + ' %'));
      li.appendChild(el('span', null, 'desde ' + d.desde + ' piezas'));
      escalones.appendChild(li);
    });
  }

  // Materiales, cubos y mapa entran con movimiento la primera vez que se ven
  if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    var oe = new IntersectionObserver(function (vistas) {
      vistas.forEach(function (v) {
        if (!v.isIntersecting) return;
        v.target.classList.remove('espera'); v.target.classList.add('entra');
        oe.unobserve(v.target);
      });
    }, { threshold: 0.25 });
    document.querySelectorAll('.materiales, .escalones, .mapa-caja').forEach(function (n) { n.classList.add('espera'); oe.observe(n); });
  }

  // ---------- Más movimiento (solo en las páginas de clientes, y nunca si la persona pidió menos) ----------
  if ('IntersectionObserver' in window && !document.querySelector('.pagina-panel') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    // Los títulos se imprimen de abajo hacia arriba y las piezas de cada lista van llegando una tras otra
    var ot = new IntersectionObserver(function (e) { e.forEach(function (v) { if (v.isIntersecting) { v.target.classList.add('visto'); ot.unobserve(v.target); } }); }, { threshold: 0.2, rootMargin: '0px 0px -6% 0px' });
    document.querySelectorAll('.seccion h2:not(.solo-lectores), .cabeza h1, .tarifas h3, .express h2, .pregunta h2').forEach(function (n) { n.classList.add('se-imprime'); ot.observe(n); });
    document.querySelectorAll('.entrada, .regla, .zona, .preguntas details, .frase, .maquina video, .rastreo__ayuda > *, .volumen .boton').forEach(function (n) {
      var i = Array.prototype.indexOf.call(n.parentNode.children, n);
      n.classList.add('brota'); n.style.setProperty('--i', Math.min(i, 6)); ot.observe(n);
    });
    document.querySelectorAll('.regla path:not(.r-lleno)').forEach(function (p) { p.setAttribute('pathLength', '1'); });

    // Un cordón de filamento bajo la barra muestra cuánto llevas de la página
    var barra = document.querySelector('.barra');
    if (barra) {
      var cordon = el('div', { 'class': 'avance', 'aria-hidden': 'true' }), pend = false;
      cordon.appendChild(el('span')); barra.appendChild(cordon);
      var medir = function () { pend = false; var t = document.documentElement.scrollHeight - innerHeight; cordon.style.setProperty('--p', t > 200 ? Math.min(1, scrollY / t).toFixed(4) : 0); };
      window.addEventListener('scroll', function () { if (!pend) { pend = true; requestAnimationFrame(medir); } }, { passive: true });
      window.addEventListener('resize', medir); medir();
    }
    // Cuando cambia un precio, da un saltico
    document.querySelectorAll('.resumen__total output, .barra-total output').forEach(function (o) {
      new MutationObserver(function () { o.classList.remove('cambio'); void o.offsetWidth; o.classList.add('cambio'); }).observe(o, { childList: true, characterData: true, subtree: true });
    });
  }

  // El hilo del proceso se dibuja al llegar a él
  var hilo = document.getElementById('hilo');
  if (hilo && 'IntersectionObserver' in window) {
    hilo.setAttribute('data-dibujar', 'no');
    var oh = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { hilo.setAttribute('data-dibujar', 'si'); oh.disconnect(); } }, { threshold: 0.25 });
    oh.observe(hilo);
  }

  // Videos: se descargan solo al llegar a ellos y se pausan fuera de pantalla.
  // Con menos movimiento o ahorro de datos no arrancan solos: queda la foto y el botón de reproducir.
  var reducir = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var videos = document.querySelectorAll('video[data-auto]');
  var ahorro = navigator.connection && navigator.connection.saveData;
  if (reducir || ahorro || !('IntersectionObserver' in window)) {
    videos.forEach(function (v) { v.setAttribute('controls', ''); });
  } else {
    var io = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (e) {
        if (e.isIntersecting) { var p = e.target.play(); if (p && p.catch) p.catch(function () {}); }
        else e.target.pause();
      });
    }, { threshold: 0.2 });
    videos.forEach(function (v) { io.observe(v); });
  }
})();
