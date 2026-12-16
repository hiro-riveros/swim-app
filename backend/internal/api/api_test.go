package api

import (
	"errors"
	"fmt"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5/pgconn"
)

func TestErroresTraducidos(t *testing.T) {
	pg := func(code string) error { return fmt.Errorf("guardar: %w", &pgconn.PgError{Code: code}) }
	for _, c := range []struct {
		name   string
		status int
		msg    string
		errs   []error
		want   int
		text   string
	}{
		{"pista ocupada", 500, "", []error{pg("23P01")}, 409, "Ese horario ya está ocupado"},
		{"repetido", 500, "", []error{pg("23505")}, 409, "Ya existe un registro con esos datos"},
		{"de otro club o en uso", 500, "", []error{pg("23503")}, 409, "El registro no existe en este club o está en uso"},
		{"uuid mal formado", 500, "", []error{pg("22P02")}, 404, "No encontrado"},
		{"otro error de la base", 500, "", []error{pg("42P01")}, 500, "Algo ha fallado. Inténtalo de nuevo."},
		{"error cualquiera", 500, "detalle interno", []error{errors.New("secreto")}, 500, "Algo ha fallado. Inténtalo de nuevo."},
		{"campo inválido", 422, "validation failed", []error{&huma.ErrorDetail{Location: "body.name"}}, 400, "Revisa el campo «name»"},
		{"falta un campo", 422, "validation failed", []error{&huma.ErrorDetail{Location: "body", Message: "expected required property name to be present"}}, 400, "Falta el campo «name»"},
		{"parámetro inválido", 422, "validation failed", []error{&huma.ErrorDetail{Location: "query.from"}}, 400, "Revisa el parámetro «from»"},
		{"JSON roto", 400, "x", []error{&huma.ErrorDetail{Location: "body"}}, 400, "Los datos no son JSON válido"},
		{"sin cuerpo", 400, "request body is required", nil, 400, "Faltan los datos"},
		{"mensaje propio", 403, "No tienes permiso para esta acción", nil, 403, "No tienes permiso para esta acción"},
	} {
		if got := newError(c.status, c.msg, c.errs...); got.GetStatus() != c.want || got.Error() != c.text {
			t.Errorf("%s: %d %q", c.name, got.GetStatus(), got.Error())
		}
	}
}
