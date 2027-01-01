// Writes the standard library of the Go that runs it as `std.zip`, reduced to what a type checker needs: no bodies, no
// comments, no tests, one system.
package main

import (
	"archive/zip"
	"bytes"
	"compress/flate"
	"go/ast"
	"go/build"
	"go/format"
	"go/parser"
	"go/token"
	"io"
	"os"
	"path/filepath"
)

// hidden folders hold what no project can import.
var hidden = map[string]bool{"testdata": true, "internal": true, "vendor": true, "cmd": true}

type generator struct {
	root   string
	system build.Context
	zip    *zip.Writer
	taken  map[string]bool
}

func main() {
	out, err := os.Create(os.Args[1])
	must(err)
	g := generator{root: filepath.Join(build.Default.GOROOT, "src"), system: build.Default, zip: zip.NewWriter(out), taken: map[string]bool{"unsafe": true, "C": true}}
	g.system.GOOS, g.system.GOARCH, g.system.CgoEnabled = "linux", "amd64", false
	g.zip.RegisterCompressor(zip.Deflate, func(w io.Writer) (io.WriteCloser, error) { return flate.NewWriter(w, flate.BestCompression) })
	must(filepath.WalkDir(g.root, func(folder string, entry os.DirEntry, err error) error {
		if err != nil || !entry.IsDir() {
			return err
		}
		if hidden[entry.Name()] {
			return filepath.SkipDir
		}
		if found, err := g.system.ImportDir(folder, 0); err == nil && found.Name != "main" {
			name, err := filepath.Rel(g.root, folder)
			must(err)
			g.take(filepath.ToSlash(name))
		}
		return nil
	}))
	must(g.zip.Close())
	must(out.Close())
}

// take writes a package and everything it imports, the internal ones included.
func (g *generator) take(name string) {
	if g.taken[name] {
		return
	}
	g.taken[name] = true
	folder := filepath.Join(g.root, filepath.FromSlash(name))
	if _, err := os.Stat(folder); err != nil {
		folder = filepath.Join(g.root, "vendor", filepath.FromSlash(name))
	}
	found, err := g.system.ImportDir(folder, 0)
	if err != nil {
		return // a tool inside the library that needs what Go does not ship
	}
	for _, file := range found.GoFiles {
		w, err := g.zip.Create(name + "/" + file)
		must(err)
		_, err = w.Write(withoutBodies(filepath.Join(folder, file)))
		must(err)
	}
	for _, needed := range found.Imports {
		g.take(needed)
	}
}

func withoutBodies(file string) []byte {
	fset := token.NewFileSet()
	parsed, err := parser.ParseFile(fset, file, nil, parser.SkipObjectResolution)
	must(err)
	for _, d := range parsed.Decls {
		if function, ok := d.(*ast.FuncDecl); ok {
			function.Body = nil
		}
	}
	var text bytes.Buffer
	must(format.Node(&text, fset, parsed))
	return text.Bytes()
}

func must(err error) {
	if err != nil {
		panic(err)
	}
}
