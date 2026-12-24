/* EasyPrint3D — lo que el asistente sabe contestar sin IA y sin internet.
   Función pura: recibe la pregunta y la configuración, y devuelve texto, forma 3D, datos y botones.
   Los precios salen siempre de config.js: aquí no se escribe ninguno a mano. */
(function (root) {
  'use strict';
  function plano(t) {
    return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9.,×%\-]+/g, ' ').replace(/([a-z])[.,]+/g, '$1 ').replace(/\s+/g, ' ').trim().slice(0, 300);
  }
  function pesos(n) { return '$ ' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function num(s) { return Number(String(s).replace(',', '.')); }
  var COTIZAR = { t: 'Cotizar mi pieza', u: 'cotizar.html' };
  function cotizarEn(k, C) { return { t: 'Cotizar en ' + C.materiales[k].nombre, u: 'cotizar.html?material=' + k }; }

  // [palabras que suman, puntos]. Gana el tema con más puntos.
  var TEMAS = {
    saludo: [[/^(hola|holi|buenas|buenos dias|buen dia|hey|saludos|que tal|que mas|quiubo)\b/, 2]],
    gracias: [[/\b(gracias|muy amable|perfecto|listo|genial|chao|adios)\b/, 2]],
    identidad: [[/\b(eres|hablo con|es) (un |una )?(robot|bot|ia|humano|persona|real|inteligencia)/, 6], [/quien eres|como te llamas|inteligencia artificial/, 6]],
    precio: [[/\b(precio|precios|cuesta|cuestan|costo|costos|costaria|vale|valen|valor|cobran|cobra|tarifa|tarifas|caro|plata|cotiza\w*)\b/, 4], [/\bcuanto\b/, 1]],
    barato: [[/\b(barato|baratos|economico|menos vale|mas bajo)\b/, 6]],
    minimo: [[/\bminim[oa]\b/, 5]],
    demora: [[/\b(demora\w*|tarda\w*|tiempo|tiempos|dias|rapido|urgente|urgencia|para manana|para hoy|cuando (me )?(llega|entregan|esta))\b/, 4], [/\bcuanto\b/, 1]],
    materiales: [[/\b(material|materiales|plastico|plasticos|filamento|filamentos|resina)\b/, 4], [/\b(cual|mejor|recomiend\w*|sirve)\b/, 1]],
    pla: [[/\bpla\b/, 5]], petg: [[/\bpetg\b/, 5]], abs: [[/\babs\b/, 5]], tpu: [[/\btpu\b/, 5]],
    calor: [[/\b(calor|caliente|calienta|temperatura|temperaturas|motor|horno|derrite|grados|carro|moto)\b/, 5]],
    exterior: [[/\b(sol|lluvia|agua|exterior|exteriores|afuera|intemperie|jardin|piscina|humedad)\b/, 5]],
    flexible: [[/\b(flexible|flexibles|blando|caucho|goma|elastico|dobla|empaque de|empaques|funda|fundas)\b/, 5]],
    resistencia: [[/\b(resiste\w*|resistente|resistencia|aguanta\w*|duro|rompe|parte|relleno|peso|cargar|solido)\b/, 4], [/\b(fuerte|irrompible)\b/, 6]],
    envio: [[/\b(envio|envios|envian|enviar|domicilio|domicilios|despach\w*|mandan|express|llega a|llevan)\b/, 6]],
    nacional: [[/\b(medellin|cali|barranquilla|cartagena|bucaramanga|pereira|manizales|cucuta|ibague|santa marta|villavicencio|pasto|neiva|armenia|monteria|sincelejo|tunja|popayan|chia|soacha|otra ciudad|otras ciudades|resto del pais|todo el pais|colombia|nacional|nacionales|fuera de bogota)\b/, 7]],
    recoger: [[/\b(recoger|recojo|recogerla|recogerlo|retirar)\b/, 6]],
    ubicacion: [[/\b(donde (estan|queda|quedan|se ubican|es)|ubicacion|ubicados|local|tienda|direccion de ustedes|visitar)\b/, 6]],
    archivo: [[/\b(archivo|archivos|formato|formatos|stl|obj|3mf|step|fusion|blender|solidworks|autocad)\b/, 4]],
    diseno: [[/\b(no tengo (el )?(archivo|modelo|diseno|stl)|sin archivo|solo (la )?idea|disenan|disenar|diseno|foto|plano|modelar|modelado|escanear|dibujo|boceto)\b/, 6]],
    tamano: [[/\b(tamano|tamanos|grande|grandes|maximo|maxima|medida|medidas|dimensiones|gigante)\b/, 4]],
    color: [[/\b(color|colores|negro|blanco|rojo|azul|verde|amarillo|gris|dorado)\b/, 4]],
    acabado: [[/\b(acabado|acabados|pintar|pintada|lija\w*|lineas|capas|liso|lisa|calidad|detalle|definicion|superficie)\b/, 4]],
    cantidad: [[/\b(descuento|descuentos|cantidad|cantidades|al por mayor|por mayor|mayorista|lote|varias|muchas|docena|unidades|llaveros|evento|empresa)\b/, 4]],
    repuesto: [[/\b(repuesto|repuestos|se (me )?(rompio|dano|partio|perdio)|arreglar|reparar|engranaje|pinon|perilla|tapa|bisagra|pieza rota|danada|rota)\b/, 5]],
    que: [[/\b(que (hacen|imprimen|ofrecen|pueden)|que es (la )?impresion|para que sirve|como funciona|que cosas)\b/, 5]],
    pago: [[/\b(pagar|pago|pagos|nequi|daviplata|tarjeta|transferencia|bre-b|efectivo|contraentrega|contra entrega|anticipo|factura|facturan)\b/, 5]],
    garantia: [[/\b(garantia|defecto|defectuosa|devolver|devolucion|reclamo|quedo mal|salio mal|llego mal|no encaja)\b/, 6]],
    cancelar: [[/\b(cancelar|cancelo|arrepent\w*|anular)\b/, 6]],
    pedido: [[/\b(mi pedido|mi paquete|mi pieza ya|estado del pedido|guia|rastrear|rastreo|en que va|seguimiento|mi codigo|codigo del pedido)\b/, 7]],
    cuenta: [[/\b(cuenta|registrarme|registro|contrasena|iniciar sesion|login)\b/, 5]],
    datos: [[/\b(mis datos|privacidad|seguro|segura|confidencial|copian|roban|comparten|mi diseno|secreto)\b/, 5]],
    alimentos: [[/\b(comida|alimento|alimentos|comer|cocina|vaso|plato|galletas|cortador)\b/, 5]],
    prohibido: [[/\b(arma|armas|pistola|municion|silenciador|droga|drogas)\b/, 9]],
    contacto: [[/\b(whatsapp|telefono|llamar|contacto|contactar|instagram|asesor|escribirles|correo|hablar con (alguien|una persona|un humano))\b/, 6]]
  };
  var FORMA = { saludo: 'florero', gracias: 'florero', identidad: 'florero', precio: 'monedas', minimo: 'monedas', barato: 'monedas', pago: 'monedas', demora: 'reloj', pedido: 'reloj', materiales: 'carrete', pla: 'carrete', petg: 'carrete', abs: 'llama', color: 'carrete',
    tpu: 'fuelle', flexible: 'fuelle', calor: 'llama', exterior: 'gota', resistencia: 'torre', envio: 'caja', nacional: 'caja', recoger: 'pin', ubicacion: 'pin', archivo: 'gema', diseno: 'gema', acabado: 'gema', garantia: 'gema', tamano: 'cubo', cantidad: 'piramide', repuesto: 'engranaje', que: 'engranaje',
    cancelar: 'reloj', cuenta: 'torre', datos: 'torre', alimentos: 'florero', prohibido: 'torre', contacto: 'pin' };

  function materialEn(t) { var m = t.match(/\b(pla|petg|abs|tpu)\b/); return m ? m[1] : null; }

  // «10 x 8 x 3 cm»: calcula un estimado con las mismas reglas del cotizador
  function medidasEn(t) {
    var m = t.match(/(\d+(?:[.,]\d+)?)\s*(?:mm|cm|m)?\s*(?:x|×|por)\s*(\d+(?:[.,]\d+)?)\s*(?:mm|cm|m)?(?:\s*(?:x|×|por)\s*(\d+(?:[.,]\d+)?))?\s*(mm|cm|m|centimetros|milimetros)?\b/);
    if (!m) return null;
    var d = [num(m[1]), num(m[2]), m[3] ? num(m[3]) : null];
    if (d[2] === null) d[2] = Math.min(d[0], d[1]);
    var u = m[4], k = u === 'mm' || u === 'milimetros' ? 1 : u === 'm' ? 1000 : u ? 10 : (Math.max.apply(null, d) > 25 ? 1 : 10);
    d = d.map(function (x) { return x * k; });
    return d.every(function (x) { return x >= 1 && x <= 2000; }) ? { mm: d, supuesta: !m[3] } : null;
  }
  function cm(mm) { return String(Math.round(mm) / 10).replace('.', ','); }

  function estimar(med, t, C, P) {
    var k = materialEn(t) || 'pla', q = t.replace(/(\d+(?:[.,]\d+)?)\s*(?:mm|cm|m)?\s*(?:x|×|por)[\d.,x× ]+(?:mm|cm|m)?/g, ' ').match(/\b(\d{1,3})\b/), n = q ? Math.max(1, Math.min(500, Number(q[1]))) : 1;
    var v = C.volumenMaximo, o = med.mm.slice().sort(function (a, b) { return b - a; }), tope = [v.x, v.y, v.z].sort(function (a, b) { return b - a; });
    var tam = med.mm.map(cm).join(' × ') + ' cm';
    if (o.some(function (x, i) { return x > tope[i]; })) return { tema: 'tamano', forma: 'medida', medidas: med.mm, texto: 'De ' + tam + ' no cabe de una sola vez, pero la podemos partir en secciones que encajan. Cotízala y te decimos cómo quedaría.',
      datos: { tipo: 'cifras', filas: [{ n: 'Lo más grande de una pieza', v: cm(v.x) + ' × ' + cm(v.y) + ' × ' + cm(v.z) + ' cm' }] }, acciones: [COTIZAR], sigue: ['¿Qué materiales tienen?', '¿Cuánto se demora?'] };
    var r = P.calcular({ volumenCm3: med.mm[0] * med.mm[1] * med.mm[2] / 1000 * C.factorRellenoCaja, material: k, calidad: 'estandar', acabado: 'ninguno', zona: 'recoger', relleno: 0.2, cantidad: n }, C);
    var a = cotizarEn(k, C); a.t = 'Ver el precio exacto'; a.u += '&largo=' + Math.round(med.mm[0]) + '&ancho=' + Math.round(med.mm[1]) + '&alto=' + Math.round(med.mm[2]);
    return { tema: 'precio', forma: 'medida', medidas: med.mm, texto: (n > 1 ? n + ' piezas' : 'Una pieza') + ' de ' + tam + (n > 1 ? ' costarían ' : ' costaría ') + 'unos ' + pesos(r.impresion) + ' en ' + C.materiales[k].nombre + ', sin envío.',
      datos: { tipo: 'cifras', filas: [{ n: 'Material por pieza', v: Math.max(1, Math.round(r.gramosUnidad)) + ' g' }, { n: 'Impresión', v: r.horasTotal < 1 ? 'Menos de 1 h' : 'Unas ' + Math.round(r.horasTotal) + ' h' }].concat(r.descuento ? [{ n: 'Descuento incluido', v: Math.round(r.descuento * 100) + ' %' }] : []) },
      nota: 'Es una idea del precio: depende de la forma. Con tu archivo sale más exacto.' + (r.ajusteMinimo ? ' Aquí ya aplica el pedido mínimo.' : '') + (med.supuesta ? ' El alto lo supuse yo.' : ''), acciones: [a], sigue: ['¿Y si pido 10?', '¿Cuánto vale el envío?', '¿Cuánto se demora?'] };
  }

  function responder(pregunta, C, P, antes) {
    var t = plano(pregunta);
    if (!t) return null;
    var cod = String(pregunta).toUpperCase().match(/\bEP-[A-Z0-9]{5}-[A-Z0-9]{5}\b/);
    if (cod) return { tema: 'pedido', forma: 'reloj', texto: 'Ese es el código de tu pedido. Ábrelo y mira en qué etapa va.', acciones: [{ t: 'Ver mi pedido', u: 'pedido.html#' + cod[0] }], sigue: ['¿Cuánto se demora?'] };
    var med = medidasEn(t);
    if (med && P && !TEMAS.prohibido[0][0].test(t)) return estimar(med, t, C, P);
    // «¿Y si pido 10?» después de un estimado
    var solo = t.match(/^(?:y )?(?:si )?(?:pido|son|quiero|necesito|por|para)?\s*(\d{1,3})(?: piezas| unidades)?$/);
    if (solo && antes && antes.medidas && P) return estimar({ mm: antes.medidas }, solo[1] + ' ' + (antes.material || ''), C, P);

    var mejor = null, puntos = 0;
    Object.keys(TEMAS).forEach(function (k) {
      var s = 0;
      TEMAS[k].forEach(function (r) { if (r[0].test(t)) s += r[1]; });
      if (s > puntos) { puntos = s; mejor = k; }
    });
    // Saludo con pregunta: gana la pregunta. Pregunta larga con una sola pista débil: mejor no adivinar.
    if (!mejor || puntos < 2 || ((mejor === 'saludo' || mejor === 'gracias') && t.split(' ').length > 5)) return null;
    var r = RESPUESTAS[mejor](C, P);
    r.tema = mejor; r.forma = FORMA[mejor];
    if (!r.acciones) r.acciones = [COTIZAR];
    return r;
  }

  function grados(m) { return Number((m.calor.match(/\d+/) || [0])[0]); }
  function barrasCalor(C, marca) {
    var ks = Object.keys(C.materiales), max = Math.max.apply(null, ks.map(function (k) { return grados(C.materiales[k]); }));
    return { tipo: 'barras', filas: ks.map(function (k) { var g = grados(C.materiales[k]); return { n: C.materiales[k].nombre, v: g + ' °C', f: g / max, si: marca === k }; }) };
  }
  function barrasPrecio(C) {
    var ks = Object.keys(C.materiales), max = Math.max.apply(null, ks.map(function (k) { return C.materiales[k].precioGramo; }));
    return { tipo: 'barras', filas: ks.map(function (k) { var p = C.materiales[k].precioGramo; return { n: C.materiales[k].nombre, v: pesos(p) + ' / g', f: p / max }; }) };
  }
  function ficha(k, frase) {
    return function (C) { var m = C.materiales[k]; return { texto: frase, datos: { tipo: 'cifras', filas: [{ n: 'Precio', v: pesos(m.precioGramo) + ' / g' }, { n: 'Aguanta', v: m.calor }, { n: 'Acabado', v: m.acabado }] }, acciones: [cotizarEn(k, C)], sigue: ['Comparar materiales', '¿Cuánto cuesta de 10 × 10 × 5 cm?'] }; };
  }
  function ejemplo(C, P, l, a, h) { return P.calcular({ volumenCm3: l * a * h * C.factorRellenoCaja, material: 'pla', calidad: 'estandar', acabado: 'ninguno', zona: 'recoger', relleno: 0.2, cantidad: 1 }, C).impresion; }

  var RESPUESTAS = {
    saludo: function () { return { texto: 'Hola. Cuéntame qué necesitas imprimir, o pregúntame por precios, materiales y envíos.', sigue: ['¿Cuánto cuesta?', '¿Qué material me sirve?', 'Se me rompió una pieza'] }; },
    gracias: function () { return { texto: 'Con gusto. Cuando quieras, sube tu archivo y miras el precio ahí mismo.', sigue: ['¿Cuánto se demora?', '¿Cuánto vale el envío?'] }; },
    identidad: function () { return { texto: 'Soy un asistente automático. Las piezas sí las revisa una persona, en nuestro taller de Bogotá.', sigue: ['¿Qué pueden imprimir?', '¿Cómo los contacto?'] }; },
    precio: function (C, P) {
      if (!P) return { texto: 'Depende del tamaño, el material y el relleno. Sube tu archivo y el precio aparece ahí mismo.', datos: barrasPrecio(C) };
      var e = [ejemplo(C, P, 5, 5, 1), ejemplo(C, P, 10, 10, 5), ejemplo(C, P, 15, 15, 15)], m = Math.max.apply(null, e);
      return { texto: 'Depende del tamaño. En PLA y sin envío, sería más o menos así:', datos: { tipo: 'barras', filas: [['5 × 5 × 1 cm', 0], ['10 × 10 × 5 cm', 1], ['15 × 15 × 15 cm', 2]].map(function (x) { return { n: x[0], v: pesos(e[x[1]]), f: e[x[1]] / m }; }) }, nota: 'Escríbeme tus medidas, por ejemplo «12 x 8 x 4 cm», y te calculo la tuya.', sigue: ['12 x 8 x 4 cm en PETG', '¿Hay descuento por cantidad?', '¿Cuánto vale el envío?'] };
    },
    barato: function (C) { return { texto: 'PLA es el más económico, y es el que da el mejor detalle. Este es el precio por gramo de cada material:', datos: barrasPrecio(C), acciones: [cotizarEn('pla', C)], sigue: ['¿Cuánto cuesta?', '¿Hay descuento por cantidad?'] }; },
    minimo: function (C) { return { texto: 'Puedes pedir desde una sola pieza. El pedido mínimo es de ' + pesos(C.pedidoMinimo) + ', sin envío.', sigue: ['¿Hay descuento por cantidad?', '¿Cuánto cuesta?'] }; },
    demora: function () { return { texto: 'La mayoría de piezas se imprimen en 1 a 3 días hábiles. Las grandes toman más. Con el valor final te damos la fecha.', sigue: ['¿Tienen envío express?', '12 x 8 x 4 cm'] }; },
    materiales: function (C) { return { texto: 'PLA para lo que se ve, PETG para lo que trabaja, ABS para el calor y TPU para lo que se dobla. Esto aguanta cada uno:', datos: barrasCalor(C), sigue: ['Va a estar al sol', 'Tiene que ser flexible', '¿Cuál es el más barato?'] }; },
    pla: ficha('pla', 'PLA da el mejor detalle y es el más económico. No lo dejes al sol ni dentro del carro.'),
    petg: ficha('petg', 'PETG es el más equilibrado: aguanta agua, sol y uso diario sin volverse quebradizo.'),
    abs: ficha('abs', 'ABS es el que más calor aguanta. Va bien cerca de motores y se puede lijar y pintar.'),
    tpu: ficha('tpu', 'TPU se dobla como el caucho y vuelve a su forma. Es para fundas, topes y empaques.'),
    calor: function (C) { return { texto: 'Para calor, ABS: aguanta hasta unos ' + grados(C.materiales.abs) + ' °C sin deformarse.', datos: barrasCalor(C, 'abs'), acciones: [cotizarEn('abs', C)], sigue: ['¿Y si es flexible?', '¿Cuánto cuesta?'] }; },
    exterior: function (C) { return { texto: 'Para sol y agua, PETG. Resiste la humedad y no se vuelve quebradizo con el uso.', datos: barrasCalor(C, 'petg'), acciones: [cotizarEn('petg', C)], sigue: ['¿Qué tanto aguanta?', '¿Cuánto cuesta?'] }; },
    flexible: function (C) { return { texto: 'Para eso está el TPU: se dobla como el caucho y vuelve a su forma.', datos: { tipo: 'cifras', filas: [{ n: 'Precio', v: pesos(C.materiales.tpu.precioGramo) + ' / g' }, { n: 'Sirve para', v: 'Fundas, topes, empaques' }] }, acciones: [cotizarEn('tpu', C)], sigue: ['¿Cuánto cuesta?', 'Comparar materiales'] }; },
    resistencia: function () { return { texto: 'PETG es el más equilibrado para piezas que trabajan. Con 20 % de relleno basta casi siempre; si va a cargar peso, súbelo a 50 % y usa paredes de 2 mm.', datos: { tipo: 'barras', filas: [{ n: 'Casi siempre', v: '20 %', f: 0.2 }, { n: 'Va a cargar peso', v: '50 % o más', f: 0.5, si: true }] }, sigue: ['¿Cuál es el material más fuerte?', '¿Cuánto cuesta?'] }; },
    envio: function (C) { var z = C.zonasEnvio; return { texto: 'En Bogotá te la llevamos a la puerta. Si prefieres recogerla, no cuesta nada.', datos: { tipo: 'cifras', filas: [{ n: 'Estándar', v: pesos(z.bogota.base) }, { n: 'Express', v: pesos(z.express.base) }, { n: 'Recoger', v: 'Gratis' }] }, nota: 'Precio desde, para paquetes de hasta 1 kg.', sigue: ['¿Envían a otras ciudades?', '¿Dónde recojo?', '¿Cuánto se demora?'] }; },
    nacional: function () { return { texto: 'Sí enviamos al resto del país, aunque todavía sin tarifa fija. Te confirmamos el valor por correo antes de cobrarte.', sigue: ['¿Cuánto vale el envío en Bogotá?', '¿Cómo pago?'] }; },
    recoger: function (C) { return { texto: 'Recoges gratis en Bogotá, por la zona de ' + C.origenRutas.nombre + '. Coordinamos el punto y la hora por correo.', sigue: ['¿Cuánto vale el envío?', '¿Cuánto se demora?'] }; },
    ubicacion: function (C) { return { texto: 'Estamos en el centro de Bogotá, por la ' + C.origenRutas.nombre + '. Si vas a recoger una pieza, coordinamos el punto y la hora.', acciones: [{ t: 'Ver el mapa', u: 'index.html#envios' }, COTIZAR], sigue: ['¿Puedo recoger mi pieza?', '¿Cómo los contacto?'] }; },
    archivo: function () { return { texto: 'Recibimos STL, OBJ, 3MF y STEP de hasta 10 MB. Con un STL el precio sale más exacto.', acciones: [{ t: 'Subir mi archivo', u: 'cotizar.html' }], sigue: ['No tengo archivo', '¿Qué hacen con mi diseño?'] }; },
    diseno: function () { return { texto: 'No necesitas archivo. Escribe las medidas aproximadas y cuéntanos la idea. El diseño se cobra aparte y te decimos cuánto antes de empezar.', acciones: [{ t: 'Contar mi idea', u: 'cotizar.html' }], sigue: ['¿Cuánto cuesta?', 'Se me rompió una pieza'] }; },
    tamano: function (C) { var v = C.volumenMaximo; return { texto: 'De una sola vez, hasta este tamaño. Si tu pieza es más grande, la partimos en secciones que encajan.', datos: { tipo: 'cifras', filas: [{ n: 'Largo', v: v.x / 10 + ' cm' }, { n: 'Ancho', v: v.y / 10 + ' cm' }, { n: 'Alto', v: v.z / 10 + ' cm' }] }, sigue: ['20 x 20 x 10 cm', '¿Qué materiales tienen?'] }; },
    color: function () { return { texto: 'Negro, blanco, gris, rojo, azul, verde y amarillo. Si quieres otro, escríbelo al cotizar y te decimos si lo conseguimos.', sigue: ['¿Se puede pintar?', '¿Qué materiales tienen?'] }; },
    acabado: function (C) { var a = C.acabados; return { texto: 'Se notan capas muy finas, de 0,12 a 0,28 mm. Si la quieres más lisa, la lijamos o la dejamos lista para pintar.', datos: { tipo: 'cifras', filas: [{ n: 'Soportes retirados', v: 'Incluido' }, { n: 'Lijado fino', v: '+' + a.lijado.recargo * 100 + ' %' }, { n: 'Lista para pintar', v: '+' + a.imprimado.recargo * 100 + ' %' }] }, sigue: ['¿Qué colores tienen?', '¿Cuánto cuesta?'] }; },
    cantidad: function (C) { var d = C.descuentos.slice().reverse(), m = d[d.length - 1].porcentaje; return { texto: 'Entre más pidas, menos vale cada una. El descuento se aplica solo al cotizar.', datos: { tipo: 'barras', filas: d.map(function (x) { return { n: 'Desde ' + x.desde + ' piezas', v: '−' + Math.round(x.porcentaje * 100) + ' %', f: x.porcentaje / m }; }) }, acciones: [{ t: 'Cotizar un lote', u: 'cotizar.html' }], sigue: ['25 llaveros de 5 x 3 x 0,4 cm', '¿Cuánto se demora?'] }; },
    repuesto: function () { return { texto: 'Eso es lo nuestro. Mide la pieza rota, tómale fotos y cuéntanos dónde va. Aunque esté partida, casi siempre sirve de muestra.', acciones: [{ t: 'Cotizar mi repuesto', u: 'cotizar.html' }], sigue: ['No tengo archivo', '¿Qué material aguanta más?', '¿Cuánto cuesta?'] }; },
    que: function () { return { texto: 'Repuestos, prototipos, soportes, regalos y series pequeñas. Un plástico fundido se va poniendo capa sobre capa hasta formar tu pieza.', sigue: ['Se me rompió una pieza', '¿Qué materiales tienen?', '¿Cuánto cuesta?'] }; },
    pago: function () { return { texto: 'Primero revisamos tu pieza y te enviamos el valor final con las formas de pago. No cobramos ni imprimimos hasta que lo apruebes.', nota: 'Si te escriben desde otra cuenta pidiendo un pago, no pagues y avísanos.', sigue: ['¿Cuánto cuesta?', '¿Puedo cancelar?'] }; },
    garantia: function () { return { texto: 'Si llega con un defecto nuestro, respondemos. Escríbenos con tu código y una foto de la pieza y del empaque.', acciones: [{ t: 'Escribir por Instagram', ig: true }], sigue: ['¿Cómo veo mi pedido?', '¿Puedo cancelar?'] }; },
    cancelar: function () { return { texto: 'Antes de imprimir, sí: escríbenos con tu código. Cuando la pieza ya se está haciendo a tu medida, no se puede deshacer.', acciones: [{ t: 'Escribir por Instagram', ig: true }, { t: 'Ver mi pedido', u: 'pedido.html' }], sigue: ['¿Cuánto se demora?'] }; },
    pedido: function () { return { texto: 'Con tu código, el que empieza por EP, ves en qué etapa va y el número de guía. También lo puedes pegar aquí.', acciones: [{ t: 'Ver mi pedido', u: 'pedido.html' }], sigue: ['¿Cuánto se demora?', '¿Cómo los contacto?'] }; },
    cuenta: function () { return { texto: 'No necesitas cuenta para cotizar. Sirve si pides seguido: guarda tus direcciones y todos tus pedidos.', acciones: [{ t: 'Mi cuenta', u: 'cuenta.html' }, COTIZAR], sigue: ['¿Mis datos están seguros?'] }; },
    datos: function () { return { texto: 'Tus datos están seguros. Usamos tu diseño solo para imprimir tu pedido: no lo compartimos ni lo vendemos, y lo borramos cuando nos lo pidas.', acciones: [{ t: 'Ver Tus datos', u: 'privacidad.html' }, COTIZAR], sigue: ['¿Qué archivos reciben?'] }; },
    alimentos: function () { return { texto: 'Depende del material y del acabado, porque entre las capas queda comida. Cuéntanos el uso al cotizar y lo revisamos antes de imprimir.', sigue: ['¿Qué materiales tienen?', '¿Cómo los contacto?'] }; },
    prohibido: function () { return { texto: 'Eso no lo imprimimos. Si tienes otra pieza en mente, con gusto te ayudamos.', sigue: ['¿Qué pueden imprimir?'] }; },
    contacto: function () { return { texto: 'Escríbenos por Instagram y te contesta una persona. Si ya tienes la pieza clara, cotizar es más rápido.', acciones: [{ t: 'Escribir por Instagram', ig: true }, COTIZAR], sigue: ['¿Dónde están?'] }; }
  };
  var NOSE = { tema: 'nose', forma: 'florero', texto: 'Eso prefiero que lo mire una persona. Cuéntalo en la cotización y te respondemos por correo, sin cobrarte nada.', acciones: [COTIZAR, { t: 'Escribir por Instagram', ig: true }], sigue: ['¿Qué pueden imprimir?', '¿Cuánto cuesta?', '¿Cómo los contacto?'] };

  var api = { responder: responder, plano: plano, medidasEn: medidasEn, materialEn: materialEn, TEMAS: Object.keys(TEMAS), FORMA: FORMA, NOSE: NOSE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EPCerebro = Object.freeze(api);
})(this);
