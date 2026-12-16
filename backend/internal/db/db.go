// Package db abre la conexión a PostgreSQL y aplica las migraciones.
//
// La API se conecta con el rol dueño de las tablas: toda consulta debe filtrar
// por club.
package db

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Pool = pgxpool.Pool

// Q es la conexión o una transacción abierta.
type Q interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

func Connect(ctx context.Context, url string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, err
	}
	return pgxpool.NewWithConfig(ctx, cfg)
}

// Tx ejecuta fn en una transacción: la confirma si fn no devuelve error.
// Dentro de otra transacción abre un savepoint.
func Tx(ctx context.Context, q interface {
	Begin(context.Context) (pgx.Tx, error)
}, fn func(pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, q, fn)
}

// PgError devuelve el error de PostgreSQL que haya en la cadena, o nil.
func PgError(err error) *pgconn.PgError {
	if pe, ok := errors.AsType[*pgconn.PgError](err); ok {
		return pe
	}
	return nil
}

// HasCode indica si err es un error de PostgreSQL con ese código.
func HasCode(err error, code string) bool {
	pe := PgError(err)
	return pe != nil && pe.Code == code
}

// Códigos de PostgreSQL que la API traduce.
const (
	ExclusionViolation  = "23P01" // pista o entrenador ocupados
	UniqueViolation     = "23505"
	ForeignKeyViolation = "23503" // otro club, o registro en uso
)

// One devuelve la única fila de la consulta como T (columnas por nombre).
func One[T any](ctx context.Context, q Q, sql string, args ...any) (T, error) {
	rows, _ := q.Query(ctx, sql, args...)
	return pgx.CollectExactlyOneRow(rows, pgx.RowToStructByName[T])
}

// All devuelve las filas como []T. Nunca devuelve nil: sin filas, un slice vacío.
func All[T any](ctx context.Context, q Q, sql string, args ...any) ([]T, error) {
	rows, _ := q.Query(ctx, sql, args...)
	out, err := pgx.CollectRows(rows, pgx.RowToStructByName[T])
	if out == nil {
		out = []T{}
	}
	return out, err
}

// Found distingue "no hay fila" de un error real.
func Found(err error) (bool, error) {
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}
