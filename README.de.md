<p align="center">
  <img src="assets/banner.svg" alt="Cerberus – self-hosted monitoring and management for Proxmox" width="100%">
</p>

<p align="center">
  <a href="LICENSE"><img alt="Lizenz: MIT" src="https://img.shields.io/badge/Lizenz-MIT-e11d48?style=flat-square&labelColor=0f0f0f"></a>
  <img alt="Version 6.10.0" src="https://img.shields.io/badge/Version-6.10.0-e11d48?style=flat-square&labelColor=0f0f0f">
  <img alt="Proxmox VE 8 und 9" src="https://img.shields.io/badge/Proxmox_VE-8_%7C_9-e57000?style=flat-square&labelColor=0f0f0f&logo=proxmox&logoColor=white">
  <img alt="Debian 12 und 13" src="https://img.shields.io/badge/Debian-12_%7C_13-a81d33?style=flat-square&labelColor=0f0f0f&logo=debian&logoColor=white">
  <img alt="Go 1.26" src="https://img.shields.io/badge/Go-1.26-00add8?style=flat-square&labelColor=0f0f0f&logo=go&logoColor=white">
  <img alt="SolidJS" src="https://img.shields.io/badge/SolidJS-TypeScript-2c4f7c?style=flat-square&labelColor=0f0f0f&logo=solid&logoColor=white">
  <img alt="Sprachen: Deutsch und Englisch" src="https://img.shields.io/badge/Sprache-DE_%7C_EN-78716c?style=flat-square&labelColor=0f0f0f">
</p>

<p align="center">
  <a href="#-installation">Installation</a> ·
  <a href="#%EF%B8%8F-einstellungen">Einstellungen</a> ·
  <a href="#-verwaltung-managejson">Verwaltung</a> ·
  <a href="#-aktualisieren-und-entfernen">Aktualisieren</a> ·
  <a href="#-fehlerbehebung">Fehlerbehebung</a> ·
  <a href="#-entwicklung">Entwicklung</a> ·
  <a href="README.md">English</a>
</p>

---

**Cerberus** ist ein selbst gehostetes Web-Panel für einen Proxmox-Server. Es überwacht
Proxmox VE, Proxmox Backup Server, Mail Gateway, Docker, Kubernetes, TrueNAS und einzelne
Maschinen – und bringt eine Verwaltungsseite mit, auf der man Gäste anlegt, startet,
umkonfiguriert und löscht, Docker-Container steuert und SSH-Schlüssel pflegt.

```bash
curl -fsSL https://raw.githubusercontent.com/gnurab/cerberus/main/install.sh | bash
```

Ein Befehl auf einem Proxmox-Host: Er baut Cerberus, bindet den Host an und zeigt am
Ende Adresse und Einrichtungs-Token. Dauer etwa drei Minuten.

## ✨ Was Cerberus kann

<table>
<tr>
<td width="50%" valign="top">

### 📊 Überwachen

- Proxmox VE: Knoten, Gäste, Speicher, Backups, Ceph, Replikation
- Proxmox Backup Server und Mail Gateway
- Docker, Kubernetes, TrueNAS, vSphere
- einzelne Maschinen über den Agenten
- Verfügbarkeitsprüfungen für Webseiten und Dienste
- Alarme per E-Mail, Webhook, ntfy, Gotify und mehr

</td>
<td width="50%" valign="top">

### 🛠️ Verwalten

- Gäste (LXC und VM) anlegen, starten, stoppen, ändern, löschen; Platte vergrößern
- Vorlagen und ISOs herunterladen, Konsole im Browser
- Gäste sichern, wiederherstellen, Snapshots anlegen und zurückrollen
- Docker: Container auf eingetragenen Hosts starten, stoppen, anlegen, aktualisieren, entfernen
- SSH-Schlüssel des Hosts und aller Container pflegen
- Webseiten (nginx, Zertifikate, Antwortzeit) und Datenbanken auf einen Blick
- den Host selbst neu starten oder herunterfahren

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🗺️ Eine Übersicht

Eine Startseite für den ganzen Server: ein Live-Diagramm, was wo läuft, Last und
Speicher des Hosts, alle Gäste, Docker-Container, Webseiten, Datenbanken und
SSH-Schlüssel – jeweils mit eigenem Reiter.

</td>
<td width="50%" valign="top">

### 🧩 Einfach einzurichten

Ein Installer, kein Docker, keine Pakete von Hand. Auf einem Proxmox-Host legt er die
API-Token selbst an. `cerberus update` holt eine neue Version.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🌍 Zweisprachig

Deutsch und Englisch, umschaltbar oben rechts. Fachbegriffe und Eigennamen bleiben
unübersetzt. Stand je Bereich: [TRANSLATION.md](TRANSLATION.md).

</td>
<td width="50%" valign="top">

### 🔒 Zurückhaltend

Der Dienst läuft ohne Root-Rechte. Verwaltung nutzt einen eigenen, getrennten
Proxmox-Token. Telemetrie und automatische Updates sind ab Werk aus.

</td>
</tr>
</table>

Cerberus ist ein Fork von [Pulse](https://github.com/rcourtman/Pulse) 6.10.0 (MIT-Lizenz)
und ein unabhängiges Projekt – siehe [NOTICE.md](NOTICE.md).

## 🌐 Stand der Übersetzung

| Bereich | Deutsch |
| --- | --- |
| Navigation, Kopf- und Fußzeile | ja |
| Übersicht/Verwaltung (Cerberus-eigene Reiter) | ja, Deutsch und Englisch |
| Verfügbarkeit | ja |
| Proxmox (Übersicht, Knoten, Backups, Ceph, Replikation, Mail Gateway) | ja |
| Docker, Workloads, Maschinen, Alarme, gemeinsame Bausteine | siehe [TRANSLATION.md](TRANSLATION.md) |
| Einstellungen, Kubernetes, TrueNAS, vSphere | noch Englisch |

Fachbegriffe und Eigennamen (Container, Node, Ceph, Quorum, Sync, Prune …) bleiben
absichtlich unübersetzt. Spanisch und Französisch aus Pulse fallen bei fehlenden Texten
auf Englisch zurück.

## 📋 Voraussetzungen

- Debian 12/13 oder Proxmox VE 8/9, `amd64` oder `arm64`, systemd, root-Zugang
- 2 GB freier Arbeitsspeicher und 3 GB Plattenplatz für den Build
- Internetzugang beim Installieren (Go, Node.js und die npm-Pakete werden geladen)

Go und Node.js müssen nicht vorinstalliert sein: Der Installer lädt passende Versionen
nach `/var/cache/cerberus-build`, ohne das System zu verändern. Auf einem frischen
Debian-13-Container mit 4 Kernen dauert die ganze Installation zwei bis drei Minuten.

## 🚀 Installation

Als root, entweder in einer Zeile (der Quellcode landet in `/opt/cerberus-src`):

```bash
curl -fsSL https://raw.githubusercontent.com/gnurab/cerberus/main/install.sh | bash
```

oder aus einem eigenen Checkout:

```bash
git clone https://github.com/gnurab/cerberus.git cerberus
cd cerberus
./install.sh
```

Der Installer prüft zuerst Arbeitsspeicher, Plattenplatz und den Port, baut die
Oberfläche und den Server aus dem Quellcode, legt den Systembenutzer `cerberus` an,
installiert nach `/opt/cerberus`, richtet den Dienst `cerberus.service` ein und startet
ihn. Am Ende zeigt er die Adresse und den Einrichtungs-Token für die erste Anmeldung.

**Auf einem Proxmox-VE-Host** stellt er drei Fragen (alle gibt es auch als Option):

| Frage | Option | Was passiert |
| --- | --- | --- |
| Diesen Host zur Überwachung anbinden? | `--with-proxmox` | Legt den Benutzer `cerberus@pve` mit einem nur lesenden API-Token an und speichert die Verbindung – der Host erscheint direkt nach der ersten Anmeldung. |
| Verwaltung einschalten? | `--with-management` | Legt `cerberus-manage@pve` mit einem zweiten Token an und schreibt `manage.json` (siehe [Verwaltung](#-verwaltung-managejson)). |
| Root-Helfer installieren? | `--with-helpers` | Installiert die Helfer für die Reiter *Webseiten*, *Datenbanken* und *SSH-Schlüssel* (siehe [Root-Helfer](#-root-helfer---with-helpers)). |

Ohne Rückfragen, alles auf einmal:

```bash
./install.sh --all --yes
```

Auf einem normalen Debian-System wird nichts gefragt; die Proxmox-Server trägt man im
Browser ein.

### Optionen

| Option | Bedeutung | Standard |
| --- | --- | --- |
| `--port N` | Port für Oberfläche, API und Agenten | `7655` |
| `--bind ADDR` | Adresse, auf der Cerberus lauscht; hinter einem Reverse Proxy `127.0.0.1` | `0.0.0.0` |
| `--public-url URL` | Öffentliche Adresse für Links und Benachrichtigungen | automatisch |
| `--trusted-proxies CIDR` | Proxys, deren `X-Forwarded-*`-Angaben vertraut wird | `127.0.0.1/32`, wenn `--bind` lokal ist |
| `--prefix DIR` | Installationsverzeichnis | `/opt/cerberus` |
| `--data-dir DIR` | Datenverzeichnis | `/etc/cerberus` |
| `--with-proxmox` | Proxmox-Host: nur lesender Token und Verbindung zur Überwachung | wird gefragt |
| `--with-management` | Proxmox-Host: zweiter Token und `manage.json` | wird gefragt |
| `--with-helpers` | Proxmox-Host: Root-Helfer für *Webseiten*, *Datenbanken* und *SSH-Schlüssel* | wird gefragt |
| `--all` | Die drei Optionen darüber zusammen | – |
| `-y`, `--yes` | Nichts fragen; nur tun, was die Optionen sagen | – |
| `--update` | Neu bauen und nur das Programm ersetzen; Daten und Einstellungen bleiben | – |
| `--uninstall` | Dienst und Programm entfernen; das Datenverzeichnis bleibt | – |
| `--purge` | Zusammen mit `--uninstall`: auch Datenverzeichnis und Systembenutzer löschen | – |

Bei der Installation in einer Zeile stehen Optionen hinter `bash -s --`, zum Beispiel
`curl -fsSL … | bash -s -- --all --yes`. Ein erneuter Lauf auf einer bestehenden
Installation behält deren Einstellungen und ergänzt nur, was die Optionen verlangen.

Beispiel hinter nginx mit eigenem Hostnamen:

```bash
./install.sh --bind 127.0.0.1 --public-url https://cerberus.example.org --with-helpers
```

Eine passende nginx-Konfiguration liegt in
[contrib/examples/nginx-cerberus.conf](contrib/examples/nginx-cerberus.conf).

### Erste Anmeldung

1. Adresse aus der Installer-Ausgabe im Browser öffnen.
2. Den Einrichtungs-Token aus der Installer-Ausgabe einfügen. Falls er nicht mehr
   zur Hand ist:

   ```bash
   cerberus bootstrap-token
   ```

3. Das Administratorkonto anlegen.
4. Hat der Installer keinen Proxmox-Host angebunden: unter *Einstellungen* den Server
   verbinden (API-Token, nur lesend genügt für die Überwachung).

### Der Befehl `cerberus`

| Befehl | Wirkung |
| --- | --- |
| `cerberus update` | `git pull` im Quellverzeichnis, neu bauen, neu starten |
| `cerberus status` | Zustand des Dienstes |
| `cerberus logs` | Protokoll mitlesen |
| `cerberus restart` | Dienst neu starten |
| `cerberus bootstrap-token` | Einrichtungs-Token anzeigen |
| `cerberus version` | Version und Bauzeit |

## ⚙️ Einstellungen

### Dienst (Umgebungsvariablen)

Die lokalen Einstellungen stehen in
`/etc/systemd/system/cerberus.service.d/10-local.conf`. Nach einer Änderung:

```bash
systemctl daemon-reload
```

```bash
systemctl restart cerberus
```

Die Datei `/etc/cerberus/.env` wird von der Sicherheitseinrichtung in der Oberfläche
überschrieben – eigene Einstellungen gehören deshalb in die Drop-in-Datei.

| Variable | Bedeutung | Standard |
| --- | --- | --- |
| `FRONTEND_PORT` | Port für Oberfläche, API und Agenten | `7655` |
| `BIND_ADDRESS` | Lauschadresse | `0.0.0.0` |
| `PULSE_PUBLIC_URL` | Öffentliche Adresse (Links, Benachrichtigungen, OIDC) | automatisch |
| `PULSE_TRUSTED_PROXY_CIDRS` | Vertrauenswürdige Reverse-Proxys | leer |
| `PULSE_AGENT_CONNECT_URL` | Abweichende Adresse, unter der Agenten den Server erreichen | leer |
| `PULSE_DATA_DIR` | Datenverzeichnis | `/etc/cerberus` |
| `HTTPS_ENABLED`, `TLS_CERT_FILE`, `TLS_KEY_FILE` | TLS direkt in Cerberus statt im Proxy | aus |
| `LOG_LEVEL` | `debug`, `info`, `warn`, `error` | `info` |
| `PULSE_DISABLE_AUTO_UPDATE` | Automatische Updates abschalten (die würden das Original laden) | `true` |
| `PULSE_TELEMETRY` | Nutzungsstatistik an den Pulse-Hersteller | `false` |
| `DISCOVERY_ENABLED`, `DISCOVERY_SUBNET` | Knoten im Netz automatisch suchen | aus, `auto` |
| `PULSE_AUTH_USER`, `PULSE_AUTH_PASS` | Administratorkonto fest vorgeben (überspringt den Einrichtungs-Token) | leer |

Die Variablen heißen weiterhin `PULSE_*`, weil der Unterbau unverändert von Pulse
stammt. `PULSE_DISABLE_AUTO_UPDATE` sollte an bleiben: Die eingebaute
Update-Funktion würde ein Pulse-Release herunterladen und Cerberus damit ersetzen.
Cerberus aktualisiert man mit `git pull` und `./install.sh --update`.

Alles Weitere – Abfrageintervalle, Alarmschwellen, Benachrichtigungen (E-Mail,
Webhooks), Benutzer, API-Token, Aufbewahrung der Messwerte – stellt man in der
Oberfläche unter *Einstellungen* und *Alarme* ein.

### Datenverzeichnis

`/etc/cerberus` gehört dem Benutzer `cerberus` (Rechte `700`) und enthält alle
Einstellungen, Zugangsdaten (verschlüsselt, Schlüssel in `.encryption.key`) und die
Messwert-Datenbank `metrics.db`. Für ein Backup genügt dieses Verzeichnis; ohne
`.encryption.key` sind die `.enc`-Dateien nicht lesbar.

## 🧰 Verwaltung (`manage.json`)

Die Überwachung arbeitet mit einem nur lesenden Proxmox-Token. Für die
Verwaltungsfunktionen (Gäste anlegen, ändern, löschen) nutzt Cerberus bewusst einen
**zweiten, getrennten** Token aus `/etc/cerberus/manage.json`. Fehlt die Datei, zeigen
die Verwaltungsreiter „Verwaltung ist nicht eingerichtet“ – die Überwachung läuft
trotzdem.

Auf einem Proxmox-Host erledigt `./install.sh --with-management` das alles. Von Hand:

1. In Proxmox einen Benutzer und API-Token mit den nötigen Rechten anlegen (z. B.
   Rollen `PVEVMAdmin` und `PVEDatastoreUser` auf `/`, Rechtetrennung des Tokens
   aus).
2. Vorlage kopieren und ausfüllen:

   ```bash
   install -o cerberus -g cerberus -m 600 contrib/examples/manage.json /etc/cerberus/manage.json
   ```

3. `systemctl restart cerberus`

| Feld | Bedeutung |
| --- | --- |
| `host` | Adresse der Proxmox-API, z. B. `https://127.0.0.1:8006` |
| `node` | Name des Proxmox-Knotens |
| `tokenId` | Token-ID, z. B. `cerberus@pve!manage` |
| `secret` | Geheimnis des Tokens |
| `caFile` | CA-Zertifikat der Proxmox-API (`/etc/pve/pve-root-ca.pem` kopieren); leer = System-CAs |
| `docker` | Liste von Docker-Hosts (`name`, `host`, `caFile`, `certFile`, `keyFile`), erreichbar über die per TLS-Clientzertifikat geschützte Docker-API |

Alle Verwaltungsaufrufe verlangen eine angemeldete Administratorsitzung.

## 🔑 Root-Helfer (`--with-helpers`)

Cerberus selbst läuft ohne Root-Rechte (`ProtectSystem=strict`). Was Root braucht,
erledigen zwei kleine Programme, die nur über Dateien mit dem Panel sprechen:

| Programm | Aufgabe | Start |
| --- | --- | --- |
| `cerberus-collect` | Liest jede Minute Webseiten (nginx), Datenbanken und Container-Adressen aus und schreibt `/run/cerberus-collect/status.json`. Ändert nichts. | `cerberus-collect.timer` |
| `cerberus-ssh` | Liest und ändert SSH-Schlüssel auf dem Host und in den Containern. Aufträge kommen über `/etc/cerberus/ssh-queue`. | `cerberus-ssh.path` |

`/etc/cerberus-ssh.json` (nur für root schreibbar) entscheidet, ob das Panel auch die
Schlüssel **des Hosts selbst** ändern darf:

```json
{ "hostWrite": false }
```

Mit `true` ist jeder Cerberus-Administrator praktisch root auf dem Host. Der Helfer
entfernt nie Proxmox' eigenen Schlüssel und nie den letzten Schlüssel eines Benutzers.

Die Statustexte, die diese beiden Helfer selbst schreiben, sind Deutsch.

Der Reiter *Sicherung* (GitLab-Backups) braucht einen weiteren Helfer, der in diesem
Repository nicht enthalten ist; ohne ihn bleibt der Reiter leer.

## 🛰️ Agenten

Für Maschinen ohne Proxmox-API (einzelne Server, Docker-Hosts) gibt es den Agenten:

```bash
go build -o cerberus-agent ./cmd/pulse-agent
```

Start z. B. mit
`cerberus-agent --url https://cerberus.example.org --token-file /etc/cerberus-agent/token --enable-host --disable-auto-update`.
Den Token legt man in der Oberfläche unter *Einstellungen → API-Token* an. Die
Installationsbefehle, die die Oberfläche für Agenten anzeigt, stammen noch von Pulse
und laden dessen Agenten – für Cerberus den Agenten wie oben selbst bauen.

## 🔄 Aktualisieren und Entfernen

```bash
cerberus update
```

holt den aktuellen Quellcode, baut neu und startet neu; Daten und Einstellungen bleiben
unberührt. (Von Hand dasselbe: `git pull`, dann `./install.sh --update`.)

```bash
./install.sh --uninstall
```

entfernt Dienst, Programm und Build-Cache und lässt `/etc/cerberus` stehen.
`--uninstall --purge` löscht auch das Datenverzeichnis und den Systembenutzer. Die vom
Installer angelegten Proxmox-Benutzer bleiben; entfernen mit
`pveum user delete cerberus@pve` und `pveum user delete cerberus-manage@pve`.

## 🩺 Fehlerbehebung

| Symptom | Was tun |
| --- | --- |
| Der Installer bricht beim Bauen ab | Die letzten Zeilen des Protokolls werden angezeigt; vollständig steht es in `/var/cache/cerberus-build/install.log`. Meist fehlt Arbeitsspeicher – der Maschine 2 GB geben. |
| `port 7655 is already in use` | Ein anderes Programm (oft Pulse selbst) belegt den Port: `./install.sh --port 7656` |
| Die Seite öffnet sich nicht | `cerberus status` und `cerberus logs`; prüfen, ob eine Firewall den Port durchlässt |
| Anmeldung hinter einem Reverse Proxy scheitert oder Links zeigen auf die falsche Adresse | `PULSE_PUBLIC_URL` und `PULSE_TRUSTED_PROXY_CIDRS` in der Drop-in-Datei setzen |
| Verwaltungsreiter melden „Verwaltung ist nicht eingerichtet“ | `./install.sh --with-management` auf dem Proxmox-Host |
| *Webseiten*, *Datenbanken* oder *SSH-Schlüssel* bleiben leer | `./install.sh --with-helpers` auf dem Proxmox-Host |

## 💻 Entwicklung

```
cmd/pulse/                 Server (wird als "cerberus" gebaut)
cmd/pulse-agent/           Agent
internal/api/cerberus_*    Verwaltungs-API von Cerberus
frontend-modern/           Oberfläche (SolidJS, Vite, Tailwind)
  src/components/cerberus/ Verwaltungsreiter
  src/i18n/                Übersetzungen (messages.ts = Englisch, messages.de.ts = Deutsch)
contrib/                   Root-Helfer, systemd-Units, Beispielkonfigurationen
```

Vor jedem Build der Oberfläche lohnt sich die Typprüfung – der Build selbst prüft
keine Typen:

```bash
cd frontend-modern && npx tsc --noEmit -p .
```

Neue Texte: Schlüssel zuerst in `src/i18n/messages.ts` (Englisch) und
`src/i18n/messages.de.ts` (Deutsch) eintragen, dann im Code `t('bereich.schluessel')`
verwenden. `t()` nie auf Modulebene aufrufen, sonst bleibt der Text beim Sprachwechsel
stehen.

Die Testsuite von Pulse liegt weiter im Quellbaum, ist aber nicht an die
umbenannten Texte angepasst; ein Teil der Tests schlägt deshalb fehl.

## 📄 Lizenz

MIT, siehe [LICENSE](LICENSE). Cerberus basiert auf Pulse von rcourtman; dessen
Urheberrechtshinweis bleibt erhalten ([NOTICE.md](NOTICE.md)).

<p align="center">
  <img src="assets/logo.svg" alt="" width="56"><br>
  <sub>Cerberus · MIT · basiert auf Pulse von rcourtman</sub>
</p>
