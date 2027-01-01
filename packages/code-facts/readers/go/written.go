package main

import (
	"go/ast"
	"go/types"
	"slices"
	"strings"
)

// The types of packages nobody read are all the same to the checker: unknown. What tells them apart is their text.

// isKnown says whether nothing in a type is unknown. A type with a name of its own is known by that.
func isKnown(t types.Type) bool {
	switch t := types.Unalias(t).(type) {
	case *types.Basic:
		return t.Kind() != types.Invalid
	case *types.Named:
		for one := range t.TypeArgs().Types() {
			if !isKnown(one) {
				return false
			}
		}
	case *types.Pointer:
		return isKnown(t.Elem())
	case *types.Slice:
		return isKnown(t.Elem())
	case *types.Array:
		return isKnown(t.Elem())
	case *types.Chan:
		return isKnown(t.Elem())
	case *types.Map:
		return isKnown(t.Key()) && isKnown(t.Elem())
	case *types.Signature:
		return areKnown(t)
	case *types.Struct:
		for field := range t.Fields() {
			if !isKnown(field.Type()) {
				return false
			}
		}
	}
	return true
}

func areKnown(f *types.Signature) bool {
	for _, all := range []*types.Tuple{f.Params(), f.Results()} {
		for one := range all.Variables() {
			if !isKnown(one.Type()) {
				return false
			}
		}
	}
	return true
}

// typesIn has the written type of each name: `a, b int` is two.
func typesIn(fields *ast.FieldList) []ast.Expr {
	all := []ast.Expr{}
	if fields != nil {
		for _, field := range fields.List {
			for range max(1, len(field.Names)) {
				all = append(all, field.Type)
			}
		}
	}
	return all
}

// textOf is a type as the facts show it, and as it is written where it is not known.
func textOf(t types.Type, written []ast.Expr, at int, short types.Qualifier) string {
	if isKnown(t) || at >= len(written) {
		return types.TypeString(t, short)
	}
	return types.ExprString(written[at])
}

// isSameText compares two methods whose types are not all known. The name of a package counts by what it imports.
func (n *names) isSameText(one, other *types.Func) bool {
	a, b := n.written[one], n.written[other]
	return a != nil && b != nil && slices.Equal(n.fullTexts(a), n.fullTexts(b))
}

func (n *names) fullTexts(f *ast.FuncType) []string {
	texts := []string{}
	for _, one := range slices.Concat(typesIn(f.Params), typesIn(f.Results)) {
		texts = append(texts, n.fullText(one))
	}
	return texts
}

func (n *names) fullText(e ast.Expr) string {
	if found, ok := n.tree.info.Types[e]; ok && found.Type != nil && isKnown(found.Type) {
		return types.TypeString(found.Type, nil)
	}
	switch e := e.(type) {
	case *ast.ParenExpr:
		return n.fullText(e.X)
	case *ast.SelectorExpr:
		if in, ok := e.X.(*ast.Ident); ok {
			if name, ok := n.tree.info.Uses[in].(*types.PkgName); ok {
				return name.Imported().Path() + "." + e.Sel.Name
			}
		}
	case *ast.StarExpr:
		return "*" + n.fullText(e.X)
	case *ast.Ellipsis:
		return "..." + n.fullText(e.Elt)
	case *ast.ArrayType:
		if e.Len == nil {
			return "[]" + n.fullText(e.Elt)
		}
		return "[" + types.ExprString(e.Len) + "]" + n.fullText(e.Elt)
	case *ast.MapType:
		return "map[" + n.fullText(e.Key) + "]" + n.fullText(e.Value)
	case *ast.ChanType:
		return "chan " + n.fullText(e.Value)
	case *ast.FuncType:
		return "func(" + strings.Join(n.fullTexts(e), ", ") + ")"
	}
	return types.ExprString(e)
}
