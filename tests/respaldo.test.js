// Copias en discos USB: cifradas, comprobadas y recuperables solo con la frase
'use strict';
process.env.EP3D_RESERVA = '0'; // en la Raspberry la carpeta temporal es pequeña
process.env.EP3D_SCRYPT_N = '1024';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const R = require('../servidor/app/respaldo');
const { unidades } = require('../servidor/app/sistema');
const { Almacen } = require('../servidor/app/almacen');
const t = fs.mkdtempSync(path.join(os.tmpdir(), 'ep3d-r-')), p = (...x) => path.join(t, ...x);
test.after(() => fs.rmSync(t, { recursive: true, force: true }));
const FRASE = 'cuatro caballos comen pan', cfg = R.crearLlave(FRASE);

test('respaldo: copia todo, cifrado, y se recupera con la frase en otra Raspberry', () => {
  const db = new Almacen(p('datos')); db.datos.usuarios.x = { correo: 'ana@correo.co' }; db.guardar(); db.auditar({ evento: 'entro' });
  fs.mkdirSync(p('limpios/sub'), { recursive: true }); fs.writeFileSync(p('limpios/sub/pieza ñ.stl'), Buffer.from([0, 255, 10, 13, 200])); fs.mkdirSync(p('usb'));
  const o = { datos: p('datos'), limpios: p('limpios'), ahora: new Date('2026-12-25T02:00:00Z') };
  let r = R.copiarEn(p('usb'), cfg, o); assert.equal(r.copias, 1); assert.equal(r.nuevos, 1);
  r = R.copiarEn(p('usb'), cfg, o); assert.equal(r.copias, 1, 'una por día'); assert.equal(r.nuevos, 0, 'los archivos 3D no se repiten');
  const f = p('usb/copias/2026-12-24.respaldo'); assert.ok(fs.existsSync(f), 'con la fecha de Bogotá');
  const crudo = fs.readFileSync(f).toString('latin1'); for (const s of ['ana@', 'claves', 'pimienta', cfg.llave, FRASE]) assert.ok(!crudo.includes(s), s);
  assert.equal(fs.statSync(f).mode & 0o777, 0o600);
  assert.throws(() => R.restaurar(f, p('no'), 'otra frase cualquiera'), /frase/); assert.ok(!fs.existsSync(p('no')));
  R.restaurar(f, p('nuevo'), FRASE);
  const dos = new Almacen(p('nuevo')); assert.equal(dos.datos.usuarios.x.correo, 'ana@correo.co'); assert.ok(dos.verificarAuditoria().ok);
  assert.throws(() => R.restaurar(f, p('nuevo'), FRASE), /ya existe/);
  assert.equal(R.sacarArchivos(p('usb/archivos'), p('sale'), FRASE), 1);
  assert.deepEqual([...fs.readFileSync(p('sale/sub/pieza ñ.stl'))], [0, 255, 10, 13, 200]);
  const b = fs.readFileSync(f); b[b.length - 5] ^= 1; fs.writeFileSync(p('mala'), b); assert.throws(() => R.restaurar(p('mala'), p('no2'), FRASE));
});
test('respaldo: conserva 60 días y la primera de cada mes por un año', () => {
  const n = []; for (let d = 0; d < 600; d++) n.push(new Date(Date.UTC(2026, 0, 1) + d * 864e5).toISOString().slice(0, 10) + '.respaldo');
  const fuera = R.sobran([...n, 'otra-cosa.txt']); const quedan = n.filter((x) => !fuera.includes(x)); assert.equal(quedan.length, 70); assert.equal(quedan[0], '2026-09-01.respaldo'); assert.ok(!fuera.includes(n[599]));
});
test('respaldo: un disco desconectado no llena la microSD y el panel lo avisa', () => {
  fs.mkdirSync(p('mnt/ssd1'), { recursive: true }); fs.mkdirSync(p('mnt/.raro'));
  assert.equal(R.conectada(p('mnt/ssd1')), false); assert.deepEqual(unidades(p('mnt')), [{ nombre: 'ssd1', conectada: false }]); assert.deepEqual(unidades(p('nada')), []);
});
test('disco.sh: solo borra discos USB, con confirmación, y nada del disco se ejecuta', () => {
  const s = fs.readFileSync(path.join(__dirname, '../servidor/disco.sh'), 'utf8'), i = (x) => { const k = s.indexOf(x); assert.ok(k > 0, x); return k; };
  for (const x of ['es_usb "$disco" ||', 'if del_sistema "$disco"', '"$r" == BORRAR']) assert.ok(i(x) < i('wipefs -afq'));
  assert.match(s, /nofail,nosuid,nodev,noexec/);
});
