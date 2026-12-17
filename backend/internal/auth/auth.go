// Package auth gestiona las cuentas: entrar, salir, fijar la clave por correo
// y reconocer la sesión de cada petición.
package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/mail"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"swimapp/internal/db"
)

const (
	CookieName = "swim_session"
	sessionTTL = 30 * 24 * time.Hour
	// La caducidad se alarga al usar la sesión, como mucho una vez al día.
	renewAfter = 24 * time.Hour
)

type User struct {
	ID    string `json:"id"`
	Email string `json:"email"`
	Name  string `json:"name"`
}

var (
	ErrBadEmail           = errors.New("Correo no válido")
	ErrInvalidCredentials = errors.New("El correo o la clave no coinciden")
	ErrTooManyAttempts    = errors.New("Demasiados intentos. Espera unos minutos y vuelve a intentarlo.")
	ErrInvalidReset       = errors.New("El enlace no es válido o caducó. Pide uno nuevo.")
	errNoSession          = errors.New("sesión inexistente o caducada")
)

type Service struct {
	db     *pgxpool.Pool
	mailer Mailer
	appURL string
	secure bool

	loginsByEmail *limiter // logins fallidos
	loginsByIP    *limiter
	resetsByEmail *limiter // enlaces de clave pedidos
	resetsByIP    *limiter
	mails         sync.WaitGroup
}

func NewService(pool *pgxpool.Pool, mailer Mailer, appURL string, secure bool) *Service {
	return &Service{
		db: pool, mailer: mailer, appURL: appURL, secure: secure,
		loginsByEmail: newLimiter(5, 15*time.Minute),
		loginsByIP:    newLimiter(50, 15*time.Minute),
		resetsByEmail: newLimiter(3, 15*time.Minute),
		resetsByIP:    newLimiter(20, 15*time.Minute),
	}
}

// NormalizeEmail quita espacios y mayúsculas, y rechaza lo que no sea un correo.
func NormalizeEmail(s string) (string, error) {
	s = strings.ToLower(strings.TrimSpace(s))
	a, err := mail.ParseAddress(s)
	if err != nil || a.Address != s || len(s) > 254 {
		return "", ErrBadEmail
	}
	return s, nil
}

// SignIn comprueba correo y clave, y abre una sesión. Devuelve su token.
func (s *Service) SignIn(ctx context.Context, email, password, ip string) (User, string, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	if !s.loginsByIP.take(ip) || !s.loginsByEmail.take(email) {
		return User{}, "", ErrTooManyAttempts
	}
	u, token, err := s.signIn(ctx, email, password)
	if !errors.Is(err, ErrInvalidCredentials) {
		// Solo cuentan los intentos con datos incorrectos.
		s.loginsByIP.undo(ip)
		s.loginsByEmail.undo(email)
	}
	return u, token, err
}

func (s *Service) signIn(ctx context.Context, email, password string) (User, string, error) {
	var u User
	var hash *string
	err := s.db.QueryRow(ctx, "select id, email, name, password_hash from auth.users where email = $1", email).
		Scan(&u.ID, &u.Email, &u.Name, &hash)
	found, err := db.Found(err)
	if err != nil {
		return User{}, "", err
	}
	encoded := dummyHash()
	if found && hash != nil {
		encoded = *hash
	}
	ok, err := VerifyPassword(encoded, password)
	if err != nil {
		return User{}, "", err
	}
	if !found || hash == nil || !ok {
		return User{}, "", ErrInvalidCredentials
	}

	token, tokenHash := newToken()
	err = db.Tx(ctx, s.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "delete from auth.sessions where user_id = $1 and expires_at < now()", u.ID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `insert into auth.sessions (token_hash, user_id, expires_at)
			values ($1, $2, now() + interval '30 days')`, tokenHash, u.ID)
		return err
	})
	return u, token, err
}

// SignOut cierra la sesión de ese token.
func (s *Service) SignOut(ctx context.Context, token string) error {
	_, err := s.db.Exec(ctx, "delete from auth.sessions where token_hash = $1", hashToken(token))
	return err
}

// RequestReset envía, si la cuenta existe, un enlace de un solo uso para fijar
// la clave. Responde igual exista o no, para no revelar qué correos tienen cuenta.
func (s *Service) RequestReset(ctx context.Context, email, ip string) error {
	if !s.resetsByIP.take(ip) || !s.resetsByEmail.take(email) {
		return ErrTooManyAttempts
	}

	var u User
	err := s.db.QueryRow(ctx, "select id, email, name from auth.users where email = $1", email).Scan(&u.ID, &u.Email, &u.Name)
	if found, err := db.Found(err); err != nil || !found {
		return err
	}
	token, tokenHash := newToken()
	err = db.Tx(ctx, s.db, func(tx pgx.Tx) error {
		// Solo vale el último enlace pedido.
		if _, err := tx.Exec(ctx, "delete from auth.password_resets where user_id = $1 and used_at is null", u.ID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `insert into auth.password_resets (token_hash, user_id, expires_at)
			values ($1, $2, now() + interval '1 hour')`, tokenHash, u.ID)
		return err
	})
	if err != nil {
		return err
	}

	link := s.appURL + "/clave?token=" + url.QueryEscape(token)
	text := fmt.Sprintf(`Hola, %s:

Para fijar tu clave de Swim-App, abre este enlace:

%s

El enlace sirve una sola vez y caduca en una hora. Si no lo pediste, ignora este correo: tu clave no cambia.
`, u.Name, link)
	// En segundo plano: la respuesta no espera al servidor de correo.
	s.mails.Go(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		if err := s.mailer.Send(ctx, u.Email, "Fija tu clave de Swim-App", text); err != nil {
			slog.Error("no se pudo enviar el correo de clave", "err", err)
		}
	})
	return nil
}

// WaitForMail espera a que salgan los correos pendientes (al apagar el servidor).
func (s *Service) WaitForMail() { s.mails.Wait() }

// ResetPassword fija la clave con un enlace válido y cierra las demás sesiones.
func (s *Service) ResetPassword(ctx context.Context, token, password string) error {
	hash, err := HashPassword(password)
	if err != nil {
		return err
	}
	return db.Tx(ctx, s.db, func(tx pgx.Tx) error {
		var userID string
		err := tx.QueryRow(ctx, `update auth.password_resets set used_at = now()
			where token_hash = $1 and used_at is null and expires_at > now()
			returning user_id`, hashToken(token)).Scan(&userID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrInvalidReset
		} else if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "update auth.users set password_hash = $2 where id = $1", userID, hash); err != nil {
			return err
		}
		// Quien entrara con la clave anterior deja de estar dentro.
		_, err = tx.Exec(ctx, "delete from auth.sessions where user_id = $1", userID)
		return err
	})
}

// CreateUser crea una cuenta. Sin clave (password vacío), la persona la fija
// desde «¿Olvidaste tu clave?». El correo debe venir ya normalizado.
func CreateUser(ctx context.Context, q db.Q, email, name, password string) (string, error) {
	var hash *string
	if password != "" {
		h, err := HashPassword(password)
		if err != nil {
			return "", err
		}
		hash = &h
	}
	var id string
	err := q.QueryRow(ctx, "insert into auth.users (email, name, password_hash) values ($1, $2, $3) returning id",
		email, name, hash).Scan(&id)
	return id, err
}

// Cookie es la cookie de sesión para ese token.
func (s *Service) Cookie(token string) *http.Cookie {
	return &http.Cookie{
		Name: CookieName, Value: token, Path: "/", MaxAge: int(sessionTTL.Seconds()),
		HttpOnly: true, Secure: s.secure, SameSite: http.SameSiteLaxMode,
	}
}

// ExpiredCookie borra la cookie de sesión del navegador.
func (s *Service) ExpiredCookie() *http.Cookie {
	c := s.Cookie("")
	c.MaxAge = -1
	return c
}

type current struct {
	user  *User
	token string
	ip    string
}

type currentKey struct{}

// Middleware reconoce la sesión de la cookie y la deja en el contexto. La
// consulta a la base en cada petición hace que cerrar una sesión o desactivar
// a alguien surta efecto al momento.
func (s *Service) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cur := &current{ip: clientIP(r)}
		if c, err := r.Cookie(CookieName); err == nil && c.Value != "" {
			u, renew, err := s.session(r.Context(), c.Value)
			switch {
			case err == nil:
				cur.user, cur.token = &u, c.Value
				if renew {
					http.SetCookie(w, s.Cookie(c.Value))
				}
			case !errors.Is(err, errNoSession):
				// Distingue "no has entrado" de "la base no responde".
				slog.Error("no se pudo comprobar la sesión", "err", err)
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusServiceUnavailable)
				json.NewEncoder(w).Encode(map[string]string{"error": "El servicio de acceso no responde. Inténtalo de nuevo."}) //nolint:errcheck
				return
			}
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), currentKey{}, cur)))
	})
}

func (s *Service) session(ctx context.Context, token string) (User, bool, error) {
	var u User
	var expires time.Time
	tokenHash := hashToken(token)
	err := s.db.QueryRow(ctx, `select u.id, u.email, u.name, s.expires_at
		from auth.sessions s join auth.users u on u.id = s.user_id
		where s.token_hash = $1 and s.expires_at > now()`, tokenHash).Scan(&u.ID, &u.Email, &u.Name, &expires)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, false, errNoSession
	} else if err != nil {
		return User{}, false, err
	}
	if time.Until(expires) > sessionTTL-renewAfter {
		return u, false, nil
	}
	_, err = s.db.Exec(ctx, "update auth.sessions set expires_at = now() + interval '30 days' where token_hash = $1", tokenHash)
	return u, err == nil, err
}

func currentFrom(ctx context.Context) *current {
	if c, ok := ctx.Value(currentKey{}).(*current); ok {
		return c
	}
	return &current{}
}

// UserFrom devuelve quién hace la petición, si ha entrado.
func UserFrom(ctx context.Context) (User, bool) {
	if u := currentFrom(ctx).user; u != nil {
		return *u, true
	}
	return User{}, false
}

// TokenFrom devuelve el token de la sesión de la petición ("" sin sesión).
func TokenFrom(ctx context.Context) string { return currentFrom(ctx).token }

// IPFrom devuelve la IP de quien hace la petición, para el límite de intentos.
func IPFrom(ctx context.Context) string { return currentFrom(ctx).ip }

// Con un proxy delante habría que leer X-Forwarded-For de ese proxy.
func clientIP(r *http.Request) string {
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return host
	}
	return r.RemoteAddr
}

// newToken devuelve un token aleatorio de 32 bytes para el navegador y el hash
// que se guarda en la base.
func newToken() (string, []byte) {
	b := make([]byte, 32)
	rand.Read(b)
	token := base64.RawURLEncoding.EncodeToString(b)
	return token, hashToken(token)
}

func hashToken(token string) []byte {
	h := sha256.Sum256([]byte(token))
	return h[:]
}
