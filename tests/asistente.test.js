'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const B = require('../assets/js/asistente-cerebro.js'), C = require('../assets/js/config.js'), P = require('../assets/js/precio.js');
const IA = require('../servidor/asistente/asistente.js');
const r = (q, a) => B.responder(q, C, P, a);

test('asistente: entiende preguntas como las escribe la gente', () => {
  const casos = { 'hola': 'saludo', 'cuanto me cuesta': 'precio', 'se me rompio la tapa de la licuadora': 'repuesto', 'va cerca del motor del carro': 'calor', 'me lo mandan a cali?': 'nacional',
    'aceptan nequi': 'pago', '¿Cuánto vale el envío?': 'envio', '¿Cuál es el más barato?': 'barato', '¿Se puede pintar?': 'acabado', 'no tengo archivo solo la idea': 'diseno', 'donde estan ubicados': 'ubicacion',
    'en que va mi pedido': 'pedido', 'es para el jardin y le cae agua': 'exterior', 'necesito algo flexible': 'flexible', 'eres un robot?': 'identidad', 'quiero hablar con una persona': 'contacto', 'imprimen armas': 'prohibido' };
  for (const [q, t] of Object.entries(casos)) assert.equal(r(q)?.tema, t, q);
});
test('asistente: no adivina lo que no sabe', () => { for (const q of ['quien gano el mundial', 'ayudame con la tarea de historia', '', '???']) assert.equal(r(q), null, q); });
test('asistente: con medidas usa las reglas del cotizador', () => {
  const x = r('12 x 8 x 4 cm en petg'), e = P.calcular({ volumenCm3: 384 * C.factorRellenoCaja, material: 'petg', calidad: 'estandar', acabado: 'ninguno', zona: 'recoger', relleno: 0.2, cantidad: 1 }, C);
  assert.ok(x.texto.includes(e.impresion.toString().replace(/\B(?=(\d{3})+$)/g, '.')), x.texto);
  assert.deepEqual(x.medidas, [120, 80, 40]);
  assert.match(x.acciones[0].u, /^cotizar\.html\?material=petg&largo=120&ancho=80&alto=40$/);
  assert.match(r('¿Y si pido 10?', { medidas: x.medidas, material: 'petg' }).texto, /^10 piezas/);
  assert.equal(r('40x40x40 cm').tema, 'tamano');
  assert.deepEqual(r('100x50x20').medidas, [100, 50, 20]);
});
test('asistente: toda sugerencia tiene respuesta y cada respuesta una forma', () => {
  const visto = new Set(), cola = ['hola', '40x40x40 cm', ...B.NOSE.sigue, 'eres un robot', 'imprimen armas', 'garantia', 'mi pedido', 'cuenta', 'donde estan', 'colores', 'comida', 'cancelar', 'minimo', 'pla', 'petg', 'abs', 'tpu'];
  const escena = fs.readFileSync(path.join(__dirname, '../assets/js/asistente-escena.js'), 'utf8');
  while (cola.length) { const q = cola.pop(); if (visto.has(q)) continue; visto.add(q); const x = r(q, { medidas: [100, 100, 50] }); assert.ok(x, 'sin respuesta: ' + q); assert.ok(escena.includes('    ' + x.forma + ': {'), x.forma); (x.sigue || []).forEach((s) => cola.push(s)); }
  assert.ok(visto.size > 30);
});
test('asistente: los botones solo llevan a páginas del sitio', () => {
  for (const q of ['hola', 'EP-7K2MQ-4X9TD', 'pla', 'donde estan', 'cuenta', 'mis datos', 'garantia']) for (const a of r(q).acciones) assert.ok(a.ig || fs.existsSync(path.join(__dirname, '..', a.u.split(/[?#]/)[0])), a.u);
});

const CLAVE = { cuenta: 'a'.repeat(32), clave: 'x'.repeat(40) };
const falsa = (texto, estado = 200) => { const f = async (u, o) => { f.n++; f.ultimo = [u, o]; return { ok: estado === 200, status: estado, json: async () => ({ result: { response: texto } }) }; }; f.n = 0; return f; };
const H = { 'x-ep3d': '1', 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' };
const env = (p) => JSON.stringify({ pregunta: p });

test('IA: sin clave queda apagada y no sale a internet', async () => {
  const f = falsa('hola'), a = IA.crear({ config: C, cuenta: '', clave: '', modelo: 'm', pedir: f });
  assert.deepEqual(await a.atender('GET', {}, '', '1'), [200, { ia: false }]);
  assert.deepEqual(await a.atender('POST', H, env('hola'), '1'), [200, { ia: false }]);
  assert.equal(f.n, 0);
});
test('IA: contesta, y el filtro quita enlaces, teléfonos y precios inventados', async () => {
  const con = async (t) => (await IA.crear({ config: C, ...CLAVE, modelo: 'm', pedir: falsa(t) }).atender('POST', H, env('x'), '1'))[1];
  assert.deepEqual(await con('Sí, se puede. **Usa PETG**.\nTEMA: materiales'), { ia: true, tema: 'materiales', texto: 'Sí, se puede. Usa PETG.' });
  for (const t of ['Entra a https://malo.com', 'Escribe a otro@malo.co', 'Llama al 300 123 4567', 'mira malo.com ya', '<img src=x>']) assert.match((await con(t)).texto, /una persona/, t);
  for (const t of ['Te cuesta $ 45.000 seguro', 'Vale 12.500 pesos', 'Te queda en 40 mil']) assert.match((await con(t)).texto, /no adivinar/, t);
  assert.match((await con('El envío en Bogotá vale $ 9.000. TEMA: envio')).texto, /9\.000/);
  assert.equal((await con('Hola. TEMA: loquesea')).tema, 'que');
});
test('IA: rechaza otras páginas, limita por visitante y por día', async () => {
  const f = falsa('Sí. TEMA: que'); let t = Date.parse('2026-12-24T12:00:00Z');
  const a = IA.crear({ config: C, ...CLAVE, modelo: 'm', pedir: f, topeDia: 10, ahora: () => t });
  assert.equal((await a.atender('POST', { ...H, 'x-ep3d': undefined }, env('a'), '1'))[0], 403);
  assert.equal((await a.atender('POST', { ...H, 'sec-fetch-site': 'cross-site' }, env('a'), '1'))[0], 403);
  assert.equal((await a.atender('POST', H, '{"pregunta":5}', '1'))[0], 400);
  for (let i = 0; i < 8; i++) assert.equal((await a.atender('POST', H, env('a'), '1'))[1].ia, true);
  assert.equal((await a.atender('POST', H, env('a'), '1'))[0], 429);
  await a.atender('POST', H, env('a'), '2'); await a.atender('POST', H, env('a'), '3');
  assert.deepEqual(await a.atender('POST', H, env('a'), '4'), [200, { ia: false }]);
  assert.equal(f.n, 10);
  t += 864e5; assert.equal((await a.atender('GET', {}, '', '4'))[1].ia, true);
});
test('IA: si Cloudflare rechaza la clave o se acaba el cupo, se pausa', async () => {
  const f = falsa('', 429), a = IA.crear({ config: C, ...CLAVE, modelo: 'm', pedir: f });
  const err = console.error; console.error = () => {};
  assert.deepEqual(await a.atender('POST', H, env('a'), '1'), [200, { ia: false }]); console.error = err;
  await a.atender('POST', H, env('a'), '1'); assert.equal(f.n, 1);
});
test('IA: el servicio no comparte datos con las cuentas', () => {
  const s = fs.readFileSync(path.join(__dirname, '../servidor/systemd/easyprint3d-asistente.service'), 'utf8');
  assert.match(s, /DynamicUser=yes/); assert.match(s, /InaccessiblePaths=.*easyprint3d-web/);
  const web = fs.readFileSync(path.join(__dirname, '../servidor/systemd/easyprint3d-web.service'), 'utf8'); assert.match(web, /IPAddressDeny=any/);
  const n = fs.readFileSync(path.join(__dirname, '../servidor/nginx-easyprint3d.conf'), 'utf8'); assert.match(n, /location = \/api\/asistente \{[^}]*proxy_set_header Cookie ""/);
});
