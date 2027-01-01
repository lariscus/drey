package main

import (
	"archive/zip"
	"bytes"
	_ "embed"
	"errors"
	"go/ast"
	"go/parser"
	"go/token"
	"go/types"
	"io"
	"path"
)

// libraryRoot is where its files are said to lie.
const libraryRoot = "/std/"

// The standard library without bodies and comments, made by `stdgen`.
//
//go:embed std.zip
var stdZip []byte

// library answers for the packages of the standard library.
type library struct {
	parts map[string][]*zip.File
	done  map[string]*types.Package
}

func newLibrary() *library {
	l := &library{parts: map[string][]*zip.File{}, done: map[string]*types.Package{}}
	archive, err := zip.NewReader(bytes.NewReader(stdZip), int64(len(stdZip)))
	if err != nil {
		panic(err)
	}
	for _, f := range archive.File {
		l.parts[path.Dir(f.Name)] = append(l.parts[path.Dir(f.Name)], f)
	}
	return l
}

func (l *library) load(name string, fset *token.FileSet, importer types.Importer) (*types.Package, error) {
	if done := l.done[name]; done != nil {
		return done, nil
	}
	if l.parts[name] == nil {
		return nil, errors.New("not read: " + name)
	}
	files := []*ast.File{}
	for _, part := range l.parts[name] {
		f, err := parsePart(part, fset)
		if err != nil {
			return nil, err
		}
		files = append(files, f)
	}
	conf := types.Config{Importer: importer, Error: func(error) {}, IgnoreFuncBodies: true, FakeImportC: true, Sizes: types.SizesFor("gc", "amd64")}
	done, _ := conf.Check(name, fset, files, nil)
	l.done[name] = done
	return done, nil
}

func parsePart(part *zip.File, fset *token.FileSet) (*ast.File, error) {
	reader, err := part.Open()
	if err != nil {
		return nil, err
	}
	defer reader.Close()
	text, err := io.ReadAll(reader)
	if err != nil {
		return nil, err
	}
	return parser.ParseFile(fset, libraryRoot+part.Name, text, parser.SkipObjectResolution)
}
