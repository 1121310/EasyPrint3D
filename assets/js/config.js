/*
 * EasyPrint3D — configuración del negocio.
 * Este es el ÚNICO archivo que necesitas editar para cambiar precios,
 * tiempos de envío o datos de contacto. Todos los valores están en COP.
 */
(function (root) {
  'use strict';

  var CONFIG = {
    negocio: {
      nombre: 'EasyPrint 3D',
      ciudadBase: 'Bogotá',
      correoFormulario: 'customerservice12025@hotmail.com', // ver README: usa el alias aleatorio de FormSubmit
      instagram: 'imprimeeasy_3d',
      // WhatsApp con indicativo y sin espacios, p. ej. '573001234567'. Vacío = el botón no se muestra.
      whatsapp: ''
    },

    // Volumen máximo de impresión en una sola pieza (mm)
    volumenMaximo: { x: 220, y: 220, z: 250 },

    // Densidad (g/cm³) y precio por gramo (COP) de cada material
    materiales: {
      pla:  { nombre: 'PLA',  densidad: 1.24, precioGramo: 180, uso: 'Prototipos, figuras, piezas decorativas', calor: 'Hasta ≈ 55 °C', acabado: 'Mate o brillante, muchos colores' },
      petg: { nombre: 'PETG', densidad: 1.27, precioGramo: 220, uso: 'Piezas funcionales, resistentes a la humedad', calor: 'Hasta ≈ 75 °C', acabado: 'Brillante, algo traslúcido' },
      abs:  { nombre: 'ABS',  densidad: 1.04, precioGramo: 240, uso: 'Piezas que soportan calor y golpes', calor: 'Hasta ≈ 95 °C', acabado: 'Mate, se puede lijar y pintar' },
      tpu:  { nombre: 'TPU',  densidad: 1.21, precioGramo: 380, uso: 'Piezas flexibles: fundas, empaques, soportes', calor: 'Hasta ≈ 60 °C', acabado: 'Flexible, tipo caucho' }
    },

    // Altura de capa y velocidad aproximada (gramos impresos por hora)
    calidades: {
      borrador: { nombre: 'Borrador (capa 0,28 mm)', capa: 0.28, gramosHora: 22, factor: 0.9 },
      estandar: { nombre: 'Estándar (capa 0,20 mm)', capa: 0.20, gramosHora: 15, factor: 1.0 },
      alta:     { nombre: 'Alta definición (capa 0,12 mm)', capa: 0.12, gramosHora: 8, factor: 1.15 }
    },

    precioHoraMaquina: 2500,  // energía, desgaste, mantenimiento
    cargoPreparacion: 6000,   // laminado y revisión del archivo, una vez por pedido
    pedidoMinimo: 15000,

    // Porción del volumen que siempre es pared sólida (paredes + techos + pisos)
    fraccionParedes: 0.35,
    // Cuando no hay STL: qué fracción de la caja (largo × ancho × alto) ocupa la pieza
    factorRellenoCaja: 0.3,

    acabados: {
      ninguno:  { nombre: 'Sin acabado (soportes retirados)', recargo: 0 },
      lijado:   { nombre: 'Lijado y limpieza fina', recargo: 0.15 },
      imprimado:{ nombre: 'Lijado + base para pintar', recargo: 0.30 }
    },

    // Descuento por cantidad: desde N unidades
    descuentos: [
      { desde: 25, porcentaje: 0.15 },
      { desde: 10, porcentaje: 0.10 },
      { desde: 5,  porcentaje: 0.05 }
    ],

    // Envíos nacionales por zona. kgExtra se cobra por cada kg sobre el primero.
    zonasEnvio: {
      recoger: { nombre: 'Recoger en Bogotá',       base: 0,     kgExtra: 0,    dias: 'Coordinamos punto y hora' },
      express: { nombre: 'Bogotá express',          base: 16000, kgExtra: 2000, dias: 'El mismo día si la pieza está lista antes de las 12 m.' },
      bogota:  { nombre: 'Bogotá D.C.',             base: 9000,  kgExtra: 2000, dias: '1 a 2 días hábiles' },
      centro:  { nombre: 'Zona centro',             base: 14000, kgExtra: 3000, dias: '2 a 3 días hábiles' },
      nacional:{ nombre: 'Ciudades principales',    base: 18000, kgExtra: 4000, dias: '3 a 5 días hábiles' },
      especial:{ nombre: 'Destinos de difícil acceso', base: 32000, kgExtra: 7000, dias: '5 a 10 días hábiles' }
    },

    departamentos: {
      'Bogotá D.C.': 'bogota',
      'Amazonas': 'especial', 'Antioquia': 'nacional', 'Arauca': 'especial', 'Atlántico': 'nacional',
      'Bolívar': 'nacional', 'Boyacá': 'centro', 'Caldas': 'nacional', 'Caquetá': 'especial',
      'Casanare': 'nacional', 'Cauca': 'nacional', 'Cesar': 'nacional', 'Chocó': 'especial',
      'Córdoba': 'nacional', 'Cundinamarca': 'centro', 'Guainía': 'especial', 'Guaviare': 'especial',
      'Huila': 'nacional', 'La Guajira': 'nacional', 'Magdalena': 'nacional', 'Meta': 'centro',
      'Nariño': 'nacional', 'Norte de Santander': 'nacional', 'Putumayo': 'especial', 'Quindío': 'nacional',
      'Risaralda': 'nacional', 'San Andrés y Providencia': 'especial', 'Santander': 'nacional',
      'Sucre': 'nacional', 'Tolima': 'centro', 'Valle del Cauca': 'nacional', 'Vaupés': 'especial',
      'Vichada': 'especial'
    },

    // Peso del empaque por pedido (g)
    pesoEmpaque: 250
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = CONFIG;
  else root.EP_CONFIG = Object.freeze(CONFIG);
})(this);
