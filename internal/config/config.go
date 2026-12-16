// Package config lee la configuración de las variables de entorno. Los valores
// por defecto sirven para desarrollar en local con docker compose.
package config

import (
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	// Addr es donde escucha el servidor, p. ej. ":8090".
	Addr        string
	DatabaseURL string
	// AppURL es la dirección de la web que ve el navegador. Se usa en los
	// enlaces de los correos y decide si la cookie lleva Secure.
	AppURL string
	SMTP   SMTP
}

type SMTP struct {
	Host     string
	Port     int
	User     string
	Password string
	From     string
	// TLS exige STARTTLS. Mailpit en local no lo usa.
	TLS bool
}

func Load() (Config, error) {
	c := Config{
		Addr:        env("ADDR", ":8090"),
		DatabaseURL: env("DATABASE_URL", "postgres://swim:swim@localhost:5435/swim?sslmode=disable"),
		AppURL:      strings.TrimRight(env("APP_URL", "http://localhost:8090"), "/"),
		SMTP: SMTP{
			Host:     env("SMTP_HOST", "localhost"),
			User:     os.Getenv("SMTP_USER"),
			Password: os.Getenv("SMTP_PASSWORD"),
			From:     env("SMTP_FROM", "Swim-App <no-responder@swim-app.local>"),
			TLS:      os.Getenv("SMTP_TLS") == "true",
		},
	}
	port, err := strconv.Atoi(env("SMTP_PORT", "1035"))
	if err != nil {
		return c, fmt.Errorf("SMTP_PORT no es un número: %w", err)
	}
	c.SMTP.Port = port
	if u, err := url.Parse(c.AppURL); err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return c, fmt.Errorf("APP_URL debe ser una dirección http(s) completa, no %q", c.AppURL)
	}
	return c, nil
}

// SecureCookies indica si la web va por HTTPS: entonces la cookie de sesión
// solo viaja cifrada.
func (c Config) SecureCookies() bool { return strings.HasPrefix(c.AppURL, "https://") }

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
