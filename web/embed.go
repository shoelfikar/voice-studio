// Package web menyertakan hasil build frontend ke dalam binary.
package web

import (
	"embed"
	"io/fs"
)

//go:embed all:dist
var files embed.FS

func Dist() fs.FS {
	d, err := fs.Sub(files, "dist")
	if err != nil {
		panic(err)
	}
	return d
}
