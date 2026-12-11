#!/usr/bin/env bash
# EasyPrint 3D — instalación endurecida para Raspberry Pi (Raspberry Pi OS Lite 64-bit).
#
#   sudo bash servidor/instalar.sh                        instalación normal
#   sudo bash servidor/instalar.sh --carpeta-compartida   además crea la carpeta de red "adjuntos"
#                                                          para dejar archivos de clientes desde tu PC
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
[[ "${1:-}" == "--carpeta-compartida" ]] && COMPARTIR=1

paso() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
aviso() { printf '\033[1;33m[!] %s\033[0m\n' "$*"; }
[[ $EUID -eq 0 ]] || { echo "Ejecútalo con sudo: sudo bash $0" >&2; exit 1; }
USUARIO="${SUDO_USER:-}"
[[ -n "$USUARIO" && "$USUARIO" != root ]] || { echo "Ejecútalo con sudo desde tu usuario normal (no como root directo)." >&2; exit 1; }
HOGAR="$(getent passwd "$USUARIO" | cut -d: -f6)"

# Red de la casa (para permitir SSH solo desde ahí)
RED_LOCAL="$(ip -o -f inet addr show scope global | awk '{print $4; exit}')"
RED_LOCAL="$(python3 -c "import ipaddress,sys; print(ipaddress.ip_network(sys.argv[1], strict=False))" "$RED_LOCAL" 2>/dev/null || echo 192.168.0.0/16)"

paso "1/9 Actualizando el sistema e instalando paquetes"
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
apt-get update -q
apt-get full-upgrade -y -q
apt-get install -y -q nginx git nodejs rsync file unzip ufw unattended-upgrades apt-listchanges \
  clamav clamav-freshclam needrestart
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
sshd -t && systemctl reload ssh
if [[ -s "$CLAVES" ]]; then
  echo "SSH: solo con llave. Las contraseñas quedaron desactivadas."
else
  aviso "No encontré una llave SSH en $CLAVES. Las contraseñas siguen activas."
  aviso "Desde tu PC: ssh-copy-id $USUARIO@$(hostname).local  y vuelve a ejecutar este script."
fi

paso "5/9 Apagando lo que no se usa y ajustando el kernel"
for s in bluetooth hciuart triggerhappy cups avahi-daemon ModemManager; do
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
# ClamAV necesita memoria: la Pi 3B tiene 1 GB, así que se amplía el intercambio a 2 GB
if [[ -f /etc/dphys-swapfile ]]; then
  sed -i 's/^#\?CONF_SWAPSIZE=.*/CONF_SWAPSIZE=2048/; s/^#\?CONF_MAXSWAP=.*/CONF_MAXSWAP=2048/' /etc/dphys-swapfile
  grep -q '^CONF_MAXSWAP=' /etc/dphys-swapfile || echo 'CONF_MAXSWAP=2048' >> /etc/dphys-swapfile
  dphys-swapfile setup >/dev/null && dphys-swapfile swapon >/dev/null || true
fi

paso "6/9 Usuario sin privilegios y carpetas"
id easyprint >/dev/null 2>&1 || useradd --system --home-dir /var/lib/easyprint3d --shell /usr/sbin/nologin easyprint
getent group easyprint-adjuntos >/dev/null || groupadd --system easyprint-adjuntos
usermod -aG easyprint-adjuntos easyprint
usermod -aG easyprint-adjuntos "$USUARIO"
install -d -o easyprint -g easyprint -m 0750 /var/lib/easyprint3d
install -d -o easyprint -g easyprint -m 0755 /var/www/easyprint3d
install -d -o easyprint -g easyprint -m 0750 /var/log/easyprint3d
install -d -o easyprint -g easyprint-adjuntos -m 2750 /srv/adjuntos
install -d -o easyprint -g easyprint-adjuntos -m 2770 /srv/adjuntos/entrada
install -d -o easyprint -g easyprint-adjuntos -m 2750 /srv/adjuntos/limpios
install -d -o easyprint -g easyprint -m 0700 /srv/adjuntos/cuarentena
install -d -o root -g root -m 0755 /opt/easyprint3d
install -o root -g root -m 0755 "$AQUI/publicar.sh" "$AQUI/revisar-adjuntos.sh" /opt/easyprint3d/

paso "7/9 Servidor web (solo dentro de la Pi)"
install -o root -g root -m 0644 "$AQUI/nginx-easyprint3d.conf" /etc/nginx/sites-available/easyprint3d
install -o root -g root -m 0644 "$AQUI/nginx-cabeceras.conf" /etc/nginx/snippets/easyprint3d-cabeceras.conf
ln -sfn /etc/nginx/sites-available/easyprint3d /etc/nginx/sites-enabled/easyprint3d
rm -f /etc/nginx/sites-enabled/default
sed -i 's/^\(\s*\)#\?\s*server_tokens .*/\1server_tokens off;/' /etc/nginx/nginx.conf
nginx -t
systemctl enable --now nginx >/dev/null && systemctl reload nginx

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
sudo -u easyprint /opt/easyprint3d/publicar.sh --estado || true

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
   force group = easyprint-adjuntos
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
                  Volver atrás: sudo -u easyprint /opt/easyprint3d/publicar.sh --revertir
  Archivos:       deja los archivos en /srv/adjuntos/entrada → salen a limpios/ o cuarentena/
                  Registro: /var/log/easyprint3d/adjuntos.log
  Reinicia una vez para apagar el Bluetooth: sudo reboot
EOF
