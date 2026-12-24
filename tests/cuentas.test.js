// Pruebas del servidor de cuentas: funciona, y aguanta ataques.  node --test tests/
'use strict';
process.env.EP3D_SCRYPT_N = String(2 ** 12); // más rápido en pruebas (en la Pi se usa 2^15)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const C = require('../servidor/app/cripto');
const { crearServidor } = require('../servidor/app/servidor');
const { Almacen } = require('../servidor/app/almacen');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ep3d-'));
let srv, base;

test.before(async () => {
  srv = crearServidor({ dir });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${srv.address().port}`;
});
test.after(() => { srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });

// Un "navegador" mínimo que guarda la cookie y la ficha anti-CSRF
function navegador(ip) {
  const n = { cookie: '', csrf: '' };
  n.pedir = async (metodo, ruta, cuerpo, extra = {}) => {
    const h = { 'x-real-ip': ip || '203.0.113.' + Math.floor(Math.random() * 250), ...extra };
    if (n.cookie) h.cookie = n.cookie;
    if (metodo === 'POST') Object.assign(h, { 'content-type': 'application/json', 'x-ep3d': '1', 'x-ep3d-csrf': n.csrf }, extra);
    const r = await fetch(base + ruta, { method: metodo, headers: h, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
    const sc = r.headers.get('set-cookie');
    if (sc) n.cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    const j = await r.json();
    if (j.csrf) n.csrf = j.csrf;
    return { status: r.status, j, r };
  };
  return n;
}
const CLAVE = 'Filamento-Azul-2026!';

test('TOTP cumple el vector oficial del RFC 6238', () => {
  const s = Buffer.from('12345678901234567890');
  assert.equal(C.hotp(s, Math.floor(59 / 30), 8), '94287082');
  assert.equal(C.hotp(s, Math.floor(1111111109 / 30), 8), '07081804');
  assert.equal(C.desdeBase32(C.base32(s)).toString(), '12345678901234567890');
});

test('el cifrado detecta cualquier alteración', () => {
  const k = Buffer.alloc(32, 7);
  const c = C.cifrar('hola', k, 'ctx');
  assert.equal(C.descifrar(c, k, 'ctx'), 'hola');
  const malo = Buffer.from(c); malo[malo.length - 1] ^= 1;
  assert.throws(() => C.descifrar(malo, k, 'ctx'));
  assert.throws(() => C.descifrar(c, Buffer.alloc(32, 8), 'ctx'));
  assert.throws(() => C.descifrar(c, k, 'otro'));
});

test('las contraseñas se guardan con scrypt y nunca en claro', async () => {
  const h = await C.hashClave(CLAVE, Buffer.alloc(32));
  assert.match(h, /^scrypt\$\d+\$8\$1\$/);
  assert.ok(!h.includes(CLAVE));
  assert.ok(await C.verificarClave(CLAVE, h, Buffer.alloc(32)));
  assert.ok(!(await C.verificarClave(CLAVE + 'x', h, Buffer.alloc(32))));
  assert.ok(!(await C.verificarClave(CLAVE, h, Buffer.alloc(32, 1))), 'sin la pimienta de la Pi no sirve');
});

test('registro, sesión, perfil y salida', async () => {
  const n = navegador();
  let r = await n.pedir('POST', '/api/registro', { nombre: 'Ana Pérez', correo: 'Ana@Correo.co', clave: CLAVE, acepta: true });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(r.j.usuario.correo, 'ana@correo.co');
  const cookie = r.r.headers.get('set-cookie');
  for (const f of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/', '__Host-']) assert.ok(cookie.includes(f), 'cookie sin ' + f);
  r = await n.pedir('GET', '/api/sesion');
  assert.equal(r.j.sesion, true);
  r = await n.pedir('POST', '/api/perfil', { nombre: 'Ana P', telefono: '300 123 4567' });
  assert.equal(r.j.usuario.telefono, '300 123 4567');
  r = await n.pedir('POST', '/api/salir', {});
  assert.equal(r.status, 200);
  r = await n.pedir('GET', '/api/sesion');
  assert.equal(r.j.sesion, false);
});

test('rechaza contraseñas débiles y datos inválidos', async () => {
  const n = navegador();
  for (const clave of ['corta', 'aaaaaaaaaaaaaaa', 'colombia2026', 'mateo.ramirez99x']) {
    const r = await n.pedir('POST', '/api/registro', { nombre: 'Mateo', correo: 'mateo.ramirez@x.co', clave, acepta: true });
    assert.equal(r.status, 400, clave);
  }
  let r = await n.pedir('POST', '/api/registro', { nombre: '<script>', correo: 'a@b.co', clave: CLAVE, acepta: true });
  assert.equal(r.status, 400);
  r = await n.pedir('POST', '/api/registro', { nombre: 'Sin Acepta', correo: 'x@y.co', clave: CLAVE });
  assert.equal(r.status, 400);
});

test('no se puede registrar dos veces el mismo correo', async () => {
  const r = await navegador().pedir('POST', '/api/registro', { nombre: 'Otra Ana', correo: 'ana@correo.co', clave: CLAVE, acepta: true });
  assert.equal(r.status, 409);
});

test('el error de acceso es igual exista o no la cuenta', async () => {
  const a = await navegador().pedir('POST', '/api/entrar', { correo: 'ana@correo.co', clave: 'mala-clave-12345' });
  const b = await navegador().pedir('POST', '/api/entrar', { correo: 'nadie@correo.co', clave: 'mala-clave-12345' });
  assert.equal(a.status, 401); assert.equal(b.status, 401);
  assert.equal(a.j.error, b.j.error);
});

test('fuerza bruta: bloquea tras varios intentos aunque cambie de IP', async () => {
  let ultimo;
  for (let i = 0; i < 8; i++) ultimo = await navegador().pedir('POST', '/api/entrar', { correo: 'victima@correo.co', clave: 'intento-' + i + '-xxxxx' });
  assert.equal(ultimo.status, 429);
});

test('CSRF: sin la cabecera propia, con otro origen o sin la ficha, se rechaza', async () => {
  const n = navegador();
  await n.pedir('POST', '/api/registro', { nombre: 'Luis Gómez', correo: 'luis@correo.co', clave: CLAVE, acepta: true });
  let r = await fetch(base + '/api/salir', { method: 'POST', headers: { cookie: n.cookie, 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(r.status, 403, 'formulario simple de otro sitio');
  r = await n.pedir('POST', '/api/perfil', { nombre: 'Hacker' }, { origin: 'https://malo.com' });
  assert.equal(r.status, 403, 'otro origen');
  r = await n.pedir('POST', '/api/perfil', { nombre: 'Hacker' }, { 'sec-fetch-site': 'cross-site' });
  assert.equal(r.status, 403, 'sec-fetch-site cruzado');
  r = await n.pedir('POST', '/api/perfil', { nombre: 'Hacker' }, { 'x-ep3d-csrf': 'falsa' });
  assert.equal(r.status, 403, 'ficha CSRF falsa');
  r = await n.pedir('GET', '/api/sesion');
  assert.equal(r.j.usuario.nombre, 'Luis Gómez', 'nada cambió');
});

test('fichas de sesión falsas o robadas no sirven', async () => {
  const r = await fetch(base + '/api/mis-pedidos', { headers: { cookie: '__Host-ep3d=' + C.ficha(32) } });
  assert.equal(r.status, 401);
  const r2 = await fetch(base + '/api/mis-pedidos', { headers: { cookie: "__Host-ep3d=' OR 1=1 --" } });
  assert.equal(r2.status, 401);
});

test('contaminación de prototipo y cuerpos gigantes se rechazan', async () => {
  const n = navegador();
  let r = await n.pedir('POST', '/api/registro', JSON.parse('{"__proto__":{"rol":"admin"},"nombre":"Proto Tipo","correo":"proto@correo.co","clave":"' + CLAVE + '","acepta":true}'));
  assert.equal(r.status, 200);
  assert.equal(r.j.usuario.rol, 'cliente');
  assert.equal({}.rol, undefined);
  r = await n.pedir('POST', '/api/perfil', { nombre: 'x'.repeat(20000) });
  assert.equal(r.status, 413);
});

test('pedidos: vincular, ver propios y no los ajenos', async () => {
  const a = navegador(), b = navegador();
  await a.pedir('POST', '/api/registro', { nombre: 'Cliente Uno', correo: 'uno@correo.co', clave: CLAVE, acepta: true });
  await b.pedir('POST', '/api/registro', { nombre: 'Cliente Dos', correo: 'dos@correo.co', clave: CLAVE, acepta: true });
  let r = await a.pedir('POST', '/api/pedidos/vincular', { codigo: 'ep-7km3q-x9twa' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(r.j.pedido.codigo, 'EP-7KM3Q-X9TWA');
  r = await b.pedir('POST', '/api/pedidos/vincular', { codigo: 'EP-7KM3Q-X9TWA' });
  assert.equal(r.status, 404, 'otro cliente no puede adueñarse del pedido');
  r = await b.pedir('GET', '/api/mis-pedidos');
  assert.equal(r.j.pedidos.length, 0);
  r = await a.pedir('GET', '/api/mis-pedidos');
  assert.equal(r.j.pedidos.length, 1);
  r = await a.pedir('POST', '/api/pedidos/vincular', { codigo: 'EP-0000-<b>' });
  assert.equal(r.status, 400);
  r = await navegador().pedir('POST', '/api/pedido', { codigo: 'EP-7KM3Q-X9TWA' });
  assert.equal(r.j.pedido.estado, 'recibido');
  assert.equal(r.j.pedido.resumen, undefined, 'la consulta pública no muestra detalles');
});

test('un cliente no entra al panel de administración', async () => {
  const n = navegador();
  await n.pedir('POST', '/api/registro', { nombre: 'Curioso', correo: 'curioso@correo.co', clave: CLAVE, acepta: true });
  for (const ruta of ['/api/admin/pedidos', '/api/admin/usuarios', '/api/admin/auditoria']) {
    assert.equal((await n.pedir('GET', ruta)).status, 403, ruta);
  }
  assert.equal((await n.pedir('POST', '/api/admin/pedido', { codigo: 'EP-7KM3Q-X9TWA', estado: 'entregado' })).status, 403);
  assert.equal((await navegador().pedir('GET', '/api/admin/pedidos')).status, 401);
});

test('administrador: exige dos pasos, maneja pedidos y restablece claves', async () => {
  // Se crea como en la Pi (admin.sh): directo en la base de datos
  const adminId = 'adminprueba1';
  srv.db.datos.usuarios[adminId] = { id: adminId, nombre: 'Jaime', correo: 'jaime@easyprint.co', rol: 'admin',
    hash: await C.hashClave(CLAVE, srv.db.claves.pimienta), creado: new Date().toISOString(), totp: null };
  const n = navegador('198.51.100.7');
  let r = await n.pedir('POST', '/api/entrar', { correo: 'jaime@easyprint.co', clave: CLAVE });
  assert.equal(r.status, 200);
  r = await n.pedir('GET', '/api/admin/pedidos');
  assert.equal(r.status, 403); assert.equal(r.j.necesitaDosPasos, true);

  r = await n.pedir('POST', '/api/dos-pasos/iniciar', {});
  const secreto = r.j.secreto;
  assert.match(r.j.uri, /^otpauth:\/\/totp\//);
  r = await n.pedir('POST', '/api/dos-pasos/activar', { codigo: '000000' });
  assert.equal(r.status, 400);
  r = await n.pedir('POST', '/api/dos-pasos/activar', { codigo: C.hotp(C.desdeBase32(secreto), C.pasoTotp()) });
  assert.equal(r.status, 200);
  assert.equal(r.j.respaldo.length, 8);
  const respaldo = r.j.respaldo[0];

  // Entrar de nuevo pide el segundo paso
  const n2 = navegador('198.51.100.8');
  r = await n2.pedir('POST', '/api/entrar', { correo: 'jaime@easyprint.co', clave: CLAVE });
  assert.equal(r.j.requiereDosPasos, true);
  assert.equal(n2.cookie, '', 'sin sesión hasta poner el código');
  const mismoCodigo = C.hotp(C.desdeBase32(secreto), C.pasoTotp());
  r = await n2.pedir('POST', '/api/entrar/dos-pasos', { paso: r.j.paso, codigo: mismoCodigo });
  assert.equal(r.status, 401, 'el mismo código no sirve dos veces');
  r = await n2.pedir('POST', '/api/entrar', { correo: 'jaime@easyprint.co', clave: CLAVE });
  r = await n2.pedir('POST', '/api/entrar/dos-pasos', { paso: r.j.paso, codigo: respaldo });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(r.j.respaldoRestante, 7);

  r = await n2.pedir('POST', '/api/admin/pedido', { codigo: 'EP-7KM3Q-X9TWA', estado: 'enviado', guia: '123456', transportadora: 'Servientrega' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(r.j.pedido.cliente.correo, 'uno@correo.co');
  r = await n2.pedir('POST', '/api/admin/pedido', { codigo: 'EP-7KM3Q-X9TWA', estado: 'hackeado' });
  assert.equal(r.status, 400);

  r = await n2.pedir('GET', '/api/admin/usuarios');
  const uno = r.j.usuarios.find((u) => u.correo === 'uno@correo.co');
  assert.ok(uno && !('hash' in uno), 'el panel nunca recibe hashes');
  r = await n2.pedir('POST', '/api/admin/usuario/restablecer', { id: uno.id });
  const codigo = r.j.codigo;
  r = await navegador().pedir('POST', '/api/restablecer', { correo: 'uno@correo.co', codigo, nueva: 'Otra-Clave-Segura-77' });
  assert.equal(r.status, 200);
  r = await navegador().pedir('POST', '/api/restablecer', { correo: 'uno@correo.co', codigo, nueva: 'Otra-Clave-Segura-88' });
  assert.equal(r.status, 400, 'el código sirve una sola vez');

  r = await n2.pedir('GET', '/api/admin/auditoria');
  assert.equal(r.j.integridad.ok, true);
  assert.ok(r.j.eventos.some((e) => e.evento === 'admin_pedido'));
});

test('la base de datos queda cifrada en el disco', () => {
  const crudo = fs.readFileSync(path.join(dir, 'datos.ep3d'));
  assert.equal(crudo.subarray(0, 5).toString(), 'EP3D1');
  const t = crudo.toString('latin1');
  for (const visible of ['ana@correo.co', 'scrypt', 'Servientrega', 'Bogotá']) assert.ok(!t.includes(visible), 'se ve ' + visible);
  assert.equal(fs.statSync(path.join(dir, 'claves.json')).mode & 0o077, 0, 'claves solo para el servicio');
});

test('si alguien edita el registro de auditoría, se detecta', () => {
  const f = path.join(dir, 'auditoria.log');
  const original = fs.readFileSync(f, 'utf8');
  fs.writeFileSync(f, original.replace('"evento":"admin_pedido"', '"evento":"nada"'));
  const r = new Almacen(dir).verificarAuditoria();
  assert.equal(r.ok, false);
  fs.writeFileSync(f, original);
  assert.equal(new Almacen(dir).verificarAuditoria().ok, true);
});

test('métodos y rutas desconocidas', async () => {
  assert.equal((await fetch(base + '/api/registro', { method: 'PUT' })).status, 405);
  assert.equal((await fetch(base + '/api/../etc/passwd')).status, 404);
  assert.equal((await fetch(base + '/api/registro')).status, 404);
});

// ---------- Estadísticas ----------
const { Estadisticas, fuenteDe, dispositivoDe } = require('../servidor/app/estadisticas');
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel) Chrome/140 Mobile';

test('estadísticas: visitantes únicos, embudo, fuentes y cambio de día', () => {
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'ep3d-est-')), k = Buffer.alloc(32, 3);
  const e = new Estadisticas(d2, k), t = Date.parse('2026-12-24T15:00:00Z');
  const v = { ip: '200.1.2.3', ua: UA, pais: 'CO', ciudad: 'Bogotá', host: 'easyprint3d.com' };
  e.registrar({ ...v, pagina: 'index', referente: 'https://l.instagram.com/x' }, t);
  e.registrar({ ...v, pagina: 'cotizar', referente: 'https://easyprint3d.com/' }, t);
  e.registrar({ ...v, evento: 'envio' }, t); e.registrar({ ...v, evento: 'envio' }, t);
  assert.equal(e.registrar({ ...v, ua: 'Googlebot/2.1', pagina: 'index' }, t), false);
  assert.equal(e.registrar({ ...v, pagina: '__proto__' }, t), false);
  e.guardar();
  const e2 = new Estadisticas(d2, k); // al reiniciar no cuenta dos veces a la misma persona
  e2.registrar({ ...v, pagina: 'index' }, t);
  let r = e2.resumen(7, t);
  assert.deepEqual([r.visitantes, r.vistas, r.embudo.cotizador, r.embudo.envio], [1, 3, 1, 1]);
  assert.deepEqual(r.fuentes, [{ nombre: 'Instagram', valor: 1 }]);
  assert.deepEqual(r.ciudades, [{ nombre: 'Bogotá', valor: 1 }]);
  assert.equal(r.horas[10], 3, 'hora de Bogotá');
  const sal = e2.d.hoy.sal;
  e2.registrar({ ...v, pagina: 'index' }, t + 86400000);
  assert.notEqual(e2.d.hoy.sal, sal);
  assert.equal(e2.vistos.size, 1, 'las huellas de ayer se borran');
  e2.guardar();
  const crudo = fs.readFileSync(path.join(d2, 'estadisticas.ep3d')).toString('latin1');
  assert.ok(!crudo.includes('Instagram') && !JSON.stringify(e2.d).includes('200.1.2.3'));
  fs.rmSync(d2, { recursive: true });
});
test('estadísticas: clasifica bien y no se deja engañar por dominios parecidos', () => {
  assert.equal(fuenteDe('https://www.google.com.co/', 'x'), 'Google');
  assert.equal(fuenteDe('https://noinstagram.com/', 'x'), 'Otros sitios');
  assert.equal(fuenteDe('', 'x'), 'Directo');
  assert.equal(dispositivoDe(UA), 'Celular');
  assert.equal(dispositivoDe('Mozilla/5.0 (Windows NT 10.0)'), 'Computador');
});
test('estadísticas: cualquiera suma visitas, solo el administrador las ve', async () => {
  const n = navegador();
  assert.equal((await n.pedir('POST', '/api/visita', { pagina: 'index' }, { 'user-agent': UA })).status, 200);
  assert.equal(srv.stats.resumen(7).visitantes, 1);
  assert.equal((await n.pedir('GET', '/api/admin/estadisticas?dias=7')).status, 401);
});

test('el QR de dos pasos se dibuja bien y sin servicios externos', () => {
  const Q = require('../assets/js/qr.js');
  const m = Q.generar('otpauth://totp/EasyPrint%203D%3Aa%40b.co?secret=JBSWY3DPEHPK3PXP&issuer=EasyPrint%203D');
  assert.equal(m.length, 37);
  const huella = require('node:crypto').createHash('sha256').update(m.map((r) => r.map(Number).join('')).join('')).digest('hex').slice(0, 16);
  assert.equal(huella, '61cb9d846f863262', 'cambió el dibujo: vuelve a comprobarlo con un lector de QR');
  assert.throws(() => Q.generar('x'.repeat(400)));
});

test('servidor: estima el espacio y solo el administrador lo ve', async () => {
  const { estimar, Sistema } = require('../servidor/app/sistema');
  const dias = {};
  for (let i = 1; i <= 20; i++) dias['2026-11-' + String(i).padStart(2, '0')] = 5e9 + i * 1e7;
  assert.deepEqual(estimar(dias, 1e9), { listo: true, porDia: 1e7, dias: 100 });
  assert.equal(estimar({ '2026-11-01': 1 }, 1e9).listo, false);
  const i = new Sistema(dir).info();
  assert.ok(i.disco.total > i.disco.libre && i.memoria.total > 0);
  assert.equal((await navegador().pedir('GET', '/api/admin/servidor')).status, 401);
});
test('sesiones: muestra el lugar, sin la IP, y se cierran una por una', async () => {
  const a = navegador(), b = navegador();
  await a.pedir('POST', '/api/registro', { nombre: 'Viajera', correo: 'viajera@correo.co', clave: CLAVE, acepta: true }, { 'cf-ipcountry': 'CO', 'cf-ipcity': Buffer.from('Bogotá').toString('latin1') });
  await b.pedir('POST', '/api/entrar', { correo: 'viajera@correo.co', clave: CLAVE }, { 'cf-ipcountry': '<b>', 'cf-ipcity': '<script>' });
  let r = await a.pedir('GET', '/api/sesiones');
  assert.deepEqual(r.j.sesiones.find((s) => s.actual).lugar, { pais: 'CO', ciudad: 'Bogotá' });
  const otra = r.j.sesiones.find((s) => !s.actual);
  assert.deepEqual(otra.lugar, { pais: '', ciudad: '' });
  assert.ok(!('ip' in otra));
  assert.equal((await navegador().pedir('POST', '/api/sesiones/cerrar', { id: otra.id })).status, 401);
  assert.equal((await a.pedir('POST', '/api/sesiones/cerrar', { id: otra.id })).status, 200);
  r = await b.pedir('GET', '/api/sesion');
  assert.equal(r.j.sesion, false);
});

test('direcciones: predilecta única, límite, dueño y portada', async () => {
  const n = navegador();
  await n.pedir('POST', '/api/registro', { nombre: 'Muchas Casas', correo: 'casas@correo.co', clave: CLAVE, acepta: true });
  const dir = (x) => ({ nombre: 'Casa', departamento: 'Bogotá D.C.', ciudad: 'Bogotá', direccion: 'Calle 45 # 13-20', ...x });
  let r = await n.pedir('POST', '/api/direcciones/guardar', dir());
  assert.equal(r.j.usuario.direcciones[0].favorita, true, 'la primera queda como predilecta');
  r = await n.pedir('POST', '/api/direcciones/guardar', dir({ nombre: 'Oficina', favorita: true }));
  assert.deepEqual(r.j.usuario.direcciones.map((d) => d.favorita), [false, true]);
  const [casa, oficina] = r.j.usuario.direcciones;
  r = await n.pedir('POST', '/api/direcciones/guardar', dir({ id: oficina.id, nombre: 'Taller' }));
  assert.deepEqual(r.j.usuario.direcciones.map((d) => d.nombre + d.favorita), ['Casafalse', 'Tallertrue'], 'editar no quita la predilecta');
  assert.equal((await n.pedir('POST', '/api/direcciones/guardar', dir({ direccion: '<img src=x>' }))).status, 400);
  assert.equal((await n.pedir('POST', '/api/direcciones/guardar', dir({ ciudad: '' }))).j.campo, 'ciudad');
  const otro = navegador();
  await otro.pedir('POST', '/api/registro', { nombre: 'Otro', correo: 'otro@correo.co', clave: CLAVE, acepta: true });
  assert.equal((await otro.pedir('POST', '/api/direcciones/guardar', dir({ id: casa.id }))).status, 404, 'no toca las ajenas');
  r = await n.pedir('POST', '/api/direcciones/borrar', { id: oficina.id });
  assert.equal(r.j.usuario.direcciones[0].favorita, true, 'al borrar la predilecta, pasa a otra');
  for (let i = 0; i < 5; i++) await n.pedir('POST', '/api/direcciones/guardar', dir());
  assert.equal((await n.pedir('POST', '/api/direcciones/guardar', dir())).status, 400);
  assert.equal((await n.pedir('POST', '/api/portada', { portada: 'caribe' })).j.usuario.portada, 'caribe');
  assert.equal((await n.pedir('POST', '/api/portada', { portada: '../../etc' })).status, 400);
  // una cuenta vieja, con una sola dirección, no pierde nada
  const u = Object.values(srv.db.datos.usuarios).find((x) => x.correo === 'otro@correo.co');
  Object.assign(u, { direccion: 'Carrera 7 # 1-1', ciudad: 'Tunja' });
  r = await otro.pedir('GET', '/api/sesion');
  assert.equal(r.j.usuario.direcciones[0].direccion, 'Carrera 7 # 1-1');
});
