package main

import (
	"go/types"
	"slices"
)

// findStandIns finds who can answer for an interface: in Go every type that has its methods, without naming it. A type
// or an interface with type parameters is left out, since what it fits is only known where it is used.
func (n *names) findStandIns() {
	for _, asked := range n.interfaces {
		methods, _ := asked.Type().Underlying().(*types.Interface)
		if isGeneric(asked) || methods.NumMethods() == 0 {
			continue
		}
		for _, class := range n.classes {
			if pointer := types.NewPointer(class.Type()); !isGeneric(class) && types.Implements(pointer, methods) {
				n.putBehind(pointer, methods)
			}
		}
	}
}

func isGeneric(o *types.TypeName) bool {
	named, ok := o.Type().(*types.Named)
	return !ok || named.TypeParams().Len() > 0
}

func (n *names) putBehind(pointer *types.Pointer, methods *types.Interface) {
	for asked := range methods.Methods() {
		found, _, _ := types.LookupFieldOrMethod(pointer, true, asked.Pkg(), asked.Name())
		answers, ok := found.(*types.Func)
		if !ok {
			continue
		}
		answers = answers.Origin()
		if _, isOurs := n.find(answers); isOurs && answers != asked && !slices.Contains(n.behind[asked], answers) {
			n.behind[asked] = append(n.behind[asked], answers)
		}
	}
}
