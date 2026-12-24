// Auditoría estática de seguridad de todo el sitio.  node --test tests/
// Falla si alguien agrega código inseguro en el futuro.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const IGNORAR = new Set(['.git', 'node_modules', 'tests']);

function archivos(dir, ext, lista = []) {
  for (const n of fs.readdirSync(dir)) {
    if (IGNORAR.has(n)) continue;
    const p = path.join(dir, n);
    if (fs.statSync(p).isDirectory()) archivos(p, ext, lista);
    else if (ext.some((e) => n.endsWith(e))) lista.push(p);
  }
  return lista;
}
const rel = (p) => path.relative(RAIZ, p);
const HTML = archivos(RAIZ, ['.html']);
const JS = archivos(path.join(RAIZ, 'assets', 'js'), ['.js']);

test('hay páginas que auditar', () => { assert.ok(HTML.length >= 4); });

for (const archivo of HTML) {
  const html = fs.readFileSync(archivo, 'utf8');
  const nombre = rel(archivo);

  test(`${nombre}: tiene Content-Security-Policy estricta`, () => {
    const m = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
    assert.ok(m, 'falta la CSP');
    const csp = m[1];
    assert.match(csp, /connect-src '(none|self)';/, 'connect-src debe ser none o self');
    for (const d of ["default-src 'none'", "script-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-src 'none'"]) {
      assert.ok(csp.includes(d), 'falta ' + d);
    }
    assert.ok(!/unsafe-inline|unsafe-eval|\*/.test(csp), 'la CSP permite unsafe-* o comodines');
    assert.ok(/form-action 'self'( https:\/\/formsubmit\.co)?;/.test(csp), 'form-action demasiado abierto');
  });

  test(`${nombre}: política de referer`, () => {
    assert.match(html, /<meta name="referrer" content="(strict-origin-when-cross-origin|no-referrer)">/);
  });

  test(`${nombre}: carga la protección anti-iframes`, () => {
    assert.match(html, /<script src="(\.\.\/)?assets\/js\/seguridad\.js(\?v=\d+)?"><\/script>/);
  });

  test(`${nombre}: sin scripts ni estilos en línea`, () => {
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    for (const [, attrs, cuerpo] of scripts) {
      assert.ok(/\bsrc="[^"]+"/.test(attrs), 'script sin src');
      assert.equal(cuerpo.trim(), '', 'script con código en línea');
    }
    assert.ok(!/<style\b/i.test(html), 'bloque <style> en línea');
    assert.ok(!/\sstyle\s*=/i.test(html), 'atributo style= en línea');
  });

  test(`${nombre}: sin manejadores on*= ni javascript:`, () => {
    assert.ok(!/\son[a-z]+\s*=/i.test(html), 'atributo onclick/onload/...');
    assert.ok(!/javascript:/i.test(html), 'URL javascript:');
  });

  test(`${nombre}: scripts y estilos solo del propio sitio`, () => {
    for (const [, url] of html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)="([^"]+)"/gi)) {
      assert.ok(!/^(https?:)?\/\//i.test(url), 'recurso externo: ' + url);
    }
    assert.ok(!/<iframe\b/i.test(html), 'iframe de terceros');
  });

  test(`${nombre}: enlaces externos con rel="noopener noreferrer"`, () => {
    for (const [etiqueta] of html.matchAll(/<a\b[^>]*target="_blank"[^>]*>/gi)) {
      assert.match(etiqueta, /rel="noopener noreferrer"/, etiqueta);
    }
  });

  test(`${nombre}: formularios solo hacia FormSubmit y con trampa anti-bots`, () => {
    for (const [form] of html.matchAll(/<form\b[^>]*>/gi)) {
      const accion = (form.match(/action="([^"]*)"/) || [])[1];
      if (accion === undefined) { // formulario que solo usa JavaScript: no puede enviar a ningún lado
        assert.match(form, /novalidate/);
        continue;
      }
      assert.match(accion, /^https:\/\/formsubmit\.co\//, 'acción no permitida: ' + accion);
      assert.match(form, /method="POST"/);
      assert.match(html, /name="_honey"/);
      assert.match(html, /name="_captcha" value="true"/);
    }
  });

  test(`${nombre}: todos los archivos locales enlazados existen`, () => {
    for (const [, url] of html.matchAll(/(?:src|href|poster)="([^"#?]+)/gi)) {
      if (/^(https?:|mailto:|tel:|data:)/i.test(url) || url === '') continue;
      assert.ok(fs.existsSync(path.join(path.dirname(archivo), url)), 'no existe: ' + url);
    }
  });
}

for (const archivo of JS) {
  const js = fs.readFileSync(archivo, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''); // ignora comentarios
  test(`${rel(archivo)}: sin APIs peligrosas del DOM`, () => {
    const prohibido = [
      [/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML/, 'innerHTML / insertAdjacentHTML'],
      [/document\.write/, 'document.write'],
      [/\beval\s*\(|new\s+Function\s*\(/, 'eval / new Function'],
      [/set(Timeout|Interval)\s*\(\s*['"`]/, 'setTimeout con texto'],
      [/\.setAttribute\(\s*['"](on[a-z]+|style|href|src)['"]\s*,\s*[^'"]/, 'setAttribute de atributo sensible con dato'],
      [/localStorage\.[a-z]+\([^)]*(email|telefono|nombre)/i, 'datos personales en localStorage']
    ];
    for (const [re, nombre] of prohibido) assert.ok(!re.test(js), 'usa ' + nombre);
  });
}

test('el repositorio no contiene claves ni secretos', () => {
  const todos = archivos(RAIZ, ['.html', '.js', '.css', '.json', '.md', '.txt', '.yml']);
  const patrones = [
    /AKIA[0-9A-Z]{16}/, /gh[pousr]_[A-Za-z0-9]{30,}/, /sk-[A-Za-z0-9]{20,}/,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /AIza[0-9A-Za-z_-]{35}/,
    /UPLOADCARE_PUBLIC_KEY/, /SpreadsheetApp/, /xox[baprs]-[A-Za-z0-9-]+/
  ];
  for (const a of todos) {
    const t = fs.readFileSync(a, 'utf8');
    for (const p of patrones) assert.ok(!p.test(t), `${rel(a)} contiene un posible secreto (${p})`);
  }
});

test('security.txt publicado y vigente', () => {
  const t = fs.readFileSync(path.join(RAIZ, '.well-known', 'security.txt'), 'utf8');
  const exp = new Date(t.match(/Expires: (.+)/)[1]);
  assert.ok(exp > new Date(), 'security.txt vencido: actualiza la fecha Expires');
});
