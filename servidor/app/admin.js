// EasyPrint 3D — herramientas de administración que SOLO se usan desde la Raspberry.
// No las llames directamente: usa  sudo bash servidor/admin.sh <orden>  (detiene y reinicia el servicio).
//
//   crear-admin            crea (o convierte) una cuenta de administrador
//   clave-admin            cambia la contraseña de un administrador
//   quitar-dos-pasos       quita la verificación en dos pasos (si perdiste el celular)
//   pruebas                crea cuentas y pedidos inventados, o los deja como nuevos (ver pruebas.js)
//   borrar-pruebas         los quita todos
//   verificar              revisa que el registro de auditoría no haya sido alterado
'use strict';
const readline = require('node:readline');
const C = require('./cripto');
const { Almacen } = require('./almacen');
const { problemaClave, correoValido, nombreValido } = require('./servidor');

const dir = process.env.EP3D_DATOS || '/var/lib/easyprint3d-web';

function preguntar(texto, oculto) {
  return new Promise((ok) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (oculto) {
      rl._writeToOutput = (s) => { if (s.includes(texto)) rl.output.write(texto); };
    }
    rl.question(texto, (r) => { rl.close(); if (oculto) process.stdout.write('\n'); ok(r); });
  });
}

async function pedirClave(correo) {
  for (;;) {
    const a = await preguntar('Contraseña nueva (no se ve al escribir): ', true);
    const p = problemaClave(a, correo);
    if (p) { console.log('  ' + p); continue; }
    const b = await preguntar('Repítela: ', true);
    if (a !== b) { console.log('  No coinciden. Otra vez.'); continue; }
    return a;
  }
}

async function main() {
  const orden = process.argv[2];
  const db = new Almacen(dir);
  const U = db.datos.usuarios;
  const buscar = async () => {
    const correo = correoValido(await preguntar('Correo del administrador: '));
    if (!correo) { console.error('Correo inválido.'); process.exit(1); }
    return { correo, u: Object.values(U).find((x) => x.correo === correo) };
  };

  if (orden === 'crear-admin') {
    const { correo, u } = await buscar();
    if (u) {
      u.rol = 'admin';
      u.hash = await C.hashClave(await pedirClave(correo), db.claves.pimienta);
      console.log('La cuenta existente quedó como administrador con la contraseña nueva.');
    } else {
      let nombre;
      while (!(nombre = nombreValido(await preguntar('Tu nombre: ')))) console.log('  Solo letras, por favor.');
      const id = C.ficha(12);
      U[id] = { id, nombre, correo, rol: 'admin', hash: await C.hashClave(await pedirClave(correo), db.claves.pimienta),
        creado: new Date().toISOString(), totp: null };
      console.log('Administrador creado.');
    }
    db.guardar();
    db.auditar({ evento: 'admin_creado_en_la_pi', usuario: Object.values(U).find((x) => x.correo === correo).id });
    console.log('Ahora entra a la página, ve a "Mi cuenta" y activa la verificación en dos pasos: el panel la exige.');
  } else if (orden === 'clave-admin') {
    const { correo, u } = await buscar();
    if (!u || u.rol !== 'admin') { console.error('No hay un administrador con ese correo.'); process.exit(1); }
    u.hash = await C.hashClave(await pedirClave(correo), db.claves.pimienta);
    for (const [h, s] of Object.entries(db.datos.sesiones)) if (s.usuario === u.id) delete db.datos.sesiones[h];
    db.guardar();
    db.auditar({ evento: 'clave_admin_en_la_pi', usuario: u.id });
    console.log('Contraseña cambiada. Se cerraron todas sus sesiones.');
  } else if (orden === 'quitar-dos-pasos') {
    const { u } = await buscar();
    if (!u) { console.error('No existe esa cuenta.'); process.exit(1); }
    u.totp = null;
    db.guardar();
    db.auditar({ evento: 'dos_pasos_quitado_en_la_pi', usuario: u.id });
    console.log('Listo. Vuelve a activarla desde "Mi cuenta" con tu celular nuevo.');
  } else if (orden === 'pruebas') {
    const clave = await require('./pruebas').crear(db);
    db.auditar({ evento: 'pruebas_creadas', usuario: null });
    console.log(`
Listo. Contraseña de todas las cuentas de prueba:  ${clave}

  cliente1@easyprint.test      cliente con tres pedidos
  cliente2@easyprint.test      cliente que dice que ya pagó
  trabajador1@easyprint.test   trabajador, ve pedidos y pagos
  trabajador2@easyprint.test   trabajador, solo mensajes

Los trabajadores de prueba entran sin verificación en dos pasos.
Para dejarlas como nuevas, corre este mismo comando. Antes de abrir al público: borrar-pruebas`);
  } else if (orden === 'borrar-pruebas') {
    const T = require('./pruebas'), h = T.buscar(db);
    if (!h.ids.size && !h.pedidos.length) { console.log('No hay nada de prueba.'); return; }
    console.log(`Se van a borrar ${h.ids.size} cuentas @easyprint.test y ${h.pedidos.length} pedidos, con sus archivos y mensajes:`);
    for (const p of h.pedidos) console.log('  ' + p.codigo + '  ' + (p.resumen || ''));
    if ((await preguntar('Escribe SI para borrarlos: ')).trim() !== 'SI') { console.log('No se borró nada.'); return; }
    const r = T.borrar(db);
    db.auditar({ evento: 'pruebas_borradas', usuario: null });
    console.log(`Borrado: ${r.cuentas} cuentas, ${r.pedidos} pedidos y ${r.mensajes} mensajes. Lo demás sigue igual.`);
    if (r.qr) console.log('OJO: el QR de Bre-B lo cargó una cuenta de prueba. Entra a Pagos y pon el tuyo.');
  } else if (orden === 'codigo') {
    console.log(db.datos.identidad ? require('./sobre').huella(db.datos.identidad.publica) : 'Todavía no existe: abre el panel una vez.');
  } else if (orden === 'verificar') {
    const r = db.verificarAuditoria();
    console.log(r.ok ? `Registro íntegro: ${r.lineas} eventos, ninguno alterado.` : `ALERTA: el registro fue alterado en la línea ${r.rota}.`);
    process.exit(r.ok ? 0 : 2);
  } else {
    console.log('Órdenes: crear-admin | clave-admin | quitar-dos-pasos | verificar | codigo | pruebas | borrar-pruebas');
    process.exit(2);
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
