/*
 * Visor 3D propio (WebGL2, sin librerías). Muestra el STL sobre la cama de la
 * impresora, con el color elegido y las líneas de capa reales de la calidad
 * seleccionada (se ven al acercarte).
 */
(function () {
  'use strict';

  var VS = '#version 300 es\n' +
    'in vec3 aPos; in vec3 aNor;\n' +
    'uniform mat4 uVista; uniform mat4 uProy;\n' +
    'out vec3 vNor; out float vZ;\n' +
    'void main(){ vNor = mat3(uVista) * aNor; vZ = aPos.z; gl_Position = uProy * uVista * vec4(aPos,1.0); }';

  var FS = '#version 300 es\nprecision highp float;\n' +
    'in vec3 vNor; in float vZ; uniform vec3 uColor; uniform float uCapa; out vec4 o;\n' +
    'void main(){\n' +
    '  vec3 n = normalize(vNor); if(!gl_FrontFacing) n = -n;\n' +
    '  vec3 l1 = normalize(vec3(-0.45,0.65,0.6)); vec3 l2 = normalize(vec3(0.7,-0.1,0.45));\n' +
    '  float d = max(dot(n,l1),0.0)*0.8 + max(dot(n,l2),0.0)*0.35;\n' +
    '  float s = pow(max(dot(reflect(-l1,n), vec3(0,0,1)),0.0), 24.0)*0.18;\n' +
    '  float t = vZ / uCapa; float w = fwidth(t);\n' +
    '  float f = fract(t); float borde = pow(1.0 - sin(3.14159 * f), 1.5);\n' +
    '  float capa = borde * clamp(1.6 - w*3.0, 0.0, 1.0) * (1.0 - abs(n.z)*0.9);\n' +
    '  vec3 c = uColor * (0.22 + 0.9*d) * (1.0 - 0.45*capa) + s;\n' +
    '  o = vec4(pow(c, vec3(1.0/1.15)), 1.0);\n' +
    '}';

  var VS_LINEA = '#version 300 es\nin vec3 aPos; uniform mat4 uVista; uniform mat4 uProy;\n' +
    'void main(){ gl_Position = uProy * uVista * vec4(aPos,1.0); }';
  var FS_LINEA = '#version 300 es\nprecision mediump float; uniform vec4 uColor; out vec4 o; void main(){ o = uColor; }';

  // ---------- Matrices 4×4 (columna mayor) ----------
  function mul(a, b) {
    var r = new Float32Array(16);
    for (var i = 0; i < 4; i++) for (var j = 0; j < 4; j++) {
      r[j * 4 + i] = a[i] * b[j * 4] + a[4 + i] * b[j * 4 + 1] + a[8 + i] * b[j * 4 + 2] + a[12 + i] * b[j * 4 + 3];
    }
    return r;
  }
  function tras(x, y, z) { return new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, x,y,z,1]); }
  function rotX(a) { var c = Math.cos(a), s = Math.sin(a); return new Float32Array([1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,0,0,1]); }
  function rotZ(a) { var c = Math.cos(a), s = Math.sin(a); return new Float32Array([c,s,0,0, -s,c,0,0, 0,0,1,0, 0,0,0,1]); }
  function persp(fov, asp, n, f) {
    var t = 1 / Math.tan(fov / 2);
    return new Float32Array([t / asp,0,0,0, 0,t,0,0, 0,0,(f + n) / (n - f),-1, 0,0,2 * f * n / (n - f),0]);
  }

  function programa(gl, vs, fs) {
    function sh(tipo, src) {
      var s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }
    var p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  function radioDe(min, max) {
    var dx = max[0] - min[0], dy = max[1] - min[1], dz = max[2] - min[2];
    return Math.sqrt(dx * dx + dy * dy + dz * dz) / 2;
  }

  function hexARgb(h) {
    var n = parseInt(h.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map(function (c) { return Math.pow(c, 1.15); });
  }

  function crear(lienzo, opciones) {
    var gl = lienzo.getContext('webgl2', { antialias: true, alpha: true, preserveDrawingBuffer: !!(opciones && opciones.capturable) });
    if (!gl) return null;
    var reducir = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var pMalla = programa(gl, VS, FS), pLinea = programa(gl, VS_LINEA, FS_LINEA);
    var malla = gl.createVertexArray(), cama = gl.createVertexArray();
    var nTri = 0, nLineas = 0, radio = 50, alto = 10;
    var estado = { yaw: -0.6, elev: 0.5, zoom: 1, color: hexARgb('#2B2F33'), capa: 0.2, auto: !reducir };
    var sucio = true, visible = true, cuadro = 0;

    function cargar(v, min, max) {
      var cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2, z0 = min[2];
      var n = v.length / 9;
      var datos = new Float32Array(n * 18);
      var caras = new Float32Array(n * 3);
      for (var i = 0; i < n; i++) {
        var o = i * 9;
        var ux = v[o + 3] - v[o], uy = v[o + 4] - v[o + 1], uz = v[o + 5] - v[o + 2];
        var wx = v[o + 6] - v[o], wy = v[o + 7] - v[o + 1], wz = v[o + 8] - v[o + 2];
        var nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
        var l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        caras[i * 3] = nx / l; caras[i * 3 + 1] = ny / l; caras[i * 3 + 2] = nz / l;
      }
      // Normales suaves (con ángulo de quiebre de 40°) para que las curvas no se vean facetadas
      var suave = n <= 600000, acum = null, idx = null;
      if (suave) {
        var mapa = new Map(), q = 1e4 / (radioDe(min, max) || 1);
        idx = new Uint32Array(n * 3);
        var lista = [];
        for (var k = 0; k < n * 3; k++) {
          var clave = Math.round(v[k * 3] * q) + ',' + Math.round(v[k * 3 + 1] * q) + ',' + Math.round(v[k * 3 + 2] * q);
          var id = mapa.get(clave);
          if (id === undefined) { id = lista.length / 3; mapa.set(clave, id); lista.push(0, 0, 0); }
          idx[k] = id;
          var f = Math.floor(k / 3);
          lista[id * 3] += caras[f * 3]; lista[id * 3 + 1] += caras[f * 3 + 1]; lista[id * 3 + 2] += caras[f * 3 + 2];
        }
        acum = lista;
      }
      var COS = Math.cos(40 * Math.PI / 180);
      for (var t2 = 0; t2 < n * 3; t2++) {
        var cara = Math.floor(t2 / 3), fx = caras[cara * 3], fy = caras[cara * 3 + 1], fz = caras[cara * 3 + 2];
        var mx = fx, my = fy, mz = fz;
        if (suave) {
          var j = idx[t2], ax = acum[j * 3], ay = acum[j * 3 + 1], az = acum[j * 3 + 2];
          var la = Math.sqrt(ax * ax + ay * ay + az * az) || 1; ax /= la; ay /= la; az /= la;
          if (ax * fx + ay * fy + az * fz > COS) { mx = ax; my = ay; mz = az; }
        }
        datos.set([v[t2 * 3] - cx, v[t2 * 3 + 1] - cy, v[t2 * 3 + 2] - z0, mx, my, mz], t2 * 6);
      }
      gl.bindVertexArray(malla);
      var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, datos, gl.STATIC_DRAW);
      var aPos = gl.getAttribLocation(pMalla, 'aPos'), aNor = gl.getAttribLocation(pMalla, 'aNor');
      gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(aNor); gl.vertexAttribPointer(aNor, 3, gl.FLOAT, false, 24, 12);
      nTri = n;

      var dx = max[0] - min[0], dy = max[1] - min[1];
      alto = max[2] - min[2];
      radio = Math.sqrt(dx * dx + dy * dy + alto * alto) / 2 || 1;
      // Cama: cuadrícula de 10 mm (o 50 mm en piezas grandes) bajo la pieza
      var paso = radio > 150 ? 50 : 10, ext = Math.ceil((Math.max(dx, dy) / 2 + radio * 0.35) / paso) * paso;
      var lin = [];
      for (var t = -ext; t <= ext + 1e-6; t += paso) lin.push(-ext, t, 0, ext, t, 0, t, -ext, 0, t, ext, 0);
      gl.bindVertexArray(cama);
      var bl = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bl); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lin), gl.STATIC_DRAW);
      var lp = gl.getAttribLocation(pLinea, 'aPos');
      gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 0, 0);
      nLineas = lin.length / 3;
      gl.bindVertexArray(null);
      estado.zoom = 1;
      pedir();
    }

    function ajustarTam() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var w = Math.round(lienzo.clientWidth * dpr), h = Math.round(lienzo.clientHeight * dpr);
      if (lienzo.width !== w || lienzo.height !== h) { lienzo.width = w; lienzo.height = h; }
    }

    function dibujar(ahora) {
      cuadro = 0;
      if (estado.auto && visible && ahora) { estado.yaw += 0.006; sucio = true; }
      if (!sucio) return;
      sucio = false;
      ajustarTam();
      gl.viewport(0, 0, lienzo.width, lienzo.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (!nTri) return;
      gl.enable(gl.DEPTH_TEST);
      var fov = 0.6, dist = radio / Math.sin(fov / 2) * 1.05 / estado.zoom;
      var vista = mul(tras(0, 0, -dist), mul(rotX(estado.elev - Math.PI / 2), mul(rotZ(estado.yaw), tras(0, 0, -alto / 2))));
      var proy = persp(fov, lienzo.width / Math.max(lienzo.height, 1), dist * 0.02, dist * 4);

      gl.useProgram(pLinea);
      gl.uniformMatrix4fv(gl.getUniformLocation(pLinea, 'uVista'), false, vista);
      gl.uniformMatrix4fv(gl.getUniformLocation(pLinea, 'uProy'), false, proy);
      gl.uniform4f(gl.getUniformLocation(pLinea, 'uColor'), 0.55, 0.6, 0.66, 0.55);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(cama); gl.drawArrays(gl.LINES, 0, nLineas);
      gl.disable(gl.BLEND);

      gl.useProgram(pMalla);
      gl.uniformMatrix4fv(gl.getUniformLocation(pMalla, 'uVista'), false, vista);
      gl.uniformMatrix4fv(gl.getUniformLocation(pMalla, 'uProy'), false, proy);
      gl.uniform3fv(gl.getUniformLocation(pMalla, 'uColor'), estado.color);
      gl.uniform1f(gl.getUniformLocation(pMalla, 'uCapa'), estado.capa);
      gl.bindVertexArray(malla); gl.drawArrays(gl.TRIANGLES, 0, nTri * 3);
      gl.bindVertexArray(null);
    }

    function bucle(t) { dibujar(t); if (estado.auto && visible) pedir(); }
    function pedir() { if (!cuadro) cuadro = requestAnimationFrame(bucle); sucio = true; }

    // ---------- Interacción: arrastrar, rueda y pellizco ----------
    var punteros = {}, distPrevia = 0;
    lienzo.addEventListener('pointerdown', function (e) {
      estado.auto = false; lienzo.setPointerCapture(e.pointerId);
      punteros[e.pointerId] = { x: e.clientX, y: e.clientY };
    });
    lienzo.addEventListener('pointermove', function (e) {
      var p = punteros[e.pointerId]; if (!p) return;
      var ids = Object.keys(punteros);
      if (ids.length === 2) {
        p.x = e.clientX; p.y = e.clientY;
        var a = punteros[ids[0]], b = punteros[ids[1]];
        var d = Math.hypot(a.x - b.x, a.y - b.y);
        if (distPrevia) estado.zoom = Math.min(20, Math.max(0.5, estado.zoom * d / distPrevia));
        distPrevia = d;
      } else {
        estado.yaw += (e.clientX - p.x) * 0.01;
        estado.elev = Math.min(1.45, Math.max(0.05, estado.elev + (e.clientY - p.y) * 0.01));
        p.x = e.clientX; p.y = e.clientY;
      }
      pedir();
    });
    function soltar(e) { delete punteros[e.pointerId]; distPrevia = 0; }
    lienzo.addEventListener('pointerup', soltar);
    lienzo.addEventListener('pointercancel', soltar);
    lienzo.addEventListener('wheel', function (e) {
      e.preventDefault(); estado.auto = false;
      estado.zoom = Math.min(20, Math.max(0.5, estado.zoom * Math.exp(-e.deltaY * 0.0015)));
      pedir();
    }, { passive: false });
    lienzo.addEventListener('keydown', function (e) {
      var k = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] }[e.key];
      if (k) { e.preventDefault(); estado.auto = false; estado.yaw += k[0]; estado.elev = Math.min(1.45, Math.max(0.05, estado.elev + k[1])); pedir(); }
      if (e.key === '+' || e.key === '-') { estado.zoom = Math.min(20, Math.max(0.5, estado.zoom * (e.key === '+' ? 1.2 : 1 / 1.2))); pedir(); }
    });

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (en) { visible = en[0].isIntersecting; if (visible) pedir(); }).observe(lienzo);
    }
    if ('ResizeObserver' in window) new ResizeObserver(pedir).observe(lienzo);

    return {
      cargar: cargar,
      color: function (hex) { estado.color = hexARgb(hex); pedir(); },
      capa: function (mm) { estado.capa = mm; pedir(); },
      vista: function (yaw, elev, zoom) { estado.auto = false; estado.yaw = yaw; estado.elev = elev; estado.zoom = zoom || 1; pedir(); dibujar(); }
    };
  }

  window.EPVisor = Object.freeze({ crear: crear });
})();
