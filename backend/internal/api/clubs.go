package api

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"

	"swimapp/internal/auth"
	"swimapp/internal/db"
)

type clubInput struct {
	Body struct {
		Name     string `json:"name"`
		Timezone string `json:"timezone" enum:"America/Santiago,America/Punta_Arenas,Pacific/Easter"`
	}
}

type clubPatchInput struct {
	ClubPath
	Body struct {
		Name string `json:"name"`
	}
}

func (s *Server) clubRoutes(api huma.API) {
	// Alta de clubs. Puede hacerla quien ya administra alguno, y queda como
	// administrador del nuevo. El primero de todos se crea desde la terminal
	// (README).
	register(api, http.MethodPost, "/api/clubs", 201, huma.Middlewares{needUser(api)}, func(ctx context.Context, in *clubInput) (*idOutput, error) {
		if err := checkName(&in.Body.Name); err != nil {
			return nil, err
		}
		user, _ := auth.UserFrom(ctx)
		var fullName, clubID string
		err := s.DB.QueryRow(ctx, `
			select full_name from members where user_id = $1 and role = 'admin' and active limit 1`, user.ID).Scan(&fullName)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, fail(http.StatusForbidden, "Solo quien administra un club puede crear otro")
		} else if err != nil {
			return nil, err
		}
		err = db.Tx(ctx, s.DB, func(tx pgx.Tx) error {
			err := tx.QueryRow(ctx, `insert into clubs (name, timezone) values ($1, $2) returning id`,
				in.Body.Name, in.Body.Timezone).Scan(&clubID)
			if err != nil {
				return err
			}
			_, err = tx.Exec(ctx, `insert into members (club_id, user_id, role, full_name) values ($1, $2, 'admin', $3)`,
				clubID, user.ID, fullName)
			return err
		})
		if err != nil {
			return nil, err
		}
		return idOf(clubID), nil
	})

	clubRoute(s, api, http.MethodPatch, "", 200, adminOnly, func(ctx context.Context, in *clubPatchInput) (*idOutput, error) {
		if err := checkName(&in.Body.Name); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		if _, err := s.DB.Exec(ctx, `update clubs set name = $1 where id = $2`, in.Body.Name, club.ID); err != nil {
			return nil, err
		}
		return idOf(club.ID), nil
	})
}
