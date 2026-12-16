//go:build web

package swimapp

import (
	"embed"
	"io/fs"
)

//go:embed all:out
var web embed.FS

// Web devuelve la web exportada por `next build` (carpeta out/).
func Web() fs.FS {
	sub, err := fs.Sub(web, "out")
	if err != nil {
		panic(err)
	}
	return sub
}
