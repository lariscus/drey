package main

import (
	"go/ast"
	"go/types"
	"path"
	"slices"
	"strings"
)

// namesOfEdge is how many names an edge says; the facts ask for a few.
const namesOfEdge = 6

// within is the declaration the code that is read stands in. `home` is the file of the name where that is another one.
type within struct {
	file, home string
	name       *string
	member     *string
	inside     string
}

// uses reads who uses and calls what.
type uses struct {
	*names
	users map[string]map[string]bool
}

func readUses(n *names) {
	u := &uses{names: n, users: map[string]map[string]bool{}}
	u.eachDeclaration(func(file string, _ *types.Package, d ast.Decl) {
		switch d := d.(type) {
		case *ast.FuncDecl:
			u.walk(d, u.withinFunction(file, d))
		case *ast.GenDecl:
			for _, spec := range d.Specs {
				u.readSpec(file, spec)
			}
		}
	})
	for key, files := range u.users {
		u.out.Users[key] = sortedKeys(files)
	}
}

func (u *uses) withinFunction(file string, d *ast.FuncDecl) within {
	found, ok := u.find(u.tree.info.Defs[d.Name])
	if !ok {
		return within{file: file, inside: d.Name.Name}
	}
	home, name := splitKey(found.key)
	if home == file {
		home = ""
	}
	return within{file: file, home: home, name: &name, member: &found.name}
}

func (u *uses) readSpec(file string, spec ast.Spec) {
	w := within{file: file}
	switch spec := spec.(type) {
	case *ast.ImportSpec:
		u.readImport(file, spec)
		return
	case *ast.TypeSpec:
		w.name = &spec.Name.Name
	case *ast.ValueSpec:
		if spec.Names[0].Name != "_" {
			w.name = &spec.Names[0].Name
		}
	}
	u.walk(spec, w)
}

// readImport names an import of the tree's own modules that leads to no package that was read.
func (u *uses) readImport(file string, spec *ast.ImportSpec) {
	name := strings.Trim(spec.Path.Value, "\"`")
	if u.tree.byPath[name] != nil {
		return
	}
	for _, folder := range sortedKeys(u.tree.modules) {
		if module := u.tree.modules[folder]; name == module || strings.HasPrefix(name, module+"/") {
			u.out.Lost = append(u.out.Lost, importGap{file, name, path.Join(folder, strings.TrimPrefix(name, module))})
			return
		}
	}
}

func (u *uses) walk(root ast.Node, w within) {
	called := map[*ast.Ident]bool{}
	ast.Inspect(root, func(node ast.Node) bool {
		switch node := node.(type) {
		case *ast.CallExpr:
			if name := nameIn(node.Fun); name != nil {
				called[name] = true
				u.readCall(name, node, w)
			} else if u.isValueCalled(node.Fun) {
				u.unsure("*", node, w)
			}
		case *ast.CompositeLit:
			u.readMade(node, w)
		case *ast.Ident:
			u.readName(node, called[node], w)
		}
		return true
	})
}

// isValueCalled says whether a function is called that no name leads to, such as the result of another call.
func (u *uses) isValueCalled(called ast.Expr) bool {
	_, isWrittenHere := ast.Unparen(called).(*ast.FuncLit)
	found, ok := u.tree.info.Types[called]
	return ok && found.IsValue() && !isWrittenHere
}

func (u *uses) readMade(made *ast.CompositeLit, w within) {
	name := nameIn(made.Type)
	if name == nil {
		return
	}
	if found, ok := u.find(originOf(u.tree.info.Uses[name])); ok && found.name == "" && u.out.Declarations[found.key].Kind == "class" {
		u.add(member{found.key, "constructor()"}, &use{place: u.placeOf(name, w), How: "call"})
	}
}

func (u *uses) readName(name *ast.Ident, isCalled bool, w within) {
	o := originOf(u.tree.info.Uses[name])
	found, ok := u.find(o)
	if !ok {
		return
	}
	u.connect(found, w.file)
	if function, ok := o.(*types.Func); ok && !isCalled {
		u.count(function, "named", name, w)
	}
}

func (u *uses) readCall(name *ast.Ident, call *ast.CallExpr, w within) {
	switch o := originOf(u.tree.info.Uses[name]).(type) {
	case nil:
		if _, hasOwner := ast.Unparen(call.Fun).(*ast.SelectorExpr); hasOwner && u.methods[name.Name] {
			u.unsure(name.Name, name, w)
		}
	case *types.Func:
		if _, isOurs := u.find(o); isOurs {
			u.count(o, "call", name, w)
		} else if owner := o.Signature().Recv(); owner != nil && types.IsInterface(owner.Type()) && u.methods[o.Name()] {
			u.unsure(o.Name(), name, w) // an interface of somebody else: a type of the tree can stand behind it
		}
	case *types.Var:
		u.unsure("*", name, w)
	}
}

// count writes a call down for the method itself and for everybody who can answer for it.
func (u *uses) count(function *types.Func, how string, at *ast.Ident, w within) {
	to, behind := u.of[function], u.behind[function]
	many := 0
	if len(behind) > 1 {
		many = len(behind)
	}
	u.add(to, &use{place: u.placeOf(at, w), How: how, OneOf: many})
	for _, one := range behind {
		u.add(u.of[one], &use{place: u.placeOf(at, w), How: how, Through: to.key, OneOf: many})
	}
	if how == "call" {
		u.countInside(to, at, w)
	}
}

// countInside notes a call from one method of a type to another one of it, by its first line.
func (u *uses) countInside(to member, at *ast.Ident, w within) {
	if w.name == nil || w.member == nil || *w.member == to.name {
		return
	}
	home := w.home
	if home == "" {
		home = w.file
	}
	if home+"::"+*w.name != to.key {
		return
	}
	if from := u.out.Places[to.key].Members[*w.member]; from != nil && from.Calls != nil && from.Calls[to.name] == 0 {
		from.Calls[to.name] = u.lineOf(at)
	}
}

func (u *uses) add(to member, one *use) {
	if u.out.Calls[to.key] == nil {
		u.out.Calls[to.key] = map[string][]*use{}
	}
	u.out.Calls[to.key][to.name] = append(u.out.Calls[to.key][to.name], one)
}

func (u *uses) unsure(name string, at ast.Node, w within) {
	u.out.Unsure[name] = append(u.out.Unsure[name], u.placeOf(at, w))
}

func (u *uses) placeOf(at ast.Node, w within) place {
	return place{File: w.file, Line: u.lineOf(at), Name: w.name, Member: w.member, Inside: w.inside, Home: w.home}
}

// connect notes that a file uses a name of another one. What is used through a value counts as a use in types.
func (u *uses) connect(to member, file string) {
	home, name := splitKey(to.key)
	if home == file {
		return
	}
	if u.users[to.key] == nil {
		u.users[to.key] = map[string]bool{}
	}
	u.users[to.key][file] = true
	between := u.out.Edges[file+">"+home]
	if between == nil {
		between = &edge{Names: []string{}}
		u.out.Edges[file+">"+home] = between
	}
	if to.name == "()" {
		between.Runtime++
	} else {
		between.Types++
	}
	if len(between.Names) < namesOfEdge && !slices.Contains(between.Names, name) {
		between.Names = append(between.Names, name)
	}
}

// nameIn is the name an expression ends with: `b` of `a.b[int]`.
func nameIn(e ast.Expr) *ast.Ident {
	switch e := ast.Unparen(e).(type) {
	case *ast.Ident:
		return e
	case *ast.SelectorExpr:
		return e.Sel
	case *ast.IndexExpr:
		return nameIn(e.X)
	case *ast.IndexListExpr:
		return nameIn(e.X)
	}
	return nil
}

// originOf is the method or field as it is written, where a type with parameters has one of its own for each use.
func originOf(o types.Object) types.Object {
	switch o := o.(type) {
	case *types.Func:
		return o.Origin()
	case *types.Var:
		return o.Origin()
	}
	return o
}
