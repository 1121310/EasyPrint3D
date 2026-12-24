/* EasyPrint3D — gráficas del panel. SVG hecho a mano, sin librerías. Una sola serie por gráfica. */
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  var el = window.EPel, num = new Intl.NumberFormat('es-CO');
  var pct = new Intl.NumberFormat('es-CO', { style: 'percent', maximumFractionDigits: 1 });
  var dia = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  var NOMBRES = { index: 'Inicio', cotizar: 'Cotizar', pedido: 'Ver mi pedido', gracias: 'Cotización enviada', cuenta: 'Entrar o crear cuenta',
    'mi-cuenta': 'Mi cuenta', '404': 'Página no encontrada' };
  var paises; try { paises = new Intl.DisplayNames(['es'], { type: 'region' }); } catch (e) { paises = null; }

  function svg(tag, attrs, texto) {
    var n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (texto != null) n.textContent = texto;
    return n;
  }
  function vacia(caja, texto) { caja.appendChild(el('p', { 'class': 'grafica__vacia' }, texto || 'Aún no hay datos en este periodo.')); }

  // Escala con números redondos y enteros
  function techo(max) {
    var paso = Math.pow(10, Math.floor(Math.log10(Math.max(1, max / 4))));
    var m = [1, 2, 5, 10].filter(function (x) { return x * paso * 4 >= max; })[0] || 10;
    return Math.max(1, m * paso) * 4;
  }

  function columnas(id, datos, rotulo, cada) {
    var caja = $(id);
    caja.textContent = '';
    var max = Math.max.apply(null, datos.map(function (d) { return d.valor; }));
    if (!max) { vacia(caja); return; }
    var W = Math.max(300, caja.clientWidth || 800), H = 220, izq = 40, abajo = 26, arriba = 16;
    var t = techo(max), alto = H - abajo - arriba, banda = (W - izq) / datos.length;
    var ancho = Math.max(1, Math.min(24, banda - 2));
    var s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, role: 'img', 'aria-label': rotulo });
    for (var i = 0; i <= 4; i++) {
      var y = arriba + alto - alto * i / 4;
      s.appendChild(svg('line', { x1: izq, x2: W, y1: y, y2: y, 'class': i ? 'g-rejilla' : 'g-base' }));
      s.appendChild(svg('text', { x: izq - 8, y: y + 4, 'text-anchor': 'end', 'class': 'g-texto' }, num.format(t * i / 4)));
    }
    var globo = el('div', { 'class': 'globo', role: 'status' });
    globo.hidden = true;
    datos.forEach(function (d, i) {
      var x = izq + banda * i + (banda - ancho) / 2, h = alto * d.valor / t, y0 = arriba + alto, r = Math.min(4, ancho / 2, h);
      var g = svg('g', { 'class': 'g-columna' });
      g.appendChild(svg('rect', { x: izq + banda * i, y: arriba, width: banda, height: alto, 'class': 'g-zona' }));
      if (h > 0) g.appendChild(svg('path', { 'class': 'g-marca', d: 'M' + x + ' ' + y0 + 'V' + (y0 - h + r) + 'q0 ' + -r + ' ' + r + ' ' + -r +
        'h' + (ancho - 2 * r) + 'q' + r + ' 0 ' + r + ' ' + r + 'V' + y0 + 'Z' }));
      g.addEventListener('pointerenter', function () {
        globo.textContent = d.nombre + ': ' + d.detalle;
        globo.hidden = false;
        var mitad = globo.offsetWidth / 2, centro = (x + ancho / 2) * caja.clientWidth / W;
        globo.style.left = Math.min(Math.max(centro, mitad), caja.clientWidth - mitad) + 'px';
      });
      s.appendChild(g);
      if (i % cada === 0 && izq + banda * i + 24 < W) s.appendChild(svg('text', { x: izq + banda * (i + .5), y: H - 6, 'text-anchor': 'middle', 'class': 'g-texto' }, d.corto || d.nombre));
    });
    s.addEventListener('pointerleave', function () { globo.hidden = true; });
    caja.appendChild(s);
    caja.appendChild(globo);
  }

  // Barras horizontales: nombre, barra y un número
  function barras(id, datos, vacio) {
    var caja = $(id);
    caja.textContent = '';
    var max = Math.max.apply(null, [0].concat(datos.map(function (d) { return d.valor; })));
    if (!max) { vacia(caja, vacio); return; }
    var ul = el('ul', { 'class': 'barras' });
    datos.forEach(function (d) {
      var li = el('li', d.detalle ? { title: d.detalle } : null);
      li.appendChild(el('span', { 'class': 'barras__nombre' }, d.nombre));
      var pista = el('span', { 'class': 'barras__pista', 'aria-hidden': 'true' }), b = el('span', { 'class': 'barras__marca' });
      b.style.width = (d.valor / max * 100) + '%';
      pista.appendChild(b);
      li.appendChild(pista);
      li.appendChild(el('span', { 'class': 'barras__valor' }, num.format(d.valor)));
      if (d.detalle) li.appendChild(el('span', { 'class': 'barras__detalle' }, d.detalle));
      ul.appendChild(li);
    });
    caja.appendChild(ul);
  }

  var ultimo = null;
  function graficasAnchas(r) {
    var W = $('graf-dias').clientWidth || 800;
    columnas('graf-dias', r.serie.map(function (d) {
      var f = dia.format(new Date(d.dia + 'T12:00:00Z'));
      return { nombre: f, valor: d.visitantes, detalle: num.format(d.visitantes) + ' visitantes, ' + num.format(d.vistas) + ' páginas vistas' };
    }), 'Visitantes por día, últimos ' + r.dias + ' días', Math.max(1, Math.ceil(r.dias / Math.max(3, Math.floor(W / 80)))));
    columnas('graf-horas', r.horas.map(function (v, h) {
      return { nombre: (h % 12 || 12) + (h < 12 ? ' a. m.' : ' p. m.'), corto: (h % 12 || 12) + (h < 12 ? ' a. m.' : ' p. m.'), valor: v, detalle: num.format(v) + ' páginas vistas' };
    }), 'Páginas vistas por hora del día, hora de Bogotá', W < 600 ? 6 : 3);
  }

  function pintar(r) {
    ultimo = r;
    $('est-visitantes').textContent = num.format(r.visitantes);
    $('est-vistas').textContent = num.format(r.vistas);
    $('est-envios').textContent = num.format(r.embudo.envio);
    $('est-conversion').textContent = r.visitantes ? pct.format(r.embudo.envio / r.visitantes) : '0 %';
    $('est-cuentas').textContent = num.format(r.cuentasNuevas);
    $('est-rutas').textContent = num.format(r.rutas);
    var c = r.visitantesAntes ? (r.visitantes - r.visitantesAntes) / r.visitantesAntes : null;
    $('est-cambio').textContent = c === null ? '' : (c >= 0 ? '+' : '−') + pct.format(Math.abs(c)) + ' frente a los ' + r.dias + ' días anteriores';
    $('est-nota').textContent = (r.desde ? 'Midiendo desde el ' + dia.format(new Date(r.desde + 'T12:00:00Z')) + '. ' : '') +
      'Quien vuelve otro día cuenta de nuevo. Tus visitas como administrador no cuentan.';
    // Lo importante, en una frase
    $('est-frase').textContent = r.visitantes ? num.format(r.visitantes) + (r.visitantes === 1 ? ' visitante y ' : ' visitantes y ') + num.format(r.embudo.envio) + (r.embudo.envio === 1 ? ' cotización' : ' cotizaciones') : 'Aún no hay visitas en este periodo';
    var pico = r.horas.indexOf(Math.max.apply(null, r.horas)), f1 = r.fuentes[0];
    var hora = function (h) { return (h % 12 || 12) + (h < 12 ? ' a. m.' : ' p. m.'); };
    $('est-bajada').textContent = !r.visitantes ? 'Abre la página desde un celular sin iniciar sesión para probar.' :
      (f1.nombre === 'Directo' ? 'Llegan sobre todo escribiendo la dirección' : 'Llegan sobre todo desde ' + f1.nombre) + ', con más movimiento a las ' + hora(pico);
    var e = r.embudo, de = function (a, b, t) { return b ? pct.format(a / b) + ' ' + t : ''; };
    barras('graf-embudo', [
      { nombre: 'Visitaron la página', valor: r.visitantes },
      { nombre: 'Abrieron el cotizador', valor: e.cotizador, detalle: de(e.cotizador, r.visitantes, 'de los visitantes') },
      { nombre: 'Subieron un archivo', valor: e.archivo, detalle: de(e.archivo, e.cotizador, 'de quienes abrieron el cotizador') },
      { nombre: 'Enviaron la cotización', valor: e.envio, detalle: de(e.envio, e.cotizador, 'de quienes abrieron el cotizador') }
    ]);
    barras('graf-fuentes', r.fuentes);
    barras('graf-paginas', r.paginas.map(function (p) { return { nombre: NOMBRES[p.nombre] || p.nombre, valor: p.valor }; }));
    barras('graf-dispositivos', r.dispositivos);
    barras('graf-paises', r.paises.map(function (p) {
      return { nombre: paises && /^[A-Z]{2}$/.test(p.nombre) && !/^T1$/.test(p.nombre) ? paises.of(p.nombre) : p.nombre, valor: p.valor };
    }));
    barras('graf-ciudades', r.ciudades, 'La ciudad aparece cuando actives "Add visitor location headers" en Cloudflare, con tu dominio propio.');
    graficasAnchas(r);
    var cuerpo = $('tabla-dias');
    cuerpo.textContent = '';
    r.serie.slice().reverse().forEach(function (d) {
      var tr = el('tr');
      [['Día', d.dia], ['Visitantes', num.format(d.visitantes)], ['Páginas vistas', num.format(d.vistas)]].forEach(function (v) {
        tr.appendChild(el('td', { 'data-etiqueta': v[0] }, v[1]));
      });
      cuerpo.appendChild(tr);
    });
  }
  var espera;
  window.addEventListener('resize', function () {
    clearTimeout(espera);
    espera = setTimeout(function () { if (ultimo && !$('vista-estadisticas').hidden) graficasAnchas(ultimo); }, 200);
  });
  window.EPGraficas = Object.freeze({ pintar: pintar });
})();
