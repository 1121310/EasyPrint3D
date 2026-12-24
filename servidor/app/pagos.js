// EasyPrint 3D — cobros por Bre-B, revisados a mano. La página muestra la llave y guarda el comprobante, pero no toca la
// plata: va del banco del cliente al del negocio. Ningún pedido avanza porque el cliente diga que pagó.
// Todo viaja en el sobre cerrado: Cloudflare no puede leer un comprobante ni cambiar el QR en el camino.
'use strict';
const crypto = require('node:crypto');
const { imagen } = require('./archivos');

const MAX_FOTO = 3 * 1024 * 1024, MAX_COMPROBANTES = 5, VALOR = [1000, 50000000], MIN = 60000;

module.exports = function pagos({ ruta, D, db, lim, falla, texto, sinControl, archivos, Bytes, confirmarDueno, vivos, normalizar, diaDe, ipCorta }) {
  const pedidoVivo = (codigo) => { const p = D.pedidos[normalizar(codigo) || '']; return p && !p.eliminado ? p : falla(404, 'Ese pedido ya no está en la lista.'); };
  const cobroPublico = () => (D.cobro ? { llave: D.cobro.llave, titular: D.cobro.titular, qr: D.cobro.qr.id } : null);
  const leerFoto = (a) => { if (!a || !archivos.existe(a.id)) falla(404, 'Esa foto ya no está.'); return new Bytes(archivos.leer(a, 0)); };
  function revisarFoto(b) {
    if (!Buffer.isBuffer(b) || b.length > MAX_FOTO || imagen(b) !== 'image/jpeg') falla(400, 'No pude leer esa foto. Prueba con otra.');
    if (archivos.cupo() < b.length) falla(507, 'No pudimos guardar la foto. Escríbenos y lo resolvemos.');
  }
  function guardarFoto(usuario, nombre, b) {
    const s = archivos.iniciar({ usuario, canal: null, nombre, tam: b.length });
    try { archivos.parte(s, 0, b); return archivos.terminar(s); } catch (e) { archivos.cancelar(s); throw e; }
  }

  function vista(p, completo) {
    if (!p.pago) return undefined;
    const g = p.pago, v = { valor: g.valor, estado: g.estado, cotizado: g.cotizado, avisado: g.avisado || null, motivo: g.estado === 'rechazado' ? g.motivo || '' : '' };
    if (completo) v.confirmado = g.confirmado ? { fecha: g.confirmado.fecha, por: (D.usuarios[g.confirmado.por] || {}).nombre || 'Administrador' } : null;
    return v;
  }
  // El estado del pedido también se puede cambiar a mano (un pago en efectivo, por ejemplo): el cobro lo sigue
  function seguirEstado(p, quien) {
    const g = p.pago;
    if (!g || p.estado === 'cancelado') return;
    if (p.estado === 'recibido') { g.estado = g.comprobantes.length ? 'avisado' : 'pendiente'; delete g.confirmado; } else if (g.estado !== 'recibido') { g.estado = 'recibido'; g.confirmado = { por: quien, fecha: new Date().toISOString() }; }
  }
  function olvidar(p) { // al borrar la cuenta se van las fotos y lo que escribió
    if (!p.pago) return;
    for (const c of p.pago.comprobantes) if (c.foto && archivos.existe(c.foto.id)) archivos.borrar(c.foto.id);
    p.pago.comprobantes = [];
  }

  // ---------- Panel ----------
  ruta('GET', '/api/admin/pagos', { personal: 'pagos', sobre: true }, ({ ses }) => {
    const ficha = (p) => {
      const u = D.usuarios[p.usuario], g = p.pago;
      return { codigo: p.codigo, estado: p.estado, resumen: p.resumen || '', creado: p.creado, cliente: u ? u.nombre : p.cotizacion ? p.cotizacion.nombre : 'Cuenta borrada', contacto: u || !p.cotizacion ? null : { telefono: p.cotizacion.telefono, email: p.cotizacion.email }, ...(g && { ...vista(p, true), llave: g.llave || '',
        comprobantes: g.comprobantes.map((c) => ({ fecha: c.fecha, nota: c.nota, foto: !!c.foto, repetido: repetido(p, c) })) }) };
    };
    const todos = vivos(), porRevisar = [], esperando = [], porCotizar = [], recibidos = [];
    for (const p of todos) {
      if (p.pago && p.pago.estado === 'recibido') recibidos.push(p);
      else if (p.estado !== 'recibido') continue;
      else if (!p.pago) { if (p.usuario || p.cotizacion) porCotizar.push(p); } else (p.pago.estado === 'avisado' ? porRevisar : esperando).push(p);
    }
    const mes = diaDe(Date.now()).slice(0, 7), viejo = (k) => (a, b) => String(k(a)).localeCompare(String(k(b)));
    return { cobro: cobroPublico() && { ...cobroPublico(), cambiado: D.cobro.cambiado, por: (D.usuarios[D.cobro.por] || {}).nombre || 'Administrador', yo: D.cobro.por === ses.u.id },
      porRevisar: porRevisar.sort(viejo((p) => p.pago.avisado)).map(ficha), porCotizar: porCotizar.sort(viejo((p) => p.creado)).map(ficha), esperando: esperando.sort(viejo((p) => p.pago.cotizado)).map(ficha),
      recibidos: recibidos.slice().sort((a, b) => String(b.pago.confirmado.fecha).localeCompare(a.pago.confirmado.fecha)).slice(0, 40).map(ficha),
      mes: recibidos.filter((p) => diaDe(Date.parse(p.pago.confirmado.fecha)).startsWith(mes)).reduce((s, p) => s + p.pago.valor, 0) };
  });
  // La misma foto en dos pedidos es señal de un comprobante reciclado
  function repetido(p, c) {
    if (!c.huella) return null;
    const otro = Object.values(D.pedidos).find((x) => x !== p && x.pago && x.pago.comprobantes.some((y) => y.huella === c.huella));
    return otro ? otro.codigo : null;
  }

  ruta('POST', '/api/admin/pago/cotizar', { personal: 'pagos', sobre: true }, ({ req, ses, cuerpo }) => {
    const p = pedidoVivo(cuerpo.codigo), valor = cuerpo.valor;
    if (!D.cobro) falla(400, 'Primero carga tu QR y tu llave de Bre-B.');
    if (!p.usuario) falla(400, 'Ese pedido no tiene una cuenta donde mostrar el QR.');
    if (p.estado !== 'recibido') falla(409, 'Ese pedido ya pasó de la cotización.');
    if (!Number.isSafeInteger(valor) || valor < VALOR[0] || valor > VALOR[1]) falla(400, 'Escribe un valor entre $1.000 y $50.000.000.', { campo: 'valor' });
    if (p.pago && p.pago.estado === 'avisado') falla(409, 'El cliente ya dijo que pagó. Revisa ese pago primero.');
    const antes = p.pago ? p.pago.valor : null;
    p.pago = { comprobantes: [], ...p.pago, valor, estado: 'pendiente', cotizado: new Date().toISOString() };
    delete p.pago.motivo;
    db.guardar();
    db.auditar({ evento: 'admin_cotizacion', usuario: ses.u.id, pedido: p.codigo, antes, ahora: valor, ip: ipCorta(req.ip) });
    return { ok: true };
  });

  ruta('POST', '/api/admin/pago/resolver', { personal: 'pagos', sobre: true }, ({ req, ses, cuerpo }) => {
    const p = pedidoVivo(cuerpo.codigo), g = p.pago;
    if (!g || g.estado !== 'avisado' || p.estado !== 'recibido') falla(409, 'Ese pago ya se revisó. Recarga la página.');
    if (typeof cuerpo.llego !== 'boolean') falla(400, 'Datos mal formados.');
    if (cuerpo.llego) {
      p.estado = 'confirmado'; p.historial.push({ estado: 'confirmado', fecha: diaDe(Date.now()) });
      seguirEstado(p, ses.u.id);
    } else {
      const motivo = texto(cuerpo.motivo, 200);
      if (!sinControl(motivo)) falla(400, 'Hay caracteres no permitidos en el mensaje.', { campo: 'motivo' });
      g.estado = 'rechazado'; g.motivo = motivo;
    }
    db.guardar();
    db.auditar({ evento: cuerpo.llego ? 'admin_pago_recibido' : 'admin_pago_no_llego', usuario: ses.u.id, pedido: p.codigo, valor: g.valor, ip: ipCorta(req.ip) });
    return { ok: true };
  });

  ruta('GET', '/api/admin/pago/comprobante', { personal: 'pagos', sobre: true }, ({ url }) => {
    const p = pedidoVivo(url.searchParams.get('codigo')), c = p.pago && p.pago.comprobantes[Number(url.searchParams.get('n'))];
    return leerFoto(c && c.foto);
  });
  ruta('GET', '/api/admin/pago/qr', { personal: 'pagos', sobre: true }, () => leerFoto(D.cobro && D.cobro.qr));

  // Cambiar a dónde llega la plata: el dueño o a quien él se lo permita, cada uno con su contraseña. La foto espera en memoria hasta que la confirme.
  let nuevo = null;
  ruta('POST', '/api/admin/cobro/foto', { personal: 'cobro', sobre: true, binario: true }, ({ ses, cuerpo }) => {
    revisarFoto(cuerpo);
    nuevo = { id: crypto.randomBytes(12).toString('base64url'), usuario: ses.u.id, datos: Buffer.from(cuerpo), vence: Date.now() + 10 * MIN };
    return { id: nuevo.id };
  });
  ruta('POST', '/api/admin/cobro/guardar', { personal: 'cobro', sobre: true }, async ({ req, ses, cuerpo }) => {
    const llave = texto(cuerpo.llave, 100), titular = texto(cuerpo.titular, 80);
    if (!/^[\p{L}\p{N}@._+ -]{3,100}$/u.test(llave)) falla(400, 'Revisa la llave.', { campo: 'llave' });
    if (titular.length < 3 || !sinControl(titular)) falla(400, 'Escribe el nombre que muestra el banco.', { campo: 'titular' });
    if (!cuerpo.foto && !D.cobro) falla(400, 'Falta la imagen del QR.', { campo: 'foto' });
    await confirmarDueno(ses, cuerpo.clave);
    let qr = D.cobro && D.cobro.qr;
    if (cuerpo.foto) {
      if (!nuevo || nuevo.id !== cuerpo.foto || nuevo.usuario !== ses.u.id || nuevo.vence < Date.now()) falla(409, 'Vuelve a elegir la imagen del QR.', { campo: 'foto' });
      qr = guardarFoto(ses.u.id, 'qr.jpg', nuevo.datos); nuevo = null;
    }
    const viejo = D.cobro;
    D.cobro = { llave, titular, qr, cambiado: new Date().toISOString(), por: ses.u.id };
    db.guardar();
    if (viejo && viejo.qr.id !== qr.id && archivos.existe(viejo.qr.id)) archivos.borrar(viejo.qr.id);
    db.auditar({ evento: 'cobro_cambiado', usuario: ses.u.id, antes: viejo && viejo.llave, ahora: llave, ip: ipCorta(req.ip) });
    return { ok: true };
  });

  // ---------- Cliente: solo en sus pedidos, y solo desde que se confirma la cotización hasta que se confirma el pago ----------
  function porPagar(ses, codigo) {
    const p = D.pedidos[normalizar(codigo) || ''];
    if (!p || p.eliminado || p.usuario !== ses.u.id || !p.pago || p.estado !== 'recibido' || !D.cobro) falla(404, 'Ese pedido no tiene un pago pendiente. Recarga la página.');
    return p;
  }
  ruta('GET', '/api/pago/datos', { sesion: true, sobre: true }, ({ ses, url }) => ({ valor: porPagar(ses, url.searchParams.get('codigo')).pago.valor, ...cobroPublico() }));
  ruta('GET', '/api/pago/qr', { sesion: true, sobre: true }, ({ ses, url }) => { porPagar(ses, url.searchParams.get('codigo')); return leerFoto(D.cobro.qr); });
  ruta('POST', '/api/pago/avisar', { sesion: true, sobre: true, binario: true }, ({ req, ses, url, cuerpo }) => {
    if (!lim.permitir('avisar:' + ses.u.id, 10, 60 * MIN)) falla(429, 'Son muchos envíos seguidos. Espera una hora.');
    const q = url.searchParams, p = porPagar(ses, q.get('codigo')), g = p.pago, nota = texto(q.get('nota'), 200);
    if (g.estado === 'avisado') falla(409, 'Ya recibimos tu aviso. Lo estamos revisando.');
    if (Number(q.get('valor')) !== g.valor) falla(409, 'El valor cambió. Recarga la página antes de pagar.');
    if (g.comprobantes.length >= MAX_COMPROBANTES) falla(400, 'Ya nos avisaste varias veces. Escríbenos y lo revisamos.');
    if (!sinControl(nota)) falla(400, 'Hay caracteres no permitidos en el mensaje.');
    const hay = cuerpo.length > 0; // la foto es opcional: solo ayuda a encontrar el pago más rápido
    if (hay) revisarFoto(cuerpo);
    const fecha = new Date().toISOString();
    g.comprobantes.push({ foto: hay ? guardarFoto(ses.u.id, 'comprobante.jpg', cuerpo) : null, fecha, nota, huella: hay ? crypto.createHash('sha256').update(cuerpo).digest('hex') : null });
    g.estado = 'avisado'; g.avisado = fecha; g.llave = D.cobro.llave; delete g.motivo;
    db.guardar();
    db.auditar({ evento: 'pago_avisado', usuario: ses.u.id, pedido: p.codigo, ip: ipCorta(req.ip) });
    return { ok: true };
  });

  return { vista, seguirEstado, olvidar };
};
