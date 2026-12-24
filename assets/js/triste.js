/* EasyPrint3D — cara de los pedidos cancelados: una cabeza impresa por capas, con ojos y boca tallados.
   Se imprime, baja la mirada, suspira y vuelve a mirar. WebGL2 propio, sin librerías. */
(function () {
  'use strict';
  window.EPTriste3D = function (lienzo) {
    var gl = lienzo.getContext('webgl2', { antialias: true, alpha: true });
    if (!gl) return false;
    function s(t, x) { var o = gl.createShader(t); gl.shaderSource(o, x); gl.compileShader(o); return o; }
    var pr = gl.createProgram();
    gl.attachShader(pr, s(gl.VERTEX_SHADER, '#version 300 es\nin vec3 p;uniform mat3 g;uniform float asp;uniform float hondo;uniform float aire;out vec3 P;out vec3 N;void main(){P=p;N=g*normalize(p*vec3(1.,1.08,1.));vec3 q=g*(p*vec3(1.+hondo*.02,1.-hondo*.045,1.+hondo*.02));q.y-=hondo*.05;float z=5.4-q.z;gl_Position=vec4(q.x*4.1/asp,q.y*4.1+.12,(z-4.)*z/3.*.5,z);}'));
    gl.attachShader(pr, s(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;in vec3 P;in vec3 N;uniform float corte;uniform float ojo;uniform vec2 mira;out vec4 o;' +
      'float seg(vec2 p,vec2 a,vec2 b){vec2 u=p-a,v=b-a;return length(u-v*clamp(dot(u,v)/dot(v,v),0.,1.));}' +
      'float cara(vec2 p){p-=mira;vec2 e=vec2(abs(p.x)-.31,p.y-.17);e.y/=max(ojo,.08);float a=(length(e/vec2(.09,.15))-1.)*.09*max(ojo,.3);' + // ojos
      'vec2 b=p-vec2(0.,-.62);float an=clamp(atan(b.x,b.y),-.85,.85);float c=length(b-.37*vec2(sin(an),cos(an)))-.05;return min(a,c);}' + // boca
      'void main(){float v=P.y*.5/.96+.5;if(v>corte)discard;bool dentro=!gl_FrontFacing;vec3 n=normalize(N);if(dentro)n=-n;' +
      'float w=P.y*24.;float k=clamp(1.-fwidth(w)*1.2,0.,1.);float f=fract(w)*2.-1.;n=normalize(n+vec3(0.,f*.55*k,0.));' +
      'float l=max(dot(n,normalize(vec3(-.45,.7,.65))),0.),l2=max(dot(n,normalize(vec3(.9,-.1,.35))),0.);' +
      'vec3 c=vec3(.93,.27,.22);vec3 q=c*(.4+.66*l+.14*l2)*(1.-.25*k*pow(abs(f),5.));q+=pow(max(dot(reflect(-normalize(vec3(-.45,.7,.65)),n),vec3(0.,0.,1.)),0.),26.)*.2;' +
      'if(dentro)q*=.4;else if(P.z>0.){float d=cara(P.xy),aa=fwidth(d)*1.1;float arriba=cara(P.xy+vec2(0.,.022));' + // borde tallado: sombra arriba, luz abajo
      'q=mix(q,q*1.35,smoothstep(.024,.0,d)*step(d,arriba)*.5);q=mix(q,vec3(.2,.025,.03)*(1.+.5*smoothstep(-.05,0.,d)),1.-smoothstep(-aa,aa,d));}' +
      'float fin=smoothstep(corte-.03,corte,v)*(corte<1.?1.:0.);q=mix(q,vec3(1.,.75,.7),fin*.6);o=vec4(q,1.);}'));
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return false;
    gl.useProgram(pr);
    var d = [], x = [], A = 96, B = 72, i, j;
    for (j = 0; j <= B; j++) for (i = 0; i <= A; i++) { // esfera con la base plana, como apoyada en la cama
      var t = i / A * Math.PI * 2, f = j / B * Math.PI, y = Math.cos(f) * 0.96;
      d.push(Math.sin(f) * Math.sin(t), Math.max(y, -0.88), Math.sin(f) * Math.cos(t));
    }
    for (j = 0; j < B; j++) for (i = 0; i < A; i++) { var a = j * (A + 1) + i, b = a + A + 1; x.push(a, b, a + 1, a + 1, b, b + 1); }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(x), gl.STATIC_DRAW);
    var lp = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 0, 0);
    var U = {}; ['g', 'asp', 'hondo', 'corte', 'ojo', 'mira'].forEach(function (k) { U[k] = gl.getUniformLocation(pr, k); });
    function onda(t, a, b, c, e) { function h(u) { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); } return h((t - a) / (b - a)) * (1 - h((t - c) / (e - c))); }
    var quieto = matchMedia('(prefers-reduced-motion: reduce)').matches, inicio = 0;
    function cuadro(ms) {
      if (!lienzo.isConnected) return;
      inicio = inicio || ms;
      var t = (ms - inicio) / 1000, c = Math.max(0, t - 2.2) % 8;
      var baja = quieto ? 0.35 : onda(c, 0.6, 2.2, 5.2, 6.8), lado = quieto ? 0 : onda(c, 1.2, 2.6, 3.4, 4.6) - 0.7 * onda(c, 3.6, 4.8, 5.4, 6.8);
      var suspiro = quieto ? 0 : onda(c, 2.6, 3.3, 3.8, 4.8), pest = quieto ? 1 : 1 - onda(c, 0.1, 0.18, 0.2, 0.32) - onda(c, 6.9, 6.98, 7, 7.12) - baja * 0.3;
      var px = Math.min(devicePixelRatio || 1, 2), w = Math.round(lienzo.clientWidth * px), h = Math.round(lienzo.clientHeight * px);
      if (w && h) {
        if (lienzo.width !== w || lienzo.height !== h) { lienzo.width = w; lienzo.height = h; }
        var ya = lado * 0.3 - 0.1, pi = -0.02 + baja * 0.17, cy = Math.cos(ya), sy = Math.sin(ya), cp = Math.cos(pi), sp = Math.sin(pi);
        gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
        gl.uniformMatrix3fv(U.g, false, new Float32Array([cy, sy * sp, -sy * cp, 0, cp, sp, sy, -cy * sp, cy * cp]));
        gl.uniform1f(U.asp, w / h); gl.uniform1f(U.hondo, suspiro); gl.uniform1f(U.ojo, pest); gl.uniform2f(U.mira, lado * 0.04, -baja * 0.03);
        gl.uniform1f(U.corte, quieto || t > 2 ? 2 : Math.max(0.02, t / 2));
        gl.drawElements(gl.TRIANGLES, x.length, gl.UNSIGNED_SHORT, 0);
      }
      if (!quieto) requestAnimationFrame(cuadro);
    }
    requestAnimationFrame(cuadro);
    if (quieto) addEventListener('resize', function () { requestAnimationFrame(cuadro); });
    return true;
  };
})();
