/*
 * Rutas en Bogotá sin APIs ni mapas externos.
 *
 * Bogotá tiene una nomenclatura en cuadrícula: las calles van de oriente a
 * occidente y crecen hacia el norte; las carreras van de sur a norte y crecen
 * hacia el occidente. "Calle 72 # 10-34" está sobre la calle 72, a la altura
 * de la carrera 10. Con eso basta para ubicar una dirección en un plano.
 *
 * La ruta se calcula con Dijkstra sobre la red de avenidas principales
 * (las avenidas rápidas pesan menos y cada giro tiene un pequeño costo).
 * Nada de lo que escribe la persona sale del navegador.
 */
(function (root) {
  'use strict';

  // ---------- Red de avenidas (coordenadas = número de carrera / calle) ----------
  var CALLES = [-60, -40, -22, 1, 6, 13, 19, 26, 45, 53, 63, 72, 80, 100, 116, 127, 147, 170];
  var CARRERAS = [3, 7, 10, 14, 19, 30, 45, 50, 68, 72, 86, 100];
  var RAPIDAS_CALLE = { '-22': 1, 13: 1, 26: 1, 80: 1, 100: 1, 170: 1 };
  var RAPIDAS_CARRERA = { 14: 1, 30: 1, 45: 1, 68: 1, 72: 1 };
  var NOMBRE_CALLE = {
    '-60': 'Calle 60 Sur', '-40': 'Calle 40 Sur', '-22': 'Av. Primero de Mayo', 1: 'Calle 1', 6: 'Calle 6',
    13: 'Calle 13', 19: 'Calle 19', 26: 'Av. El Dorado', 80: 'Calle 80', 100: 'Calle 100', 170: 'Calle 170'
  };
  var NOMBRE_CARRERA = {
    7: 'Carrera Séptima', 14: 'Av. Caracas', 30: 'NQS', 45: 'Autopista Norte', 68: 'Av. 68',
    72: 'Av. Boyacá', 86: 'Av. Ciudad de Cali'
  };
  var VEL_RAPIDA = 1.8, VEL_NORMAL = 1, COSTO_GIRO = 1.5, KM_POR_UNIDAD = 0.1;
  var LIMITES = { calleMin: -95, calleMax: 200, carreraMin: -15, carreraMax: 140 };

  function nombreCalle(n) { return NOMBRE_CALLE[n] || (n < 0 ? 'Calle ' + (-n) + ' Sur' : 'Calle ' + n); }
  function nombreCarrera(n) { return NOMBRE_CARRERA[n] || (n < 0 ? 'Carrera ' + (-n) + ' Este' : 'Carrera ' + n); }

  // ---------- Lector de direcciones ----------
  var AVENIDAS = [
    [/\b(av(enida)?\.?\s*)?caracas\b/, 'carrera', 14],
    [/\b(av(enida)?\.?\s*)?boyaca\b/, 'carrera', 72],
    [/\b(av(enida)?\.?\s*)?(nqs|norte quito sur)\b/, 'carrera', 30],
    [/\bautopista norte\b/, 'carrera', 45],
    [/\b(av(enida)?\.?\s*)?(ciudad de )?cali\b/, 'carrera', 86],
    [/\b(av(enida)?\.?\s*)?(carrera )?septima\b/, 'carrera', 7],
    [/\b(av(enida)?\.?\s*)?(el )?dorado\b/, 'calle', 26],
    [/\bav(enida)?\.?\s*(primero|1) de mayo\b/, 'calle', -22]
  ];
  var RE_CALLE = /^(avenida calle|av\.? calle|av\.? cl|ac|calle|cll|clle|cl|diagonal|diag|dg)\.?\s*/;
  var RE_CARRERA = /^(avenida carrera|av\.? carrera|av\.? cra|av\.? kr|ak|carrera|cra|kra|kr|cr|transversal|trans|tv|tr)\.?\s*/;
  var RE_NUM = /^(\d{1,3})\s*([a-h](?![a-z]))?\s*(bis)?\s*([a-h](?![a-z]))?\s*(sur|este)?/;

  function sinTildes(s) { return s.normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function letra(l) { return l ? (l.charCodeAt(0) - 96) * 0.15 : 0; } // "72A" queda entre la 72 y la 73

  function leerDireccion(texto) {
    var s = sinTildes(String(texto || '').toLowerCase()).replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!s) return { ok: false, error: 'Escribe una dirección, por ejemplo Calle 72 # 10-34.' };
    var sur = /\bsur\b/.test(s), este = /\beste\b/.test(s);

    var tipo = null, n1 = null, resto = s, sufijo = '';
    var m = s.match(RE_CALLE);
    if (m) tipo = 'calle';
    else if ((m = s.match(RE_CARRERA))) tipo = 'carrera';
    if (m) {
      resto = s.slice(m[0].length);
      var num = resto.match(RE_NUM);
      if (!num) return { ok: false, error: 'Falta el número de la ' + tipo + '. Ejemplo: ' + (tipo === 'calle' ? 'Calle 72 # 10-34.' : 'Carrera 15 # 93-60.') };
      n1 = Number(num[1]) + letra(num[2]) + (num[3] ? 0.07 : 0);
      sufijo = (num[2] ? num[2].toUpperCase() : '') + (num[3] ? ' Bis' : '') + (num[4] ? ' ' + num[4].toUpperCase() : '');
      resto = resto.slice(num[0].length);
    } else {
      for (var i = 0; i < AVENIDAS.length; i++) {
        var a = s.match(AVENIDAS[i][0]);
        if (a && a.index === 0) { tipo = AVENIDAS[i][1]; n1 = AVENIDAS[i][2]; resto = s.slice(a[0].length); break; }
      }
    }
    if (!tipo) return { ok: false, error: 'Empieza con el tipo de vía: Calle, Carrera, Diagonal, Transversal o Avenida.' };

    var placa = resto.match(/(#|no\.?|n°|nº|numero)?\s*(\d{1,3})\s*([a-h](?![a-z]))?\s*(bis)?\s*[-–]\s*(\d{1,3})/);
    if (!placa) return { ok: false, error: 'Falta la placa. Escríbela así: # 10-34.' };
    var n2 = Number(placa[2]) + letra(placa[3]);
    var adelanto = Number(placa[5]) / 100; // los metros después de la esquina

    var calle, carrera;
    if (tipo === 'calle') { calle = n1; carrera = n2 + adelanto; }
    else { carrera = n1; calle = n2 + adelanto; }
    if (sur) calle = -calle;
    if (este) carrera = -carrera;

    if (calle < LIMITES.calleMin || calle > LIMITES.calleMax || carrera < LIMITES.carreraMin || carrera > LIMITES.carreraMax) {
      return { ok: false, fuera: true, error: 'Esa dirección parece estar fuera del área urbana de Bogotá. Te cotizamos el envío por correo.' };
    }
    var nombre = (tipo === 'calle' ? 'Calle ' : 'Carrera ') + Math.floor(Math.abs(n1)) + sufijo + (tipo === 'calle' ? (sur ? ' Sur' : '') : (este ? ' Este' : '')) +
      ' # ' + placa[2] + (placa[3] ? placa[3].toUpperCase() : '') + '-' + placa[5];
    return { ok: true, tipo: tipo, calle: calle, carrera: carrera, texto: nombre };
  }

  // ---------- Dijkstra sobre la red ----------
  function id(i, j) { return i * CALLES.length + j; } // i: índice de carrera, j: índice de calle

  function dijkstra(oi, oj) {
    var N = CARRERAS.length * CALLES.length;
    var costo = new Float64Array(N * 4).fill(Infinity), previo = new Int32Array(N * 4).fill(-1), hecho = new Uint8Array(N * 4);
    var mejor = new Float64Array(N).fill(Infinity), mejorEstado = new Int32Array(N).fill(-1);
    // dir: 0 = norte, 1 = sur, 2 = occidente, 3 = oriente; estado = nodo * 4 + dir
    var inicio = id(oi, oj);
    for (var d = 0; d < 4; d++) costo[inicio * 4 + d] = 0;
    for (;;) {
      var u = -1, cu = Infinity;
      for (var k = 0; k < N * 4; k++) if (!hecho[k] && costo[k] < cu) { cu = costo[k]; u = k; }
      if (u < 0) break;
      hecho[u] = 1;
      var nodo = u >> 2, dirU = u & 3, i = Math.floor(nodo / CALLES.length), j = nodo % CALLES.length;
      if (cu < mejor[nodo]) { mejor[nodo] = cu; mejorEstado[nodo] = u; }
      var vecinos = [[i, j + 1, 0], [i, j - 1, 1], [i + 1, j, 2], [i - 1, j, 3]];
      for (var v = 0; v < 4; v++) {
        var ni = vecinos[v][0], nj = vecinos[v][1], dir = vecinos[v][2];
        if (ni < 0 || nj < 0 || ni >= CARRERAS.length || nj >= CALLES.length) continue;
        var largo, rapida;
        if (dir < 2) { largo = Math.abs(CALLES[nj] - CALLES[j]); rapida = RAPIDAS_CARRERA[CARRERAS[i]]; }
        else { largo = Math.abs(CARRERAS[ni] - CARRERAS[i]); rapida = RAPIDAS_CALLE[CALLES[j]]; }
        var c = cu + largo / (rapida ? VEL_RAPIDA : VEL_NORMAL) + (u !== inicio * 4 + dirU || cu > 0 ? (dir !== dirU ? COSTO_GIRO : 0) : 0);
        var s2 = id(ni, nj) * 4 + dir;
        if (c < costo[s2]) { costo[s2] = c; previo[s2] = u; }
      }
    }
    return { mejor: mejor, mejorEstado: mejorEstado, previo: previo };
  }

  function indiceCercano(lista, valor) {
    var b = 0;
    for (var k = 1; k < lista.length; k++) if (Math.abs(lista[k] - valor) < Math.abs(lista[b] - valor)) b = k;
    return b;
  }

  function simplificar(pts) {
    var r = [pts[0]];
    for (var k = 1; k < pts.length; k++) {
      var a = r[r.length - 1], b = pts[k];
      if (a[0] === b[0] && a[1] === b[1]) continue;
      if (r.length >= 2) {
        var z = r[r.length - 2];
        if ((z[0] === a[0] && a[0] === b[0]) || (z[1] === a[1] && a[1] === b[1])) { r[r.length - 1] = b; continue; }
      }
      r.push(b);
    }
    return r;
  }

  // Devuelve la ruta como lista de puntos [carrera, calle], los km y las vías usadas
  function trazarRuta(origen, destino) {
    var oi = indiceCercano(CARRERAS, origen.carrera), oj = indiceCercano(CALLES, origen.calle);
    var D = dijkstra(oi, oj);

    // Elige el nodo de la red desde el que el último tramo (por calles locales) es más barato
    var mejorNodo = -1, mejorCosto = Infinity;
    for (var i = 0; i < CARRERAS.length; i++) for (var j = 0; j < CALLES.length; j++) {
      var n = id(i, j);
      var local = Math.abs(CARRERAS[i] - destino.carrera) + Math.abs(CALLES[j] - destino.calle);
      var c = D.mejor[n] + local / VEL_NORMAL * 1.15;
      if (c < mejorCosto) { mejorCosto = c; mejorNodo = n; }
    }

    var camino = [];
    for (var s = D.mejorEstado[mejorNodo]; s >= 0; s = D.previo[s]) {
      var nodo = s >> 2;
      camino.push([CARRERAS[Math.floor(nodo / CALLES.length)], CALLES[nodo % CALLES.length]]);
    }
    camino.reverse();

    var pts = [[origen.carrera, origen.calle], camino[0]].concat(camino.slice(1));
    var ultimo = camino[camino.length - 1];
    // Último tramo: llega a la vía de la dirección y la recorre hasta la placa
    if (destino.tipo === 'calle') pts.push([ultimo[0], destino.calle]);
    else pts.push([destino.carrera, ultimo[1]]);
    pts.push([destino.carrera, destino.calle]);
    pts = simplificar(pts);

    var largo = 0, vias = [];
    for (var k = 1; k < pts.length; k++) {
      var a = pts[k - 1], b = pts[k], tramo = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
      largo += tramo;
      if (tramo < 4) continue;
      var nombre = a[0] === b[0] ? nombreCarrera(Math.round(a[0])) : nombreCalle(Math.round(a[1]));
      if (vias[vias.length - 1] !== nombre) vias.push(nombre);
    }
    return { puntos: pts, km: largo * KM_POR_UNIDAD, vias: vias };
  }

  var API = {
    leerDireccion: leerDireccion, trazarRuta: trazarRuta,
    CALLES: CALLES, CARRERAS: CARRERAS, RAPIDAS_CALLE: RAPIDAS_CALLE, RAPIDAS_CARRERA: RAPIDAS_CARRERA,
    nombreCalle: nombreCalle, nombreCarrera: nombreCarrera, LIMITES: LIMITES
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.EPRuta = Object.freeze(API);
})(this);
