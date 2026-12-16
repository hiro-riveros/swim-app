package api

import (
	"context"
	"errors"
	"maps"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"

	"swimapp/internal/db"
)

type Session struct {
	ID        string   `json:"id"`
	ClassID   string   `json:"classId"`
	ClassName string   `json:"className"`
	LevelName *string  `json:"levelName"`
	PoolID    string   `json:"poolId"`
	PoolName  string   `json:"poolName"`
	CoachID   string   `json:"coachId"`
	CoachName string   `json:"coachName"`
	StartsAt  string   `json:"startsAt" doc:"Instante en UTC"`
	EndsAt    string   `json:"endsAt"`
	Status    string   `json:"status" enum:"scheduled,cancelled"`
	Capacity  int      `json:"capacity"`
	LaneIDs   []string `json:"laneIds"`
	Lanes     []int    `json:"lanes"`
	Enrolled  int      `json:"enrolled"`
	Recorded  int      `json:"recorded"`
}

type sessionListInput struct {
	ClubPath
	Range
	Mine string `query:"mine" enum:"1" doc:"Solo las clases de quien pregunta"`
}

type SessionPath struct {
	ClubPath
	ID string `path:"id"`
}

// NextWorkout es el entrenamiento que le toca hoy a un nadador según su plan.
type NextWorkout struct {
	_         struct{} `nullable:"true"`
	ID        string   `json:"id"`
	Week      int      `json:"week"`
	Day       int      `json:"day"`
	Title     string   `json:"title"`
	DistanceM int      `json:"distanceM"`
}

type RosterEntry struct {
	MemberID      string       `json:"memberId"`
	FullName      string       `json:"fullName"`
	LevelName     *string      `json:"levelName"`
	Status        *string      `json:"status" enum:"present,absent,excused"`
	DistanceM     *int         `json:"distanceM"`
	Effort        *int         `json:"effort"`
	Notes         *string      `json:"notes"`
	PlanWorkoutID *string      `json:"planWorkoutId"`
	Workout       *NextWorkout `json:"workout"`
}

type rosterOutput struct {
	Body struct {
		Session Session       `json:"session"`
		Roster  []RosterEntry `json:"roster"`
	}
}

type AttendanceEntry struct {
	MemberID      string  `json:"memberId"`
	Status        string  `json:"status" enum:"present,absent,excused"`
	DistanceM     *int    `json:"distanceM,omitempty" nullable:"true" minimum:"0" maximum:"20000"`
	Effort        *int    `json:"effort,omitempty" nullable:"true" minimum:"1" maximum:"10"`
	Notes         *string `json:"notes,omitempty" nullable:"true"`
	PlanWorkoutID *string `json:"planWorkoutId,omitempty" nullable:"true"`
}

type attendanceInput struct {
	SessionPath
	Body struct {
		Entries []AttendanceEntry `json:"entries" minItems:"1" maxItems:"200"`
	}
}

type savedOutput struct {
	Body struct {
		Saved int `json:"saved"`
	}
}

// Inscripciones vigentes el día (local) de la sesión `s`. Usa el parámetro @tz.
const enrolledThatDay = `
	e.class_id = s.class_id
	and (s.starts_at at time zone @tz)::date >= e.starts_on
	and (e.ends_on is null or (s.starts_at at time zone @tz)::date < e.ends_on)`

func (s *Server) sessionRoutes(api huma.API) {
	// Agenda. Un nadador solo recibe las clases en las que está inscrito.
	clubRoute(s, api, http.MethodGet, "/sessions", 200, anyone, func(ctx context.Context, in *sessionListInput) (*listOutput[Session], error) {
		if err := in.Range.check(); err != nil {
			return nil, err
		}
		club, me := clubFrom(ctx)
		own := `true`
		switch {
		case me.Role == swimmer:
			own = `exists (select 1 from enrollments e where e.member_id = @me and ` + enrolledThatDay + `)`
		case in.Mine != "":
			own = `s.coach_id = @me`
		}
		rows, err := listSessions(ctx, s.DB, club, `
			s.starts_at >= @from::date::timestamp at time zone @tz
			and s.starts_at < (@to::date + 1)::timestamp at time zone @tz
			and `+own, pgx.NamedArgs{"from": in.From, "to": in.To, "me": me.ID})
		return &listOutput[Session]{Body: rows}, err
	})

	clubRoute(s, api, http.MethodPost, "/sessions/{id}/cancel", 200, adminOnly, func(ctx context.Context, in *SessionPath) (*idOutput, error) {
		if err := ids("Entrenamiento", &in.ID); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		args := pgx.NamedArgs{"club": club.ID, "session": in.ID}
		return idOf(in.ID), db.Tx(ctx, s.DB, func(tx pgx.Tx) error {
			_, err := returningID(ctx, tx, "Entrenamiento", `
				update class_sessions set status = 'cancelled' where club_id = @club and id = @session returning id`, args)
			if err != nil {
				return err
			}
			var taken bool
			err = tx.QueryRow(ctx, `select exists (select 1 from attendance where session_id = @session)`, args).Scan(&taken)
			if err != nil {
				return err
			}
			if taken {
				return conflict("Ya se pasó lista en esta sesión, no se puede cancelar")
			}
			// Libera las pistas.
			_, err = tx.Exec(ctx, `delete from lane_bookings where session_id = @session`, args)
			return err
		})
	})

	clubRoute(s, api, http.MethodPost, "/sessions/{id}/restore", 200, adminOnly, func(ctx context.Context, in *SessionPath) (*idOutput, error) {
		if err := ids("Entrenamiento cancelado", &in.ID); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		args := pgx.NamedArgs{"club": club.ID, "session": in.ID}
		return idOf(in.ID), db.Tx(ctx, s.DB, func(tx pgx.Tx) error {
			_, err := returningID(ctx, tx, "Entrenamiento cancelado", `
				update class_sessions set status = 'scheduled'
				where club_id = @club and id = @session and status = 'cancelled' returning id`, args)
			if err != nil {
				return err
			}
			// Si otra clase tomó la pista mientras tanto, la base lo rechaza (409).
			_, err = tx.Exec(ctx, bookLanes+`s.id = @session`, args)
			return err
		})
	})

	// Lista para pasar asistencia, con el siguiente entrenamiento del plan de cada uno.
	clubRoute(s, api, http.MethodGet, "/sessions/{id}/attendance", 200, staff, func(ctx context.Context, in *SessionPath) (*rosterOutput, error) {
		if err := ids("Entrenamiento", &in.ID); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		sessions, err := listSessions(ctx, s.DB, club, `s.id = @session`, pgx.NamedArgs{"session": in.ID})
		if err != nil {
			return nil, err
		}
		if len(sessions) == 0 {
			return nil, notFound("Entrenamiento")
		}
		out := &rosterOutput{}
		out.Body.Session = sessions[0]
		out.Body.Roster, err = db.All[RosterEntry](ctx, s.DB, `
			select m.id as "memberId", m.full_name as "fullName", lv.name as "levelName",
			       a.status::text as status, a.distance_m as "distanceM", a.effort, a.notes,
			       a.plan_workout_id as "planWorkoutId", w.workout
			from class_sessions s
			join members m on m.club_id = s.club_id and (
				exists (select 1 from enrollments e where e.member_id = m.id and `+enrolledThatDay+`)
				or exists (select 1 from attendance x where x.session_id = s.id and x.member_id = m.id))
			left join levels lv on lv.id = m.level_id
			left join attendance a on a.session_id = s.id and a.member_id = m.id
			left join lateral (
				select json_build_object('id', pw.id, 'week', pw.week, 'day', pw.day,
				                         'title', pw.title, 'distanceM', pw.distance_m) as workout
				from plan_workouts pw
				left join plan_assignments pa on pa.plan_id = pw.plan_id and pa.member_id = m.id and pa.ended_on is null
				where pw.id = a.plan_workout_id
				   or (a.plan_workout_id is null and pa.id is not null and not exists (
				         select 1 from attendance d join class_sessions ds on ds.id = d.session_id
				         where d.member_id = m.id and d.plan_workout_id = pw.id
				           and (ds.starts_at at time zone @tz)::date >= pa.starts_on))
				order by pw.week, pw.day limit 1
			) w on true
			where s.id = @session and s.club_id = @club
			order by m.full_name`, pgx.NamedArgs{"club": club.ID, "tz": club.Timezone, "session": in.ID})
		return out, err
	})

	clubRoute(s, api, http.MethodPut, "/sessions/{id}/attendance", 200, staff, func(ctx context.Context, in *attendanceInput) (*savedOutput, error) {
		if err := ids("Entrenamiento", &in.ID); err != nil {
			return nil, err
		}
		seen := map[string]bool{}
		for i := range in.Body.Entries {
			e := &in.Body.Entries[i]
			if err := first(bodyIDs(&e.MemberID, e.PlanWorkoutID), checkText(e.Notes, 500)); err != nil {
				return nil, err
			}
			if seen[e.MemberID] {
				return nil, badRequest("Hay un nadador repetido en la lista")
			}
			seen[e.MemberID] = true
			// Quien no asistió no tiene metros, esfuerzo ni entrenamiento.
			if e.Status != "present" {
				e.DistanceM, e.Effort, e.PlanWorkoutID = nil, nil, nil
			}
		}
		club, me := clubFrom(ctx)
		out := &savedOutput{}
		out.Body.Saved = len(in.Body.Entries)
		return out, db.Tx(ctx, s.DB, func(tx pgx.Tx) error {
			return saveAttendance(ctx, tx, club, me, in.ID, in.Body.Entries)
		})
	})
}

// listSessions devuelve las sesiones del club que cumplen `filter`, una condición
// SQL sobre `s` con sus parámetros en args.
func listSessions(ctx context.Context, q db.Q, club Club, filter string, args pgx.NamedArgs) ([]Session, error) {
	all := pgx.NamedArgs{"club": club.ID, "tz": club.Timezone}
	maps.Copy(all, args)
	return db.All[Session](ctx, q, `
		select s.id, s.class_id as "classId", k.name as "className", lv.name as "levelName",
		       p.id as "poolId", p.name as "poolName", s.coach_id as "coachId", co.full_name as "coachName",
		       to_char(s.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "startsAt",
		       to_char(s.ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "endsAt",
		       s.status::text as status, k.capacity, l.ids as "laneIds", l.numbers as lanes,
		       (select count(*) from enrollments e where `+enrolledThatDay+`) as enrolled,
		       (select count(*) from attendance a where a.session_id = s.id) as recorded
		from class_sessions s
		join classes k on k.id = s.class_id
		join members co on co.id = s.coach_id
		left join levels lv on lv.id = k.level_id
		-- Las pistas que ocupó esa sesión, aunque la clase haya cambiado después. Una
		-- cancelada no ocupa ninguna: se muestran las de la clase.
		cross join lateral (
			select la.pool_id, json_agg(la.id order by la.number) as ids, json_agg(la.number order by la.number) as numbers
			from lanes la
			where la.id in (select b.lane_id from lane_bookings b where b.session_id = s.id)
			   or (s.status = 'cancelled' and la.id in (select cl.lane_id from class_lanes cl where cl.class_id = k.id))
			group by la.pool_id
		) l
		join pools p on p.id = l.pool_id
		where s.club_id = @club and (`+filter+`)
		order by s.starts_at, p.name, k.name`, all)
}

func saveAttendance(ctx context.Context, tx pgx.Tx, club Club, me Me, sessionID string, entries []AttendanceEntry) error {
	args := pgx.NamedArgs{"club": club.ID, "tz": club.Timezone, "session": sessionID, "entries": entries, "me": me.ID}
	var cancelled, early bool
	// Margen de una hora para quien prepara la lista antes de empezar.
	err := tx.QueryRow(ctx, `
		select status = 'cancelled', starts_at > now() + interval '1 hour'
		from class_sessions where club_id = @club and id = @session for update`, args).Scan(&cancelled, &early)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return notFound("Entrenamiento")
	case err != nil:
		return err
	case cancelled:
		return conflict("Esta sesión está cancelada")
	case early:
		return conflict("Todavía no se puede pasar lista: la clase no ha empezado")
	}

	const rows = `jsonb_to_recordset(@entries::jsonb)
		as v ("memberId" uuid, status attendance_status, "distanceM" integer, effort smallint, notes text, "planWorkoutId" uuid)`
	var strangers, foreign bool
	err = tx.QueryRow(ctx, `
		select
			exists (select 1 from `+rows+`
				where not exists (select 1 from class_sessions s join enrollments e on `+enrolledThatDay+`
				                  where s.id = @session and e.member_id = v."memberId")
				  and not exists (select 1 from attendance a where a.session_id = @session and a.member_id = v."memberId")),
			exists (select 1 from `+rows+`
				where v."planWorkoutId" is not null and not exists (
					select 1 from plan_workouts w join plan_assignments pa on pa.plan_id = w.plan_id
					where w.id = v."planWorkoutId" and pa.member_id = v."memberId" and pa.club_id = @club))`, args).
		Scan(&strangers, &foreign)
	switch {
	case err != nil:
		return err
	case strangers:
		return badRequest("Hay un nadador que no está inscrito en esta clase")
	case foreign:
		return badRequest("Ese entrenamiento no es del plan del nadador")
	}

	_, err = tx.Exec(ctx, `
		insert into attendance (club_id, session_id, member_id, status, distance_m, effort, notes, plan_workout_id, recorded_by)
		select @club, @session, v."memberId", v.status, v."distanceM", v.effort, v.notes, v."planWorkoutId", @me
		from `+rows+`
		on conflict (session_id, member_id) do update set
			status = excluded.status, distance_m = excluded.distance_m, effort = excluded.effort, notes = excluded.notes,
			plan_workout_id = excluded.plan_workout_id, recorded_by = excluded.recorded_by, recorded_at = now()`, args)
	return err
}
