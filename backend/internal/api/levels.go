package api

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"

	"swimapp/internal/db"
)

type Skill struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type Level struct {
	ID     string  `json:"id"`
	Name   string  `json:"name"`
	Skills []Skill `json:"skills"`
}

type levelInput struct {
	ClubPath
	Body struct {
		Name string `json:"name"`
	}
}

type LevelPath struct {
	ClubPath
	ID string `path:"id"`
}

type levelPatchInput struct {
	LevelPath
	Body struct {
		Name string `json:"name"`
	}
}

type levelOrder struct {
	IDs []string `json:"ids" minItems:"1" maxItems:"100"`
}

type levelOrderInput struct {
	ClubPath
	Body levelOrder
}

type levelOrderOutput struct{ Body levelOrder }

type SkillPath struct {
	ClubPath
	SkillID string `path:"skillId"`
}

type skillPatchInput struct {
	SkillPath
	Body struct {
		Name string `json:"name"`
	}
}

func (s *Server) levelRoutes(api huma.API) {
	clubRoute(s, api, http.MethodGet, "/levels", 200, anyone, func(ctx context.Context, _ *ClubPath) (*listOutput[Level], error) {
		club, _ := clubFrom(ctx)
		rows, err := db.All[Level](ctx, s.DB, `
			select l.id, l.name, (
				select coalesce(json_agg(json_build_object('id', k.id, 'name', k.name) order by k.position), '[]'::json)
				from skills k where k.level_id = l.id) as skills
			from levels l where l.club_id = $1
			order by l.position`, club.ID)
		return &listOutput[Level]{Body: rows}, err
	})

	clubRoute(s, api, http.MethodPost, "/levels", 201, adminOnly, func(ctx context.Context, in *levelInput) (*idOutput, error) {
		if err := checkName(&in.Body.Name); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		id, err := returningID(ctx, s.DB, "Nivel", `
			insert into levels (club_id, name, position)
			values (@club, @name, (select coalesce(max(position), 0) + 1 from levels where club_id = @club))
			returning id`, pgx.NamedArgs{"club": club.ID, "name": in.Body.Name})
		return idOf(id), err
	})

	// Recibe todos los niveles del club, del más inicial al más avanzado.
	clubRoute(s, api, http.MethodPut, "/levels/order", 200, adminOnly, func(ctx context.Context, in *levelOrderInput) (*levelOrderOutput, error) {
		club, _ := clubFrom(ctx)
		order, err := idList(in.Body.IDs)
		if err != nil {
			return nil, err
		}
		err = db.Tx(ctx, s.DB, func(tx pgx.Tx) error {
			current, err := db.All[ID](ctx, tx, `select id from levels where club_id = $1 for update`, club.ID)
			if err != nil {
				return err
			}
			missing := slices.ContainsFunc(current, func(l ID) bool { return !slices.Contains(order, l.ID) })
			if len(current) != len(in.Body.IDs) || missing {
				return badRequest("Los niveles han cambiado. Recarga la página y ordénalos de nuevo.")
			}
			_, err = tx.Exec(ctx, `
				update levels l set position = o.position
				from unnest($1::uuid[]) with ordinality o (id, position)
				where l.id = o.id and l.club_id = $2`, order, club.ID)
			return err
		})
		return &levelOrderOutput{Body: levelOrder{IDs: order}}, err
	})

	clubRoute(s, api, http.MethodPatch, "/levels/{id}", 200, adminOnly, func(ctx context.Context, in *levelPatchInput) (*idOutput, error) {
		if err := first(ids("Nivel", &in.ID), checkName(&in.Body.Name)); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		id, err := returningID(ctx, s.DB, "Nivel", `
			update levels set name = @name where club_id = @club and id = @id returning id`,
			pgx.NamedArgs{"club": club.ID, "id": in.ID, "name": in.Body.Name})
		return idOf(id), err
	})

	// Solo si no se usa: borrar un nivel usado quitaría objetivos logrados e historial.
	clubRoute(s, api, http.MethodDelete, "/levels/{id}", 200, adminOnly, func(ctx context.Context, in *LevelPath) (*idOutput, error) {
		if err := ids("Nivel", &in.ID); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		return idOf(in.ID), db.Tx(ctx, s.DB, func(tx pgx.Tx) error { return deleteLevel(ctx, tx, club.ID, in.ID) })
	})

	clubRoute(s, api, http.MethodPost, "/levels/{id}/skills", 201, adminOnly, func(ctx context.Context, in *levelPatchInput) (*idOutput, error) {
		if err := first(ids("Nivel", &in.ID), checkName(&in.Body.Name)); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		id, err := returningID(ctx, s.DB, "Nivel", `
			insert into skills (club_id, level_id, name, position)
			values (@club, @level, @name, (select coalesce(max(position), 0) + 1 from skills where level_id = @level))
			returning id`, pgx.NamedArgs{"club": club.ID, "level": in.ID, "name": in.Body.Name})
		return idOf(id), err
	})

	clubRoute(s, api, http.MethodPatch, "/levels/skills/{skillId}", 200, adminOnly, func(ctx context.Context, in *skillPatchInput) (*idOutput, error) {
		if err := first(ids("Objetivo", &in.SkillID), checkName(&in.Body.Name)); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		id, err := returningID(ctx, s.DB, "Objetivo", `
			update skills set name = @name where club_id = @club and id = @id returning id`,
			pgx.NamedArgs{"club": club.ID, "id": in.SkillID, "name": in.Body.Name})
		return idOf(id), err
	})

	clubRoute(s, api, http.MethodDelete, "/levels/skills/{skillId}", 200, adminOnly, func(ctx context.Context, in *SkillPath) (*idOutput, error) {
		if err := ids("Objetivo", &in.SkillID); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		id, err := returningID(ctx, s.DB, "Objetivo", `
			delete from skills where club_id = @club and id = @id returning id`,
			pgx.NamedArgs{"club": club.ID, "id": in.SkillID})
		return idOf(id), err
	})
}

func deleteLevel(ctx context.Context, tx pgx.Tx, clubID, id string) error {
	// El bloqueo impide que alguien empiece a usarlo mientras se comprueba.
	var name string
	err := tx.QueryRow(ctx, `select name from levels where club_id = $1 and id = $2 for update`, clubID, id).Scan(&name)
	if errors.Is(err, pgx.ErrNoRows) {
		return notFound("Nivel")
	} else if err != nil {
		return err
	}
	var people, classes, plans int
	var history bool
	err = tx.QueryRow(ctx, `
		select (select count(*) from members where level_id = $1),
		       (select count(*) from classes where level_id = $1),
		       (select count(*) from training_plans where level_id = $1),
		       exists (select 1 from level_changes where level_id = $1)
		         or exists (select 1 from member_skills ms join skills k on k.id = ms.skill_id where k.level_id = $1)`, id).
		Scan(&people, &classes, &plans, &history)
	if err != nil {
		return err
	}
	var uses []string
	for _, u := range []struct {
		n         int
		one, many string
	}{{people, "nadador", "nadadores"}, {classes, "clase", "clases"}, {plans, "plan", "planes"}} {
		switch {
		case u.n == 1:
			uses = append(uses, "1 "+u.one)
		case u.n > 1:
			uses = append(uses, fmt.Sprintf("%d %s", u.n, u.many))
		}
	}
	if len(uses) > 0 {
		return conflict(fmt.Sprintf("«%s» está en uso: %s", name, strings.Join(uses, ", ")))
	}
	if history {
		return conflict(fmt.Sprintf("«%s» aparece en el historial de sus nadadores y no se puede eliminar", name))
	}
	_, err = tx.Exec(ctx, `delete from levels where id = $1`, id)
	return err
}
