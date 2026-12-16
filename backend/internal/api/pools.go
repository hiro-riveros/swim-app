package api

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"

	"swimapp/internal/db"
)

type Lane struct {
	ID     string `json:"id"`
	Number int    `json:"number"`
}

type Pool struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	LengthM  int    `json:"lengthM"`
	OpensAt  string `json:"opensAt"`
	ClosesAt string `json:"closesAt"`
	Lanes    []Lane `json:"lanes"`
}

type poolBody struct {
	Name      string `json:"name"`
	LengthM   int    `json:"lengthM" minimum:"10" maximum:"50"`
	OpensAt   string `json:"opensAt"`
	ClosesAt  string `json:"closesAt"`
	LaneCount int    `json:"laneCount" minimum:"1" maximum:"12"`
}

func (p *poolBody) check() error {
	if err := first(checkName(&p.Name), checkTimes(p.OpensAt, p.ClosesAt)); err != nil {
		return err
	}
	if p.ClosesAt <= p.OpensAt {
		return badRequest("La hora de cierre debe ser posterior a la de apertura")
	}
	return nil
}

type poolInput struct {
	ClubPath
	Body poolBody
}

type PoolPath struct {
	ClubPath
	ID string `path:"id"`
}

type poolPutInput struct {
	PoolPath
	Body poolBody
}

func inUse(what string) error {
	return conflict(what + " tiene clases, actuales o pasadas, y no se puede quitar")
}

const insertLanes = `
	insert into lanes (club_id, pool_id, number)
	select @club, @pool, n from generate_series(1, @lanes::int) n
	on conflict (pool_id, number) do nothing`

func (s *Server) poolRoutes(api huma.API) {
	clubRoute(s, api, http.MethodGet, "/pools", 200, anyone, func(ctx context.Context, _ *ClubPath) (*listOutput[Pool], error) {
		club, _ := clubFrom(ctx)
		rows, err := db.All[Pool](ctx, s.DB, `
			select p.id, p.name, p.length_m as "lengthM",
			       to_char(p.opens_at, 'HH24:MI') as "opensAt", to_char(p.closes_at, 'HH24:MI') as "closesAt", (
				select coalesce(json_agg(json_build_object('id', l.id, 'number', l.number) order by l.number), '[]'::json)
				from lanes l where l.pool_id = p.id) as lanes
			from pools p where p.club_id = $1
			order by p.name`, club.ID)
		return &listOutput[Pool]{Body: rows}, err
	})

	clubRoute(s, api, http.MethodPost, "/pools", 201, adminOnly, func(ctx context.Context, in *poolInput) (*idOutput, error) {
		if err := in.Body.check(); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		var id string
		err := db.Tx(ctx, s.DB, func(tx pgx.Tx) error {
			err := tx.QueryRow(ctx, `
				insert into pools (club_id, name, length_m, opens_at, closes_at) values ($1, $2, $3, $4, $5) returning id`,
				club.ID, in.Body.Name, in.Body.LengthM, in.Body.OpensAt, in.Body.ClosesAt).Scan(&id)
			if err != nil {
				return err
			}
			_, err = tx.Exec(ctx, insertLanes, pgx.NamedArgs{"club": club.ID, "pool": id, "lanes": in.Body.LaneCount})
			return err
		})
		return idOf(id), err
	})

	clubRoute(s, api, http.MethodPut, "/pools/{id}", 200, adminOnly, func(ctx context.Context, in *poolPutInput) (*idOutput, error) {
		if err := first(ids("Piscina", &in.ID), in.Body.check()); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		return idOf(in.ID), db.Tx(ctx, s.DB, func(tx pgx.Tx) error { return updatePool(ctx, tx, club.ID, in.ID, in.Body) })
	})

	clubRoute(s, api, http.MethodDelete, "/pools/{id}", 200, adminOnly, func(ctx context.Context, in *PoolPath) (*idOutput, error) {
		if err := ids("Piscina", &in.ID); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		id, err := returningID(ctx, s.DB, "Piscina", `delete from pools where club_id = @club and id = @id returning id`,
			pgx.NamedArgs{"club": club.ID, "id": in.ID})
		if db.HasCode(err, db.ForeignKeyViolation) {
			return nil, inUse("Esta piscina")
		}
		return idOf(id), err
	})
}

func updatePool(ctx context.Context, tx pgx.Tx, clubID, id string, p poolBody) error {
	args := pgx.NamedArgs{
		"club": clubID, "pool": id, "name": p.Name, "length": p.LengthM,
		"opens": p.OpensAt, "closes": p.ClosesAt, "lanes": p.LaneCount,
	}
	_, err := returningID(ctx, tx, "Piscina", `
		update pools set name = @name, length_m = @length, opens_at = @opens, closes_at = @closes
		where club_id = @club and id = @pool returning id`, args)
	if err != nil {
		return err
	}

	// Ninguna clase con sesiones por delante puede quedar fuera del horario nuevo.
	var name, start string
	err = tx.QueryRow(ctx, `
		select k.name, to_char(k.start_time, 'HH24:MI') from classes k
		where k.pool_id = @pool
		  and (k.start_time < @opens::time
		    or extract(epoch from k.start_time) / 60 + k.duration_min > extract(epoch from @closes::time) / 60)
		  and exists (select 1 from class_sessions s where s.class_id = k.id and s.starts_at > now())
		order by k.start_time limit 1`, args).Scan(&name, &start)
	if err == nil {
		return conflict(fmt.Sprintf("«%s» empieza a las %s y quedaría fuera del horario", name, start))
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}

	var lane int
	err = tx.QueryRow(ctx, `
		select k.name, l.number from lanes l
		join class_lanes cl on cl.lane_id = l.id join classes k on k.id = cl.class_id
		where l.pool_id = @pool and l.number > @lanes order by l.number, k.name limit 1`, args).Scan(&name, &lane)
	if err == nil {
		return conflict(fmt.Sprintf("«%s» usa la pista %d: cámbiala de pista primero", name, lane))
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}

	_, err = tx.Exec(ctx, `delete from lanes where pool_id = @pool and number > @lanes`, args)
	if db.HasCode(err, db.ForeignKeyViolation) {
		return inUse("Alguna de esas pistas")
	} else if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, insertLanes, args)
	return err
}
