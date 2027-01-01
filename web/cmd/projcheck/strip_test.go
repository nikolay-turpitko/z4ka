package main

import "testing"

func TestStripComments(t *testing.T) {
	for name, c := range map[string]struct{ in, want string }{
		"no comments: byte for byte": {
			"<!DOCTYPE html>\n<p CLASS=a  data-t='x'>A &amp; B</p>\n",
			"<!DOCTYPE html>\n<p CLASS=a  data-t='x'>A &amp; B</p>\n",
		},
		"a line of its own goes whole":  {"<p>\n  <!-- a -->\n  <b>x</b>\n</p>", "<p>\n  <b>x</b>\n</p>"},
		"several lines":                 {"<p>\n  <!-- a\n     b -->\n  <b>x</b>\n</p>", "<p>\n  <b>x</b>\n</p>"},
		"two comments in a row":         {"<p>\n <!-- a -->\n <!-- b -->\n<b>x</b></p>", "<p>\n<b>x</b></p>"},
		"the blank line after it stays": {"<p>\n<!-- a -->\n\n<b>x</b></p>", "<p>\n\n<b>x</b></p>"},
		"at the start of the page":      {"<!-- a -->\n<p>x</p>", "<p>x</p>"},
		"at the end of the page":        {"<p>x</p>\n<!-- a -->\n", "<p>x</p>\n"},
		"within a line: the rest stays": {"<b>a</b> <!-- c --> <b>b</b>\n", "<b>a</b>  <b>b</b>\n"},
		"text after it on its line":     {"<p>\n  <!-- a --> x\n</p>", "<p>\n   x\n</p>"},
		"inside a template":             {"<template>\n  <!-- a -->\n  <li></li></template>", "<template>\n  <li></li></template>"},
		"an attribute is not a comment": {`<p title="<!-- a -->">x</p>`, `<p title="<!-- a -->">x</p>`},
		"a script is not a comment":     {"<script>\"<!-- a -->\"</script>", "<script>\"<!-- a -->\"</script>"},
	} {
		t.Run(name, func(t *testing.T) {
			got, err := stripComments([]byte(c.in))
			if err != nil {
				t.Fatal(err)
			}
			if string(got) != c.want {
				t.Errorf("got  %q\nwant %q", got, c.want)
			}
		})
	}
}
