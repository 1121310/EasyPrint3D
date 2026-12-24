// Eliminar pedidos con registro, e intentos de contraseña que decide el administrador
'use strict';
process.env.EP3D_SCRYPT_N = String(2 ** 12);
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const C = require('../servidor/app/cripto');
const { crearServidor } = require('../servidor/app/servidor');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ep3d-p-')), CLAVE = 'Filamento-Azul-2026!', COD = 'EP-7KM3Q-X9TWA';
let srv, base, jefe, ana, ip = 1;
function navegador() {
  const n = { cookie: '', csrf: '' };
  n.pedir = async (m, ruta, cuerpo, extra) => {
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

test('eliminar: desaparece para el cliente y para el público, y queda registrado', async () => {
  assert.equal((await ana.pedir('GET', '/api/mis-pedidos')).j.pedidos.length, 1);
  assert.equal((await jefe.pedir('POST', '/api/admin/pedido/eliminar', { codigo: COD })).status, 400, 'pide un motivo');
  assert.equal((await ana.pedir('POST', '/api/admin/pedido/eliminar', { codigo: COD, motivo: 'porque sí' })).status, 403);
  assert.equal((await jefe.pedir('POST', '/api/admin/pedido/eliminar', { codigo: COD, motivo: 'Pedido duplicado' })).status, 200);
  assert.equal((await ana.pedir('GET', '/api/mis-pedidos')).j.pedidos.length, 0);
  assert.equal((await navegador().pedir('POST', '/api/pedido', { codigo: COD })).status, 404);
  assert.equal((await ana.pedir('POST', '/api/pedidos/vincular', { codigo: COD })).status, 404, 'no se puede revivir agregándolo otra vez');
  let r = await jefe.pedir('GET', '/api/admin/pedidos'); assert.equal(r.j.pedidos.length, 0); assert.equal(r.j.eliminados, 1);
  r = await jefe.pedir('GET', '/api/admin/eliminados');
  assert.equal(r.j.pedidos[0].eliminado.motivo, 'Pedido duplicado'); assert.equal(r.j.pedidos[0].eliminado.por, 'Jaime'); assert.equal(r.j.pedidos[0].cliente.correo, 'ana@correo.co');
  r = await jefe.pedir('GET', '/api/admin/auditoria');
  assert.ok(r.j.integridad.ok); assert.ok(r.j.eventos.some((e) => e.evento === 'admin_pedido_eliminado' && e.pedido === COD));
  assert.equal((await jefe.pedir('POST', '/api/admin/pedido', { codigo: COD, estado: 'enviado' })).status, 409);
});
test('restaurar: vuelve tal como estaba', async () => {
  assert.equal((await ana.pedir('POST', '/api/admin/pedido/restaurar', { codigo: COD })).status, 403);
  assert.equal((await jefe.pedir('POST', '/api/admin/pedido/restaurar', { codigo: COD })).status, 200);
  const r = await ana.pedir('GET', '/api/mis-pedidos'); assert.equal(r.j.pedidos[0].resumen, '10 llaveros'); assert.ok(!('eliminado' in r.j.pedidos[0]));
  assert.equal((await jefe.pedir('POST', '/api/admin/pedido/restaurar', { codigo: COD })).status, 404);
});
test('ajustes: solo el administrador, y con topes seguros', async () => {
  assert.equal((await ana.pedir('GET', '/api/admin/ajustes')).status, 403);
  assert.deepEqual((await jefe.pedir('GET', '/api/admin/ajustes')).j.ajustes, { intentos: 6, minutos: 15, avisarDesde: 3 });
  for (const malo of [{ intentos: 1000, minutos: 15, avisarDesde: 3 }, { intentos: 0, minutos: 15, avisarDesde: 3 }, { intentos: '5', minutos: 15, avisarDesde: 3 }, { intentos: 4, minutos: 15, avisarDesde: 5 }, {}])
    assert.equal((await jefe.pedir('POST', '/api/admin/ajustes', malo)).status, 400, JSON.stringify(malo));
  assert.equal((await ana.pedir('POST', '/api/admin/ajustes', { intentos: 15, minutos: 5, avisarDesde: 2 })).status, 403);
  assert.equal((await jefe.pedir('POST', '/api/admin/ajustes', { intentos: 4, minutos: 30, avisarDesde: 2 })).status, 200);
});
test('intentos: bloquea en el número elegido, avisa una vez y el cliente lo ve al entrar', async () => {
  const mal = () => navegador().pedir('POST', '/api/entrar', { correo: 'ana@correo.co', clave: 'no-es-esta-clave' });
  let r = await mal(); assert.equal(r.j.error, 'Correo o contraseña incorrectos.');
  r = await mal(); assert.match(r.j.error, /quedan 2/);
  r = await mal(); assert.match(r.j.error, /queda 1/);
  const otro = navegador(); r = await otro.pedir('POST', '/api/entrar', { correo: 'ana@correo.co', clave: CLAVE });
  assert.equal(r.status, 200); assert.equal(r.j.usuario.alerta.n, 3);
  await otro.pedir('POST', '/api/alerta/vista', {}); assert.equal((await otro.pedir('GET', '/api/sesion')).j.usuario.alerta, null);
  for (let i = 0; i < 4; i++) r = await mal();
  assert.match(r.j.error, /Espera 30 minutos/);
  r = await navegador().pedir('POST', '/api/entrar', { correo: 'ana@correo.co', clave: CLAVE }); assert.equal(r.status, 429, 'ni con la correcta mientras esté bloqueado');
  r = await jefe.pedir('GET', '/api/admin/ajustes'); assert.equal(r.j.avisos.length, 1, 'un solo aviso al día'); assert.equal(r.j.avisos[0].enviado, false);
  r = await jefe.pedir('GET', '/api/admin/auditoria'); assert.ok(r.j.eventos.some((e) => e.evento === 'admin_ajustes')); assert.ok(r.j.eventos.some((e) => e.evento === 'aviso_intentos'));
});
test('intentos: el mensaje es igual para un correo que no existe', async () => {
  const mal = (correo) => navegador().pedir('POST', '/api/entrar', { correo, clave: 'no-es-esta-clave' });
  await navegador().pedir('POST', '/api/registro', { nombre: 'Beto Ruiz', correo: 'beto@correo.co', clave: CLAVE, acepta: true });
  for (let i = 0; i < 5; i++) { const a = await mal('beto@correo.co'), b = await mal('fantasma@correo.co'); assert.equal(a.status, b.status); assert.equal(a.j.error, b.j.error); }
});
