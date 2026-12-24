/* EasyPrint3D — entrar, crear cuenta, verificación en dos pasos y recuperar contraseña. */
(function () {
  'use strict';
  var A = window.EP3DApi;
  function $(id) { return document.getElementById(id); }
  if (!A || !$('form-entrar')) return;

  var parametros = new URLSearchParams(location.search);
  var volver = A.volverSeguro(parametros.get('volver'), 'mi-cuenta.html');
  var pasoPendiente = '';

  function ir(usuario) {
    var destino = usuario && (usuario.rol === 'admin' || usuario.rol === 'equipo') && volver === 'mi-cuenta.html' ? 'admin/panel.html' : volver;
    location.replace(destino);
  }

  // ---------- Vistas y pestañas ----------
  var vistas = ['vista-entrar', 'vista-registro', 'vista-dos-pasos', 'vista-recuperar'];
  function mostrar(id) {
    vistas.forEach(function (v) { $(v).hidden = v !== id; });
    var enPestanas = id === 'vista-entrar' || id === 'vista-registro';
    $('pestanas').hidden = !enPestanas;
    $('tab-entrar').setAttribute('aria-selected', String(id === 'vista-entrar'));
    $('tab-registro').setAttribute('aria-selected', String(id === 'vista-registro'));
    $('tab-entrar').tabIndex = id === 'vista-entrar' ? 0 : -1;
    $('tab-registro').tabIndex = id === 'vista-registro' ? 0 : -1;
    var primero = $(id).querySelector('input');
    if (primero) primero.focus();
  }
  $('tab-entrar').addEventListener('click', function () { mostrar('vista-entrar'); });
  $('tab-registro').addEventListener('click', function () { mostrar('vista-registro'); });
  $('pestanas').addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    var otra = $('tab-entrar').getAttribute('aria-selected') === 'true' ? 'registro' : 'entrar';
    mostrar('vista-' + otra);
    $('tab-' + otra).focus();
  });
  $('ir-recuperar').addEventListener('click', function () {
    $('recuperar-correo').value = $('entrar-correo').value;
    mostrar('vista-recuperar');
  });
  $('recuperar-volver').addEventListener('click', function () { mostrar('vista-entrar'); });
  $('dos-pasos-volver').addEventListener('click', function () { pasoPendiente = ''; mostrar('vista-entrar'); });
  if (location.hash === '#crear') mostrar('vista-registro');

  // Mostrar / ocultar contraseña
  Array.prototype.forEach.call(document.querySelectorAll('.clave__ver'), function (b) {
    b.addEventListener('click', function () {
      var campo = $(b.getAttribute('aria-controls'));
      var ver = campo.type === 'password';
      campo.type = ver ? 'text' : 'password';
      b.setAttribute('aria-pressed', String(ver));
      b.textContent = ver ? 'Ocultar' : 'Mostrar';
      campo.focus();
    });
  });

  // ---------- Mensajes ----------
  function mensaje(id, texto, tipo) {
    var m = $(id);
    m.textContent = texto || '';
    m.setAttribute('data-tipo', tipo || 'error');
  }
  function marcar(form, campo) {
    Array.prototype.forEach.call(form.querySelectorAll('input'), function (i) { i.removeAttribute('aria-invalid'); });
    if (!campo) return;
    var mapa = { nombre: 'registro-nombre', correo: form.id === 'form-registro' ? 'registro-correo' : 'entrar-correo',
      clave: form.id === 'form-registro' ? 'registro-clave' : 'entrar-clave', acepta: 'registro-acepta',
      nueva: 'recuperar-clave', codigo: 'dos-pasos-codigo' };
    var i = $(mapa[campo]);
    if (i && form.contains(i)) { i.setAttribute('aria-invalid', 'true'); i.focus(); }
  }
  function ocupado(form, si) {
    var b = form.querySelector('button[type="submit"]');
    b.disabled = si;
    if (si) { b.setAttribute('data-texto', b.textContent); b.textContent = 'Un momento…'; }
    else if (b.getAttribute('data-texto')) b.textContent = b.getAttribute('data-texto');
  }
  function sinServidor(e) {
    if (!e.sinServidor) return false;
    var aviso = $('aviso-servidor');
    aviso.textContent = e.message;
    aviso.hidden = false;
    return true;
  }

  // ---------- Fuerza de la contraseña (solo orientación; la regla real la aplica el servidor) ----------
  function revisarClave() {
    var c = $('registro-clave').value;
    var usuario = $('registro-correo').value.split('@')[0].toLowerCase();
    var tipos = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(function (r) { return r.test(c); }).length;
    var req = {
      largo: c.length >= 12,
      variedad: tipos >= 2 && new Set(c).size >= 5,
      correo: c.length > 0 && !(usuario.length >= 4 && c.toLowerCase().indexOf(usuario) >= 0)
    };
    Array.prototype.forEach.call(document.querySelectorAll('#requisitos li'), function (li) {
      li.setAttribute('data-ok', String(!!req[li.getAttribute('data-req')]));
    });
    var puntos = Math.min(4, Math.floor(c.length / 5) + tipos - 1);
    if (!req.largo) puntos = Math.min(puntos, 1);
    var nombres = ['Muy débil', 'Débil', 'Aceptable', 'Fuerte', 'Muy fuerte'];
    $('fuerza-barra').setAttribute('data-nivel', String(c ? Math.max(0, puntos) : -1));
    $('fuerza-texto').textContent = c ? 'Seguridad: ' + nombres[Math.max(0, puntos)] : 'Usa una frase que recuerdes, por ejemplo tres palabras y un número.';
  }
  $('registro-clave').addEventListener('input', revisarClave);
  $('registro-correo').addEventListener('input', revisarClave);

  // ---------- Envíos ----------
  $('form-entrar').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = this;
    mensaje('entrar-mensaje', '');
    var correo = $('entrar-correo').value.trim(), clave = $('entrar-clave').value;
    if (!correo || !clave) { mensaje('entrar-mensaje', 'Escribe tu correo y tu contraseña.'); marcar(f, correo ? 'clave' : 'correo'); return; }
    ocupado(f, true);
    A.post('entrar', { correo: correo, clave: clave }).then(function (r) {
      $('entrar-clave').value = '';
      if (r.requiereDosPasos) { pasoPendiente = r.paso; mostrar('vista-dos-pasos'); return; }
      ir(r.usuario);
    }).catch(function (err) {
      if (!sinServidor(err)) { mensaje('entrar-mensaje', err.message); marcar(f, 'clave'); }
    }).then(function () { ocupado(f, false); });
  });

  $('form-dos-pasos').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = this;
    var codigo = $('dos-pasos-codigo').value.trim();
    if (!codigo) { mensaje('dos-pasos-mensaje', 'Escribe el código de tu app.'); return; }
    ocupado(f, true);
    A.post('entrar/dos-pasos', { paso: pasoPendiente, codigo: codigo }).then(function (r) {
      if (typeof r.respaldoRestante === 'number') {
        try { sessionStorage.setItem('ep3d_aviso', 'Usaste un código de respaldo. Te quedan ' + r.respaldoRestante + '.'); } catch (x) { /* nada */ }
      }
      ir(r.usuario);
    }).catch(function (err) {
      if (sinServidor(err)) return;
      mensaje('dos-pasos-mensaje', err.message);
      $('dos-pasos-codigo').value = '';
      if (err.datos && err.datos.reiniciar) { pasoPendiente = ''; mostrar('vista-entrar'); mensaje('entrar-mensaje', err.message); }
    }).then(function () { ocupado(f, false); });
  });

  $('form-registro').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = this;
    mensaje('registro-mensaje', '');
    if (!$('registro-acepta').checked) { mensaje('registro-mensaje', 'Para crear la cuenta debes aceptar el tratamiento de datos.'); marcar(f, 'acepta'); return; }
    ocupado(f, true);
    A.post('registro', {
      nombre: $('registro-nombre').value, correo: $('registro-correo').value,
      clave: $('registro-clave').value, acepta: true
    }).then(function (r) { ir(r.usuario); }).catch(function (err) {
      if (sinServidor(err)) return;
      mensaje('registro-mensaje', err.message);
      marcar(f, err.datos && err.datos.campo);
    }).then(function () { ocupado(f, false); });
  });

  $('form-recuperar').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = this;
    ocupado(f, true);
    A.post('restablecer', {
      correo: $('recuperar-correo').value, codigo: $('recuperar-codigo').value, nueva: $('recuperar-clave').value
    }).then(function () {
      f.reset();
      mostrar('vista-entrar');
      mensaje('entrar-mensaje', 'Listo. Entra con tu contraseña nueva.', 'ok');
    }).catch(function (err) {
      if (sinServidor(err)) return;
      mensaje('recuperar-mensaje', err.message);
      marcar(f, err.datos && err.datos.campo);
    }).then(function () { ocupado(f, false); });
  });

  // Si ya tiene sesión abierta, no tiene que volver a entrar
  A.sesion().then(function (r) { if (r.sesion) ir(r.usuario); }).catch(sinServidor);
})();
