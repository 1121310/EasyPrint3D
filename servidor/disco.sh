#!/usr/bin/env bash
# EasyPrint 3D — discos adicionales por USB (SSD o memorias).
#
#   sudo bash servidor/disco.sh ver                      muestra los discos USB y las unidades
#   sudo bash servidor/disco.sh preparar /dev/sda ssd1   BORRA ese disco y lo deja como unidad "ssd1"
#   sudo bash servidor/disco.sh agregar /dev/sda1        usa una unidad ya preparada, sin borrarla
#   sudo bash servidor/disco.sh copiar                   hace una copia ahora (sola se hace cada hora)
#   sudo bash servidor/disco.sh expulsar ssd1            la deja lista para desconectar
#   sudo bash servidor/disco.sh restaurar [archivo]      recupera cuentas y pedidos desde una copia
#   sudo bash servidor/disco.sh archivos ssd1            recupera los archivos 3D guardados
#
# Puedes tener varias unidades: cada una guarda su propia copia completa.
# Si una se desconecta, la Raspberry prende igual y la página sigue funcionando.
set -Eeuo pipefail
BASE=/mnt/easyprint
APP=/opt/easyprint3d/app/respaldo.js
DATOS=/var/lib/easyprint3d-web
AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
decir() { printf '\033[1;34m==> %s\033[0m\n' "$*"; }
mal() { printf '\033[1;31m%s\033[0m\n' "$*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || mal "Ejecútalo con sudo: sudo bash $0 ${1:-}"
umask 022

es_usb() { [[ "$(lsblk -dno TRAN "$1" 2>/dev/null)" == usb ]]; }
nombre_valido() { [[ "$1" =~ ^[a-z][a-z0-9-]{1,10}$ ]] || mal "El nombre lleva solo letras minúsculas, números y guion (2 a 11). Ejemplo: ssd1"; }
del_sistema() { # ¿el disco tiene montado algo de la Raspberry?
  lsblk -nro MOUNTPOINT "$1" | grep -qE '^(/|/boot.*|/var.*|/home.*|/srv.*|\[SWAP\])$'
}
montar() {
  local dir
  while read -r dir; do
    mountpoint -q "$dir" || mount "$dir" 2>/dev/null || echo "$(basename "$dir"): no está conectada."
  done < <(awk -v b="$BASE/" 'index($2, b) == 1 { print $2 }' /etc/fstab)
}
registrar() { # partición nombre
  local uuid; uuid="$(blkid -s UUID -o value "$1")"
  [[ "$uuid" =~ ^[0-9a-fA-F-]{36}$ ]] || mal "No pude identificar el disco."
  install -d -o root -g root -m 0755 "$BASE" "$BASE/$2"
  cp -p /etc/fstab /etc/fstab.antes-ep3d
  sed -i "\\# $BASE/$2 #d; /^UUID=$uuid /d" /etc/fstab
  # nofail: si falta el disco, la Raspberry prende igual. noexec/nosuid/nodev: nada del disco puede ejecutarse.
  echo "UUID=$uuid $BASE/$2 ext4 noatime,nofail,nosuid,nodev,noexec,x-systemd.device-timeout=10s 0 2" >> /etc/fstab
  systemctl daemon-reload
  mount "$BASE/$2"
  chown root:root "$BASE/$2"; chmod 0755 "$BASE/$2"
  [[ -f "$APP" ]] || mal "Falta actualizar el programa: sudo bash servidor/instalar.sh --solo-app"
  /usr/bin/node "$APP" clave
  install -o root -g root -m 0755 "$AQUI/disco.sh" /opt/easyprint3d/
  install -o root -g root -m 0644 "$AQUI"/systemd/easyprint3d-respaldo.* /etc/systemd/system/
  systemctl daemon-reload
  systemctl enable --now easyprint3d-respaldo.timer >/dev/null 2>&1
  decir "Primera copia"
  /usr/bin/node "$APP" copiar
  echo "Unidad \"$2\" lista. Se copia sola cada hora y la ves en tu panel, en Servidor."
}

case "${1:-}" in
  ver)
    decir "Discos USB conectados"
    lsblk -dpno NAME,SIZE,TRAN,MODEL | awk '$3 == "usb"' | grep . || echo "Ninguno. Conecta el disco y espera 10 segundos."
    decir "Unidades de EasyPrint 3D"
    lsblk -pno NAME,LABEL | sed 's/[^[:print:]]//g' | grep ' ep3d-' || true
    if [[ -d $BASE ]]; then
      for d in "$BASE"/*/; do
        [[ -d "$d" ]] || continue
        if mountpoint -q "$d"; then df -h --output=target,size,used,avail "$d" | tail -1; else echo "$d desconectada"; fi
      done
    fi
    if command -v vcgencmd >/dev/null && [[ "$(vcgencmd get_throttled 2>/dev/null)" != "throttled=0x0" ]]; then
      echo "Ojo: a la Raspberry le ha faltado corriente. Usa un cargador de 2,5 A o un hub USB con su propio cargador."
    fi ;;
  preparar)
    disco="${2:-}"; nombre="${3:-ssd1}"
    [[ -b "$disco" && "$(lsblk -dno TYPE "$disco")" == disk ]] || mal "Indica un disco completo, por ejemplo /dev/sda. Míralos con: sudo bash $0 ver"
    nombre_valido "$nombre"
    es_usb "$disco" || mal "$disco no es un disco USB. No lo toco."
    if del_sistema "$disco"; then mal "$disco tiene el sistema de la Raspberry. No lo toco."; fi
    if mountpoint -q "$BASE/$nombre" 2>/dev/null; then mal "Ya hay una unidad llamada $nombre."; fi
    if lsblk -no LABEL "$disco" | grep -q '^ep3d-'; then echo "Este disco YA es una unidad con copias. Para usarla sin borrar: sudo bash $0 agregar ${disco}1"; fi
    command -v sfdisk >/dev/null || apt-get install -y -q fdisk >/dev/null
    [[ -f "$APP" ]] || mal "Primero actualiza el programa: sudo bash servidor/instalar.sh --solo-app"
    lsblk -po NAME,SIZE,FSTYPE,LABEL,MODEL "$disco"
    echo; echo "Se va a borrar TODO lo que tenga ese disco. No se puede deshacer."
    read -r -p "Escribe BORRAR para seguir: " r
    [[ "$r" == BORRAR ]] || mal "No se hizo nada."
    while read -r p; do if [[ -n "$p" ]]; then umount "$p"; fi; done < <(lsblk -nro MOUNTPOINT "$disco")
    decir "Preparando el disco"
    wipefs -afq "$disco"
    echo 'type=linux' | sfdisk -q --label gpt "$disco"
    udevadm settle
    parte="$(lsblk -lnpo NAME,TYPE "$disco" | awk '$2 == "part" { print $1; exit }')"
    [[ -b "$parte" ]] || mal "No se pudo crear la partición."
    mkfs.ext4 -q -F -m 1 -L "ep3d-$nombre" "$parte"
    udevadm settle
    registrar "$parte" "$nombre" ;;
  agregar)
    parte="${2:-}"
    [[ -b "$parte" ]] || mal "Indica la partición, por ejemplo /dev/sda1"
    etiqueta="$(blkid -s LABEL -o value "$parte" || true)"
    [[ "$etiqueta" == ep3d-* && "$(blkid -s TYPE -o value "$parte")" == ext4 ]] || mal "Ese disco no es una unidad de EasyPrint 3D. Para prepararlo (se borra): sudo bash $0 preparar"
    nombre="${etiqueta#ep3d-}"; nombre_valido "$nombre"
    if mountpoint -q "$BASE/$nombre" 2>/dev/null; then mal "La unidad $nombre ya está conectada."; fi
    registrar "$parte" "$nombre" ;;
  montar) montar ;;
  copiar) montar; /usr/bin/node "$APP" copiar ;;
  expulsar)
    nombre_valido "${2:-}"
    mountpoint -q "$BASE/$2" || mal "La unidad $2 no está conectada."
    /usr/bin/node "$APP" copiar || true
    sync; umount "$BASE/$2"
    echo "Ya puedes desconectar $2. Cuando la vuelvas a conectar, se usa sola en menos de una hora." ;;
  restaurar)
    archivo="${2:-}"
    if [[ -z "$archivo" ]]; then
      montar
      archivo="$(find "$BASE" -path '*/copias/*.respaldo' -printf '%f %p\n' 2>/dev/null | sort | tail -1 | cut -d' ' -f2-)"
    fi
    [[ -f "$archivo" ]] || mal "No encontré ninguna copia."
    echo "Copia: $archivo"
    nuevo="$DATOS.nuevo-$$"
    trap 'rm -rf -- "$nuevo"' EXIT
    /usr/bin/node "$APP" restaurar "$archivo" "$nuevo"
    read -r -p "¿Reemplazar los datos actuales? Los de ahora se guardan aparte. Escribe SI: " r
    [[ "$r" == SI ]] || mal "No se cambió nada."
    systemctl stop easyprint3d-web
    aparte="$DATOS.antes-$(date +%Y%m%d-%H%M%S)"
    if [[ -d "$DATOS" ]]; then mv "$DATOS" "$aparte"; fi
    mv "$nuevo" "$DATOS"; chown -R ep3d-web:ep3d-web "$DATOS"; chmod 0700 "$DATOS"
    systemctl start easyprint3d-web
    echo "Restaurado. Lo anterior quedó en $aparte" ;;
  archivos)
    nombre_valido "${2:-}"
    destino="${SUDO_USER:+$(getent passwd "$SUDO_USER" | cut -d: -f6)}/archivos-recuperados"
    install -d -m 0700 "$destino"
    /usr/bin/node "$APP" archivos "$BASE/$2/archivos" "$destino"
    if [[ -n "${SUDO_USER:-}" ]]; then chown -R "$SUDO_USER:" "$destino"; fi
    echo "Quedaron en $destino" ;;
  *) sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
