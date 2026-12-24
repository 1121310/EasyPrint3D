// EasyPrint 3D — copias en unidades USB. Lo usa servidor/disco.sh; no está conectado a la página.
//
//   respaldo.js clave                     crea la llave de las copias y pide la frase de recuperación
//   respaldo.js copiar                    copia todo a cada unidad conectada (lo corre un temporizador)
//   respaldo.js restaurar ARCHIVO DIR     abre una copia con la frase y la deja en DIR (que no debe existir)
//   respaldo.js archivos CARPETA DIR      abre los archivos 3D guardados en una unidad
//
// Cada copia va cifrada con AES-256-GCM y se vuelve a leer para comprobarla. La llave viaja dentro de cada
// copia, envuelta con la frase (scrypt): si la Raspberry se pierde, basta el disco y la frase; y si se
// pierde solo el disco, nadie puede leerlo.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const readline = require('node:readline');

const DATOS = process.env.EP3D_DATOS || '/var/lib/easyprint3d-web';
const UNIDADES = process.env.EP3D_UNIDADES || '/mnt/easyprint';
const LIMPIOS = process.env.EP3D_LIMPIOS || '/srv/adjuntos/limpios';
const LLAVE = process.env.EP3D_LLAVE_RESPALDO || '/etc/easyprint3d-respaldo/llave.json';
const RESERVA = Number(process.env.EP3D_RESERVA ?? 300e6); // espacio que nunca se llena
const MARCA = 'EP3D-RESPALDO-1\n';
const DIARIAS = 60;                   // además la primera de cada mes, por un año (así lo dice «Tus datos»)
const MAX_ARCHIVO = 200 * 1024 * 1024;

const SCRYPT = { N: Number(process.env.EP3D_SCRYPT_N) || 2 ** 17, r: 8, p: 1 };
const deFrase = (frase, e) => crypto.scryptSync(String(frase).normalize('NFC'), Buffer.from(e.sal, 'base64'), 32, { N: e.N, r: e.r, p: e.p, maxmem: 256 * e.N * e.r });
function sellar(datos, llave, extra) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', llave, iv);
  if (extra) c.setAAD(extra);
  const d = Buffer.concat([c.update(datos), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), d]);
}
function abrir(b, llave, extra) {
  const d = crypto.createDecipheriv('aes-256-gcm', llave, b.subarray(0, 12));
  if (extra) d.setAAD(extra);
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}

// ---------- Llave y frase ----------
function crearLlave(frase) {
  const llave = crypto.randomBytes(32), e = { ...SCRYPT, sal: crypto.randomBytes(16).toString('base64') };
  e.envuelta = sellar(llave, deFrase(frase, e)).toString('base64');
  return { llave: llave.toString('base64'), sobre: e };
}
function abrirSobre(e, frase) {
  // El sobre viene del disco: se revisan sus números antes de gastar memoria en ellos
  if (!e || !Number.isInteger(e.N) || e.N < 1024 || e.N > 2 ** 18 || e.r !== 8 || e.p !== 1) throw new Error('Esta copia no se reconoce.');
  try { return abrir(Buffer.from(e.envuelta, 'base64'), deFrase(frase, e)); } catch { throw new Error('La frase no es correcta.'); }
}

// ---------- Archivo cifrado: marca, sobre con la llave y contenido ----------
function empacar(datos, cfg) {
  const cabeza = Buffer.from(MARCA + JSON.stringify(cfg.sobre) + '\n');
  return Buffer.concat([cabeza, sellar(datos, Buffer.from(cfg.llave, 'base64'), cabeza)]);
}
function partir(b) {
  const fin = b.indexOf(10, MARCA.length);
  if (b.subarray(0, MARCA.length).toString() !== MARCA || fin < 0 || fin > 2000) throw new Error('Esta copia no se reconoce.');
  return { sobre: JSON.parse(b.subarray(MARCA.length, fin).toString()), cabeza: b.subarray(0, fin + 1), cuerpo: b.subarray(fin + 1) };
}
function desempacar(b, llave) { const p = partir(b); return abrir(p.cuerpo, llave, p.cabeza); }

function escribir(f, buf) {
  const tmp = f + '.tmp', fd = fs.openSync(tmp, 'w', 0o600);
  try { fs.writeFileSync(fd, buf); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, f);
}
function recorrer(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((n) => {
    const p = path.join(dir, n.name);
    return n.isDirectory() ? recorrer(p, base) : n.isFile() && !n.name.endsWith('.tmp') ? [path.relative(base, p)] : [];
  });
}

// ---------- Copiar ----------
// Una unidad desconectada deja una carpeta vacía en la microSD: si está en el mismo disco que su padre, no se toca
const conectada = (dir) => { try { return fs.statSync(dir).dev !== fs.statSync(path.dirname(dir)).dev; } catch { return false; } };
function sobran(nombres) {
  const o = nombres.filter((n) => /^\d{4}-\d\d-\d\d\.respaldo$/.test(n)).sort(), meses = new Set();
  const primeras = new Set(o.filter((n) => { const m = n.slice(0, 7); if (meses.has(m)) return false; meses.add(m); return true; }).slice(-12));
  return o.slice(0, Math.max(0, o.length - DIARIAS)).filter((n) => !primeras.has(n));
}
function copiarEn(unidad, cfg, { datos = DATOS, limpios = LIMPIOS, ahora = new Date() } = {}) {
  const llave = Buffer.from(cfg.llave, 'base64'), dc = path.join(unidad, 'copias'), da = path.join(unidad, 'archivos');
  for (const d of [dc, da]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  const todo = {};
  // Los archivos del equipo pesan mucho y ya están cifrados: van aparte, uno por uno
  for (const r of recorrer(datos)) if (!r.startsWith('archivos' + path.sep)) todo[r] = fs.readFileSync(path.join(datos, r)).toString('base64');
  if (!todo['datos.ep3d'] || !todo['claves.json']) throw new Error('No encontré los datos de la página en ' + datos);
  const plano = zlib.gzipSync(JSON.stringify({ fecha: ahora.toISOString(), archivos: todo }));
  // Fecha de Bogotá (UTC-5): así cada copia lleva el día del taller
  const f = path.join(dc, new Date(ahora.getTime() - 5 * 3600e3).toISOString().slice(0, 10) + '.respaldo');
  escribir(f, empacar(plano, cfg));
  if (!desempacar(fs.readFileSync(f), llave).equals(plano)) throw new Error('La copia no quedó bien escrita.');
  for (const n of sobran(fs.readdirSync(dc))) fs.unlinkSync(path.join(dc, n));

  // Archivos 3D ya revisados: cada uno se guarda una sola vez y no se borra
  let nuevos = 0, omitidos = 0;
  for (const r of fs.existsSync(limpios) ? recorrer(limpios) : []) {
    const p = path.join(limpios, r), s = fs.statSync(p);
    if (s.size > MAX_ARCHIVO) { omitidos++; continue; }
    const id = crypto.createHmac('sha256', llave).update(r + '|' + s.size + '|' + Math.floor(s.mtimeMs)).digest('hex').slice(0, 40);
    const destino = path.join(da, id + '.respaldo');
    if (fs.existsSync(destino)) continue;
    const nombre = Buffer.from(JSON.stringify({ nombre: r, fecha: s.mtime }) + '\n');
    escribir(destino, empacar(Buffer.concat([nombre, fs.readFileSync(p)]), cfg)); nuevos++;
  }
  const equipo = copiarEquipo(path.join(datos, 'archivos'), path.join(unidad, 'equipo'));
  const estado = { equipo: equipo.hay, sinEspacio: equipo.sinEspacio, ultima: ahora.toISOString(), copias: fs.readdirSync(dc).filter((n) => n.endsWith('.respaldo')).length, archivos: fs.readdirSync(da).filter((n) => n.endsWith('.respaldo')).length, omitidos };
  escribir(path.join(unidad, 'estado.json'), JSON.stringify(estado)); fs.chmodSync(path.join(unidad, 'estado.json'), 0o644);
  return { ...estado, nuevos };
}

// Fotos y archivos del equipo: se copian tal cual (cifrados con la llave que viaja en la copia diaria)
function copiarEquipo(de, a, reserva = RESERVA) {
  let hay = 0, sinEspacio = 0;
  if (!fs.existsSync(de)) return { hay, sinEspacio };
  fs.mkdirSync(a, { recursive: true, mode: 0o700 });
  for (const n of fs.readdirSync(de)) {
    const o = path.join(de, n), d = path.join(a, n.replace(/\.borrado$/, '.ep3d'));
    if (n.endsWith('.borrado')) { fs.rmSync(d, { force: true }); continue; }
    if (!n.endsWith('.ep3d')) continue;
    const tam = fs.statSync(o).size;
    if (fs.existsSync(d) && fs.statSync(d).size === tam) { hay++; continue; }
    const s = fs.statfsSync(a); if (s.bavail * s.bsize - tam < reserva) { sinEspacio++; continue; }
    fs.copyFileSync(o, d + '.tmp'); const fd = fs.openSync(d + '.tmp', 'r+'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    if (huella(o) !== huella(d + '.tmp')) throw new Error('Un archivo del equipo no quedó bien copiado.');
    fs.renameSync(d + '.tmp', d); hay++;
  }
  return { hay, sinEspacio };
}
function huella(f) {
  const h = crypto.createHash('sha256'), b = Buffer.allocUnsafe(1 << 20), fd = fs.openSync(f, 'r');
  try { for (let n; (n = fs.readSync(fd, b, 0, b.length, null));) h.update(b.subarray(0, n)); } finally { fs.closeSync(fd); }
  return h.digest('hex');
}

// ---------- Restaurar ----------
const dentro = (dir, r) => { const p = path.resolve(dir, r); if (p !== path.resolve(dir) && !p.startsWith(path.resolve(dir) + path.sep)) throw new Error('Nombre de archivo sospechoso en la copia.'); return p; };
function restaurar(archivo, dir, frase) {
  if (fs.existsSync(dir)) throw new Error('La carpeta de destino ya existe: ' + dir);
  const b = fs.readFileSync(archivo), r = JSON.parse(zlib.gunzipSync(desempacar(b, abrirSobre(partir(b).sobre, frase))).toString());
  for (const [n, c] of Object.entries(r.archivos)) {
    const p = dentro(dir, n); fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 }); fs.writeFileSync(p, Buffer.from(c, 'base64'), { mode: 0o600, flag: 'wx' });
  }
  const eq = path.join(path.dirname(archivo), '..', 'equipo');
  if (fs.existsSync(eq)) copiarEquipo(eq, path.join(dir, 'archivos'));
  return { fecha: r.fecha, archivos: Object.keys(r.archivos).length };
}
function sacarArchivos(carpeta, dir, frase) {
  let n = 0; const llaves = {};
  for (const f of fs.readdirSync(carpeta).filter((x) => x.endsWith('.respaldo'))) {
    const b = fs.readFileSync(path.join(carpeta, f)), s = partir(b).sobre;
    llaves[s.sal] = llaves[s.sal] || abrirSobre(s, frase);
    const d = desempacar(b, llaves[s.sal]), fin = d.indexOf(10), p = dentro(dir, JSON.parse(d.subarray(0, fin).toString()).nombre);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(fs.existsSync(p) ? p + '.' + f.slice(0, 6) : p, d.subarray(fin + 1), { mode: 0o600 }); n++;
  }
  return n;
}

function preguntar(texto) {
  return new Promise((ok) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(texto)) rl.output.write(texto); };
    rl.question(texto, (r) => { rl.close(); process.stdout.write('\n'); ok(r); });
  });
}

async function main([orden, a, b]) {
  if (orden === 'clave') {
    if (fs.existsSync(LLAVE)) { console.log('La llave de las copias ya existe: se usa la misma frase de antes.'); return; }
    for (;;) {
      const f = await preguntar('Frase de recuperación, mínimo 16 letras (no se ve al escribir): ');
      if (f.trim().length < 16) { console.log('  Muy corta. Usa varias palabras que recuerdes.'); continue; }
      if (f !== await preguntar('Repítela: ')) { console.log('  No coinciden. Otra vez.'); continue; }
      fs.mkdirSync(path.dirname(LLAVE), { recursive: true, mode: 0o700 });
      fs.writeFileSync(LLAVE, JSON.stringify(crearLlave(f)), { mode: 0o600, flag: 'wx' });
      console.log('Listo. Anota la frase en papel: sin ella nadie, ni tú, puede abrir las copias.');
      return;
    }
  }
  if (orden === 'copiar') {
    const cfg = JSON.parse(fs.readFileSync(LLAVE, 'utf8')), us = fs.existsSync(UNIDADES) ? fs.readdirSync(UNIDADES) : [];
    let mal = 0, hechas = 0;
    for (const n of us) {
      const u = path.join(UNIDADES, n);
      if (!conectada(u)) { console.log(n + ': desconectada, se salta.'); continue; }
      try { const r = copiarEn(u, cfg); hechas++; console.log(`${n}: copia hecha y comprobada. ${r.copias} copias, ${r.archivos} archivos 3D.`); } catch (e) { mal++; console.error(n + ': FALLÓ. ' + e.message); }
    }
    if (!hechas && !mal) console.log('No hay unidades conectadas.');
    process.exitCode = mal ? 1 : 0; return;
  }
  if (orden === 'restaurar' && a && b) { const r = restaurar(a, b, await preguntar('Frase de recuperación: ')); console.log(`Copia del ${r.fecha} abierta: ${r.archivos} archivos.`); return; }
  if (orden === 'archivos' && a && b) { console.log(sacarArchivos(a, b, await preguntar('Frase de recuperación: ')) + ' archivos 3D recuperados.'); return; }
  console.log('Úsalo con: sudo bash servidor/disco.sh'); process.exitCode = 2;
}

if (require.main === module) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
module.exports = { crearLlave, copiarEn, restaurar, sacarArchivos, sobran, conectada };
