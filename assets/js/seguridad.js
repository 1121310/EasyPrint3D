/*
 * EasyPrint3D — capa de seguridad del lado del cliente.
 *
 * El sitio es estático (sin servidor ni base de datos propios), así que la
 * superficie de ataque es pequeña. Este archivo:
 *   1. Impide que la página se cargue dentro de un iframe ajeno (clickjacking).
 *   2. Limpia y valida todo lo que escribe el usuario antes de enviarlo.
 *   3. Verifica que los archivos subidos sean realmente modelos 3D.
 *   4. Frena el envío masivo (bots / spam) desde el navegador.
 * Las funciones son puras para poder probarlas en `tests/`.
 */
(function (root) {
  'use strict';

  // ---------- 1. Anti-clickjacking ----------
  function bloquearIframes(win) {
    try {
      if (win && win.top !== win.self) {
        win.document.documentElement.hidden = true;
        win.top.location = win.self.location.href;
      }
    } catch (e) {
      // Si el marco es de otro origen y no deja redirigir, la página queda oculta.
      if (win && win.document) win.document.documentElement.hidden = true;
    }
  }

  // ---------- 2. Limpieza de texto ----------
  // Caracteres de control, de ancho cero y de cambio de dirección (usados para ocultar código)
  var RE_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
  var RE_INVISIBLES = /[​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;

  function limpiarTexto(valor, max, multilinea) {
    if (typeof valor !== 'string') return '';
    var s = valor.normalize('NFC').replace(RE_CONTROL, '').replace(RE_INVISIBLES, '');
    if (multilinea) {
      s = s.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n');
    } else {
      s = s.replace(/\s+/g, ' ');
    }
    s = s.trim();
    return max ? s.slice(0, max) : s;
  }

  // Patrones típicos de inyección (XSS, HTML, SQL, plantillas)
  var PATRONES_PELIGROSOS = [
    /<\s*\/?\s*[a-z!?]/i,                 // cualquier etiqueta HTML
    /javascript\s*:/i, /vbscript\s*:/i, /data\s*:\s*text\/html/i,
    /\bon[a-z]+\s*=/i,                     // onerror=, onload=...
    /&#x?[0-9a-f]+;?|&(lt|gt|quot|apos|amp);/i, // entidades codificadas
    /\$\{|\{\{|\}\}|<%|%>/,                // plantillas
    /\b(union\s+(all\s+)?select|drop\s+table|insert\s+into|delete\s+from|update\s+\w+\s+set)\b/i,
    /('|")\s*(or|and)\s+('|")?\d+('|")?\s*=\s*('|")?\d+/i, // ' or 1=1
    /;\s*--|\/\*[\s\S]*\*\//               // comentarios SQL
  ];

  function pareceMalicioso(texto) {
    if (typeof texto !== 'string') return false;
    for (var i = 0; i < PATRONES_PELIGROSOS.length; i++) {
      if (PATRONES_PELIGROSOS[i].test(texto)) return true;
    }
    return false;
  }

  // Evita "inyección de fórmulas" si el correo termina copiado en Excel
  function neutralizarFormula(texto) {
    return /^[=+\-@\t\r|]/.test(texto) ? "'" + texto : texto;
  }

  // ---------- 3. Validadores por campo ----------
  var RE_NOMBRE = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ' .-]{2,80}$/;
  var RE_CIUDAD = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ .-]{2,60}$/;
  var RE_DIRECCION = /^[A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ#°º.,\- ]{5,120}$/;
  var RE_EMAIL = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}$/;

  function resultado(ok, valor, error) { return { ok: ok, valor: valor, error: error || '' }; }

  var validar = {
    nombre: function (v) {
      var s = limpiarTexto(v, 80);
      if (!s) return resultado(false, s, 'Escribe tu nombre.');
      if (!RE_NOMBRE.test(s) || pareceMalicioso(s)) return resultado(false, s, 'Usa solo letras, espacios y guiones.');
      return resultado(true, s);
    },
    email: function (v) {
      var s = limpiarTexto(v, 254).toLowerCase();
      if (!s) return resultado(false, s, 'Escribe tu correo.');
      if (!RE_EMAIL.test(s) || s.indexOf('..') !== -1) return resultado(false, s, 'Revisa el correo, por ejemplo nombre@dominio.com.');
      return resultado(true, s);
    },
    telefono: function (v) {
      var s = limpiarTexto(v, 20).replace(/[\s().-]/g, '');
      if (!s) return resultado(false, s, 'Escribe un celular para coordinar el envío.');
      var m = s.match(/^(\+?57)?(3\d{9}|60\d{8})$/);
      if (!m) return resultado(false, s, 'Usa un número colombiano de 10 dígitos, p. ej. 3001234567.');
      return resultado(true, m[2]);
    },
    ciudad: function (v) {
      var s = limpiarTexto(v, 60);
      if (!s) return resultado(false, s, 'Escribe la ciudad o municipio.');
      if (!RE_CIUDAD.test(s) || pareceMalicioso(s)) return resultado(false, s, 'Usa solo letras y espacios.');
      return resultado(true, s);
    },
    direccion: function (v, requerida) {
      var s = limpiarTexto(v, 120);
      if (!s) return requerida ? resultado(false, s, 'Escribe la dirección de entrega.') : resultado(true, s);
      if (!RE_DIRECCION.test(s) || pareceMalicioso(s)) return resultado(false, s, 'Usa letras, números y los signos # - . ,');
      return resultado(true, s);
    },
    mensaje: function (v) {
      var s = limpiarTexto(v, 1500, true);
      if (pareceMalicioso(s)) return resultado(false, s, 'Quita el código o los signos < > del mensaje.');
      var enlaces = (s.match(/https?:\/\//gi) || []).length;
      if (enlaces > 2) return resultado(false, s, 'Incluye máximo 2 enlaces.');
      return resultado(true, neutralizarFormula(s));
    },
    opcion: function (v, permitidas) {
      return Object.prototype.hasOwnProperty.call(permitidas, v)
        ? resultado(true, v)
        : resultado(false, '', 'Elige una opción de la lista.');
    },
    numero: function (v, min, max, entero) {
      var n = Number(v);
      if (!isFinite(n) || n < min || n > max || (entero && Math.floor(n) !== n)) {
        return resultado(false, n, 'Usa un valor entre ' + min + ' y ' + max + '.');
      }
      return resultado(true, n);
    }
  };

  // ---------- 4. Archivos 3D ----------
  var MAX_BYTES = 10 * 1024 * 1024; // también lo revisan nginx y el servidor
  var EXTENSIONES = { stl: 1, obj: 1, '3mf': 1, step: 1, stp: 1 };

  function nombreArchivoSeguro(nombre) {
    var base = String(nombre || '').split(/[\\/]/).pop();
    base = limpiarTexto(base, 100).replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
    return base || 'modelo';
  }

  function extension(nombre) {
    var partes = String(nombre || '').toLowerCase().split('.');
    return partes.length > 1 ? partes.pop() : '';
  }

  // Revisa nombre, tamaño y "firma" interna del archivo (no confía en la extensión)
  function validarArchivo(nombre, bytes) {
    var ext = extension(nombre);
    if (!EXTENSIONES[ext]) return resultado(false, null, 'Sube un archivo STL, OBJ, 3MF o STEP.');
    if (!bytes || !bytes.byteLength) return resultado(false, null, 'El archivo está vacío.');
    if (bytes.byteLength > MAX_BYTES) return resultado(false, null, 'El archivo pesa más de 10 MB. Envíalo comprimido o escríbenos.');

    var u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    var cabecera = '';
    for (var i = 0; i < Math.min(512, u8.length); i++) cabecera += String.fromCharCode(u8[i]);

    // Ejecutables y scripts disfrazados
    if (/^MZ|^\x7FELF|^#!|^%PDF|<script|<\?php/i.test(cabecera)) {
      return resultado(false, null, 'El archivo no es un modelo 3D válido.');
    }

    var valido = false;
    if (ext === 'stl') {
      var esBinario = u8.length >= 84 &&
        (84 + 50 * new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint32(80, true)) === u8.length;
      valido = esBinario || /^\s*solid[\s\S]*facet/i.test(cabecera);
    } else if (ext === '3mf') {
      valido = u8[0] === 0x50 && u8[1] === 0x4B && u8[2] === 0x03 && u8[3] === 0x04; // ZIP
    } else if (ext === 'obj') {
      valido = /^(#.*\n|\s*\n|mtllib .*\n|o .*\n|g .*\n)*\s*v\s+-?\d/m.test(cabecera);
    } else if (ext === 'step' || ext === 'stp') {
      valido = /^\s*ISO-10303-21/.test(cabecera);
    }
    if (!valido) return resultado(false, null, 'El contenido no coincide con un archivo .' + ext + '.');
    return resultado(true, nombreArchivoSeguro(nombre));
  }

  // ---------- 5. Anti-spam ----------
  var CLAVE_ENVIOS = 'ep3d_envios';
  var VENTANA_MS = 10 * 60 * 1000;
  var MAX_ENVIOS = 3;
  var TIEMPO_MINIMO_MS = 4000;

  function leerEnvios(storage, ahora) {
    try {
      var lista = JSON.parse(storage.getItem(CLAVE_ENVIOS) || '[]');
      if (!Array.isArray(lista)) return [];
      return lista.filter(function (t) { return typeof t === 'number' && ahora - t < VENTANA_MS; });
    } catch (e) { return []; }
  }

  function puedeEnviar(storage, ahora, inicioFormulario) {
    if (inicioFormulario && ahora - inicioFormulario < TIEMPO_MINIMO_MS) {
      return resultado(false, null, 'Revisa los datos un momento antes de enviar.');
    }
    if (!storage) return resultado(true, null);
    if (leerEnvios(storage, ahora).length >= MAX_ENVIOS) {
      return resultado(false, null, 'Ya enviaste varias solicitudes. Intenta de nuevo en unos minutos.');
    }
    return resultado(true, null);
  }

  function registrarEnvio(storage, ahora) {
    if (!storage) return;
    try {
      var lista = leerEnvios(storage, ahora);
      lista.push(ahora);
      storage.setItem(CLAVE_ENVIOS, JSON.stringify(lista));
    } catch (e) { /* modo privado: no pasa nada */ }
  }

  var API = {
    bloquearIframes: bloquearIframes,
    limpiarTexto: limpiarTexto,
    pareceMalicioso: pareceMalicioso,
    neutralizarFormula: neutralizarFormula,
    validar: validar,
    validarArchivo: validarArchivo,
    nombreArchivoSeguro: nombreArchivoSeguro,
    puedeEnviar: puedeEnviar,
    registrarEnvio: registrarEnvio,
    MAX_BYTES: MAX_BYTES
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = API;
  } else {
    root.EPSeguridad = Object.freeze(API);
    bloquearIframes(root);
  }
})(this);
