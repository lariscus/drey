package main

import (
	"go/ast"
	"go/types"
	"strings"
)

// declare finds the names of the tree. A method lies apart from its type in Go, often in another file, so the types
// come first.
func declare(t *tree) *names {
	n := &names{tree: t, out: newAnswer(), of: map[types.Object]member{}, methods: map[string]bool{}, behind: map[*types.Func][]*types.Func{}, open: map[*types.Func]bool{}, written: map[*types.Func]*ast.FuncType{}}
	n.out.Skipped = t.skipped
	n.out.Broken = sortedKeys(t.broken)
	n.eachDeclaration(func(file string, in *types.Package, d ast.Decl) {
		switch d := d.(type) {
		case *ast.GenDecl:
			n.declareGroup(file, in, d)
		case *ast.FuncDecl:
			if d.Recv == nil && d.Name.Name != "init" && d.Name.Name != "_" {
				n.declareFunction(file, in, d)
			}
		}
	})
	n.eachDeclaration(func(file string, in *types.Package, d ast.Decl) {
		if method, ok := d.(*ast.FuncDecl); ok && method.Recv != nil {
			n.declareMethod(file, in, method)
		}
	})
	return n
}

func (n *names) declareGroup(file string, in *types.Package, d *ast.GenDecl) {
	for _, spec := range d.Specs {
		switch spec := spec.(type) {
		case *ast.TypeSpec:
			n.declareType(file, in, d, spec)
		case *ast.ValueSpec:
			for _, name := range spec.Names {
				if name.Name != "_" {
					n.add(file, name, &declaration{Kind: "const", Members: map[string]string{"()": "const"}}, &declarationPlace{Line: n.lineOf(spec), Lines: n.linesOf(spec), Says: says(spec.Doc)})
				}
			}
		}
	}
}

func (n *names) declareFunction(file string, in *types.Package, d *ast.FuncDecl) {
	n.add(file, d.Name, &declaration{Kind: "function", Members: map[string]string{"()": shapeOf(n.tree.info.Defs[d.Name], in, d.Type)}}, &declarationPlace{Line: n.lineOf(d), Lines: n.linesOf(d), Says: says(d.Doc)})
}

// add declares a name that is its own member: a function or a value.
func (n *names) add(file string, name *ast.Ident, what *declaration, where *declarationPlace) {
	key := file + "::" + name.Name
	n.out.Declarations[key], n.out.Places[key] = what, where
	if o := n.tree.info.Defs[name]; o != nil {
		n.of[o] = member{key, "()"}
	}
}

func (n *names) declareType(file string, in *types.Package, d *ast.GenDecl, spec *ast.TypeSpec) {
	o, _ := n.tree.info.Defs[spec.Name].(*types.TypeName)
	if o == nil || spec.Name.Name == "_" {
		return
	}
	key := file + "::" + spec.Name.Name
	what := &declaration{Kind: "type", Members: map[string]string{}}
	where := &declarationPlace{Line: n.lineOf(spec), Lines: n.linesOf(spec), Says: says(spec.Doc, d.Doc), Members: map[string]*memberPlace{}}
	n.out.Declarations[key], n.out.Places[key], n.of[o] = what, where, member{key, ""}
	named, _ := o.Type().(*types.Named) // nil for `type A = B`, which is B
	if named != nil && named.NumMethods() > 0 {
		what.Kind = "class"
	}
	holdsFunctions := n.declareWritten(key, in, spec.Type)
	if named == nil {
		return
	}
	switch named.Underlying().(type) {
	case *types.Interface:
		what.Kind = "interface"
		n.interfaces = append(n.interfaces, o)
		return
	case *types.Struct:
		what.IsData = !holdsFunctions && what.Kind == "type"
	}
	n.classes = append(n.classes, o)
}

// declareWritten takes the members a type writes itself. Those of a type it only names (`type A = B`, `type A B`) belong
// to that one.
func (n *names) declareWritten(key string, in *types.Package, written ast.Expr) (holdsFunctions bool) {
	members := n.out.Declarations[key].Members
	switch literal := ast.Unparen(written).(type) {
	case *ast.InterfaceType:
		n.declareAsked(key, in, literal)
	case *ast.StructType:
		return n.declareFields(key, in, literal)
	default:
		members["="] = textOf(n.tree.info.TypeOf(written), []ast.Expr{written}, 0, types.RelativeTo(in))
	}
	return false
}

func (n *names) declareAsked(key string, in *types.Package, asked *ast.InterfaceType) {
	for _, field := range asked.Methods.List {
		written, isMethod := field.Type.(*ast.FuncType)
		if !isMethod || len(field.Names) != 1 {
			continue
		}
		method, _ := n.tree.info.Defs[field.Names[0]].(*types.Func)
		if method == nil {
			continue
		}
		n.out.Declarations[key].Members[method.Name()] = shapeOf(method, in, written)
		n.out.Places[key].Members[method.Name()] = &memberPlace{Line: n.lineOf(field), Lines: 1, Does: "method"}
		n.of[method] = member{key, method.Name()}
		n.written[method] = written
		n.methods[method.Name()] = true
	}
}

func (n *names) declareFields(key string, in *types.Package, holds *ast.StructType) (holdsFunctions bool) {
	for _, field := range holds.Fields.List {
		names := field.Names
		if len(names) == 0 {
			names = []*ast.Ident{nameIn(unpointed(field.Type))}
		}
		for _, name := range names {
			if name == nil {
				continue
			}
			t := n.tree.info.TypeOf(field.Type)
			if t == nil {
				t = types.Typ[types.Invalid]
			}
			n.out.Declarations[key].Members[name.Name] = textOf(t, []ast.Expr{field.Type}, 0, types.RelativeTo(in))
			n.out.Places[key].Members[name.Name] = &memberPlace{Line: n.lineOf(name), Lines: 1}
			if _, isFunction := t.Underlying().(*types.Signature); isFunction {
				holdsFunctions = true
			}
			if o := n.tree.info.Defs[name]; o != nil {
				n.of[o] = member{key, name.Name}
			}
		}
	}
	return holdsFunctions
}

func unpointed(e ast.Expr) ast.Expr {
	if pointer, ok := e.(*ast.StarExpr); ok {
		return pointer.X
	}
	return e
}

func (n *names) declareMethod(file string, in *types.Package, d *ast.FuncDecl) {
	method, _ := n.tree.info.Defs[d.Name].(*types.Func)
	owner := n.ownerOf(method)
	if owner == "" {
		return
	}
	where := &memberPlace{Line: n.lineOf(d.Name), Lines: n.linesOf(d), Does: "method", Says: says(d.Doc), Calls: map[string]int{}}
	if !strings.HasPrefix(owner, file+"::") {
		where.File = file
	}
	n.out.Places[owner].Members[method.Name()] = where
	n.out.Declarations[owner].Members[method.Name()] = shapeOf(method, in, d.Type)
	n.written[method] = d.Type
	n.of[method] = member{owner, method.Name()}
	n.methods[method.Name()] = true
}

// ownerOf is the key of the type a method belongs to; "" = it is not known.
func (n *names) ownerOf(method *types.Func) string {
	if method == nil || method.Signature().Recv() == nil {
		return ""
	}
	owner := types.Unalias(method.Signature().Recv().Type())
	if pointer, ok := owner.(*types.Pointer); ok {
		owner = types.Unalias(pointer.Elem())
	}
	if named, ok := owner.(*types.Named); ok {
		found, _ := n.find(named.Origin().Obj())
		return found.key
	}
	return ""
}
