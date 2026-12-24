/* EasyPrint3D — sobre cerrado entre el navegador y la Raspberry.
   Cloudflare lleva los datos, pero solo ve bytes cifrados: la llave se acuerda aquí y en la Raspberry (ECDH P-256 con
   llaves de un solo uso + HKDF) y cada petición y respuesta va con AES-256-GCM y un número que no se repite.
   La Raspberry se reconoce por su llave fija: si un día cambia, se detiene todo y se avisa. */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica(); else raiz.EP3DSobre = fabrica();
})(this, function () {
  'use strict';
  var S = globalThis.crypto.subtle, T = new TextEncoder(), D = new TextDecoder(), CURVA = { name: 'ECDH', namedCurve: 'P-256' };
  function b64(b) { var s = '', i; b = new Uint8Array(b); for (i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); }
  function de64(t) { var s = atob(t), b = new Uint8Array(s.length), i; for (i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }
  function junta() { var t = 0, p = 0, i, r; for (i = 0; i < arguments.length; i++) t += arguments[i].length; r = new Uint8Array(t); for (i = 0; i < arguments.length; i++) { r.set(arguments[i], p); p += arguments[i].length; } return r; }
  function iv(n) { var v = new DataView(new ArrayBuffer(12)); v.setUint32(4, Math.floor(n / 4294967296)); v.setUint32(8, n >>> 0); return new Uint8Array(v.buffer); }
  function huella(pub) { return S.digest('SHA-256', de64(pub)).then(function (h) { return Array.prototype.map.call(new Uint8Array(h).slice(0, 12), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('').toUpperCase().match(/.{4}/g).join(' '); }); }

  // abrir(pub) → {id, pub, fija}: lo que contesta la Raspberry. revisar(huella) puede negarse.
  function acordar(abrir, revisar) {
    var mio, miPub, r;
    return S.generateKey(CURVA, false, ['deriveBits']).then(function (k) { mio = k.privateKey; return S.exportKey('raw', k.publicKey); })
      .then(function (p) { miPub = new Uint8Array(p); return abrir(b64(miPub)); })
      .then(function (x) { r = x; return huella(r.fija).then(revisar || function () {}); })
      .then(function () {
        return Promise.all([r.pub, r.fija].map(function (p) { return S.importKey('raw', de64(p), CURVA, false, []).then(function (k) { return S.deriveBits({ name: 'ECDH', public: k }, mio, 256); }); }));
      }).then(function (z) {
        return Promise.all([S.importKey('raw', junta(new Uint8Array(z[0]), new Uint8Array(z[1])), 'HKDF', false, ['deriveBits']), S.digest('SHA-256', junta(miPub, de64(r.pub), de64(r.fija)))]);
      }).then(function (k) { return S.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: k[1], info: T.encode('easyprint3d:sobre:1') }, k[0], 512); })
      .then(function (b) { return Promise.all([S.importKey('raw', b.slice(0, 32), 'AES-GCM', false, ['encrypt']), S.importKey('raw', b.slice(32), 'AES-GCM', false, ['decrypt'])]); })
      .then(function (k) {
        var n = 0;
        return {
          id: r.id,
          cerrar: function (cabeza, cuerpo) { var i = ++n; return S.encrypt({ name: 'AES-GCM', iv: iv(i), additionalData: T.encode(r.id + ':ida') }, k[0], junta(T.encode(JSON.stringify(cabeza) + '\n'), cuerpo)).then(function (c) { return { n: i, datos: c }; }); },
          abrir: function (i, datos) {
            return S.decrypt({ name: 'AES-GCM', iv: iv(i), additionalData: T.encode(r.id + ':vuelta') }, k[1], datos).then(function (p) {
              var b = new Uint8Array(p), f = b.indexOf(10); return { cabeza: JSON.parse(D.decode(b.subarray(0, f))), cuerpo: b.subarray(f + 1) };
            });
          }
        };
      });
  }
  return { acordar: acordar, huella: huella, texto: function (t) { return T.encode(t); }, leer: function (b) { return D.decode(b); } };
});
