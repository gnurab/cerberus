# Stand der Übersetzung

Die Oberfläche ist zweisprachig (Englisch als Quelle, Deutsch als Übersetzung). Der
Katalog enthält 3380 englische und 3380 deutsche Texte
(`frontend-modern/src/i18n/messages.ts`, `messages.de.ts`).

Die Tabelle zählt je Bereich die Oberflächen-Dateien (`.tsx`), die bereits an den
Katalog angeschlossen sind. Eine angeschlossene Datei kann noch einzelne englische
Texte enthalten; nicht jede Datei enthält überhaupt sichtbaren Text.

| Bereich | Pfad unter `frontend-modern/src` | angeschlossen |
| --- | --- | --- |
| Navigation, Kopf-/Fußzeile | `AppLayout.tsx` | 1 / 1 |
| Verfügbarkeit | `features/availability` | 1 / 1 |
| Proxmox | `features/proxmox` | 14 / 14 |
| Docker | `features/docker` | 16 / 25 |
| Workloads | `components/Workloads` | 16 / 29 |
| Maschinen | `features/standalone` | 6 / 6 |
| Infrastruktur-Details | `components/Infrastructure` | 6 / 15 |
| Alarme (Seiten) | `features/alerts` | 30 / 44 |
| Alarme (Bausteine) | `components/Alerts` | 22 / 44 |
| Gemeinsame Bausteine | `components/shared` | 40 / 86 |
| Einstellungen | `components/Settings` | 1 / 108 |
| Kubernetes | `features/kubernetes` | 0 / 17 |
| TrueNAS | `features/truenas` | 0 / 10 |
| vSphere | `features/vmware` | 0 / 6 |
| Patrol / KI | `features/patrol` | 0 / 12 |

Vollständig durchgesehen sind bisher: Navigation, Verfügbarkeit und der gesamte
Proxmox-Bereich (Übersicht, Knoten, Backups, Ceph, Replikation, Mail Gateway).
Docker, Workloads, Maschinen, Alarme und die gemeinsamen Bausteine sind zum großen
Teil übersetzt, aber noch nicht Seite für Seite im Browser geprüft. Einstellungen,
Kubernetes, TrueNAS und vSphere sind überwiegend Englisch.

Die Cerberus-eigenen Verwaltungsreiter (`pages/Overview.tsx`, `components/cerberus`)
sind vollständig zweisprachig. Die Meldungen der Verwaltungs-API folgen der Sprache
der Oberfläche (`internal/api/cerberus_manage_lang.go`); nur die Statustexte der
Root-Helfer `cerberus-ssh` und `cerberus-collect` sind Deutsch.

Mitmachen: Schlüssel zuerst in beide Katalogdateien eintragen, dann `t('…')` im Code
verwenden, danach `npx tsc --noEmit -p .` in `frontend-modern` laufen lassen.
