package api

// Language of the management API's own messages.
//
// The messages in cerberus_manage*.go are written in German. The web interface
// sends its current language in X-Cerberus-Lang; for anything but German the
// "error" and "step" texts of a response are translated on the way out. Texts
// without an entry in the table (for example an error passed through from
// Proxmox or Docker) are returned unchanged.

import (
	"bytes"
	"encoding/json"
	"net/http"
	"regexp"
	"strings"
)

const cmLangHeader = "X-Cerberus-Lang"

type cmLangWriter struct {
	http.ResponseWriter
	english bool
}

func (w *cmLangWriter) Flush() {
	if f, ok := w.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

func cmWithLang(w http.ResponseWriter, req *http.Request) http.ResponseWriter {
	lang := strings.ToLower(strings.TrimSpace(req.Header.Get(cmLangHeader)))
	if lang == "" || strings.HasPrefix(lang, "de") {
		return w
	}
	return &cmLangWriter{ResponseWriter: w, english: true}
}

func cmWantsEnglish(w http.ResponseWriter) bool {
	lw, ok := w.(*cmLangWriter)
	return ok && lw.english
}

// German format string -> English format string. %w, %s and %q stand for a
// variable part that is carried over (and itself translated if it is known).
var cmMessagesEN = [][2]string{
	{"Adresse bitte als https://gitlab.example.org angeben", "Enter the address as https://gitlab.example.org"},
	{"Arbeitsspeicher muss mindestens 16 MB betragen", "Memory must be at least 16 MB"},
	{"Auftrag konnte nicht eingereiht werden", "The request could not be queued"},
	{"Auftrag konnte nicht geschrieben werden", "The request could not be written"},
	{"Beschreibung zu lang", "Description too long"},
	{"Bitte eine https-Adresse angeben", "Enter an https address"},
	{"Bitte eine Vorlage wählen", "Choose a template"},
	{"Bitte mindestens ein Ziel wählen", "Choose at least one target"},
	{"Container wird erstellt", "Creating container"},
	{"Container wird gestartet", "Starting container"},
	{"Container wurde erstellt, startet aber nicht: %w", "The container was created but does not start: %w"},
	{"CPU-Anteil muss mindestens 0.1 betragen", "CPU share must be at least 0.1"},
	{"Das ist kein öffentlicher SSH-Schlüssel (er beginnt z. B. mit „ssh-ed25519“)", "This is not a public SSH key (it starts with e.g. \"ssh-ed25519\")"},
	{"Das sieht nicht nach einem GitLab-Zugangstoken aus", "This does not look like a GitLab access token"},
	{"Dem Token fehlt der Scope „api“ – bitte einen neuen Token mit „api“ anlegen", "The token lacks the \"api\" scope – create a new token with \"api\""},
	{"Dem Token fehlt der Scope „api“", "The token lacks the \"api\" scope"},
	{"Der Container muss vor dem Löschen gestoppt sein", "The container must be stopped before it is deleted"},
	{"Der eingegebene Name stimmt nicht überein", "The name you entered does not match"},
	{"Der Gast muss vor dem Löschen gestoppt sein", "The guest must be stopped before it is deleted"},
	{"Der Gast muss vor dem Wiederherstellen gestoppt sein", "The guest must be stopped before it is restored"},
	{"Der Schlüsseldienst (cerberus-ssh) ist auf dem Server nicht eingerichtet", "The key helper (cerberus-ssh) is not set up on the server"},
	{"Der Sicherungsdienst (cerberus-gitlab) ist auf dem Server nicht eingerichtet", "The backup helper (cerberus-gitlab) is not set up on the server"},
	{"Die Konsolen-Sitzung ist abgelaufen", "The console session has expired"},
	{"Diese Sicherung gehört nicht zu diesem Gast", "This backup does not belong to this guest"},
	{"Docker-CA-Zertifikat konnte nicht gelesen werden", "The Docker CA certificate could not be read"},
	{"Docker-Client-Zertifikat konnte nicht gelesen werden", "The Docker client certificate could not be read"},
	{"Docker-Host nicht erreichbar: %w", "Docker host unreachable: %w"},
	{"Einstellung konnte nicht gespeichert werden", "The setting could not be saved"},
	{"Es warten schon viele Aufträge – bitte abwarten", "Many requests are already waiting – please wait"},
	{"GitLab antwortet mit %s", "GitLab answered with %s"},
	{"GitLab hat den Token nicht angenommen", "GitLab did not accept the token"},
	{"GitLab ist noch nicht verbunden", "GitLab is not connected yet"},
	{"GitLab nicht erreichbar: %w", "GitLab unreachable: %w"},
	{"Image konnte nicht geladen werden: %s", "The image could not be pulled: %s"},
	{"Image wird geladen: %s", "Pulling image: %s"},
	{"Image wird geladen", "Pulling image"},
	{"IP-Adresse muss als CIDR angegeben werden, z. B. 10.0.0.10/24", "The IP address must be given as CIDR, e.g. 10.0.0.10/24"},
	{"Job nicht gefunden", "Job not found"},
	{"Keine Änderung angegeben", "No change given"},
	{"Keine Festplatte gefunden, die vergrößert werden kann", "No disk found that can be enlarged"},
	{"manage.json ist unvollständig", "manage.json is incomplete"},
	{"Name: 2–40 Zeichen, Buchstaben, Ziffern, - und _, beginnend mit einem Buchstaben", "Name: 2–40 characters, letters, digits, - and _, starting with a letter"},
	{"Nichts ausgewählt", "Nothing selected"},
	{"Port außerhalb des gültigen Bereichs: %q", "Port out of range: %q"},
	{"Proxmox-CA-Zertifikat konnte nicht gelesen werden", "The Proxmox CA certificate could not be read"},
	{"Proxmox hat keine Konsole geöffnet", "Proxmox did not open a console"},
	{"Proxmox-Konsole nicht erreichbar", "Proxmox console unreachable"},
	{"Proxmox nicht erreichbar: %w", "Proxmox unreachable: %w"},
	{"POST erforderlich", "POST required"},
	{"Root-Passwort oder SSH-Schlüssel angeben", "Enter a root password or an SSH key"},
	{"Token ungültig oder abgelaufen", "Token invalid or expired"},
	{"Unbekannter Docker-Host", "Unknown Docker host"},
	{"Unbekannter Endpunkt", "Unknown endpoint"},
	{"Unerwartete Antwort vom Docker-Host", "Unexpected answer from the Docker host"},
	{"Ungültige Aktion", "Invalid action"},
	{"Ungültige Anfrage", "Invalid request"},
	{"Ungültige Angaben", "Invalid input"},
	{"Ungültige Bridge", "Invalid bridge"},
	{"Ungültige Container-ID", "Invalid container ID"},
	{"Ungültige Größe", "Invalid size"},
	{"Ungültige ID (ab 100)", "Invalid ID (100 or higher)"},
	{"Ungültige Job-ID", "Invalid job ID"},
	{"Ungültige Neustart-Regel", "Invalid restart policy"},
	{"Ungültiger Dateiname (muss auf .iso enden)", "Invalid file name (must end in .iso)"},
	{"Ungültiger Gast", "Invalid guest"},
	{"Ungültiger Name (Buchstaben, Ziffern, Bindestrich)", "Invalid name (letters, digits, hyphen)"},
	{"Ungültiger Name (Buchstaben, Ziffern, Punkt, Binde- und Unterstrich)", "Invalid name (letters, digits, dot, hyphen and underscore)"},
	{"Ungültiger Port %q – erwartet z. B. 8080:80", "Invalid port %q – expected e.g. 8080:80"},
	{"Ungültiger Schlüssel oder Ziel", "Invalid key or target"},
	{"Ungültiger Snapshot", "Invalid snapshot"},
	{"Ungültiger SSH-Schlüssel", "Invalid SSH key"},
	{"Ungültiger Storage", "Invalid storage"},
	{"Ungültiges Gateway", "Invalid gateway"},
	{"Ungültige Sicherung", "Invalid backup"},
	{"Ungültiges Image, z. B. nginx:alpine", "Invalid image, e.g. nginx:alpine"},
	{"Ungültiges ISO-Abbild", "Invalid ISO image"},
	{"Ungültige Sitzung", "Invalid session"},
	{"Ungültiges Volume %q – erwartet name:/pfad", "Invalid volume %q – expected name:/path"},
	{"Ungültiges Ziel", "Invalid target"},
	{"Ungültige Task-ID", "Invalid task ID"},
	{"Ungültige Umgebungsvariable %q – erwartet NAME=Wert", "Invalid environment variable %q – expected NAME=value"},
	{"Ungültige Vorlage", "Invalid template"},
	{"Ungültige Werte für Kerne oder Arbeitsspeicher", "Invalid values for cores or memory"},
	{"Ungültige Werte für Platte, Kerne oder Arbeitsspeicher", "Invalid values for disk, cores or memory"},
	{"Verwaltung ist nicht eingerichtet (manage.json fehlt)", "Management is not set up (manage.json is missing)"},
	{"Warteschlange nicht beschreibbar", "The queue is not writable"},
	{"Zugang konnte nicht entfernt werden", "The access could not be removed"},
	{"Zugang konnte nicht gespeichert werden", "The access could not be saved"},
	{"Zur Bestätigung den Servernamen %q eingeben", "Enter the server name %q to confirm"},
	{"Zu viele Einträge", "Too many entries"},
}

type cmMessagePattern struct {
	re *regexp.Regexp
	en []string // literal parts of the English text around the variable parts
}

var (
	cmExactEN    = map[string]string{}
	cmPatternsEN []cmMessagePattern
	cmVerbRe     = regexp.MustCompile(`%[wsq]`)
)

func init() {
	for _, pair := range cmMessagesEN {
		de, en := pair[0], pair[1]
		if !cmVerbRe.MatchString(de) {
			cmExactEN[de] = en
			continue
		}
		parts := cmVerbRe.Split(de, -1)
		for i := range parts {
			parts[i] = regexp.QuoteMeta(parts[i])
		}
		cmPatternsEN = append(cmPatternsEN, cmMessagePattern{
			re: regexp.MustCompile(`(?s)^` + strings.Join(parts, `(.*)`) + `$`),
			en: cmVerbRe.Split(en, -1),
		})
	}
}

func cmEnglish(msg string) string {
	if en, ok := cmExactEN[msg]; ok {
		return en
	}
	for _, p := range cmPatternsEN {
		m := p.re.FindStringSubmatch(msg)
		if m == nil || len(m)-1 != len(p.en)-1 {
			continue
		}
		var b strings.Builder
		for i, lit := range p.en {
			b.WriteString(lit)
			if i < len(m)-1 {
				b.WriteString(cmEnglish(m[i+1]))
			}
		}
		return b.String()
	}
	return msg
}

// cmTranslatePayload returns v with every "error" and "step" string translated.
func cmTranslatePayload(v any) any {
	raw, err := json.Marshal(v)
	if err != nil {
		return v
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var tree any
	if err := dec.Decode(&tree); err != nil {
		return v
	}
	var walk func(any)
	walk = func(node any) {
		switch n := node.(type) {
		case map[string]any:
			for k, val := range n {
				if s, ok := val.(string); ok && (k == "error" || k == "step") {
					n[k] = cmEnglish(s)
					continue
				}
				walk(val)
			}
		case []any:
			for _, val := range n {
				walk(val)
			}
		}
	}
	walk(tree)
	return tree
}
