package main

import (
	"path"
	"regexp"
	"strings"
)

// module is what a go.mod says: its own path, and the folders of the tree it takes for the paths of others.
type module struct {
	path     string
	replaces map[string]string
}

// modules by the folder of their go.mod.
type modules map[string]module

var (
	moduleLine  = regexp.MustCompile(`(?m)^module\s+"?([^\s"]+)`)
	replaceLine = regexp.MustCompile(`(?m)^\s*(?:replace\s+)?"?([^\s"(]+)"?(?:\s+v\S+)?\s+=>\s+"?(\.\.?/[^\s"]*|\.\.?)"?`)
)

func modulesIn(texts map[string]string) modules {
	found := modules{}
	for name, text := range texts {
		if path.Base(name) != "go.mod" {
			continue
		}
		own := moduleLine.FindStringSubmatch(text)
		if own == nil {
			continue
		}
		one := module{path: own[1], replaces: map[string]string{}}
		for _, line := range replaceLine.FindAllStringSubmatch(text, -1) {
			one.replaces[line[1]] = path.Join(path.Dir(name), line[2])
		}
		found[path.Dir(name)] = one
	}
	return found
}

// nearest is the folder of the module a folder belongs to.
func (m modules) nearest(folder string) (string, bool) {
	for at := folder; ; at = path.Dir(at) {
		if _, ok := m[at]; ok {
			return at, true
		}
		if at == "." || at == "/" {
			return "", false
		}
	}
}

// importPath is the name others import a folder by: the one of the nearest module, then the way down.
func (m modules) importPath(folder string) string {
	at, ok := m.nearest(folder)
	if !ok {
		return "_/" + folder
	}
	return path.Join(m[at].path, strings.TrimPrefix(folder, strings.TrimSuffix(at, ".")))
}

// folderOf is where an import leads that is written in the folder `from`: into the same module, where that one's go.mod
// sends it, or into another module of the tree. False = the path belongs to none of them.
func (m modules) folderOf(name, from string) (string, bool) {
	if at, ok := m.nearest(from); ok {
		if rest, isBelow := below(m[at].path, name); isBelow {
			if to := path.Join(at, rest); m.isIn(to, at) {
				return to, true
			}
		}
		for _, replaced := range sortedKeys(m[at].replaces) {
			if rest, isBelow := below(replaced, name); isBelow {
				return path.Join(m[at].replaces[replaced], rest), true
			}
		}
	}
	best, length, isFound := "", -1, false
	for _, at := range sortedKeys(m) {
		if rest, isBelow := below(m[at].path, name); isBelow && len(m[at].path) > length {
			best, length, isFound = path.Join(at, rest), len(m[at].path), true
		}
	}
	return best, isFound
}

func (m modules) isIn(folder, module string) bool {
	at, ok := m.nearest(folder)
	return ok && at == module
}

// below is the way from a path to one that lies in it.
func below(whole, name string) (string, bool) {
	if name == whole {
		return "", true
	}
	return strings.CutPrefix(name, whole+"/")
}
