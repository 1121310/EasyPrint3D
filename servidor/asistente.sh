#!/usr/bin/env bash
# EasyPrint 3D — conecta la IA del asistente (Cloudflare Workers AI, plan gratis).
#
#   sudo bash servidor/asistente.sh            pide los datos, los prueba y enciende la IA
#   sudo bash servidor/asistente.sh apagar     apaga la IA y borra la clave de la Raspberry
#
# La clave se escribe aquí, en la Raspberry: no se ve en pantalla y nunca va a GitHub ni al chat.
set -Eeuo pipefail
AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[[ $EUID -eq 0 ]] || { echo "Ejecútalo con sudo: sudo bash $0" >&2; exit 1; }
if [[ "${1:-}" == apagar ]]; then
  systemctl disable --now easyprint3d-asistente >/dev/null 2>&1 || true
  rm -f /etc/easyprint3d/ia
  echo "IA apagada y clave borrada. El asistente sigue contestando lo que ya sabe."
  echo "Borra también la clave en el panel de Cloudflare."
  exit 0
fi
[[ -x /usr/bin/node ]] || { echo "Primero haz la instalación completa: sudo bash servidor/instalar.sh" >&2; exit 1; }
install -d -o root -g root -m 0755 /opt/easyprint3d /opt/easyprint3d/asistente
install -o root -g root -m 0644 "$AQUI/asistente/asistente.js" "$AQUI/../assets/js/config.js" /opt/easyprint3d/asistente/
install -o root -g root -m 0644 "$AQUI/systemd/easyprint3d-asistente.service" /etc/systemd/system/
install -d -o root -g root -m 0700 /etc/easyprint3d
if [[ ! -s /etc/easyprint3d/ia ]]; then
  read -rp "ID de la cuenta de Cloudflare (32 letras y números): " cuenta
  read -rsp "Clave de API (no se ve al pegarla): " clave; echo
  cuenta="${cuenta//[[:space:]]/}"; clave="${clave//[[:space:]]/}"
  [[ "$cuenta" =~ ^[a-f0-9]{32}$ ]] || { echo "Ese ID no tiene 32 letras y números. Cópialo otra vez." >&2; exit 1; }
  (( ${#clave} > 20 )) || { echo "Esa clave está incompleta. Cópiala otra vez." >&2; exit 1; }
  ( umask 077; printf '%s\n%s\n' "$cuenta" "$clave" > /etc/easyprint3d/ia )
  unset clave
fi
echo "Probando la IA…"
if ! CREDENTIALS_DIRECTORY=/etc/easyprint3d /usr/bin/node /opt/easyprint3d/asistente/asistente.js probar; then
  rm -f /etc/easyprint3d/ia
  echo "No la encendí y borré la clave. Revisa que la clave tenga permiso de Workers AI y vuelve a intentarlo." >&2
  exit 1
fi
systemctl daemon-reload
systemctl enable easyprint3d-asistente >/dev/null 2>&1
systemctl restart easyprint3d-asistente
for _ in $(seq 1 10); do
  if curl -fs http://127.0.0.1:8091/api/asistente | grep -q '"ia":true'; then echo "Listo: la IA está encendida."; exit 0; fi
  sleep 1
done
echo "No respondió. Mira el motivo con: sudo journalctl -u easyprint3d-asistente -n 20 --no-pager" >&2
exit 1
