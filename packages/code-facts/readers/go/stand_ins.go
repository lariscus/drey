package main

import (
	"go/types"
	"slices"
)

// findStandIns finds who can answer for an interface: in Go every type that has its methods, without naming it. What a type
// or an interface with type parameters fits is only known where it is used: a call of such an interface is unsure.
func (n *names) findStandIns() {
	for _, asked := range n.interfaces {
		methods, _ := asked.Type().Underlying().(*types.Interface)
		if methods == nil || methods.NumMethods() == 0 {
			continue
		}
		for _, class := range n.classes {
			pointer := types.NewPointer(class.Type())
			switch {
			case isGeneric(asked) || isGeneric(class):
				if n.hasNames(pointer, methods) {
					n.leaveOpen(methods)
				}
			case types.Implements(pointer, methods) && n.fits(pointer, methods):
				n.putBehind(pointer, methods)
			}
		}
	}
}

func isGeneric(o *types.TypeName) bool {
	named, ok := o.Type().(*types.Named)
	return !ok || named.TypeParams().Len() > 0
}

// answerOf is the method of a type that answers for one of an interface.
func answerOf(pointer *types.Pointer, asked *types.Func) *types.Func {
	found, _, _ := types.LookupFieldOrMethod(pointer, true, asked.Pkg(), asked.Name())
	answers, _ := found.(*types.Func)
	if answers == nil {
		return nil
	}
	return answers.Origin()
}

func (n *names) hasNames(pointer *types.Pointer, methods *types.Interface) bool {
	for asked := range methods.Methods() {
		if answerOf(pointer, asked) == nil {
			return false
		}
	}
	return true
}

func (n *names) leaveOpen(methods *types.Interface) {
	for asked := range methods.Methods() {
		n.open[asked.Origin()] = true
	}
}

// fits looks at the text of the methods where the checker took two unknown types for the same.
func (n *names) fits(pointer *types.Pointer, methods *types.Interface) bool {
	for asked := range methods.Methods() {
		if answers := answerOf(pointer, asked); answers != nil && answers != asked && !areKnown(asked.Signature()) && !n.isSameText(asked, answers) {
			return false
		}
	}
	return true
}

func (n *names) putBehind(pointer *types.Pointer, methods *types.Interface) {
	for asked := range methods.Methods() {
		answers := answerOf(pointer, asked)
		if answers == nil {
			continue
		}
		if _, isOurs := n.find(answers); isOurs && answers != asked && !slices.Contains(n.behind[asked], answers) {
			n.behind[asked] = append(n.behind[asked], answers)
		}
	}
}
