// Comando swim: el servidor de la app y sus tareas de mantenimiento.
//
//	swim [serve]                              arranca la API (y la web, si va incluida)
//	swim migrate                              aplica las migraciones pendientes
//	swim user create --email E --name N       crea una cuenta; la clave llega por stdin
//	swim openapi                              escribe la especificación OpenAPI
//	swim healthcheck                          comprueba que el servidor responde (Docker)
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
	_ "time/tzdata" // la imagen de Docker no trae zonas horarias

	"swimapp/internal/api"
	"swimapp/internal/auth"
	"swimapp/internal/config"
	"swimapp/internal/db"
	"swimapp/internal/web"
	"swimapp/migrations"
)

const usage = `Uso:
  swim [serve]                           arranca la API (y la web, si va incluida)
  swim migrate                           aplica las migraciones pendientes
  swim user create --email E --name N    crea una cuenta; la clave llega por stdin
  swim openapi                           escribe la especificación OpenAPI
  swim healthcheck                       comprueba que el servidor responde`

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(args []string) error {
	cmd := "serve"
	if len(args) > 0 {
		cmd, args = args[0], args[1:]
	}
	switch {
	case cmd == "serve":
		return serve()
	case cmd == "migrate":
		_, pool, err := connect(context.Background())
		if err != nil {
			return err
		}
		defer pool.Close()
		return db.Migrate(context.Background(), pool, migrations.Files)
	case cmd == "user" && len(args) > 0 && args[0] == "create":
		return createUser(args[1:])
	case cmd == "openapi":
		spec, err := json.MarshalIndent((&api.Server{}).API(http.NewServeMux()).OpenAPI(), "", "  ")
		if err != nil {
			return err
		}
		_, err = fmt.Println(string(spec))
		return err
	case cmd == "healthcheck":
		return healthcheck()
	}
	return errors.New(usage)
}

func connect(ctx context.Context) (config.Config, *db.Pool, error) {
	cfg, err := config.Load()
	if err != nil {
		return cfg, nil, err
	}
	pool, err := db.Connect(ctx, cfg.DatabaseURL)
	return cfg, pool, err
}

func serve() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	cfg, pool, err := connect(ctx)
	if err != nil {
		return err
	}
	defer pool.Close()
	// Al arrancar con docker compose la base puede tardar unos segundos.
	for attempt := 1; ; attempt++ {
		if err = pool.Ping(ctx); err == nil {
			break
		}
		if attempt == 30 || ctx.Err() != nil {
			return fmt.Errorf("la base de datos no responde: %w", err)
		}
		slog.Info("esperando a la base de datos", "intento", attempt, "err", err)
		time.Sleep(time.Second)
	}
	if err := db.Migrate(ctx, pool, migrations.Files); err != nil {
		return err
	}

	authService := auth.NewService(pool, auth.SMTPMailer{Config: cfg.SMTP}, cfg.AppURL, cfg.SecureCookies())
	server := &api.Server{DB: pool, Auth: authService}
	mux := http.NewServeMux()
	mux.Handle("/api/", server.Handler())
	if files := web.Files(); files != nil {
		mux.Handle("/", web.Handler(files))
	}

	srv := &http.Server{Addr: cfg.Addr, Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	errc := make(chan error, 1)
	go func() { errc <- srv.ListenAndServe() }()
	slog.Info("swim-app escuchando", "addr", cfg.Addr, "web", web.Files() != nil)

	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	slog.Info("apagando")
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	err = srv.Shutdown(shutdown)
	authService.WaitForMail()
	return err
}

func createUser(args []string) error {
	fs := flag.NewFlagSet("user create", flag.ContinueOnError)
	email := fs.String("email", "", "correo de la cuenta")
	name := fs.String("name", "", "nombre que se muestra")
	if err := fs.Parse(args); err != nil {
		return err
	}
	address, err := auth.NormalizeEmail(*email)
	if err != nil || strings.TrimSpace(*name) == "" {
		return errors.New("Indica --email válido y --name")
	}
	password, err := io.ReadAll(io.LimitReader(os.Stdin, 1024))
	if err != nil {
		return err
	}
	ctx := context.Background()
	_, pool, err := connect(ctx)
	if err != nil {
		return err
	}
	defer pool.Close()
	if err := db.Migrate(ctx, pool, migrations.Files); err != nil {
		return err
	}
	_, err = auth.CreateUser(ctx, pool, address, strings.TrimSpace(*name), strings.TrimRight(string(password), "\r\n"))
	if db.HasCode(err, db.UniqueViolation) {
		return fmt.Errorf("Ya existe una cuenta con el correo %s", address)
	}
	return err
}

func healthcheck() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	_, port, _ := strings.Cut(cfg.Addr, ":")
	client := http.Client{Timeout: 3 * time.Second}
	res, err := client.Get("http://127.0.0.1:" + port + "/api/health")
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("el servidor responde %d", res.StatusCode)
	}
	return nil
}
