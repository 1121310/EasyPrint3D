/* EasyPrint3D — la escena del asistente. Una sola pieza hecha de capas que se reimprime con la forma de cada respuesta.
   WebGL2 propio, sin librerías. Cada forma es un radio según ángulo y altura, guardado en una textura;
   la tarjeta gráfica mezcla la forma vieja (arriba del corte) con la nueva (abajo), como si la boquilla pasara de verdad. */
(function () {
  'use strict';
  var TAU = Math.PI * 2, sen = Math.sin, cos = Math.cos, abs = Math.abs, min = Math.min, max = Math.max;
  function suave(a, b, x) { x = min(1, max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); }
  function mezcla(a, b, t) { return a + (b - a) * t; }
  function rect(a, x, z, n) { n = n || 8; return 1 / Math.pow(Math.pow(abs(cos(a)) / x, n) + Math.pow(abs(sen(a)) / z, n), 1 / n); }

  // h: alto de la pieza. r(a, v): radio en el ángulo a, a la altura v (0 abajo, 1 arriba)
  var FORMAS = {
    florero: { h: 1.75, r: function (a, v) { return 0.5 + 0.21 * sen(v * 4.1 + 0.55) + 0.055 * cos(8 * (a + v * 1.5)) * (0.35 + 0.65 * sen(Math.PI * min(1, v * 1.1))); }, abierta: true },
    reloj: { h: 1.7, r: function (a, v) { var d = abs(v * 2 - 1); return d > 0.86 ? 0.66 : 0.07 + 0.5 * Math.pow(sen(min(1, d / 0.8) * Math.PI / 2), 1.5) * (1 - 0.12 * suave(0.66, 0.84, d)); } },
    caja: { h: 1.15, r: function (a, v) { var cinta = min(abs(cos(a)), abs(sen(a))) < 0.13 ? 0.028 : 0, tapa = v > 0.76 ? 0.05 : 0; return rect(a, 0.72 + tapa, 0.72 + tapa, 12) + cinta; } },
    carrete: { h: 1.35, r: function (a, v) { var d = abs(v * 2 - 1); return d > 0.84 ? 0.84 : 0.6 + 0.014 * sen(v * 120); } },
    engranaje: { h: 0.72, r: function (a, v) { var eje = v > 0.72, d = suave(-0.35, 0.35, sen(a * 12 + v * 1.1)); return eje ? 0.3 : 0.74 + 0.2 * d; } },
    monedas: { h: 1.5, r: function (a, v) { var i = min(8, Math.floor(v * 9)), f = v * 9 - i, dx = 0.075 * sen(i * 2.4), dz = 0.075 * cos(i * 4.1 + 1); return 0.62 + dx * cos(a) + dz * sen(a) - 0.075 * Math.pow(abs(f * 2 - 1), 7) + 0.007 * cos(a * 48); } },
    llama: { h: 1.95, r: function (a, v) { var g = a + v * 3.4, base = 0.6 * Math.pow(sen(Math.PI * Math.pow(min(1, v + 0.07), 0.5)), 1.15); return max(0.012, base * (1 + 0.42 * cos(3 * g) * suave(0.02, 0.45, v) + 0.12 * cos(5 * g - 2)) + 0.1 * sen(v * 7) * cos(a) * v * (1 - v) * 2); } },
    gota: { h: 1.9, r: function (a, v) { return max(0.01, v < 0.36 ? 0.62 * Math.sqrt(max(0, 1 - Math.pow((v - 0.36) / 0.37, 2))) : 0.62 * Math.pow(cos((v - 0.36) / 0.64 * Math.PI / 2), 1.35)); } },
    fuelle: { h: 1.6, flex: 1, r: function (a, v) { return 0.5 + 0.15 * abs(sen(v * Math.PI * 7)) + (v > 0.95 || v < 0.05 ? 0.1 : 0); }, abierta: true },
    torre: { h: 1.75, r: function (a, v) { var b = v > 0.76 ? 0.62 : 0.5 + 0.1 * Math.pow(1 - v, 3); if (v > 0.88 && sen(a * 8) < 0) b = 0.4; return b * (0.985 + 0.015 * cos(a * 16)); } },
    pin: { h: 1.9, r: function (a, v) { var k = 0.66; return max(0.012, v > k ? 0.6 * Math.sqrt(max(0, 1 - Math.pow((v - k) / (1 - k), 2))) : 0.6 * Math.pow(sen(v / k * Math.PI / 2), 1.25)); } },
    gema: { h: 1.45, r: function (a, v) { var n = 8, s = TAU / n, m = ((a % s) + s) % s - s / 2, p = v < 0.62 ? mezcla(0.03, 0.86, v / 0.62) : mezcla(0.86, 0.5, (v - 0.62) / 0.38); return p * cos(s / 2) / cos(m) * 1.04; } },
    cubo: { h: 1.25, r: function (a, v) { return rect(a, 0.63, 0.63, 22); } },
    piramide: { h: 1.3, r: function (a, v) { var i = min(3, Math.floor(v * 4)); return rect(a, 0.86 - i * 0.2, 0.86 - i * 0.2, 16); } },
    nube: { h: 1.5, r: function (a, v) { return max(0.01, 0.72 * Math.sqrt(max(0, 1 - Math.pow(v * 2 - 1, 2)))); } },
    medida: { h: 1.2, r: function (a) { return rect(a, 0.6, 0.6, 22); } }
  };
  // Boquilla de latón: punta, bloque y barrel
  var BOQ = [[0, 0.02], [0.13, 0.07], [0.13, 0.13], [0.23, 0.13], [0.23, 0.2], [0.62, 0.2], [0.62, 0.05], [1, 0.05]];
  var boquilla = { h: 1.6, r: function (a, v) { for (var i = 0; i < BOQ.length - 1; i++) if (v <= BOQ[i + 1][0]) { var d = BOQ[i + 1][0] - BOQ[i][0]; return mezcla(BOQ[i][1], BOQ[i + 1][1], d ? (v - BOQ[i][0]) / d : 1); } return 0.05; }, abierta: true };

  var NOMBRES = Object.keys(FORMAS), NA = 192, NV = 240, CAPAS_POR_UNIDAD = 27;

  var VS = '#version 300 es\nprecision highp float;precision highp sampler2DArray;' +
    'in vec2 g;uniform sampler2DArray T;uniform mat4 m;uniform float A,B,HA,HB,H,corte,t,onda,golpe,flex,espejo,modo,cap;uniform vec3 d;out vec3 N,P;out float V;' +
    'const float PI2=6.2831853;const int NA=' + NA + ',NV=' + NV + ';' +
    'vec3 pt(int k,int j){j=clamp(j,0,NV);int q=((k%NA)+NA)%NA;float a=float(k)/float(NA)*PI2,v=float(j)/float(NV);' +
    'float r;if(modo>.5)r=texelFetch(T,ivec3(q,j,int(A)),0).r;else{float s=1.-smoothstep(corte-.035,corte+.035,v);' +
    'r=mix(texelFetch(T,ivec3(q,j,int(A)),0).r,texelFetch(T,ivec3(q,j,int(B)),0).r,s);' +
    'float c=sin(3.14159*v);r+=onda*c*(.085*sin(3.*a+v*8.-t*3.2)+.06*sin(5.*a-v*6.+t*2.3)+.035*sin(v*22.-t*5.));' +
    'r+=golpe*.05*sin(v*26.-t*16.)*c;' +
    'float f=fract(v*cap)*2.-1.;r+=.011*sqrt(max(0.,1.-f*f))*smoothstep(.02,.12,r);}' +
    'vec3 p=vec3(cos(a)*r,v*H,sin(a)*r);if(modo<.5){p.x+=flex*.26*sin(t*1.7)*v*v;p.y*=1.+flex*.05*sin(t*3.4);p.z+=flex*.12*cos(t*1.3)*v*v;}return p;}' +
    'void main(){int k=int(g.x),j=int(g.y);vec3 p=pt(k,j);vec3 da=pt(k+1,j)-pt(k-1,j),dv=pt(k,j+2)-pt(k,j-2);' +
    'vec3 n=cross(dv,da);float L=length(n);N=L>1e-7?n/L:vec3(0.,j>NV/2?1.:-1.,0.);V=float(j)/float(NV);p+=d;P=p;if(espejo>.5){p.y=-p.y-.02;}gl_Position=m*vec4(p,1.);}';
  var FS = '#version 300 es\nprecision highp float;in vec3 N,P;in float V;uniform vec3 c,ojo,L1,L2;uniform float corte,activo,espejo,modo,brillo,t,cap;out vec4 o;' +
    'void main(){vec3 n=normalize(N),e=normalize(ojo-P);if(dot(n,e)<0.)n=-n;bool den=(gl_FrontFacing!=(espejo<.5));' +
    'if(modo>.5){float l=max(dot(n,L1),0.)+.35*max(dot(n,L2),0.),s=pow(max(dot(reflect(-e,n),L1),0.),30.);vec3 q=vec3(.12)+vec3(.62,.6,.56)*l+s*.9;q+=c*exp(-V*22.)*1.6;o=vec4(q,1.);return;}' +
    'float f=fract(V*cap)*2.-1.,w=fwidth(V*cap),k=clamp(1.-w*1.2,0.,1.);n=normalize(n+vec3(0.,f*.7*k,0.));' +
    'float a=max(dot(n,L1),0.),b=max(dot(n,L2),0.);' +
    'float rim=pow(1.-max(dot(n,e),0.),3.);float s=pow(max(dot(reflect(-L1,n),e),0.),34.);' +
    'vec3 q=c*(.09+.98*a)+c*b*.5+vec3(1.)*rim*(.16+.3*b)+s*.42;q*=1.-.3*k*pow(abs(f),5.);if(den)q*=.34;' +
    'float lim=abs(V-corte);q+=(c*1.3+.5)*exp(-lim*70.)*activo*1.5;q+=c*step(V,corte)*exp(-lim*11.)*activo*.35;q*=brillo;' +
    'if(espejo>.5){float z=exp(-P.y*2.3)*.33;o=vec4(q*z,1.);}else o=vec4(q,1.);}';
  var VP = '#version 300 es\nin vec2 g;uniform mat4 m;out vec2 q;void main(){q=g*3.4;gl_Position=m*vec4(q.x,-.01,q.y,1.);}';
  var FP = '#version 300 es\nprecision highp float;in vec2 q;uniform vec3 c;uniform float t,activo;out vec4 o;' +
    'void main(){float d=length(q);vec2 h=abs(fract(q*3.+.5)-.5)/fwidth(q*3.);float l=1.-min(min(h.x,h.y),1.);float z=smoothstep(3.2,.5,d);' +
    'float an=exp(-abs(d-1.-fract(t*.35)*2.)*16.)*activo;float a=l*.2*z+an*.3*z+.10*exp(-d*1.4);vec3 k=mix(vec3(1.),c,clamp(exp(-d*.9)+an,0.,1.));o=vec4(k*a,a);}';

  window.EPEscena = function (lienzo) {
    var gl = lienzo.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true });
    if (!gl) return null;
    function sh(tipo, src) { var s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s); return s; }
    function programa(v, f, nombres) {
      var p = gl.createProgram(), u = {};
      gl.attachShader(p, sh(gl.VERTEX_SHADER, v)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f));
      gl.bindAttribLocation(p, 0, 'g'); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
      nombres.split(' ').forEach(function (n) { u[n] = gl.getUniformLocation(p, n); });
      return { p: p, u: u };
    }
    var pieza = programa(VS, FS, 'T m A B HA HB H corte t onda golpe flex espejo modo d c ojo L1 L2 cap activo brillo'), piso = programa(VP, FP, 'm c t activo');
    if (!pieza || !piso) return null;

    // Malla: una cuadrícula ángulo × altura que comparten todas las formas
    var va = gl.createVertexArray(), vert = new Float32Array((NA + 1) * (NV + 1) * 2), ind = new Uint32Array(NA * NV * 6), i = 0, k, j;
    for (j = 0; j <= NV; j++) for (k = 0; k <= NA; k++) { vert[i++] = k; vert[i++] = j; }
    for (i = 0, j = 0; j < NV; j++) for (k = 0; k < NA; k++) { var q = j * (NA + 1) + k, b = q + NA + 1; ind.set([q, b, q + 1, q + 1, b, b + 1], i); i += 6; }
    gl.bindVertexArray(va);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, vert, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ind, gl.STATIC_DRAW);
    var vp = gl.createVertexArray(); gl.bindVertexArray(vp);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    var tex = gl.createTexture(), hechas = {};
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R32F, NA, NV + 1, NOMBRES.length + 1);
    [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(function (f) { gl.texParameteri(gl.TEXTURE_2D_ARRAY, f, gl.NEAREST); });
    function subir(def, capa) {
      var d = new Float32Array(NA * (NV + 1)), n = 0;
      for (var y = 0; y <= NV; y++) for (var x = 0; x < NA; x++) {
        var v = y / NV, r = def.r(x / NA * TAU, v);
        if (!def.abierta) r *= Math.sqrt(max(0, 1 - Math.pow(max(0, (v - 0.988) / 0.012), 2))) * Math.sqrt(max(0, 1 - Math.pow(max(0, (0.006 - v) / 0.006), 2)));
        d[n++] = r;
      }
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, capa, NA, NV + 1, 1, gl.RED, gl.FLOAT, d);
    }
    function capaDe(n) { var i = NOMBRES.indexOf(n); if (!hechas[n]) { subir(FORMAS[n], i); hechas[n] = 1; } return i; }
    subir(boquilla, NOMBRES.length);

    var quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
    var de = 'florero', a = 'florero', fase = quieto ? 1 : 0, cola = null, reloj0 = 0, tt = 0, antes = 0, pend = 0, viva = true, enVista = true;
    var giro = 0.4, vel = 0.32, mx = 0, my = 0, ex = 0, ey = 0, onda = 0, ondaM = 0, golpe = 0, flex = 0, altoVis = FORMAS.florero.h, boqY = quieto ? 3 : 0, dimen = null, dur = 2.2, primera = !quieto;
    capaDe('florero');

    function formar(n, medidas) {
      if (!FORMAS[n]) n = 'florero';
      if (n === 'medida' && medidas) {
        var M = max(medidas[0], medidas[1], medidas[2]), s = 1.45 / M, x = max(0.05, medidas[0] * s / 2), z = max(0.05, medidas[1] * s / 2);
        dimen = { h: max(0.07, medidas[2] * s), r: function (g) { return rect(g, x, z, 24); } };
      } else dimen = null;
      if (fase < 1 && fase > 0.02 && !primera) { cola = [n, medidas]; dur = 0.7; return; } // termina rápido la que va y sigue con la nueva
      arrancar(n);
    }
    function arrancar(n) {
      if (n === 'medida' && dimen) {
        if (a === 'medida') { // la forma anterior también era «medida»: se guarda en la capa de «cubo» para poder mezclar
          hechas.cubo = 0; subir({ r: FORMAS.medida.r }, NOMBRES.indexOf('cubo')); FORMAS.cubo.hv = FORMAS.medida.h; a = 'cubo';
        }
        FORMAS.medida.r = dimen.r; FORMAS.medida.h = dimen.h; hechas.medida = 0;
      }
      if (n === 'cubo') { hechas.cubo = 0; FORMAS.cubo.hv = 0; }
      de = a; a = n; capaDe(de === 'cubo' && FORMAS.cubo.hv ? 'florero' : de); capaDe(a);
      primera = false; dur = 1.9; fase = quieto ? 1 : 0;
      pedir();
    }
    function alto(n) { return n === 'cubo' && FORMAS.cubo.hv ? FORMAS.cubo.hv : FORMAS[n].h; }
    function color() { var h = '#FFC21A'; return [1, 3, 5].map(function (i) { return Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 1.12); }); }
    var tinte = color();
    function mult(x, y) { var o = new Float32Array(16); for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) { var s = 0; for (var k = 0; k < 4; k++) s += x[k * 4 + r] * y[c * 4 + k]; o[c * 4 + r] = s; } return o; }

    function dibujar() {
      var dpr = min(devicePixelRatio || 1, 2), w = Math.round(lienzo.clientWidth * dpr), h = Math.round(lienzo.clientHeight * dpr);
      if (!w || !h) return;
      if (lienzo.width !== w || lienzo.height !== h) { lienzo.width = w; lienzo.height = h; }
      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      var asp = w / h, f = 2.75 * min(1, asp * 1.12), g = giro + ex * 0.6, el = 0.27 + ey * 0.22, cg = cos(g), sg = sen(g), ce = cos(el), se = sen(el), cy = 0.8, D = 5.4;
      var P = new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, -1.02, -1, 0, 0, -0.6, 0]);
      var V = new Float32Array([cg, se * sg, -ce * sg, 0, 0, ce, se, 0, sg, -se * cg, ce * cg, 0, 0, -cy * ce, -D - cy * se, 1]);
      var M = mult(P, V), ojo = [-ce * sg * D, cy + se * D, ce * cg * D], corte = primera ? fase : fase * 1.08 - 0.04, activo = fase < 1 ? 1 : 0;
      gl.disable(gl.BLEND);
      var u = pieza.u;
      gl.useProgram(pieza.p); gl.bindVertexArray(va); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
      gl.uniformMatrix4fv(u.m, false, M); gl.uniform3fv(u.c, tinte); gl.uniform3fv(u.ojo, ojo); gl.uniform1f(u.t, tt);
      // las luces quedan quietas aunque la pieza gire
      var luz = function (x, y, z) { var L = Math.hypot(x, y, z); return [(cg * x + se * sg * y - ce * sg * z) / L, (ce * y + se * z) / L, (sg * x - se * cg * y + ce * cg * z) / L]; };
      gl.uniform3fv(u.L1, luz(-0.95, 0.75, 0.6)); gl.uniform3fv(u.L2, luz(0.95, 0.15, -0.3));
      gl.uniform1f(u.A, NOMBRES.indexOf(de)); gl.uniform1f(u.B, NOMBRES.indexOf(a)); gl.uniform1f(u.cap, max(4, Math.round(altoVis * CAPAS_POR_UNIDAD))); gl.uniform1f(u.H, altoVis);
      gl.uniform1f(u.corte, fase >= 1 ? 2 : corte); gl.uniform1f(u.activo, activo); gl.uniform1f(u.onda, onda); gl.uniform1f(u.golpe, golpe); gl.uniform1f(u.flex, flex);
      gl.uniform1f(u.modo, 0); gl.uniform3f(u.d, 0, 0, 0); gl.uniform1f(u.brillo, 1);
      gl.enable(gl.DEPTH_TEST);
      gl.uniform1f(u.espejo, 1); gl.drawElements(gl.TRIANGLES, ind.length, gl.UNSIGNED_INT, 0);
      // el piso va encima del reflejo
      gl.useProgram(piso.p); gl.bindVertexArray(vp); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);
      gl.uniformMatrix4fv(piso.u.m, false, M); gl.uniform3fv(piso.u.c, tinte); gl.uniform1f(piso.u.t, tt); gl.uniform1f(piso.u.activo, max(activo, onda));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(pieza.p); gl.bindVertexArray(va); gl.uniform1f(u.espejo, 0);
      gl.drawElements(gl.TRIANGLES, ind.length, gl.UNSIGNED_INT, 0);
      if (boqY < 2.2) {
        var c = max(0, min(1, corte)), an = tt * 7.5, def = FORMAS[a], r = fase < 1 ? def.r(((an % TAU) + TAU) % TAU, c) : 0.4;
        gl.uniform1f(u.modo, 1); gl.uniform1f(u.A, NOMBRES.length); gl.uniform1f(u.H, boquilla.h);
        gl.uniform3f(u.d, cos(an) * r, c * altoVis + 0.03 + boqY, sen(an) * r);
        gl.drawElements(gl.TRIANGLES, ind.length, gl.UNSIGNED_INT, 0);
      }
    }
    function cuadro(ms) {
      pend = 0;
      var dt = min(0.05, (ms - antes) / 1000 || 0); antes = ms; tt += dt;
      if (fase < 1) {
        fase = min(1, fase + dt / dur);
        altoVis = primera ? FORMAS[a].h : mezcla(alto(de), alto(a), suave(0, 0.75, fase));
        boqY = max(0, boqY - dt * 9);
        if (fase >= 1) { if (cola) { var n = cola[0]; cola = null; arrancar(n); } }
      } else { altoVis += (alto(a) - altoVis) * min(1, dt * 8); boqY = min(3, boqY + dt * (1.2 + boqY * 3)); }
      onda += (ondaM - onda) * min(1, dt * 4); golpe *= Math.pow(0.02, dt);
      flex += ((FORMAS[a].flex && fase >= 1 ? 1 : 0) - flex) * min(1, dt * 3);
      ex += (mx - ex) * min(1, dt * 4); ey += (my - ey) * min(1, dt * 4);
      giro += dt * (vel + onda * 1.1); vel += (0.32 - vel) * min(1, dt * 1.2);
      dibujar();
      if (viva && enVista && !document.hidden && !quieto) pedir();
    }
    function pedir() { if (!pend) pend = requestAnimationFrame(cuadro); }

    var agarre = null;
    lienzo.addEventListener('pointerdown', function (e) { agarre = e.clientX; try { lienzo.setPointerCapture(e.pointerId); } catch (x) { /* sin captura */ } });
    lienzo.addEventListener('pointermove', function (e) { if (agarre !== null) { var d = e.clientX - agarre; agarre = e.clientX; giro -= d * 0.01; vel = -d * 0.35; pedir(); } });
    ['pointerup', 'pointercancel'].forEach(function (n) { lienzo.addEventListener(n, function () { agarre = null; }); });
    if (!quieto) window.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse') { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; } }, { passive: true });
    document.addEventListener('visibilitychange', pedir); window.addEventListener('resize', pedir);
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { enVista = e[e.length - 1].isIntersecting; if (enVista) pedir(); }).observe(lienzo);
    if (quieto) { altoVis = FORMAS.florero.h; }
    pedir();
    return {
      forma: formar,
      pensar: function (si) { ondaM = si && !quieto ? 1 : 0; pedir(); },
      golpe: function () { if (!quieto) { golpe = min(1, golpe + 0.5); pedir(); } },
      refrescar: pedir, actual: function () { return cola ? cola[0] : a; }
    };
  };
  window.EPEscena.FORMAS = NOMBRES;
})();
