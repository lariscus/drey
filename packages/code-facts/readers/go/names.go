package main

import (
	"go/ast"
	"go/doc"
	"go/token"
	"go/types"
	"strings"
)

// member is a name of the answer: `<file>::<name>`, and the member of it.
type member struct{ key, name string }

// names holds what the tree declares, and finds the name of an object of the type checker.
type names struct {
	tree *tree
	out  *answer
	of   map[types.Object]member
	// methods that somebody could mean with a call nobody can follow.
	methods    map[string]bool
	interfaces []*types.TypeName
	classes    []*types.TypeName
	// behind has the methods that can answer for one of an interface.
	behind map[*types.Func][]*types.Func
}

func (n *names) at(p token.Pos) (string, int) {
	found := n.tree.fset.Position(p)
	return found.Filename, found.Line
}

func (n *names) lineOf(node ast.Node) int {
	_, line := n.at(node.Pos())
	return line
}

func (n *names) linesOf(node ast.Node) int {
	_, last := n.at(node.End())
	return last - n.lineOf(node) + 1
}

// find asks for no object that is nil. Without this the program ended under WebAssembly in the lookup, not as a native
// program; a small program with such a lookup runs, so the cause is open.
func (n *names) find(o types.Object) (member, bool) {
	if o == nil {
		return member{}, false
	}
	found, ok := n.of[o]
	return found, ok
}

// eachDeclaration visits the packages by name and their files in order, so that the same commit gives the same answer.
func (n *names) eachDeclaration(visit func(file string, in *types.Package, d ast.Decl)) {
	for _, name := range sortedKeys(n.tree.byPath) {
		own := n.tree.byPath[name]
		if own.types == nil {
			continue
		}
		for _, file := range own.files {
			at, _ := n.at(file.Package)
			for _, d := range file.Decls {
				visit(at, own.types, d)
			}
		}
	}
}

func splitKey(key string) (file, name string) {
	at := strings.LastIndex(key, "::")
	return key[:at], key[at+2:]
}

// says is the first sentence of the first comment that has one.
func says(comments ...*ast.CommentGroup) string {
	for _, comment := range comments {
		if comment != nil {
			if sentence := new(doc.Package).Synopsis(comment.Text()); sentence != "" {
				return sentence
			}
		}
	}
	return ""
}

// shapeOf writes a function as the facts do: `(name: string): error`, more than one result in brackets.
func shapeOf(o types.Object, in *types.Package) string {
	if o == nil {
		return ""
	}
	signature, ok := o.Type().(*types.Signature)
	if !ok {
		return ""
	}
	short := types.RelativeTo(in)
	takes := []string{}
	for i := range signature.Params().Len() {
		v := signature.Params().At(i)
		name := v.Name()
		if name == "" {
			name = "_"
		}
		takes = append(takes, name+": "+types.TypeString(v.Type(), short))
	}
	gives := []string{}
	for i := range signature.Results().Len() {
		gives = append(gives, types.TypeString(signature.Results().At(i).Type(), short))
	}
	result := strings.Join(gives, ", ")
	switch len(gives) {
	case 0:
		result = "void"
	case 1:
	default:
		result = "[" + result + "]"
	}
	return "(" + strings.Join(takes, ", ") + "): " + result
}
