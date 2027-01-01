package main

import (
	"errors"
	"go/ast"
	"go/build"
	"go/parser"
	"go/token"
	"go/types"
	"io"
	"path"
	"regexp"
	"slices"
	"strings"
)

// sourcePackage is a package of the commit.
type sourcePackage struct {
	files []*ast.File
	types *types.Package
	// isBusy while it is checked: who asks for it then stands in a ring of imports.
	isBusy bool
}

// tree holds the packages of one commit, checked against each other and the standard library.
type tree struct {
	fset    *token.FileSet
	texts   map[string]string
	byPath  map[string]*sourcePackage
	library *library
	info    *types.Info
	broken  map[string]bool
	// skipped files are for another system.
	skipped []string
	// modules is the path of a module by the folder of its go.mod.
	modules map[string]string
}

var moduleLine = regexp.MustCompile(`(?m)^module\s+"?([^\s"]+)`)

func newTree(texts map[string]string) *tree {
	t := &tree{
		fset: token.NewFileSet(), texts: texts, byPath: map[string]*sourcePackage{}, library: newLibrary(), broken: map[string]bool{}, skipped: []string{}, modules: map[string]string{},
		info: &types.Info{Uses: map[*ast.Ident]types.Object{}, Defs: map[*ast.Ident]types.Object{}, Types: map[ast.Expr]types.TypeAndValue{}},
	}
	for name, text := range texts {
		if path.Base(name) == "go.mod" {
			if found := moduleLine.FindStringSubmatch(text); found != nil {
				t.modules[path.Dir(name)] = found[1]
			}
		}
	}
	t.parse()
	return t
}

// importPath is the name others import a folder by: the one of the nearest module, then the way down.
func (t *tree) importPath(folder string) string {
	for at := folder; ; at = path.Dir(at) {
		if module, ok := t.modules[at]; ok {
			return path.Join(module, strings.TrimPrefix(folder, strings.TrimSuffix(at, ".")))
		}
		if at == "." || at == "/" {
			return "_/" + folder
		}
	}
}

// parse reads the files as they count on Linux, the system most servers in Go are written for. Nothing decides here
// what runs on: a file for another system is named as not read.
func (t *tree) parse() {
	system := build.Default
	system.GOOS, system.GOARCH, system.CgoEnabled = "linux", "amd64", true
	system.OpenFile = func(name string) (io.ReadCloser, error) { return io.NopCloser(strings.NewReader(t.texts[name])), nil }
	for _, name := range sortedKeys(t.texts) {
		if !strings.HasSuffix(name, ".go") {
			continue
		}
		if matches, err := system.MatchFile(path.Dir(name), path.Base(name)); err == nil && !matches {
			t.skipped = append(t.skipped, name)
			continue
		}
		file, err := parser.ParseFile(t.fset, name, t.texts[name], parser.ParseComments|parser.SkipObjectResolution)
		if err != nil {
			t.broken[name] = true
		}
		if file == nil || file.Name == nil {
			continue
		}
		// A folder holds one package as a rule; the files of a second one (`package main` beside a library) stay apart.
		at := t.importPath(path.Dir(name))
		if own := t.byPath[at]; own != nil && own.files[0].Name.Name != file.Name.Name {
			at += " " + file.Name.Name
		}
		if t.byPath[at] == nil {
			t.byPath[at] = &sourcePackage{}
		}
		t.byPath[at].files = append(t.byPath[at].files, file)
	}
}

func (t *tree) check() {
	for _, name := range sortedKeys(t.byPath) {
		_, _ = t.Import(name) // who cannot be checked has no types, and its uses stay unknown
	}
}

// Import answers go/types. A package of somebody else is not there: its types stay unknown.
func (t *tree) Import(name string) (*types.Package, error) {
	if name == "unsafe" {
		return types.Unsafe, nil
	}
	own := t.byPath[name]
	if own == nil {
		return t.library.load(name, t.fset, t)
	}
	if own.types == nil && !own.isBusy {
		own.isBusy = true
		t.checkOne(name, own)
		own.isBusy = false
	}
	if own.types == nil {
		return nil, errors.New("no types: " + name)
	}
	return own.types, nil
}

// checkOne keeps a package the checker itself breaks on from ending the whole reading: its files are named as broken.
func (t *tree) checkOne(name string, own *sourcePackage) {
	defer func() {
		if recover() != nil {
			for _, file := range own.files {
				t.broken[t.fset.Position(file.Package).Filename] = true
			}
		}
	}()
	conf := types.Config{Importer: t, Error: func(error) {}, FakeImportC: true, Sizes: types.SizesFor("gc", "amd64")}
	own.types, _ = conf.Check(name, t.fset, own.files, t.info)
}

func sortedKeys[V any](all map[string]V) []string {
	keys := make([]string, 0, len(all))
	for key := range all {
		keys = append(keys, key)
	}
	slices.Sort(keys)
	return keys
}
