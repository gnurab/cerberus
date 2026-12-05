// cerberus-addtoken mints a scoped API token in the Cerberus token store and
// writes the raw value to a private file.
// Usage: cerberus-addtoken <dataDir> <name> <outFile> <scope>...
package main

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"os"

	"github.com/rcourtman/pulse-go-rewrite/internal/config"
)

func main() {
	if len(os.Args) < 5 {
		fmt.Fprintln(os.Stderr, "usage: cerberus-addtoken <dataDir> <name> <outFile> <scope>...")
		os.Exit(2)
	}
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		panic(err)
	}
	raw := hex.EncodeToString(buf)
	p := config.NewConfigPersistence(os.Args[1])
	tokens, err := p.LoadAPITokens()
	if err != nil {
		fmt.Fprintln(os.Stderr, "load:", err)
		os.Exit(1)
	}
	rec, err := config.NewAPITokenRecord(raw, os.Args[2], os.Args[4:])
	if err != nil {
		fmt.Fprintln(os.Stderr, "record:", err)
		os.Exit(1)
	}
	tokens = append(tokens, *rec)
	if err := p.SaveAPITokens(tokens); err != nil {
		fmt.Fprintln(os.Stderr, "save:", err)
		os.Exit(1)
	}
	if err := os.WriteFile(os.Args[3], []byte(raw+"\n"), 0o600); err != nil {
		fmt.Fprintln(os.Stderr, "write:", err)
		os.Exit(1)
	}
	fmt.Println("token", rec.Name, "created with scopes", rec.Scopes, "- total tokens:", len(tokens))
}
