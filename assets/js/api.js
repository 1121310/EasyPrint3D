/* EasyPrint3D — conexión con el servidor de cuentas de la Raspberry (/api/).
   - La sesión vive en una cookie que JavaScript no puede leer (HttpOnly): un script malicioso no la puede robar.
   - Cada cambio lleva una ficha anti-CSRF y una cabecera propia: otra página no puede hacer cambios en tu nombre. */
(function () {
  'use strict';
  var csrf = '';

  function pedir(metodo, ruta, cuerpo, opciones) {
    var h = { 'Accept': 'application/json' }, binario = !!(opciones && opciones.binario);
    if (metodo === 'POST') {
      h['Content-Type'] = binario ? 'application/octet-stream' : 'application/json';
      h['X-EP3D'] = '1';
      if (csrf) h['X-EP3D-CSRF'] = csrf;
    }
    return fetch('/api/' + ruta, {
      method: metodo, headers: h, credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      keepalive: !!(opciones && opciones.keepalive),
      body: metodo !== 'POST' ? undefined : binario ? cuerpo : JSON.stringify(cuerpo || {})
    }).then(function (r) {
      var tipo = r.headers.get('content-type') || '';
      if (tipo.indexOf('application/json') !== 0) {
        var e = new Error('Las cuentas solo funcionan en la página principal de EasyPrint 3D.');
        e.sinServidor = true; e.status = r.status;
        throw e;
      }
      return r.json().then(function (j) {
        if (j && typeof j.csrf === 'string') csrf = j.csrf;
        if (!r.ok) {
          var err = new Error((j && j.error) || 'Algo salió mal. Intenta de nuevo.');
          err.status = r.status; err.datos = j || {};
          throw err;
        }
        return j;
      });
    }, function () {
      var e = new Error('No hay conexión con el servidor. Revisa tu internet.');
      e.sinServidor = true;
      throw e;
    });
  }

  // Solo se permite volver a páginas del propio sitio (evita redirecciones a sitios falsos)
  function volverSeguro(valor, porDefecto) {
    return /^(admin\/)?[a-z0-9-]+\.html(#[a-z0-9-]+)?$/.test(String(valor || '')) ? valor : porDefecto;
  }

  window.EP3DApi = Object.freeze({
    get: function (ruta) { return pedir('GET', ruta); },
    post: function (ruta, cuerpo, opciones) { return pedir('POST', ruta, cuerpo, opciones); },
    subir: function (ruta, parte) { return pedir('POST', ruta, parte, { binario: true }); },
    sesion: function () { return pedir('GET', 'sesion'); },
    volverSeguro: volverSeguro,
    // Lleva a iniciar sesión y regresa a esta misma página después
    pedirSesion: function (aqui) {
      location.replace((aqui && aqui.indexOf('admin/') === 0 ? '../' : '') + 'cuenta.html?volver=' + encodeURIComponent(aqui));
    }
  });
})();
