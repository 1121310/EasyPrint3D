// EasyPrint 3D — criptografía del servidor de cuentas. Solo usa el módulo crypto de Node (sin paquetes externos).
//
// Resistencia a computadores cuánticos:
//   - Contraseñas: scrypt (función de memoria dura) + "pimienta" secreta con HMAC-SHA-256.
//     El algoritmo de Grover solo reduce a la mitad la seguridad de estas funciones: siguen siendo seguras.
//   - Datos guardados: AES-256-GCM. Con Grover queda en ~128 bits efectivos, el nivel que NIST considera
//     seguro frente a computadores cuánticos (por eso se usa 256 y no 128).
//   - Fichas de sesión y códigos: 256 bits aleatorios; se guardan solo como SHA-256.
//   - El viaje por internet lo cifra Cloudflare con intercambio híbrido post-cuántico X25519 + ML-KEM-768.
'use strict';
const crypto = require('node:crypto');

const SCRYPT = {
  N: Number(process.env.EP3D_SCRYPT_N) || 2 ** 15, // 32 MB por cálculo
  r: 8,
  p: 1,
  largo: 32
};

// Máximo dos cálculos de scrypt a la vez: la Pi tiene 1 GB y nadie debe poder agotarla a punta de intentos.
let enCurso = 0;
const cola = [];
function turno() {
  return new Promise((ok) => {
    if (enCurso < 2) { enCurso++; ok(); } else cola.push(ok);
  });
}
function liberar() {
  const siguiente = cola.shift();
  if (siguiente) siguiente(); else enCurso--;
}

function scrypt(clave, sal, N, r, p, largo) {
  return new Promise((ok, mal) => {
    crypto.scrypt(clave, sal, largo, { N, r, p, maxmem: 256 * N * r }, (e, k) => (e ? mal(e) : ok(k)));
  });
}

function conPimienta(clave, pimienta) {
  return crypto.createHmac('sha256', pimienta).update(String(clave).normalize('NFC'), 'utf8').digest();
}

async function hashClave(clave, pimienta) {
  const sal = crypto.randomBytes(16);
  await turno();
  try {
    const h = await scrypt(conPimienta(clave, pimienta), sal, SCRYPT.N, SCRYPT.r, SCRYPT.p, SCRYPT.largo);
    return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, sal.toString('base64url'), h.toString('base64url')].join('$');
  } finally { liberar(); }
}

// Siempre tarda lo mismo, exista o no el usuario (para no revelar qué correos están registrados).
const HASH_FALSO = ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p,
  crypto.randomBytes(16).toString('base64url'), crypto.randomBytes(32).toString('base64url')].join('$');

async function verificarClave(clave, guardado, pimienta) {
  const partes = String(guardado || HASH_FALSO).split('$');
  if (partes.length !== 6 || partes[0] !== 'scrypt') return false;
  const [, N, r, p, sal, h] = partes;
  const esperado = Buffer.from(h, 'base64url');
  await turno();
  try {
    const calc = await scrypt(conPimienta(clave, pimienta), Buffer.from(sal, 'base64url'), +N, +r, +p, esperado.length);
    return guardado ? crypto.timingSafeEqual(calc, esperado) : false;
  } finally { liberar(); }
}

function necesitaRehash(guardado) {
  const p = String(guardado).split('$');
  return +p[1] !== SCRYPT.N || +p[2] !== SCRYPT.r || +p[3] !== SCRYPT.p;
}

// ---------- Cifrado de datos en reposo (AES-256-GCM, autenticado) ----------
function cifrar(texto, clave, contexto) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', clave, iv);
  if (contexto) c.setAAD(Buffer.from(contexto));
  const datos = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  return Buffer.concat([Buffer.from('EP3D1'), iv, c.getAuthTag(), datos]);
}

function descifrarBytes(buf, clave, contexto) {
  if (!Buffer.isBuffer(buf) || buf.length < 33 || buf.subarray(0, 5).toString() !== 'EP3D1') {
    throw new Error('archivo cifrado no reconocido');
  }
  const d = crypto.createDecipheriv('aes-256-gcm', clave, buf.subarray(5, 17));
  if (contexto) d.setAAD(Buffer.from(contexto));
  d.setAuthTag(buf.subarray(17, 33));
  return Buffer.concat([d.update(buf.subarray(33)), d.final()]); // falla si alguien lo alteró
}
const descifrar = (buf, clave, contexto) => descifrarBytes(buf, clave, contexto).toString('utf8');

// ---------- Fichas aleatorias ----------
const ficha = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
const sha256 = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
function iguales(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ---------- Verificación en dos pasos (TOTP, RFC 6238: Google Authenticator, Authy, Microsoft) ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(buf) {
  let bits = 0, valor = 0, out = '';
  for (const b of buf) {
    valor = (valor << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(valor >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(valor << (5 - bits)) & 31];
  return out;
}
function desdeBase32(txt) {
  const limpio = String(txt).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, valor = 0; const out = [];
  for (const ch of limpio) {
    valor = (valor << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((valor >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
function hotp(secreto, contador, digitos = 6) {
  const c = Buffer.alloc(8);
  c.writeBigUInt64BE(BigInt(contador));
  const h = crypto.createHmac('sha1', secreto).update(c).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 10 ** digitos).padStart(digitos, '0');
}
const pasoTotp = (ms = Date.now()) => Math.floor(ms / 1000 / 30);
// Devuelve el paso de tiempo usado (para impedir que el mismo código sirva dos veces) o -1.
function verificarTotp(secretoB32, codigo, ultimoPaso = -1, ms = Date.now()) {
  if (!/^\d{6}$/.test(String(codigo))) return -1;
  const s = desdeBase32(secretoB32), ahora = pasoTotp(ms);
  for (const d of [0, -1, 1]) {
    const p = ahora + d;
    if (p > ultimoPaso && iguales(hotp(s, p), codigo)) return p;
  }
  return -1;
}
const nuevoSecretoTotp = () => base32(crypto.randomBytes(20));

module.exports = {
  hashClave, verificarClave, necesitaRehash, cifrar, descifrar, descifrarBytes, ficha, sha256, iguales,
  base32, desdeBase32, hotp, verificarTotp, nuevoSecretoTotp, pasoTotp, SCRYPT
};
