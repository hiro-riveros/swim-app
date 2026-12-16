// Package api es la API JSON de la app, bajo /api. Mantiene el contrato de la
// versión anterior en TypeScript: mismas rutas, campos, códigos y mensajes.
//
// Los permisos viven solo aquí. Cada ruta de club pasa por needClub, que
// responde 404 si quien pregunta no pertenece al club y 403 si su rol no basta,
// y toda consulta filtra por club_id.
package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"mime"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humago"
	"github.com/danielgtaylor/huma/v2/validation"
	"github.com/jackc/pgx/v5/pgxpool"

	"swimapp/internal/auth"
	"swimapp/internal/db"
)

type Server struct {
	DB   *pgxpool.Pool
	Auth *auth.Service
}

func init() {
	huma.NewError = newError
	// Una lista vacía llega como [], nunca como null.
	huma.DefaultArrayNullable = false
}

// Handler devuelve la API completa con sus protecciones: CSRF, solo JSON y
// sesión.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	s.API(mux)
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusNotFound, "No encontrado")
	})

	var h http.Handler = mux
	h = s.Auth.Middleware(h)
	h = requireJSON(h)
	csrf := http.NewCrossOriginProtection()
	csrf.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusForbidden, "Petición rechazada: no viene de esta web")
	}))
	return csrf.Handler(h)
}

// API registra todas las rutas en mux. Sin base de datos sirve para sacar la
// especificación OpenAPI (swim openapi).
func (s *Server) API(mux *http.ServeMux) huma.API {
	cfg := huma.DefaultConfig("Swim-App", "1.0.0")
	cfg.CreateHooks = nil // sin campos $schema en las respuestas
	cfg.OpenAPIPath = "/api/openapi"
	cfg.DocsPath = ""
	cfg.SchemasPath = ""
	api := humago.New(mux, cfg)

	s.accessRoutes(api)
	s.clubRoutes(api)
	s.levelRoutes(api)
	s.memberRoutes(api)
	s.progressRoutes(api)
	s.poolRoutes(api)
	s.classRoutes(api)
	s.sessionRoutes(api)
	s.planRoutes(api)
	s.reportRoutes(api)

	// Un campo de más en la petición se ignora, no es un error.
	for _, schema := range api.OpenAPI().Components.Schemas.Map() {
		schema.AdditionalProperties = nil
	}
	return api
}

// requireJSON rechaza cuerpos que no sean JSON: un formulario de otro sitio no
// puede imitar una petición de la app.
func requireJSON(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead && (r.ContentLength > 0 || len(r.TransferEncoding) > 0) {
			if mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || mt != "application/json" {
				writeError(w, http.StatusUnsupportedMediaType, "La API solo acepta JSON")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

// Errores ----------------------------------------------------------------

// apiError es la respuesta de error de toda la API: {"error": "…"}.
type apiError struct {
	status  int
	Message string `json:"error"`
}

func (e *apiError) Error() string  { return e.Message }
func (e *apiError) GetStatus() int { return e.status }

func fail(status int, msg string) error { return &apiError{status, msg} }
func badRequest(msg string) error       { return fail(http.StatusBadRequest, msg) }
func conflict(msg string) error         { return fail(http.StatusConflict, msg) }
func notFound(what string) error        { return fail(http.StatusNotFound, what+" no encontrado") }

func writeError(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(&apiError{Message: msg}) //nolint:errcheck
}

// newError traduce los errores que genera huma (validación, errores inesperados)
// al formato y los mensajes de la API.
func newError(status int, msg string, errs ...error) huma.StatusError {
	if status >= 500 {
		for _, err := range errs {
			if e := fromPg(err); e != nil {
				return e
			}
		}
		slog.Error("error inesperado", "msg", msg, "errs", errs)
		return &apiError{http.StatusInternalServerError, "Algo ha fallado. Inténtalo de nuevo."}
	}
	switch {
	case status == http.StatusUnprocessableEntity || (status == http.StatusBadRequest && len(errs) > 0):
		return &apiError{http.StatusBadRequest, validationMessage(errs)}
	case status == http.StatusBadRequest && msg == "request body is required":
		return &apiError{status, "Faltan los datos"}
	case status == http.StatusUnsupportedMediaType:
		return &apiError{status, "La API solo acepta JSON"}
	}
	return &apiError{status, msg}
}

// fromPg traduce los errores de PostgreSQL que se esperan.
func fromPg(err error) *apiError {
	pe := db.PgError(err)
	if pe == nil {
		return nil
	}
	switch pe.Code {
	case db.ExclusionViolation:
		return &apiError{http.StatusConflict, "Ese horario ya está ocupado"}
	case db.UniqueViolation:
		return &apiError{http.StatusConflict, "Ya existe un registro con esos datos"}
	case db.ForeignKeyViolation:
		return &apiError{http.StatusConflict, "El registro no existe en este club o está en uso"}
	case "22P02": // texto que no es un uuid, un número…
		return &apiError{http.StatusNotFound, "No encontrado"}
	case "22008", "22021": // fecha imposible, caracteres que no admite
		return &apiError{http.StatusBadRequest, "Datos no válidos"}
	}
	return nil
}

func validationMessage(errs []error) string {
	for _, err := range errs {
		var d *huma.ErrorDetail
		if !errors.As(err, &d) {
			continue
		}
		where, field, _ := strings.Cut(d.Location, ".")
		var missing string
		switch {
		case scan(d.Message, validation.MsgExpectedRequiredProperty, &missing):
			return fmt.Sprintf("Falta el campo «%s»", missing)
		case field == "" && where == "body":
			return "Los datos no son JSON válido"
		case where == "body":
			return fmt.Sprintf("Revisa el campo «%s»", field)
		case field != "":
			return fmt.Sprintf("Revisa el parámetro «%s»", field)
		}
	}
	return "Datos no válidos"
}

// scan extrae de msg el texto que ocupa el %s del formato.
func scan(msg, format string, out *string) bool {
	_, err := fmt.Sscanf(msg, format, out)
	return err == nil
}

// Rutas y permisos --------------------------------------------------------

const (
	admin   = "admin"
	coach   = "coach"
	swimmer = "swimmer"
)

var (
	anyone    []string // cualquier miembro activo del club
	staff     = []string{admin, coach}
	adminOnly = []string{admin}
)

// register añade una ruta con su identificador de operación para OpenAPI.
func register[I, O any](api huma.API, method, path string, status int, mws huma.Middlewares, h func(context.Context, *I) (*O, error)) {
	huma.Register(api, huma.Operation{
		OperationID:   huma.GenerateOperationID(method, path, new(O)),
		Method:        method,
		Path:          path,
		DefaultStatus: status,
		Middlewares:   mws,
	}, h)
}

// clubRoute añade una ruta bajo /api/clubs/{clubId} para los roles dados
// (anyone: cualquier miembro activo).
func clubRoute[I, O any](s *Server, api huma.API, method, path string, status int, roles []string, h func(context.Context, *I) (*O, error)) {
	register(api, method, "/api/clubs/{clubId}"+path, status, huma.Middlewares{s.needClub(api, roles)}, h)
}

// ClubPath va en la entrada de toda ruta de club.
type ClubPath struct {
	ClubID string `path:"clubId"`
}

type Club struct {
	ID       string
	Name     string
	Timezone string
}

// today es la fecha de hoy (AAAA-MM-DD) en la zona horaria del club.
func (c Club) today() string {
	loc, err := time.LoadLocation(c.Timezone)
	if err != nil {
		panic(err) // la zona se valida al crear el club
	}
	return time.Now().In(loc).Format(time.DateOnly)
}

// Me es la ficha de quien hace la petición dentro del club.
type Me struct {
	ID   string
	Role string
}

type clubKey struct{}

// needUser exige sesión.
func needUser(api huma.API) func(huma.Context, func(huma.Context)) {
	return func(ctx huma.Context, next func(huma.Context)) {
		if _, ok := auth.UserFrom(ctx.Context()); !ok {
			huma.WriteErr(api, ctx, http.StatusUnauthorized, "Inicia sesión para continuar") //nolint:errcheck
			return
		}
		next(ctx)
	}
}

type clubAndMe struct {
	Club Club
	Me   Me
}

// needClub exige sesión y una ficha activa en el club de la ruta, con uno de
// los roles. Responde 404 tanto si el club no existe como si no es suyo, para
// no revelar qué clubs hay. Se comprueba antes de leer el cuerpo.
func (s *Server) needClub(api huma.API, roles []string) func(huma.Context, func(huma.Context)) {
	return func(ctx huma.Context, next func(huma.Context)) {
		user, ok := auth.UserFrom(ctx.Context())
		if !ok {
			huma.WriteErr(api, ctx, http.StatusUnauthorized, "Inicia sesión para continuar") //nolint:errcheck
			return
		}
		clubID := ctx.Param("clubId")
		var c clubAndMe
		var err error
		valid := cleanID(&clubID)
		if valid {
			err = s.DB.QueryRow(ctx.Context(), `
				select c.id, c.name, c.timezone, m.id, m.role::text
				from members m join clubs c on c.id = m.club_id
				where m.club_id = $1 and m.user_id = $2 and m.active`, clubID, user.ID).
				Scan(&c.Club.ID, &c.Club.Name, &c.Club.Timezone, &c.Me.ID, &c.Me.Role)
		}
		found, err := db.Found(err)
		switch {
		case err != nil:
			huma.WriteErr(api, ctx, http.StatusInternalServerError, "needClub", err) //nolint:errcheck
			return
		case !valid || !found:
			huma.WriteErr(api, ctx, http.StatusNotFound, "Club no encontrado") //nolint:errcheck
			return
		case len(roles) > 0 && !slices.Contains(roles, c.Me.Role):
			huma.WriteErr(api, ctx, http.StatusForbidden, "No tienes permiso para esta acción") //nolint:errcheck
			return
		}
		next(huma.WithValue(ctx, clubKey{}, c))
	}
}

// clubFrom devuelve el club de la ruta y la ficha de quien pregunta.
func clubFrom(ctx context.Context) (Club, Me) {
	c := ctx.Value(clubKey{}).(clubAndMe)
	return c.Club, c.Me
}

// canView: un nadador solo ve lo suyo; entrenadores y administradores, todo el club.
func canView(me Me, memberID string) error {
	if me.Role == swimmer && me.ID != memberID {
		return notFound("Nadador")
	}
	return nil
}
