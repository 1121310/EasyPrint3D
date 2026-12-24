// EasyPrint 3D — mensajes internos del equipo. Cada uno se cifra con AES-256-GCM y se agrega al final de mensajes.ep3d.
// El número de mensaje y el sello del anterior van dentro del cifrado: si alguien quita, cambia o mueve uno, se nota.
// Desde la página nadie puede editar ni borrar un mensaje, tampoco el dueño.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { cifrar, descifrar, sha256 } = require('./cripto');

class Mensajes {
  constructor(dir, clave) {
    this.archivo = path.join(dir, 'mensajes.ep3d');
    this.copia = path.join(dir, 'copias', 'mensajes.copia');
    this.clave = clave;
    this.lista = [];
    this.sello = '0'.repeat(64);
    this.integro = true;
    if (!fs.existsSync(this.archivo)) return;
    for (const linea of fs.readFileSync(this.archivo, 'utf8').split('\n').filter(Boolean)) {
      try {
        const n = this.lista.length + 1;
        this.lista.push(JSON.parse(descifrar(Buffer.from(linea, 'base64'), clave, `easyprint3d:mensaje:${n}:${this.sello}`)));
        this.sello = sha256(linea);
      } catch { this.integro = false; break; }
    }
    // Si el archivo está dañado se guarda aparte: así se puede investigar y lo nuevo no se mezcla con lo roto
    if (!this.integro) {
      fs.copyFileSync(this.archivo, this.archivo + '.danado-' + Date.now());
      const buenas = fs.readFileSync(this.archivo, 'utf8').split('\n').filter(Boolean).slice(0, this.lista.length);
      fs.writeFileSync(this.archivo, buenas.map((l) => l + '\n').join(''), { mode: 0o600 });
    }
  }

  // canal: 'todos', el id del trabajador que conversa con el dueño o 'par:a:b' entre dos trabajadores
  agregar(canal, autor, texto, archivo) {
    const m = { n: this.lista.length + 1, canal, autor: autor.id, nombre: autor.nombre, texto, fecha: new Date().toISOString(), ...(archivo && { archivo }) };
    const linea = cifrar(JSON.stringify(m), this.clave, `easyprint3d:mensaje:${m.n}:${this.sello}`).toString('base64');
    const fd = fs.openSync(this.archivo, 'a', 0o600);
    try { fs.writeSync(fd, linea + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    this.sello = sha256(linea);
    this.lista.push(m);
    try { if (!fs.existsSync(this.copia) || Date.now() - fs.statSync(this.copia).mtimeMs > 864e5) fs.copyFileSync(this.archivo, this.copia); } catch { /* la copia se intenta otra vez en el próximo mensaje */ }
    return m;
  }

  // Vuelve a encadenar solo estos mensajes. Lo usa únicamente la limpieza de pruebas, desde la Raspberry (pruebas.js)
  rehacer(lista) {
    let sello = '0'.repeat(64), t = '';
    const nueva = lista.map((m, i) => ({ ...m, n: i + 1 }));
    for (const m of nueva) { const l = cifrar(JSON.stringify(m), this.clave, `easyprint3d:mensaje:${m.n}:${sello}`).toString('base64'); sello = sha256(l); t += l + '\n'; }
    fs.writeFileSync(this.archivo + '.tmp', t, { mode: 0o600 }); fs.renameSync(this.archivo + '.tmp', this.archivo); fs.rmSync(this.copia, { force: true });
    this.lista = nueva; this.sello = sello;
  }

  // Los más nuevos del canal, de 60 en 60 hacia atrás
  leer(canal, antes = Infinity, max = 60) {
    const r = [];
    for (let i = this.lista.length - 1; i >= 0 && r.length <= max; i--) if (this.lista[i].canal === canal && this.lista[i].n < antes) r.push(this.lista[i]);
    const hayMas = r.length > max;
    return { mensajes: r.slice(0, max).reverse(), hayMas };
  }

  conArchivo(id) { return this.lista.find((m) => m.archivo && m.archivo.id === id); }

  resumen(canal, idLector, leidoHasta = 0) {
    let ultimo = null, nuevos = 0;
    for (let i = this.lista.length - 1; i >= 0; i--) {
      const m = this.lista[i];
      if (m.canal !== canal) continue;
      if (!ultimo) ultimo = m;
      if (m.n <= leidoHasta) break;
      if (m.autor !== idLector) nuevos++;
    }
    return { ultimo: ultimo && { texto: (ultimo.texto || (ultimo.archivo ? ultimo.archivo.nombre : '')).slice(0, 80), nombre: ultimo.nombre, fecha: ultimo.fecha, n: ultimo.n }, nuevos };
  }
}
module.exports = { Mensajes };
