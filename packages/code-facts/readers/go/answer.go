package main

// The types of this file are the part of `facts.ts` a reader answers.

// declaration is an exported name; in Go a name of the package counts, since every file of the package can use it.
type declaration struct {
	Kind    string            `json:"kind"`
	Members map[string]string `json:"members"`
	IsData  bool              `json:"isData,omitempty"`
}

// place is a line of the code and the name it stands in.
type place struct {
	File   string  `json:"file"`
	Line   int     `json:"line"`
	Name   *string `json:"name"`
	Member *string `json:"member"`
	Inside string  `json:"inside,omitempty"`
	Home   string  `json:"home,omitempty"`
}

type use struct {
	place
	How     string `json:"how"`
	Through string `json:"through,omitempty"`
	OneOf   int    `json:"oneOf,omitempty"`
}

type memberPlace struct {
	File  string         `json:"file,omitempty"`
	Line  int            `json:"line"`
	Lines int            `json:"lines"`
	Does  string         `json:"does,omitempty"`
	Says  string         `json:"says,omitempty"`
	Calls map[string]int `json:"calls,omitempty"`
}

type declarationPlace struct {
	Line    int                     `json:"line"`
	Lines   int                     `json:"lines"`
	Says    string                  `json:"says,omitempty"`
	Members map[string]*memberPlace `json:"members,omitempty"`
}

type edge struct {
	Runtime int      `json:"runtime"`
	Types   int      `json:"types"`
	Names   []string `json:"names"`
}

type importGap struct {
	File string `json:"file"`
	Name string `json:"name"`
	To   string `json:"to"`
}

// answer is what the program writes: see `Answer` in `foreign-readers.ts`.
type answer struct {
	Declarations map[string]*declaration      `json:"declarations"`
	Places       map[string]*declarationPlace `json:"places"`
	Users        map[string][]string          `json:"users"`
	Edges        map[string]*edge             `json:"edges"`
	Calls        map[string]map[string][]*use `json:"calls"`
	// Broken files have mistakes, Skipped ones are for another system than the one that is read.
	Broken  []string           `json:"broken"`
	Skipped []string           `json:"skipped"`
	Lost    []importGap        `json:"lost"`
	Unsure  map[string][]place `json:"unsure"`
}

func newAnswer() *answer {
	return &answer{Declarations: map[string]*declaration{}, Places: map[string]*declarationPlace{}, Users: map[string][]string{}, Edges: map[string]*edge{},
		Calls: map[string]map[string][]*use{}, Broken: []string{}, Skipped: []string{}, Lost: []importGap{}, Unsure: map[string][]place{}}
}
