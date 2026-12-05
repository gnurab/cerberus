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
  <a href="#-entwicklung">Entwicklung</a> ·
  <a href="TRANSLATION.md">Übersetzung</a>
</p>

---

**Cerberus** ist ein selbst gehostetes Web-Panel für einen Proxmox-Server. Es überwacht
Proxmox VE, Proxmox Backup Server, Mail Gateway, Docker, Kubernetes, TrueNAS und einzelne
Maschinen – und bringt eine Verwaltungsseite mit, auf der man Gäste anlegt, startet,
umkonfiguriert und löscht, Docker-Container steuert und SSH-Schlüssel pflegt.

```bash
git clone <URL-dieses-Repos> cerberus && cd cerberus && ./install.sh
```

> **English:** Cerberus is a self-hosted monitoring and management panel for Proxmox
> hosts, forked from [Pulse](https://github.com/rcourtman/Pulse) 6.10.0. The interface is
> bilingual (German/English, switchable in the top bar). `./install.sh` builds and
> installs it on Debian or Proxmox VE. This README is in German; the installer and its
> `--help` are in English.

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

- Gäste (LXC und VM) anlegen, starten, stoppen, ändern, löschen
- Vorlagen und ISOs herunterladen, Konsole im Browser
- Sicherungen und Snapshots eines Gastes
- Docker-Container auf eingetragenen Hosts steuern
- SSH-Schlüssel des Hosts und aller Container pflegen
- Webseiten (nginx) und Datenbanken auf einen Blick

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
- ca. 2 GB freier Arbeitsspeicher und 3 GB Plattenplatz für den Build
- Internetzugang beim Installieren (Go, Node.js und die npm-Pakete werden geladen)

Go und Node.js müssen nicht vorinstalliert sein: Der Installer lädt passende Versionen
nach `/var/cache/cerberus-build`, ohne das System zu verändern.

## 🚀 Installation

```bash
git clone <URL-dieses-Repos> cerberus
cd cerberus
./install.sh
```

Der Installer baut die Oberfläche und den Server aus dem Quellcode, legt den
Systembenutzer `cerberus` an, installiert nach `/opt/cerberus`, richtet den Dienst
`cerberus.service` ein und startet ihn. Der Build dauert einige Minuten.

### Optionen

| Option | Bedeutung | Standard |
| --- | --- | --- |
| `--port N` | Port für Oberfläche, API und Agenten | `7655` |
| `--bind ADDR` | Adresse, auf der Cerberus lauscht; hinter einem Reverse Proxy `127.0.0.1` | `0.0.0.0` |
| `--public-url URL` | Öffentliche Adresse für Links und Benachrichtigungen | automatisch |
| `--trusted-proxies CIDR` | Proxys, deren `X-Forwarded-*`-Angaben vertraut wird | `127.0.0.1/32`, wenn `--bind` lokal ist |
| `--prefix DIR` | Installationsverzeichnis | `/opt/cerberus` |
| `--data-dir DIR` | Datenverzeichnis | `/etc/cerberus` |
| `--with-helpers` | Root-Helfer für *Webseiten*, *Datenbanken* und *SSH-Schlüssel* mitinstallieren (nur auf einem Proxmox-Host) | aus |
| `--update` | Neu bauen und nur das Programm ersetzen; Daten und Einstellungen bleiben | – |
| `--uninstall` | Dienst und Programm entfernen; das Datenverzeichnis bleibt | – |

Beispiel hinter nginx mit eigenem Hostnamen:

```bash
./install.sh --bind 127.0.0.1 --public-url https://cerberus.example.org --with-helpers
```

Eine passende nginx-Konfiguration liegt in
[contrib/examples/nginx-cerberus.conf](contrib/examples/nginx-cerberus.conf).

### Erste Anmeldung

1. Adresse aus der Installer-Ausgabe im Browser öffnen.
2. Auf dem Server den Einrichtungs-Token abrufen:

   ```bash
   cerberus bootstrap-token
   ```

3. Token im Browser einfügen und das Administratorkonto anlegen.
4. Unter *Einstellungen* den Proxmox-Server verbinden (API-Token, nur lesend genügt
   für die Überwachung).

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
git pull
```

```bash
./install.sh --update
```

```bash
./install.sh --uninstall
```

`--uninstall` lässt `/etc/cerberus` stehen.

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
