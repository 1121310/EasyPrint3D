// Cotizaciones directas a la Raspberry
'use strict';
process.env.EP3D_RESERVA = '0'; // en la Raspberry la carpeta temporal es pequeña
process.env.EP3D_SCRYPT_N = String(2 ** 12);
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const C = require('../servidor/app/cripto');
const { crearServidor } = require('../servidor/app/servidor');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ep3d-c-')), CLAVE = 'Filamento-Azul-2026!', COD = 'EP-7KM3Q-X9TWA';
let srv, base, jefe, ana, beto, ip = 1;
const Sobre = require('../assets/js/sobre.js');
async function cerrado(n, m, ruta, cuerpo) { // como assets/js/api.js
  const cab = { cookie: n.cookie, 'x-ep3d': '1', 'x-ep3d-csrf': n.csrf, 'x-real-ip': '198.51.100.7' };
  if (!n.canal || n.canalDe !== n.csrf) {
    let mal; n.canalDe = n.csrf;
    n.canal = await Sobre.acordar(async (pub) => { const r = await fetch(base + '/api/sobre/abrir', { method: 'POST', headers: { ...cab, 'content-type': 'application/json' }, body: JSON.stringify({ pub }) }), j = await r.json(); if (r.status !== 200) { mal = { status: r.status, j }; throw new Error('abrir'); } return j; }).catch((e) => { if (!mal) throw e; });
    if (mal) return mal;
  }
  const s = await n.canal.cerrar({ m, u: ruta }, cuerpo instanceof Uint8Array ? cuerpo : Buffer.from(m === 'POST' ? JSON.stringify(cuerpo || {}) : ''));
  const r = await fetch(base + `/api/sobre?c=${n.canal.id}&n=${s.n}`, { method: 'POST', headers: { ...cab, 'content-type': 'application/octet-stream' }, body: s.datos });
  if ((r.headers.get('content-type') || '').startsWith('application/json')) return { status: r.status, j: await r.json() };
  const p = await n.canal.abrir(s.n, await r.arrayBuffer());
  return p.cabeza.b ? { status: p.cabeza.s, b: Buffer.from(p.cuerpo) } : { status: p.cabeza.s, j: JSON.parse(Buffer.from(p.cuerpo).toString()) };
}
function navegador() {
  const n = { cookie: '', csrf: '' };
  n.pedir = async (m, ruta, cuerpo, extra) => {
    if (/^\/api\/(equipo|pago|admin\/(pagos?|cobro|pedido\/archivo))(\/|\?|$)/.test(ruta) && !extra) return cerrado(n, m, ruta, cuerpo);
    const h = { 'x-real-ip': '198.51.100.' + (ip++ % 250), ...extra };
    if (n.cookie) h.cookie = n.cookie;
    if (m === 'POST') Object.assign(h, { 'content-type': 'application/json', 'x-ep3d': '1', 'x-ep3d-csrf': n.csrf });
    const r = await fetch(base + ruta, { method: m, headers: h, body: cuerpo && JSON.stringify(cuerpo) }), sc = r.headers.get('set-cookie');
    if (sc) n.cookie = sc.split(';')[0];
    const j = await r.json(); if (j.csrf) n.csrf = j.csrf;
    return { status: r.status, j };
  };
  return n;
}
test.before(async () => {
  srv = crearServidor({ dir }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); base = 'http://127.0.0.1:' + srv.address().port;
  const s = C.nuevoSecretoTotp();
  srv.db.datos.usuarios.jefe = { id: 'jefe', nombre: 'Jaime', correo: 'jefe@easyprint.co', rol: 'admin', hash: await C.hashClave(CLAVE, srv.db.claves.pimienta), creado: new Date().toISOString(), totp: { secreto: s, activo: true, ultimoPaso: -1, respaldo: [] } };
  jefe = navegador(); ana = navegador();
  let r = await jefe.pedir('POST', '/api/entrar', { correo: 'jefe@easyprint.co', clave: CLAVE });
  r = await jefe.pedir('POST', '/api/entrar/dos-pasos', { paso: r.j.paso, codigo: C.hotp(C.desdeBase32(s), C.pasoTotp()) }); assert.equal(r.status, 200);
  await ana.pedir('POST', '/api/registro', { nombre: 'Ana Pérez', correo: 'ana@correo.co', clave: CLAVE, acepta: true });
  await ana.pedir('POST', '/api/pedidos/vincular', { codigo: COD, resumen: '10 llaveros' });
});
test.after(() => { srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });
const dosPasos = async (n) => { const r = await n.pedir('POST', '/api/dos-pasos/iniciar', {}); assert.equal((await n.pedir('POST', '/api/dos-pasos/activar', { codigo: C.hotp(C.desdeBase32(r.j.secreto), C.pasoTotp()) })).status, 200); };
const dar = (permisos, correo = 'beto@correo.co', clave = CLAVE) => jefe.pedir('POST', '/api/admin/equipo/guardar', { correo, permisos, clave });



const STL = (n) => { const b = Buffer.alloc(84 + 50 * n, 7); b.writeUInt32LE(n, 80); return b; };
const DATOS = { nombre: 'Marta Ríos', telefono: '300 123 4567', email: 'marta@correo.co', departamento: 'Bogotá D.C.', ciudad: 'Bogotá', direccion: 'Calle 10 # 5-20', mensaje: 'Soporte para pared', detalle: 'Cotización EasyPrint 3D\nMaterial: PLA / Negro', resumen: '1 en PLA, negro. Estimado $20.000' };
const pedirla = (x, n = navegador()) => n.pedir('POST', '/api/cotizacion', { ...DATOS, ...x });
const subir = (t, b, cab = {}) => fetch(base + '/api/cotizacion/archivo?t=' + t, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-ep3d': '1', ...cab }, body: b }).then(async (r) => ({ status: r.status, j: await r.json() }));

test('cotización: llega sin cuenta, con su archivo cifrado, y el panel la ve completa', async () => {
  const f = STL(100000); // 5 MB: dos partes
  const r = await pedirla({ archivo: { nombre: '../../pieza rara.stl', tam: f.length } }); assert.equal(r.status, 200, r.j.error);
  assert.equal((await subir('inventada', f)).status, 404); assert.equal((await subir(r.j.subir, f, { 'x-ep3d': '' })).status, 403);
  assert.equal((await subir(r.j.subir, f.subarray(0, 500))).status, 400); assert.equal((await subir(r.j.subir, f)).status, 200); assert.equal((await subir(r.j.subir, f)).status, 404, 'una sola vez');
  const p = (await jefe.pedir('GET', '/api/admin/pedidos')).j.pedidos.find((x) => x.codigo === r.j.codigo);
  assert.equal(p.cliente, null); assert.equal(p.cotizacion.nombre, 'Marta Ríos'); assert.equal(p.cotizacion.telefono, '3001234567'); assert.ok(!/[\\/ ]/.test(p.cotizacion.archivo.nombre)); assert.ok(!('id' in p.cotizacion.archivo));
  const t = []; for (let n = 0; n < p.cotizacion.archivo.partes; n++) t.push((await jefe.pedir('GET', `/api/admin/pedido/archivo?codigo=${r.j.codigo}&n=${n}`)).b); assert.ok(Buffer.concat(t).equals(f));
  assert.equal((await ana.pedir('GET', `/api/admin/pedido/archivo?codigo=${r.j.codigo}&n=0`)).status, 403);
  const pub = JSON.stringify((await ana.pedir('POST', '/api/pedido', { codigo: r.j.codigo })).j); assert.ok(!/Marta|3001234567|Calle/.test(pub), 'la consulta pública no muestra datos');
  assert.equal((await ana.pedir('POST', '/api/pedidos/vincular', { codigo: r.j.codigo })).status, 200, 'después crea su cuenta y la agrega'); assert.ok(!/3001234567/.test(JSON.stringify((await ana.pedir('GET', '/api/mis-pedidos')).j)));
  assert.equal((await ana.pedir('POST', '/api/cuenta/borrar', { clave: CLAVE })).status, 200);
  assert.ok(!JSON.stringify(srv.db.datos.pedidos).includes('Marta') && !fs.readdirSync(path.join(dir, 'archivos')).some((n) => n.endsWith('.ep3d')), 'se va con la cuenta');
});
test('cotización: rechaza basura, programas y abusos', async () => {
  for (const x of [{ nombre: '<script>' }, { telefono: '123' }, { email: 'nada' }, { departamento: '' }, { direccion: '' }, { trampa: 'bot' }, { archivo: { nombre: 'a.stl', tam: 99e6 } }]) assert.equal((await pedirla(x)).status, 400, JSON.stringify(x));
  const mz = Buffer.from('MZ esto es un programa disfrazado'), r = await pedirla({ archivo: { nombre: 'pieza.stl', tam: mz.length } });
  assert.equal((await subir(r.j.subir, mz)).status, 400);
  assert.equal((await jefe.pedir('GET', '/api/admin/pedidos')).j.pedidos.find((x) => x.codigo === r.j.codigo).cotizacion.falta, 'pieza.stl', 'la cotización queda aunque falle el archivo');
  const n = navegador(); let s; for (let i = 0; i < 7; i++) s = (await fetch(base + '/api/cotizacion', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ep3d': '1', 'x-real-ip': '203.0.113.9' }, body: JSON.stringify(DATOS) })).status; assert.equal(s, 429); assert.ok(n);
});
test('QR: un trabajador lo cambia solo si el dueño se lo permitió, con la contraseña de él', async () => {
  const w = navegador(), foto = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('qr de prueba')]);
  await w.pedir('POST', '/api/registro', { nombre: 'Wil Mora', correo: 'wil@correo.co', clave: 'Otra-Clave-Larga-77', acepta: true });
  await dar(['pagos'], 'wil@correo.co'); await dosPasos(w);
  assert.equal((await w.pedir('GET', '/api/admin/pagos')).status, 200); assert.equal((await cerrado(w, 'POST', '/api/admin/cobro/foto', foto)).status, 403);
  await dar(['cobro'], 'wil@correo.co'); assert.deepEqual((await w.pedir('GET', '/api/sesion')).j.usuario.permisos, ['pedidos', 'pagos', 'cobro']);
  const f = await cerrado(w, 'POST', '/api/admin/cobro/foto', foto), g = (clave) => w.pedir('POST', '/api/admin/cobro/guardar', { foto: f.j.id, llave: '@easyprint', titular: 'EasyPrint 3D', clave });
  assert.equal((await g(CLAVE)).status, 401); assert.equal((await g('Otra-Clave-Larga-77')).status, 200);
  const r = (await jefe.pedir('GET', '/api/admin/pagos')).j.cobro; assert.equal(r.por, 'Wil Mora'); assert.equal(r.yo, false);
});
test('dos pasos: el dueño puede dispensar a un trabajador, menos para el QR y las contraseñas', async () => {
  const w = navegador(), g = (permisos, sinDosPasos, n = jefe) => n.pedir('POST', '/api/admin/equipo/guardar', { correo: 'xime@correo.co', permisos, sinDosPasos, clave: CLAVE });
  await w.pedir('POST', '/api/registro', { nombre: 'Xime Paz', correo: 'xime@correo.co', clave: CLAVE, acepta: true });
  assert.equal((await g(['pedidos'], false)).status, 200); assert.equal((await w.pedir('GET', '/api/admin/pedidos')).j.necesitaDosPasos, true);
  assert.equal((await g(['cobro', 'claves'], true)).status, 200);
  for (const u of ['/api/admin/pedidos', '/api/admin/pagos', '/api/equipo/buzon']) assert.equal((await w.pedir('GET', u)).status, 200, u);
  const r = await w.pedir('POST', '/api/admin/usuario/restablecer', { id: 'x' }); assert.equal(r.status, 403); assert.ok(!r.j.necesitaDosPasos);
  assert.equal((await w.pedir('POST', '/api/admin/cobro/guardar', { llave: '@ladron', titular: 'Otro', clave: CLAVE })).status, 403);
  assert.equal((await g(['pedidos'], true, w)).status, 403, 'nadie se dispensa solo');
  await g(['pedidos'], false); assert.equal((await w.pedir('GET', '/api/admin/pedidos')).status, 403, 'se retira al instante');
  const d = srv.db.datos.usuarios.jefe, t = d.totp; d.sinDosPasos = true; d.totp = null; assert.equal((await jefe.pedir('GET', '/api/admin/pedidos')).status, 403, 'el dueño siempre los necesita'); d.totp = t; delete d.sinDosPasos;
});
