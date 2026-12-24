// EasyPrint 3D — base de datos pequeña, cifrada y a prueba de cortes de luz.
//   datos.ep3d       todo (usuarios, sesiones, pedidos) cifrado con AES-256-GCM
//   claves.json      llaves generadas en la propia Pi (permiso 600; nunca salen de ahí ni van a GitHub)
//   copias/          una copia cifrada por día, se guardan las últimas 14
//   auditoria.log    registro encadenado: si alguien borra o cambia una línea, la cadena se rompe
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { cifrar, descifrar, sha256 } = require('./cripto');

const VACIO = () => ({ version: 1, usuarios: {}, sesiones: {}, pedidos: {}, restablecer: {}, ajustes: {}, avisos: [], identidad: null, cobro: null });

class Almacen {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(path.join(dir, 'copias'), { recursive: true, mode: 0o700 });
    this.claves = this._claves();
    this.archivo = path.join(dir, 'datos.ep3d');
    this.datos = fs.existsSync(this.archivo)
      ? JSON.parse(descifrar(fs.readFileSync(this.archivo), this.claves.datos, 'easyprint3d:datos'))
      : VACIO();
    for (const k of Object.keys(VACIO())) if (!this.datos[k]) this.datos[k] = VACIO()[k];
    this.registro = path.join(dir, 'auditoria.log');
    this.ultimoEslabon = this._ultimoEslabon();
  }

  _claves() {
    const f = path.join(this.dir, 'claves.json');
    if (!fs.existsSync(f)) {
      const nuevas = { datos: crypto.randomBytes(32).toString('base64'), pimienta: crypto.randomBytes(32).toString('base64') };
      fs.writeFileSync(f, JSON.stringify(nuevas), { mode: 0o600, flag: 'wx' });
    }
    const modo = fs.statSync(f).mode & 0o077;
    if (modo) fs.chmodSync(f, 0o600); // nadie más que el servicio puede leerlas
    const c = JSON.parse(fs.readFileSync(f, 'utf8'));
    return { datos: Buffer.from(c.datos, 'base64'), pimienta: Buffer.from(c.pimienta, 'base64') };
  }

  // Escribe en un archivo temporal, lo fuerza al disco y lo cambia de un solo golpe: nunca queda a medias.
  guardar() {
    const tmp = this.archivo + '.tmp';
    const buf = cifrar(JSON.stringify(this.datos), this.claves.datos, 'easyprint3d:datos');
    const fd = fs.openSync(tmp, 'w', 0o600);
    try { fs.writeSync(fd, buf); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, this.archivo);
    this._copiaDiaria(buf);
  }

  _copiaDiaria(buf) {
    const dir = path.join(this.dir, 'copias');
    const hoy = path.join(dir, `datos-${new Date().toISOString().slice(0, 10)}.ep3d`);
    if (fs.existsSync(hoy)) return;
    fs.writeFileSync(hoy, buf, { mode: 0o600 });
    const viejas = fs.readdirSync(dir).filter((n) => n.endsWith('.ep3d')).sort();
    for (const n of viejas.slice(0, Math.max(0, viejas.length - 14))) fs.unlinkSync(path.join(dir, n));
  }

  _ultimoEslabon() {
    if (!fs.existsSync(this.registro)) return '0'.repeat(64);
    const lineas = fs.readFileSync(this.registro, 'utf8').trim().split('\n');
    try { return JSON.parse(lineas[lineas.length - 1]).eslabon; } catch { return '0'.repeat(64); }
  }

  auditar(evento) {
    const base = { fecha: new Date().toISOString(), ...evento, anterior: this.ultimoEslabon };
    base.eslabon = sha256(JSON.stringify(base));
    fs.appendFileSync(this.registro, JSON.stringify(base) + '\n', { mode: 0o600 });
    this.ultimoEslabon = base.eslabon;
  }

  // Revisa que nadie haya alterado el registro. Devuelve {ok, lineas, rota}
  verificarAuditoria() {
    if (!fs.existsSync(this.registro)) return { ok: true, lineas: 0 };
    const lineas = fs.readFileSync(this.registro, 'utf8').trim().split('\n').filter(Boolean);
    let anterior = '0'.repeat(64);
    for (let i = 0; i < lineas.length; i++) {
      let e;
      try { e = JSON.parse(lineas[i]); } catch { return { ok: false, lineas: lineas.length, rota: i + 1 }; }
      const { eslabon, ...resto } = e;
      if (e.anterior !== anterior || sha256(JSON.stringify(resto)) !== eslabon) {
        return { ok: false, lineas: lineas.length, rota: i + 1 };
      }
      anterior = eslabon;
    }
    return { ok: true, lineas: lineas.length };
  }

  ultimosEventos(n = 200) {
    if (!fs.existsSync(this.registro)) return [];
    return fs.readFileSync(this.registro, 'utf8').trim().split('\n').filter(Boolean).slice(-n).reverse()
      .map((l) => { try { const { anterior, eslabon, ...e } = JSON.parse(l); return e; } catch { return null; } })
      .filter(Boolean);
  }
}

module.exports = { Almacen };
