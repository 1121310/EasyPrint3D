// EasyPrint 3D — salud de la Raspberry para el panel. Solo LEE: desde la página no se puede apagar,
// borrar ni cambiar nada del sistema, así que una cuenta robada tampoco podría.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { diaDe } = require('./estadisticas');

const WEB = process.env.EP3D_WEB || '/var/www/easyprint3d';
const UNIDADES = process.env.EP3D_UNIDADES || '/mnt/easyprint';
const leer = (f) => { try { return fs.readFileSync(f, 'utf8').replace(/\0/g, '').trim(); } catch { return null; } };
const cuando = (f) => { try { return fs.lstatSync(f).mtimeMs; } catch { return null; } };

function pesoDe(dir) {
  let t = 0;
  try { for (const n of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, n.name); t += n.isDirectory() ? pesoDe(p) : fs.statSync(p).size; } } catch { /* sin permiso: no se cuenta */ }
  return t;
}
function reciente(dir, filtro) {
  try { return fs.readdirSync(dir).filter((n) => filtro.test(n)).reduce((m, n) => Math.max(m, cuando(path.join(dir, n)) || 0), 0) || null; } catch { return null; }
}
// Unidades USB (servidor/disco.sh). Si el disco se desconecta queda su carpeta vacía en la microSD: se nota porque comparte disco
function unidades(base = UNIDADES) {
  let ns; try { ns = fs.readdirSync(base).filter((n) => /^[a-z][a-z0-9-]{1,10}$/.test(n)).sort(); } catch { return []; }
  return ns.map((nombre) => {
    const u = path.join(base, nombre);
    try {
      if (fs.statSync(u).dev === fs.statSync(base).dev) return { nombre, conectada: false };
      let e = {}; try { e = JSON.parse(leer(path.join(u, 'estado.json')) || '{}') || {}; } catch { /* aún sin copias */ }
      const n = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
      return { nombre, conectada: true, disco: disco(u), copia: Date.parse(e.ultima) || null, copias: n(e.copias), archivos: n(e.archivos) + n(e.equipo), sinEspacio: n(e.sinEspacio) };
    } catch { return { nombre, conectada: false }; }
  });
}
function disco(ruta = '/') { const s = fs.statfsSync(ruta); return { total: s.blocks * s.bsize, libre: s.bavail * s.bsize, usado: (s.blocks - s.bfree) * s.bsize }; }

// Con los tamaños de cada día calcula cuánto crece (recta que mejor se ajusta) y para cuándo alcanza
function estimar(dias, libre) {
  const p = Object.entries(dias).map(([d, u]) => [Date.parse(d) / 86400000, u]).sort((a, b) => a[0] - b[0]).slice(-90);
  const medidos = p.length ? p[p.length - 1][0] - p[0][0] : 0;
  if (medidos < 7) return { listo: false, faltan: Math.ceil(7 - medidos) };
  const mx = p.reduce((s, q) => s + q[0], 0) / p.length, my = p.reduce((s, q) => s + q[1], 0) / p.length;
  const porDia = p.reduce((s, q) => s + (q[0] - mx) * (q[1] - my), 0) / p.reduce((s, q) => s + (q[0] - mx) ** 2, 0);
  return { listo: true, porDia: Math.round(porDia), dias: porDia > 0 ? Math.floor(libre / porDia) : null };
}

class Sistema {
  constructor(dir) {
    this.dir = dir;
    this.archivo = path.join(dir, 'espacio.json');
    try { this.dias = JSON.parse(fs.readFileSync(this.archivo, 'utf8')); } catch { this.dias = {}; }
    this.medir();
  }
  medir(ms = Date.now()) {
    try {
      this.dias[diaDe(ms)] = disco().usado;
      for (const d of Object.keys(this.dias).sort().slice(0, -400)) delete this.dias[d];
      fs.writeFileSync(this.archivo + '.tmp', JSON.stringify(this.dias), { mode: 0o600 });
      fs.renameSync(this.archivo + '.tmp', this.archivo);
    } catch (e) { console.error('No se pudo medir el espacio:', e.message); }
  }
  info() {
    const mem = {};
    for (const [, k, v] of (leer('/proc/meminfo') || '').matchAll(/^(\w+):\s+(\d+) kB/gm)) mem[k] = v * 1024;
    const temp = Number(leer('/sys/class/thermal/thermal_zone0/temp'));
    const luz = leer('/sys/devices/platform/soc/soc:firmware/get_throttled');
    const bits = luz === null ? null : parseInt(luz, 16);
    const d = disco();
    let version = null;
    try { version = path.basename(fs.readlinkSync(path.join(WEB, 'actual'))).slice(0, 7); } catch { /* sin publicar */ }
    return {
      disco: d, estimacion: estimar(this.dias, d.libre), datos: pesoDe(this.dir),
      memoria: { total: mem.MemTotal || os.totalmem(), libre: mem.MemAvailable || os.freemem() },
      temperatura: temp > 0 ? Math.round(temp / 100) / 10 : null,
      corriente: bits === null || Number.isNaN(bits) ? null : bits & 1 ? 'baja' : bits & 0x10000 ? 'hubo' : 'bien',
      carga: Math.min(1, os.loadavg()[0] / (os.cpus().length || 1)),
      encendida: Date.now() - os.uptime() * 1000,
      modelo: leer('/proc/device-tree/model'),
      sistema: ((leer('/etc/os-release') || '').match(/PRETTY_NAME="([^"]+)"/) || [])[1] || null,
      pagina: { version, fecha: cuando(path.join(WEB, 'actual')) },
      antivirus: reciente('/var/lib/clamav', /\.c[lv]d$/),
      copia: reciente(path.join(this.dir, 'copias'), /\.ep3d$/),
      unidades: unidades()
    };
  }
}
module.exports = { Sistema, estimar, unidades };
