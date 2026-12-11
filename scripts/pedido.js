#!/usr/bin/env node
/*
 * Actualiza el estado de los pedidos (pedidos.json) desde la terminal.
 *
 *   node scripts/pedido.js nuevo                          → crea un código y lo registra como "recibido"
 *   node scripts/pedido.js estado EP-XXXXX-XXXXX impresion
 *   node scripts/pedido.js estado EP-XXXXX-XXXXX enviado --transportadora Servientrega --guia 123456789
 *   node scripts/pedido.js estado EP-XXXXX-XXXXX calidad --nota "Pieza lista, pasa a empaque"
 *   node scripts/pedido.js estado EP-XXXXX-XXXXX recibido --recoger   (el cliente recoge en Bogotá)
 *   node scripts/pedido.js ver EP-XXXXX-XXXXX
 *   node scripts/pedido.js borrar EP-XXXXX-XXXXX
 *
 * Estados: recibido, confirmado, impresion, calidad, enviado, entregado
 * Después: git add pedidos.json && git commit -m "Actualiza pedidos" && git push
 * (o usa la página admin/pedidos.html desde el celular).
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const P = require('../assets/js/pedido-codigo.js');

const ARCHIVO = path.join(__dirname, '..', 'pedidos.json');
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });

function leer() {
  try { return JSON.parse(fs.readFileSync(ARCHIVO, 'utf8')); }
  catch { return { actualizado: hoy(), pedidos: {} }; }
}
function guardar(db) {
  fs.writeFileSync(ARCHIVO, JSON.stringify(db, null, 2) + '\n');
}
function opciones(args) {
  const o = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--recoger') o.recoger = true;
    else if (args[i].startsWith('--')) o[args[i].slice(2)] = args[++i];
  }
  return o;
}
function salir(msg) { console.error(msg); process.exit(1); }

async function main() {
  const [cmd, codigoCrudo, ...resto] = process.argv.slice(2);
  const db = leer();

  if (cmd === 'nuevo') {
    const codigo = P.generar();
    P.aplicar(db, await P.huella(codigo), { estado: 'recibido', fecha: hoy() });
    guardar(db);
    return console.log('Pedido creado: ' + codigo);
  }

  const codigo = P.normalizar(codigoCrudo);
  if (!codigo) salir('Escribe un código válido, por ejemplo EP-7KM3Q-X9TWA.');
  const clave = await P.huella(codigo);

  if (cmd === 'ver') {
    return console.log(db.pedidos[clave] ? JSON.stringify(db.pedidos[clave], null, 2) : 'No existe ' + codigo);
  }
  if (cmd === 'borrar') {
    delete db.pedidos[clave]; guardar(db);
    return console.log('Borrado ' + codigo);
  }
  if (cmd === 'estado') {
    const [estado, ...flags] = resto;
    if (!P.ESTADOS.includes(estado)) salir('Estado no válido. Usa: ' + P.ESTADOS.join(', '));
    const o = opciones(flags);
    const fecha = o.fecha || hoy();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) salir('La fecha debe ser AAAA-MM-DD.');
    P.aplicar(db, clave, { estado, fecha, transportadora: o.transportadora, guia: o.guia, nota: o.nota, recoger: o.recoger });
    guardar(db);
    return console.log(codigo + ' → ' + estado);
  }
  salir('Comandos: nuevo | estado | ver | borrar  (lee el comentario al inicio de este archivo)');
}
main();
