#!/usr/bin/env bash
# EasyPrint 3D — administración de cuentas desde la Raspberry.
#
#   sudo bash servidor/admin.sh crear-admin        crea tu cuenta de administrador
#   sudo bash servidor/admin.sh clave-admin        cambia la contraseña del administrador
#   sudo bash servidor/admin.sh quitar-dos-pasos   si perdiste el celular de la verificación
#   sudo bash servidor/admin.sh codigo             código de seguridad, para compararlo con el del panel
#   sudo bash servidor/admin.sh pruebas            cuentas y pedidos inventados para probar (o dejarlos como nuevos)
#   sudo bash servidor/admin.sh borrar-pruebas     los quita todos, sin tocar lo real
#   sudo bash servidor/admin.sh verificar          revisa que nadie haya alterado el registro
#
# Detiene el servicio un momento (para no escribir la base de datos dos veces a la vez) y lo vuelve a encender.
set -Eeuo pipefail
[[ $EUID -eq 0 ]] || { echo "Ejecútalo con sudo: sudo bash $0 ${1:-}" >&2; exit 1; }
[[ -f /opt/easyprint3d/app/admin.js ]] || { echo "Primero instala las cuentas: sudo bash servidor/instalar.sh --solo-app" >&2; exit 1; }
orden="${1:-}"
estaba=0
if systemctl is-active --quiet easyprint3d-web; then estaba=1; systemctl stop easyprint3d-web; fi
trap 'if (( estaba )); then systemctl start easyprint3d-web; fi' EXIT
cd /tmp
sudo -u ep3d-web env EP3D_DATOS=/var/lib/easyprint3d-web /usr/bin/node /opt/easyprint3d/app/admin.js "$orden"
