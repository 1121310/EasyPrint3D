// Pruebas de la capa de seguridad. Ejecutar con:  node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../assets/js/seguridad.js');
const C = require('../assets/js/config.js');

// Cargas de ataque reales (OWASP XSS cheat sheet, inyección SQL, plantillas)
const ATAQUES = [
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '<svg/onload=alert(1)>',
  '"><iframe src=javascript:alert(1)>',
  'javascript:alert(document.cookie)',
  'JaVaScRiPt:alert(1)',
  '&#x3C;script&#x3E;alert(1)',
  '&lt;script&gt;',
  'data:text/html;base64,PHNjcmlwdD4=',
  "' OR 1=1 --",
  '" or "1"="1',
  "admin'; DROP TABLE usuarios; --",
  '1 UNION SELECT password FROM users',
  '{{constructor.constructor("alert(1)")()}}',
  '${7*7}',
  '<% system("ls") %>',
  'x" onmouseover="alert(1)',
  '/* comentario */ select'
];

test('detecta todas las cargas de ataque conocidas', () => {
  for (const a of ATAQUES) assert.equal(S.pareceMalicioso(a), true, 'No detectó: ' + a);
});

test('no bloquea texto normal en español', () => {
  const normales = [
    'Soporte para pared que aguante 2 kg',
    'Necesito 10 piezas iguales, color negro mate.',
    'Calle 45 # 12-30, apto 502',
    '¿Pueden imprimir en 3 días? ¡Gracias!',
    'Mi pieza mide < 5 cm de alto' // "<" seguido de espacio y número no es etiqueta
  ];
  for (const t of normales) assert.equal(S.pareceMalicioso(t), false, 'Falso positivo: ' + t);
});

test('todos los campos de texto rechazan ataques', () => {
  for (const a of ATAQUES) {
    assert.equal(S.validar.nombre(a).ok, false, 'nombre aceptó ' + a);
    assert.equal(S.validar.ciudad(a).ok, false, 'ciudad aceptó ' + a);
    assert.equal(S.validar.direccion(a, true).ok, false, 'dirección aceptó ' + a);
    assert.equal(S.validar.mensaje(a).ok, false, 'mensaje aceptó ' + a);
    assert.equal(S.validar.email(a).ok, false, 'correo aceptó ' + a);
  }
});

test('elimina caracteres invisibles y de control', () => {
  const limpio = S.limpiarTexto('Ju\u200Ban\u202E \u0000Pé\u0007rez  ', 80);
  assert.equal(limpio, 'Juan Pérez');
});

test('limita la longitud de los textos', () => {
  assert.equal(S.limpiarTexto('a'.repeat(5000), 80).length, 80);
  assert.equal(S.validar.mensaje('hola '.repeat(1000)).valor.length <= 1500, true);
});

test('neutraliza inyección de fórmulas para Excel', () => {
  assert.equal(S.validar.mensaje('=HYPERLINK("http://x")').valor[0], "'");
  assert.equal(S.neutralizarFormula('+57 300'), "'+57 300");
  assert.equal(S.neutralizarFormula('Hola'), 'Hola');
});

test('valida correos', () => {
  assert.equal(S.validar.email('Maria.Perez+3d@Correo.com.co').ok, true);
  assert.equal(S.validar.email('Maria.Perez+3d@Correo.com.co').valor, 'maria.perez+3d@correo.com.co');
  for (const m of ['a@b', 'a..b@c.com', 'sin-arroba.com', 'a@b.c', 'a b@c.com', 'a@b.com\nBcc: x@y.com']) {
    assert.equal(S.validar.email(m).ok, false, 'aceptó ' + JSON.stringify(m));
  }
});

test('valida celulares y fijos colombianos', () => {
  assert.equal(S.validar.telefono('300 123 4567').valor, '3001234567');
  assert.equal(S.validar.telefono('+57 (310) 555-1234').valor, '3105551234');
  assert.equal(S.validar.telefono('601 234 5678').ok, true);
  for (const t of ['12345', '2001234567', '300123456', '30012345678', 'tel:3001234567']) {
    assert.equal(S.validar.telefono(t).ok, false, 'aceptó ' + t);
  }
});

test('solo acepta opciones de las listas permitidas', () => {
  assert.equal(S.validar.opcion('pla', C.materiales).ok, true);
  assert.equal(S.validar.opcion('Antioquia', C.departamentos).ok, true);
  for (const o of ['__proto__', 'constructor', 'toString', 'PLA', 'kryptonita', '']) {
    assert.equal(S.validar.opcion(o, C.materiales).ok, false, 'aceptó ' + o);
  }
});

test('valida rangos numéricos', () => {
  assert.equal(S.validar.numero('10', 1, 500, true).ok, true);
  for (const n of ['0', '501', '2.5', 'NaN', 'Infinity', '1e9', '-3', 'abc']) {
    assert.equal(S.validar.numero(n, 1, 500, true).ok, false, 'aceptó ' + n);
  }
});

// ---------- Archivos ----------
function stlBinario(triangulos) {
  const buf = new Uint8Array(84 + 50 * triangulos);
  new DataView(buf.buffer).setUint32(80, triangulos, true);
  return buf;
}
const txt = (s) => new TextEncoder().encode(s);

test('acepta modelos 3D reales', () => {
  assert.equal(S.validarArchivo('pieza.stl', stlBinario(12)).ok, true);
  assert.equal(S.validarArchivo('pieza.STL', txt('solid x\nfacet normal 0 0 1\n')).ok, true);
  assert.equal(S.validarArchivo('pieza.obj', txt('# blender\nv 1.0 2.0 3.0\n')).ok, true);
  assert.equal(S.validarArchivo('pieza.3mf', new Uint8Array([0x50, 0x4B, 3, 4, 0, 0])).ok, true);
  assert.equal(S.validarArchivo('pieza.step', txt('ISO-10303-21;\nHEADER;')).ok, true);
});

test('rechaza archivos disfrazados o peligrosos', () => {
  const casos = [
    ['virus.exe', stlBinario(1)],
    ['virus.stl.exe', stlBinario(1)],
    ['pieza.stl', txt('MZ\x90\x00 programa de windows')],
    ['pieza.stl', txt('\x7FELF binario linux')],
    ['pieza.stl', txt('#!/bin/bash\nrm -rf /')],
    ['pieza.stl', txt('<script>alert(1)</script>')],
    ['pieza.obj', txt('<?php system($_GET["c"]); ?>')],
    ['pieza.3mf', txt('no es un zip')],
    ['pieza.step', txt('%PDF-1.7')],
    ['pieza.html', txt('<html>')],
    ['pieza.svg', txt('<svg onload=alert(1)>')],
    ['vacio.stl', new Uint8Array(0)]
  ];
  for (const [n, b] of casos) assert.equal(S.validarArchivo(n, b).ok, false, 'aceptó ' + n);
});

test('rechaza archivos de más de 10 MB', () => {
  const grande = new Uint8Array(S.MAX_BYTES + 1);
  assert.equal(S.validarArchivo('grande.stl', grande).ok, false);
});

test('limpia nombres de archivo (sin rutas ni caracteres raros)', () => {
  assert.equal(S.nombreArchivoSeguro('../../etc/passwd.stl'), 'passwd.stl');
  assert.equal(S.nombreArchivoSeguro('C:\\Users\\x\\mi pieza<1>.stl'), 'mi_pieza_1_.stl');
  assert.equal(S.nombreArchivoSeguro('.htaccess'), 'htaccess');
});

// ---------- Anti-spam ----------
function almacen() {
  const d = {};
  return { getItem: (k) => (k in d ? d[k] : null), setItem: (k, v) => { d[k] = String(v); } };
}

test('bloquea envíos demasiado rápidos (bots)', () => {
  const ahora = 1_000_000;
  assert.equal(S.puedeEnviar(almacen(), ahora, ahora - 1000).ok, false);
  assert.equal(S.puedeEnviar(almacen(), ahora, ahora - 10000).ok, true);
});

test('limita a 3 envíos cada 10 minutos', () => {
  const st = almacen();
  const t0 = 5_000_000;
  for (let i = 0; i < 3; i++) {
    assert.equal(S.puedeEnviar(st, t0 + i, 0).ok, true);
    S.registrarEnvio(st, t0 + i);
  }
  assert.equal(S.puedeEnviar(st, t0 + 10, 0).ok, false);
  assert.equal(S.puedeEnviar(st, t0 + 11 * 60 * 1000, 0).ok, true);
});

test('no falla si el almacenamiento fue manipulado', () => {
  const st = almacen();
  st.setItem('ep3d_envios', '{"__proto__":{"x":1}}');
  assert.equal(S.puedeEnviar(st, 1e7, 0).ok, true);
  st.setItem('ep3d_envios', 'basura{{');
  assert.equal(S.puedeEnviar(st, 1e7, 0).ok, true);
});
