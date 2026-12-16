// Package migrations lleva el esquema de la base dentro del binario.
package migrations

import "embed"

// Files son los archivos SQL del esquema. Se aplican en orden de nombre.
//
//go:embed *.sql
var Files embed.FS
