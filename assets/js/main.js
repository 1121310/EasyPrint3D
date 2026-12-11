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
      if (z.publico === false) {
        caja.setAttribute('data-espera', 'true');
        caja.appendChild(el('p', { 'class': 'zona__precio' }, 'Por confirmar'));
        caja.appendChild(el('p', { 'class': 'zona__dias' }, 'Te cotizamos el envío por correo'));
      } else {
        caja.appendChild(el('p', { 'class': 'zona__precio' }, 'Desde ' + pesos.format(z.base)));
        caja.appendChild(el('p', { 'class': 'zona__dias' }, z.dias));
      }
      if (k !== 'bogota') caja.appendChild(el('p', { 'class': 'zona__deptos' }, (porZona[k] || []).sort().join(', ')));
      zonas.appendChild(caja);
    });
  }

  // Asistente: ¿qué material pedir?
  var formElegir = document.getElementById('elegir-form');
  if (C && formElegir) {
    var RAZONES = {
      tpu: 'Es flexible como el caucho: ideal para fundas, topes, empaques y piezas que reciben golpes.',
      abs: 'Aguanta hasta unos 95 °C sin deformarse, así que sirve dentro de un carro al sol o cerca de motores.',
      petg: 'Resiste la humedad, el sol y el uso diario sin volverse quebradizo. Es el más equilibrado para piezas funcionales.',
      pla: 'Da el mejor detalle y es el más económico. Perfecto para piezas que no estarán al sol ni al calor.'
    };
    var recomendar = function () {
      var v = function (n) { var r = formElegir.querySelector('input[name="' + n + '"]:checked'); return r ? r.value : ''; };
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

  // Precio del envío express y escalones de descuento
  if (C) {
    var escalones = document.getElementById('escalones');
    if (escalones) {
      C.descuentos.slice().reverse().forEach(function (d, i) {
        var li = el('li', { 'class': 'escalon escalon--' + (i + 1) });
        li.appendChild(el('strong', null, Math.round(d.porcentaje * 100) + ' %'));
        li.appendChild(el('span', null, 'desde ' + d.desde + ' piezas'));
        escalones.appendChild(li);
      });
    }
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
