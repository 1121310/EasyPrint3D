# Servidor de EasyPrint 3D en Raspberry Pi

Scripts para montar la página en una Raspberry Pi con Raspberry Pi OS Lite (64-bit). El detalle de cada medida está en el Plan de seguridad.

## Instalar

```bash
sudo apt install -y git
git clone https://github.com/1121310/EasyPrint3D.git
cd EasyPrint3D
sudo bash servidor/instalar.sh                        # o con --carpeta-compartida
sudo reboot
```

Luego conecta el túnel de Cloudflare (Zero Trust → Networks → Tunnels) apuntando a `http://localhost:8080`.

## Archivos

| Archivo | Qué hace |
|---|---|
| `instalar.sh` | Endurece la Pi y deja todo funcionando |
| `publicar.sh` | Cada 5 min trae la versión de GitHub y la publica solo si pasa las pruebas |
| `revisar-adjuntos.sh` | Filtro antimalware de archivos de clientes: `/srv/adjuntos/entrada` → `limpios/` o `cuarentena/` |
| `nginx-easyprint3d.conf`, `nginx-cabeceras.conf` | Servidor web solo dentro de la Pi, con cabeceras de seguridad |
| `systemd/` | Servicios y temporizadores encerrados con permisos mínimos |

## Comandos útiles

```bash
sudo -u ep3d /opt/easyprint3d/publicar.sh --estado     # qué versión está publicada
sudo -u ep3d /opt/easyprint3d/publicar.sh --revertir   # volver a la anterior
tail -f /var/log/easyprint3d/publicar.log
tail -f /var/log/easyprint3d/adjuntos.log
sudo ufw status verbose
```

## Cuentas, panel y estadísticas

```
cd ~/EasyPrint3D && git pull
sudo bash servidor/instalar.sh --solo-app     # instala o actualiza las cuentas
sudo bash servidor/admin.sh crear-admin       # tu cuenta de administrador
```

- El programa vive en `servidor/app/` (Node.js, sin paquetes externos) y corre en 127.0.0.1:8090; nginx solo le pasa `/api/`.
- Los datos quedan cifrados en `/var/lib/easyprint3d-web`. **Haz una copia de esa carpeta completa** (incluye `claves.json`: sin ella los datos no se pueden abrir).
- No se actualiza solo desde GitHub, a propósito: cada versión nueva se instala con `--solo-app`.
- `admin.sh` también cambia la clave del administrador (`clave-admin`), quita los dos pasos si pierdes el celular (`quitar-dos-pasos`) y revisa el registro (`verificar`).
- El modo mantenimiento de GitHub se apaga en `assets/js/mantenimiento.js` (`ACTIVO = false`).

## Asistente con IA (opcional)

El asistente de la página ya contesta solo lo común (precios, materiales, envíos, tiempos) sin IA y sin servicios externos.
Para que también conteste lo demás, conecta la IA gratis de Cloudflare:

```
cd ~/EasyPrint3D && git pull origin main
sudo bash servidor/instalar.sh --solo-app
sudo bash servidor/asistente.sh
```

Pide el ID de la cuenta y una clave de API con permiso de Workers AI. La clave se pega solo en la Raspberry.

- Corre en un programa aparte (`easyprint3d-asistente`), con otro usuario y sin acceso a cuentas ni pedidos.
- Límites: 8 preguntas cada 10 minutos por visitante y 400 al día. Si se acaba el cupo, sigue con lo que sabe.
- Un filtro bloquea enlaces, teléfonos y precios que no estén en `config.js`.
- Apagarla y borrar la clave: `sudo bash servidor/asistente.sh apagar`
