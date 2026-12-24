'use strict';
const test = require('node:test'), assert = require('node:assert');
const { PLANTILLAS } = require('../servidor/correos/plantillas.js');
const base = { url: 'https://ejemplo.test', logo: 'https://ejemplo.test/logo.png' };
const malo = '<img src=x onerror=alert(1)>"\'';
const datos = new Proxy({}, { get: (_, k) => ['total', 'envio', 'valorPieza', 'devolucion', 'horas'].includes(k) ? 57000 : malo });
for (const [id, f] of Object.entries(PLANTILLAS)) test(`correo ${id}: escapa los datos del cliente y trae texto`, () => {
  const c = f(datos, base);
  assert.ok(!c.html.includes('<img src=x'), 'no deja pasar HTML');
  assert.ok(!/undefined|NaN/.test(c.html + c.asunto));
  assert.ok(c.asunto && c.avance && c.texto.length > 80);
  assert.ok(!/<script|<form/i.test(c.html));
});
