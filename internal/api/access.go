package api

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"swimapp/internal/auth"
	"swimapp/internal/db"
)

type OK struct {
	OK bool `json:"ok"`
}

type okOutput struct{ Body OK }

var done = &okOutput{Body: OK{OK: true}}

type Membership struct {
	ClubID   string `json:"clubId"`
	ClubName string `json:"clubName"`
	Timezone string `json:"timezone"`
	MemberID string `json:"memberId"`
	FullName string `json:"fullName"`
	Role     string `json:"role" enum:"admin,coach,swimmer"`
}

type meOutput struct {
	Body struct {
		User        auth.User    `json:"user"`
		Memberships []Membership `json:"memberships"`
	}
}

type signInInput struct {
	Body struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
}

type signInOutput struct {
	SetCookie string `header:"Set-Cookie"`
	Body      struct {
		User auth.User `json:"user"`
	}
}

type signOutOutput struct {
	SetCookie string `header:"Set-Cookie"`
	Body      OK
}

type resetRequestInput struct {
	Body struct {
		Email string `json:"email"`
	}
}

type resetInput struct {
	Body struct {
		Token       string `json:"token"`
		NewPassword string `json:"newPassword"`
	}
}

func (s *Server) accessRoutes(api huma.API) {
	register(api, http.MethodGet, "/api/health", 200, nil, func(ctx context.Context, _ *struct{}) (*okOutput, error) {
		if _, err := s.DB.Exec(ctx, "select 1"); err != nil {
			return nil, err
		}
		return done, nil
	})

	register(api, http.MethodGet, "/api/me", 200, huma.Middlewares{needUser(api)}, func(ctx context.Context, _ *struct{}) (*meOutput, error) {
		user, _ := auth.UserFrom(ctx)
		rows, err := db.All[Membership](ctx, s.DB, `
			select c.id as "clubId", c.name as "clubName", c.timezone, m.id as "memberId",
			       m.full_name as "fullName", m.role::text as role
			from members m join clubs c on c.id = m.club_id
			where m.user_id = $1 and m.active
			order by c.name`, user.ID)
		if err != nil {
			return nil, err
		}
		out := &meOutput{}
		out.Body.User, out.Body.Memberships = user, rows
		return out, nil
	})

	register(api, http.MethodPost, "/api/auth/sign-in", 200, nil, func(ctx context.Context, in *signInInput) (*signInOutput, error) {
		user, token, err := s.Auth.SignIn(ctx, in.Body.Email, in.Body.Password, auth.IPFrom(ctx))
		switch {
		case errors.Is(err, auth.ErrInvalidCredentials):
			return nil, fail(http.StatusUnauthorized, err.Error())
		case errors.Is(err, auth.ErrTooManyAttempts):
			return nil, fail(http.StatusTooManyRequests, err.Error())
		case err != nil:
			return nil, err
		}
		out := &signInOutput{SetCookie: s.Auth.Cookie(token).String()}
		out.Body.User = user
		return out, nil
	})

	register(api, http.MethodPost, "/api/auth/sign-out", 200, nil, func(ctx context.Context, _ *struct{}) (*signOutOutput, error) {
		if token := auth.TokenFrom(ctx); token != "" {
			if err := s.Auth.SignOut(ctx, token); err != nil {
				return nil, err
			}
		}
		return &signOutOutput{SetCookie: s.Auth.ExpiredCookie().String(), Body: OK{OK: true}}, nil
	})

	register(api, http.MethodPost, "/api/auth/request-password-reset", 200, nil, func(ctx context.Context, in *resetRequestInput) (*okOutput, error) {
		email, err := auth.NormalizeEmail(in.Body.Email)
		if err != nil {
			return nil, badRequest(err.Error())
		}
		switch err := s.Auth.RequestReset(ctx, email, auth.IPFrom(ctx)); {
		case errors.Is(err, auth.ErrTooManyAttempts):
			return nil, fail(http.StatusTooManyRequests, err.Error())
		case err != nil:
			return nil, err
		}
		return done, nil
	})

	register(api, http.MethodPost, "/api/auth/reset-password", 200, nil, func(ctx context.Context, in *resetInput) (*okOutput, error) {
		switch err := s.Auth.ResetPassword(ctx, in.Body.Token, in.Body.NewPassword); {
		case errors.Is(err, auth.ErrWeakPassword), errors.Is(err, auth.ErrInvalidReset):
			return nil, badRequest(err.Error())
		case err != nil:
			return nil, err
		}
		return done, nil
	})
}
