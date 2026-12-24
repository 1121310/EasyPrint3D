#!/usr/bin/env bash
# EasyPrint 3D — instalación endurecida para Raspberry Pi (Raspberry Pi OS Lite 64-bit).
#
#   sudo bash servidor/instalar.sh                        instalación normal
#   sudo bash servidor/instalar.sh --carpeta-compartida   además crea la carpeta de red "adjuntos"
#                                                          para dejar archivos de clientes desde tu PC
#
#   sudo bash servidor/instalar.sh --solo-app              solo instala o actualiza las cuentas (rápido)
#
# Se puede volver a ejecutar sin problema: deja todo en el mismo estado.
# Qué hace (detalle en el Plan de seguridad):
#   - Actualiza el sistema y deja las actualizaciones de seguridad automáticas (con reinicio a las 4:30 a. m.).
#   - Firewall: no entra nada desde internet; SSH (y la carpeta compartida) solo desde tu red de casa.
#   - SSH solo con llave (si ya tienes una instalada), sin root, con pocos intentos.
#   - Apaga Bluetooth y servicios que no se usan; ajusta el kernel contra ataques de red.
#   - nginx solo dentro de la Pi, con cabeceras de seguridad; el túnel de Cloudflare es la única entrada.
#   - Publicación automática que solo sube versiones que pasan las pruebas.
#   - Filtro antimalware (ClamAV + revisión de contenido) para los archivos de clientes.

set -Eeuo pipefail
AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPARTIR=0
SOLO_APP=0
case "${1:-}" in
  --carpeta-compartida) COMPARTIR=1 ;;
  --solo-app) SOLO_APP=1 ;;
  "") ;;
  *) echo "Opción desconocida: $1" >&2; exit 2 ;;
esac

paso() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
aviso() { printf '\033[1;33m[!] %s\033[0m\n' "$*"; }
[[ $EUID -eq 0 ]] || { echo "Ejecútalo con sudo: sudo bash $0" >&2; exit 1; }
USUARIO="${SUDO_USER:-}"
[[ -n "$USUARIO" && "$USUARIO" != root ]] || { echo "Ejecútalo con sudo desde tu usuario normal (no como root directo)." >&2; exit 1; }
HOGAR="$(getent passwd "$USUARIO" | cut -d: -f6)"
USUARIO_SERVICIO=ep3d
if [[ "$USUARIO" == "$USUARIO_SERVICIO" ]]; then
  echo "Tu usuario se llama igual que el usuario interno del servicio ($USUARIO_SERVICIO). Crea otro usuario para iniciar sesión." >&2; exit 1
fi
if id "$USUARIO_SERVICIO" >/dev/null 2>&1 && (( $(id -u "$USUARIO_SERVICIO") >= 1000 )); then
  echo "Ya existe un usuario normal llamado $USUARIO_SERVICIO; el servicio necesita uno sin privilegios con ese nombre." >&2; exit 1
fi

instalar_nginx() {
  install -o root -g root -m 0644 "$AQUI/nginx-easyprint3d.conf" /etc/nginx/sites-available/easyprint3d
  install -o root -g root -m 0644 "$AQUI/nginx-cabeceras.conf" /etc/nginx/snippets/easyprint3d-cabeceras.conf
  ln -sfn /etc/nginx/sites-available/easyprint3d /etc/nginx/sites-enabled/easyprint3d
  rm -f /etc/nginx/sites-enabled/default
  sed -i 's/^\(\s*\)#\?\s*server_tokens .*/\1server_tokens off;/' /etc/nginx/nginx.conf
  nginx -t
  systemctl enable --now nginx >/dev/null && systemctl reload nginx
}

# El programa de cuentas NO se actualiza solo desde GitHub: maneja datos de clientes, así que cada
# versión nueva la instalas tú con --solo-app. Si alguien entrara a tu GitHub, no llegaría a esos datos.
instalar_app() {
  id ep3d-web >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin ep3d-web
  install -d -o root -g root -m 0755 /opt/easyprint3d /opt/easyprint3d/app
  install -o root -g root -m 0644 "$AQUI"/app/*.js "$AQUI/../assets/js/pedido-codigo.js" "$AQUI/../assets/js/seguridad.js" /opt/easyprint3d/app/
  install -o root -g root -m 0644 "$AQUI/systemd/easyprint3d-web.service" /etc/systemd/system/
  systemctl daemon-reload
  systemctl enable easyprint3d-web >/dev/null 2>&1
  systemctl restart easyprint3d-web
  # Si ya tienes discos USB, se actualiza lo que hace sus copias
  if [[ -f /opt/easyprint3d/disco.sh ]]; then
    install -o root -g root -m 0755 "$AQUI/disco.sh" /opt/easyprint3d/
    install -o root -g root -m 0644 "$AQUI"/systemd/easyprint3d-respaldo.* /etc/systemd/system/
    systemctl daemon-reload
  fi
  # Si ya conectaste la IA del asistente, también se actualiza (sin tocar tu clave)
  if systemctl is-enabled --quiet easyprint3d-asistente 2>/dev/null; then
    install -o root -g root -m 0644 "$AQUI/asistente/asistente.js" "$AQUI/../assets/js/config.js" /opt/easyprint3d/asistente/
    install -o root -g root -m 0644 "$AQUI/systemd/easyprint3d-asistente.service" /etc/systemd/system/
    systemctl daemon-reload; systemctl restart easyprint3d-asistente || true
  fi
  for _ in $(seq 1 20); do
    if curl -fs http://127.0.0.1:8090/api/estado >/dev/null 2>&1; then echo "Cuentas: funcionando."; return 0; fi
    sleep 1
  done
  aviso "El servidor de cuentas no respondió. Mira el motivo con: sudo journalctl -u easyprint3d-web -n 30 --no-pager"
  return 1
}

if (( SOLO_APP )); then
  [[ -x /usr/bin/node && -d /etc/nginx ]] || { echo "Primero haz la instalación completa: sudo bash $0" >&2; exit 1; }
  paso "Cuentas de clientes"
  instalar_app
  instalar_nginx
  install -o root -g root -m 0755 "$AQUI/publicar.sh" /opt/easyprint3d/
  paso "Página (revisa y publica la última versión; puede tardar unos minutos)"
  systemctl stop easyprint3d-publicar.timer 2>/dev/null || true
  for _ in $(seq 1 60); do systemctl is-active --quiet easyprint3d-publicar.service || break; sleep 5; done
  sudo -u ep3d /opt/easyprint3d/publicar.sh --forzar || aviso "La página NO se actualizó. Motivo: sudo grep -E '^not ok|error:' /var/lib/easyprint3d/ultima-prueba.log"
  systemctl start easyprint3d-publicar.timer 2>/dev/null || true
  sudo -u ep3d /opt/easyprint3d/publicar.sh --estado | sed -n 1p # con head el instalador se cortaba aquí
  echo "Versión en GitHub: $(git -C "$AQUI/.." -c safe.directory='*' rev-parse --short=12 HEAD)"
  paso "Listo"
  echo "Si aún no tienes tu cuenta de administrador: sudo bash $AQUI/admin.sh crear-admin"
  exit 0
fi

# Red de la casa (para permitir SSH solo desde ahí)
RED_LOCAL="$(ip -o -f inet addr show scope global | awk '{print $4; exit}')"
RED_LOCAL="$(python3 -c "import ipaddress,sys; print(ipaddress.ip_network(sys.argv[1], strict=False))" "$RED_LOCAL" 2>/dev/null || echo 192.168.0.0/16)"

paso "1/9 Actualizando el sistema e instalando paquetes"
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
apt-get update -q
apt-get full-upgrade -y -q
apt-get install -y -q nginx git nodejs rsync file unzip ufw unattended-upgrades apt-listchanges \
  clamav clamav-freshclam needrestart curl
apt-get autoremove -y -q

paso "2/9 Actualizaciones de seguridad automáticas"
cat > /etc/apt/apt.conf.d/52easyprint3d <<'EOF'
// EasyPrint 3D: parches de seguridad automáticos
Unattended-Upgrade::Origins-Pattern {
        "origin=Debian,codename=${distro_codename},label=Debian";
        "origin=Debian,codename=${distro_codename}-updates,label=Debian";
        "origin=Debian,codename=${distro_codename},label=Debian-Security";
        "origin=Debian,codename=${distro_codename}-security,label=Debian-Security";
        "origin=Raspberry Pi Foundation,codename=${distro_codename},label=Raspberry Pi Foundation";
        "origin=Raspbian,codename=${distro_codename},label=Raspbian";
};
Unattended-Upgrade::Remove-Unused-Dependencies "true";
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
EOF
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
systemctl enable --now unattended-upgrades >/dev/null

paso "3/9 Firewall: nada entra desde internet"
ufw --force reset >/dev/null
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw limit from "$RED_LOCAL" to any port 22 proto tcp comment 'SSH solo desde la casa' >/dev/null
ufw allow from "$RED_LOCAL" to any port 5353 proto udp comment 'Nombre easyprint.local (solo casa)' >/dev/null
if (( COMPARTIR )); then
  ufw allow from "$RED_LOCAL" to any port 445 proto tcp comment 'Carpeta adjuntos (solo casa)' >/dev/null
fi
ufw logging low >/dev/null
ufw --force enable >/dev/null
echo "Permitido solo desde $RED_LOCAL: SSH$( (( COMPARTIR )) && echo ' y carpeta compartida')."

paso "4/9 SSH endurecido"
CLAVES="$HOGAR/.ssh/authorized_keys"
{
  echo "# EasyPrint 3D"
  echo "PermitRootLogin no"
  echo "MaxAuthTries 3"
  echo "LoginGraceTime 30"
  echo "X11Forwarding no"
  echo "AllowAgentForwarding no"
  echo "AllowTcpForwarding no"
  echo "PermitEmptyPasswords no"
  echo "KbdInteractiveAuthentication no"
  echo "AllowUsers $USUARIO"
  if [[ -s "$CLAVES" ]]; then echo "PasswordAuthentication no"; fi
} > /etc/ssh/sshd_config.d/10-easyprint3d.conf
systemctl enable ssh >/dev/null 2>&1 || true
sshd -t && systemctl reload-or-restart ssh
if [[ -s "$CLAVES" ]]; then
  echo "SSH: solo con llave. Las contraseñas quedaron desactivadas."
else
  aviso "No encontré una llave SSH en $CLAVES. Las contraseñas siguen activas."
  aviso "Desde tu PC: ssh-copy-id $USUARIO@$(hostname).local  y vuelve a ejecutar este script."
fi

paso "5/9 Apagando lo que no se usa y ajustando el kernel"
systemctl enable --now avahi-daemon >/dev/null 2>&1 || true
# avahi se deja encendido: es el que hace funcionar el nombre easyprint.local en la red de la casa
for s in bluetooth hciuart triggerhappy cups ModemManager; do
  systemctl disable --now "$s" >/dev/null 2>&1 || true
done
CONFIG_TXT=/boot/firmware/config.txt; [[ -f $CONFIG_TXT ]] || CONFIG_TXT=/boot/config.txt
if [[ -f $CONFIG_TXT ]] && ! grep -q '^dtoverlay=disable-bt' "$CONFIG_TXT"; then
  printf '\n# EasyPrint 3D: sin Bluetooth\ndtoverlay=disable-bt\n' >> "$CONFIG_TXT"
fi
cat > /etc/sysctl.d/90-easyprint3d.conf <<'EOF'
# EasyPrint 3D: defensa de red y del kernel
net.ipv4.tcp_syncookies = 1
net.ipv4.conf.all.rp_filter = 1
net.ipv4.conf.default.rp_filter = 1
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.default.accept_redirects = 0
net.ipv6.conf.all.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.all.accept_source_route = 0
net.ipv6.conf.all.accept_source_route = 0
net.ipv4.conf.all.log_martians = 1
net.ipv4.icmp_echo_ignore_broadcasts = 1
kernel.kptr_restrict = 2
kernel.dmesg_restrict = 1
kernel.unprivileged_bpf_disabled = 1
kernel.yama.ptrace_scope = 2
fs.protected_hardlinks = 1
fs.protected_symlinks = 1
fs.suid_dumpable = 0
EOF
sysctl --system >/dev/null
# ClamAV necesita memoria: la Pi 3B tiene 1 GB, así que se amplía el intercambio
if [[ -f /etc/dphys-swapfile ]]; then
  # Raspberry Pi OS Bookworm o anterior
  sed -i 's/^#\?CONF_SWAPSIZE=.*/CONF_SWAPSIZE=2048/; s/^#\?CONF_MAXSWAP=.*/CONF_MAXSWAP=2048/' /etc/dphys-swapfile
  grep -q '^CONF_MAXSWAP=' /etc/dphys-swapfile || echo 'CONF_MAXSWAP=2048' >> /etc/dphys-swapfile
  dphys-swapfile setup >/dev/null && dphys-swapfile swapon >/dev/null || true
else
  # Raspberry Pi OS Trixie o posterior: rpi-swap ya pone zram en memoria; se suma un archivo de respaldo de 1,5 GB
  ARCHIVO_SWAP=/var/swap-ep3d
  if [[ ! -f $ARCHIVO_SWAP ]]; then
    fallocate -l 1536M "$ARCHIVO_SWAP" && chmod 600 "$ARCHIVO_SWAP" && mkswap "$ARCHIVO_SWAP" >/dev/null
  fi
  grep -q "^$ARCHIVO_SWAP " /etc/fstab || echo "$ARCHIVO_SWAP none swap sw,pri=-10 0 0" >> /etc/fstab
  swapon --show=NAME --noheadings | grep -qx "$ARCHIVO_SWAP" || swapon -p -10 "$ARCHIVO_SWAP" || true
fi

paso "6/9 Usuario sin privilegios y carpetas"
id ep3d >/dev/null 2>&1 || useradd --system --home-dir /var/lib/easyprint3d --shell /usr/sbin/nologin ep3d
getent group ep3d-adjuntos >/dev/null || groupadd --system ep3d-adjuntos
usermod -aG ep3d-adjuntos ep3d
usermod -aG ep3d-adjuntos "$USUARIO"
install -d -o ep3d -g ep3d -m 0750 /var/lib/easyprint3d
install -d -o ep3d -g ep3d -m 0755 /var/www/easyprint3d
install -d -o ep3d -g ep3d -m 0750 /var/log/easyprint3d
install -d -o ep3d -g ep3d-adjuntos -m 2750 /srv/adjuntos
install -d -o ep3d -g ep3d-adjuntos -m 2770 /srv/adjuntos/entrada
install -d -o ep3d -g ep3d-adjuntos -m 2750 /srv/adjuntos/limpios
install -d -o ep3d -g ep3d -m 0700 /srv/adjuntos/cuarentena
install -d -o root -g root -m 0755 /opt/easyprint3d
install -o root -g root -m 0755 "$AQUI/publicar.sh" "$AQUI/revisar-adjuntos.sh" /opt/easyprint3d/

paso "7/9 Servidor web (solo dentro de la Pi)"
instalar_app || true   # si falla, la página igual queda publicada
instalar_nginx

paso "8/9 Antivirus y servicios automáticos"
# Al actualizar firmas, freshclam las prueba cargándolas otra vez: eso duplica la memoria y no cabe en 1 GB
if grep -q '^TestDatabases' /etc/clamav/freshclam.conf; then
  sed -i 's/^TestDatabases.*/TestDatabases no/' /etc/clamav/freshclam.conf
else
  echo 'TestDatabases no' >> /etc/clamav/freshclam.conf
fi
systemctl enable --now clamav-freshclam >/dev/null
systemctl restart clamav-freshclam >/dev/null
systemctl disable --now clamav-daemon >/dev/null 2>&1 || true   # el demonio no cabe en 1 GB; se usa clamscan bajo demanda
install -o root -g root -m 0644 "$AQUI"/systemd/easyprint3d-* /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now easyprint3d-publicar.timer easyprint3d-adjuntos.path >/dev/null
echo "Descargando firmas del antivirus (puede tardar unos minutos la primera vez)…"
for _ in $(seq 1 60); do ls /var/lib/clamav/*.c[lv]d >/dev/null 2>&1 && break; sleep 5; done

paso "9/9 Primera publicación"
systemctl start easyprint3d-publicar.service || aviso "La primera publicación falló: revisa /var/log/easyprint3d/publicar.log"
sudo -u ep3d /opt/easyprint3d/publicar.sh --estado || true

if (( COMPARTIR )); then
  paso "Extra: carpeta compartida 'adjuntos' (solo red de la casa)"
  apt-get install -y -q samba >/dev/null
  cat > /etc/samba/smb.conf <<EOF
[global]
   server role = standalone server
   server min protocol = SMB3
   smb encrypt = required
   disable netbios = yes
   map to guest = never
   restrict anonymous = 2
   hosts allow = 127.0.0.1 $RED_LOCAL
   hosts deny = 0.0.0.0/0
   load printers = no
   printing = bsd
   printcap name = /dev/null
   disable spoolss = yes
   log level = 1 auth_audit:2

[entrada]
   comment = Deja aqui los archivos de clientes (se revisan solos)
   path = /srv/adjuntos/entrada
   valid users = $USUARIO
   read only = no
   browseable = yes
   create mask = 0660
   directory mask = 2770
   force group = ep3d-adjuntos
   veto files = /*.exe/*.bat/*.cmd/*.scr/*.lnk/*.js/*.vbs/*.ps1/*.msi/

[limpios]
   comment = Archivos revisados, listos para el laminador
   path = /srv/adjuntos/limpios
   valid users = $USUARIO
   read only = yes
   browseable = yes
EOF
  testparm -s >/dev/null 2>&1
  systemctl disable --now nmbd >/dev/null 2>&1 || true
  systemctl enable --now smbd >/dev/null
  aviso "Crea la contraseña de la carpeta compartida (distinta a la de la Pi): sudo smbpasswd -a $USUARIO"
  echo "Luego, desde tu PC: \\\\$(hostname).local\\entrada  (Windows)  o  smb://$(hostname).local/entrada  (Mac)"
fi

paso "Listo"
cat <<EOF
  Página:         http://127.0.0.1:8080 (dentro de la Pi). Falta conectar el túnel de Cloudflare.
  Publicación:    automática cada 5 minutos. Registro: /var/log/easyprint3d/publicar.log
                  Volver atrás: sudo -u ep3d /opt/easyprint3d/publicar.sh --revertir
  Archivos:       deja los archivos en /srv/adjuntos/entrada → salen a limpios/ o cuarentena/
                  Registro: /var/log/easyprint3d/adjuntos.log
  Reinicia una vez para apagar el Bluetooth: sudo reboot
EOF
