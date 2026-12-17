# 🚚 HoloTracking

HoloTracking é unha aplicación web lixeira para a **xestión e seguimento de envíos**, pensada para contornos locais ou intranet, con interface moderna tipo **Material Design**, soporte para **tema claro/escuro**, persistencia en **SQLite** e despregue como **servizo do sistema**.

---

## ✨ Funcionalidades principais

### 📦 Xestión de envíos
- Alta de novos envíos con:
  - ID de Seguimento (opcional, por defecto: *Pdt. ID Seguimento*)
  - Destino
  - Empresa
  - Nome de contacto
  - Teléfono e correo electrónico
  - Enderezo
  - Nº de bultos
  - Datas de solicitude e entrega
- Se non se indica data de entrega:
  - Luns–Xoves → día seguinte
  - Venres/Sábado/Domingo → seguinte luns

### 📋 Listados
- **Activos** e **Históricos** separados
- Columnas visibles clave (inclúe **Destino**)
- Buscar e filtrar (ocultables)
- Accións por rexistro mediante **menú contextual (⋮)**
- Clic en calquera fila → abre directamente o **Detalle**

### 🔎 Vista de detalle
- Información completa do envío
- Botóns de acción na parte superior dereita:
  - **Marcar como entregado** (só en Activos)
  - **Restaurar** (só en Históricos)
- Edición do rexistro
- Acceso á vista de etiquetas

### 🏷️ Etiquetas
- Vista específica de etiquetas (non PDF directo)
- Opcións:
  - Imprimir
  - Enviar por correo
  - Pechar
- Envío por correo:
  - Usa o **cliente de correo por defecto do sistema**
  - Inclúe:
    - Plantilla configurable
    - Datos do envío (nome, empresa, bultos, contacto, enderezo…)
  - **Non require configurar servidor SMTP**

### 📧 Plantilla de correo
- Editable dende **Configuración**
- Soporte de texto libre + datos dinámicos do envío
- O asunto do correo usa o **nome do contacto**

### 🌗 Tema claro / escuro
- Alternancia manual dende a interface
- Preferencia gardada no navegador
- Tema escuro coidado
- A vista de etiquetas mantense en claro para impresión

---

## ⚙️ Tecnoloxías
- **Frontend**: HTML, CSS, JavaScript (Material Web)
- **Backend**: Node.js + Express
- **Base de datos**: SQLite
- **Servizo**: systemd

---

## 🚀 Instalación e despregue

### Requisitos
- Linux con systemd
- Node.js ≥ 18
- Acceso de administrador (sudo)

### Instalación
```bash
sudo bash install.sh
```

### Acceso
- Local: http://127.0.0.1:3000
- Rede local: http://IP_DO_EQUIPO:3000

---

## 🔄 Xestión do servizo

```bash
systemctl status holotracking
journalctl -u holotracking -f
```

---

## 🗑️ Desinstalación

```bash
sudo bash uninstall.sh
```

Para borrar tamén os datos:
```bash
sudo bash uninstall.sh --purge
```

---

## 📜 Licenza
Uso interno / proxecto persoal.
