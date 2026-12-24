// EasyPrint 3D — cuentas y pedidos inventados para probar antes de abrir. Solo se usa desde la Raspberry:
//   sudo bash servidor/admin.sh pruebas           los crea; si ya existían, los deja como nuevos
//   sudo bash servidor/admin.sh borrar-pruebas    los quita todos
// Es de prueba toda cuenta con correo @easyprint.test (".test" está reservado: no existe en internet) y lo que haya hecho.
// Nada más se toca. El registro de actividad tampoco: ahí queda anotado que hubo pruebas.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const C = require('./cripto');
const { Archivos } = require('./archivos');
const { Mensajes } = require('./mensajes');
const Codigo = require(fs.existsSync(path.join(__dirname, 'pedido-codigo.js')) ? './pedido-codigo.js' : '../../assets/js/pedido-codigo.js');

const esPrueba = (correo) => /@easyprint\.test$/.test(String(correo || ''));

function buscar(db) {
  const D = db.datos, ids = new Set(Object.values(D.usuarios).filter((u) => esPrueba(u.correo) && u.rol !== 'admin').map((u) => u.id));
  const pedidos = Object.values(D.pedidos).filter((p) => (p.usuario ? ids.has(p.usuario) : p.prueba || esPrueba(p.cotizacion && p.cotizacion.email)));
  return { ids, pedidos };
}

function borrar(db) {
  const D = db.datos, { ids, pedidos } = buscar(db), archivos = new Archivos(db.dir, db.claves.datos), quitar = (a) => { if (a && archivos.existe(a.id)) archivos.borrar(a.id); };
  for (const n of ['datos', 'mensajes']) { const f = path.join(db.dir, n + '.ep3d'); if (fs.existsSync(f)) fs.copyFileSync(f, path.join(db.dir, 'copias', n + '-antes-de-borrar-pruebas.copia')); }
  for (const p of pedidos) {
    if (p.cotizacion) quitar(p.cotizacion.archivo);
    for (const c of (p.pago && p.pago.comprobantes) || []) quitar(c.foto);
    delete D.pedidos[p.codigo];
  }
  const m = new Mensajes(db.dir, db.claves.datos), deEllos = (x) => ids.has(x.autor) || ids.has(x.canal) || (x.canal.startsWith('par:') && x.canal.slice(4).split(':').some((i) => ids.has(i)));
  const quedan = m.lista.filter((x) => !deEllos(x)), mensajes = m.lista.length - quedan.length;
  if (mensajes && m.integro) {
    for (const x of m.lista) if (deEllos(x)) quitar(x.archivo);
    // Los números se corren: lo que cada quien ya había leído sigue leído
    for (const u of Object.values(D.usuarios)) for (const [canal, n] of Object.entries(u.leidos || {})) { if (ids.has(canal) || canal.split(':').some((i) => ids.has(i))) delete u.leidos[canal]; else u.leidos[canal] = quedan.filter((x) => x.n <= n).length; }
    m.rehacer(quedan);
  }
  const qr = !!(D.cobro && ids.has(D.cobro.por));
  for (const id of ids) delete D.usuarios[id];
  for (const k of ['sesiones', 'restablecer']) for (const [h, s] of Object.entries(D[k])) if (ids.has(s.usuario)) delete D[k][h];
  D.avisos = D.avisos.filter((a) => !ids.has(a.usuario));
  db.guardar();
  return { cuentas: ids.size, pedidos: pedidos.length, mensajes: m.integro ? mensajes : 0, qr };
}

// Un cubo de 20 mm, para probar la descarga
function cubo() {
  const v = (i) => [i & 4 ? 20 : 0, i & 2 ? 20 : 0, i & 1 ? 20 : 0], caras = [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]];
  const b = Buffer.alloc(84 + 50 * caras.length); b.writeUInt32LE(caras.length, 80);
  caras.forEach((c, i) => c.forEach((k, j) => v(k).forEach((x, e) => b.writeFloatLE(x, 84 + 50 * i + 12 + 12 * j + 4 * e))));
  return b;
}

async function crear(db) {
  borrar(db);
  const D = db.datos, clave = 'Prueba-' + C.base32(require('node:crypto').randomBytes(5)), hash = await C.hashClave(clave, db.claves.pimienta), archivos = new Archivos(db.dir, db.claves.datos);
  const hace = (d) => new Date(Date.now() - d * 864e5).toISOString(), dia = (d) => new Date(Date.now() - d * 864e5 - 5 * 3600e3).toISOString().slice(0, 10);
  const cuenta = (alias, nombre, extra) => { const u = { id: C.ficha(12), nombre, correo: alias + '@easyprint.test', rol: 'cliente', hash, creado: hace(6), totp: null, ...extra }; D.usuarios[u.id] = u; return u; };
  const cotizacion = (nombre, alias, detalle) => ({ nombre, telefono: '3000000000', email: alias + '@easyprint.test', departamento: 'Bogotá D.C.', ciudad: 'Bogotá', direccion: 'Calle de prueba # 1-23', mensaje: 'Pedido de prueba', detalle: 'Cotización EasyPrint 3D\n' + detalle });
  const pedido = (u, hasta, dias, resumen, extra) => {
    let codigo; do codigo = Codigo.generar(); while (D.pedidos[codigo]);
    const n = Codigo.ESTADOS.indexOf(hasta), p = { codigo, usuario: u && u.id, estado: hasta, origen: 'cotizador', resumen, creado: hace(dias), historial: Codigo.ESTADOS.slice(0, n + 1).map((estado, i) => ({ estado, fecha: dia(dias - (n ? (dias * i) / n : 0)) })), ...extra };
    return (D.pedidos[codigo] = p);
  };
  const casa = [{ id: 'prueba', nombre: 'Casa', departamento: 'Bogotá D.C.', ciudad: 'Bogotá', direccion: 'Calle de prueba # 1-23', indicaciones: '', favorita: true }];
  const c1 = cuenta('cliente1', 'Laura Prueba', { telefono: '3000000000', direcciones: casa }), c2 = cuenta('cliente2', 'Marcos Prueba', { telefono: '3000000000' });
  const equipo = { rol: 'equipo', sinDosPasos: true, equipoDesde: hace(5), leidos: { todos: new Mensajes(db.dir, db.claves.datos).lista.length } };
  cuenta('trabajador1', 'Ana Prueba', { ...equipo, permisos: ['pedidos', 'pagos'], cargo: 'Administrador' }); cuenta('trabajador2', 'Beto Prueba', { ...equipo, permisos: [], cargo: 'Despachos' });

  const conArchivo = cotizacion('Laura Prueba', 'cliente1', 'Medidas: 20 × 20 × 20 mm\nMaterial: PLA / Negro\nCantidad: 1'), b = cubo(), s = archivos.iniciar({ usuario: c1.id, canal: null, nombre: 'cubo-de-prueba.stl', tam: b.length });
  archivos.parte(s, 0, b); conArchivo.archivo = archivos.terminar(s);
  pedido(c1, 'recibido', 0, 'Cubo de prueba en PLA negro', { cotizacion: conArchivo });
  pedido(c1, 'impresion', 3, 'Soporte de prueba en PETG'); pedido(c1, 'enviado', 5, 'Llaveros de prueba', { transportadora: 'Servientrega', guia: 'PRUEBA123' });
  pedido(c2, 'recibido', 1, 'Maceta de prueba en PLA verde', { pago: { valor: 45000, estado: 'avisado', cotizado: hace(1), avisado: hace(0), comprobantes: [{ foto: null, fecha: hace(0), nota: 'Pago de prueba', huella: null }] } });
  pedido(c2, 'entregado', 6, 'Figura de prueba');
  pedido(null, 'recibido', 0, 'Engranaje de prueba en PLA', { cotizacion: cotizacion('Marta Prueba', 'sincuenta', 'Material: PLA / Rojo\nCantidad: 2') });
  db.guardar();
  return clave;
}
module.exports = { crear, borrar, buscar, esPrueba };
