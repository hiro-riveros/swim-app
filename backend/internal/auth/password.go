package auth

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"sync"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"
)

// Parámetros de argon2id: el mínimo que recomienda OWASP (19 MiB, 2 pasadas).
const (
	argonMemory  = 19 * 1024
	argonTime    = 2
	argonThreads = 1
	argonKeyLen  = 32
	saltLen      = 16

	MinPasswordLen = 10
	// Un tope evita que una clave enorme sirva para cargar el servidor.
	maxPasswordLen = 128
)

var ErrWeakPassword = fmt.Errorf("La clave debe tener entre %d y %d caracteres", MinPasswordLen, maxPasswordLen)

var b64 = base64.RawStdEncoding

// CheckPassword comprueba la longitud de una clave nueva.
func CheckPassword(password string) error {
	if n := utf8.RuneCountInString(password); n < MinPasswordLen || n > maxPasswordLen {
		return ErrWeakPassword
	}
	return nil
}

// HashPassword cifra la clave con argon2id y la devuelve en formato PHC:
// $argon2id$v=19$m=19456,t=2,p=1$<sal>$<hash>
func HashPassword(password string) (string, error) {
	if err := CheckPassword(password); err != nil {
		return "", err
	}
	salt := make([]byte, saltLen)
	rand.Read(salt)
	key := argon2.IDKey([]byte(password), salt, argonTime, argonMemory, argonThreads, argonKeyLen)
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s",
		argon2.Version, argonMemory, argonTime, argonThreads, b64.EncodeToString(salt), b64.EncodeToString(key)), nil
}

var errBadHash = errors.New("hash de clave con formato desconocido")

// VerifyPassword compara en tiempo constante una clave con su hash.
func VerifyPassword(encoded, password string) (bool, error) {
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[1] != "argon2id" || parts[2] != fmt.Sprintf("v=%d", argon2.Version) {
		return false, errBadHash
	}
	var memory, time uint32
	var threads uint8
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &memory, &time, &threads); err != nil {
		return false, errBadHash
	}
	salt, err := b64.DecodeString(parts[4])
	if err != nil {
		return false, errBadHash
	}
	key, err := b64.DecodeString(parts[5])
	if err != nil || len(key) == 0 {
		return false, errBadHash
	}
	if utf8.RuneCountInString(password) > maxPasswordLen {
		return false, nil
	}
	got := argon2.IDKey([]byte(password), salt, time, memory, threads, uint32(len(key)))
	return subtle.ConstantTimeCompare(got, key) == 1, nil
}

// dummyHash se compara cuando el correo no existe o no tiene clave: así el
// login tarda lo mismo y no revela qué cuentas hay.
var dummyHash = sync.OnceValue(func() string {
	h, err := HashPassword("clave-que-nadie-tiene")
	if err != nil {
		panic(err)
	}
	return h
})
