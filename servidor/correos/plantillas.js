// EasyPrint 3D — correos del negocio. Sin dependencias. Cada plantilla devuelve { de, asunto, avance, html, texto }.
// Todo dato que venga de un cliente pasa por esc(): un nombre o un mensaje nunca puede meter HTML en el correo.
// AÚN NO SE ENVÍAN SOLOS: falta el dominio y conectar el servicio de envío.
'use strict';
const DOMINIO = 'easyprint3d.com';
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const pesos = (n) => '$ ' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const LETRA = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

// La pieza: un florero de 20 capas. Se imprime a medida que avanza el pedido.
const PERFIL = [44, 40, 38, 38, 42, 50, 60, 70, 79, 86, 91, 94, 95, 94, 91, 86, 79, 71, 63, 58]; // de arriba hacia abajo
const CAPAS = { recibido: 2, valor: 4, confirmado: 6, impresion: 12, calidad: 17, enviado: 20, entregado: 20 };
function pieza(estado) {
  const n = CAPAS[estado] || 0;
  const filas = PERFIL.map((w, i) => {
    const lista = PERFIL.length - i <= n;
    return `<tr><td align="center" style="padding:0 0 2px;font-size:0;line-height:0"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${w}"><tr><td height="5" bgcolor="${lista ? '#FFC21A' : '#ECEDEE'}" style="height:5px;border-radius:3px;font-size:0;line-height:0">&nbsp;</td></tr></table></td></tr>`;
  }).join('');
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="96" style="margin:0 0 30px">${filas}</table>`;
}

const P = (t) => ({ h: `<p style="margin:0 0 18px;font-size:17px;line-height:1.55;color:#1c1c1c">${esc(t).replace(/\n/g, '<br>')}</p>`, t });
const NOTA = (t) => ({ h: `<p style="margin:0 0 14px;font-size:14px;line-height:1.55;color:#535959">${esc(t)}</p>`, t });
const LISTA = (xs) => ({ h: xs.map((x) => `<p style="margin:0 0 10px;padding:0 0 0 18px;border-left:4px solid #FFC21A;font-size:16px;line-height:1.5;color:#1c1c1c">${esc(x)}</p>`).join('') + '<div style="height:12px;line-height:12px">&nbsp;</div>', t: xs.map((x) => '- ' + x).join('\n') });
const DATOS = (filas, total) => ({
  h: '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:8px 0 28px">' + filas.map(([a, b]) =>
    `<tr><td valign="top" style="padding:11px 14px 11px 0;border-top:1px solid #DDE0E1;font-size:15px;line-height:1.4;color:#535959">${esc(a)}</td><td valign="top" align="right" style="padding:11px 0;border-top:1px solid #DDE0E1;font-size:15px;line-height:1.4;color:#000">${esc(b)}</td></tr>`).join('') +
    (total ? `<tr><td style="padding:14px 14px 0 0;border-top:2px solid #000;font-size:18px;font-weight:700;color:#000">${esc(total[0])}</td><td align="right" style="padding:14px 0 0;border-top:2px solid #000;font-size:22px;font-weight:700;color:#000;white-space:nowrap">${esc(total[1])}</td></tr>` : '') + '</table>',
  t: filas.concat(total ? [total] : []).map(([a, b]) => `${a}: ${b}`).join('\n')
});
const CODIGO = (c, pie) => ({ h: `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:6px 0 26px"><tr><td bgcolor="#F5F5F6" align="center" style="border-radius:14px;padding:22px 12px"><div style="font-family:Consolas,Menlo,monospace;font-size:24px;font-weight:700;letter-spacing:1px;color:#000">${esc(c)}</div><div style="padding-top:6px;font-size:14px;color:#535959">${esc(pie)}</div></td></tr></table>`, t: `${c}\n(${pie})` });
const BOTON = (t, url) => ({ h: `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 28px"><tr><td bgcolor="#000000" style="border-radius:99px"><a href="${esc(url)}" style="display:inline-block;padding:15px 28px;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none">${esc(t)}</a></td></tr></table>`, t: `${t}: ${url}` });

function armar({ de, asunto, avance, titulo, estado, partes, pie, base }) {
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${esc(asunto)}</title></head>
<body style="margin:0;padding:0;background:#ffffff;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(avance)}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#ffffff"><tr><td align="center" style="padding:32px 22px 44px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:540px;font-family:${LETRA}"><tr><td align="left">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 44px"><tr><td style="padding-right:10px"><img src="${esc(base.logo)}" width="24" height="28" alt="" style="display:block;border:0"></td><td style="font-size:17px;font-weight:700;color:#000">EasyPrint 3D</td></tr></table>
${estado ? pieza(estado) : ''}
<h1 style="margin:0 0 20px;font-size:34px;line-height:1.1;letter-spacing:-.6px;font-weight:700;color:#000">${esc(titulo)}</h1>
${partes.map((p) => p.h).join('\n')}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:22px"><tr><td style="border-top:1px solid #DDE0E1;padding-top:20px;font-size:13px;line-height:1.6;color:#535959">${esc(pie || 'Puedes responder a este correo: lo lee una persona.')}<br>EasyPrint 3D, Bogotá. Instagram: @imprimeeasy_3d</td></tr></table>
</td></tr></table></td></tr></table></body></html>`;
  const texto = [titulo, ...partes.map((p) => p.t), '--', pie || 'Puedes responder a este correo: lo lee una persona.', 'EasyPrint 3D, Bogotá. Instagram: @imprimeeasy_3d'].join('\n\n');
  return { de: `EasyPrint 3D <${de}@${DOMINIO}>`, asunto, avance, html, texto };
}

const corto = (n) => String(n || '').trim().split(/\s+/)[0];
const SEGURO = 'Nunca te pediremos la contraseña ni códigos por correo, WhatsApp o Instagram.';
const pedido = (b) => b.url + '/pedido.html', cuenta = (b) => b.url + '/mi-cuenta.html';

const PLANTILLAS = {
  cotizacionRecibida: (d, base) => armar({ base, de: 'pedidos', estado: 'recibido',
    asunto: `Recibimos tu cotización ${d.codigo}`, avance: 'Vamos a revisar tu archivo. Todavía no tienes que pagar nada.',
    titulo: 'Ya tenemos tu pieza', partes: [
      P(`Hola, ${corto(d.nombre)}. Recibimos tu archivo y lo vamos a revisar antes de confirmarte el valor. Todavía no tienes que pagar nada.`),
      CODIGO(d.codigo, 'Con este código ves en qué va tu pedido'),
      DATOS([['Pieza', d.pieza], ['Material', d.material], ['Cantidad', d.cantidad], ['Entrega', d.entrega], ['Estimado con envío', pesos(d.total)]]),
      P('Te escribimos en menos de un día hábil con el valor final. Si vemos algo que pueda salir mal al imprimir, te lo contamos ahí mismo.'),
      BOTON('Ver mi pedido', pedido(base))] }),

  archivoConProblema: (d, base) => armar({ base, de: 'pedidos', estado: 'recibido',
    asunto: `Tu pieza necesita un ajuste (${d.codigo})`, avance: 'Encontramos algo que puede fallar y te proponemos cómo arreglarlo.',
    titulo: 'Antes de imprimir, hay algo por ajustar', partes: [
      P(`Hola, ${corto(d.nombre)}. Revisamos tu archivo y, como está, la pieza puede salir mal. Preferimos avisarte antes de que pagues.`),
      DATOS([['Qué encontramos', d.problema], ['Qué proponemos', d.solucion], ['Cambio en el precio', d.costoAjuste]]),
      P('Responde «sí» y lo ajustamos nosotros. Si prefieres corregirlo tú, envíanos el archivo nuevo en esta misma conversación.')] }),

  valorFinal: (d, base) => armar({ base, de: 'pedidos', estado: 'valor',
    asunto: `Tu pieza cuesta ${pesos(d.total)} (${d.codigo})`, avance: 'Revisamos tu archivo. Este es el valor final y así puedes pagar.',
    titulo: `Son ${pesos(d.total)}, con envío`, partes: [
      P(`Hola, ${corto(d.nombre)}. Tu archivo está bien para imprimir. Este es el valor final:`),
      DATOS([[`${d.pieza}, ${d.material}`, pesos(d.valorPieza)], [d.entrega, pesos(d.envio)]], ['Total', pesos(d.total)]),
      P('Para aprobarlo, paga ese valor y responde con el comprobante. Apenas confirmemos el pago, tu pieza entra a la fila.'),
      DATOS([['Llave Bre-B', d.llave], ['A nombre de', d.titular], ['Valor exacto', pesos(d.total)], ['Precio válido hasta', d.vence]]),
      P(`Entrega estimada después del pago: ${d.plazo}.`),
      NOTA('Antes de pagar, revisa que el nombre que muestra tu banco sea el mismo de arriba. Si alguna vez te llega otra llave o cuenta, no pagues y escríbenos.'),
      NOTA('Como la pieza se hace a tu medida, no aplica el derecho de retracto. La garantía sí: si llega con un defecto, respondemos.')] }),

  recordatorio: (d, base) => armar({ base, de: 'pedidos', estado: 'valor',
    asunto: `¿Imprimimos tu pieza? (${d.codigo})`, avance: `El precio se mantiene hasta el ${d.vence}.`,
    titulo: '¿Seguimos con tu pieza?', partes: [
      P(`Hola, ${corto(d.nombre)}. Te enviamos el valor final de tu pieza y queremos saber si quieres seguir. El precio se mantiene hasta el ${d.vence}.`),
      DATOS([['Pieza', d.pieza]], ['Total con envío', pesos(d.total)]),
      P('Si algo no te cuadra, cuéntanos. Otro material o menos relleno puede bajar el precio.'),
      P('Si ya no la necesitas, no tienes que hacer nada. No te volvemos a escribir por este pedido.')] }),

  pagoConfirmado: (d, base) => armar({ base, de: 'pedidos', estado: 'confirmado',
    asunto: `Recibimos tu pago (${d.codigo})`, avance: 'Tu pieza ya está en la fila de impresión.',
    titulo: 'Pago recibido. Tu pieza está en fila', partes: [
      P(`Gracias, ${corto(d.nombre)}. Confirmamos tu pago y tu pieza ya tiene lugar en la impresora.`),
      DATOS([['Pedido', d.codigo], ['Fecha del pago', d.fechaPago], ['Entrega estimada', d.fechaEntrega]], ['Pagaste', pesos(d.total)]),
      P('Te avisamos cuando empiece a imprimirse y cuando salga para tu casa.'),
      BOTON('Ver mi pedido', pedido(base)),
      NOTA('Si necesitas cambiar la dirección o el color, responde hoy. Cuando la impresión empieza ya no podemos cambiar la pieza.')] }),

  enImpresion: (d, base) => armar({ base, de: 'pedidos', estado: 'impresion',
    asunto: `Tu pieza se está imprimiendo (${d.codigo})`, avance: `Son unas ${d.horas} horas de impresión.`,
    titulo: 'Tu pieza ya va creciendo', partes: [
      P(`${corto(d.nombre)}, la impresora empezó tu pieza. Son unas ${d.horas} horas, capa por capa.`),
      P('Cuando termine, le quitamos los soportes y revisamos las medidas. Te escribimos de nuevo cuando esté lista para salir.'),
      BOTON('Ver mi pedido', pedido(base))] }),

  enviado: (d, base) => armar({ base, de: 'pedidos', estado: 'enviado',
    asunto: `Tu pieza va en camino (${d.codigo})`, avance: `Guía ${d.guia} de ${d.transportadora}.`,
    titulo: 'Tu pieza va en camino', partes: [
      P(`${corto(d.nombre)}, tu paquete ya salió del taller.`),
      DATOS([['Transportadora', d.transportadora], ['Número de guía', d.guia], ['Va para', d.direccion], ['Llega aproximadamente', d.llega]]),
      BOTON('Ver mi pedido', pedido(base)),
      P('Si la caja llega golpeada, tómale una foto antes de abrirla y escríbenos. Con eso el reclamo es mucho más fácil.')] }),

  listoRecoger: (d, base) => armar({ base, de: 'pedidos', estado: 'enviado',
    asunto: `Tu pieza está lista para recoger (${d.codigo})`, avance: 'Dinos qué día y hora te sirve.',
    titulo: 'Ya puedes recogerla', partes: [
      P(`${corto(d.nombre)}, tu pieza está terminada, revisada y empacada.`),
      DATOS([['Zona', d.punto], ['Horarios disponibles', d.horario], ['Trae', `El código ${d.codigo}`]]),
      P('Responde con el día y la hora que prefieres y te confirmamos el punto exacto. Si viene otra persona, dale el código.')] }),

  entregado: (d, base) => armar({ base, de: 'hola', estado: 'entregado',
    asunto: `¿Cómo salió tu pieza? (${d.codigo})`, avance: 'Si algo no encaja, queremos saberlo.',
    titulo: '¿Te quedó como esperabas?', partes: [
      P(`${corto(d.nombre)}, tu pedido aparece entregado. Queremos saber si la pieza encaja, aguanta y se ve como la necesitabas.`),
      LISTA(['Si algo salió mal, responde con una foto y lo revisamos contigo.', 'Si te gustó, muéstranosla en Instagram: @imprimeeasy_3d.', 'Si vas a necesitar más, con 5 iguales ya tienes descuento.']),
      BOTON('Cotizar otra pieza', base.url + '/cotizar.html')] }),

  cancelado: (d, base) => armar({ base, de: 'pedidos',
    asunto: `Cancelamos tu pedido ${d.codigo}`, avance: `Te devolvemos ${pesos(d.devolucion)}.`,
    titulo: 'Tu pedido quedó cancelado', partes: [
      P(`Hola, ${corto(d.nombre)}. ${d.motivo} Sentimos el contratiempo, sobre todo si contabas con la pieza para una fecha.`),
      DATOS([['Pedido', d.codigo], ['Pieza', d.pieza], ['Devolución a más tardar', d.fechaDevolucion]], ['Te devolvemos', pesos(d.devolucion)]),
      P('Responde con el medio por el que prefieres recibir el dinero. Te enviamos el comprobante apenas salga.'),
      P('Si quieres retomarlo más adelante, guardamos tu cotización y no tienes que empezar de cero.')] }),

  reclamo: (d, base) => armar({ base, de: 'hola',
    asunto: `Recibimos tu reclamo ${d.radicado}`, avance: `Te respondemos a más tardar el ${d.respuesta}.`,
    titulo: 'Vamos a revisar qué pasó', partes: [
      P(`Hola, ${corto(d.nombre)}. Lamentamos que la pieza no haya llegado bien. Tu caso quedó registrado así:`),
      CODIGO(d.radicado, `Radicado el ${d.fechaHora}`),
      DATOS([['Pedido', d.codigo], ['Qué nos contaste', d.detalle], ['Te respondemos a más tardar', d.respuesta]]),
      P('Conserva la pieza y el empaque. Si es un defecto nuestro, la reparamos o la imprimimos de nuevo sin costo, y el envío va por nuestra cuenta.')] }),

  bienvenida: (d, base) => armar({ base, de: 'cuenta',
    asunto: 'Tu cuenta de EasyPrint 3D está lista', avance: 'Guarda tus direcciones y sigue todos tus pedidos.',
    titulo: `Tu cuenta está lista, ${corto(d.nombre)}`, partes: [
      P('Desde aquí puedes seguir tus pedidos sin buscar códigos en el correo.'),
      LISTA(['Guarda tus direcciones y marca tu favorita.', 'Si ya tenías un pedido, agrégalo con su código.', 'Activa la verificación en dos pasos: es un QR y toma un minuto.']),
      BOTON('Entrar a mi cuenta', cuenta(base)), NOTA(SEGURO)], pie: 'Si no creaste esta cuenta, responde a este correo y la borramos.' }),

  restablecer: (d, base) => armar({ base, de: 'cuenta',
    asunto: 'Tu código para cambiar la contraseña', avance: 'Vence en 30 minutos y sirve una sola vez.',
    titulo: 'Cambia tu contraseña', partes: [
      P('Escribe este código en la página, junto con tu contraseña nueva.'),
      CODIGO(d.codigoClave, 'Vence en 30 minutos y sirve una sola vez'),
      BOTON('Ir a cambiarla', base.url + '/cuenta.html'),
      NOTA('¿No lo pediste? No tienes que hacer nada: tu contraseña sigue igual.'), NOTA('No compartas este código. ' + SEGURO)], pie: 'Correo automático de seguridad.' }),

  ingresoNuevo: (d, base) => armar({ base, de: 'cuenta',
    asunto: 'Entraron a tu cuenta desde otro dispositivo', avance: `${d.dispositivo}, ${d.lugar}.`,
    titulo: '¿Fuiste tú?', partes: [
      P('Alguien entró a tu cuenta desde un dispositivo que no habíamos visto.'),
      DATOS([['Dispositivo', d.dispositivo], ['Lugar aproximado', d.lugar], ['Cuándo', d.fechaHora]]),
      P('Si fuiste tú, no tienes que hacer nada. Si no, cambia la contraseña y cierra esa sesión en Seguridad.'),
      BOTON('Revisar mi cuenta', cuenta(base))], pie: 'Correo automático de seguridad.' }),

  intentosFallidos: (d, base) => armar({ base, de: 'cuenta',
    asunto: 'Alguien intentó entrar a tu cuenta', avance: `${d.fallos} contraseñas erradas seguidas.`,
    titulo: '¿Estabas intentando entrar?', partes: [
      P(`Hola, ${corto(d.nombre)}. Escribieron mal la contraseña de tu cuenta ${d.fallos} veces seguidas. No lograron entrar.`),
      DATOS([['Cuándo', d.fechaHora], ['Lugar aproximado', d.lugar], ['Intentos fallidos', String(d.fallos)]]),
      P('Si fuiste tú, puedes ignorar este correo. Si se te olvidó la contraseña, pide un código para cambiarla.'),
      P('Si no fuiste tú, cambia la contraseña y activa la verificación en dos pasos. Así, aunque la adivinen, no entran sin tu celular.'),
      BOTON('Proteger mi cuenta', cuenta(base) + '#seguridad'), NOTA(SEGURO)], pie: 'Correo automático de seguridad.' }),

  empresas: (d, base) => armar({ base, de: 'jaime',
    asunto: `Repuestos y prototipos para ${d.empresa}`, avance: 'Un repuesto de prueba con su propia medida.',
    titulo: 'Piezas que ya no se consiguen', partes: [
      P(`Hola, ${corto(d.nombre)}. Soy Jaime, de EasyPrint 3D, un taller de impresión 3D en Bogotá. Vi que en ${d.empresa} ${d.gancho}, y por eso le escribo.`),
      P('Hacemos repuestos plásticos, soportes y prototipos desde una unidad, sin molde. Sirve cuando una pieza ya no se vende o cuando importarla tarda más de lo que la máquina puede esperar.'),
      LISTA(['Piezas de hasta 22 × 22 × 25 cm, o más grandes por secciones.', 'Plásticos rígidos, flexibles y resistentes al calor.', 'Descuento de 5 % desde 5 unidades y de 15 % desde 25.']),
      P('¿Tienen alguna pieza que les esté dando problemas? Envíeme una foto con las medidas y le digo si se puede hacer y cuánto costaría.'),
      P('Jaime Rueda\nEasyPrint 3D')], pie: 'Si prefiere que no le vuelva a escribir, respóndame «no» y lo retiro de mi lista.' })
};
module.exports = { PLANTILLAS, DOMINIO };
