/* EasyPrint3D — el asistente. No es un chat de burbujas: es un escenario a pantalla completa donde una pieza
   se reimprime con la forma de cada respuesta. Lo que sabe de memoria lo contesta aquí mismo (asistente-cerebro.js);
   lo demás se lo pregunta a la IA de la Raspberry, si está conectada. Nunca se usa innerHTML. */
(function () {
  'use strict';
  var el = window.EPel, C = window.EP_CONFIG;
  if (!el || !C || typeof HTMLDialogElement === 'undefined') return;
  var version = ((document.currentScript && document.currentScript.src) || '').split('?')[1] || '';
  var seccion = document.getElementById('asistente');
  var escena = null, lienzo = null, dlg = null, partes = {}, hebras = [], actual = -1, antes = null, turno = 0, ia = null;
  var quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var INICIO = ['¿Cuánto cuesta?', 'Se me rompió una pieza', '¿Qué material me sirve?', '¿Cuánto vale el envío?'];

  function cargar(nombre) {
    return new Promise(function (ok, mal) {
      var s = el('script'); s.src = 'assets/js/' + nombre + '.js' + (version ? '?' + version : '');
      s.onload = ok; s.onerror = mal; document.head.appendChild(s);
    });
  }
  var listo = null;
  function preparar() {
    if (!listo) listo = Promise.all([window.EPCerebro ? 0 : cargar('asistente-cerebro'), window.EPPrecio ? 0 : cargar('precio'), window.EPEscena ? 0 : cargar('asistente-escena')]).then(function () {
      lienzo = el('canvas', { 'class': 'asis-lienzo', 'aria-hidden': 'true' });
      var casa = seccion ? seccion.querySelector('.pregunta__escena') : partes.escena;
      casa.appendChild(lienzo);
      try { escena = window.EPEscena(lienzo); } catch (e) { escena = null; }
      if (!escena) { lienzo.remove(); lienzo = null; document.documentElement.classList.add('asis-sin-3d'); }
    });
    return listo;
  }
  function icono(d) {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', d); s.appendChild(p); return s;
  }
  function florerito() { // el florero en miniatura del botón: ocho capas que se imprimen
    var f = el('span', { 'class': 'asis-mini', 'aria-hidden': 'true' });
    for (var i = 0; i < 8; i++) f.appendChild(el('i'));
    return f;
  }
  function formulario(id) {
    var f = el('form', { 'class': 'asis-form', novalidate: '' });
    f.appendChild(el('label', { 'class': 'solo-lectores', 'for': id }, 'Tu pregunta'));
    var i = el('input', { type: 'text', id: id, maxlength: '240', autocomplete: 'off', enterkeyhint: 'send', placeholder: 'Pregunta lo que quieras' });
    var b = el('button', { type: 'submit', 'aria-label': 'Preguntar' });
    b.appendChild(icono('M12 20V5M5.5 11.5 12 5l6.5 6.5'));
    f.appendChild(i); f.appendChild(b);
    i.addEventListener('input', function () { if (escena) escena.golpe(); });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var t = window.EPSeguridad ? window.EPSeguridad.limpiarTexto(i.value, 240) : i.value.trim().slice(0, 240);
      if (!t) { i.focus(); return; }
      i.value = '';
      abrir(f, t);
    });
    return f;
  }
  function chips(caja, lista) {
    caja.textContent = '';
    lista.forEach(function (t) {
      var b = el('button', { type: 'button', 'class': 'asis-chip' }, t);
      b.addEventListener('click', function () { abrir(b, t); });
      caja.appendChild(b);
    });
  }

  // ---------- Escenario ----------
  function construir() {
    dlg = el('dialog', { 'class': 'asis', 'aria-label': 'Asistente de EasyPrint 3D' });
    var cab = el('div', { 'class': 'asis__cabeza' });
    cab.appendChild(el('p', null, 'Asistente automático'));
    var x = el('button', { type: 'button', 'class': 'asis__cerrar', 'aria-label': 'Cerrar' });
    x.appendChild(icono('m5 5 14 14M19 5 5 19'));
    x.addEventListener('click', cerrar);
    cab.appendChild(x);
    partes.escena = el('div', { 'class': 'asis__escena' });
    partes.charla = el('div', { 'class': 'asis__charla' });
    partes.pregunta = el('p', { 'class': 'asis__pregunta' });
    partes.vivo = el('div', { 'class': 'asis__respuesta', 'aria-live': 'polite' });
    partes.sigue = el('div', { 'class': 'asis__sigue' });
    [partes.pregunta, partes.vivo, partes.sigue].forEach(function (n) { partes.charla.appendChild(n); });
    partes.capas = el('div', { 'class': 'asis__capas', role: 'group', 'aria-label': 'Tus preguntas anteriores' });
    var pie = el('div', { 'class': 'asis__pie' });
    partes.form = formulario('asis-campo');
    pie.appendChild(partes.form);
    partes.nota = el('p', { 'class': 'asis__nota' }, 'No escribas aquí contraseñas ni datos personales.');
    pie.appendChild(partes.nota);
    [partes.escena, cab, partes.capas, partes.charla, pie].forEach(function (n) { dlg.appendChild(n); });
    dlg.addEventListener('cancel', function (e) { e.preventDefault(); cerrar(); });
    document.body.appendChild(dlg);
  }
  function mudar(casa) { if (lienzo && casa && lienzo.parentNode !== casa) { casa.appendChild(lienzo); escena.refrescar(); } }

  function abrir(desde, pregunta) {
    if (!dlg) construir();
    var nuevo = !dlg.open;
    if (nuevo) {
      antes = document.activeElement;
      var r = desde.getBoundingClientRect();
      dlg.style.setProperty('--x', (r.left + r.width / 2) + 'px'); dlg.style.setProperty('--y', (r.top + r.height / 2) + 'px');
      document.documentElement.classList.add('asis-abierto');
      dlg.showModal();
      dlg.classList.remove('asis--sale'); dlg.classList.add('asis--entra');
      if (matchMedia('(hover: hover)').matches) partes.form.querySelector('input').focus(); // en celular no se abre el teclado solo
    }
    preparar().then(function () {
      mudar(partes.escena);
      if (pregunta) preguntar(pregunta);
      else if (actual < 0) mostrar({ r: { texto: 'Pregúntame lo que quieras. La pieza se imprime con cada respuesta.', forma: 'florero', acciones: [], sigue: INICIO } });
    }).catch(function () { mostrar({ r: { texto: 'No pude cargar el asistente. Revisa tu conexión o cotiza directamente.', forma: 'florero', acciones: [{ t: 'Cotizar mi pieza', u: 'cotizar.html' }], sigue: [] } }); });
    estadoIA();
  }
  function cerrar() {
    if (!dlg || !dlg.open) return;
    turno++;
    var fin = function () {
      dlg.close(); dlg.classList.remove('asis--sale');
      document.documentElement.classList.remove('asis-abierto');
      if (escena) escena.pensar(false);
      if (seccion) mudar(seccion.querySelector('.pregunta__escena'));
      if (antes && antes.focus) antes.focus({ preventScroll: true });
    };
    if (quieto) return fin();
    dlg.classList.remove('asis--entra'); dlg.classList.add('asis--sale');
    setTimeout(fin, 420);
  }

  // ---------- IA (opcional) ----------
  function api(metodo, cuerpo) {
    return fetch('/api/asistente', { method: metodo, credentials: 'omit', cache: 'no-store', redirect: 'error',
      headers: metodo === 'POST' ? { 'Content-Type': 'application/json', 'X-EP3D': '1' } : {}, body: cuerpo ? JSON.stringify(cuerpo) : undefined })
      .then(function (r) { if (!r.ok || (r.headers.get('content-type') || '').indexOf('application/json') !== 0) throw new Error(); return r.json(); });
  }
  function estadoIA() {
    if (ia !== null) return;
    ia = false;
    api('GET').then(function (r) {
      ia = r.ia === true;
      if (ia) partes.nota.textContent = 'Si no sé algo, lo contesta una IA y puede equivocarse. No escribas datos personales.';
    }).catch(function () { /* sin IA: sigue con lo que sabe */ });
  }

  function preguntar(t) {
    var n = ++turno, B = window.EPCerebro, previa = actual >= 0 ? hebras[actual].ctx : null;
    var r = B.responder(t, C, window.EPPrecio, previa);
    var ctx = r && r.medidas ? { medidas: r.medidas, material: B.materialEn(B.plano(t)) || (previa && previa.material) || '' } : previa;
    function dejar(resp) {
      if (n !== turno) return;
      hebras.push({ q: t, r: resp, ctx: ctx }); if (hebras.length > 12) hebras.shift();
      actual = hebras.length - 1;
      mostrar(hebras[actual]);
    }
    if (r) { dejar(r); return; }
    if (!ia) { dejar(B.NOSE); return; }
    // Pensando: la pieza se vuelve una nube que se mueve
    partes.pregunta.textContent = t; partes.vivo.textContent = ''; partes.sigue.textContent = '';
    partes.vivo.appendChild(el('p', { 'class': 'asis__pensando' }, 'Pensando'));
    if (escena) { escena.forma('nube'); escena.pensar(true); }
    api('POST', { pregunta: t }).then(function (x) {
      if (!x.texto) throw new Error();
      var f = window.EPCerebro.FORMA[x.tema];
      dejar({ texto: String(x.texto).slice(0, 600), forma: f || 'florero', nota: 'Respuesta de una IA. Puede equivocarse: lo que vale es tu cotización.', acciones: [{ t: 'Cotizar mi pieza', u: 'cotizar.html' }], sigue: ['¿Cuánto cuesta?', '¿Qué material me sirve?'] });
    }).catch(function () { dejar(B.NOSE); });
  }

  function dato(d) {
    var ul = el('ul', { 'class': 'asis-datos asis-datos--' + d.tipo });
    d.filas.forEach(function (f, i) {
      var li = el('li', f.si ? { 'data-si': '' } : null);
      li.style.setProperty('--i', i);
      li.appendChild(el('span', null, f.n));
      li.appendChild(el('strong', { 'data-largo': String(f.v.length > 12) }, f.v));
      if (d.tipo === 'barras') { var b = el('i'); b.style.setProperty('--f', Math.max(0.03, Math.min(1, f.f))); li.appendChild(b); }
      ul.appendChild(li);
    });
    return ul;
  }
  function mostrar(h) {
    var r = h.r, v = partes.vivo;
    if (escena) { escena.pensar(false); escena.forma(r.forma, r.medidas); }
    partes.pregunta.textContent = h.q || '';
    v.textContent = '';
    var p = el('p', { 'class': 'asis__texto', 'data-largo': String(r.texto.length > 110) });
    // El texto sale palabra por palabra; el lector de pantalla lo recibe completo
    p.appendChild(el('span', { 'class': 'solo-lectores' }, r.texto));
    var visto = el('span', { 'aria-hidden': 'true' });
    r.texto.split(' ').forEach(function (w, i) { var s = el('span', { 'class': 'asis__palabra' }, w); s.style.setProperty('--i', i); visto.appendChild(s); visto.appendChild(document.createTextNode(' ')); });
    p.appendChild(visto); v.appendChild(p);
    if (r.datos) v.appendChild(dato(r.datos));
    if (r.nota) v.appendChild(el('p', { 'class': 'asis__aclara' }, r.nota));
    if (r.acciones && r.acciones.length) {
      var acc = el('div', { 'class': 'asis__acciones' });
      r.acciones.forEach(function (a, i) {
        var n = el('a', { 'class': 'boton ' + (i ? 'boton--borde-claro' : 'boton--fil') }, a.t);
        if (a.ig) { n.href = 'https://www.instagram.com/' + encodeURIComponent(C.negocio.instagram) + '/'; n.target = '_blank'; n.rel = 'noopener noreferrer'; }
        else { n.href = a.u; n.addEventListener('click', function () { if (new URL(n.href).pathname === location.pathname && n.href.indexOf('#') > 0) cerrar(); }); }
        acc.appendChild(n);
      });
      v.appendChild(acc);
    }
    chips(partes.sigue, r.sigue || []);
    partes.charla.scrollTop = 0;
    partes.capas.textContent = '';
    if (hebras.length > 1) hebras.forEach(function (x, i) {
      var b = el('button', { type: 'button', 'aria-label': 'Volver a: ' + x.q, title: x.q, 'aria-current': String(i === actual) });
      b.addEventListener('click', function () { turno++; actual = i; mostrar(x); });
      partes.capas.appendChild(b);
    });
  }

  // ---------- Botón flotante ----------
  var boton = el('button', { type: 'button', 'class': 'asis-boton', 'aria-haspopup': 'dialog' });
  boton.appendChild(florerito()); boton.appendChild(el('span', null, 'Pregúntame'));
  boton.addEventListener('click', function () { abrir(boton); });
  document.body.appendChild(boton);
  // Se quita de en medio al bajar y vuelve al subir o al llegar al final
  var ultimoY = scrollY;
  window.addEventListener('scroll', function () {
    var d = scrollY - ultimoY, fin = innerHeight + scrollY > document.documentElement.scrollHeight - 80;
    if (Math.abs(d) < 8 && !fin) return;
    ultimoY = scrollY;
    boton.classList.toggle('asis-boton--bajo', d > 0 && scrollY > 200 && !fin);
  }, { passive: true });

  // ---------- Sección de la portada ----------
  if (seccion) {
    var hueco = seccion.querySelector('.pregunta__form'), sug = seccion.querySelector('.pregunta__sugerencias');
    hueco.appendChild(formulario('pregunta-campo'));
    chips(sug, INICIO);
    var FORMAS = ['engranaje', 'caja', 'reloj', 'carrete', 'gema', 'llama', 'florero'], k = 0, cerca = false;
    new IntersectionObserver(function (e) { if (e[0].isIntersecting) preparar().catch(function () { listo = null; }); }, { rootMargin: '600px' }).observe(seccion);
    new IntersectionObserver(function (e) { cerca = e[0].isIntersecting; boton.classList.toggle('asis-boton--oculto', cerca); }, { threshold: 0.3 }).observe(seccion);
    if (!quieto) setInterval(function () { if (cerca && escena && !(dlg && dlg.open) && !document.hidden) escena.forma(FORMAS[k++ % FORMAS.length]); }, 4600);
  }
})();
