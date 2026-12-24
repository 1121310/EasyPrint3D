/* EasyPrint3D — la pieza que se abre por capas al bajar la página. WebGL2 propio, sin librerías.
   Es una perilla cortada en rebanadas: las de afuera son tapas, las de adentro muestran paredes y relleno. */
(function () {
  'use strict';
  var seccion = document.getElementById('despiece'), lienzo = document.getElementById('despiece-lienzo');
  if (!seccion || !lienzo) return;
  var textos = seccion.querySelectorAll('[data-momento]');
  var reducir = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var gl = lienzo.getContext('webgl2', { antialias: true, alpha: true });
  if (!gl || reducir) seccion.classList.add('despiece--quieto');
  if (!gl) { lienzo.hidden = true; return; }

  function s(t, src) { var x = gl.createShader(t); gl.shaderSource(x, src); gl.compileShader(x); return x; }
  var pr = gl.createProgram();
  gl.attachShader(pr, s(gl.VERTEX_SHADER, '#version 300 es\nin vec3 p;in vec3 n;uniform mat4 m;uniform mat3 g;uniform float dy;uniform float ga;out vec3 N;out float Y;void main(){float c=cos(ga),k=sin(ga);mat3 r=mat3(c,0.,-k,0.,1.,0.,k,0.,c);vec3 q=r*p;Y=p.y;N=g*(r*n);gl_Position=m*vec4(q+vec3(0.,dy,0.),1.);}'));
  gl.attachShader(pr, s(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;in vec3 N;in float Y;uniform vec3 c;uniform float luz;out vec4 o;void main(){vec3 n=normalize(N);if(!gl_FrontFacing)n=-n;float w=Y*42.;float k=clamp(1.-fwidth(w)*1.3,0.,1.)*(1.-abs(n.y));float f=fract(w)*2.-1.;' +
    'float l=max(dot(n,normalize(vec3(-.5,.75,.6))),0.);float l2=max(dot(n,normalize(vec3(.9,.1,.3))),0.);vec3 q=c*(.42+.6*l+.15*l2)*(1.-.24*k*pow(abs(f),5.))*luz;o=vec4(q,1.);}'));
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { lienzo.hidden = true; return; }
  gl.useProgram(pr);
  var U = {}; ['m', 'g', 'dy', 'ga', 'c', 'luz'].forEach(function (k) { U[k] = gl.getUniformLocation(pr, k); });

  var H = 0.13, CAPAS = 9, TAU = Math.PI * 2;
  function R(a) { return 0.96 + 0.055 * Math.cos(8 * a); }
  function hueco() { return 0.27; }
  function Malla() { this.d = []; }
  Malla.prototype.cara = function (a, b, c, d) {
    var u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    var n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], L = Math.hypot(n[0], n[1], n[2]) || 1, me = this.d;
    [a, b, c, a, c, d].forEach(function (q) { me.push(q[0], q[1], q[2], n[0] / L, n[1] / L, n[2] / L); });
  };
  Malla.prototype.anillo = function (fuera, dentro) {
    var N = 160;
    for (var i = 0; i < N; i++) {
      var a = i / N * TAU, b = (i + 1) / N * TAU, p = function (r, t, y) { return [Math.cos(t) * r(t), y, Math.sin(t) * r(t)]; };
      this.cara(p(dentro, a, H), p(dentro, b, H), p(fuera, b, H), p(fuera, a, H));
      this.cara(p(dentro, a, 0), p(dentro, b, 0), p(fuera, b, 0), p(fuera, a, 0));
      this.cara(p(fuera, a, 0), p(fuera, a, H), p(fuera, b, H), p(fuera, b, 0));
      this.cara(p(dentro, a, 0), p(dentro, a, H), p(dentro, b, H), p(dentro, b, 0));
    }
    return this;
  };
  Malla.prototype.relleno = function () {
    var g = 0.014, me = this;
    for (var z = -0.92; z < 0.95; z += 0.155) for (var x = -1; x < 1; x += 0.03) {
      var x2 = x + 0.03, z1 = z + 0.038 * Math.sin(x * 13), z2 = z + 0.038 * Math.sin(x2 * 13);
      var dentro = [[x, z1], [x2, z2]].every(function (q) { var r = Math.hypot(q[0], q[1]); return r < R(Math.atan2(q[1], q[0])) - 0.05 && r > hueco() + 0.05; });
      if (!dentro) continue;
      me.cara([x, H, z1 - g], [x2, H, z2 - g], [x2, H, z2 + g], [x, H, z1 + g]);
      me.cara([x, 0, z1 + g], [x, H, z1 + g], [x2, H, z2 + g], [x2, 0, z2 + g]);
      me.cara([x, 0, z1 - g], [x, H, z1 - g], [x2, H, z2 - g], [x2, 0, z2 - g]);
    }
    return this;
  };
  Malla.prototype.lista = function () {
    var v = gl.createVertexArray(); gl.bindVertexArray(v);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.d), gl.STATIC_DRAW);
    [['p', 0], ['n', 12]].forEach(function (a) { var l = gl.getAttribLocation(pr, a[0]); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 24, a[1]); });
    return { v: v, n: this.d.length / 6 };
  };
  var tapa = new Malla().anillo(R, hueco).lista();
  var pared = new Malla().anillo(R, function (a) { return R(a) - 0.055; }).anillo(function () { return hueco() + 0.055; }, hueco).lista();
  var hilos = new Malla().relleno().lista();

  function suave(a, b, x) { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); }
  var meta = 0, t = 0, visible = false, pedido = 0;
  function dibujar() {
    var dpr = Math.min(devicePixelRatio || 1, 2), w = Math.round(lienzo.clientWidth * dpr), h = Math.round(lienzo.clientHeight * dpr);
    if (!w || !h) return;
    if (lienzo.width !== w || lienzo.height !== h) { lienzo.width = w; lienzo.height = h; }
    var abre = suave(0.14, 0.5, t) * (1 - suave(0.86, 1, t)), giro = 0.4 + t * 2.4, ver = suave(0.62, 0.76, t) * (1 - suave(0.88, 1, t)), elev = 0.42 + abre * 0.2 + ver * 0.38;
    var hex = window.EPFilamento ? window.EPFilamento.hex() : '#FFC21A';
    var col = [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16) / 255; });
    var asp = w / h, f = 2.75 * Math.min(1, asp * 1.15), cg = Math.cos(giro), sg = Math.sin(giro), ce = Math.cos(elev), se = Math.sin(elev);
    var P = [f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, -1.1, -1, 0, 0, -1.05, 0], V = [cg, se * sg, -ce * sg, 0, 0, ce, se, 0, sg, -se * cg, ce * cg, 0, 0, 0, -5.2, 1], M = new Float32Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) for (var k = 0; k < 4; k++) M[c * 4 + r] += P[k * 4 + r] * V[c * 4 + k];
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    gl.uniformMatrix4fv(U.m, false, M);
    gl.uniformMatrix3fv(U.g, false, new Float32Array([cg, se * sg, -ce * sg, 0, ce, se, sg, -se * cg, ce * cg]));
    gl.uniform3fv(U.c, col);
    for (var i = 0; i < CAPAS; i++) {
      var y = (i - CAPAS / 2) * (H + abre * 0.15), sol = i === 0 || i === CAPAS - 1;
      if (i > 5) y += ver * (3 + i); // las de arriba se levantan para ver el relleno
      else y += ver * 0.35;
      gl.uniform1f(U.dy, y);
      gl.uniform1f(U.ga, 0); gl.uniform1f(U.luz, 1);
      var a = sol ? tapa : pared;
      gl.bindVertexArray(a.v); gl.drawArrays(gl.TRIANGLES, 0, a.n);
      if (!sol && abre > 0.001) { // cada capa cruza el relleno en otra dirección, como en la impresora
        gl.uniform1f(U.ga, (i % 2) * Math.PI / 2); gl.uniform1f(U.luz, 0.82);
        gl.bindVertexArray(hilos.v); gl.drawArrays(gl.TRIANGLES, 0, hilos.n);
      }
    }
  }
  function cuadro() {
    pedido = 0;
    t += (meta - t) * 0.14; // sigue al dedo o a la rueda con suavidad
    if (Math.abs(meta - t) < 0.0004) t = meta;
    dibujar();
    if (visible && t !== meta) pedir();
  }
  function pedir() { if (!pedido) pedido = requestAnimationFrame(cuadro); }
  function leer() {
    if (reducir) { t = meta = 0.8; pedir(); return; }
    var c = seccion.getBoundingClientRect(), largo = c.height - innerHeight;
    meta = Math.min(1, Math.max(0, -c.top / Math.max(1, largo)));
    var cual = meta < 0.3 ? 0 : meta < 0.68 ? 1 : 2;
    Array.prototype.forEach.call(textos, function (x, i) { x.classList.toggle('activo', i === cual); });
    if (visible) pedir();
  }
  if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { visible = e[0].isIntersecting; if (visible) leer(); }).observe(seccion); else visible = true;
  addEventListener('scroll', leer, { passive: true });
  addEventListener('resize', function () { leer(); pedir(); });
  document.addEventListener('filamento', pedir);
  leer(); pedir();
})();
