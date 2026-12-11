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

  // Tabla de materiales (precios salen de config.js)
  var cuerpoMateriales = document.getElementById('tabla-materiales');
  if (C && cuerpoMateriales) {
    Object.keys(C.materiales).forEach(function (k) {
      var m = C.materiales[k];
      var fila = el('tr');
      fila.appendChild(el('th', { scope: 'row' }, m.nombre));
      fila.appendChild(el('td', { 'data-etiqueta': 'Ideal para' }, m.uso));
      fila.appendChild(el('td', { 'data-etiqueta': 'Calor' }, m.calor));
      fila.appendChild(el('td', { 'data-etiqueta': 'Acabado' }, m.acabado));
      fila.appendChild(el('td', { 'class': 'num', 'data-etiqueta': 'Precio' }, pesos.format(m.precioGramo) + ' / g'));
      cuerpoMateriales.appendChild(fila);
    });
  }

  // Zonas de envío
  var zonas = document.getElementById('zonas');
  if (C && zonas) {
    var porZona = {};
    Object.keys(C.departamentos).forEach(function (d) {
      var z = C.departamentos[d];
      (porZona[z] = porZona[z] || []).push(d);
    });
    ['bogota', 'centro', 'nacional', 'especial'].forEach(function (k) {
      var z = C.zonasEnvio[k];
      var caja = el('div', { 'class': 'zona' });
      caja.appendChild(el('h3', null, z.nombre));
      caja.appendChild(el('p', { 'class': 'zona__precio' }, 'Desde ' + pesos.format(z.base)));
      caja.appendChild(el('p', { 'class': 'zona__dias' }, z.dias));
      if (k !== 'bogota') caja.appendChild(el('p', { 'class': 'zona__deptos' }, (porZona[k] || []).sort().join(', ')));
      zonas.appendChild(caja);
    });
  }

  // Videos: no se reproducen si la persona prefiere menos movimiento,
  // y se pausan cuando no están en pantalla (ahorra datos y batería).
  var reducir = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var videos = document.querySelectorAll('video[data-auto]');
  if (reducir) {
    videos.forEach(function (v) { v.removeAttribute('autoplay'); v.pause(); v.setAttribute('controls', ''); });
  } else if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (e) {
        if (e.isIntersecting) { var p = e.target.play(); if (p && p.catch) p.catch(function () {}); }
        else e.target.pause();
      });
    }, { threshold: 0.2 });
    videos.forEach(function (v) { io.observe(v); });
  }
})();
