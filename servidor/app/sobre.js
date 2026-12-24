// EasyPrint 3D — la otra punta del sobre cerrado (assets/js/sobre.js). Lo que pasa por Cloudflare va cifrado
// entre el navegador y esta Raspberry. Las llaves de cada conexión viven solo en memoria y se olvidan solas.
'use strict';
const crypto = require('node:crypto');
const C = require('./cripto');

const VIDA = 30 * 60000, MAX_CANALES = 200, VENTANA = 512;

function nuevaIdentidad() { const e = crypto.createECDH('prime256v1'); e.generateKeys(); return { privada: e.getPrivateKey('base64'), publica: e.getPublicKey('base64') }; }
const huella = (publica) => crypto.createHash('sha256').update(Buffer.from(publica, 'base64')).digest('hex').slice(0, 24).toUpperCase().match(/.{4}/g).join(' ');
const iv = (n) => { const b = Buffer.alloc(12); b.writeBigUInt64BE(BigInt(n), 4); return b; };

class Sobres {
  constructor(identidad) {
    this.fija = crypto.createECDH('prime256v1'); this.fija.setPrivateKey(identidad.privada, 'base64');
    this.canales = new Map();
    setInterval(() => { for (const [k, c] of this.canales) if (Date.now() - c.vista > VIDA) this.canales.delete(k); }, 60000).unref();
  }
  abrir(pub, sesion) {
    const suya = typeof pub === 'string' && pub.length === 88 ? Buffer.from(pub, 'base64') : Buffer.alloc(0);
    if (suya.length !== 65 || suya[0] !== 4) return null;
    const e = crypto.createECDH('prime256v1'); e.generateKeys();
    let z; try { z = Buffer.concat([e.computeSecret(suya), this.fija.computeSecret(suya)]); } catch { return null; } // punto fuera de la curva
    const sal = crypto.createHash('sha256').update(suya).update(e.getPublicKey()).update(this.fija.getPublicKey()).digest();
    const k = Buffer.from(crypto.hkdfSync('sha256', z, sal, 'easyprint3d:sobre:1', 64)), id = C.ficha(12);
    if (this.canales.size >= MAX_CANALES) this.canales.delete(this.canales.keys().next().value);
    this.canales.set(id, { ida: k.subarray(0, 32), vuelta: k.subarray(32), sesion, max: 0, vistos: new Set(), vista: Date.now() });
    return { id, pub: e.getPublicKey('base64'), fija: this.fija.getPublicKey('base64') };
  }
  // null si el canal no existe, es de otra sesión, el número ya se usó o los datos no cuadran
  canal(id, n, sesion) {
    const c = this.canales.get(id);
    return c && c.sesion === sesion && Number.isSafeInteger(n) && n > 0 && n > c.max - VENTANA && !c.vistos.has(n) ? c : null;
  }
  leer(id, c, n, datos) {
    if (datos.length < 17 || c.vistos.has(n)) return null;
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', c.ida, iv(n)); d.setAAD(Buffer.from(id + ':ida')); d.setAuthTag(datos.subarray(-16));
      const p = Buffer.concat([d.update(datos.subarray(0, -16)), d.final()]), f = p.indexOf(10);
      c.vistos.add(n); c.vista = Date.now();
      if (n > c.max) { c.max = n; for (const v of c.vistos) if (v <= n - VENTANA) c.vistos.delete(v); }
      return { cabeza: JSON.parse(p.subarray(0, f).toString()), cuerpo: p.subarray(f + 1) };
    } catch { return null; }
  }
  cerrar(id, c, n, cabeza, cuerpo) {
    const e = crypto.createCipheriv('aes-256-gcm', c.vuelta, iv(n)); e.setAAD(Buffer.from(id + ':vuelta'));
    return Buffer.concat([e.update(JSON.stringify(cabeza) + '\n'), e.update(cuerpo), e.final(), e.getAuthTag()]);
  }
}
module.exports = { Sobres, nuevaIdentidad, huella };
