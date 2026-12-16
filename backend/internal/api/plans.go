package api

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"slices"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"

	"swimapp/internal/db"
)

type PlanWorkout struct {
	ID          string  `json:"id"`
	Week        int     `json:"week"`
	Day         int     `json:"day"`
	Title       string  `json:"title"`
	Description *string `json:"description"`
	DistanceM   int     `json:"distanceM"`
	DoneBy      int     `json:"doneBy" doc:"Cuántos nadadores lo han hecho ya"`
}

type PlanFollower struct {
	MemberID string `json:"memberId"`
	FullName string `json:"fullName"`
}

type Plan struct {
	ID        string         `json:"id"`
	Name      string         `json:"name"`
	Goal      *string        `json:"goal"`
	LevelID   *string        `json:"levelId"`
	LevelName *string        `json:"levelName"`
	Archived  bool           `json:"archived"`
	Weeks     int            `json:"weeks"`
	Workouts  []PlanWorkout  `json:"workouts"`
	Assigned  []PlanFollower `json:"assigned"`
}

type WorkoutInput struct {
	// Solo al editar: los que ya existen conservan su identificador y su historial.
	ID          *string `json:"id,omitempty"`
	Week        int     `json:"week" minimum:"1" maximum:"52"`
	Day         int     `json:"day" minimum:"1" maximum:"7"`
	Title       string  `json:"title"`
	Description *string `json:"description,omitempty" nullable:"true"`
	DistanceM   int     `json:"distanceM" minimum:"0" maximum:"20000"`
}

type planBody struct {
	Name     string         `json:"name"`
	LevelID  *string        `json:"levelId,omitempty" nullable:"true"`
	Goal     *string        `json:"goal,omitempty" nullable:"true"`
	Workouts []WorkoutInput `json:"workouts" maxItems:"364"`
}

func (p *planBody) check() error {
	if err := first(checkName(&p.Name), bodyIDs(p.LevelID), checkText(p.Goal, 500)); err != nil {
		return err
	}
	if len(p.Workouts) == 0 {
		return badRequest("Añade al menos un entrenamiento")
	}
	days := map[[2]int]bool{}
	seen := map[string]bool{}
	for i := range p.Workouts {
		w := &p.Workouts[i]
		if err := first(bodyIDs(w.ID), checkName(&w.Title), checkText(w.Description, 1000)); err != nil {
			return err
		}
		if days[[2]int{w.Week, w.Day}] {
			return badRequest("Hay dos entrenamientos en la misma semana y día")
		}
		days[[2]int{w.Week, w.Day}] = true
		if w.ID != nil {
			if seen[*w.ID] {
				return badRequest("Hay un entrenamiento repetido")
			}
			seen[*w.ID] = true
		}
	}
	return nil
}

type planInput struct {
	ClubPath
	Body planBody
}

type PlanPath struct {
	ClubPath
	ID string `path:"id"`
}

type planPutInput struct {
	PlanPath
	Body planBody
}

type planPatchInput struct {
	PlanPath
	Body struct {
		Archived bool `json:"archived"`
	}
}

type planAssignInput struct {
	PlanPath
	Body struct {
		MemberIDs []string `json:"memberIds" maxItems:"200"`
		StartsOn  string   `json:"startsOn"`
	}
}

type planAssignOutput struct {
	Body struct {
		Assigned int `json:"assigned"`
	}
}

type planUnassignInput struct {
	PlanPath
	MemberID string `path:"memberId"`
}

// Los entrenamientos van en una sola orden, como JSON.
const workoutRows = `jsonb_to_recordset(@workouts::jsonb)
	as v (id uuid, week smallint, day smallint, title text, description text, "distanceM" integer)`

const insertWorkouts = `
	insert into plan_workouts (club_id, plan_id, week, day, title, description, distance_m)
	select @club, @plan, v.week, v.day, v.title, v.description, v."distanceM" from ` + workoutRows

func (s *Server) planRoutes(api huma.API) {
	clubRoute(s, api, http.MethodGet, "/plans", 200, staff, func(ctx context.Context, _ *ClubPath) (*listOutput[Plan], error) {
		club, _ := clubFrom(ctx)
		rows, err := db.All[Plan](ctx, s.DB, `
			select p.id, p.name, p.goal, p.level_id as "levelId", l.name as "levelName", p.archived,
				(select coalesce(max(week), 0) from plan_workouts w where w.plan_id = p.id) as weeks,
				(select coalesce(json_agg(json_build_object('id', w.id, 'week', w.week, 'day', w.day, 'title', w.title,
				    'description', w.description, 'distanceM', w.distance_m,
				    'doneBy', (select count(distinct t.member_id) from attendance t where t.plan_workout_id = w.id))
				    order by w.week, w.day), '[]'::json)
				 from plan_workouts w where w.plan_id = p.id) as workouts,
				(select coalesce(json_agg(json_build_object('memberId', m.id, 'fullName', m.full_name)
				    order by m.full_name), '[]'::json)
				 from plan_assignments a join members m on m.id = a.member_id
				 where a.plan_id = p.id and a.ended_on is null) as assigned
			from training_plans p left join levels l on l.id = p.level_id
			where p.club_id = $1
			order by l.position nulls last, p.name`, club.ID)
		return &listOutput[Plan]{Body: rows}, err
	})

	clubRoute(s, api, http.MethodPost, "/plans", 201, staff, func(ctx context.Context, in *planInput) (*idOutput, error) {
		if err := in.Body.check(); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		var id string
		err := db.Tx(ctx, s.DB, func(tx pgx.Tx) error {
			err := tx.QueryRow(ctx, `
				insert into training_plans (club_id, name, goal, level_id) values ($1, $2, $3, $4) returning id`,
				club.ID, in.Body.Name, in.Body.Goal, in.Body.LevelID).Scan(&id)
			if err != nil {
				return err
			}
			_, err = tx.Exec(ctx, insertWorkouts, pgx.NamedArgs{"club": club.ID, "plan": id, "workouts": in.Body.Workouts})
			return err
		})
		return idOf(id), err
	})

	// Cambia el plan sin perder lo hecho: cada entrenamiento se actualiza en su sitio.
	clubRoute(s, api, http.MethodPut, "/plans/{id}", 200, staff, func(ctx context.Context, in *planPutInput) (*idOutput, error) {
		if err := first(ids("Plan", &in.ID), in.Body.check()); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		return idOf(in.ID), db.Tx(ctx, s.DB, func(tx pgx.Tx) error { return updatePlan(ctx, tx, club.ID, in.ID, in.Body) })
	})

	// Archivar deja el plan sin seguidores y conserva lo que cada uno hizo.
	clubRoute(s, api, http.MethodPatch, "/plans/{id}", 200, staff, func(ctx context.Context, in *planPatchInput) (*idOutput, error) {
		if err := ids("Plan", &in.ID); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		return idOf(in.ID), db.Tx(ctx, s.DB, func(tx pgx.Tx) error {
			if _, err := lockPlan(ctx, tx, club.ID, in.ID); err != nil {
				return err
			}
			_, err := tx.Exec(ctx, `update training_plans set archived = $1 where id = $2`, in.Body.Archived, in.ID)
			if err != nil || !in.Body.Archived {
				return err
			}
			_, err = tx.Exec(ctx, `update plan_assignments set ended_on = $1 where plan_id = $2 and ended_on is null`,
				club.today(), in.ID)
			return err
		})
	})

	clubRoute(s, api, http.MethodDelete, "/plans/{id}", 200, staff, func(ctx context.Context, in *PlanPath) (*idOutput, error) {
		if err := ids("Plan", &in.ID); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		id, err := returningID(ctx, s.DB, "Plan", `delete from training_plans where club_id = @club and id = @id returning id`,
			pgx.NamedArgs{"club": club.ID, "id": in.ID})
		if db.HasCode(err, db.ForeignKeyViolation) {
			return nil, conflict("Ya hay entrenamientos hechos con este plan: archívalo en vez de eliminarlo")
		}
		return idOf(id), err
	})

	// Cada nadador sigue un plan a la vez: asignar uno nuevo cierra el anterior.
	clubRoute(s, api, http.MethodPost, "/plans/{id}/assignments", 201, staff, func(ctx context.Context, in *planAssignInput) (*planAssignOutput, error) {
		if err := ids("Plan", &in.ID); err != nil {
			return nil, err
		}
		if len(in.Body.MemberIDs) == 0 {
			return nil, badRequest("Elige al menos un nadador")
		}
		memberIDs, err := idList(in.Body.MemberIDs)
		if err := first(err, checkDates(in.Body.StartsOn)); err != nil {
			return nil, err
		}
		club, me := clubFrom(ctx)
		args := pgx.NamedArgs{
			"club": club.ID, "plan": in.ID, "members": memberIDs, "startsOn": in.Body.StartsOn, "me": me.ID,
		}
		out := &planAssignOutput{}
		out.Body.Assigned = len(memberIDs)
		return out, db.Tx(ctx, s.DB, func(tx pgx.Tx) error {
			archived, err := lockPlan(ctx, tx, club.ID, in.ID)
			if err != nil {
				return err
			}
			if archived {
				return conflict("Este plan está archivado: recupéralo antes de asignarlo")
			}
			swimmers, err := db.All[ID](ctx, tx, `
				select id from members
				where club_id = @club and role = 'swimmer' and id = any(@members::uuid[])
				order by id for update`, args)
			if err != nil {
				return err
			}
			if len(swimmers) != len(memberIDs) {
				return badRequest("Solo se pueden asignar planes a nadadores del club")
			}
			_, err = tx.Exec(ctx, `
				update plan_assignments set ended_on = @startsOn
				where club_id = @club and member_id = any(@members::uuid[]) and ended_on is null`, args)
			if err != nil {
				return err
			}
			_, err = tx.Exec(ctx, `
				insert into plan_assignments (club_id, plan_id, member_id, starts_on, assigned_by)
				select @club, @plan, m, @startsOn, @me from unnest(@members::uuid[]) m`, args)
			return err
		})
	})

	clubRoute(s, api, http.MethodDelete, "/plans/{id}/assignments/{memberId}", 200, staff, func(ctx context.Context, in *planUnassignInput) (*idOutput, error) {
		if err := ids("Nadador", &in.ID, &in.MemberID); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		id, err := returningID(ctx, s.DB, "Nadador", `
			update plan_assignments set ended_on = @today
			where club_id = @club and plan_id = @plan and member_id = @member and ended_on is null returning id`,
			pgx.NamedArgs{"club": club.ID, "plan": in.ID, "member": in.MemberID, "today": club.today()})
		return idOf(id), err
	})
}

// lockPlan bloquea el plan (las ediciones, los archivados y las asignaciones van
// de una en una) y dice si está archivado.
func lockPlan(ctx context.Context, tx pgx.Tx, clubID, id string) (archived bool, err error) {
	err = tx.QueryRow(ctx, `select archived from training_plans where club_id = $1 and id = $2 for update`, clubID, id).
		Scan(&archived)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, notFound("Plan")
	}
	return archived, err
}

func updatePlan(ctx context.Context, tx pgx.Tx, clubID, id string, p planBody) error {
	if _, err := lockPlan(ctx, tx, clubID, id); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `update training_plans set name = $1, goal = $2, level_id = $3 where id = $4`,
		p.Name, p.Goal, p.LevelID, id)
	if err != nil {
		return err
	}

	type row struct {
		ID, Title string
		Week, Day int
	}
	current, err := db.All[row](ctx, tx, `select id, title, week, day from plan_workouts where plan_id = $1 order by week, day`, id)
	if err != nil {
		return err
	}
	kept, added := []WorkoutInput{}, []WorkoutInput{}
	for _, w := range p.Workouts {
		if w.ID == nil {
			added = append(added, w)
			continue
		}
		if !slices.ContainsFunc(current, func(old row) bool { return old.ID == *w.ID }) {
			return conflict("Otra persona cambió este plan. Ciérralo y vuelve a abrirlo.")
		}
		kept = append(kept, w)
	}
	for _, old := range current {
		if slices.ContainsFunc(kept, func(w WorkoutInput) bool { return *w.ID == old.ID }) {
			continue
		}
		_, err := tx.Exec(ctx, `delete from plan_workouts where id = $1`, old.ID)
		if db.HasCode(err, db.ForeignKeyViolation) {
			return conflict(fmt.Sprintf("«%s» (semana %d, día %d) ya lo hizo alguien y no se puede quitar", old.Title, old.Week, old.Day))
		} else if err != nil {
			return err
		}
	}
	// En una sola orden, para que dos entrenamientos puedan intercambiar su día.
	_, err = tx.Exec(ctx, `
		update plan_workouts w
		set week = v.week, day = v.day, title = v.title, description = v.description, distance_m = v."distanceM"
		from `+workoutRows+`
		where w.id = v.id and w.plan_id = @plan`, pgx.NamedArgs{"plan": id, "workouts": kept})
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, insertWorkouts, pgx.NamedArgs{"club": clubID, "plan": id, "workouts": added})
	return err
}
