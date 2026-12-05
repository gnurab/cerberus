// cerberus-addnode adds a Proxmox VE API-token connection to the Cerberus
// node store through the server's own persistence layer.
// Usage: cerberus-addnode <dataDir> <name> <hostURL> <tokenID> <fingerprint>   (token secret on stdin)
package main

import (
	"bufio"
	"fmt"
	"os"
	"strings"

	"github.com/rcourtman/pulse-go-rewrite/internal/config"
)

func main() {
	if len(os.Args) != 6 {
		fmt.Fprintln(os.Stderr, "usage: cerberus-addnode <dataDir> <name> <hostURL> <tokenID> <fingerprint>")
		os.Exit(2)
	}
	secret, _ := bufio.NewReader(os.Stdin).ReadString('\n')
	secret = strings.TrimSpace(secret)
	if secret == "" {
		fmt.Fprintln(os.Stderr, "token secret missing on stdin")
		os.Exit(2)
	}
	p := config.NewConfigPersistence(os.Args[1])
	nodes, err := p.LoadNodesConfig()
	if err != nil {
		fmt.Fprintln(os.Stderr, "load:", err)
		os.Exit(1)
	}
	for _, n := range nodes.PVEInstances {
		if n.Name == os.Args[2] || n.Host == os.Args[3] {
			fmt.Println("already present:", n.Name)
			return
		}
	}
	nodes.PVEInstances = append(nodes.PVEInstances, config.PVEInstance{
		Name:              os.Args[2],
		Host:              os.Args[3],
		TokenName:         os.Args[4],
		TokenValue:        secret,
		Fingerprint:       os.Args[5],
		VerifySSL:         false,
		VerifySSLExplicit: true,
		MonitorVMs:        true,
		MonitorContainers: true,
		MonitorStorage:    true,
		MonitorBackups:    true,
	})
	if err := p.SaveNodesConfig(nodes.PVEInstances, nodes.PBSInstances, nodes.PMGInstances); err != nil {
		fmt.Fprintln(os.Stderr, "save:", err)
		os.Exit(1)
	}
	fmt.Println("added", os.Args[2], "- total PVE connections:", len(nodes.PVEInstances))
}
