//go:build !web

package web

import "io/fs"

// Files es nil si se compila sin la etiqueta `web`: en desarrollo la web la
// sirve `next dev`.
func Files() fs.FS { return nil }
