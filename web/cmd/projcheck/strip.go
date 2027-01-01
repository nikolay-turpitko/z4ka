package main

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"

	"golang.org/x/net/html"
)

// runStrip rewrites built pages without their comments: those are for whoever
// edits the source, not for the release. Nothing else changes.
func runStrip(files []string, stderr io.Writer) int {
	if len(files) == 0 {
		fmt.Fprintln(stderr, usageLine)
		return 2
	}
	for _, name := range files {
		page, err := os.ReadFile(name)
		if err == nil {
			page, err = stripComments(page)
		}
		if err == nil {
			err = os.WriteFile(name, page, 0o644)
		}
		if err != nil {
			fmt.Fprintf(stderr, "projcheck: strip %s: %v\n", name, err)
			return 2
		}
	}
	return 0
}

// stripComments removes the comments of a page; a line that held nothing but
// comments goes whole. Every other byte stays: the tokens are copied raw.
func stripComments(page []byte) ([]byte, error) {
	var out bytes.Buffer
	z := html.NewTokenizer(bytes.NewReader(page))
	// The last token was a comment alone on its line so far.
	alone := false
	for {
		kind := z.Next()
		if kind == html.ErrorToken {
			if err := z.Err(); !errors.Is(err, io.EOF) {
				return nil, err
			}
			return out.Bytes(), nil
		}
		raw := z.Raw()
		if kind == html.CommentToken {
			alone = len(indent(out.Bytes())) > 0 || endsLine(out.Bytes())
			continue
		}
		if alone {
			rest := bytes.TrimLeft(raw, " \t")
			if kind == html.TextToken && len(rest) > 0 && rest[0] == '\n' {
				out.Truncate(out.Len() - len(indent(out.Bytes())))
				raw = rest[1:]
			}
			alone = false
		}
		out.Write(raw)
	}
}

// indent gives the spaces that open the last line of b, when it is nothing else.
func indent(b []byte) []byte {
	line := b[bytes.LastIndexByte(b, '\n')+1:]
	if len(bytes.TrimLeft(line, " \t")) > 0 {
		return nil
	}
	return line
}

func endsLine(b []byte) bool {
	return len(b) == 0 || b[len(b)-1] == '\n'
}
