package main

// codegen markup: the page's bind attributes (src/bind/README.md, «Словарь»)
// → the TypeScript the code must agree with: the view type the page reads,
// the action names and the submit names. The catalog keys of the page are
// checked here too, templates included: a key the catalog lacks fails the
// generation.

import (
	"bytes"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"regexp"
	"slices"
	"strings"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// The name rules of src/bind/name.ts.
var (
	nameRe  = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)
	eventRe = regexp.MustCompile(`^[a-z][a-z0-9]*$`)
)

// atoms: the values a field may hold, as TypeScript type names; a field read
// by several attributes takes the intersection (README, rules 6 and 7).
type atoms uint8

const (
	tString atoms = 1 << iota
	tNumber
	tBoolean
	tNull
)

const (
	textAtoms = tString | tNumber
	flagAtoms = tBoolean
	attrAtoms = tString | tNumber | tBoolean | tNull
)

func (a atoms) ts() string {
	var parts []string
	for _, x := range []struct {
		bit  atoms
		name string
	}{{tString, "string"}, {tNumber, "number"}, {tBoolean, "boolean"}, {tNull, "null"}} {
		if a&x.bit != 0 {
			parts = append(parts, x.name)
		}
	}
	return strings.Join(parts, " | ")
}

type kind uint8

const (
	kObject kind = iota
	kLeaf
	kList
)

func (k kind) String() string {
	return [...]string{"an object", "a value", "a list"}[k]
}

// node is one field of the view type: an object of fields, a value, or a
// list whose row is an object.
type node struct {
	kind     kind
	atoms    atoms
	optional bool // read only by data-attr-*: absence removes the attribute
	fields   map[string]*node
	row      *node
	where    string // the full path, for messages
}

func newObject(where string) *node {
	return &node{kind: kObject, fields: map[string]*node{}, where: where}
}

type markup struct {
	errs    []string
	missing map[string]bool
	actions map[string]bool
	submits map[string]bool
	catalog map[string]bool
}

func (m *markup) fail(format string, args ...any) {
	m.errs = append(m.errs, fmt.Sprintf(format, args...))
}

// child finds or makes the field `name` of obj as kind k.
func (m *markup) child(obj *node, name string, k kind) *node {
	where := name
	if obj.where != "" {
		where = obj.where + "." + name
	}
	n, ok := obj.fields[name]
	if !ok {
		n = &node{kind: k, where: where}
		switch k {
		case kObject:
			n.fields = map[string]*node{}
		case kLeaf:
			n.atoms, n.optional = attrAtoms, true
		}
		obj.fields[name] = n
		return n
	}
	if n.kind != k {
		m.fail("%q is read as %s and as %s", where, n.kind, k)
		return nil
	}
	return n
}

// path parses a bind path and returns the object holding its last name.
func (m *markup) path(scope *node, attr, text string) (*node, string) {
	parts := strings.Split(text, ".")
	for _, p := range parts {
		if !nameRe.MatchString(p) {
			m.fail("%s=%q is not a path: names joined by dots", attr, text)
			return nil, ""
		}
	}
	obj := scope
	for _, p := range parts[:len(parts)-1] {
		if obj = m.child(obj, p, kObject); obj == nil {
			return nil, ""
		}
	}
	return obj, parts[len(parts)-1]
}

func (m *markup) leaf(scope *node, attr, text string, a atoms, optional bool) {
	obj, last := m.path(scope, attr, text)
	if obj == nil {
		return
	}
	n := m.child(obj, last, kLeaf)
	if n == nil {
		return
	}
	n.atoms &= a
	n.optional = n.optional && optional
	if n.atoms == 0 {
		m.fail("%q is read by attributes that want different types (%s last)", n.where, attr)
	}
}

func (m *markup) key(attr, text string) {
	for _, p := range strings.Split(text, ".") {
		if !nameRe.MatchString(p) {
			m.fail("%s=%q is not a catalog key: names joined by dots", attr, text)
			return
		}
	}
	if !m.catalog[text] {
		m.missing[text] = true
	}
}

func attrOf(n *html.Node, name string) (string, bool) {
	for _, a := range n.Attr {
		if a.Key == name {
			return a.Val, true
		}
	}
	return "", false
}

func (m *markup) walk(n *html.Node, scope *node) {
	if n.Type != html.ElementNode {
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			m.walk(c, scope)
		}
		return
	}
	var list *node
	for _, a := range n.Attr {
		switch {
		case a.Key == "data-t" || strings.HasPrefix(a.Key, "data-t-") || a.Key == "data-confirm":
			m.key(a.Key, a.Val)
		case a.Key == "data-field":
			m.leaf(scope, a.Key, a.Val, textAtoms, false)
		case a.Key == "data-show" || a.Key == "data-hide" || strings.HasPrefix(a.Key, "data-class-"):
			m.leaf(scope, a.Key, a.Val, flagAtoms, false)
		case strings.HasPrefix(a.Key, "data-attr-"):
			m.leaf(scope, a.Key, a.Val, attrAtoms, true)
		case a.Key == "data-value":
			t, _ := attrOf(n, "type")
			if n.DataAtom == atom.Input && strings.EqualFold(t, "checkbox") {
				m.leaf(scope, a.Key, a.Val, flagAtoms, false)
			} else {
				m.leaf(scope, a.Key, a.Val, textAtoms, false)
			}
		case a.Key == "data-action":
			m.action(a.Val)
		case a.Key == "data-submit":
			if nameRe.MatchString(a.Val) {
				m.submits[a.Val] = true
			} else {
				m.fail("data-submit=%q is not a name", a.Val)
			}
		case a.Key == "data-list":
			obj, last := m.path(scope, a.Key, a.Val)
			if obj != nil {
				list = m.child(obj, last, kList)
			}
		}
	}
	if list == nil {
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			m.walk(c, scope)
		}
		return
	}
	var templates []*html.Node
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		if c.Type == html.ElementNode && c.DataAtom == atom.Template {
			templates = append(templates, c)
		} else {
			m.walk(c, scope)
		}
	}
	if len(templates) != 1 {
		m.fail("data-list=%q needs exactly one <template> child, has %d", list.where, len(templates))
		return
	}
	tpl := templates[0]
	key, ok := attrOf(tpl, "data-key")
	if !ok {
		m.fail("data-list=%q: its <template> needs data-key", list.where)
		return
	}
	if list.row == nil {
		list.row = newObject(list.where + "[]")
	}
	m.leaf(list.row, "data-key", key, textAtoms, false)
	for c := tpl.FirstChild; c != nil; c = c.NextSibling {
		m.walk(c, list.row)
	}
}

func (m *markup) action(text string) {
	parts := strings.Split(text, ":")
	switch {
	case len(parts) == 1 && nameRe.MatchString(parts[0]):
		m.actions[parts[0]] = true
	case len(parts) == 2 && eventRe.MatchString(parts[0]) && nameRe.MatchString(parts[1]):
		m.actions[parts[1]] = true
	default:
		m.fail("data-action=%q is not an action: \"name\" or \"event:name\"", text)
	}
}

func markupHeader(source string) string {
	return "// Code generated by codegen markup from " + source + "; DO NOT EDIT.\n" +
		"// Regenerate: go-task -d open-src/web gen\n\n"
}

// markupTypes reads the page and returns the TypeScript file: MarkupView,
// MarkupAction and MarkupSubmit. Every problem found is reported at once.
func markupTypes(src []byte, source string, catalog map[string]bool) ([]byte, error) {
	doc, err := html.Parse(bytes.NewReader(src))
	if err != nil {
		return nil, err
	}
	m := &markup{missing: map[string]bool{}, actions: map[string]bool{}, submits: map[string]bool{}, catalog: catalog}
	root := newObject("")
	m.walk(doc, root)
	if len(m.missing) > 0 {
		keys := sortedKeys(m.missing)
		m.fail("keys not in the catalog: %s", quoteJoin(keys, ", "))
	}
	if len(m.errs) > 0 {
		return nil, errors.New(strings.Join(m.errs, "\n"))
	}
	var b strings.Builder
	b.WriteString(markupHeader(source))
	b.WriteString("export type MarkupView = ")
	writeObject(&b, root, "")
	b.WriteString(";\n\n")
	b.WriteString(union("MarkupAction", sortedKeys(m.actions)))
	b.WriteString("\n")
	b.WriteString(union("MarkupSubmit", sortedKeys(m.submits)))
	return []byte(b.String()), nil
}

func writeObject(b *strings.Builder, obj *node, indent string) {
	if len(obj.fields) == 0 {
		b.WriteString("{}")
		return
	}
	b.WriteString("{\n")
	inner := indent + "  "
	for _, name := range sortedKeys(obj.fields) {
		n := obj.fields[name]
		b.WriteString(inner + "readonly " + name)
		if n.kind == kLeaf && n.optional {
			b.WriteString("?")
		}
		b.WriteString(": ")
		switch n.kind {
		case kLeaf:
			b.WriteString(n.atoms.ts())
		case kObject:
			writeObject(b, n, inner)
		case kList:
			b.WriteString("readonly ")
			writeObject(b, n.row, inner)
			b.WriteString("[]")
		}
		b.WriteString(";\n")
	}
	b.WriteString(indent + "}")
}

func quoteJoin(names []string, sep string) string {
	q := make([]string, len(names))
	for i, s := range names {
		q[i] = fmt.Sprintf("%q", s)
	}
	return strings.Join(q, sep)
}

func sortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	return keys
}

func runMarkup(args []string, stderr io.Writer) int {
	fs := flag.NewFlagSet("markup", flag.ContinueOnError)
	fs.SetOutput(stderr)
	check := fs.Bool("check", false, "compare with -out instead of writing it")
	page := fs.String("html", "", "the page")
	cat := fs.String("catalog", "", "the catalog, flat JSON")
	out := fs.String("out", "", "the generated TypeScript file")
	if err := fs.Parse(args); err != nil || *page == "" || *cat == "" || *out == "" || fs.NArg() != 0 {
		fmt.Fprintln(stderr, usageLine)
		return 2
	}
	catSrc, err := os.ReadFile(*cat)
	if err != nil {
		fmt.Fprintf(stderr, "codegen: %v\n", err)
		return 1
	}
	keys, err := flatKeys(catSrc)
	if err != nil {
		fmt.Fprintf(stderr, "codegen: %s: %v\n", *cat, err)
		return 1
	}
	catalog := make(map[string]bool, len(keys))
	for _, k := range keys {
		catalog[k] = true
	}
	src, err := os.ReadFile(*page)
	if err != nil {
		fmt.Fprintf(stderr, "codegen: %v\n", err)
		return 1
	}
	got, err := markupTypes(src, *page, catalog)
	if err != nil {
		fmt.Fprintf(stderr, "codegen: %s:\n%v\n", *page, err)
		return 1
	}
	return writeOrCheck(got, *out, *page, *check, stderr)
}
