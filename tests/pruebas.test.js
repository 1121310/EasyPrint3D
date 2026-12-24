// Cuentas de prueba: se crean, se restablecen y se borran sin tocar nada real
'use strict';
process.env.EP3D_RESERVA = '0';
process.env.EP3D_SCRYPT_N = String(2 ** 12);
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Almacen } = require('../servidor/app/almacen'), { Mensajes } = require('../servidor/app/mensajes'), T = require('../servidor/app/pruebas'), C = require('../servidor/app/cripto');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ep3d-t-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('pruebas: crear, restablecer y borrar dejan lo real intacto', async () => {
  let db = new Almacen(dir);
  Object.assign(db.datos.usuarios, { jefe: { id: 'jefe', nombre: 'Jaime', correo: 'jefe@easyprint.co', rol: 'admin', leidos: { todos: 1 } }, real: { id: 'real', nombre: 'Real', correo: 'real@correo.co', rol: 'cliente' }, jefe2: { id: 'jefe2', nombre: 'Dos', correo: 'dueno@easyprint.test', rol: 'admin' } });
  db.datos.pedidos.X = { codigo: 'X', usuario: 'real', estado: 'recibido', cotizacion: { email: 'raro@easyprint.test' } }; db.datos.pedidos.Y = { codigo: 'Y', usuario: null, estado: 'recibido' };
  db.guardar(); const antes = JSON.stringify([db.datos.usuarios, db.datos.pedidos]);
  const m = new Mensajes(dir, db.claves.datos); m.agregar('todos', { id: 'jefe', nombre: 'Jaime' }, 'uno real');

  const clave = await T.crear(db); db = new Almacen(dir);
  const de = (c) => Object.values(db.datos.usuarios).find((u) => u.correo === c + '@easyprint.test'), t1 = de('trabajador1');
  assert.ok(await C.verificarClave(clave, de('cliente1').hash, db.claves.pimienta)); assert.equal(Object.keys(db.datos.pedidos).length, 8); assert.equal(t1.rol, 'equipo');
  assert.ok(fs.readdirSync(path.join(dir, 'archivos')).some((n) => n.endsWith('.ep3d')));
  const m2 = new Mensajes(dir, db.claves.datos); m2.agregar('todos', t1, 'de prueba'); m2.agregar(t1.id, { id: 'jefe', nombre: 'Jaime' }, 'a la de prueba'); m2.agregar('todos', { id: 'jefe', nombre: 'Jaime' }, 'dos real');
  db.datos.usuarios.jefe.leidos = { todos: 2, [t1.id]: 3 }; db.datos.sesiones.s = { usuario: t1.id };

  await T.crear(db); assert.equal(Object.keys(db.datos.pedidos).length, 8, 'restablecer no duplica'); assert.ok(!db.datos.usuarios[t1.id]);
  const r = T.borrar(db); assert.equal(r.cuentas, 4); assert.equal(r.pedidos, 6);
  db = new Almacen(dir); assert.deepEqual(db.datos.usuarios.jefe.leidos, { todos: 1 }); assert.deepEqual(db.datos.sesiones, {});
  assert.equal(JSON.stringify([db.datos.usuarios, db.datos.pedidos]), antes, 'lo real queda igual, y nunca se borra un administrador');
  const m3 = new Mensajes(dir, db.claves.datos); assert.ok(m3.integro); assert.deepEqual(m3.lista.map((x) => [x.n, x.texto]), [[1, 'uno real'], [2, 'dos real']]);
  assert.ok(!fs.readdirSync(path.join(dir, 'archivos')).some((n) => n.endsWith('.ep3d'))); assert.equal(T.borrar(db).cuentas, 0);
});
