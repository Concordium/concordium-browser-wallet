// Chrome on Windows needs an executable as its stdio host.
// Build next to local.cjs, in a directory controlled by the installing user.
package main

import (
	"os"
	"os/exec"
	"path/filepath"
)

func main() {
	self, err := os.Executable()
	if err != nil || len(os.Args) < 2 {
		os.Exit(1)
	}
	script := filepath.Join(filepath.Dir(self), "local.cjs")
	cmd := exec.Command("C:\\Program Files\\nodejs\\node.exe", script, os.Args[1])
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	if cmd.Run() != nil {
		os.Exit(1)
	}
}
