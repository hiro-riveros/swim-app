package api

import (
	"net/http"
	"regexp"
	"slices"
	"testing"

	"github.com/danielgtaylor/huma/v2"
)

// huma ignora los campos de un tipo incrustado que no se exporta: la ruta
// recibiría el identificador vacío sin avisar.
func TestParametrosDeRutaDeclarados(t *testing.T) {
	param := regexp.MustCompile(`\{(\w+)\}`)
	for path, item := range (&Server{}).API(http.NewServeMux()).OpenAPI().Paths {
		for _, op := range []*huma.Operation{item.Get, item.Post, item.Put, item.Patch, item.Delete} {
			if op == nil {
				continue
			}
			for _, m := range param.FindAllStringSubmatch(path, -1) {
				if !slices.ContainsFunc(op.Parameters, func(p *huma.Param) bool { return p.In == "path" && p.Name == m[1] }) {
					t.Errorf("%s %s no declara el parámetro %q", op.Method, path, m[1])
				}
			}
		}
	}
}
