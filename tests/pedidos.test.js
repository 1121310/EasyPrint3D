// Pruebas de "Ver mi pedido": códigos, huellas y el archivo pedidos.json.  node --test tests/*.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../assets/js/pedido-codigo.js');

test('genera códigos con el formato EP-XXXXX-XXXXX y sin caracteres confusos', () => {
  const vistos = new Set();
  for (let i = 0; i < 2000; i++) {
    const c = P.generar();
    assert.match(c, /^EP-[2-9A-HJKMNP-Z]{5}-[2-9A-HJKMNP-Z]{5}$/);
    vistos.add(c);
  }
  assert.equal(vistos.size, 2000, 'se repitieron códigos');
});

test('entiende el código escrito de varias formas', () => {
  for (const v of ['EP-PRUEB-A3D3D', 'ep-prueb-a3d3d', 'EP PRUEB A3D3D', 'EPPRUEBA3D3D', ' PRUEB-A3D3D ']) {
    assert.equal(P.normalizar(v), 'EP-PRUEB-A3D3D', v);
  }
  for (const v of ['', 'EP-123', 'EP-PRUEB-A3D3DX', 'EP-0OIL1-AAAAA', '<script>', '../../pedidos.json', null, 42]) {
    assert.equal(P.normalizar(v), null, String(v));
  }
});

test('la huella es estable y no revela el código', async () => {
  const h1 = await P.huella('EP-PRUEB-A3D3D');
  const h2 = await P.huella('ep prueb a3d3d');
  assert.equal(h1, h2);
  assert.match(h1, /^[0-9a-f]{64}$/);
  assert.ok(!h1.includes('PRUEB'));
  assert.notEqual(h1, await P.huella('EP-PRUEB-A3D3E'));
  await assert.rejects(P.huella('no-es-un-codigo'));
});

test('aplicar cambios: avanza, retrocede y limpia el historial', async () => {
  const db = { pedidos: {} };
  const k = await P.huella('EP-PRUEB-A3D3D');
  P.aplicar(db, k, { estado: 'recibido', fecha: '2026-12-01' });
  P.aplicar(db, k, { estado: 'impresion', fecha: '2026-12-02' });
  P.aplicar(db, k, { estado: 'enviado', fecha: '2026-12-03', transportadora: 'Servientrega', guia: '123 <b>456', nota: 'ok' });
  assert.equal(db.pedidos[k].estado, 'enviado');
  assert.equal(db.pedidos[k].guia, '123b456');
  assert.deepEqual(db.pedidos[k].historial.map((h) => h.estado), ['recibido', 'impresion', 'enviado']);
  P.aplicar(db, k, { estado: 'calidad', fecha: '2026-12-04' }); // corrección hacia atrás
  assert.deepEqual(db.pedidos[k].historial.map((h) => h.estado), ['recibido', 'impresion', 'calidad']);
});

test('aplicar rechaza datos inválidos', async () => {
  const db = { pedidos: {} };
  const k = await P.huella('EP-PRUEB-A3D3D');
  assert.throws(() => P.aplicar(db, k, { estado: 'hackeado', fecha: '2026-12-01' }));
  assert.throws(() => P.aplicar(db, k, { estado: 'recibido', fecha: 'mañana' }));
  assert.throws(() => P.aplicar(db, '__proto__', { estado: 'recibido', fecha: '2026-12-01' }));
  assert.equal(Object.keys(db.pedidos).length, 0);
});

test('pedidos.json es válido y no guarda datos personales', () => {
  const db = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'pedidos.json'), 'utf8'));
  const permitidos = new Set(['estado', 'historial', 'transportadora', 'guia', 'nota', 'entrega']);
  for (const [clave, p] of Object.entries(db.pedidos)) {
    assert.match(clave, /^[0-9a-f]{64}$/, 'la clave debe ser una huella, no un código');
    assert.ok(P.ESTADOS.includes(p.estado));
    for (const campo of Object.keys(p)) assert.ok(permitidos.has(campo), 'campo no permitido: ' + campo);
    for (const h of p.historial) {
      assert.ok(P.ESTADOS.includes(h.estado));
      assert.match(h.fecha, /^\d{4}-\d{2}-\d{2}$/);
    }
    const texto = JSON.stringify(p);
    assert.ok(!/@|\b3\d{9}\b|calle|carrera|cra\.?\s|#\s*\d/i.test(texto), 'parece haber datos personales');
  }
});

test('el pedido de ejemplo existe para la demostración', async () => {
  const db = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'pedidos.json'), 'utf8'));
  assert.ok(db.pedidos[await P.huella('EP-PRUEB-A3D3D')]);
});
