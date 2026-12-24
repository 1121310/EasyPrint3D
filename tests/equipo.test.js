// Equipo con permisos y mensajes internos
'use strict';
process.env.EP3D_RESERVA = '0'; // en la Raspberry la carpeta temporal es pequeña
process.env.EP3D_SCRYPT_N = String(2 ** 12);
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const C = require('../servidor/app/cripto');
const { Mensajes } = require('../servidor/app/mensajes');
const { crearServidor } = require('../servidor/app/servidor');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ep3d-e-')), CLAVE = 'Filamento-Azul-2026!', COD = 'EP-7KM3Q-X9TWA';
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
    if (ruta.startsWith('/api/equipo/') && !extra) return cerrado(n, m, ruta, cuerpo);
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

test('equipo: solo el dueño da acceso, con su contraseña, a una cuenta que ya existe', async () => {
  beto = navegador();
  await beto.pedir('POST', '/api/registro', { nombre: 'Beto Ruiz', correo: 'beto@correo.co', clave: CLAVE, acepta: true });
  assert.equal((await beto.pedir('GET', '/api/admin/pedidos')).status, 403);
  assert.equal((await ana.pedir('POST', '/api/admin/equipo/guardar', { correo: 'ana@correo.co', permisos: ['pedidos'], clave: CLAVE })).status, 403);
  assert.equal((await dar(['pedidos'], 'beto@correo.co', 'otra-clave-cualquiera')).status, 401);
  assert.equal((await dar(['pedidos'], 'nadie@correo.co')).status, 404);
  assert.equal((await dar(['todo'])).status, 400);
  assert.equal((await dar(['pedidos'], 'jefe@easyprint.co')).status, 400);
  assert.equal((await dar(['pedidos'])).status, 200);
});
test('equipo: exige dos pasos y respeta cada permiso', async () => {
  let r = await beto.pedir('GET', '/api/admin/pedidos'); assert.equal(r.status, 403); assert.equal(r.j.necesitaDosPasos, true);
  await dosPasos(beto);
  assert.equal((await beto.pedir('GET', '/api/admin/pedidos')).status, 200);
  assert.equal((await beto.pedir('POST', '/api/admin/pedido', { codigo: COD, estado: 'confirmado' })).status, 403, 'confirmar un pago pide su propio permiso');
  assert.equal((await jefe.pedir('POST', '/api/admin/pedido', { codigo: COD, estado: 'confirmado' })).status, 200);
  assert.equal((await beto.pedir('POST', '/api/admin/pedido', { codigo: COD, estado: 'impresion' })).status, 200);
  for (const [m, u, c] of [['GET', '/api/admin/usuarios'], ['GET', '/api/admin/estadisticas'], ['GET', '/api/admin/servidor'], ['GET', '/api/admin/auditoria'], ['GET', '/api/admin/eliminados'], ['POST', '/api/admin/pedido/eliminar', { codigo: COD, motivo: 'prueba' }], ['POST', '/api/admin/usuario/restablecer', { id: 'x' }], ['POST', '/api/admin/usuario/bloquear', { id: 'x' }],
    ['GET', '/api/admin/equipo'], ['POST', '/api/admin/equipo/guardar', { correo: 'beto@correo.co', permisos: ['servidor'], clave: CLAVE }], ['POST', '/api/admin/equipo/quitar', { id: 'x' }], ['GET', '/api/admin/ajustes'], ['POST', '/api/admin/ajustes', { intentos: 15, minutos: 5, avisarDesde: 2 }]])
    assert.equal((await beto.pedir(m, u, c)).status, 403, m + ' ' + u);
});
test('equipo: no puede tocar la contraseña del dueño ni la de un compañero', async () => {
  await dar(['claves']); const us = srv.db.datos.usuarios, id = (c) => Object.values(us).find((u) => u.correo === c).id;
  assert.deepEqual((await beto.pedir('GET', '/api/sesion')).j.usuario.permisos, ['clientes', 'claves'], 'claves incluye ver clientes, y pedidos se retiró al instante');
  assert.equal((await beto.pedir('GET', '/api/admin/pedidos')).status, 403);
  await jefe.pedir('POST', '/api/admin/equipo/guardar', { correo: 'ana@correo.co', permisos: [], clave: CLAVE });
  for (const c of ['jefe@easyprint.co', 'ana@correo.co']) for (const r of ['restablecer', 'bloquear']) assert.ok([400, 403].includes((await beto.pedir('POST', '/api/admin/usuario/' + r, { id: id(c), bloqueado: true })).status), c + ' ' + r);
  assert.ok(!us[id('jefe@easyprint.co')].bloqueado && !us[id('ana@correo.co')].bloqueado);
  const r = await beto.pedir('GET', '/api/admin/usuarios'); assert.ok(!JSON.stringify(r.j).includes('scrypt'), 'nadie ve contraseñas');
});
test('mensajes: canal de todos y conversación privada con el dueño', async () => {
  await dosPasos(ana);
  const M = (n, con, texto) => n.pedir('POST', '/api/equipo/mensaje', { con, texto }), id = (c) => Object.values(srv.db.datos.usuarios).find((u) => u.correo === c).id;
  assert.equal((await M(jefe, 'todos', 'Buenos días\u202e')).status, 200);
  assert.equal((await M(beto, 'dueno', 'Se acabó el PETG')).status, 200);
  assert.equal((await M(jefe, id('beto@correo.co'), 'Ya compro')).status, 200);
  const leer = async (n, con) => (await n.pedir('GET', '/api/equipo/mensajes?con=' + con)).j.mensajes.map((m) => m.texto);
  assert.deepEqual(await leer(ana, 'todos'), ['Buenos días']);
  assert.deepEqual(await leer(beto, 'dueno'), ['Se acabó el PETG', 'Ya compro']);
  assert.deepEqual(await leer(ana, id('beto@correo.co')), [], 'pida lo que pida, un trabajador solo ve lo suyo');
  assert.deepEqual(await leer(jefe, id('beto@correo.co')), ['Se acabó el PETG', 'Ya compro']);
  const b = (await jefe.pedir('GET', '/api/equipo/buzon')).j.conversaciones.find((c) => c.nombre === 'Beto Ruiz'); assert.equal(b.nuevos, 0);
  assert.equal((await ana.pedir('GET', '/api/equipo/buzon')).j.conversaciones[0].nuevos, 1);
  await ana.pedir('POST', '/api/equipo/leido', { con: 'todos', n: 1 }); assert.equal((await ana.pedir('GET', '/api/equipo/buzon')).j.conversaciones[0].nuevos, 0);
  assert.equal((await M(jefe, 'todos', '  \n ')).status, 400);
});
const bin = (n, u, b) => cerrado(n, 'POST', u, b);
async function bajar(n, id) { const t = []; for (let i = 0; ; i++) { const r = await n.pedir('GET', `/api/equipo/archivo?id=${id}&n=${i}`); if (r.status !== 200) return i ? { status: 200, b: Buffer.concat(t) } : r; t.push(r.b); } }
async function mandar(n, con, nombre, b) {
  const r = await n.pedir('POST', '/api/equipo/archivo/iniciar', { con, nombre, tam: b.length, texto: 'mira' }); assert.equal(r.status, 200, r.j.error); let f;
  for (let i = 0; i * r.j.parte < b.length; i++) { f = await bin(n, `/api/equipo/archivo/parte?id=${r.j.id}&n=${i}`, b.subarray(i * r.j.parte, (i + 1) * r.j.parte)); assert.equal(f.status, 200, f.j.error); }
  assert.ok(f.j.listo); return r.j.id;
}
const crypto = require('node:crypto'), P = 4 * 1048576;
test('archivos: van por partes, cifrados, y solo los abre quien está en la conversación', async () => {
  const foto = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.from('SECRETO-VISIBLE'.repeat(50)), crypto.randomBytes(P * 2)]);
  const id = await mandar(beto, 'dueno', '../../mal\u202egnp.<b>.png', foto);
  const r = await bajar(jefe, id); assert.ok(r.b.equals(foto)); assert.equal((await bajar(beto, id)).status, 200);
  assert.equal((await bajar(ana, id)).status, 404, 'otro trabajador no'); assert.equal((await bajar(navegador(), id)).status, 401);
  const m = (await jefe.pedir('GET', '/api/equipo/mensajes?con=' + Object.values(srv.db.datos.usuarios).find((u) => u.correo === 'beto@correo.co').id)).j.mensajes.at(-1);
  assert.equal(m.texto, 'mira'); assert.equal(m.archivo.nombre, '_.._malgnp._b_.png'); assert.equal(m.archivo.tam, foto.length); assert.equal(m.archivo.tipo, 'image/png');
  const f = path.join(dir, 'archivos', id + '.ep3d'), crudo = fs.readFileSync(f); assert.ok(!crudo.includes('SECRETO')); assert.equal(fs.statSync(f).mode & 0o777, 0o600);
  // Partes cambiadas de lugar: no se entrega nada
  const g = P + 33, c = Buffer.concat([crudo.subarray(g, 2 * g), crudo.subarray(0, g), crudo.subarray(2 * g)]); fs.writeFileSync(f, c); assert.equal((await bajar(jefe, id)).status, 500); fs.writeFileSync(f, crudo);
});
test('archivos: rechaza programas, tamaños falsos y subidas ajenas; un html no pasa por foto', async () => {
  const ini = (n, o) => n.pedir('POST', '/api/equipo/archivo/iniciar', { con: 'todos', nombre: 'a.stl', tam: 10, ...o });
  for (const [o, e] of [[{ nombre: 'virus.EXE' }, 400], [{ nombre: 'x.html' }, 400], [{ nombre: '..' }, 400], [{ tam: 0 }, 400], [{ tam: 1.5 }, 400], [{ tam: 501 * 1048576 }, 413]]) assert.equal((await ini(ana, o)).status, e, JSON.stringify(o));
  const id = (await ini(ana)).j.id, u = `/api/equipo/archivo/parte?id=${id}&n=`;
  assert.equal((await bin(jefe, u + 0, Buffer.alloc(10))).status, 404); assert.equal((await bin(ana, u + 1, Buffer.alloc(10))).status, 409); assert.equal((await bin(ana, u + 0, Buffer.alloc(11))).status, 400);
  assert.equal((await ana.pedir('POST', '/api/equipo/archivo/cancelar', { id })).status, 200); assert.ok(!fs.readdirSync(path.join(dir, 'archivos')).some((n) => n.endsWith('.parcial')));
  const p = await mandar(ana, 'todos', 'foto.png', Buffer.from('<script>alert(1)</script>')), m = (await jefe.pedir('GET', '/api/equipo/mensajes?con=todos')).j.mensajes.at(-1);
  assert.equal(m.archivo.id, p); assert.equal(m.archivo.tipo, null, 'no es una foto aunque lo diga el nombre');
});
test('equipo: foto de perfil pequeña, solo JPEG y solo visible para el equipo', async () => {
  const F = (n, foto) => n.pedir('POST', '/api/equipo/foto', { foto }), jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(900)]).toString('base64');
  assert.equal((await F(ana, jpg)).status, 200); assert.equal((await F(ana, Buffer.from('<svg onload=alert(1)>'.repeat(9)).toString('base64'))).status, 400); assert.equal((await F(navegador(), jpg)).status, 401);
  const g = (await jefe.pedir('GET', '/api/equipo/buzon')).j.gente, id = Object.keys(g).find((k) => g[k].foto); assert.equal((await ana.pedir('GET', '/api/equipo/foto?id=' + id)).b.toString('base64'), jpg);
});
test('sobre: Cloudflare solo ve bytes cerrados, y lo abierto, repetido o cambiado se rechaza', async () => {
  const visto = [], real = globalThis.fetch; globalThis.fetch = async (u, o) => { const r = await real(u, o), c = Buffer.from(await r.clone().arrayBuffer()); visto.push(String(u), Buffer.from(o.body || '').toString('latin1'), c.toString('latin1')); return r; };
  try { await jefe.pedir('POST', '/api/equipo/mensaje', { con: 'todos', texto: 'ORO-EN-LA-CAJA' }); await ana.pedir('GET', '/api/equipo/mensajes?con=todos'); } finally { globalThis.fetch = real; }
  assert.ok(visto.length >= 6); for (const v of visto) for (const t of ['ORO-EN', 'mensaje', 'todos', 'Jaime']) assert.ok(!v.includes(t), t);
  for (const [m, u] of [['GET', 'buzon'], ['GET', 'mensajes?con=todos'], ['POST', 'mensaje'], ['GET', 'foto?id=jefe'], ['GET', 'archivo?id=x&n=0'], ['POST', 'archivo/iniciar']]) assert.equal((await jefe.pedir(m, '/api/equipo/' + u, m === 'POST' ? { con: 'todos', texto: 'x' } : undefined, {})).status, 426, u);
  const env = async (n, s, b) => (await fetch(base + `/api/sobre?c=${jefe.canal.id}&n=${s}`, { method: 'POST', headers: { cookie: n.cookie, 'x-ep3d': '1', 'x-ep3d-csrf': n.csrf, 'content-type': 'application/octet-stream' }, body: b })).status;
  const s = await jefe.canal.cerrar({ m: 'GET', u: '/api/equipo/buzon' }, Buffer.alloc(0)), malo = Buffer.from(new Uint8Array(s.datos)); malo[3] ^= 1;
  assert.equal(await env(jefe, s.n, malo), 409, 'cambiado'); assert.equal(await env(ana, s.n, s.datos), 409, 'canal de otra persona'); assert.equal(await env(jefe, s.n + 1, s.datos), 409, 'otro número');
  assert.equal(await env(jefe, s.n, s.datos), 200); assert.equal(await env(jefe, s.n, s.datos), 409, 'repetido');
  const p = await cerrado(jefe, 'POST', '/api/sobre/abrir', {}); assert.equal(p.status, 404, 'un sobre no lleva otro sobre');
  const { huella } = require('../servidor/app/sobre'), id = srv.db.datos.identidad; assert.equal(await Sobre.huella(id.publica), huella(id.publica)); assert.ok(!fs.readFileSync(path.join(dir, 'datos.ep3d')).includes(id.privada));
});
test('archivos: solo el dueño los elimina; van al disco USB y vuelven al restaurar', async () => {
  const R = require('../servidor/app/respaldo'), t = fs.mkdtempSync(path.join(os.tmpdir(), 'ep3d-u-')), cfg = R.crearLlave('una frase bien larga');
  const id = await mandar(ana, 'todos', 'pieza.stl', Buffer.from('solid x')), eq = path.join(t, 'usb', 'equipo', id + '.ep3d');
  srv.db.guardar(); const copia = () => { fs.mkdirSync(path.join(t, 'usb'), { recursive: true }); return R.copiarEn(path.join(t, 'usb'), cfg, { datos: dir, limpios: path.join(t, 'no') }); };
  const e = copia(); assert.equal(e.equipo, 3); assert.equal(e.sinEspacio, 0); assert.ok(fs.existsSync(eq));
  const c = path.join(t, 'usb', 'copias'); R.restaurar(path.join(c, fs.readdirSync(c)[0]), path.join(t, 'nuevo'), 'una frase bien larga');
  const s2 = crearServidor({ dir: path.join(t, 'nuevo') }); await new Promise((ok) => s2.listen(0, '127.0.0.1', ok));
  const antes = base; base = `http://127.0.0.1:${s2.address().port}`; const otra = Object.assign(navegador(), { cookie: ana.cookie, csrf: ana.csrf }); assert.equal((await bajar(otra, id)).b.toString(), 'solid x'); base = antes; s2.close();
  assert.equal((await ana.pedir('POST', '/api/equipo/archivo/borrar', { id })).status, 403); assert.equal((await jefe.pedir('POST', '/api/equipo/archivo/borrar', { id })).status, 200);
  assert.equal((await bajar(ana, id)).status, 404); assert.equal((await ana.pedir('GET', '/api/equipo/mensajes?con=todos')).j.mensajes.at(-1).archivo.borrado, true);
  copia(); assert.ok(!fs.existsSync(eq), 'también se borra del disco'); fs.rmSync(t, { recursive: true, force: true });
});
test('mensajes: cifrados en disco, y se nota si alguien los toca', () => {
  const f = path.join(dir, 'mensajes.ep3d'), crudo = fs.readFileSync(f, 'utf8'), k = srv.db.claves.datos;
  for (const t of ['PETG', 'Beto', 'todos']) assert.ok(!crudo.includes(t) && !Buffer.from(crudo, 'base64').toString('latin1').includes(t));
  const l = crudo.trim().split('\n'), en = (lineas) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ep3d-m-')); fs.mkdirSync(d + '/copias'); fs.writeFileSync(d + '/mensajes.ep3d', lineas.join('\n') + '\n'); const m = new Mensajes(d, k); fs.rmSync(d, { recursive: true }); return m; };
  assert.ok(en(l).integro); assert.equal(en(l).lista.length, 7);
  assert.ok(!en([l[0], ...l.slice(2)]).integro, 'quitar uno'); assert.ok(!en([l[1], l[0], ...l.slice(2)]).integro, 'cambiar el orden');
});
test('equipo: al quitarlo pierde el acceso al instante y todo queda registrado', async () => {
  const id = Object.values(srv.db.datos.usuarios).find((u) => u.correo === 'beto@correo.co').id;
  assert.equal((await beto.pedir('POST', '/api/cuenta/borrar', { clave: CLAVE })).status, 403);
  assert.equal((await jefe.pedir('POST', '/api/admin/equipo/quitar', { id })).status, 200);
  assert.equal((await beto.pedir('GET', '/api/equipo/buzon')).status, 401);
  const r = await jefe.pedir('GET', '/api/admin/auditoria'), ev = r.j.eventos.map((e) => e.evento); assert.ok(r.j.integridad.ok);
  for (const e of ['equipo_agregado', 'equipo_permisos', 'equipo_quitado', 'equipo_archivo_borrado']) assert.ok(ev.includes(e), e);
  assert.equal((await jefe.pedir('GET', '/api/equipo/mensajes?con=' + id)).j.mensajes.length, 3, 'lo hablado se conserva');
});
const dora = navegador(), elio = navegador();
test('directorio: cada quien ve a toda la empresa con su cargo, y solo el dueño los cambia', async () => {
  const id = (c) => Object.values(srv.db.datos.usuarios).find((u) => u.correo === c).id;
  for (const [n, nombre, correo] of [[dora, 'Dora Páez', 'dora@correo.co'], [elio, 'Elio Mora', 'elio@correo.co']]) await n.pedir('POST', '/api/registro', { nombre, correo, clave: CLAVE, acepta: true });
  assert.equal((await jefe.pedir('POST', '/api/admin/equipo/guardar', { correo: 'dora@correo.co', permisos: [], cargo: 'Administrador', clave: CLAVE })).status, 200);
  assert.equal((await dar(['pedidos'], 'elio@correo.co')).status, 200);
  await dosPasos(dora); await dosPasos(elio);
  assert.equal((await jefe.pedir('POST', '/api/admin/equipo/cargo', { id: id('elio@correo.co'), cargo: '  Despachos ' })).j.cargo, 'Despachos');
  assert.equal((await jefe.pedir('POST', '/api/admin/equipo/cargo', { id: id('elio@correo.co'), cargo: '<b>' })).status, 400);
  assert.equal((await jefe.pedir('POST', '/api/admin/equipo/cargo', { id: 'nadie', cargo: 'X' })).status, 404);
  assert.equal((await elio.pedir('POST', '/api/admin/equipo/cargo', { id: id('elio@correo.co'), cargo: 'CEO' })).status, 403);
  const g = (await elio.pedir('GET', '/api/equipo/buzon')).j;
  assert.deepEqual(['jefe@easyprint.co', 'dora@correo.co', 'elio@correo.co'].map((c) => g.gente[id(c)].cargo), ['CEO', 'Administrador', 'Despachos']);
  assert.ok(g.conversaciones.some((c) => c.nombre === 'Dora Páez') && !JSON.stringify(g).includes('@'), 've a sus compañeros, pero no sus correos');
});
test('directorio: dos trabajadores se escriben; el dueño lee, nadie más entra', async () => {
  const id = (c) => Object.values(srv.db.datos.usuarios).find((u) => u.correo === c).id, A = id('dora@correo.co'), B = id('elio@correo.co');
  const caro = navegador();
  await caro.pedir('POST', '/api/registro', { nombre: 'Caro Díaz', correo: 'caro@correo.co', clave: CLAVE, acepta: true });
  assert.equal((await dar([], 'caro@correo.co')).status, 200); await dosPasos(caro);
  const M = (n, con, texto) => n.pedir('POST', '/api/equipo/mensaje', { con, texto }), buzon = async (n) => (await n.pedir('GET', '/api/equipo/buzon')).j.conversaciones;
  const leer = (n, con) => n.pedir('GET', '/api/equipo/mensajes?con=' + encodeURIComponent(con));
  assert.equal((await M(elio, A, 'Dora, ¿ya salió el paquete?')).status, 200);
  assert.equal((await buzon(dora)).find((c) => c.id === B).nuevos, 1);
  assert.equal((await M(dora, B, 'Sí, a las 3')).status, 200);
  assert.deepEqual((await leer(elio, A)).j.mensajes.map((m) => m.texto), ['Dora, ¿ya salió el paquete?', 'Sí, a las 3']);
  const par = 'par:' + [A, B].sort().join(':');
  assert.ok([403, 404].includes((await leer(caro, par)).status)); assert.ok([403, 404].includes((await M(caro, par, 'hola')).status));
  assert.ok(!JSON.stringify(await buzon(caro)).includes('a las 3'));
  assert.ok(!(await leer(caro, A)).j.mensajes.length && !(await leer(elio, 'dueno')).j.mensajes.some((m) => m.texto === 'Sí, a las 3'));
  const f = (await buzon(jefe)).find((c) => c.id === par); assert.ok(f.ajena && f.nuevos === 0);
  assert.equal((await leer(jefe, par)).j.mensajes.length, 2);
  assert.equal((await M(jefe, par, 'hola')).status, 403);
  const foto = await mandar(dora, B, 'guia.pdf', Buffer.from('%PDF-1.4 guía'));
  const arch = (await leer(elio, A)).j.mensajes.pop().archivo.id;
  assert.ok(foto); assert.equal((await bajar(elio, arch)).status, 200); assert.equal((await bajar(jefe, arch)).status, 200); assert.equal((await bajar(caro, arch)).status, 404);
  const u = srv.db.datos.usuarios[A], antes = { ...u };
  assert.equal((await jefe.pedir('POST', '/api/admin/equipo/quitar', { id: A })).status, 200);
  assert.equal((await M(elio, A, 'hola')).status, 400); assert.equal((await leer(elio, A)).j.mensajes.length, 3);
  assert.ok((await buzon(elio)).find((c) => c.id === A).salio); assert.equal(antes.rol, 'equipo'); assert.equal(u.cargo, undefined);
});
