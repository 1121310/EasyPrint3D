#!/usr/bin/env bash
# EasyPrint 3D — filtro de archivos de clientes (antimalware).
#
# Deja los archivos que te mandan los clientes en /srv/adjuntos/entrada.
# Cada archivo pasa por cuatro filtros y termina en una de dos carpetas:
#   limpios/      listo para abrir en el laminador (Cura, PrusaSlicer, Bambu Studio…)
#   cuarentena/   bloqueado, con un archivo .motivo.txt que explica por qué
#
#   1. Nombre y extensión: solo STL, OBJ, 3MF, STEP/STP; sin dobles extensiones (pieza.stl.exe).
#   2. Contenido real: revisa la "firma" interna; un programa renombrado a .stl no pasa.
#   3. 3MF (que es un ZIP): sin rutas raras, sin archivos ocultos dentro, sin "bombas zip".
#   4. Antivirus ClamAV con firmas actualizadas a diario (troyanos, virus, macros, exploits).
#
#   revisar-adjuntos.sh            revisa todo lo que haya en entrada/
#   revisar-adjuntos.sh ARCHIVO    revisa un archivo puntual
#
# Lo dispara solo easyprint3d-adjuntos.path cada vez que cae un archivo en entrada/.

set -Eeuo pipefail
umask 027

RAIZ="${EP3D_ADJUNTOS:-/srv/adjuntos}"
ENTRADA="$RAIZ/entrada"; LIMPIOS="$RAIZ/limpios"; CUARENTENA="$RAIZ/cuarentena"
REGISTRO="${EP3D_REGISTRO_ADJ:-/var/log/easyprint3d/adjuntos.log}"
MAX_MB=60            # tamaño máximo de un modelo
MAX_ZIP_MB=600       # tamaño máximo descomprimido de un 3MF
MAX_RATIO=150        # compresión máxima creíble (más que esto = bomba zip)
CLAMAV_DB="${EP3D_CLAMAV_DB:-}"   # solo para pruebas: base de firmas alternativa

mkdir -p "$ENTRADA" "$LIMPIOS" "$CUARENTENA" "$(dirname "$REGISTRO")"
log() { printf '%s %s\n' "$(date '+%F %T')" "$*" >> "$REGISTRO"; echo "$*"; }

nombre_seguro() {
  local n="${1##*/}"
  n="$(printf '%s' "$n" | LC_ALL=C tr -c 'A-Za-z0-9._-' '_' | sed 's/^\.*//' | cut -c1-100)"
  printf '%s' "${n:-archivo}"
}

destino_libre() {  # no sobrescribir nunca un archivo existente
  local dir="$1" n="$2" base ext i=1
  [[ ! -e "$dir/$n" ]] && { printf '%s' "$dir/$n"; return; }
  base="${n%.*}"; ext="${n##*.}"
  while [[ -e "$dir/${base}-$i.$ext" ]]; do i=$((i + 1)); done
  printf '%s' "$dir/${base}-$i.$ext"
}

a_cuarentena() {
  local f="$1" motivo="$2" n dst
  n="$(nombre_seguro "$f").bloqueado"
  dst="$(destino_libre "$CUARENTENA" "$n")"
  # Se copia a un archivo nuevo del usuario del servicio (el original puede ser de otra persona) y se borra
  install -m 0000 -- "$f" "$dst" && rm -f -- "$f"
  printf 'Archivo original: %s\nFecha: %s\nMotivo: %s\nSHA-256: %s\n' \
    "${f##*/}" "$(date '+%F %T')" "$motivo" "$HASH" > "$dst.motivo.txt"
  log "CUARENTENA ${f##*/} -> ${dst##*/} ($motivo)"
}

a_limpios() {
  local f="$1" dst
  dst="$(destino_libre "$LIMPIOS" "$(nombre_seguro "$f")")"
  install -m 0640 -- "$f" "$dst" && rm -f -- "$f"
  log "LIMPIO     ${f##*/} -> ${dst##*/} (sha256 ${HASH:0:16}…)"
}

# Espera a que el archivo termine de copiarse (tamaño estable)
esperar_copia() {
  local f="$1" a b
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    a=$(stat -c %s -- "$f" 2>/dev/null || echo -1); sleep 2
    b=$(stat -c %s -- "$f" 2>/dev/null || echo -1)
    [[ "$a" == "$b" && "$a" != -1 ]] && return 0
  done
  return 1
}

revisar_3mf() {
  local f="$1" listado total comprimido
  listado="$(unzip -Z1 -- "$f" 2>/dev/null)" || { echo "el 3MF está dañado o no es un ZIP"; return 1; }
  [[ -n "$listado" ]] || { echo "el 3MF está vacío"; return 1; }
  while IFS= read -r interno; do
    case "$interno" in
      /*|*../*|*..\\*|*\\*) echo "ruta peligrosa dentro del 3MF: $interno"; return 1 ;;
    esac
    case "${interno,,}" in
      */|*.model|*.rels|*.xml|*.config|*.json|*.png|*.jpg|*.jpeg|*.gcode|*.md5|*.txt) ;;
      *) echo "archivo inesperado dentro del 3MF: $interno"; return 1 ;;
    esac
  done <<< "$listado"
  # Formato de unzip -Zt: "3 files, 1234 bytes uncompressed, 567 bytes compressed: 54.0%"
  total=$(unzip -Zt -- "$f" 2>/dev/null | awk '{print $3; exit}')
  [[ "$total" =~ ^[0-9]+$ ]] || { echo "no se pudo leer el tamaño del 3MF"; return 1; }
  comprimido=$(stat -c %s -- "$f")
  (( total <= MAX_ZIP_MB * 1024 * 1024 )) || { echo "el 3MF se descomprime a más de ${MAX_ZIP_MB} MB"; return 1; }
  (( comprimido > 0 && total / comprimido <= MAX_RATIO )) || { echo "compresión sospechosa (posible bomba zip)"; return 1; }
  return 0
}

revisar_contenido() {   # imprime el motivo y devuelve 1 si el archivo no es lo que dice ser
  local f="$1" ext="$2" tam tipo cabecera triangulos
  tam=$(stat -c %s -- "$f")
  (( tam > 0 )) || { echo "archivo vacío"; return 1; }
  (( tam <= MAX_MB * 1024 * 1024 )) || { echo "pesa más de ${MAX_MB} MB"; return 1; }

  tipo="$(file -b -- "$f")"
  case "$tipo" in
    *executable*|*PE32*|*ELF*|*Mach-O*|*"shell script"*|*script*text*|*"MS-DOS"*|*"Composite Document"*|*"Microsoft Office"*|*PDF*|*HTML*|*"Java archive"*|*"RAR archive"*|*"7-zip"*|*"Windows shortcut"*)
      echo "es en realidad: $tipo"; return 1 ;;
  esac
  cabecera="$(head -c 512 -- "$f" | LC_ALL=C tr -d '\000')"
  if printf '%s' "$cabecera" | grep -qiE '<script|<\?php|^#!|powershell|cmd\.exe'; then
    echo "contiene código incrustado"; return 1
  fi

  case "$ext" in
    stl)
      triangulos=$(od -An -t u4 -j 80 -N 4 -- "$f" 2>/dev/null | tr -d ' ' || echo 0)
      if (( tam >= 84 && 84 + 50 * ${triangulos:-0} == tam )); then return 0; fi
      if head -c 4096 -- "$f" | grep -qi '^[[:space:]]*solid' && head -c 65536 -- "$f" | grep -qi 'facet'; then return 0; fi
      echo "no tiene la estructura de un STL"; return 1 ;;
    obj)
      [[ "$tipo" == *text* ]] && head -c 65536 -- "$f" | grep -qE '^[[:space:]]*v[[:space:]]+-?[0-9]' && return 0
      echo "no tiene la estructura de un OBJ"; return 1 ;;
    step|stp)
      head -c 64 -- "$f" | grep -q 'ISO-10303-21' && return 0
      echo "no tiene la estructura de un STEP"; return 1 ;;
    3mf)
      [[ "$(head -c 4 -- "$f" | od -An -t x1 | tr -d ' ')" == "504b0304" ]] || { echo "no tiene la estructura de un 3MF"; return 1; }
      revisar_3mf "$f"; return $? ;;
  esac
  echo "tipo no reconocido"; return 1
}

antivirus() {   # 0 = limpio · 1 = infectado (imprime la firma) · 2 = no se pudo revisar
  local f="$1" salida opciones=(--no-summary --infected --stdout "--max-filesize=${MAX_MB}M" "--max-scansize=${MAX_ZIP_MB}M"
        --alert-exceeds-max=yes --alert-encrypted=yes --alert-macros=yes --heuristic-alerts=yes)
  [[ -n "$CLAMAV_DB" ]] && opciones+=(--database="$CLAMAV_DB")
  if ! command -v clamscan >/dev/null 2>&1; then echo "ClamAV no está instalado"; return 2; fi
  set +e
  salida="$(nice -n 10 clamscan "${opciones[@]}" -- "$f" 2>&1)"; local rc=$?
  set -e
  case $rc in
    0) return 0 ;;
    1) echo "${salida##*: }"; return 1 ;;
    *) echo "el antivirus no pudo revisarlo: ${salida:0:200}"; return 2 ;;
  esac
}

revisar() {
  local f="$1" n ext motivo
  [[ -f "$f" && ! -L "$f" ]] || { [[ -L "$f" ]] && rm -f -- "$f" && log "ELIMINADO  ${f##*/} (enlace simbólico)"; return 0; }
  case "${f##*/}" in .*|*.part|*.crdownload|*.tmp) return 0 ;; esac   # copias a medias
  esperar_copia "$f" || { log "ESPERA     ${f##*/} sigue copiándose"; return 0; }
  HASH="$(sha256sum -- "$f" | cut -d' ' -f1)"
  n="${f##*/}"; ext="${n##*.}"; ext="${ext,,}"

  if [[ "$n" != *.* ]] || [[ ! "$ext" =~ ^(stl|obj|3mf|step|stp)$ ]]; then
    a_cuarentena "$f" "extensión no permitida (.$ext)"; return 0
  fi
  if [[ "${n,,}" =~ \.(exe|scr|bat|cmd|com|js|vbs|ps1|lnk|msi|jar|sh|apk|dll|hta)\. ]]; then
    a_cuarentena "$f" "doble extensión sospechosa"; return 0
  fi
  if ! motivo="$(revisar_contenido "$f" "$ext")"; then
    a_cuarentena "$f" "$motivo"; return 0
  fi
  local rc=0
  motivo="$(antivirus "$f")" || rc=$?
  case $rc in
    0) a_limpios "$f" ;;
    1) a_cuarentena "$f" "antivirus: $motivo" ;;
    *) a_cuarentena "$f" "$motivo (por precaución)" ;;
  esac
}

HASH=""
if [[ $# -gt 0 ]]; then
  for f in "$@"; do revisar "$f"; done
else
  shopt -s nullglob
  for f in "$ENTRADA"/*; do revisar "$f"; done
fi
