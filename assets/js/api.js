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

  // ---------- Sobre cerrado (en el panel y al pagar: las páginas que cargan sobre.js) ----------
  // Todo lo del panel y los mensajes viaja cifrado hasta la Raspberry: Cloudflare no lo puede leer.
  var B = window.EP3DSobre, canal = null, sinSobre = false, miHuella = '';
  function guardada() { try { return localStorage.getItem('ep3d-huella') || ''; } catch (e) { return ''; } }
  function error(texto, estado, datos) { var e = new Error(texto); e.status = estado; e.datos = datos || {}; return e; }
  function conectar() {
    if (!canal) canal = B.acordar(function (pub) { return pedir('POST', 'sobre/abrir', { pub: pub }); }, function (h) {
      var antes = guardada(); miHuella = h;
      if (antes && antes !== h) throw error('La llave de la Raspberry cambió. Compara el código antes de seguir: ' + h, 0, { huellaNueva: h });
      try { localStorage.setItem('ep3d-huella', h); } catch (e) { /* sin memoria: se confía por esta vez */ }
    }).catch(function (e) { canal = null; throw e; });
    return canal;
  }
  function cerrado(metodo, ruta, cuerpo, binario, intento) {
    var bytes = binario ? cuerpo.arrayBuffer().then(function (b) { return new Uint8Array(b); }) : Promise.resolve(metodo === 'POST' ? B.texto(JSON.stringify(cuerpo || {})) : new Uint8Array(0));
    return Promise.all([conectar(), bytes]).then(function (x) {
      var k = x[0];
      return k.cerrar({ m: metodo, u: '/api/' + ruta }, x[1]).then(function (s) {
        return fetch('/api/sobre?c=' + k.id + '&n=' + s.n, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-EP3D': '1', 'X-EP3D-CSRF': csrf }, credentials: 'same-origin', cache: 'no-store', redirect: 'error', body: s.datos })
          .catch(function () { var e = error('No hay conexión con el servidor. Revisa tu internet.'); e.sinServidor = true; throw e; })
          .then(function (r) {
            if (r.ok && (r.headers.get('content-type') || '').indexOf('application/octet-stream') === 0) return r.arrayBuffer().then(function (b) { return k.abrir(s.n, b); });
            return r.json().catch(function () { var e = error('El servidor no respondió. Intenta de nuevo.', r.status); e.sinServidor = true; throw e; }).then(function (j) {
              if (r.status === 409 && j.reabrir && !intento) { canal = null; return cerrado(metodo, ruta, cuerpo, binario, 1); } // la Raspberry se reinició: llave nueva
              throw error(j.error || 'Algo salió mal. Intenta de nuevo.', r.status, j);
            });
          });
      });
    }).then(function (p) {
      if (!p.cabeza) return p; // ya venía resuelto del segundo intento
      if (p.cabeza.b) return p.cuerpo;
      var j = JSON.parse(B.leer(p.cuerpo));
      if (p.cabeza.s !== 200) throw error(j.error || 'Algo salió mal. Intenta de nuevo.', p.cabeza.s, j);
      return j;
    });
  }
  function enviar(metodo, ruta, cuerpo, opciones) {
    var binario = !!(opciones && opciones.binario);
    if (B && sinSobre && /^equipo\//.test(ruta)) return Promise.reject(error('Falta actualizar la Raspberry.', 404)); // los mensajes nunca van abiertos
    if (!B || sinSobre || !/^(admin|equipo|pago)\//.test(ruta)) return pedir(metodo, ruta, cuerpo, opciones);
    return cerrado(metodo, ruta, cuerpo, binario).catch(function (e) {
      // Raspberry con el programa anterior: lo de siempre sigue funcionando, los mensajes no
      if (canal || guardada() || e.status !== 404 || !/^admin\//.test(ruta)) throw e;
      sinSobre = true; return pedir(metodo, ruta, cuerpo, opciones);
    });
  }

  // Solo se permite volver a páginas del propio sitio (evita redirecciones a sitios falsos)
  function volverSeguro(valor, porDefecto) {
    return /^(admin\/)?[a-z0-9-]+\.html(#[a-z0-9-]+)?$/.test(String(valor || '')) ? valor : porDefecto;
  }

  window.EP3DApi = Object.freeze({
    get: function (ruta) { return enviar('GET', ruta); },
    post: function (ruta, cuerpo, opciones) { return enviar('POST', ruta, cuerpo, opciones); },
    subir: function (ruta, parte) { return enviar('POST', ruta, parte, { binario: true }); },
    codigo: function () { return miHuella; },
    confiar: function (h) { try { localStorage.setItem('ep3d-huella', h); } catch (e) { /* igual sigue */ } canal = null; },
    sesion: function () { return pedir('GET', 'sesion'); },
    volverSeguro: volverSeguro,
    // Lleva a iniciar sesión y regresa a esta misma página después
    pedirSesion: function (aqui) {
      location.replace((aqui && aqui.indexOf('admin/') === 0 ? '../' : '') + 'cuenta.html?volver=' + encodeURIComponent(aqui));
    }
  });
})();
