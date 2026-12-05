package api

import "testing"

func TestCmEnglish(t *testing.T) {
	cases := map[string]string{
		"Ungültige Anfrage":                               "Invalid request",
		"Proxmox nicht erreichbar: dial tcp: timeout":     "Proxmox unreachable: dial tcp: timeout",
		"Docker-Host nicht erreichbar: Ungültige Anfrage": "Docker host unreachable: Invalid request",
		`Ungültiger Port "80x" – erwartet z. B. 8080:80`:  `Invalid port "80x" – expected e.g. 8080:80`,
		"Image wird geladen: Downloading":                 "Pulling image: Downloading",
		"something from proxmox":                          "something from proxmox",
	}
	for de, want := range cases {
		if got := cmEnglish(de); got != want {
			t.Errorf("cmEnglish(%q) = %q, want %q", de, got, want)
		}
	}
	out := cmTranslatePayload(map[string]any{"error": "Ungültiger Gast", "jobs": []any{map[string]any{"step": "Container wird erstellt", "n": 12345678901234567}}})
	m := out.(map[string]any)
	if m["error"] != "Invalid guest" || m["jobs"].([]any)[0].(map[string]any)["step"] != "Creating container" {
		t.Errorf("payload not translated: %#v", out)
	}
}
