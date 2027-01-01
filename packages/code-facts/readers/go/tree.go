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
	"slices"
	"strings"
)

// sourcePackage is a package of the commit.
type sourcePackage struct {
	// folder and name find it: two modules can have the same path, and a folder can hold `package main` beside a library.
	folder, name string
	files        []*ast.File
	types        *types.Package
	// isBusy while it is checked: who asks for it then stands in a ring of imports.
	isBusy bool
}

// tree holds the packages of one commit, checked against each other and the standard library.
type tree struct {
	fset  *token.FileSet
	texts map[string]string
	// packages by their folder, those of one folder by their name.
	packages map[string]map[string]*sourcePackage
	library  *library
	info     *types.Info
	broken   map[string]bool
	// skipped files are for another system.
	skipped []string
	modules modules
}

func newTree(texts map[string]string) *tree {
	t := &tree{
		fset: token.NewFileSet(), texts: texts, packages: map[string]map[string]*sourcePackage{}, library: newLibrary(), broken: map[string]bool{}, skipped: []string{}, modules: modulesIn(texts),
		info: &types.Info{Uses: map[*ast.Ident]types.Object{}, Defs: map[*ast.Ident]types.Object{}, Types: map[ast.Expr]types.TypeAndValue{}},
	}
	t.parse()
	return t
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
		if file == nil || file.Name == nil || file.Name.Name == "" || file.Name.Name == "_" {
			continue // without a package there is nothing it could say, and it is named as broken
		}
		t.put(path.Dir(name), file)
	}
}

func (t *tree) put(folder string, file *ast.File) {
	if t.packages[folder] == nil {
		t.packages[folder] = map[string]*sourcePackage{}
	}
	own := t.packages[folder][file.Name.Name]
	if own == nil {
		own = &sourcePackage{folder: folder, name: file.Name.Name}
		t.packages[folder][file.Name.Name] = own
	}
	own.files = append(own.files, file)
}

// all packages, in an order that is the same for the same commit.
func (t *tree) all() []*sourcePackage {
	found := []*sourcePackage{}
	for _, folder := range sortedKeys(t.packages) {
		for _, name := range sortedKeys(t.packages[folder]) {
			found = append(found, t.packages[folder][name])
		}
	}
	return found
}

// importable is the package an import of the folder means: the largest that is no program.
func (t *tree) importable(folder string) *sourcePackage {
	var best *sourcePackage
	for _, name := range sortedKeys(t.packages[folder]) {
		one := t.packages[folder][name]
		if best == nil || best.name == "main" || (name != "main" && len(one.files) > len(best.files)) {
			best = one
		}
	}
	return best
}

func (t *tree) check() {
	for _, own := range t.all() {
		_, _ = t.typesOf(own) // who cannot be checked has no types, and its uses stay unknown
	}
}

// Import answers go/types. A package of somebody else is not there: its types stay unknown.
func (t *tree) Import(name string) (*types.Package, error) { return t.ImportFrom(name, "", 0) }

// ImportFrom knows who asks: the same path can mean another folder in another module.
func (t *tree) ImportFrom(name, from string, _ types.ImportMode) (*types.Package, error) {
	if name == "unsafe" {
		return types.Unsafe, nil
	}
	if !strings.HasPrefix(from, libraryRoot) {
		if folder, isOurs := t.modules.folderOf(name, from); isOurs {
			if own := t.importable(folder); own != nil {
				return t.typesOf(own)
			}
		}
	}
	return t.library.load(name, t.fset, t)
}

func (t *tree) typesOf(own *sourcePackage) (*types.Package, error) {
	if own.types == nil && !own.isBusy {
		own.isBusy = true
		t.checkOne(own)
		own.isBusy = false
	}
	if own.types == nil {
		return nil, errors.New("no types: " + own.folder)
	}
	return own.types, nil
}

// checkOne keeps a package the checker itself breaks on from ending the whole reading: its files are named as broken.
func (t *tree) checkOne(own *sourcePackage) {
	defer func() {
		if recover() != nil {
			for _, file := range own.files {
				t.broken[t.fset.Position(file.Package).Filename] = true
			}
		}
	}()
	conf := types.Config{Importer: t, Error: func(error) {}, FakeImportC: true, Sizes: types.SizesFor("gc", "amd64")}
	own.types, _ = conf.Check(t.modules.importPath(own.folder), t.fset, own.files, t.info)
}

func sortedKeys[V any](all map[string]V) []string {
	keys := make([]string, 0, len(all))
	for key := range all {
		keys = append(keys, key)
	}
	slices.Sort(keys)
	return keys
}
