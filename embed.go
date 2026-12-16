// Package swimapp agrupa los archivos que viajan dentro del binario.
package swimapp

import "embed"

// Migrations son los archivos SQL del esquema. Se aplican en orden de nombre.
//
//go:embed migrations/*.sql
var Migrations embed.FS
