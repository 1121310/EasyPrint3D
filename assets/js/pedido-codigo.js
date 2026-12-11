/*
 * Códigos de pedido (p. ej. EP-7KM3Q-X9TWA).
 * - Se generan al azar en el navegador (≈ 50 bits, imposibles de adivinar).
 * - En pedidos.json NO se guarda el código, solo su huella SHA-256: aunque el
 *   archivo es público, nadie puede leer la lista y sacar los códigos.
 */
(function (root) {
  'use strict';

  var ALFABETO = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // sin 0/O, 1/I/L para no confundir
  var SAL = 'easyprint3d:pedido:';
  var ESTADOS = ['recibido', 'confirmado', 'impresion', 'calidad', 'enviado', 'entregado'];

  function generar(rnd) {
    var bytes = new Uint8Array(1), sal = '';
    var aleatorio = rnd || function (b) { return root.crypto.getRandomValues(b); };
    while (sal.length < 10) {
      aleatorio(bytes);
      if (bytes[0] < 248) sal += ALFABETO[bytes[0] % 31]; // sin sesgo
    }
    return 'EP-' + sal.slice(0, 5) + '-' + sal.slice(5);
  }

  // Acepta "ep 7km3q x9twa", "EP7KM3QX9TWA", etc. Devuelve null si no es válido.
  function normalizar(texto) {
    var s = String(texto || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s.indexOf('EP') === 0) s = s.slice(2);
    if (!/^[2-9A-HJ-KMNP-Z]{10}$/.test(s)) return null;
    return 'EP-' + s.slice(0, 5) + '-' + s.slice(5);
  }

  function huella(codigo) {
    var c = normalizar(codigo);
    if (!c) return Promise.reject(new Error('Código no válido'));
    var datos = new TextEncoder().encode(SAL + c);
    return root.crypto.subtle.digest('SHA-256', datos).then(function (h) {
      return Array.prototype.map.call(new Uint8Array(h), function (b) {
        return ('0' + b.toString(16)).slice(-2);
      }).join('');
    });
  }

  // Aplica un cambio de estado a la base (objeto de pedidos.json). Pura: devuelve la base modificada.
  function aplicar(db, clave, c) {
    if (ESTADOS.indexOf(c.estado) < 0) throw new Error('Estado no válido');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.fecha || '')) throw new Error('Fecha no válida');
    if (!/^[0-9a-f]{64}$/.test(clave)) throw new Error('Clave no válida');
    db.pedidos = db.pedidos || {};
    var p = Object.prototype.hasOwnProperty.call(db.pedidos, clave) ? db.pedidos[clave] : { historial: [] };
    var pos = ESTADOS.indexOf(c.estado);
    p.estado = c.estado;
    p.historial = (p.historial || []).filter(function (h) { return ESTADOS.indexOf(h.estado) < pos; });
    p.historial.push({ estado: c.estado, fecha: c.fecha });
    if (c.transportadora) p.transportadora = String(c.transportadora).slice(0, 40);
    if (c.guia) p.guia = String(c.guia).replace(/[^A-Za-z0-9-]/g, '').slice(0, 40);
    if (c.nota !== undefined) p.nota = String(c.nota).slice(0, 200);
    if (c.recoger) p.entrega = 'recoger';
    db.pedidos[clave] = p;
    db.actualizado = c.fecha;
    return db;
  }

  var API = { generar: generar, normalizar: normalizar, huella: huella, aplicar: aplicar, ESTADOS: ESTADOS };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.EPPedido = Object.freeze(API);
})(typeof globalThis !== 'undefined' ? globalThis : this);
