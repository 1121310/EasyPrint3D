// EasyPrint 3D — fotos y archivos que se manda el equipo.
// Llegan en partes de 4 MB y cada parte se cifra (AES-256-GCM) antes de tocar el disco: el archivo nunca
// se guarda abierto, ni siquiera un momento, y la memoria no crece aunque pese 500 MB.
// Cada archivo tiene su propia llave. El número de parte va dentro del sello: no se pueden quitar ni mover.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const C = require('./cripto');

const PARTE = 4 * 1024 * 1024, EXTRA = 33;           // EXTRA: marca, iv y sello que agrega el cifrado
const MAX = 500 * 1024 * 1024;
const RESERVA = 3e9;                                 // siempre se dejan libres 3 GB para la página y los pedidos
const PROGRAMAS = /\.(exe|bat|cmd|com|scr|pif|msi|msix|lnk|js|jse|vbs|vbe|wsf|hta|ps1|jar|reg|dll|cpl|apk|sh|app|dmg|iso|html?|svg|xhtml)$/i;

class Archivos {
  constructor(dir, clave, { reserva = RESERVA } = {}) {
    this.dir = path.join(dir, 'archivos'); this.clave = clave; this.reserva = reserva;
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    for (const n of fs.readdirSync(this.dir)) if (n.endsWith('.parcial')) fs.unlinkSync(path.join(this.dir, n)); // subidas que quedaron a medias
    this.subidas = new Map();
    setInterval(() => this.limpiar(), 60000).unref();
  }
  ruta(id, fin = '.ep3d') { return path.join(this.dir, id + fin); }
  llave(id) { return Buffer.from(crypto.hkdfSync('sha256', this.clave, id, 'easyprint3d:archivo', 32)); }
  libre() { const s = fs.statfsSync(this.dir); return s.bavail * s.bsize; }
  usado() { let t = 0; for (const n of fs.readdirSync(this.dir)) { try { t += fs.statSync(path.join(this.dir, n)).size; } catch { /* recién borrado */ } } return t; }
  // Lo que falta por llegar de otras subidas también cuenta
  cupo() { let p = 0; for (const s of this.subidas.values()) p += s.tam - s.n * PARTE; return Math.max(0, this.libre() - this.reserva - p); }

  static nombre(v) {
    if (typeof v !== 'string') return null;
    const n = v.normalize('NFC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[\\/:*?"<>|]/g, '_').replace(/^[.\s]+|[.\s]+$/g, '');
    const fin = (n.match(/\.[A-Za-z0-9]{1,10}$/) || [''])[0];
    return n ? [...n.slice(0, n.length - fin.length)].slice(0, 110).join('') + fin : null;
  }

  iniciar(datos) {
    const id = C.ficha(18), s = { ...datos, id, n: 0, partes: Math.ceil(datos.tam / PARTE), vista: Date.now(), tipo: null };
    fs.closeSync(fs.openSync(this.ruta(id, '.parcial'), 'wx', 0o600));
    this.subidas.set(id, s); return s;
  }
  largo(s, n) { return n === s.partes - 1 ? s.tam - n * PARTE : PARTE; }
  parte(s, n, buf) {
    if (n === 0) s.tipo = imagen(buf);
    const fd = fs.openSync(this.ruta(s.id, '.parcial'), 'r+');
    try { const b = C.cifrar(buf, this.llave(s.id), `${s.id}:${n}:${s.partes}`); fs.writeSync(fd, b, 0, b.length, n * (PARTE + EXTRA)); if (n === s.partes - 1) fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    s.n = n + 1; s.vista = Date.now();
  }
  terminar(s) {
    fs.renameSync(this.ruta(s.id, '.parcial'), this.ruta(s.id)); this.subidas.delete(s.id);
    return { id: s.id, nombre: s.nombre, tam: s.tam, tipo: s.tipo };
  }
  cancelar(s) { this.subidas.delete(s.id); try { fs.unlinkSync(this.ruta(s.id, '.parcial')); } catch { /* ya no está */ } }
  limpiar() { for (const s of this.subidas.values()) if (Date.now() - s.vista > 10 * 60000) this.cancelar(s); }

  existe(id) { return /^[\w-]{24}$/.test(id) && fs.existsSync(this.ruta(id)); }
  // Queda una marca vacía para que la copia en el disco USB también lo borre
  borrar(id) { fs.writeFileSync(this.ruta(id, '.borrado'), '', { mode: 0o600 }); fs.unlinkSync(this.ruta(id)); }
  async* leer(a) {
    const partes = Math.ceil(a.tam / PARTE), llave = this.llave(a.id), f = await fs.promises.open(this.ruta(a.id));
    try {
      for (let n = 0; n < partes; n++) {
        const b = Buffer.alloc((n === partes - 1 ? a.tam - n * PARTE : PARTE) + EXTRA), { bytesRead } = await f.read(b, 0, b.length, n * (PARTE + EXTRA));
        yield C.descifrarBytes(b.subarray(0, bytesRead), llave, `${a.id}:${n}:${partes}`);
      }
    } finally { await f.close(); }
  }
}

// Solo se muestra como foto lo que de verdad lo es, por su contenido y no por su nombre
function imagen(b) {
  if (b.length < 12) return null;
  if (b.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
module.exports = { Archivos, PARTE, MAX, PROGRAMAS, imagen };
