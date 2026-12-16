package auth

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"regexp"
	"testing"
	"time"

	"swimapp/internal/config"
	"swimapp/internal/db"
	"swimapp/migrations"
)

// Estas pruebas usan la base de docker compose. Cada una crea su cuenta y la borra.

type mailbox struct{ sent chan string }

func (m mailbox) Send(_ context.Context, _, _, text string) error {
	m.sent <- text
	return nil
}

type fixture struct {
	*Service
	t      *testing.T
	mail   mailbox
	userID string
	email  string
}

const goodPassword = "clave-de-prueba-123"

func setup(t *testing.T, password string) *fixture {
	t.Helper()
	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.Connect(t.Context(), cfg.DatabaseURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if err := db.Migrate(t.Context(), pool, migrations.Files); err != nil {
		t.Fatalf("¿Está la base en marcha? (docker compose up -d db): %v", err)
	}
	_, tokenHash := newToken()
	email := "go-" + regexp.MustCompile(`\W`).ReplaceAllString(b64.EncodeToString(tokenHash), "")[:12] + "@test.example"
	email, err = NormalizeEmail(email)
	if err != nil {
		t.Fatal(err)
	}
	id, err := CreateUser(t.Context(), pool, email, "Persona de prueba", password)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pool.Exec(context.Background(), "delete from auth.users where id = $1", id) }) //nolint:errcheck
	m := mailbox{make(chan string, 10)}
	return &fixture{NewService(pool, m, "http://web.test", false), t, m, id, email}
}

func (f *fixture) exec(sql string, args ...any) {
	f.t.Helper()
	if _, err := f.db.Exec(f.t.Context(), sql, args...); err != nil {
		f.t.Fatal(err)
	}
}

func (f *fixture) signInOK(password string) string {
	f.t.Helper()
	_, token, err := f.SignIn(f.t.Context(), f.email, password, "ip")
	if err != nil {
		f.t.Fatal(err)
	}
	return token
}

// resetToken pide un enlace y lo saca del correo.
func (f *fixture) resetToken() string {
	f.t.Helper()
	if err := f.RequestReset(f.t.Context(), f.email, "ip"); err != nil {
		f.t.Fatal(err)
	}
	select {
	case text := <-f.mail.sent:
		m := regexp.MustCompile(`http://web\.test/clave\?token=([\w-]+)`).FindStringSubmatch(text)
		if m == nil {
			f.t.Fatalf("el correo no trae el enlace: %s", text)
		}
		return m[1]
	case <-time.After(5 * time.Second):
		f.t.Fatal("no llegó el correo")
		return ""
	}
}

func TestEntrar(t *testing.T) {
	f := setup(t, goodPassword)
	f.signInOK(goodPassword)
	for nombre, email := range map[string]string{"clave mala": f.email, "correo desconocido": "nadie-" + f.email} {
		if _, token, err := f.SignIn(t.Context(), email, "clave-equivocada", "ip"); !errors.Is(err, ErrInvalidCredentials) || token != "" {
			t.Errorf("%s: token %q, error %v", nombre, token, err)
		}
	}
}

func TestSinClaveNoSeEntra(t *testing.T) {
	f := setup(t, "")
	// La clave que se compara cuando no hay ninguna tampoco debe servir.
	for _, clave := range []string{"", "clave-que-nadie-tiene"} {
		if _, _, err := f.SignIn(t.Context(), f.email, clave, "ip"); !errors.Is(err, ErrInvalidCredentials) {
			t.Errorf("SignIn(%q) = %v", clave, err)
		}
	}
}

func TestBloqueoTrasVariosFallos(t *testing.T) {
	f := setup(t, goodPassword)
	for range 10 {
		f.signInOK(goodPassword) // acertar no gasta intentos
	}
	for range 5 {
		f.SignIn(t.Context(), f.email, "clave-equivocada", "ip") //nolint:errcheck
	}
	if _, _, err := f.SignIn(t.Context(), f.email, goodPassword, "ip"); !errors.Is(err, ErrTooManyAttempts) {
		t.Errorf("tras cinco fallos: %v", err)
	}
}

func TestSesion(t *testing.T) {
	f := setup(t, goodPassword)
	token := f.signInOK(goodPassword)

	var plain int
	if err := f.db.QueryRow(t.Context(), "select count(*) from auth.sessions where token_hash = $1", []byte(token)).Scan(&plain); err != nil || plain != 0 {
		t.Errorf("la base no debe guardar el token: %d, %v", plain, err)
	}
	if u, renew, err := f.session(t.Context(), token); err != nil || u.ID != f.userID || renew {
		t.Errorf("sesión nueva: %v, renovar %v, %v", u, renew, err)
	}

	// Pasados unos días de uso, la caducidad se alarga y la cookie se renueva.
	f.exec("update auth.sessions set expires_at = now() + interval '10 days' where user_id = $1", f.userID)
	if _, renew, err := f.session(t.Context(), token); err != nil || !renew {
		t.Errorf("debía renovarse: %v, %v", renew, err)
	}
	if _, renew, _ := f.session(t.Context(), token); renew {
		t.Error("recién renovada no debía renovarse otra vez")
	}

	f.exec("update auth.sessions set expires_at = now() - interval '1 second' where user_id = $1", f.userID)
	if _, _, err := f.session(t.Context(), token); !errors.Is(err, errNoSession) {
		t.Errorf("una sesión caducada no vale: %v", err)
	}

	token = f.signInOK(goodPassword)
	if err := f.SignOut(t.Context(), token); err != nil {
		t.Fatal(err)
	}
	if _, _, err := f.session(t.Context(), token); !errors.Is(err, errNoSession) {
		t.Errorf("tras salir no vale: %v", err)
	}
}

func TestEnlaceDeClave(t *testing.T) {
	f := setup(t, goodPassword)
	open := f.signInOK(goodPassword)
	const nueva = "otra-clave-distinta"

	old := f.resetToken()
	token := f.resetToken()
	if err := f.ResetPassword(t.Context(), old, nueva); !errors.Is(err, ErrInvalidReset) {
		t.Errorf("solo vale el último enlace: %v", err)
	}
	if err := f.ResetPassword(t.Context(), token, "corta"); !errors.Is(err, ErrWeakPassword) {
		t.Errorf("clave corta: %v", err)
	}
	if err := f.ResetPassword(t.Context(), token, nueva); err != nil {
		t.Fatalf("una clave corta no debía gastar el enlace: %v", err)
	}
	if err := f.ResetPassword(t.Context(), token, nueva); !errors.Is(err, ErrInvalidReset) {
		t.Errorf("el enlace es de un solo uso: %v", err)
	}
	if _, _, err := f.session(t.Context(), open); !errors.Is(err, errNoSession) {
		t.Errorf("cambiar la clave cierra las sesiones abiertas: %v", err)
	}
	if _, _, err := f.SignIn(t.Context(), f.email, goodPassword, "ip"); !errors.Is(err, ErrInvalidCredentials) {
		t.Errorf("la clave anterior ya no vale: %v", err)
	}
	f.signInOK(nueva)
}

func TestEnlaceCaducado(t *testing.T) {
	f := setup(t, goodPassword)
	token := f.resetToken()
	f.exec("update auth.password_resets set expires_at = now() - interval '1 second' where user_id = $1", f.userID)
	if err := f.ResetPassword(t.Context(), token, "otra-clave-distinta"); !errors.Is(err, ErrInvalidReset) {
		t.Errorf("enlace caducado: %v", err)
	}
}

func TestPedirEnlaceNoRevelaCuentas(t *testing.T) {
	f := setup(t, goodPassword)
	if err := f.RequestReset(t.Context(), "nadie-"+f.email, "ip"); err != nil {
		t.Errorf("sin cuenta debe responder igual: %v", err)
	}
	f.WaitForMail()
	if len(f.mail.sent) != 0 {
		t.Error("no debía salir ningún correo")
	}
	for range 3 {
		f.resetToken()
	}
	if err := f.RequestReset(t.Context(), f.email, "ip"); !errors.Is(err, ErrTooManyAttempts) {
		t.Errorf("al cuarto enlace debía frenar: %v", err)
	}
}

func TestCookie(t *testing.T) {
	f := setup(t, goodPassword)
	c := f.Cookie("x")
	if !c.HttpOnly || c.SameSite != http.SameSiteLaxMode || c.Secure || c.MaxAge != 30*24*3600 {
		t.Errorf("cookie en http: %+v", c)
	}
	if c := NewService(nil, nil, "https://web.test", true).Cookie("x"); !c.Secure {
		t.Error("con HTTPS la cookie debe llevar Secure")
	}
	// El middleware deja pasar a quien no ha entrado; las rutas deciden.
	w := httptest.NewRecorder()
	r := httptest.NewRequest("GET", "/", nil)
	r.AddCookie(&http.Cookie{Name: CookieName, Value: "inventada"})
	f.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := UserFrom(r.Context()); ok {
			t.Error("una cookie inventada no identifica a nadie")
		}
		w.WriteHeader(http.StatusTeapot)
	})).ServeHTTP(w, r)
	if w.Code != http.StatusTeapot {
		t.Errorf("respondió %d", w.Code)
	}
}

func TestNormalizeEmail(t *testing.T) {
	for in, want := range map[string]string{
		" Ana@Club.CL ": "ana@club.cl", "ana": "", "Ana <ana@club.cl>": "", "a@b@c": "", "": "", "ana@club.cl\nBcc: x@y.z": "",
	} {
		if got, err := NormalizeEmail(in); got != want || (err == nil) != (want != "") {
			t.Errorf("NormalizeEmail(%q) = %q, %v", in, got, err)
		}
	}
}
