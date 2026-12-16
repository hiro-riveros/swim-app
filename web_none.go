//go:build !web

package swimapp

import "io/fs"

// Web es nil si se compila sin la etiqueta `web`: en desarrollo la web la
// sirve `next dev`, y la imagen de Docker sí la incluye.
func Web() fs.FS { return nil }
