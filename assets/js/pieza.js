/* EasyPrint3D — la pieza que se imprime en la portada. WebGL2 propio, sin librerías.
   Cada pieza es una fórmula (radio según ángulo y altura), igual que un modelo en "modo florero". */
(function () {
  'use strict';
  var lienzo = document.getElementById('pieza');
  if (!lienzo) return;
  var gl = lienzo.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true });
  if (!gl) { lienzo.hidden = true; document.documentElement.classList.add('sin-3d'); return; }

  var TAU = Math.PI * 2, seno = Math.sin, cose = Math.cos;
  var PIEZAS = {
    florero: { alto: 1.75, capas: 280, r: function (a, v) {
      return 0.5 + 0.21 * seno(v * 4.1 + 0.55) + 0.055 * cose(8 * (a + v * 1.5)) * (0.35 + 0.65 * seno(Math.PI * Math.min(1, v * 1.1))); } },
    lampara: { alto: 1.55, capas: 250, r: function (a, v) {
      var b = 0.36 + 0.42 * Math.pow(seno(Math.PI * (0.1 + v * 0.8)), 0.75);
      return b + 0.034 * (Math.abs(seno(9 * a + v * 9)) + Math.abs(seno(9 * a - v * 9))) - 0.034; } },
    maceta: { alto: 1.1, capas: 180, r: function (a, v) {
      var n = 7, g = a + (v > 0.5 ? 1 - v : v) * 0.9, s = TAU / n, m = ((g % s) + s) % s - s / 2;
      return (0.52 + 0.26 * v) * cose(s / 2) / cose(m) * 1.06; } }
  };
  var NA = 256, NV = 200;

  function sombreador(tipo, src) { var s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s); return s; }
  var prog = gl.createProgram();
  gl.attachShader(prog, sombreador(gl.VERTEX_SHADER, '#version 300 es\nin vec3 p;in vec3 n;in float v;uniform mat4 m;uniform mat3 g;uniform vec3 d;out vec3 N;out float V;out vec3 P;void main(){N=g*n;V=v;P=p+d;gl_Position=m*vec4(P,1.);}'));
  gl.attachShader(prog, sombreador(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;in vec3 N;in float V;in vec3 P;uniform vec3 c;uniform float corte;uniform float capas;uniform int modo;uniform float sombra;out vec4 o;' +
    'void main(){vec3 n=normalize(N);if(modo==0){if(V>corte)discard;bool dentro=!gl_FrontFacing;if(dentro)n=-n;' +
    'float f=fract(V*capas)*2.-1.;float ancho=fwidth(V*capas);float k=clamp(1.-ancho*1.3,0.,1.);n=normalize(n+vec3(0.,f*.75*k,0.));' +
    'float l=max(dot(n,normalize(vec3(-.55,.6,.65))),0.);float l2=max(dot(n,normalize(vec3(.9,.15,.2))),0.);' +
    'float b=.4+.62*l+.16*l2;b*=1.-.22*k*pow(abs(f),6.);if(dentro)b*=.42;b*=mix(.72,1.,smoothstep(0.,.14,V));' +
    'float e=pow(max(dot(reflect(-normalize(vec3(-.55,.6,.65)),n),vec3(0.,0.,1.)),0.),22.)*.28;' +
    'vec3 q=c*b+e*(dentro?0.:1.);float fin=smoothstep(corte-1.4/capas,corte,V)*(corte<.999?1.:0.);q=mix(q,vec3(1.),fin*.75);o=vec4(q,1.);}' +
    'else if(modo==1){vec2 h=abs(fract(P.xz*5.+.5)-.5)/fwidth(P.xz*5.);float r=1.-min(min(h.x,h.y),1.);float dd=length(P.xz);' +
    'float s=smoothstep(sombra*1.5,sombra*.7,dd);vec3 q=mix(vec3(.075),vec3(.24),r*.8);if(n.y<.5)q=vec3(.02);o=vec4(mix(q,c*.3,s*.55),1.);}' +
    'else{float l=max(dot(n,normalize(vec3(-.55,.6,.65))),0.);o=vec4(modo==3?c*(.5+.5*l):vec3(.05+.28*l),1.);}}'));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { lienzo.hidden = true; return; }
  gl.useProgram(prog);
  var U = {}; ['m', 'g', 'd', 'c', 'corte', 'capas', 'modo', 'sombra'].forEach(function (k) { U[k] = gl.getUniformLocation(prog, k); });

  function malla(verts, idx) {
    var o = { vao: gl.createVertexArray(), n: idx.length, vb: gl.createBuffer() };
    gl.bindVertexArray(o.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, o.vb);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(idx), gl.STATIC_DRAW);
    [['p', 3, 0], ['n', 3, 12], ['v', 1, 24]].forEach(function (a) {
      var l = gl.getAttribLocation(prog, a[0]);
      if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, a[1], gl.FLOAT, false, 28, a[2]); }
    });
    return o;
  }
  // Superficie de revolución con radio libre: r(ángulo, altura)
  function superficie(r, y, na, nv) {
    var d = new Float32Array((na + 1) * (nv + 1) * 7), i = 0, e = 0.004;
    for (var j = 0; j <= nv; j++) for (var k = 0; k <= na; k++) {
      var a = k / na * TAU, v = j / nv, R = r(a, v);
      var ra = (r(a + e, v) - r(a - e, v)) / (2 * e), v0 = Math.max(0, v - e), v1 = Math.min(1, v + e);
      var rv = (r(a, v1) - r(a, v0)) / Math.max(1e-6, y(v1) - y(v0));
      var nx = cose(a) * R + seno(a) * ra, nz = seno(a) * R - cose(a) * ra, ny = -rv * R, L = Math.hypot(nx, ny, nz) || 1;
      d[i++] = cose(a) * R; d[i++] = y(v); d[i++] = seno(a) * R; d[i++] = nx / L; d[i++] = ny / L; d[i++] = nz / L; d[i++] = v;
    }
    return d;
  }
  function indices(na, nv) {
    var x = [];
    for (var j = 0; j < nv; j++) for (var k = 0; k < na; k++) {
      var a = j * (na + 1) + k, b = a + na + 1;
      x.push(a, b, a + 1, a + 1, b, b + 1);
    }
    return x;
  }
  var idx = indices(NA, NV);
  function hacer(nombre) { var q = PIEZAS[nombre]; return superficie(q.r, function (v) { return v * q.alto; }, NA, NV); }
  // La boquilla: punta, bloque y el filamento que baja
  var PERFIL = [[0, 0.018], [0.1, 0.05], [0.1, 0.1], [0.17, 0.1], [0.17, 0.17], [0.52, 0.17], [0.52, 0.001]];
  function tramo(v) { var t = v * (PERFIL.length - 1), i = Math.min(PERFIL.length - 2, Math.floor(t)), f = t - i; return [PERFIL[i][0] + (PERFIL[i + 1][0] - PERFIL[i][0]) * f, PERFIL[i][1] + (PERFIL[i + 1][1] - PERFIL[i][1]) * f]; }
  var boquilla = malla(superficie(function (a, v) { return tramo(v)[1]; }, function (v) { return tramo(v)[0]; }, 28, 48), indices(28, 48));
  var hilo = malla(superficie(function () { return 0.022; }, function (v) { return 0.5 + v * 3; }, 12, 1), indices(12, 1));
  var cama = (function () {
    var s = 1.12, h = -0.07, d = [], x = [];
    function cara(q, n) { var b = d.length / 7; q.forEach(function (p) { d.push(p[0], p[1], p[2], n[0], n[1], n[2], 0); }); x.push(b, b + 1, b + 2, b, b + 2, b + 3); }
    cara([[-s, 0, s], [s, 0, s], [s, 0, -s], [-s, 0, -s]], [0, 1, 0]);
    cara([[-s, h, s], [s, h, s], [s, 0, s], [-s, 0, s]], [0, 0, 1]); cara([[s, h, s], [s, h, -s], [s, 0, -s], [s, 0, s]], [1, 0, 0]);
    cara([[s, h, -s], [-s, h, -s], [-s, 0, -s], [s, 0, -s]], [0, 0, -1]); cara([[-s, h, -s], [-s, h, s], [-s, 0, s], [-s, 0, -s]], [-1, 0, 0]);
    return malla(new Float32Array(d), x);
  })();

  var reducir = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var nombre = 'florero', cuerpo = malla(hacer(nombre), idx);
  var tope = 1, mira = 0, miraMeta = 0, avance = reducir ? 1 : 0.04, giro = 0.5, elev = 0.36, auto = !reducir, visible = true, antes = 0, color = [1, 0.76, 0.1], pendiente = 0;
  var barra = document.getElementById('capa'), rotulo = document.getElementById('capa-texto');

  function leerColor() {
    var h = window.EPFilamento ? window.EPFilamento.hex() : '#FFC21A';
    color = [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16) / 255; });
    pedir();
  }
  function mult(a, b) { var o = new Float32Array(16); for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) { var s = 0; for (var k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }

  function dibujar() {
    var dpr = Math.min(devicePixelRatio || 1, 2), w = Math.round(lienzo.clientWidth * dpr), h = Math.round(lienzo.clientHeight * dpr);
    if (!w || !h) return;
    if (lienzo.width !== w || lienzo.height !== h) { lienzo.width = w; lienzo.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    var q = PIEZAS[nombre], asp = w / h, f = 2.95 * Math.min(1, asp * 1.02), cg = cose(giro), sg = seno(giro), ce = cose(elev + mira), se = seno(elev + mira);
    var P = new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, -1.1, -1, 0, 0, -1.05, 0]);
    var V = new Float32Array([cg, se * sg, -ce * sg, 0, 0, ce, se, 0, sg, -se * cg, ce * cg, 0, 0, -0.66 * ce, -5.1 - 0.66 * se, 1]);
    gl.uniformMatrix4fv(U.m, false, mult(P, V));
    gl.uniformMatrix3fv(U.g, false, new Float32Array([cg, se * sg, -ce * sg, 0, ce, se, sg, -se * cg, ce * cg]));
    gl.uniform3fv(U.c, color); gl.uniform1f(U.corte, avance >= 1 ? 2 : avance); gl.uniform1f(U.capas, q.capas / 4); gl.uniform1f(U.sombra, q.r(0.3, 0));
    function pintar(o, modo, d) { gl.uniform1i(U.modo, modo); gl.uniform3fv(U.d, d || [0, 0, 0]); gl.bindVertexArray(o.vao); gl.drawElements(gl.TRIANGLES, o.n, gl.UNSIGNED_INT, 0); }
    pintar(cama, 1); pintar(cuerpo, 0);
    if (avance < 1) {
      var a = avance * q.capas * 0.55, r = q.r(a, avance), pos = [cose(a) * r, avance * q.alto + 0.008, seno(a) * r];
      pintar(hilo, 3, pos); pintar(boquilla, 2, pos);
    }
    if (barra && document.activeElement !== barra) barra.value = String(Math.round(avance * 1000));
    if (rotulo) rotulo.textContent = 'Capa ' + Math.max(1, Math.round(avance * q.capas)) + ' de ' + q.capas;
  }
  function cuadro(t) {
    pendiente = 0;
    var dt = Math.min(0.05, (t - antes) / 1000 || 0); antes = t;
    if (auto) { giro += dt * 0.22; if (avance < tope) avance = Math.min(tope, avance + dt / (tope < 1 ? 5 : 16)); mira += (miraMeta - mira) * 0.06; }
    dibujar();
    if (auto && visible && !document.hidden) pedir();
  }
  function pedir() { if (!pendiente) pendiente = requestAnimationFrame(cuadro); }

  if (barra) barra.addEventListener('input', function () { avance = Math.max(0.01, Number(barra.value) / 1000); auto = false; pedir(); });
  document.querySelectorAll('[data-pieza]').forEach(function (b) {
    b.addEventListener('click', function () {
      nombre = b.getAttribute('data-pieza');
      document.querySelectorAll('[data-pieza]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      gl.bindBuffer(gl.ARRAY_BUFFER, cuerpo.vb); gl.bufferData(gl.ARRAY_BUFFER, hacer(nombre), gl.STATIC_DRAW);
      avance = reducir ? 1 : 0.02; auto = !reducir; pedir();
    });
  });
  var agarre = null;
  lienzo.addEventListener('pointerdown', function (e) { agarre = [e.clientX, giro]; lienzo.setPointerCapture(e.pointerId); });
  lienzo.addEventListener('pointermove', function (e) { if (agarre) { giro = agarre[1] - (e.clientX - agarre[0]) * 0.009; pedir(); } });
  ['pointerup', 'pointercancel'].forEach(function (n) { lienzo.addEventListener(n, function () { agarre = null; }); });
  if (!reducir) window.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse') miraMeta = (e.clientY / innerHeight - 0.5) * 0.3; }, { passive: true });
  // Para "Ver mi pedido": la pieza se imprime solo hasta la etapa en que va
  window.EPPieza = Object.freeze({ imprimirHasta: function (v) { tope = Math.min(1, Math.max(0.05, v)); avance = reducir ? tope : 0.02; auto = !reducir; visible = true; pedir(); } });
  document.addEventListener('filamento', leerColor);
  document.addEventListener('visibilitychange', pedir);
  window.addEventListener('resize', pedir);
  if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { visible = e[0].isIntersecting; if (visible) pedir(); }).observe(lienzo);
  leerColor();
})();
