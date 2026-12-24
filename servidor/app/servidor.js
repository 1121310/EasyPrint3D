// EasyPrint 3D — servidor de cuentas y pedidos. Corre SOLO dentro de la Raspberry (127.0.0.1);
// nginx le pasa únicamente las rutas /api/. Sin paquetes externos: solo Node.js.
//
//   EP3D_DATOS=/var/lib/easyprint3d-web EP3D_PUERTO=8090 node servidor.js
'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const path = require('node:path');
const C = require('./cripto');
const { Almacen } = require('./almacen');
const { Estadisticas, diaDe } = require('./estadisticas');
const { Sistema } = require('./sistema');
const { Mensajes } = require('./mensajes');
const pagosDe = require('./pagos');
const cotizacionesDe = require('./cotizaciones');
const { Sobres, nuevaIdentidad } = require('./sobre');
const { Archivos, PARTE, MAX, PROGRAMAS, imagen } = require('./archivos');
const fs = require('node:fs');
// En la Pi el archivo se copia junto al servidor; en el repositorio está en assets/js
const Codigo = require(fs.existsSync(path.join(__dirname, 'pedido-codigo.js')) ? './pedido-codigo.js' : '../../assets/js/pedido-codigo.js');
const Seguridad = require(fs.existsSync(path.join(__dirname, 'seguridad.js')) ? './seguridad.js' : '../../assets/js/seguridad.js'); // las mismas reglas que revisa el navegador

const ESTADOS = Codigo.ESTADOS.concat(['cancelado']);
const MIN = 60 * 1000;
const SESION_INACTIVA = 30 * MIN, SESION_INACTIVA_ADMIN = 15 * MIN, SESION_MAXIMA = 12 * 60 * MIN;
const COOKIE = '__Host-ep3d';
const MAX_CUERPO = 8 * 1024;
const MAX_PEDIDOS_CLIENTE = 50;
const MAX_DIRECCIONES = 6;
// Lo que el dueño puede permitirle a cada trabajador. Lo que no está aquí (equipo, permisos, límites) es solo del dueño.
const PERMISOS = ['pedidos', 'pagos', 'cobro', 'eliminar', 'clientes', 'claves', 'visitas', 'actividad', 'servidor'];
const MAX_EQUIPO = 20;
// El dueño puede dejar que un trabajador entre solo con su contraseña. Lo que mueve plata o abre cuentas ajenas igual pide los dos pasos.
const CON_DOS_PASOS = ['cobro', 'claves'];
// Lo que el administrador puede cambiar desde el panel: [valor inicial, mínimo, máximo].
// Los topes evitan que un descuido deje la puerta abierta (o cerrada para todos).
const AJUSTES = { intentos: [6, 3, 15], minutos: [15, 5, 120], avisarDesde: [3, 2, 15] };

// Contraseñas que aparecen primero en cualquier filtración (en español e inglés)
const COMUNES = new Set(`123456789012 contraseña123 contrasena123 password1234 qwertyuiop12 colombia2026
colombia1234 bogota123456 medellin1234 123456789abc abc123456789 iloveyou1234 teamo1234567 1q2w3e4r5t6y
qwerty123456 admin1234567 easyprint3d1 easyprint123 imprimeeasy3d impresion3d1 000000000000 111111111111
contraseña12 millonarios1 nacional1234 america12345 superman1234 batman123456 dragonball12 futbol123456
password123! Password1234 Contraseña1! qazwsxedcrfv asdfghjklñ12 zxcvbnm12345 123123123123`.split(/\s+/));

// ---------------- Límites de intentos (por IP y por cuenta) ----------------
class Limites {
  constructor() { this.cubos = new Map(); setInterval(() => this.limpiar(), 5 * MIN).unref(); }
  // true si todavía hay cupo
  permitir(clave, max, ventanaMs) {
    const ahora = Date.now();
    let c = this.cubos.get(clave);
    if (!c || c.fin <= ahora) { c = { n: 0, fin: ahora + ventanaMs }; this.cubos.set(clave, c); }
    c.n++;
    return c.n <= max;
  }
  usados(clave) { const c = this.cubos.get(clave); return c && c.fin > Date.now() ? c.n : 0; }
  reiniciar(clave) { this.cubos.delete(clave); }
  limpiar() { const a = Date.now(); for (const [k, c] of this.cubos) if (c.fin <= a) this.cubos.delete(k); }
}

class ErrorApi extends Error {
  constructor(codigo, mensaje, extra) { super(mensaje); this.codigo = codigo; this.extra = extra; }
}
class Bytes { constructor(datos) { this.datos = datos; } } // una ruta que no contesta JSON
const falla = (codigo, mensaje, extra) => { throw new ErrorApi(codigo, mensaje, extra); };

// ---------------- Validación ----------------
const texto = (v, max) => (typeof v === 'string' ? v.normalize('NFC').trim().slice(0, max) : '');
const sinControl = (s) => !/[\u0000-\u001f\u007f<>]/.test(s);
function correoValido(v) {
  const c = texto(v, 254).toLowerCase();
  return /^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,24}$/.test(c) ? c : null;
}
function nombreValido(v) {
  const n = texto(v, 60).replace(/\s+/g, ' ');
  return n.length >= 2 && /^[\p{L}\p{M} .'-]+$/u.test(n) ? n : null;
}
function problemaClave(clave, correo) {
  if (typeof clave !== 'string') return 'Escribe una contraseña.';
  if (clave.length < 12) return 'La contraseña debe tener al menos 12 caracteres.';
  if (clave.length > 128) return 'La contraseña es demasiado larga (máximo 128).';
  if (/^(.)\1+$/.test(clave)) return 'La contraseña no puede ser un solo carácter repetido.';
  if (COMUNES.has(clave.toLowerCase()) || COMUNES.has(clave)) return 'Esa contraseña es de las más usadas. Elige otra.';
  const usuario = String(correo || '').split('@')[0];
  if (usuario.length >= 4 && clave.toLowerCase().includes(usuario)) return 'La contraseña no puede contener tu correo.';
  if (new Set(clave).size < 5) return 'Usa más variedad de caracteres.';
  return null;
}
// Lugar aproximado que informa Cloudflare según la red (la ciudad solo llega con dominio propio)
const cabecera = (v) => Buffer.from(String(v || ''), 'latin1').toString('utf8'); // las tildes llegan en UTF-8
function lugarDe(req) {
  const pais = /^[A-Z]{2}$/.test(req.headers['cf-ipcountry'] || '') && !['XX', 'T1'].includes(req.headers['cf-ipcountry']) ? req.headers['cf-ipcountry'] : '';
  const c = cabecera(req.headers['cf-ipcity']).slice(0, 40);
  return { pais, ciudad: /^[\p{L}\p{M} .'-]{2,40}$/u.test(c) ? c : '' };
}
const ipCorta = (ip) => String(ip).includes(':') ? String(ip).split(':').slice(0, 3).join(':') + '::' : String(ip).replace(/\.\d+$/, '.0');

function crearServidor(opciones = {}) {
  const db = new Almacen(opciones.dir || process.env.EP3D_DATOS || path.join(__dirname, 'datos'));
  const D = db.datos;
  const pimienta = db.claves.pimienta;
  const stats = new Estadisticas(db.dir, db.claves.datos);
  setInterval(() => { try { stats.guardar(); } catch (e) { console.error(e); } }, MIN).unref();
  const mensajes = new Mensajes(db.dir, db.claves.datos);
  if (!D.identidad) { D.identidad = nuevaIdentidad(); db.guardar(); }
  const sobres = new Sobres(D.identidad);
  const archivos = new Archivos(db.dir, db.claves.datos, opciones.archivos);
  const esPersonal = (u) => !!u && (u.rol === 'admin' || u.rol === 'equipo');
  const puede = (u, permiso) => u.rol === 'admin' || (u.rol === 'equipo' && (u.permisos || []).includes(permiso));
  const sistema = new Sistema(db.dir);
  setInterval(() => sistema.medir(), 60 * MIN).unref();
  const lim = new Limites();
  const ajuste = (k) => { const [ini, min, max] = AJUSTES[k], v = D.ajustes[k]; return Number.isInteger(v) && v >= min && v <= max ? v : ini; };
  const ajustes = () => Object.fromEntries(Object.keys(AJUSTES).map((k) => [k, ajuste(k)]));

  // Varias contraseñas erradas seguidas: el dueño de la cuenta lo ve al entrar y queda un correo en la fila.
  // Los correos salen cuando se conecte el envío; mientras tanto esperan aquí, cifrados.
  function fallo(u, req) {
    u.fallos = (u.fallos || 0) + 1;
    const n = ajuste('avisarDesde');
    if (u.fallos >= n) {
      const l = lugarDe(req), fecha = new Date().toISOString();
      u.alerta = { n: u.fallos, fecha, pais: l.pais, ciudad: l.ciudad };
      const reciente = D.avisos.find((a) => a.tipo === 'intentos' && a.usuario === u.id && Date.now() - Date.parse(a.fecha) < 24 * 60 * MIN);
      if (reciente) reciente.fallos = u.fallos; // un solo correo al día por cuenta, para no llenarle el buzón
      else {
        D.avisos.push({ id: C.ficha(6), tipo: 'intentos', usuario: u.id, fecha, fallos: u.fallos, lugar: l, enviado: false });
        D.avisos = D.avisos.slice(-200);
        db.auditar({ evento: 'aviso_intentos', usuario: u.id, ip: ipCorta(req.ip) });
      }
    }
    db.guardar();
  }
  const pasos2fa = new Map(); // fichas temporales entre la contraseña y el código de 2 pasos

  setInterval(() => {
    const a = Date.now();
    let cambio = false;
    for (const [h, s] of Object.entries(D.sesiones)) if (sesionVencida(s, a)) { delete D.sesiones[h]; cambio = true; }
    for (const [h, r] of Object.entries(D.restablecer)) if (r.expira < a) { delete D.restablecer[h]; cambio = true; }
    for (const [k, p] of pasos2fa) if (p.expira < a) pasos2fa.delete(k);
    if (cambio) db.guardar();
  }, 5 * MIN).unref();

  function sesionVencida(s, ahora = Date.now()) {
    const u = D.usuarios[s.usuario];
    const inactiva = esPersonal(u) ? SESION_INACTIVA_ADMIN : SESION_INACTIVA;
    return !u || u.bloqueado || ahora - s.vista > inactiva || ahora - s.creada > SESION_MAXIMA;
  }

  function cookies(req) {
    const out = {};
    for (const par of String(req.headers.cookie || '').split(';')) {
      const i = par.indexOf('=');
      if (i > 0) out[par.slice(0, i).trim()] = par.slice(i + 1).trim();
    }
    return out;
  }

  function sesionDe(req) {
    const tok = cookies(req)[COOKIE];
    if (!tok || !/^[A-Za-z0-9_-]{43}$/.test(tok)) return null;
    const h = C.sha256(tok);
    const s = D.sesiones[h];
    if (!s) return null;
    if (sesionVencida(s)) { delete D.sesiones[h]; db.guardar(); return null; }
    s.vista = Date.now();
    return { hash: h, s, u: D.usuarios[s.usuario] };
  }

  function nuevaSesion(res, req, usuario) {
    const tok = C.ficha(32);
    const s = { usuario: usuario.id, creada: Date.now(), vista: Date.now(), csrf: C.ficha(24),
      ip: ipCorta(req.ip), agente: texto(req.headers['user-agent'], 200), lugar: lugarDe(req) };
    D.sesiones[C.sha256(tok)] = s;
    usuario.ultimoAcceso = new Date().toISOString();
    db.guardar();
    res.setHeader('Set-Cookie', `${COOKIE}=${tok}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESION_MAXIMA / 1000}`);
    return s;
  }
  function borrarCookie(res) {
    res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`);
  }
  function cerrarSesionesDe(idUsuario, salvo) {
    for (const [h, s] of Object.entries(D.sesiones)) if (s.usuario === idUsuario && h !== salvo) delete D.sesiones[h];
  }

  // Direcciones: las cuentas viejas tenían una sola; se convierte en la predilecta
  const direccionesDe = (u) => u.direcciones || (u.direccion ? [{ id: 'primera', nombre: 'Mi dirección', departamento: '', ciudad: u.ciudad || '', direccion: u.direccion, indicaciones: '', favorita: true }] : []);
  const favoritaDe = (u) => direccionesDe(u).find((d) => d.favorita) || null;
  function ponerDirecciones(u, lista) {
    if (lista.length && !lista.some((d) => d.favorita)) lista[0].favorita = true;
    u.direcciones = lista;
    delete u.direccion; delete u.ciudad;
    db.guardar();
    return { ok: true, usuario: publico(u) };
  }

  const publico = (u) => ({ nombre: u.nombre, correo: u.correo, rol: u.rol, dosPasos: !!(u.totp && u.totp.activo),
    telefono: u.telefono || '', direcciones: direccionesDe(u), creado: u.creado, alerta: u.alerta || null, sinDosPasos: u.rol === 'equipo' && u.sinDosPasos === true, permisos: u.rol === 'admin' ? PERMISOS : u.rol === 'equipo' ? u.permisos || [] : undefined });

  function vistaPedido(p, completo) {
    const v = { codigo: p.codigo, estado: p.estado, historial: p.historial, guia: p.guia || '',
      transportadora: p.transportadora || '', nota: p.nota || '', resumen: p.resumen || '', creado: p.creado, pago: pagos.vista(p, completo) };
    if (completo) {
      const u = p.usuario && D.usuarios[p.usuario];
      v.cliente = u ? { nombre: u.nombre, correo: u.correo, telefono: u.telefono || '', direccion: favoritaDe(u) } : null;
      v.origen = p.origen; v.cotizacion = cotizaciones.vista(p);
    }
    return v;
  }

  function nuevoPedido(codigo, usuarioId, origen, resumen) {
    const hoy = diaDe(Date.now()); // fecha de Bogotá
    return (D.pedidos[codigo] = { codigo, usuario: usuarioId || null, estado: 'recibido', origen,
      historial: [{ estado: 'recibido', fecha: hoy }], resumen: texto(resumen, 300), creado: new Date().toISOString() });
  }
  // Un pedido eliminado sigue en la base de datos, pero para la página y el cliente ya no existe
  const vivos = () => Object.values(D.pedidos).filter((p) => !p.eliminado);
  const pedidosDe = (id) => vivos().filter((p) => p.usuario === id);

  async function comprobarClaveDe(u, clave) {
    const ok = await C.verificarClave(typeof clave === 'string' && clave.length <= 128 ? clave : '', u && u.hash, pimienta);
    if (ok && C.necesitaRehash(u.hash)) { u.hash = await C.hashClave(clave, pimienta); db.guardar(); }
    return ok;
  }

  function usarRespaldo(u, codigo) {
    const c = String(codigo).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!/^[A-Z2-7]{10}$/.test(c) || !u.totp || !Array.isArray(u.totp.respaldo)) return false;
    const h = C.sha256(c);
    const i = u.totp.respaldo.indexOf(h);
    if (i < 0) return false;
    u.totp.respaldo.splice(i, 1);
    return true;
  }

  // ---------------- Rutas ----------------
  // [método, ruta, necesita sesión, solo admin, función]
  const rutas = {};
  const ruta = (metodo, url, opciones, fn) => { rutas[metodo + ' ' + url] = { ...opciones, fn }; };

  ruta('GET', '/api/estado', {}, () => ({ ok: true, servicio: 'easyprint3d', cuentas: true }));

  ruta('GET', '/api/sesion', {}, ({ ses }) => {
    if (!ses) return { sesion: false };
    return { sesion: true, usuario: publico(ses.u), csrf: ses.s.csrf };
  });

  ruta('POST', '/api/registro', {}, async ({ req, res, cuerpo }) => {
    if (!lim.permitir('registro:' + req.ip, 5, 60 * MIN)) falla(429, 'Demasiadas cuentas creadas desde tu conexión. Intenta en una hora.');
    const nombre = nombreValido(cuerpo.nombre);
    const correo = correoValido(cuerpo.correo);
    if (!nombre) falla(400, 'Escribe tu nombre (solo letras).', { campo: 'nombre' });
    if (!correo) falla(400, 'Revisa el correo.', { campo: 'correo' });
    const p = problemaClave(cuerpo.clave, correo);
    if (p) falla(400, p, { campo: 'clave' });
    if (cuerpo.acepta !== true) falla(400, 'Debes aceptar el tratamiento de datos para crear la cuenta.', { campo: 'acepta' });
    const hash = await C.hashClave(cuerpo.clave, pimienta);
    if (Object.values(D.usuarios).some((u) => u.correo === correo)) falla(409, 'Ese correo ya tiene una cuenta. Entra o recupera tu contraseña.', { campo: 'correo' });
    const u = { id: C.ficha(12), nombre, correo, rol: 'cliente', hash, creado: new Date().toISOString(), totp: null };
    D.usuarios[u.id] = u;
    db.auditar({ evento: 'registro', usuario: u.id, ip: ipCorta(req.ip) });
    const s = nuevaSesion(res, req, u);
    return { ok: true, usuario: publico(u), csrf: s.csrf };
  });

  ruta('POST', '/api/entrar', {}, async ({ req, res, cuerpo }) => {
    const correo = correoValido(cuerpo.correo) || '';
    // Mismo límite exista o no la cuenta: así no se puede averiguar quién está registrado.
    if (!lim.permitir('entrar-ip:' + req.ip, 20, 15 * MIN)) falla(429, 'Demasiados intentos desde tu conexión. Espera 15 minutos.');
    const cubo = 'entrar-correo:' + C.sha256(correo), tope = ajuste('intentos');
    if (!lim.permitir(cubo, tope, ajuste('minutos') * MIN)) falla(429, 'Demasiados intentos con este correo. Espera ' + ajuste('minutos') + ' minutos.');
    const u = Object.values(D.usuarios).find((x) => x.correo === correo);
    const ok = await comprobarClaveDe(u, cuerpo.clave);
    if (!u || !ok || u.bloqueado) {
      db.auditar({ evento: 'entrar_fallo', usuario: u ? u.id : null, ip: ipCorta(req.ip) });
      if (u) fallo(u, req);
      const quedan = tope - lim.usados(cubo); // se cuenta igual aunque el correo no exista
      falla(401, 'Correo o contraseña incorrectos.' + (quedan <= 0 ? ' Espera ' + ajuste('minutos') + ' minutos para volver a intentar.' : quedan <= 2 ? (quedan === 1 ? ' Te queda 1 intento.' : ' Te quedan 2 intentos.') : ''));
    }
    u.fallos = 0;
    if (u.totp && u.totp.activo) {
      const paso = C.ficha(32);
      pasos2fa.set(C.sha256(paso), { usuario: u.id, expira: Date.now() + 5 * MIN, intentos: 0 });
      return { requiereDosPasos: true, paso };
    }
    lim.reiniciar(cubo);
    db.auditar({ evento: 'entrar', usuario: u.id, ip: ipCorta(req.ip) });
    const s = nuevaSesion(res, req, u);
    return { ok: true, usuario: publico(u), csrf: s.csrf };
  });

  ruta('POST', '/api/entrar/dos-pasos', {}, ({ req, res, cuerpo }) => {
    if (!lim.permitir('2fa-ip:' + req.ip, 15, 15 * MIN)) falla(429, 'Demasiados intentos. Espera 15 minutos.');
    const clave = C.sha256(texto(cuerpo.paso, 60));
    const p = pasos2fa.get(clave);
    if (!p || p.expira < Date.now()) { pasos2fa.delete(clave); falla(401, 'Pasaron más de 5 minutos. Vuelve a escribir tu contraseña.', { reiniciar: true }); }
    const u = D.usuarios[p.usuario];
    if (!u || u.bloqueado) falla(401, 'No se pudo iniciar sesión.', { reiniciar: true });
    const codigo = texto(cuerpo.codigo, 20).replace(/\s/g, '');
    const usado = C.verificarTotp(u.totp.secreto, codigo, u.totp.ultimoPaso || -1);
    const conRespaldo = usado < 0 && usarRespaldo(u, codigo);
    if (usado < 0 && !conRespaldo) {
      if (++p.intentos >= 5) { pasos2fa.delete(clave); falla(401, 'Demasiados códigos errados. Vuelve a empezar.', { reiniciar: true }); }
      db.auditar({ evento: 'dos_pasos_fallo', usuario: u.id, ip: ipCorta(req.ip) });
      falla(401, 'Código incorrecto. Revisa la hora de tu celular.');
    }
    if (usado >= 0) u.totp.ultimoPaso = usado;
    pasos2fa.delete(clave);
    lim.reiniciar('entrar-correo:' + C.sha256(u.correo));
    db.auditar({ evento: conRespaldo ? 'entrar_con_respaldo' : 'entrar', usuario: u.id, ip: ipCorta(req.ip) });
    const s = nuevaSesion(res, req, u);
    return { ok: true, usuario: publico(u), csrf: s.csrf, respaldoRestante: conRespaldo ? u.totp.respaldo.length : undefined };
  });

  ruta('POST', '/api/salir', { sesion: true }, ({ ses, res }) => {
    delete D.sesiones[ses.hash];
    db.guardar();
    borrarCookie(res);
    return { ok: true };
  });

  ruta('POST', '/api/alerta/vista', { sesion: true }, ({ ses }) => {
    delete ses.u.alerta;
    db.guardar();
    return { ok: true };
  });

  ruta('POST', '/api/perfil', { sesion: true }, ({ ses, cuerpo }) => {
    const u = ses.u;
    const nombre = nombreValido(cuerpo.nombre);
    if (!nombre) falla(400, 'Escribe tu nombre (solo letras).', { campo: 'nombre' });
    const tel = texto(cuerpo.telefono, 20).replace(/[^\d+ ]/g, '');
    Object.assign(u, { nombre, telefono: tel });
    db.guardar();
    return { ok: true, usuario: publico(u) };
  });

  ruta('POST', '/api/direcciones/guardar', { sesion: true }, ({ ses, cuerpo }) => {
    const lista = direccionesDe(ses.u).map((d) => ({ ...d }));
    const d = { nombre: texto(cuerpo.nombre, 30) || 'Mi dirección', departamento: texto(cuerpo.departamento, 40), ciudad: texto(cuerpo.ciudad, 60),
      direccion: texto(cuerpo.direccion, 120), indicaciones: texto(cuerpo.indicaciones, 160) };
    for (const k of Object.keys(d)) if (!sinControl(d[k])) falla(400, 'Hay caracteres no permitidos.', { campo: k });
    if (!d.departamento) falla(400, 'Elige el departamento.', { campo: 'departamento' });
    if (d.ciudad.length < 2) falla(400, 'Escribe la ciudad.', { campo: 'ciudad' });
    if (d.direccion.length < 5) falla(400, 'Escribe la dirección completa.', { campo: 'direccion' });
    const i = lista.findIndex((x) => x.id === cuerpo.id);
    if (cuerpo.id && i < 0) falla(404, 'Esa dirección ya no existe.');
    if (i < 0 && lista.length >= MAX_DIRECCIONES) falla(400, 'Puedes guardar hasta ' + MAX_DIRECCIONES + ' direcciones.');
    const nueva = { id: i < 0 ? C.ficha(6) : lista[i].id, ...d, favorita: i >= 0 && lista[i].favorita };
    if (i < 0) lista.push(nueva); else lista[i] = nueva;
    if (cuerpo.favorita === true) lista.forEach((x) => { x.favorita = x === nueva; });
    return ponerDirecciones(ses.u, lista);
  });

  ruta('POST', '/api/direcciones/favorita', { sesion: true }, ({ ses, cuerpo }) => {
    const lista = direccionesDe(ses.u).map((d) => ({ ...d, favorita: d.id === cuerpo.id }));
    if (!lista.some((d) => d.favorita)) falla(404, 'Esa dirección ya no existe.');
    return ponerDirecciones(ses.u, lista);
  });

  ruta('POST', '/api/direcciones/borrar', { sesion: true }, ({ ses, cuerpo }) =>
    ponerDirecciones(ses.u, direccionesDe(ses.u).filter((d) => d.id !== cuerpo.id).map((d) => ({ ...d }))));

  ruta('POST', '/api/clave', { sesion: true }, async ({ req, ses, cuerpo }) => {
    if (!lim.permitir('clave:' + ses.u.id, 5, 15 * MIN)) falla(429, 'Demasiados intentos. Espera 15 minutos.');
    if (!(await comprobarClaveDe(ses.u, cuerpo.actual))) falla(401, 'La contraseña actual no es correcta.', { campo: 'actual' });
    const p = problemaClave(cuerpo.nueva, ses.u.correo);
    if (p) falla(400, p, { campo: 'nueva' });
    ses.u.hash = await C.hashClave(cuerpo.nueva, pimienta);
    cerrarSesionesDe(ses.u.id, ses.hash); // si alguien más tenía tu sesión, queda afuera
    db.guardar();
    db.auditar({ evento: 'clave_cambiada', usuario: ses.u.id, ip: ipCorta(req.ip) });
    return { ok: true };
  });

  ruta('POST', '/api/dos-pasos/iniciar', { sesion: true }, ({ ses }) => {
    const u = ses.u;
    if (u.totp && u.totp.activo) falla(409, 'La verificación en dos pasos ya está activa.');
    const secreto = C.nuevoSecretoTotp();
    u.totp = { secreto, activo: false };
    db.guardar();
    const etiqueta = encodeURIComponent('EasyPrint 3D:' + u.correo);
    return { secreto, uri: `otpauth://totp/${etiqueta}?secret=${secreto}&issuer=EasyPrint%203D&algorithm=SHA1&digits=6&period=30` };
  });

  ruta('POST', '/api/dos-pasos/activar', { sesion: true }, ({ req, ses, cuerpo }) => {
    const u = ses.u;
    if (!u.totp || u.totp.activo) falla(409, 'Primero genera la clave de verificación.');
    if (!lim.permitir('2fa-activar:' + u.id, 10, 15 * MIN)) falla(429, 'Demasiados intentos. Espera 15 minutos.');
    const usado = C.verificarTotp(u.totp.secreto, texto(cuerpo.codigo, 10).replace(/\s/g, ''));
    if (usado < 0) falla(400, 'El código no coincide. Revisa que la hora de tu celular sea automática.', { campo: 'codigo' });
    const respaldo = Array.from({ length: 8 }, () => C.base32(crypto.randomBytes(7)).slice(0, 10));
    u.totp = { secreto: u.totp.secreto, activo: true, ultimoPaso: usado, respaldo: respaldo.map(C.sha256) };
    cerrarSesionesDe(u.id, ses.hash);
    db.guardar();
    db.auditar({ evento: 'dos_pasos_activado', usuario: u.id, ip: ipCorta(req.ip) });
    return { ok: true, respaldo: respaldo.map((c) => c.slice(0, 5) + '-' + c.slice(5)) };
  });

  ruta('POST', '/api/dos-pasos/desactivar', { sesion: true }, async ({ req, ses, cuerpo }) => {
    if (!lim.permitir('clave:' + ses.u.id, 5, 15 * MIN)) falla(429, 'Demasiados intentos. Espera 15 minutos.');
    if (!(await comprobarClaveDe(ses.u, cuerpo.clave))) falla(401, 'La contraseña no es correcta.', { campo: 'clave' });
    ses.u.totp = null;
    db.guardar();
    db.auditar({ evento: 'dos_pasos_desactivado', usuario: ses.u.id, ip: ipCorta(req.ip) });
    return { ok: true };
  });

  ruta('GET', '/api/sesiones', { sesion: true }, ({ ses }) => ({
    sesiones: Object.entries(D.sesiones).filter(([, s]) => s.usuario === ses.u.id)
      .map(([h, s]) => ({ id: h.slice(0, 10), creada: s.creada, vista: s.vista, lugar: s.lugar || null, agente: s.agente, actual: h === ses.hash }))
      .sort((a, b) => b.vista - a.vista)
  }));

  ruta('POST', '/api/sesiones/cerrar', { sesion: true }, ({ ses, cuerpo }) => {
    const id = texto(cuerpo.id, 10);
    const h = id.length === 10 && Object.keys(D.sesiones).find((x) => x.startsWith(id) && D.sesiones[x].usuario === ses.u.id && x !== ses.hash);
    if (!h) falla(404, 'Esa sesión ya no está abierta.');
    delete D.sesiones[h];
    db.guardar();
    return { ok: true };
  });

  ruta('POST', '/api/sesiones/cerrar-otras', { sesion: true }, ({ ses }) => {
    cerrarSesionesDe(ses.u.id, ses.hash);
    db.guardar();
    return { ok: true };
  });

  ruta('POST', '/api/cuenta/borrar', { sesion: true }, async ({ req, res, ses, cuerpo }) => {
    if (!lim.permitir('clave:' + ses.u.id, 5, 15 * MIN)) falla(429, 'Demasiados intentos. Espera 15 minutos.');
    if (!(await comprobarClaveDe(ses.u, cuerpo.clave))) falla(401, 'La contraseña no es correcta.', { campo: 'clave' });
    if (ses.u.rol === 'admin') falla(403, 'La cuenta de administrador no se borra desde la página.');
    if (ses.u.rol === 'equipo') falla(403, 'Primero pide que te quiten del equipo.');
    for (const p of Object.values(D.pedidos)) if (p.usuario === ses.u.id) { pagos.olvidar(p); cotizaciones.olvidar(p); p.usuario = null; if (/@easyprint\.test$/.test(ses.u.correo)) p.prueba = true; } // el pedido se conserva para la contabilidad, sin datos tuyos
    cerrarSesionesDe(ses.u.id);
    D.avisos = D.avisos.filter((a) => a.usuario !== ses.u.id);
    delete D.usuarios[ses.u.id];
    db.guardar();
    db.auditar({ evento: 'cuenta_borrada', usuario: ses.u.id, ip: ipCorta(req.ip) });
    borrarCookie(res);
    return { ok: true };
  });

  const pagos = pagosDe({ ruta, D, db, lim, falla, texto, sinControl, archivos, Bytes, confirmarDueno, vivos, normalizar: Codigo.normalizar, diaDe, ipCorta });
  const cotizaciones = cotizacionesDe({ ruta, D, db, lim, falla, texto, sinControl, archivos, Bytes, Seguridad, Codigo, nuevoPedido, pedidosDe, maxPedidos: MAX_PEDIDOS_CLIENTE, ipCorta });

  // ---------- Pedidos del cliente ----------
  ruta('GET', '/api/mis-pedidos', { sesion: true }, ({ ses }) => ({
    pedidos: pedidosDe(ses.u.id).sort((a, b) => String(b.creado).localeCompare(a.creado)).map((p) => vistaPedido(p))
  }));

  ruta('POST', '/api/pedidos/vincular', { sesion: true }, ({ req, ses, cuerpo }) => {
    if (!lim.permitir('vincular:' + ses.u.id, 20, 60 * MIN)) falla(429, 'Demasiados intentos. Espera una hora.');
    const codigo = Codigo.normalizar(cuerpo.codigo);
    if (!codigo) falla(400, 'El código debe verse así: EP-XXXXX-XXXXX.', { campo: 'codigo' });
    const p = D.pedidos[codigo];
    if (p && (p.eliminado || (p.usuario && p.usuario !== ses.u.id))) falla(404, 'No pudimos agregar ese código. Escríbenos si es tuyo.', { campo: 'codigo' });
    if (!p && pedidosDe(ses.u.id).length >= MAX_PEDIDOS_CLIENTE) falla(400, 'Llegaste al máximo de pedidos guardados.');
    const pedido = p || nuevoPedido(codigo, ses.u.id, cuerpo.desdeCotizador ? 'cotizador' : 'cliente', cuerpo.resumen);
    pedido.usuario = ses.u.id;
    db.guardar();
    db.auditar({ evento: 'pedido_vinculado', usuario: ses.u.id, pedido: codigo, ip: ipCorta(req.ip) });
    return { ok: true, pedido: vistaPedido(pedido) };
  });

  // Consulta pública con el código (en vivo). Va por POST para que el código no quede en los registros
  ruta('POST', '/api/pedido', { sinFicha: true }, ({ req, cuerpo }) => {
    if (!lim.permitir('consulta:' + req.ip, 30, 10 * MIN)) falla(429, 'Demasiadas consultas. Espera unos minutos.');
    const codigo = Codigo.normalizar(cuerpo.codigo);
    const p = codigo && D.pedidos[codigo];
    if (!p || p.eliminado) falla(404, 'No encontramos ese código.', p ? { sinArchivo: true } : undefined);
    const v = vistaPedido(p);
    delete v.resumen; delete v.pago;
    return { pedido: v };
  });

  // Estadísticas propias (sinFicha: no cambia nada de la cuenta, así que no necesita la ficha anti-CSRF)
  ruta('POST', '/api/visita', { sinFicha: true }, ({ req, ses, cuerpo }) => {
    if (ses && esPersonal(ses.u)) return { ok: true }; // las visitas del equipo no cuentan
    if (!lim.permitir('visita:' + req.ip, 60, 10 * MIN)) return { ok: true };
    stats.registrar({ pagina: cuerpo.pagina, evento: cuerpo.evento, referente: texto(cuerpo.referente, 300), ip: req.ip,
      ua: req.headers['user-agent'], pais: req.headers['cf-ipcountry'], ciudad: cabecera(req.headers['cf-ipcity']), host: req.headers.host });
    return { ok: true };
  });

  // ---------- Administración (rol admin + verificación en dos pasos obligatoria) ----------
  ruta('GET', '/api/admin/resumen', { personal: true }, () => {
    const pedidos = vivos();
    const porEstado = Object.fromEntries(ESTADOS.map((e) => [e, pedidos.filter((p) => p.estado === e).length]));
    return { usuarios: Object.values(D.usuarios).filter((u) => u.rol === 'cliente').length, pedidos: pedidos.length, porEstado,
      sesiones: Object.keys(D.sesiones).length, auditoria: db.verificarAuditoria() };
  });

  ruta('GET', '/api/admin/pedidos', { personal: 'pedidos' }, () => ({
    pedidos: vivos().sort((a, b) => String(b.creado).localeCompare(a.creado)).map((p) => vistaPedido(p, true)),
    estados: ESTADOS, pagos: true, directo: true, eliminados: Object.values(D.pedidos).filter((p) => p.eliminado).length
  }));

  // Eliminar no borra: esconde el pedido y guarda quién, cuándo y por qué. Desde la página no hay forma de borrarlo del todo.
  ruta('GET', '/api/admin/eliminados', { personal: 'eliminar' }, () => ({
    pedidos: Object.values(D.pedidos).filter((p) => p.eliminado).sort((a, b) => String(b.eliminado.fecha).localeCompare(a.eliminado.fecha))
      .map((p) => ({ ...vistaPedido(p, true), eliminado: { fecha: p.eliminado.fecha, motivo: p.eliminado.motivo, por: (D.usuarios[p.eliminado.por] || {}).nombre || 'Administrador' } }))
  }));

  ruta('POST', '/api/admin/pedido/eliminar', { personal: 'eliminar' }, ({ req, ses, cuerpo }) => {
    const p = D.pedidos[Codigo.normalizar(cuerpo.codigo) || ''];
    if (!p || p.eliminado) falla(404, 'Ese pedido ya no está en la lista.');
    const motivo = texto(cuerpo.motivo, 120);
    if (motivo.length < 3 || !sinControl(motivo)) falla(400, 'Escribe por qué lo eliminas.', { campo: 'motivo' });
    p.eliminado = { fecha: new Date().toISOString(), por: ses.u.id, motivo };
    db.guardar();
    db.auditar({ evento: 'admin_pedido_eliminado', usuario: ses.u.id, pedido: p.codigo, estado: p.estado, ip: ipCorta(req.ip) });
    return { ok: true };
  });

  ruta('POST', '/api/admin/pedido/restaurar', { personal: 'eliminar' }, ({ req, ses, cuerpo }) => {
    const p = D.pedidos[Codigo.normalizar(cuerpo.codigo) || ''];
    if (!p || !p.eliminado) falla(404, 'Ese pedido no está eliminado.');
    delete p.eliminado;
    db.guardar();
    db.auditar({ evento: 'admin_pedido_restaurado', usuario: ses.u.id, pedido: p.codigo, estado: p.estado, ip: ipCorta(req.ip) });
    return { ok: true, pedido: vistaPedido(p, true) };
  });

  ruta('GET', '/api/admin/ajustes', { admin: true }, () => ({
    ajustes: ajustes(), limites: Object.fromEntries(Object.entries(AJUSTES).map(([k, [, min, max]]) => [k, { min, max }])),
    correo: false, // cambia cuando se conecte el envío de correos
    avisos: D.avisos.slice().reverse().slice(0, 20).map((a) => ({ fecha: a.fecha, fallos: a.fallos, enviado: a.enviado, lugar: a.lugar, correo: (D.usuarios[a.usuario] || {}).correo || 'cuenta borrada' }))
  }));

  ruta('POST', '/api/admin/ajustes', { admin: true }, ({ req, ses, cuerpo }) => {
    const nuevos = {};
    for (const [k, [, min, max]] of Object.entries(AJUSTES)) {
      if (!Number.isInteger(cuerpo[k]) || cuerpo[k] < min || cuerpo[k] > max) falla(400, 'Elige un número entre ' + min + ' y ' + max + '.', { campo: k });
      nuevos[k] = cuerpo[k];
    }
    if (nuevos.avisarDesde > nuevos.intentos) falla(400, 'El aviso debe llegar antes del bloqueo.', { campo: 'avisarDesde' });
    const antes = ajustes();
    D.ajustes = nuevos;
    db.guardar();
    db.auditar({ evento: 'admin_ajustes', usuario: ses.u.id, antes, ahora: nuevos, ip: ipCorta(req.ip) });
    return { ok: true, ajustes: ajustes() };
  });

  ruta('POST', '/api/admin/pedido', { personal: 'pedidos' }, ({ req, ses, cuerpo }) => {
    const codigo = Codigo.normalizar(cuerpo.codigo);
    if (!codigo) falla(400, 'Código inválido.', { campo: 'codigo' });
    let p = D.pedidos[codigo];
    if (p && p.eliminado) falla(409, 'Ese pedido está eliminado. Restáuralo desde Eliminados.', { campo: 'codigo' });
    if (!p) p = nuevoPedido(codigo, null, 'admin', cuerpo.resumen);
    if (cuerpo.estado !== undefined) {
      if (!ESTADOS.includes(cuerpo.estado)) falla(400, 'Estado inválido.', { campo: 'estado' });
      if (cuerpo.estado !== p.estado) {
        // Sacarlo de la cotización es decir que ya pagó
        if (p.estado === 'recibido' && cuerpo.estado !== 'cancelado' && !puede(ses.u, 'pagos')) falla(403, 'Solo quien revisa los pagos puede confirmar este pedido.', { sinPermiso: true });
        p.estado = cuerpo.estado; pagos.seguirEstado(p, ses.u.id);
        p.historial.push({ estado: cuerpo.estado, fecha: diaDe(Date.now()) });
      }
    }
    for (const [campo, max] of [['guia', 40], ['transportadora', 40], ['nota', 300], ['resumen', 300]]) {
      if (cuerpo[campo] !== undefined) {
        const v = texto(cuerpo[campo], max);
        if (!sinControl(v)) falla(400, 'Hay caracteres no permitidos en ' + campo + '.', { campo });
        p[campo] = v;
      }
    }
    if (cuerpo.correoCliente) {
      const c = correoValido(cuerpo.correoCliente);
      const u = c && Object.values(D.usuarios).find((x) => x.correo === c);
      if (!u) falla(400, 'No hay ninguna cuenta con ese correo.', { campo: 'correoCliente' });
      p.usuario = u.id;
    }
    db.guardar();
    db.auditar({ evento: 'admin_pedido', usuario: ses.u.id, pedido: codigo, estado: p.estado, ip: ipCorta(req.ip) });
    return { ok: true, pedido: vistaPedido(p, true) };
  });

  ruta('GET', '/api/admin/usuarios', { personal: 'clientes' }, () => ({
    usuarios: Object.values(D.usuarios).map((u) => ({ id: u.id, nombre: u.nombre, correo: u.correo, rol: u.rol,
      creado: u.creado, ultimoAcceso: u.ultimoAcceso || null, dosPasos: !!(u.totp && u.totp.activo),
      bloqueado: !!u.bloqueado, fallos: u.fallos || 0, pedidos: pedidosDe(u.id).length }))
      .sort((a, b) => String(b.creado).localeCompare(a.creado))
  }));

  ruta('POST', '/api/admin/usuario/bloquear', { personal: 'claves' }, ({ req, ses, cuerpo }) => {
    const u = D.usuarios[texto(cuerpo.id, 40)];
    if (!u) falla(404, 'No existe ese usuario.');
    if (u.id === ses.u.id) falla(400, 'No te puedes bloquear a ti mismo.');
    if (u.rol !== 'cliente' && ses.u.rol !== 'admin') falla(403, 'Solo el dueño puede hacer eso con alguien del equipo.');
    u.bloqueado = cuerpo.bloqueado === true;
    if (u.bloqueado) cerrarSesionesDe(u.id);
    db.guardar();
    db.auditar({ evento: u.bloqueado ? 'admin_bloqueo' : 'admin_desbloqueo', usuario: ses.u.id, objetivo: u.id, ip: ipCorta(req.ip) });
    return { ok: true };
  });

  ruta('POST', '/api/admin/usuario/restablecer', { personal: 'claves' }, ({ req, ses, cuerpo }) => {
    const u = D.usuarios[texto(cuerpo.id, 40)];
    if (!u) falla(404, 'No existe ese usuario.');
    if (u.rol === 'admin') falla(400, 'La clave de un administrador se cambia desde la Raspberry.');
    if (u.rol === 'equipo' && ses.u.rol !== 'admin') falla(403, 'Solo el dueño puede hacer eso con alguien del equipo.');
    for (const [h, r] of Object.entries(D.restablecer)) if (r.usuario === u.id) delete D.restablecer[h];
    const codigo = C.base32(crypto.randomBytes(8)).slice(0, 12);
    D.restablecer[C.sha256(codigo)] = { usuario: u.id, expira: Date.now() + 30 * MIN };
    db.guardar();
    db.auditar({ evento: 'admin_restablecer', usuario: ses.u.id, objetivo: u.id, ip: ipCorta(req.ip) });
    return { ok: true, codigo: codigo.match(/.{4}/g).join('-'), minutos: 30 };
  });

  ruta('GET', '/api/admin/estadisticas', { personal: 'visitas' }, ({ url }) => {
    const r = stats.resumen(Number(url.searchParams.get('dias')));
    const desde = r.serie[0].dia;
    r.cuentasNuevas = Object.values(D.usuarios).filter((u) => u.rol === 'cliente' && diaDe(Date.parse(u.creado)) >= desde).length;
    return r;
  });

  ruta('GET', '/api/admin/servidor', { personal: 'servidor' }, () => ({ ...sistema.info(), clientes: Object.keys(D.usuarios).length, pedidos: vivos().length }));

  ruta('GET', '/api/admin/auditoria', { personal: 'actividad' }, () => {
    const nombres = Object.fromEntries(Object.values(D.usuarios).map((u) => [u.id, u.correo]));
    return { integridad: db.verificarAuditoria(),
      eventos: db.ultimosEventos(200).map((e) => ({ ...e, quien: nombres[e.usuario] || (e.usuario ? 'cuenta borrada' : '—'), aQuien: e.objetivo ? nombres[e.objetivo] || 'cuenta borrada' : undefined })) };
  });

  // ---------- Equipo (solo el dueño) ----------
  const equipo = () => Object.values(D.usuarios).filter((u) => u.rol === 'equipo');
  const duenos = () => Object.values(D.usuarios).filter((u) => u.rol === 'admin');
  function permisosDe(v) {
    if (!Array.isArray(v) || v.some((p) => !PERMISOS.includes(p))) falla(400, 'Permiso desconocido.');
    const p = new Set(v);
    if (p.has('cobro')) p.add('pagos');
    if (p.has('eliminar') || p.has('pagos')) p.add('pedidos'); // sin ver la lista no se puede eliminar de ella
    if (p.has('claves')) p.add('clientes');
    return PERMISOS.filter((x) => p.has(x));
  }
  // Dar poder sobre los datos pide otra vez la contraseña: una sesión olvidada abierta no alcanza
  async function confirmarDueno(ses, clave) {
    if (!lim.permitir('clave:' + ses.u.id, 10, 15 * MIN)) falla(429, 'Demasiados intentos. Espera 15 minutos.');
    if (!(await comprobarClaveDe(ses.u, clave))) falla(401, 'Tu contraseña no es correcta.', { campo: 'clave' });
  }

  // El cargo es solo el nombre del puesto: no da ni quita permisos
  const cargoDe = (u) => u.cargo || (u.rol === 'admin' ? 'CEO' : '');
  function cargoValido(v) {
    const c = texto(v, 40).trim().replace(/ {2,}/g, ' ');
    if (!sinControl(c)) falla(400, 'El cargo tiene caracteres no permitidos.', { campo: 'cargo' });
    return c;
  }

  ruta('GET', '/api/admin/equipo', { admin: true }, ({ ses }) => ({
    permisos: PERMISOS, dueno: { id: ses.u.id, nombre: ses.u.nombre, correo: ses.u.correo, cargo: cargoDe(ses.u) },
    equipo: equipo().sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')).map((u) => ({ id: u.id, nombre: u.nombre, correo: u.correo, cargo: cargoDe(u), permisos: u.permisos || [],
      dosPasos: !!(u.totp && u.totp.activo), sinDosPasos: u.sinDosPasos === true, bloqueado: !!u.bloqueado, ultimoAcceso: u.ultimoAcceso || null, desde: u.equipoDesde,
      conectado: Object.values(D.sesiones).some((s) => s.usuario === u.id && Date.now() - s.vista < 2 * MIN) }))
  }));

  ruta('POST', '/api/admin/equipo/guardar', { admin: true }, async ({ req, ses, cuerpo }) => {
    const permisos = permisosDe(cuerpo.permisos), cargo = cuerpo.cargo === undefined ? null : cargoValido(cuerpo.cargo);
    const correo = correoValido(cuerpo.correo);
    await confirmarDueno(ses, cuerpo.clave);
    const u = correo && Object.values(D.usuarios).find((x) => x.correo === correo);
    if (!u) falla(404, 'No hay ninguna cuenta con ese correo. Pídele que la cree primero en la página.', { campo: 'correo' });
    if (u.rol === 'admin') falla(400, 'Esa es la cuenta del dueño.', { campo: 'correo' });
    if (u.bloqueado) falla(400, 'Esa cuenta está bloqueada. Desbloquéala primero.', { campo: 'correo' });
    const nuevo = u.rol !== 'equipo';
    if (nuevo && equipo().length >= MAX_EQUIPO) falla(400, 'El equipo puede tener hasta ' + MAX_EQUIPO + ' personas.');
    const antes = nuevo ? null : u.permisos || [];
    Object.assign(u, { rol: 'equipo', permisos });
    if (cargo !== null) u.cargo = cargo;
    if (cuerpo.sinDosPasos === true) u.sinDosPasos = true; else delete u.sinDosPasos;
    if (nuevo) { u.equipoDesde = new Date().toISOString(); u.leidos = { todos: mensajes.lista.length }; }
    db.guardar();
    db.auditar({ evento: nuevo ? 'equipo_agregado' : 'equipo_permisos', usuario: ses.u.id, objetivo: u.id, antes, ahora: permisos, sinDosPasos: u.sinDosPasos === true, ip: ipCorta(req.ip) });
    return { ok: true, nuevo };
  });

  ruta('POST', '/api/admin/equipo/cargo', { admin: true }, ({ req, ses, cuerpo }) => {
    const u = D.usuarios[texto(cuerpo.id, 40)], cargo = cargoValido(cuerpo.cargo);
    if (!esPersonal(u)) falla(404, 'Esa persona ya no está en el equipo.');
    if (cargo !== (u.cargo || '')) {
      u.cargo = cargo; db.guardar();
      db.auditar({ evento: 'equipo_cargo', usuario: ses.u.id, objetivo: u.id, ip: ipCorta(req.ip) });
    }
    return { ok: true, cargo: cargoDe(u) };
  });

  ruta('POST', '/api/admin/equipo/quitar', { admin: true }, ({ req, ses, cuerpo }) => {
    const u = D.usuarios[texto(cuerpo.id, 40)];
    if (!u || u.rol !== 'equipo') falla(404, 'Esa persona ya no está en el equipo.');
    u.rol = 'cliente';
    delete u.permisos; delete u.sinDosPasos; delete u.cargo; delete u.foto; delete u.equipoDesde; delete u.leidos;
    cerrarSesionesDe(u.id); // pierde el acceso en este mismo instante
    db.guardar();
    db.auditar({ evento: 'equipo_quitado', usuario: ses.u.id, objetivo: u.id, ip: ipCorta(req.ip) });
    return { ok: true };
  });

  // También lo abren los clientes, para pagar. Adentro, cada ruta revisa sus propios permisos.
  ruta('POST', '/api/sobre/abrir', { sesion: true }, ({ ses, cuerpo }) => {
    if (!lim.permitir('sobre:' + ses.u.id, esPersonal(ses.u) ? 40 : 15, 10 * MIN)) falla(429, 'Vas muy rápido. Espera unos minutos.');
    return sobres.abrir(cuerpo.pub, ses.s.csrf) || falla(400, 'No se pudo cerrar la conexión.');
  });

  // ---------- Mensajes internos ----------
  // Canales: 'todos', el id de un trabajador (él y el dueño) o 'par:a:b' (dos trabajadores entre sí).
  // Cada trabajador entra solo a los suyos. El dueño puede leerlos todos, y el chat lo avisa, pero en los de dos trabajadores no escribe.
  const parDe = (a, b) => 'par:' + [a, b].sort().join(':');
  const losDos = (canal) => (canal.startsWith('par:') ? canal.slice(4).split(':') : []);
  const hablado = (canal) => mensajes.lista.some((m) => m.canal === canal);
  function canalDe(u, con) {
    if (con === 'todos') return 'todos';
    con = texto(con, 90);
    if (u.rol !== 'admin') {
      const par = losDos(con);
      if (par.includes(u.id)) con = par.find((x) => x !== u.id);
      const t = D.usuarios[con];
      if (con === 'dueno' || con === u.id || (t && t.rol === 'admin')) return u.id;
      if (!con || !((t && t.rol === 'equipo') || hablado(parDe(u.id, con)))) falla(404, 'Esa persona ya no está en el equipo.');
      return parDe(u.id, con);
    }
    if (losDos(con).length) return hablado(con) ? con : falla(404, 'Esa conversación no existe.');
    const t = D.usuarios[con];
    if (!t || (t.rol !== 'equipo' && !mensajes.lista.some((m) => m.canal === t.id))) falla(404, 'Esa persona ya no está en el equipo.');
    return t.id;
  }
  ruta('GET', '/api/equipo/buzon', { personal: true, sobre: true }, ({ ses }) => {
    const u = ses.u, leidos = u.leidos || {};
    const fila = (id, nombre, canal, extra) => ({ id, nombre, ...mensajes.resumen(canal, u.id, leidos[canal] || 0), ...extra });
    const lista = [fila('todos', 'Todo el equipo', 'todos')];
    if (u.rol === 'admin') {
      const ids = new Set(equipo().map((x) => x.id)), nombreDe = (id) => (D.usuarios[id] || { nombre: 'Cuenta borrada' }).nombre;
      for (const m of mensajes.lista) if (m.canal !== 'todos') ids.add(m.canal); // también lo hablado con quien ya salió
      for (const id of ids) {
        const par = losDos(id);
        if (par.length) { lista.push(fila(id, par.map((x) => nombreDe(x).split(' ')[0]).join(' y '), id, { ajena: true, personas: par.map((x) => ({ id: x, nombre: nombreDe(x) })), nuevos: 0 })); continue; }
        const x = D.usuarios[id], ex = !x || x.rol !== 'equipo'; lista.push(fila(id, x ? x.nombre : 'Cuenta borrada', id, { salio: ex })); }
    } else {
      lista.push(fila('dueno', (duenos()[0] || { nombre: 'Administración' }).nombre, u.id, { cara: (duenos()[0] || {}).id }));
      const ids = new Set(equipo().map((x) => x.id));
      for (const m of mensajes.lista) { const par = losDos(m.canal); if (par.includes(u.id)) par.forEach((x) => ids.add(x)); }
      ids.delete(u.id);
      for (const id of ids) { const x = D.usuarios[id]; lista.push(fila(id, x ? x.nombre : 'Cuenta borrada', parDe(u.id, id), { salio: !x || x.rol !== 'equipo' })); }
    }
    return { conversaciones: lista, integro: mensajes.integro, yo: u.id, gente: Object.fromEntries([...duenos(), ...equipo()].map((x) => [x.id, { nombre: x.nombre, cargo: cargoDe(x), foto: x.foto ? C.sha256(x.foto).slice(0, 8) : '' }])), archivos: { usado: archivos.usado(), cupo: archivos.cupo(), max: MAX, parte: PARTE } };
  });
  ruta('GET', '/api/equipo/mensajes', { personal: true, sobre: true }, ({ ses, url }) => {
    const antes = Number(url.searchParams.get('antes'));
    const r = mensajes.leer(canalDe(ses.u, url.searchParams.get('con')), Number.isInteger(antes) && antes > 0 ? antes : Infinity);
    return { hayMas: r.hayMas, mensajes: r.mensajes.map((m) => ({ n: m.n, de: m.autor, nombre: m.nombre, texto: m.texto, fecha: m.fecha, mio: m.autor === ses.u.id,
      archivo: m.archivo && { ...m.archivo, borrado: !archivos.existe(m.archivo.id) || undefined } })) };
  });
  ruta('POST', '/api/equipo/mensaje', { personal: true, sobre: true }, ({ ses, cuerpo }) => {
    if (!lim.permitir('mensaje:' + ses.u.id, 30, MIN)) falla(429, 'Vas muy rápido. Espera un minuto.');
    const canal = canalVivo(ses.u, cuerpo.con), t = limpio(cuerpo.texto);
    if (!t) falla(400, 'Escribe el mensaje.');
    return publicar(ses.u, canal, t);
  });
  function canalVivo(u, con) {
    const canal = canalDe(u, con);
    const par = losDos(canal), otro = par.length ? par.find((x) => x !== u.id) : u.rol === 'admin' && canal !== 'todos' ? canal : null;
    if (par.length && !par.includes(u.id)) falla(403, 'Esa conversación es de dos trabajadores. Solo puedes leerla.');
    if (otro && (D.usuarios[otro] || {}).rol !== 'equipo') falla(400, 'Esa persona ya no está en el equipo.');
    return canal;
  }
  const limpio = (v) => texto(v, 2000).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\n{3,}/g, '\n\n').trim();
  function publicar(u, canal, t, archivo) {
    const m = mensajes.agregar(canal, u, t, archivo);
    u.leidos = { ...u.leidos, [canal]: m.n };
    db.guardar();
    return { ok: true, n: m.n };
  }

  // Foto de perfil: el navegador la reduce a 96 puntos antes de enviarla
  ruta('POST', '/api/equipo/foto', { personal: true, sobre: true }, ({ ses, cuerpo }) => {
    if (!lim.permitir('foto:' + ses.u.id, 10, 10 * MIN)) falla(429, 'Espera unos minutos para cambiarla otra vez.');
    if (cuerpo.foto === '') delete ses.u.foto;
    else {
      const b = typeof cuerpo.foto === 'string' && /^[A-Za-z0-9+/]{100,7500}={0,2}$/.test(cuerpo.foto) ? Buffer.from(cuerpo.foto, 'base64') : null;
      if (!b || imagen(b) !== 'image/jpeg') falla(400, 'No pude leer esa foto. Prueba con otra.');
      ses.u.foto = b.toString('base64');
    }
    db.guardar(); return { ok: true };
  });
  ruta('GET', '/api/equipo/foto', { personal: true, sobre: true }, ({ url }) => {
    const u = D.usuarios[texto(url.searchParams.get('id'), 40)];
    if (!esPersonal(u) || !u.foto) falla(404, 'Sin foto.');
    return new Bytes(Buffer.from(u.foto, 'base64'));
  });

  // Fotos y archivos: se anuncian, llegan por partes y al completarse aparecen en la conversación
  const subidaDe = (ses, id) => { const s = archivos.subidas.get(texto(id, 40)); if (!s || s.usuario !== ses.u.id) falla(404, 'La subida se interrumpió. Envíalo otra vez.'); return s; };
  ruta('POST', '/api/equipo/archivo/iniciar', { personal: true, sobre: true }, ({ ses, cuerpo }) => {
    if (!lim.permitir('archivo:' + ses.u.id, 60, 10 * MIN)) falla(429, 'Son muchos archivos seguidos. Espera unos minutos.');
    const canal = canalVivo(ses.u, cuerpo.con), nombre = Archivos.nombre(cuerpo.nombre), tam = cuerpo.tam;
    if (!nombre) falla(400, 'Ese archivo no tiene un nombre válido.');
    if (!Number.isSafeInteger(tam) || tam < 1) falla(400, 'Ese archivo está vacío.');
    if (tam > MAX) falla(413, 'El máximo por archivo es ' + MAX / 1048576 + ' MB.');
    if (PROGRAMAS.test(nombre)) falla(400, 'Por seguridad no se envían programas ni páginas web.');
    if (tam > archivos.cupo()) falla(507, 'No queda espacio en la Raspberry para ese archivo.');
    if ([...archivos.subidas.values()].filter((s) => s.usuario === ses.u.id).length >= 3) falla(429, 'Espera a que terminen las otras subidas.');
    return { id: archivos.iniciar({ usuario: ses.u.id, canal, nombre, tam, texto: limpio(cuerpo.texto) }).id, parte: PARTE };
  });
  ruta('POST', '/api/equipo/archivo/parte', { personal: true, binario: true, sobre: true }, ({ ses, url, cuerpo }) => {
    const s = subidaDe(ses, url.searchParams.get('id')), n = Number(url.searchParams.get('n'));
    if (n === s.n - 1) return { ok: true, sigue: s.n }; // ya había llegado: se perdió la respuesta, no la parte
    if (n !== s.n) falla(409, 'Las partes llegaron en desorden. Envíalo otra vez.');
    if (cuerpo.length !== archivos.largo(s, n)) falla(400, 'La parte llegó incompleta.', { reintentar: true });
    archivos.parte(s, n, cuerpo);
    if (s.n < s.partes) return { ok: true, sigue: s.n };
    try { canalVivo(ses.u, s.canal === ses.u.id ? 'dueno' : s.canal); } catch (e) { archivos.cancelar(s); throw e; }
    const a = archivos.terminar(s);
    return { ...publicar(ses.u, s.canal, s.texto, a), listo: true };
  });
  ruta('POST', '/api/equipo/archivo/cancelar', { personal: true, sobre: true }, ({ ses, cuerpo }) => { archivos.cancelar(subidaDe(ses, cuerpo.id)); return { ok: true }; });
  ruta('GET', '/api/equipo/archivo', { personal: true, sobre: true }, ({ ses, url }) => {
    const m = mensajes.conArchivo(texto(url.searchParams.get('id'), 40)), a = m && m.archivo;
    if (!a || (m.canal !== 'todos' && ses.u.rol !== 'admin' && m.canal !== ses.u.id && !losDos(m.canal).includes(ses.u.id)) || !archivos.existe(a.id)) falla(404, 'Ese archivo ya no está.');
    const n = Number(url.searchParams.get('n'));
    if (!Number.isInteger(n) || n < 0 || n >= Math.ceil(a.tam / PARTE)) falla(400, 'Esa parte no existe.');
    try { return new Bytes(archivos.leer(a, n)); } catch (e) { console.error('Archivo dañado:', e.message); return falla(500, 'Ese archivo está dañado.'); }
  });
  // Solo el dueño, para liberar espacio. El mensaje se queda y dice que el archivo se eliminó.
  ruta('POST', '/api/equipo/archivo/borrar', { admin: true, sobre: true }, ({ req, ses, cuerpo }) => {
    const m = mensajes.conArchivo(texto(cuerpo.id, 40));
    if (!m || !archivos.existe(m.archivo.id)) falla(404, 'Ese archivo ya no está.');
    archivos.borrar(m.archivo.id);
    db.auditar({ evento: 'equipo_archivo_borrado', usuario: ses.u.id, objetivo: m.autor, ip: ipCorta(req.ip) });
    return { ok: true };
  });
  ruta('POST', '/api/equipo/leido', { personal: true, sobre: true }, ({ ses, cuerpo }) => {
    const canal = canalDe(ses.u, cuerpo.con), n = Number.isInteger(cuerpo.n) ? Math.min(cuerpo.n, mensajes.lista.length) : 0;
    if (n > ((ses.u.leidos || {})[canal] || 0)) { ses.u.leidos = { ...ses.u.leidos, [canal]: n }; db.guardar(); }
    return { ok: true };
  });

  // Restablecer la contraseña con el código que te dio EasyPrint (por WhatsApp o Instagram)
  ruta('POST', '/api/restablecer', {}, async ({ req, cuerpo }) => {
    if (!lim.permitir('restablecer:' + req.ip, 8, 30 * MIN)) falla(429, 'Demasiados intentos. Espera 30 minutos.');
    const correo = correoValido(cuerpo.correo);
    const codigo = texto(cuerpo.codigo, 20).toUpperCase().replace(/[^A-Z2-7]/g, '');
    const r = D.restablecer[C.sha256(codigo)];
    const u = r && r.expira > Date.now() && D.usuarios[r.usuario];
    if (!u || u.correo !== correo) falla(400, 'El código o el correo no coinciden, o el código venció.');
    const p = problemaClave(cuerpo.nueva, correo);
    if (p) falla(400, p, { campo: 'nueva' });
    u.hash = await C.hashClave(cuerpo.nueva, pimienta);
    u.fallos = 0;
    delete D.restablecer[C.sha256(codigo)];
    cerrarSesionesDe(u.id);
    db.guardar();
    db.auditar({ evento: 'clave_restablecida', usuario: u.id, ip: ipCorta(req.ip) });
    return { ok: true };
  });

  // ---------------- Atención de cada petición ----------------
  function enviar(res, codigo, obj) {
    const cuerpo = JSON.stringify(obj);
    res.writeHead(codigo, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Length': Buffer.byteLength(cuerpo)
    });
    res.end(cuerpo);
  }

  function leerCuerpo(req) {
    return new Promise((ok, mal) => {
      let tam = 0, grande = false; const partes = [];
      req.on('data', (c) => {
        tam += c.length;
        if (tam > MAX_CUERPO) { if (!grande) { grande = true; mal(new ErrorApi(413, 'Petición demasiado grande.')); } }
        else partes.push(c);
      });
      req.on('end', () => {
        if (grande) return;
        try {
          const v = JSON.parse(Buffer.concat(partes).toString('utf8') || '{}',
            sinTrampa);
          if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error();
          ok(v);
        } catch { mal(new ErrorApi(400, 'Datos mal formados.')); }
      });
      req.on('error', () => mal(new ErrorApi(400, 'Conexión interrumpida.')));
    });
  }

  function leerBytes(req, max) {
    return new Promise((ok, mal) => {
      const largo = Number(req.headers['content-length']);
      if (!Number.isSafeInteger(largo) || largo < 1 || largo > max) return mal(new ErrorApi(413, 'Petición demasiado grande.'));
      const b = Buffer.allocUnsafe(largo); let n = 0;
      req.on('data', (c) => { if (n + c.length <= largo) c.copy(b, n); n += c.length; });
      req.on('close', () => (n === largo ? ok(b) : mal(new ErrorApi(400, 'Conexión interrumpida.'))));
      req.on('end', () => { if (n === largo) ok(b); });
    });
  }
  const sinTrampa = (k, val) => (k === '__proto__' || k === 'constructor' || k === 'prototype' ? undefined : val);

  // Bloquea peticiones que vengan de otras páginas (CSRF): el navegador no deja que otro sitio
  // envíe JSON con cabeceras propias sin pedir permiso, y este servidor nunca da ese permiso.
  function origenConfiable(req, tipo = /^application\/json\b/i) {
    if (req.headers['x-ep3d'] !== '1') return false;
    if (!tipo.test(String(req.headers['content-type'] || ''))) return false;
    const sitio = req.headers['sec-fetch-site'];
    if (sitio && sitio !== 'same-origin') return false;
    const origen = req.headers.origin;
    if (origen) {
      let o; try { o = new URL(origen); } catch { return false; }
      if (o.host !== req.headers.host) return false;
    }
    return true;
  }

  const servidor = http.createServer(async (req, res) => {
    // La IP real la pone nginx (que la recibe de Cloudflare). Solo se acepta si la conexión viene de la propia Pi.
    const local = /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress);
    req.ip = local && req.headers['x-real-ip'] ? String(req.headers['x-real-ip']).slice(0, 45) : req.socket.remoteAddress;
    let url;
    try { url = new URL(req.url, 'http://local'); } catch { return enviar(res, 400, { error: 'Ruta inválida.' }); }
    const esSobre = req.method === 'POST' && url.pathname === '/api/sobre';
    const r = rutas[req.method + ' ' + url.pathname];
    try {
      if (!r && !esSobre) falla(req.method === 'GET' || req.method === 'POST' ? 404 : 405, 'No existe.');
      if (!lim.permitir((esSobre ? 'sobres:' : 'api:') + req.ip, esSobre ? 500 : 120, MIN)) falla(429, 'Vas muy rápido. Espera un minuto.');
      let cuerpo = {};
      if (req.method === 'POST') {
        if (!origenConfiable(req, esSobre || r.crudo ? /^application\/octet-stream$/i : undefined)) falla(403, 'Petición rechazada por seguridad.');
        if (!esSobre) cuerpo = r.crudo ? await leerBytes(req, r.antes({ url })) : await leerCuerpo(req);
      }
      const ses = sesionDe(req);
      if (esSobre) return await abrirSobre(req, res, url, ses);
      if (r.sobre) falla(426, 'Actualiza la página para ver los mensajes.', { necesitaSobre: true }); // nunca van abiertos por Cloudflare
      enviar(res, 200, await atender(r, { req, res, url, cuerpo, ses }, req.method));
    } catch (e) {
      if (e instanceof ErrorApi) {
        if (e.codigo === 413 || !req.complete) { res.setHeader('Connection', 'close'); req.resume(); }
        return enviar(res, e.codigo, { error: e.message, ...(e.extra || {}) });
      }
      console.error(e);
      enviar(res, 500, { error: 'Error interno. Intenta de nuevo.' });
    }
  });

  function fichaValida(req, ses) { if (!C.iguales(req.headers['x-ep3d-csrf'] || '', ses.s.csrf)) falla(403, 'Petición rechazada por seguridad. Recarga la página.'); }
  function atender(r, p, metodo) {
    const { ses, req } = p;
    if ((r.sesion || r.admin || r.personal) && !ses) falla(401, 'Tu sesión terminó. Vuelve a entrar.', { sinSesion: true });
    if (ses && !r.sinFicha && metodo === 'POST') fichaValida(req, ses);
    if (r.admin || r.personal) {
      if (r.admin ? ses.u.rol !== 'admin' : !esPersonal(ses.u)) falla(403, 'No tienes permiso.');
      const pasos = !!(ses.u.totp && ses.u.totp.activo), libre = ses.u.rol === 'equipo' && ses.u.sinDosPasos === true;
      if (!pasos && libre && CON_DOS_PASOS.includes(r.personal) && puede(ses.u, r.personal)) falla(403, 'Para esto sí necesitas la verificación en dos pasos. Actívala en Mi cuenta, Seguridad.', { sinPermiso: true });
      if (!pasos && !libre) falla(403, 'Activa la verificación en dos pasos para usar el panel.', { necesitaDosPasos: true });
      if (typeof r.personal === 'string' && !puede(ses.u, r.personal)) falla(403, 'No tienes permiso para esto. Pídeselo al dueño.', { sinPermiso: true });
    }
    return r.fn(p);
  }

  // Lo de adentro del sobre es una petición normal: pasa por los mismos permisos y límites.
  // Afuera solo se ve que alguien con sesión mandó tantos bytes.
  async function abrirSobre(req, res, url, ses) {
    if (!ses) falla(401, 'Tu sesión terminó. Vuelve a entrar.', { sinSesion: true });
    fichaValida(req, ses);
    const id = texto(url.searchParams.get('c'), 40), n = Number(url.searchParams.get('n')), canal = sobres.canal(id, n, ses.s.csrf);
    if (!canal) falla(409, 'Vuelve a conectar.', { reabrir: true });
    const p = sobres.leer(id, canal, n, await leerBytes(req, PARTE + 4096));
    if (!p) falla(409, 'Vuelve a conectar.', { reabrir: true });
    let estado = 200, r = null, sale;
    try {
      const m = p.cabeza.m === 'POST' ? 'POST' : 'GET', u = new URL(String(p.cabeza.u), 'http://local');
      r = u.pathname.startsWith('/api/sobre') ? null : rutas[m + ' ' + u.pathname];
      if (!r) falla(404, 'No existe.');
      if (!r.binario && !lim.permitir('api:' + req.ip, 200, MIN)) falla(429, 'Vas muy rápido. Espera un minuto.');
      let cuerpo = p.cuerpo;
      if (!r.binario) {
        if (cuerpo.length > MAX_CUERPO) falla(413, 'Petición demasiado grande.');
        try { cuerpo = cuerpo.length ? JSON.parse(cuerpo.toString('utf8'), sinTrampa) : {}; } catch { cuerpo = null; }
        if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) falla(400, 'Datos mal formados.');
      }
      sale = await atender(r, { req, res, url: u, cuerpo, ses }, m);
    } catch (e) {
      if (!(e instanceof ErrorApi)) console.error(e);
      estado = e instanceof ErrorApi ? e.codigo : 500;
      sale = e instanceof ErrorApi ? { error: e.message, ...(e.extra || {}) } : { error: 'Error interno. Intenta de nuevo.' };
    }
    const bytes = sale instanceof Bytes, b = sobres.cerrar(id, canal, n, { s: estado, b: bytes || undefined }, bytes ? sale.datos : Buffer.from(JSON.stringify(sale)));
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': b.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'attachment' });
    res.end(b);
  }

  servidor.headersTimeout = 10000;
  servidor.requestTimeout = 120000; // una parte de 4 MB con internet lento; de los envíos lentos a propósito se encarga nginx
  servidor.keepAliveTimeout = 5000;
  servidor.db = db;
  servidor.stats = stats;
  return servidor;
}

module.exports = { crearServidor, problemaClave, correoValido, nombreValido };

if (require.main === module) {
  const puerto = Number(process.env.EP3D_PUERTO) || 8090;
  const s = crearServidor();
  s.listen(puerto, '127.0.0.1', () => console.log(`EasyPrint 3D cuentas escuchando en 127.0.0.1:${puerto}`));
  const cerrar = () => { try { s.db.guardar(); s.stats.guardar(); } finally { process.exit(0); } };
  process.on('SIGTERM', cerrar);
  process.on('SIGINT', cerrar);
}
