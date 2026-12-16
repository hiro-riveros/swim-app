package auth

import (
	"errors"
	"strings"
	"testing"
)

func TestHashYVerificacion(t *testing.T) {
	const password = "contraseña-larga"
	hash, err := HashPassword(password)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(hash, "$argon2id$v=19$m=19456,t=2,p=1$") {
		t.Fatalf("formato inesperado: %s", hash)
	}
	if otro, _ := HashPassword(password); otro == hash {
		t.Error("dos hashes de la misma clave deben llevar sal distinta")
	}
	for clave, quiere := range map[string]bool{
		password:                 true,
		"Contraseña-larga":       false,
		"":                       false,
		strings.Repeat("a", 500): false,
	} {
		if ok, err := VerifyPassword(hash, clave); err != nil || ok != quiere {
			t.Errorf("VerifyPassword(%.20q) = %v, %v; quería %v", clave, ok, err, quiere)
		}
	}
}

func TestHashMalFormado(t *testing.T) {
	for _, hash := range []string{"", "texto plano", "$argon2id$v=19$m=19456,t=2,p=1$sal", "$argon2id$v=19$m=19456,t=2,p=1$$", "$bcrypt$v=19$m=1,t=1,p=1$YQ$YQ"} {
		if ok, err := VerifyPassword(hash, "da-igual-cual"); ok || err == nil {
			t.Errorf("VerifyPassword(%q) debía fallar", hash)
		}
	}
}

func TestLongitudDeClave(t *testing.T) {
	// Cuentan los caracteres, no los bytes: diez eñes valen.
	for clave, valida := range map[string]bool{
		"123456789": false, "1234567890": true, strings.Repeat("ñ", 9): false, strings.Repeat("ñ", 10): true,
		strings.Repeat("a", 128): true, strings.Repeat("a", 129): false,
	} {
		if err := CheckPassword(clave); (err == nil) != valida || (err != nil && !errors.Is(err, ErrWeakPassword)) {
			t.Errorf("CheckPassword(%.12q…, %d bytes) = %v", clave, len(clave), err)
		}
	}
}
