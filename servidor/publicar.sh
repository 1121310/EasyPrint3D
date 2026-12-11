#!/usr/bin/env bash
# EasyPrint 3D — publicación segura en la Raspberry Pi.
#
# Cada 5 minutos (easyprint3d-publicar.timer) revisa si hay cambios en GitHub.
# Una versión nueva solo se publica si:
#   1. pasan todas las pruebas de seguridad del repositorio (node --test),
#   2. no trae archivos raros (ejecutables, enlaces simbólicos, extensiones no permitidas, archivos gigantes).
# Si algo falla, la página sigue mostrando la versión anterior y queda registrado.
#
#   publicar.sh             publica si hay cambios
#   publicar.sh --forzar    vuelve a revisar y publicar aunque no haya cambios
#   publicar.sh --revertir  vuelve a la versión publicada anterior
#   publicar.sh --estado    muestra qué versión está publicada
#
# Corre como el usuario sin privilegios "easyprint" (nunca como root).

set -Eeuo pipefail
umask 022

REPO_URL="${EP3D_REPO_URL:-https://github.com/1121310/EasyPrint3D.git}"
RAMA="${EP3D_RAMA:-main}"
BASE="${EP3D_BASE:-/var/lib/easyprint3d}"
WEB="${EP3D_WEB:-/var/www/easyprint3d}"
REGISTRO="${EP3D_REGISTRO:-/var/log/easyprint3d/publicar.log}"
MAX_MB=25
VERSIONES_GUARDADAS=5
EXT_PERMITIDAS='html|css|js|json|png|jpg|jpeg|webp|svg|ico|mp4|woff2|txt'

STAGING="$BASE/repo"
RELEASES="$WEB/versiones"

log() { printf '%s %s\n' "$(date '+%F %T')" "$*" | tee -a "$REGISTRO" >&2; }
fallar() { log "ERROR: $*"; exit 1; }

[[ $EUID -ne 0 ]] || fallar "no ejecutes este script como root; usa: sudo -u easyprint $0"
mkdir -p "$BASE" "$RELEASES" "$(dirname "$REGISTRO")"

# Un solo proceso a la vez
exec 9>"$BASE/.bloqueo"
flock -n 9 || { echo "Otra publicación está en curso." >&2; exit 0; }

actual_sha() { if [[ -L "$WEB/actual" ]]; then basename "$(readlink -f "$WEB/actual")"; else echo ninguna; fi; }

case "${1:-}" in
  --estado)
    echo "Publicada: $(actual_sha)"
    ls -1t "$RELEASES" 2>/dev/null | head -n "$VERSIONES_GUARDADAS" | sed 's/^/  guardada: /'
    exit 0 ;;
  --revertir)
    act="$(actual_sha)"
    previa=""
    while IFS= read -r v; do [[ "$v" != "$act" ]] && { previa="$v"; break; }; done < <(ls -1t "$RELEASES")
    [[ -n "$previa" ]] || fallar "no hay una versión anterior guardada"
    ln -sfn "$RELEASES/$previa" "$WEB/actual.tmp" && mv -Tf "$WEB/actual.tmp" "$WEB/actual"
    log "Revertido: $act -> $previa"
    exit 0 ;;
  --forzar|"") ;;
  *) echo "Uso: $0 [--forzar|--revertir|--estado]" >&2; exit 2 ;;
esac

# 1) Traer la última versión a una carpeta de preparación (nunca directo a la web)
if [[ ! -d "$STAGING/.git" ]]; then
  git clone --quiet --depth 1 --branch "$RAMA" "$REPO_URL" "$STAGING"
else
  git -C "$STAGING" fetch --quiet --depth 1 origin "$RAMA"
  git -C "$STAGING" reset --quiet --hard "origin/$RAMA"
  git -C "$STAGING" clean -qfdx
fi
sha="$(git -C "$STAGING" rev-parse --short=12 HEAD)"

if [[ "${1:-}" != "--forzar" && "$sha" == "$(actual_sha)" ]]; then
  exit 0  # nada nuevo
fi
if [[ -f "$BASE/rechazada" && "$(cat "$BASE/rechazada")" == "$sha" && "${1:-}" != "--forzar" ]]; then
  exit 0  # esta versión ya se rechazó; no repetir el aviso cada 5 minutos
fi
log "Revisando versión $sha"

rechazar() { echo "$sha" > "$BASE/rechazada"; fallar "versión $sha rechazada: $*"; }

# 2) Pruebas de seguridad del repositorio
if command -v node >/dev/null 2>&1; then
  if ! (cd "$STAGING" && timeout 180 node --test tests/*.test.js >"$BASE/ultima-prueba.log" 2>&1); then
    rechazar "fallaron las pruebas (detalle en $BASE/ultima-prueba.log)"
  fi
else
  rechazar "no está instalado Node.js; no se puede verificar la versión"
fi

# 3) Revisión de los archivos que se van a publicar
publicables() {
  (cd "$STAGING" && find . -path ./.git -prune -o -path ./servidor -prune -o -path ./scripts -prune \
      -o -path ./tests -prune -o -path ./.github -prune -o -path ./node_modules -prune -o -print)
}
while IFS= read -r f; do
  [[ "$f" == "." ]] && continue
  ruta="$STAGING/${f#./}"
  if [[ -L "$ruta" ]]; then rechazar "enlace simbólico no permitido: $f"; fi
  [[ -d "$ruta" ]] && continue
  nombre="${f##*/}"
  case "$nombre" in .nojekyll|security.txt) continue ;; esac
  if [[ ! "$nombre" =~ \.(${EXT_PERMITIDAS})$ ]]; then
    case "$nombre" in README.md|package.json|LICENSE*|*.md) continue ;; esac  # no se copian (ver rsync)
    rechazar "extensión no permitida: $f"
  fi
  [[ -x "$ruta" ]] && rechazar "archivo ejecutable: $f"
  tam=$(stat -c %s "$ruta")
  (( tam <= MAX_MB * 1024 * 1024 )) || rechazar "archivo de más de ${MAX_MB} MB: $f"
  tipo="$(file -b --mime-type "$ruta")"
  case "$tipo" in
    application/x-executable|application/x-sharedlib|application/x-pie-executable|application/x-dosexec|\
    application/x-mach-binary|application/x-elf|text/x-shellscript|text/x-php|text/x-python|application/x-msdownload)
      rechazar "contenido ejecutable disfrazado ($tipo): $f" ;;
  esac
done < <(publicables)

if command -v clamscan >/dev/null 2>&1 && [[ -n "$(ls /var/lib/clamav/*.c[lv]d 2>/dev/null)" ]]; then
  if ! nice -n 15 clamscan -r --quiet --infected --exclude-dir='^.*/\.git$' "$STAGING" >>"$REGISTRO" 2>&1; then
    rechazar "el antivirus encontró algo en el repositorio"
  fi
fi

# 4) Copiar a una carpeta nueva y cambiar el enlace de forma atómica (sin página a medias)
destino="$RELEASES/$sha"
rm -rf "$destino.tmp"
rsync -a --delete --no-links \
  --exclude='.git/' --exclude='.github/' --exclude='servidor/' --exclude='scripts/' --exclude='tests/' \
  --exclude='node_modules/' --exclude='*.md' --exclude='package.json' --exclude='LICENSE*' \
  --chmod=D755,F644 "$STAGING/" "$destino.tmp/"
rm -rf "$destino" && mv "$destino.tmp" "$destino"
ln -sfn "$destino" "$WEB/actual.tmp" && mv -Tf "$WEB/actual.tmp" "$WEB/actual"
rm -f "$BASE/rechazada"
log "Publicada versión $sha"

# 5) Guardar solo las últimas versiones (para poder revertir)
ls -1t "$RELEASES" | tail -n +"$((VERSIONES_GUARDADAS + 1))" | while IFS= read -r vieja; do
  [[ "$RELEASES/$vieja" == "$(readlink -f "$WEB/actual")" ]] || rm -rf "${RELEASES:?}/$vieja"
done
