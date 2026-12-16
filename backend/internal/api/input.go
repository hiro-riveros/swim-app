package api

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"swimapp/internal/db"
)

// Comprobaciones de los datos de entrada que llevan mensaje propio. Los límites
// sin mensaje (mínimos, máximos, opciones) van en las etiquetas de cada campo.
// Son las mismas reglas que los formularios: frontend/src/shared/schemas.ts.

var (
	idPattern   = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
	timePattern = regexp.MustCompile(`^([01]\d|2[0-3]):[0-5]\d$`)
)

// cleanID pasa el identificador a minúsculas, como lo devuelve PostgreSQL, e
// indica si está bien formado.
func cleanID(id *string) bool {
	*id = strings.ToLower(*id)
	return idPattern.MatchString(*id)
}

// ids comprueba identificadores de la ruta: uno mal formado no existe (404).
func ids(what string, values ...*string) error {
	for _, v := range values {
		if !cleanID(v) {
			return notFound(what)
		}
	}
	return nil
}

// bodyIDs comprueba identificadores del cuerpo. Los que sean nil no se miran.
func bodyIDs(values ...*string) error {
	for _, v := range values {
		if v != nil && !cleanID(v) {
			return badRequest("Identificador no válido")
		}
	}
	return nil
}

// idList comprueba una lista de identificadores y quita los repetidos.
func idList(values []string) ([]string, error) {
	out := make([]string, 0, len(values))
	seen := make(map[string]bool, len(values))
	for _, v := range values {
		if !cleanID(&v) {
			return nil, badRequest("Identificador no válido")
		}
		if !seen[v] {
			seen[v] = true
			out = append(out, v)
		}
	}
	return out, nil
}

func checkName(s *string) error {
	*s = strings.TrimSpace(*s)
	if *s == "" {
		return badRequest("Escribe un nombre")
	}
	if utf8.RuneCountInString(*s) > 120 {
		return badRequest("El nombre es demasiado largo: máximo 120 caracteres")
	}
	return nil
}

// checkText recorta un texto libre opcional.
func checkText(s *string, limit int) error {
	if s == nil {
		return nil
	}
	*s = strings.TrimSpace(*s)
	if utf8.RuneCountInString(*s) > limit {
		return badRequest(fmt.Sprintf("El texto es demasiado largo: máximo %d caracteres", limit))
	}
	return nil
}

func checkDates(values ...string) error {
	for _, v := range values {
		if _, err := time.Parse(time.DateOnly, v); err != nil {
			return badRequest("Fecha no válida")
		}
	}
	return nil
}

func checkTimes(values ...string) error {
	for _, v := range values {
		if !timePattern.MatchString(v) {
			return badRequest("Hora no válida (HH:MM)")
		}
	}
	return nil
}

// days cuenta los días entre dos fechas ya comprobadas.
func days(from, to string) int {
	a, _ := time.Parse(time.DateOnly, from)
	b, _ := time.Parse(time.DateOnly, to)
	return int(b.Sub(a).Hours() / 24)
}

// Range son las fechas de una consulta, ambas incluidas.
type Range struct {
	From string `query:"from" required:"true"`
	To   string `query:"to" required:"true"`
}

func (r Range) check() error {
	if err := checkDates(r.From, r.To); err != nil {
		return err
	}
	if r.To < r.From {
		return badRequest("Rango de fechas no válido")
	}
	if days(r.From, r.To) > 92 {
		return badRequest("El rango máximo es de tres meses")
	}
	return nil
}

// first devuelve el primer error de la lista.
func first(errs ...error) error {
	for _, err := range errs {
		if err != nil {
			return err
		}
	}
	return nil
}

// Respuestas y consultas comunes -------------------------------------------

type ID struct {
	ID string `json:"id"`
}

type idOutput struct{ Body ID }

func idOf(id string) *idOutput { return &idOutput{Body: ID{ID: id}} }

type listOutput[T any] struct{ Body []T }

// returningID ejecuta una orden con «returning id». Si no afecta a ninguna fila
// responde que no se encontró `what`.
func returningID(ctx context.Context, q db.Q, what, sql string, args pgx.NamedArgs) (string, error) {
	var id string
	err := q.QueryRow(ctx, sql, args).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", notFound(what)
	}
	return id, err
}
