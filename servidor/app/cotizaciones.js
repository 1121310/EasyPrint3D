// EasyPrint 3D — cotizaciones que llegan directo a la Raspberry, con o sin cuenta y sin servicios de correo.
// Primero se guardan los datos (si algo falla después, la cotización ya no se pierde) y luego sube el archivo.
// Cualquiera puede escribir aquí, así que hay topes por red y por hora, y cada archivo se revisa por dentro.
'use strict';
const crypto = require('node:crypto');
const { PARTE } = require('./archivos');

const MIN = 60000, MAX_HORA = 60, VIDA = 20 * MIN;

module.exports = function cotizaciones({ ruta, D, db, lim, falla, texto, sinControl, archivos, Bytes, Seguridad, Codigo, nuevoPedido, pedidosDe, maxPedidos, ipCorta }) {
  const subidas = new Map(); // ficha → pedido que espera su archivo
  setInterval(() => { for (const [k, s] of subidas) if (s.vence < Date.now()) subidas.delete(k); }, MIN).unref();
  const V = Seguridad.validar, MAX = Seguridad.MAX_BYTES;

  ruta('POST', '/api/cotizacion', {}, ({ req, ses, cuerpo }) => {
    if (cuerpo.trampa) falla(400, 'No pudimos enviar la cotización.');
    if (!lim.permitir('cotizar:' + req.ip, 6, 10 * MIN) || !lim.permitir('cotizar-dia:' + req.ip, 30, 24 * 60 * MIN)) falla(429, 'Ya enviaste varias solicitudes. Intenta de nuevo en unos minutos.');
    const c = {}, recoger = cuerpo.departamento === 'Recoger en Bogotá';
    for (const [campo, r] of [['nombre', V.nombre(cuerpo.nombre)], ['telefono', V.telefono(cuerpo.telefono)], ['email', V.email(cuerpo.email)], ['ciudad', V.ciudad(cuerpo.ciudad)], ['direccion', V.direccion(cuerpo.direccion, !recoger)], ['mensaje', V.mensaje(cuerpo.mensaje)]]) {
      if (!r.ok) falla(400, r.error, { campo }); c[campo] = r.valor;
    }
    c.departamento = texto(cuerpo.departamento, 60);
    if (!c.departamento || !sinControl(c.departamento)) falla(400, 'Elige un departamento.', { campo: 'departamento' });
    c.detalle = Seguridad.limpiarTexto(cuerpo.detalle, 1200, true);
    const resumen = texto(cuerpo.resumen, 160), a = cuerpo.archivo;
    if (!sinControl(resumen) || Seguridad.pareceMalicioso(c.detalle)) falla(400, 'Hay caracteres no permitidos.');
    if (a && (typeof a.nombre !== 'string' || !Number.isSafeInteger(a.tam) || a.tam < 1 || a.tam > MAX)) falla(400, 'Ese archivo no se puede enviar.');
    if (ses && pedidosDe(ses.u.id).length >= maxPedidos) falla(400, 'Llegaste al máximo de pedidos guardados.');
    if (!lim.permitir('cotizar:todos', MAX_HORA, 60 * MIN)) falla(429, 'Estamos recibiendo muchas solicitudes. Intenta en unos minutos.');

    let codigo; do codigo = Codigo.generar(); while (D.pedidos[codigo]);
    const p = nuevoPedido(codigo, ses && ses.u.id, 'cotizador', resumen);
    p.cotizacion = c;
    let subir = null;
    if (a) { c.falta = Seguridad.nombreArchivoSeguro(a.nombre); subir = crypto.randomBytes(24).toString('base64url'); subidas.set(subir, { codigo, tam: a.tam, nombre: c.falta, vence: Date.now() + VIDA }); }
    db.guardar();
    db.auditar({ evento: 'cotizacion', usuario: ses ? ses.u.id : null, pedido: codigo, ip: ipCorta(req.ip) });
    return { ok: true, codigo, subir };
  });

  const esperada = (url) => {
    const s = subidas.get(texto(url.searchParams.get('t'), 60)), p = s && D.pedidos[s.codigo];
    return s && p && p.cotizacion && s.vence > Date.now() ? { s, p } : falla(404, 'Se venció el tiempo para subir el archivo. Tu cotización sí nos llegó.');
  };
  // El servidor llama a "antes" para saber cuántos bytes acepta: sin una ficha válida no lee nada
  ruta('POST', '/api/cotizacion/archivo', { crudo: true, sinFicha: true, antes: ({ url }) => esperada(url).s.tam }, ({ url, cuerpo }) => {
    const { s, p } = esperada(url);
    if (cuerpo.length !== s.tam) falla(400, 'El archivo llegó incompleto.');
    const r = Seguridad.validarArchivo(s.nombre, cuerpo);
    if (!r.ok) falla(400, r.error, { campo: 'archivo' });
    if (archivos.cupo() < s.tam) falla(507, 'No pudimos guardar el archivo.');
    subidas.delete(url.searchParams.get('t'));
    const g = archivos.iniciar({ usuario: null, canal: null, nombre: r.valor, tam: s.tam });
    try { for (let n = 0; n < g.partes; n++) archivos.parte(g, n, cuerpo.subarray(n * PARTE, (n + 1) * PARTE)); p.cotizacion.archivo = archivos.terminar(g); } catch (e) { archivos.cancelar(g); throw e; }
    delete p.cotizacion.falta;
    db.guardar();
    return { ok: true };
  });

  ruta('GET', '/api/admin/pedido/archivo', { personal: 'pedidos', sobre: true }, ({ url }) => {
    const p = D.pedidos[Codigo.normalizar(url.searchParams.get('codigo')) || ''], a = p && p.cotizacion && p.cotizacion.archivo, n = Number(url.searchParams.get('n'));
    if (!a || !archivos.existe(a.id)) falla(404, 'Ese archivo ya no está.');
    if (!Number.isInteger(n) || n < 0 || n >= Math.ceil(a.tam / PARTE)) falla(400, 'Esa parte no existe.');
    return new Bytes(archivos.leer(a, n));
  });

  const vista = (p) => { const c = p.cotizacion; return c ? { ...c, archivo: c.archivo ? { nombre: c.archivo.nombre, tam: c.archivo.tam, partes: Math.ceil(c.archivo.tam / PARTE) } : null } : undefined; };
  function olvidar(p) { const a = p.cotizacion && p.cotizacion.archivo; if (a && archivos.existe(a.id)) archivos.borrar(a.id); delete p.cotizacion; }
  return { vista, olvidar };
};
