// Reads Go source out of standard input and writes code facts to standard output. It opens no file, starts nothing
// and asks no network: the sources come as JSON, the standard library lies inside this program.
package main

import (
	"encoding/json"
	"os"
)

func main() {
	var input struct {
		Files map[string]string `json:"files"`
	}
	if err := json.NewDecoder(os.Stdin).Decode(&input); err != nil {
		fail(err)
	}
	t := newTree(input.Files)
	t.check()
	n := declare(t)
	n.findStandIns()
	readUses(n)
	if err := json.NewEncoder(os.Stdout).Encode(n.out); err != nil {
		fail(err)
	}
}

func fail(err error) {
	os.Stderr.WriteString("go-facts: " + err.Error() + "\n")
	os.Exit(1)
}
