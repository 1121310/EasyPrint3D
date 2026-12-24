/* EasyPrint3D — generador de códigos QR propio (modo byte, corrección L, versiones 1 a 10).
   La clave de la verificación en dos pasos es secreta: se dibuja aquí y nunca pasa por un servicio externo. */
(function (root) {
  'use strict';
  // Por versión: palabras de corrección por bloque y tamaño de datos de cada bloque
  var EC = [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18];
  var BLOQUES = [0, [19], [34], [55], [80], [108], [68, 68], [78, 78], [97, 97], [116, 116], [68, 68, 69, 69]];
  var CENTROS = [0, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  var EXP = [], LOG = [];
  for (var i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 285; }
  function mul(a, b) { return a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0; }

  function correccion(datos, n) { // Reed-Solomon
    var g = [1], r = [], i, j;
    for (i = 0; i < n; i++) { var h = g.concat(0); for (j = 0; j < g.length; j++) h[j + 1] ^= mul(g[j], EXP[i]); g = h; }
    for (i = 0; i < n; i++) r.push(0);
    datos.forEach(function (d) { var f = d ^ r.shift(); r.push(0); for (var k = 0; k < n; k++) r[k] ^= mul(g[k + 1], f); });
    return r;
  }
  function bch(v, poli, grado) { var d = v << grado; for (var i = 31; i >= grado; i--) if (d >>> i & 1) d ^= poli << (i - grado); return v << grado | d; }
  var MASCARAS = [
    function (f, c) { return (f + c) % 2 === 0; }, function (f) { return f % 2 === 0; }, function (f, c) { return c % 3 === 0; }, function (f, c) { return (f + c) % 3 === 0; },
    function (f, c) { return ((f >> 1) + Math.floor(c / 3)) % 2 === 0; }, function (f, c) { return f * c % 2 + f * c % 3 === 0; },
    function (f, c) { return (f * c % 2 + f * c % 3) % 2 === 0; }, function (f, c) { return ((f + c) % 2 + f * c % 3) % 2 === 0; }];

  function castigo(m) { // qué tan difícil es de leer: se elige la máscara con menos
    var n = m.length, p = 0, oscuros = 0, f, c;
    for (var eje = 0; eje < 2; eje++) for (f = 0; f < n; f++) {
      var linea = '';
      for (c = 0; c < n; c++) linea += (eje ? m[c][f] : m[f][c]) ? '1' : '0';
      (linea.match(/0{5,}|1{5,}/g) || []).forEach(function (t) { p += t.length - 2; });
      for (c = 0; c + 11 <= n; c++) { var t = linea.substr(c, 11); if (t === '10111010000' || t === '00001011101') p += 40; }
      if (!eje) oscuros += linea.split('1').length - 1;
    }
    for (f = 0; f < n - 1; f++) for (c = 0; c < n - 1; c++) if (m[f][c] === m[f][c + 1] && m[f][c] === m[f + 1][c] && m[f][c] === m[f + 1][c + 1]) p += 3;
    return p + Math.floor(Math.abs(oscuros * 20 / (n * n) - 10)) * 10;
  }

  // Devuelve una matriz de true (oscuro) y false
  function generar(texto) {
    var b = Array.from(new TextEncoder().encode(texto)), v = 0, cap;
    do { v++; if (v > 10) throw new Error('Texto demasiado largo para el QR'); cap = BLOQUES[v].reduce(function (s, q) { return s + q; }, 0); } while (b.length + (v > 9 ? 3 : 2) > cap);
    var bits = '0100' + b.length.toString(2).padStart(v > 9 ? 16 : 8, '0') + b.map(function (o) { return o.toString(2).padStart(8, '0'); }).join('');
    bits += '0000'; bits = bits.slice(0, cap * 8);
    while (bits.length % 8) bits += '0';
    var datos = bits.match(/.{8}/g).map(function (o) { return parseInt(o, 2); });
    for (var k = 0; datos.length < cap; k++) datos.push(k % 2 ? 17 : 236);
    var pos = 0, partes = BLOQUES[v].map(function (n) { var d = datos.slice(pos, pos += n); return { d: d, e: correccion(d, EC[v]) }; }), todo = [], j;
    for (j = 0; j < 200; j++) partes.forEach(function (q) { if (j < q.d.length) todo.push(q.d[j]); });
    for (j = 0; j < EC[v]; j++) partes.forEach(function (q) { todo.push(q.e[j]); });
    var flujo = todo.map(function (o) { return o.toString(2).padStart(8, '0'); }).join('');

    var n = 17 + 4 * v, base = [], fijo = [], f, c;
    for (f = 0; f < n; f++) { base.push(new Array(n).fill(false)); fijo.push(new Array(n).fill(false)); }
    function pon(f, c, x) { if (f >= 0 && c >= 0 && f < n && c < n) { base[f][c] = !!x; fijo[f][c] = true; } }
    for (k = 0; k < n; k++) { pon(6, k, k % 2 === 0); pon(k, 6, k % 2 === 0); }
    CENTROS[v].forEach(function (y) { CENTROS[v].forEach(function (z) {
      if ((y === 6 && (z === 6 || z === n - 7)) || (y === n - 7 && z === 6)) return;
      for (var a = -2; a < 3; a++) for (var q = -2; q < 3; q++) pon(y + a, z + q, Math.max(Math.abs(a), Math.abs(q)) !== 1);
    }); });
    [[3, 3], [3, n - 4], [n - 4, 3]].forEach(function (o) { for (var a = -4; a < 5; a++) for (var q = -4; q < 5; q++) { var r = Math.max(Math.abs(a), Math.abs(q)); pon(o[0] + a, o[1] + q, r !== 2 && r !== 4); } });
    if (v > 6) { var ver = bch(v, 0x1F25, 12); for (k = 0; k < 18; k++) { var on = ver >> k & 1, l = Math.floor(k / 3), t = n - 11 + k % 3; pon(l, t, on); pon(t, l, on); } }
    function formato(mascara) {
      var w = bch(8 | mascara, 0x537, 10) ^ 0x5412;
      for (var k = 0; k < 15; k++) {
        var on = w >> k & 1;
        if (k < 6) pon(k, 8, on); else if (k < 8) pon(k + 1, 8, on); else if (k === 8) pon(8, 7, on); else pon(8, 14 - k, on);
        if (k < 8) pon(8, n - 1 - k, on); else pon(n - 15 + k, 8, on);
      }
      pon(n - 8, 8, true);
    }
    formato(0);
    k = 0;
    var libres = [];
    for (c = n - 1; c > 0; c -= 2) {
      if (c === 6) c--;
      for (var s = 0; s < n; s++) for (var d = 0; d < 2; d++) {
        f = (c + 1 & 2) ? s : n - 1 - s;
        if (!fijo[f][c - d]) { libres.push([f, c - d, flujo[k] === '1']); k++; }
      }
    }
    // La dirección alterna en cada par de columnas, empezando hacia arriba
    var mejor = null, menos = Infinity;
    MASCARAS.forEach(function (M, i) {
      formato(i);
      var m = base.map(function (r) { return r.slice(); });
      libres.forEach(function (o) { m[o[0]][o[1]] = o[2] !== M(o[0], o[1]); });
      var p = castigo(m);
      if (p < menos) { menos = p; mejor = m; }
    });
    return mejor;
  }

  function dibujar(svg, texto) {
    var m = generar(texto), n = m.length, d = '';
    m.forEach(function (r, f) { r.forEach(function (x, c) { if (x) d += 'M' + (c + 4) + ' ' + (f + 4) + 'h1v1h-1z'; }); });
    svg.setAttribute('viewBox', '0 0 ' + (n + 8) + ' ' + (n + 8));
    svg.textContent = '';
    var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  var API = { generar: generar, dibujar: dibujar };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.EPQr = Object.freeze(API);
})(this);
