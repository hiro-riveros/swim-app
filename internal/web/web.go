// Package web sirve la web exportada por Next.js (`next build` con
// output: "export").
package web

import (
	"io/fs"
	"net/http"
	"path"
	"strings"
)

// Handler busca, para /agenda, agenda, agenda.html y agenda/index.html. Si no
// hay ninguno responde 404.html.
func Handler(files fs.FS) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "Método no permitido", http.StatusMethodNotAllowed)
			return
		}
		name := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
		if name == "" {
			name = "index.html"
		}
		for _, candidate := range []string{name, name + ".html", path.Join(name, "index.html")} {
			if info, err := fs.Stat(files, candidate); err == nil && !info.IsDir() {
				// Los archivos de _next/static llevan un hash en el nombre: no cambian nunca.
				if strings.HasPrefix(candidate, "_next/static/") {
					w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
				}
				http.ServeFileFS(w, r, files, candidate)
				return
			}
		}
		page, err := fs.ReadFile(files, "404.html")
		if err != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.WriteHeader(http.StatusNotFound)
		w.Write(page) //nolint:errcheck
	})
}
