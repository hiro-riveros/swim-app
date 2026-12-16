package auth

import (
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestLimiteDeIntentos(t *testing.T) {
	now := time.Now()
	l := newLimiter(2, time.Minute)
	l.now = func() time.Time { return now }

	if !l.take("a") || !l.take("a") || l.take("a") {
		t.Fatal("debía permitir dos intentos y rechazar el tercero")
	}
	if !l.take("b") {
		t.Error("otra persona no debía quedar bloqueada")
	}
	now = now.Add(time.Minute)
	if !l.take("a") {
		t.Error("al acabar la ventana debía permitir de nuevo")
	}
	l.undo("a")
	if !l.take("a") || !l.take("a") || l.take("a") {
		t.Error("un intento devuelto no debía contar")
	}
}

func TestLimiteConPeticionesALaVez(t *testing.T) {
	l := newLimiter(5, time.Minute)
	var allowed atomic.Int32
	var wg sync.WaitGroup
	for range 100 {
		wg.Go(func() {
			if l.take("a") {
				allowed.Add(1)
			}
		})
	}
	wg.Wait()
	if allowed.Load() != 5 {
		t.Errorf("se permitieron %d intentos, debían ser 5", allowed.Load())
	}
}
