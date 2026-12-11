/*
 * Cálculo del precio estimado. Función pura: recibe los datos y la
 * configuración (config.js) y devuelve el desglose.
 */
(function (root) {
  'use strict';

  // Solo claves propias: evita que '__proto__' o 'constructor' pasen como opción
  function propio(obj, clave) {
    return Object.prototype.hasOwnProperty.call(obj, clave) ? obj[clave] : null;
  }

  function redondear(valor) { return Math.round(valor / 100) * 100; }

  function calcular(p, C) {
    var mat = propio(C.materiales, p.material);
    var cal = propio(C.calidades, p.calidad);
    var aca = propio(C.acabados, p.acabado);
    var zona = propio(C.zonasEnvio, p.zona);
    if (!mat || !cal || !aca || !zona) throw new Error('Opción no válida');

    var relleno = Math.min(1, Math.max(0.05, p.relleno));
    var cantidad = Math.max(1, Math.floor(p.cantidad));
    var fw = C.fraccionParedes;

    var cm3Material = p.volumenCm3 * (fw + (1 - fw) * relleno);
    var gramos = cm3Material * mat.densidad;
    var horas = gramos / cal.gramosHora;

    var unidad = (gramos * mat.precioGramo * cal.factor + horas * C.precioHoraMaquina) * (1 + aca.recargo);
    var bruto = unidad * cantidad;

    var desc = 0;
    for (var i = 0; i < C.descuentos.length; i++) {
      if (cantidad >= C.descuentos[i].desde) { desc = C.descuentos[i].porcentaje; break; }
    }
    var impresion = bruto * (1 - desc) + C.cargoPreparacion;
    var ajusteMinimo = Math.max(0, C.pedidoMinimo - impresion);
    impresion += ajusteMinimo;

    var pesoKg = (gramos * cantidad + C.pesoEmpaque) / 1000;
    var porConfirmar = zona.publico === false;
    var envio = porConfirmar ? 0 : zona.base + Math.ceil(Math.max(0, pesoKg - 1)) * zona.kgExtra;

    return {
      gramosUnidad: gramos,
      horasUnidad: horas,
      horasTotal: horas * cantidad,
      pesoKg: pesoKg,
      precioUnidad: redondear(impresion / cantidad),
      descuento: desc,
      ahorro: redondear(bruto * desc),
      ajusteMinimo: redondear(ajusteMinimo),
      impresion: redondear(impresion),
      envio: redondear(envio),
      envioPorConfirmar: porConfirmar,
      diasEnvio: porConfirmar ? 'Te lo confirmamos por correo' : zona.dias,
      total: redondear(impresion) + redondear(envio)
    };
  }

  function volumenDesdeMedidas(xMm, yMm, zMm, C) {
    return (xMm * yMm * zMm / 1000) * C.factorRellenoCaja;
  }

  function cabeEnImpresora(m, C) {
    var lim = [C.volumenMaximo.x, C.volumenMaximo.y, C.volumenMaximo.z].sort(function (a, b) { return a - b; });
    var dim = [m.x, m.y, m.z].sort(function (a, b) { return a - b; });
    return dim[0] <= lim[0] && dim[1] <= lim[1] && dim[2] <= lim[2];
  }

  var API = { calcular: calcular, volumenDesdeMedidas: volumenDesdeMedidas, cabeEnImpresora: cabeEnImpresora };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.EPPrecio = Object.freeze(API);
})(this);
