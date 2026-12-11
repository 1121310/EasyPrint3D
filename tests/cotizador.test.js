// Pruebas del cálculo de precios y del lector de STL.  node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../assets/js/config.js');
const P = require('../assets/js/precio.js');
const { analizarSTL } = require('../assets/js/stl.js');

function cuboSTL(lado) {
  const v = [[0,0,0],[lado,0,0],[lado,lado,0],[0,lado,0],[0,0,lado],[lado,0,lado],[lado,lado,lado],[0,lado,lado]];
  const f = [[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]];
  const buf = new ArrayBuffer(84 + 50 * f.length);
  const dv = new DataView(buf);
  dv.setUint32(80, f.length, true);
  f.forEach((t, i) => {
    let o = 84 + i * 50 + 12;
    t.forEach((k) => { v[k].forEach((c) => { dv.setFloat32(o, c, true); o += 4; }); });
  });
  return buf;
}

test('el STL de un cubo de 40 mm mide 64 cm³', () => {
  const r = analizarSTL(cuboSTL(40));
  assert.equal(r.triangulos, 12);
  assert.ok(Math.abs(r.volumenCm3 - 64) < 1e-6);
  assert.deepEqual(r.medidasMm, { x: 40, y: 40, z: 40 });
});

test('lee STL en texto (ASCII)', () => {
  const ascii = 'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 10 0 0\nvertex 0 10 0\nendloop\nendfacet\nendsolid';
  const r = analizarSTL(new TextEncoder().encode(ascii).buffer);
  assert.equal(r.triangulos, 1);
  assert.equal(r.medidasMm.x, 10);
});

test('rechaza un STL sin triángulos', () => {
  assert.throws(() => analizarSTL(new TextEncoder().encode('solid vacio\nendsolid').buffer));
});

const base = { volumenCm3: 64, material: 'pla', calidad: 'estandar', relleno: 0.2, cantidad: 1, acabado: 'ninguno', zona: 'bogota' };

test('respeta el pedido mínimo', () => {
  const r = P.calcular({ ...base, volumenCm3: 1 }, C);
  assert.equal(r.impresion, C.pedidoMinimo);
});

test('más relleno, mejor calidad o más piezas cuestan más', () => {
  const grande = { ...base, volumenCm3: 300 };
  const r0 = P.calcular(grande, C);
  assert.ok(P.calcular({ ...grande, relleno: 0.8 }, C).impresion > r0.impresion);
  assert.ok(P.calcular({ ...grande, calidad: 'alta' }, C).impresion > r0.impresion);
  assert.ok(P.calcular({ ...grande, cantidad: 3 }, C).impresion > r0.impresion);
});

test('aplica descuento por cantidad', () => {
  const r = P.calcular({ ...base, cantidad: 10 }, C);
  assert.equal(r.descuento, 0.10);
  assert.ok(r.ahorro > 0);
});

test('el envío depende de la zona', () => {
  const zonas = ['recoger', 'bogota', 'centro', 'nacional', 'especial'].map((z) => P.calcular({ ...base, zona: z }, C).envio);
  assert.equal(zonas[0], 0);
  for (let i = 1; i < zonas.length; i++) assert.ok(zonas[i] > zonas[i - 1]);
});

test('rechaza opciones inexistentes', () => {
  assert.throws(() => P.calcular({ ...base, material: 'oro' }, C));
  assert.throws(() => P.calcular({ ...base, zona: '__proto__' }, C));
});

test('los 32 departamentos tienen zona de envío', () => {
  const deptos = Object.keys(C.departamentos).filter((d) => d !== 'Bogotá D.C.');
  assert.equal(deptos.length, 32);
  for (const d of Object.keys(C.departamentos)) assert.ok(C.zonasEnvio[C.departamentos[d]], d);
});

test('detecta piezas que no caben en la impresora', () => {
  assert.equal(P.cabeEnImpresora({ x: 200, y: 100, z: 240 }, C), true);
  assert.equal(P.cabeEnImpresora({ x: 300, y: 100, z: 100 }, C), false);
});

test('el STL devuelve la geometría para el visor cuando se pide', () => {
  const r = analizarSTL(cuboSTL(20), true);
  assert.equal(r.vertices.length, 12 * 9);
  assert.deepEqual(r.min, [0, 0, 0]);
  assert.equal(analizarSTL(cuboSTL(20)).vertices, null);
});

test('envío express en Bogotá cuesta más que el estándar', () => {
  const normal = P.calcular({ ...base, zona: 'bogota' }, C).envio;
  const express = P.calcular({ ...base, zona: 'express' }, C).envio;
  assert.ok(express > normal);
});
