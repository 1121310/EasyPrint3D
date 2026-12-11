# EasyPrint 3D

Página de EasyPrint 3D: impresión 3D de alta calidad con envíos a los 32 departamentos de Colombia.

Es un sitio 100 % estático (HTML, CSS y JavaScript), alojado gratis en GitHub Pages. No usa servidores, bases de datos, claves de API ni librerías externas. El único servicio externo es **FormSubmit** (gratis, sin registro), que reenvía cada cotización a tu correo con el archivo adjunto.

## Páginas

| Archivo | Qué es |
|---|---|
| `index.html` | Inicio: materiales, cómo funciona, trabajos, envíos y preguntas frecuentes |
| `cotizar.html` | Cotizador: lee el STL en el navegador, calcula precio y envío, y envía la solicitud |
| `pedido.html` | Ver mi pedido: el cliente escribe su código y ve en qué etapa va, con la guía de envío |
| `admin/pedidos.html` | Tu panel para cambiar el estado de los pedidos desde el celular (no guarda nada: prepara el archivo) |
| `gracias.html` | Confirmación después de enviar, con el código de pedido |
| `404.html` | Página de error de GitHub Pages |
| `contacto.html`, `productos.html` | Redirigen a las páginas nuevas para que los enlaces viejos sigan funcionando |

## Cambiar precios, envíos o contacto

Todo está en **`assets/js/config.js`**. Ahí editas:

- `precioGramo` de cada material, `precioHoraMaquina`, `cargoPreparacion` y `pedidoMinimo`
- Costos y tiempos de envío por zona (`zonasEnvio`) y la zona de cada departamento
- Descuentos por cantidad
- Tu WhatsApp (`whatsapp: '573001234567'`): si lo llenas, aparece el botón "Pedir por WhatsApp"
- **Envíos**: solo las zonas con `publico: true` muestran precio (hoy: Bogotá estándar, Bogotá express y recoger). Las demás aparecen como "Por confirmar" y el cotizador no suma el envío. Cuando tengas tarifas nacionales, pon los valores y cambia `publico` a `true`.
- **Punto de salida del mapa** (`origenRutas`): hoy la Estación Universidades

Las tablas de la página de inicio se generan desde ese archivo, así que los precios siempre coinciden con el cotizador.

## Ver mi pedido: cómo actualizar un pedido

Cada cotización trae un código (por ejemplo `EP-7KM3Q-X9TWA`) en el asunto del correo. El cliente lo recibe también en su correo de confirmación y en la página de gracias.

**Desde el celular:** abre `https://1121310.github.io/EasyPrint3D/admin/pedidos.html`, escribe el código, elige el estado (y la guía cuando lo envíes), pulsa *Aplicar cambio* y luego *Copiar*. Pulsa *Abrir pedidos.json en GitHub*, borra todo, pega y guarda (*Commit changes*). En uno o dos minutos el cliente ve el cambio.

**Desde el computador:**

```bash
node scripts/pedido.js estado EP-7KM3Q-X9TWA impresion
node scripts/pedido.js estado EP-7KM3Q-X9TWA enviado --transportadora Servientrega --guia 123456789
git commit -am "Actualiza pedidos" && git push
```

Estados: `recibido`, `confirmado`, `impresion`, `calidad`, `enviado`, `entregado`. Si el cliente recoge en Bogotá, agrega `--recoger` (o marca la casilla en el panel) y "Enviado" se muestra como "Listo para recoger".

`pedidos.json` es público, pero no guarda los códigos ni datos personales: solo una huella SHA-256 de cada código, el estado, las fechas y la guía. Sin el código no se puede saber a qué pedido corresponde nada. El código de ejemplo `EP-PRUEB-A3D3D` sirve para mostrar cómo funciona; bórralo cuando quieras con `node scripts/pedido.js borrar EP-PRUEB-A3D3D`.

## Mapa de rutas en Bogotá

En la sección Envíos, la persona escribe su dirección (por ejemplo `Calle 72 # 10-34`) y el mapa anima la ruta desde la Estación Universidades. No usa Google Maps ni ninguna API: aprovecha la nomenclatura en cuadrícula de Bogotá (las calles crecen hacia el norte y las carreras hacia el occidente) y calcula la ruta más corta por las avenidas principales con el algoritmo de Dijkstra. Es una ruta aproximada para mostrar el recorrido; los kilómetros son una estimación. La dirección no sale del navegador.

## Visor 3D

Cuando el cliente sube un STL, el cotizador lo muestra en 3D sobre la cama de la impresora, en el color elegido. Al acercarse se ven las líneas de capa reales de la calidad seleccionada. Es WebGL escrito a mano: no usa librerías ni servicios externos, y el archivo no sale del navegador.

## Antes de publicar: activa FormSubmit (una sola vez)

1. Publica el sitio y envía una cotización de prueba.
2. Llega un correo de FormSubmit a `customerservice12025@hotmail.com`: haz clic en **Activate**.
3. FormSubmit te muestra un **alias aleatorio** (algo como `https://formsubmit.co/el/abc123`). Reemplaza la dirección de correo en el `action` del formulario de `cotizar.html` por ese alias. Así tu correo deja de aparecer en el código y nadie puede llenarlo de spam.

## Seguridad

| Riesgo | Protección |
|---|---|
| Código malicioso inyectado (XSS) | Content-Security-Policy estricta en todas las páginas: solo se ejecuta JavaScript del propio sitio; nada en línea, nada de terceros. Ningún dato del usuario se inserta como HTML. |
| Página metida en un iframe ajeno (clickjacking) | `seguridad.js` oculta la página y la saca del marco. |
| Formularios con ataques (HTML, SQL, plantillas, caracteres invisibles) | Cada campo se limpia y valida con listas de caracteres permitidos y límites de longitud. |
| Fórmulas peligrosas si abres la cotización en Excel | Se neutralizan los textos que empiezan con `=`, `+`, `-` o `@`. |
| Archivos disfrazados (un .exe renombrado a .stl) | Se revisa la firma interna del archivo, no solo la extensión. Máximo 10 MB. |
| Bots y spam | Campo trampa invisible, captcha de FormSubmit, tiempo mínimo de llenado y máximo 3 envíos cada 10 minutos. |
| Robo de datos por enlaces externos | `rel="noopener noreferrer"` y política de referer estricta. |
| Claves filtradas | Se eliminó la clave de Uploadcare y el código de Google Apps Script que estaban expuestos. |

### Pruebas automáticas

`tests/` contiene 130 pruebas: 18 cargas de ataque reales contra cada campo, archivos maliciosos, límites anti-spam, el cálculo de precios, el lector de direcciones de Bogotá y la ruta, los códigos de pedido (y que `pedidos.json` nunca tenga datos personales) y una auditoría que falla si alguien agrega en el futuro un script en línea, un `innerHTML`, un recurso externo o una clave. GitHub las ejecuta en cada cambio y cada lunes (pestaña **Actions**).

Para correrlas en tu computador (solo necesitas Node.js 18 o superior):

```bash
npm test
```

### Límites que conviene conocer

- GitHub Pages no permite configurar cabeceras HTTP. La CSP va en una etiqueta `<meta>`, que cubre casi todo excepto `frame-ancestors` (por eso la protección anti-iframe se hace con JavaScript). Si algún día quieres las cabeceras completas, pon el dominio detrás de Cloudflare (plan gratis).
- La validación ocurre en el navegador. Alguien con conocimientos puede saltársela y enviar datos directo a FormSubmit, pero como el sitio no tiene servidor ni base de datos, lo peor que puede llegar es un correo con texto basura. Nunca abras adjuntos que no sean modelos 3D.

## Ver el sitio en tu computador

```bash
npm start
# abre http://localhost:8000
```
