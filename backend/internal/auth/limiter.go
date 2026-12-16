package auth

import (
	"sync"
	"time"
)

// limiter cuenta intentos por clave (correo o IP) en ventanas fijas. Vive en
// memoria: basta con una sola instancia del servidor.
type limiter struct {
	mu     sync.Mutex
	max    int
	window time.Duration
	now    func() time.Time
	hits   map[string]*bucket
}

type bucket struct {
	count   int
	resetAt time.Time
}

func newLimiter(max int, window time.Duration) *limiter {
	return &limiter{max: max, window: window, now: time.Now, hits: map[string]*bucket{}}
}

// take anota un intento y dice si se permite. Comprobar y contar van juntos:
// varias peticiones a la vez no pueden pasar del máximo.
func (l *limiter) take(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	if len(l.hits) > 10_000 {
		for k, b := range l.hits {
			if !now.Before(b.resetAt) {
				delete(l.hits, k)
			}
		}
	}
	b := l.hits[key]
	if b == nil || !now.Before(b.resetAt) {
		b = &bucket{resetAt: now.Add(l.window)}
		l.hits[key] = b
	}
	if b.count >= l.max {
		return false
	}
	b.count++
	return true
}

// undo devuelve un intento que no debe contar.
func (l *limiter) undo(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if b := l.hits[key]; b != nil && b.count > 0 {
		b.count--
	}
}
