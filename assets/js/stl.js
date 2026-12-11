/*
 * Lee un archivo STL en el navegador (sin enviarlo a ningún servidor) y
 * calcula su volumen y medidas. Se asume que el modelo está en milímetros.
 */
(function (root) {
  'use strict';

  var MAX_TRIANGULOS = 5000000;

  // conGeometria: además devuelve los vértices (Float32Array, 9 valores por triángulo) para el visor 3D
  function analizarSTL(buffer, conGeometria) {
    var u8 = new Uint8Array(buffer);
    var dv = new DataView(buffer);
    var binario = u8.length >= 84 && 84 + 50 * dv.getUint32(80, true) === u8.length;
    var acum = { vol: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], n: 0 };
    var geo = [];  // para STL en texto (tamaño desconocido)
    var geoBin = null;

    function punto(x, y, z) {
      if (x < acum.min[0]) acum.min[0] = x; if (x > acum.max[0]) acum.max[0] = x;
      if (y < acum.min[1]) acum.min[1] = y; if (y > acum.max[1]) acum.max[1] = y;
      if (z < acum.min[2]) acum.min[2] = z; if (z > acum.max[2]) acum.max[2] = z;
    }
    function triangulo(a, b, c) {
      // volumen con signo del tetraedro (origen, a, b, c)
      acum.vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) -
                   a[1] * (b[0] * c[2] - b[2] * c[0]) +
                   a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
      punto(a[0], a[1], a[2]); punto(b[0], b[1], b[2]); punto(c[0], c[1], c[2]);
      if (conGeometria) {
        if (geoBin) geoBin.set([a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]], acum.n * 9);
        else geo.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      }
      acum.n++;
    }

    if (binario) {
      var total = dv.getUint32(80, true);
      if (total > MAX_TRIANGULOS) throw new Error('El modelo tiene demasiados triángulos para analizarlo aquí.');
      if (conGeometria) geoBin = new Float32Array(total * 9);
      for (var i = 0; i < total; i++) {
        var o = 84 + i * 50 + 12;
        var v = [];
        for (var k = 0; k < 3; k++) {
          v.push([dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)]);
          o += 12;
        }
        triangulo(v[0], v[1], v[2]);
      }
    } else {
      var texto = new TextDecoder('utf-8', { fatal: false }).decode(u8);
      var re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g;
      var m, buf = [];
      while ((m = re.exec(texto)) !== null) {
        buf.push([parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])]);
        if (buf.length === 3) { triangulo(buf[0], buf[1], buf[2]); buf = []; }
        if (acum.n > MAX_TRIANGULOS) throw new Error('El modelo tiene demasiados triángulos para analizarlo aquí.');
      }
    }

    if (!acum.n) throw new Error('No encontramos triángulos en el archivo.');
    var dims = [0, 1, 2].map(function (j) { return acum.max[j] - acum.min[j]; });
    if (dims.some(function (d) { return !isFinite(d); })) throw new Error('El archivo tiene coordenadas inválidas.');

    return {
      triangulos: acum.n,
      volumenCm3: Math.abs(acum.vol) / 1000,
      medidasMm: { x: dims[0], y: dims[1], z: dims[2] },
      min: acum.min.slice(), max: acum.max.slice(),
      vertices: conGeometria ? (geoBin || new Float32Array(geo)) : null
    };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { analizarSTL: analizarSTL };
  else root.EPStl = Object.freeze({ analizarSTL: analizarSTL });
})(this);
