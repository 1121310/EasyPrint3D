// Cobros por Bre-B: QR del dueño, cotización, comprobante y confirmación a mano
'use strict';
process.env.EP3D_RESERVA = '0'; // en la Raspberry la carpeta temporal es pequeña
process.env.EP3D_SCRYPT_N = String(2 ** 12);
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const C = require('../servidor/app/cripto');
const { crearServidor } = require('../servidor/app/servidor');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ep3d-p-')), CLAVE = 'Filamento-Azul-2026!', COD = 'EP-7KM3Q-X9TWA';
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
    if (/^\/api\/(equipo|pago|admin\/(pagos?|cobro))(\/|\?|$)/.test(ruta) && !extra) return cerrado(n, m, ruta, cuerpo);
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


const JPG = (x) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('foto de prueba ' + x)]), QR = JPG('qr');
const cargarQr = async (llave = '@easyprint', clave = CLAVE, n = jefe, foto = QR) => { const f = await cerrado(n, 'POST', '/api/admin/cobro/foto', foto); return f.status !== 200 ? f : n.pedir('POST', '/api/admin/cobro/guardar', { foto: f.j.id, llave, titular: 'EasyPrint 3D', clave }); };
const cotizar = (n, valor, codigo = COD) => n.pedir('POST', '/api/admin/pago/cotizar', { codigo, valor });
const avisar = (n, foto, valor = 85000, nota = 'Listo', codigo = COD) => cerrado(n, 'POST', `/api/pago/avisar?codigo=${codigo}&valor=${valor}&nota=${encodeURIComponent(nota)}`, foto);
const mio = async (n, codigo = COD) => (await n.pedir('GET', '/api/mis-pedidos')).j.pedidos.find((p) => p.codigo === codigo);

test('pagos: el QR lo cambia solo el dueño, con su contraseña y con una foto de verdad', async () => {
  assert.equal((await cotizar(jefe, 85000)).status, 400, 'sin QR no se cobra');
  assert.equal((await cargarQr('@ladron', CLAVE, ana)).status, 403);
  assert.equal((await cargarQr('@easyprint', 'otra-clave-cualquiera')).status, 401);
  assert.equal((await cargarQr('@easyprint', CLAVE, jefe, Buffer.from('<svg onload=alert(1)>'))).status, 400);
  assert.equal(srv.db.datos.cobro, null);
  assert.equal((await cargarQr()).status, 200);
  assert.equal((await jefe.pedir('POST', '/api/admin/cobro/guardar', { foto: 'inventada', llave: '@x-y', titular: 'Otro', clave: CLAVE })).status, 409);
  const viejo = srv.db.datos.cobro.qr.id; assert.equal((await cargarQr('@easyprint2', CLAVE, jefe, JPG('qr2'))).status, 200);
  assert.ok(!fs.existsSync(path.join(dir, 'archivos', viejo + '.ep3d')), 'el QR viejo no queda');
});
test('pagos: el cliente ve el QR solo cuando le confirman la cotización, y solo en su pedido', async () => {
  assert.equal((await ana.pedir('GET', '/api/pago/datos?codigo=' + COD)).status, 404); assert.equal((await ana.pedir('GET', '/api/pago/qr?codigo=' + COD)).status, 404);
  assert.equal((await mio(ana)).pago, undefined);
  for (const v of [0, -5, 1.5, '85000', 9e9]) assert.equal((await cotizar(jefe, v)).status, 400);
  assert.equal((await cotizar(ana, 1000)).status, 403);
  assert.equal((await cotizar(jefe, 85000)).status, 200);
  assert.deepEqual((({ valor, llave, titular }) => ({ valor, llave, titular }))((await ana.pedir('GET', '/api/pago/datos?codigo=' + COD)).j), { valor: 85000, llave: '@easyprint2', titular: 'EasyPrint 3D' });
  assert.ok((await ana.pedir('GET', '/api/pago/qr?codigo=' + COD)).b.equals(JPG('qr2')));
  const otra = navegador(); await otra.pedir('POST', '/api/registro', { nombre: 'Otra Persona', correo: 'otra@correo.co', clave: CLAVE, acepta: true });
  assert.equal((await otra.pedir('GET', '/api/pago/datos?codigo=' + COD)).status, 404); assert.equal((await avisar(otra, JPG('x'))).status, 404);
  assert.equal((await otra.pedir('GET', '/api/equipo/buzon')).status, 403, 'poder abrir el sobre no da entrada al panel'); assert.equal((await otra.pedir('GET', '/api/admin/pagos')).status, 403);
  assert.equal((await otra.pedir('POST', '/api/pedido', { codigo: COD })).j.pedido.pago, undefined, 'la consulta pública no muestra el cobro');
  assert.equal((await ana.pedir('GET', '/api/pago/datos?codigo=' + COD, undefined, { 'x-ep3d': '1' })).status, 426, 'nunca viaja abierto');
});
test('pagos: el comprobante no adelanta el pedido; lo hace el dueño', async () => {
  assert.equal((await avisar(ana, JPG('pago'), 1000)).status, 409, 'pagó viendo otro valor');
  assert.equal((await avisar(ana, Buffer.from('MZ programa que no es una foto'))).status, 400);
  assert.equal((await avisar(ana, JPG('pago'))).status, 200); assert.equal((await avisar(ana, JPG('pago'))).status, 409);
  let p = await mio(ana); assert.equal(p.estado, 'recibido'); assert.equal(p.pago.estado, 'avisado'); assert.ok(!('comprobantes' in p.pago) && !('confirmado' in p.pago));
  assert.equal((await cotizar(jefe, 90000)).status, 409, 'no se cambia el precio con un pago en revisión');
  let r = (await jefe.pedir('GET', '/api/admin/pagos')).j; assert.equal(r.porRevisar.length, 1); assert.equal(r.porRevisar[0].comprobantes[0].nota, 'Listo');
  assert.ok((await jefe.pedir('GET', `/api/admin/pago/comprobante?codigo=${COD}&n=0`)).b.equals(JPG('pago'))); assert.equal((await jefe.pedir('GET', `/api/admin/pago/comprobante?codigo=${COD}&n=7`)).status, 404);
  assert.equal((await ana.pedir('POST', '/api/admin/pago/resolver', { codigo: COD, llego: true })).status, 403);
  assert.equal((await jefe.pedir('POST', '/api/admin/pago/resolver', { codigo: COD, llego: false, motivo: 'Llegó menos' })).status, 200);
  p = await mio(ana); assert.equal(p.pago.estado, 'rechazado'); assert.equal(p.pago.motivo, 'Llegó menos');
  assert.equal((await avisar(ana, JPG('pago 2'))).status, 200);
  assert.equal((await jefe.pedir('POST', '/api/admin/pago/resolver', { codigo: COD, llego: true })).status, 200); assert.equal((await jefe.pedir('POST', '/api/admin/pago/resolver', { codigo: COD, llego: true })).status, 409);
  p = await mio(ana); assert.equal(p.estado, 'confirmado'); assert.equal(p.pago.estado, 'recibido');
  assert.equal((await ana.pedir('GET', '/api/pago/datos?codigo=' + COD)).status, 404, 'ya pagó: el QR se esconde');
  r = (await jefe.pedir('GET', '/api/admin/pagos')).j; assert.equal(r.recibidos.length, 1); assert.equal(r.mes, 85000);
  assert.ok(!fs.readdirSync(path.join(dir, 'archivos')).some((n) => fs.readFileSync(path.join(dir, 'archivos', n)).includes('foto de prueba')), 'las fotos se guardan cifradas');
});
test('pagos: avisa si reciclan un comprobante, y las fotos se van con la cuenta', async () => {
  const C2 = 'EP-7KM3Q-X9TWB'; assert.equal((await ana.pedir('POST', '/api/pedidos/vincular', { codigo: C2 })).status, 200);
  await cotizar(jefe, 20000, C2);
  assert.equal((await avisar(ana, Buffer.alloc(0), 20000, 'Sin foto', C2)).status, 200, 'la foto es opcional');
  const s = (await jefe.pedir('GET', '/api/admin/pagos')).j.porRevisar[0].comprobantes[0]; assert.equal(s.foto, false); assert.equal(s.repetido, null); assert.equal((await jefe.pedir('GET', `/api/admin/pago/comprobante?codigo=${C2}&n=0`)).status, 404);
  assert.equal((await jefe.pedir('POST', '/api/admin/pago/resolver', { codigo: C2, llego: false })).status, 200); assert.equal((await avisar(ana, JPG('pago'), 20000, '', C2)).status, 200);
  assert.equal((await jefe.pedir('GET', '/api/admin/pagos')).j.porRevisar[0].comprobantes[1].repetido, COD);
  assert.equal((await ana.pedir('POST', '/api/cuenta/borrar', { clave: CLAVE })).status, 200);
  assert.equal(fs.readdirSync(path.join(dir, 'archivos')).filter((n) => n.endsWith('.ep3d')).length, 1, 'solo queda el QR');
  const r = (await jefe.pedir('GET', '/api/admin/pagos')).j; assert.equal(r.porRevisar[0].cliente, 'Cuenta borrada'); assert.equal(r.recibidos.length, 1);
});
