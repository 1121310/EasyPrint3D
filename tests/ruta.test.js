// Pruebas del lector de direcciones de Bogotá y del cálculo de rutas.  node --test tests/*.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../assets/js/bogota-ruta.js');
const C = require('../assets/js/config.js');

test('lee las formas comunes de escribir una dirección en Bogotá', () => {
  const casos = [
    ['Calle 72 # 10-34', 10.34, 72],
    ['cl 72 no. 10 - 34', 10.34, 72],
    ['CALLE 72 N° 10-34 apto 501', 10.34, 72],
    ['Carrera 15 # 93-60', 15, 93.6],
    ['Cra 15 #93-60', 15, 93.6],
    ['Kr 15 93-60', 15, 93.6],
    ['AK 68 # 26-10', 68, 26.1],
    ['Diagonal 22 Sur # 10-15', 10.15, -22],
    ['Transversal 93 # 63-35', 93, 63.35],
    ['Carrera 1 Este # 9-80', -1, 9.8],
    ['Av. Boyacá # 64-20', 72, 64.2],
    ['Avenida Caracas # 45-10', 14, 45.1],
    ['Calle 40 Sur # 72-10', 72.1, -40]
  ];
  for (const [txt, carrera, calle] of casos) {
    const d = R.leerDireccion(txt);
    assert.ok(d.ok, txt + ': ' + d.error);
    assert.ok(Math.abs(d.carrera - carrera) < 1e-9, `${txt}: carrera ${d.carrera} ≠ ${carrera}`);
    assert.ok(Math.abs(d.calle - calle) < 1e-9, `${txt}: calle ${d.calle} ≠ ${calle}`);
  }
});

test('las letras y el bis ubican la vía entre dos números', () => {
  const a = R.leerDireccion('Calle 72A Bis # 20-11');
  assert.ok(a.calle > 72 && a.calle < 73);
  assert.equal(a.texto, 'Calle 72A Bis # 20-11');
});

test('explica qué falta cuando la dirección está incompleta', () => {
  assert.match(R.leerDireccion('').error, /Escribe/);
  assert.match(R.leerDireccion('Calle 72').error, /placa/);
  assert.match(R.leerDireccion('mi casa').error, /tipo de vía/);
  assert.match(R.leerDireccion('Calle').error, /número/);
  assert.equal(R.leerDireccion('Calle 300 # 5-10').fuera, true);
  assert.equal(R.leerDireccion('<script>alert(1)</script>').ok, false);
});

test('la ruta sale de la Estación Universidades y llega a la dirección', () => {
  const o = C.origenRutas;
  for (const txt of ['Calle 72 # 10-34', 'Carrera 15 # 93-60', 'Calle 40 Sur # 72-10', 'Transversal 93 # 63-35', 'Carrera 1 Este # 9-80']) {
    const d = R.leerDireccion(txt);
    const r = R.trazarRuta(o, d);
    assert.deepEqual(r.puntos[0], [o.carrera, o.calle], txt);
    assert.deepEqual(r.puntos[r.puntos.length - 1], [d.carrera, d.calle], txt);
    // Cada tramo va por una calle o una carrera (nunca en diagonal por encima de las manzanas)
    for (let i = 1; i < r.puntos.length; i++) {
      const [a, b] = [r.puntos[i - 1], r.puntos[i]];
      assert.ok(a[0] === b[0] || a[1] === b[1], txt + ': tramo diagonal');
    }
    // No es más larga que el doble de la distancia en cuadrícula
    const directo = (Math.abs(d.carrera - o.carrera) + Math.abs(d.calle - o.calle)) * 0.1;
    assert.ok(r.km <= directo * 2 + 1, `${txt}: ${r.km} km`);
    assert.ok(r.vias.length >= 1);
  }
});

test('prefiere las avenidas rápidas en trayectos largos', () => {
  const r = R.trazarRuta(C.origenRutas, R.leerDireccion('Calle 147 # 19-30'));
  assert.ok(r.vias.includes('Av. Caracas'), r.vias.join(', '));
});

test('solo Bogotá tiene precio de envío público; el resto queda por confirmar', () => {
  const P = require('../assets/js/precio.js');
  const base = { volumenCm3: 64, material: 'pla', calidad: 'estandar', relleno: 0.2, cantidad: 1, acabado: 'ninguno' };
  for (const z of ['bogota', 'express', 'recoger']) assert.equal(P.calcular({ ...base, zona: z }, C).envioPorConfirmar, false, z);
  for (const z of ['centro', 'nacional', 'especial']) {
    const r = P.calcular({ ...base, zona: z }, C);
    assert.equal(r.envioPorConfirmar, true, z);
    assert.equal(r.total, r.impresion, z);
  }
});
