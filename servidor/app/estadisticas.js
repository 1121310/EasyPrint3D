// EasyPrint 3D — estadísticas propias, sin cookies y sin terceros.
// No se guarda la IP. Para contar visitantes distintos se usa una huella con una sal que cambia cada día
// y se borra al día siguiente: no permite seguir a nadie de un día a otro.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { cifrar, descifrar } = require('./cripto');

const PAGINAS = ['index', 'cotizar', 'pedido', 'gracias', 'cuenta', 'mi-cuenta', '404'];
const EVENTOS = ['archivo', 'envio', 'ruta'];
const ROBOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|curl|wget|python|monitor|lighthouse/i;
const MAX_DIAS = 400, MAX_VALORES = 200, MAX_HUELLAS = 50000;
const CONTEXTO = 'easyprint3d:estadisticas';

// Bogotá es UTC-5 todo el año
const local = (ms) => new Date(ms - 5 * 3600 * 1000);
const diaDe = (ms) => local(ms).toISOString().slice(0, 10);

function fuenteDe(referente, propio) {
  let h;
  try { h = new URL(referente).hostname.toLowerCase().replace(/^www\./, ''); } catch { return 'Directo'; }
  if (h === propio) return null; // navegación dentro del sitio
  const es = (...d) => d.some((x) => h === x || h.endsWith('.' + x));
  if (es('instagram.com')) return 'Instagram';
  if (es('facebook.com', 'fb.com')) return 'Facebook';
  if (es('tiktok.com')) return 'TikTok';
  if (es('whatsapp.com', 'wa.me')) return 'WhatsApp';
  if (es('youtube.com', 'youtu.be')) return 'YouTube';
  if (/(^|\.)google\.[a-z.]{2,6}$/.test(h)) return 'Google';
  if (es('bing.com', 'duckduckgo.com', 'yahoo.com', 'ecosia.org')) return 'Otros buscadores';
  if (es('chatgpt.com', 'claude.ai', 'perplexity.ai', 'gemini.google.com')) return 'Asistentes de IA';
  return 'Otros sitios';
}
function dispositivoDe(ua) {
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(ua)) return 'Tableta';
  return /Mobi|iPhone|Android/i.test(ua) ? 'Celular' : 'Computador';
}
const nuevoDia = () => ({ vistas: 0, visitantes: 0, paginas: {}, fuentes: {}, paises: {}, ciudades: {}, dispositivos: {},
  horas: new Array(24).fill(0), embudo: { cotizador: 0, archivo: 0, envio: 0 }, rutas: 0 });

class Estadisticas {
  constructor(dir, clave) {
    this.archivo = path.join(dir, 'estadisticas.ep3d');
    this.clave = clave;
    this.d = { dias: {}, hoy: null };
    if (fs.existsSync(this.archivo)) {
      try { this.d = JSON.parse(descifrar(fs.readFileSync(this.archivo), clave, CONTEXTO)); }
      catch { // no se pierde lo viejo: se aparta para revisarlo
        fs.renameSync(this.archivo, this.archivo + '.danado-' + Date.now());
        console.error('Las estadísticas estaban dañadas; se empezó un archivo nuevo.');
      }
    }
    this.vistos = new Set(this.d.hoy ? this.d.hoy.vistos : []);
    this.sucio = false;
  }

  _dia(ms) {
    const k = diaDe(ms);
    if (!this.d.hoy || this.d.hoy.dia !== k) { // día nuevo: sal nueva y se olvidan las huellas de ayer
      this.d.hoy = { dia: k, sal: crypto.randomBytes(16).toString('hex') };
      this.vistos = new Set();
      const viejos = Object.keys(this.d.dias).sort();
      for (const v of viejos.slice(0, Math.max(0, viejos.length - MAX_DIAS))) delete this.d.dias[v];
    }
    return (this.d.dias[k] = this.d.dias[k] || nuevoDia());
  }

  _primeraVez(ip, ua, que) {
    if (this.vistos.size >= MAX_HUELLAS) return false;
    const h = crypto.createHash('sha256').update([this.d.hoy.sal, ip, ua, que].join('|')).digest('base64url').slice(0, 14);
    if (this.vistos.has(h)) return false;
    this.vistos.add(h);
    return true;
  }

  registrar({ pagina, evento, referente, ip, ua, pais, ciudad, host }, ms = Date.now()) {
    ua = String(ua || '').slice(0, 300);
    if (!ua || ROBOTS.test(ua)) return false;
    if (evento !== undefined ? !EVENTOS.includes(evento) : !PAGINAS.includes(pagina)) return false;
    const d = this._dia(ms);
    const sumar = (obj, k) => {
      if (!Object.prototype.hasOwnProperty.call(obj, k)) { if (Object.keys(obj).length >= MAX_VALORES) k = 'Otros'; obj[k] = obj[k] || 0; }
      obj[k]++;
    };
    if (evento) {
      if (this._primeraVez(ip, ua, evento)) { if (evento === 'ruta') d.rutas++; else d.embudo[evento]++; }
    } else {
      d.vistas++;
      sumar(d.paginas, pagina);
      d.horas[local(ms).getUTCHours()]++;
      if (this._primeraVez(ip, ua, 'visita')) {
        d.visitantes++;
        sumar(d.fuentes, fuenteDe(referente, String(host || '').split(':')[0]) || 'Directo');
        sumar(d.dispositivos, dispositivoDe(ua));
        sumar(d.paises, /^[A-Z]{2}$/.test(pais || '') && pais !== 'XX' ? pais : 'Desconocido');
        const c = String(ciudad || '').normalize('NFC').slice(0, 40);
        if (/^[\p{L}\p{M} .'-]{2,40}$/u.test(c) && !['constructor', '__proto__'].includes(c)) sumar(d.ciudades, c);
      }
      if (pagina === 'cotizar' && this._primeraVez(ip, ua, 'cotizador')) d.embudo.cotizador++;
    }
    this.sucio = true;
    return true;
  }

  resumen(n, ms = Date.now()) {
    n = [7, 30, 90, 365].includes(n) ? n : 30;
    const serie = [], total = nuevoDia();
    let antes = 0;
    for (let i = n * 2 - 1; i >= 0; i--) {
      const k = diaDe(ms - i * 86400000), d = this.d.dias[k];
      if (i >= n) { antes += d ? d.visitantes : 0; continue; }
      serie.push({ dia: k, visitantes: d ? d.visitantes : 0, vistas: d ? d.vistas : 0 });
      if (!d) continue;
      total.vistas += d.vistas; total.visitantes += d.visitantes; total.rutas += d.rutas;
      d.horas.forEach((v, h) => { total.horas[h] += v; });
      for (const e of Object.keys(total.embudo)) total.embudo[e] += d.embudo[e] || 0;
      for (const g of ['paginas', 'fuentes', 'paises', 'ciudades', 'dispositivos'])
        for (const [x, v] of Object.entries(d[g])) total[g][x] = (total[g][x] || 0) + v;
    }
    const lista = (o) => Object.entries(o).map(([nombre, valor]) => ({ nombre, valor })).sort((a, b) => b.valor - a.valor).slice(0, 8);
    const primero = Object.keys(this.d.dias).sort()[0] || null;
    return { dias: n, desde: primero, serie, vistas: total.vistas, visitantes: total.visitantes, visitantesAntes: antes,
      rutas: total.rutas, embudo: total.embudo, horas: total.horas, paginas: lista(total.paginas), fuentes: lista(total.fuentes),
      paises: lista(total.paises), ciudades: lista(total.ciudades), dispositivos: lista(total.dispositivos) };
  }

  // Se guarda cada minuto y no en cada visita, para no gastar la microSD
  guardar() {
    if (!this.sucio) return;
    this.d.hoy.vistos = [...this.vistos];
    const tmp = this.archivo + '.tmp';
    const fd = fs.openSync(tmp, 'w', 0o600);
    try { fs.writeSync(fd, cifrar(JSON.stringify(this.d), this.clave, CONTEXTO)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, this.archivo);
    this.sucio = false;
  }
}
module.exports = { Estadisticas, fuenteDe, dispositivoDe, diaDe };
