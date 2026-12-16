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

type Class struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	LevelID     *string  `json:"levelId"`
	LevelName   *string  `json:"levelName"`
	PoolID      string   `json:"poolId"`
	PoolName    string   `json:"poolName"`
	CoachID     string   `json:"coachId"`
	CoachName   string   `json:"coachName"`
	Weekdays    []int    `json:"weekdays"`
	StartTime   string   `json:"startTime"`
	DurationMin int      `json:"durationMin"`
	StartsOn    string   `json:"startsOn"`
	EndsOn      string   `json:"endsOn"`
	Capacity    int      `json:"capacity"`
	Enrolled    int      `json:"enrolled"`
	Finished    bool     `json:"finished" doc:"Sin sesiones por delante: la clase ya terminó"`
	HasHistory  bool     `json:"hasHistory"`
	Lanes       []int    `json:"lanes"`
	LaneIDs     []string `json:"laneIds"`
}

type classBody struct {
	Name        string   `json:"name"`
	LevelID     *string  `json:"levelId,omitempty" nullable:"true"`
	PoolID      string   `json:"poolId"`
	CoachID     string   `json:"coachId"`
	LaneIDs     []string `json:"laneIds"`
	Weekdays    []int    `json:"weekdays" minimum:"1" maximum:"7"`
	StartTime   string   `json:"startTime"`
	DurationMin int      `json:"durationMin" minimum:"15" maximum:"240"`
	StartsOn    string   `json:"startsOn"`
	EndsOn      string   `json:"endsOn"`
	Capacity    int      `json:"capacity" minimum:"1" maximum:"200"`
}

func (c *classBody) check() error {
	if err := first(checkName(&c.Name), bodyIDs(c.LevelID, &c.PoolID, &c.CoachID)); err != nil {
		return err
	}
	if len(c.LaneIDs) == 0 {
		return badRequest("Elige al menos una pista")
	}
	if len(c.Weekdays) == 0 {
		return badRequest("Elige al menos un día")
	}
	lanes, err := idList(c.LaneIDs)
	if err := first(err, checkTimes(c.StartTime), checkDates(c.StartsOn, c.EndsOn)); err != nil {
		return err
	}
	c.LaneIDs = lanes
	slices.Sort(c.Weekdays)
	c.Weekdays = slices.Compact(c.Weekdays)
	if c.EndsOn < c.StartsOn {
		return badRequest("La fecha de término debe ser posterior a la de inicio")
	}
	if days(c.StartsOn, c.EndsOn) > 366 {
		return badRequest("Una clase puede programarse como máximo por un año")
	}
	return nil
}

// args son los parámetros con nombre de las consultas de una clase.
func (c *classBody) args(club Club, classID string) pgx.NamedArgs {
	return pgx.NamedArgs{
		"club": club.ID, "tz": club.Timezone, "class": classID,
		"name": c.Name, "level": c.LevelID, "pool": c.PoolID, "coach": c.CoachID, "lanes": c.LaneIDs,
		"weekdays": c.Weekdays, "startTime": c.StartTime, "duration": c.DurationMin,
		"startsOn": c.StartsOn, "endsOn": c.EndsOn, "capacity": c.Capacity,
	}
}

type classInput struct {
	ClubPath
	Body classBody
}

type ClassPath struct {
	ClubPath
	ID string `path:"id"`
}

type classPutInput struct {
	ClassPath
	Body classBody
}

type classOutput struct {
	Body struct {
		ID       string `json:"id"`
		Sessions int    `json:"sessions" doc:"Sesiones programadas"`
	}
}

type Enrollment struct {
	MemberID  string  `json:"memberId"`
	FullName  string  `json:"fullName"`
	LevelName *string `json:"levelName"`
}

type memberRef struct {
	MemberID string `json:"memberId"`
}

type enrollInput struct {
	ClassPath
	Body memberRef
}

type enrollOutput struct{ Body memberRef }

type unenrollInput struct {
	ClassPath
	MemberID string `path:"memberId"`
}

// Trozos de SQL comunes. Usan los parámetros @class y @tz.
const (
	// Horarios de una clase en la hora local del club: las 19:00 siguen siendo
	// las 19:00 al cruzar un cambio de hora.
	classSlots = `
		select c.id as class_id, c.club_id, c.pool_id, c.coach_id,
		       (d::date + c.start_time) at time zone @tz as starts_at,
		       (d::date + c.start_time) at time zone @tz + make_interval(mins => c.duration_min) as ends_at
		from classes c
		cross join lateral generate_series(c.starts_on::timestamp, c.ends_on::timestamp, interval '1 day') d
		where c.id = @class and extract(isodow from d)::smallint = any (c.weekdays)`

	// Sesiones que un cambio de horario puede mover: futuras y sin lista pasada.
	movable = `
		s.class_id = @class and s.starts_at > now()
		and not exists (select 1 from attendance a where a.session_id = s.id)`

	// Horarios que le faltan por dar a una clase ya existente. Un día que conserva
	// su sesión (ya empezó o ya se pasó lista) no recibe una segunda.
	futureSlots = `
		select f.*, (f.starts_at at time zone @tz)::date as day
		from (` + classSlots + `) f
		where f.starts_at > now() and not exists (
			select 1 from class_sessions s
			where s.class_id = f.class_id and not (` + movable + `)
			  and (s.starts_at at time zone @tz)::date = (f.starts_at at time zone @tz)::date)`

	sameDay = `(s.starts_at at time zone @tz)::date = f.day`

	insertClassLanes = `
		insert into class_lanes (club_id, pool_id, class_id, lane_id)
		select @club, @pool, @class, l from unnest(@lanes::uuid[]) l`

	// Las pistas de cada sesión: todas las de la clase.
	bookLanes = `
		insert into lane_bookings (club_id, session_id, pool_id, lane_id, starts_at, ends_at)
		select s.club_id, s.id, l.pool_id, l.lane_id, s.starts_at, s.ends_at
		from class_sessions s join class_lanes l on l.class_id = s.class_id
		where `
)

func (s *Server) classRoutes(api huma.API) {
	clubRoute(s, api, http.MethodGet, "/classes", 200, staff, func(ctx context.Context, _ *ClubPath) (*listOutput[Class], error) {
		club, _ := clubFrom(ctx)
		rows, err := db.All[Class](ctx, s.DB, `
			select k.id, k.name, k.level_id as "levelId", lv.name as "levelName", k.pool_id as "poolId", p.name as "poolName",
			       k.coach_id as "coachId", m.full_name as "coachName", k.weekdays,
			       to_char(k.start_time, 'HH24:MI') as "startTime", k.duration_min as "durationMin",
			       to_char(k.starts_on, 'YYYY-MM-DD') as "startsOn", to_char(k.ends_on, 'YYYY-MM-DD') as "endsOn", k.capacity,
			       (select count(*) from enrollments e where e.class_id = k.id and e.ends_on is null) as enrolled,
			       not exists (select 1 from class_sessions s where s.class_id = k.id and s.ends_at > now()) as finished,
			       exists (select 1 from attendance a join class_sessions s on s.id = a.session_id
			               where s.class_id = k.id) as "hasHistory",
			       l.numbers as lanes, l.ids as "laneIds"
			from classes k
			join pools p on p.id = k.pool_id
			join members m on m.id = k.coach_id
			left join levels lv on lv.id = k.level_id
			cross join lateral (
				select coalesce(json_agg(la.number order by la.number), '[]'::json) as numbers,
				       coalesce(json_agg(la.id order by la.number), '[]'::json) as ids
				from class_lanes cl join lanes la on la.id = cl.lane_id where cl.class_id = k.id
			) l
			where k.club_id = $1
			order by k.start_time, k.name`, club.ID)
		return &listOutput[Class]{Body: rows}, err
	})

	clubRoute(s, api, http.MethodPost, "/classes", 201, adminOnly, func(ctx context.Context, in *classInput) (*classOutput, error) {
		if err := in.Body.check(); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		out := &classOutput{}
		return out, db.Tx(ctx, s.DB, func(tx pgx.Tx) (err error) {
			out.Body.ID, out.Body.Sessions, err = createClass(ctx, tx, club, in.Body)
			return err
		})
	})

	// Cambia la clase de aquí en adelante. Lo ya ocurrido no se toca, y las
	// sesiones futuras se mueven en su sitio: una cancelada sigue cancelada.
	clubRoute(s, api, http.MethodPut, "/classes/{id}", 200, adminOnly, func(ctx context.Context, in *classPutInput) (*classOutput, error) {
		if err := first(ids("Curso", &in.ID), in.Body.check()); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		out := &classOutput{}
		out.Body.ID = in.ID
		return out, db.Tx(ctx, s.DB, func(tx pgx.Tx) (err error) {
			out.Body.Sessions, err = updateClass(ctx, tx, club, in.ID, in.Body)
			return err
		})
	})

	// Termina la clase hoy: libera las pistas reservadas y conserva el historial.
	clubRoute(s, api, http.MethodPost, "/classes/{id}/end", 200, adminOnly, func(ctx context.Context, in *ClassPath) (*idOutput, error) {
		if err := ids("Curso", &in.ID); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		return idOf(in.ID), db.Tx(ctx, s.DB, func(tx pgx.Tx) error {
			startsOn, endsOn, err := lockClass(ctx, tx, club.ID, in.ID)
			if err != nil {
				return err
			}
			today := club.today()
			if startsOn > today {
				return conflict("La clase todavía no ha empezado: puedes eliminarla")
			}
			if _, err := tx.Exec(ctx, `delete from class_sessions s where `+movable, pgx.NamedArgs{"class": in.ID}); err != nil {
				return err
			}
			if endsOn > today {
				_, err = tx.Exec(ctx, `update classes set ends_on = $1 where id = $2`, today, in.ID)
			}
			return err
		})
	})

	clubRoute(s, api, http.MethodDelete, "/classes/{id}", 200, adminOnly, func(ctx context.Context, in *ClassPath) (*idOutput, error) {
		if err := ids("Curso", &in.ID); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		return idOf(in.ID), db.Tx(ctx, s.DB, func(tx pgx.Tx) error {
			if _, _, err := lockClass(ctx, tx, club.ID, in.ID); err != nil {
				return err
			}
			var taken bool
			err := tx.QueryRow(ctx, `
				select exists (select 1 from attendance a join class_sessions s on s.id = a.session_id where s.class_id = $1)`,
				in.ID).Scan(&taken)
			if err != nil {
				return err
			}
			if taken {
				return conflict("Esta clase tiene asistencias guardadas: termínala en vez de eliminarla")
			}
			_, err = tx.Exec(ctx, `delete from classes where id = $1`, in.ID)
			return err
		})
	})

	clubRoute(s, api, http.MethodGet, "/classes/{id}/enrollments", 200, staff, func(ctx context.Context, in *ClassPath) (*listOutput[Enrollment], error) {
		if err := ids("Curso", &in.ID); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		rows, err := db.All[Enrollment](ctx, s.DB, `
			select m.id as "memberId", m.full_name as "fullName", l.name as "levelName"
			from enrollments e
			join members m on m.id = e.member_id
			left join levels l on l.id = m.level_id
			where e.club_id = $1 and e.class_id = $2 and e.ends_on is null
			order by m.full_name`, club.ID, in.ID)
		return &listOutput[Enrollment]{Body: rows}, err
	})

	clubRoute(s, api, http.MethodPost, "/classes/{id}/enrollments", 201, adminOnly, func(ctx context.Context, in *enrollInput) (*enrollOutput, error) {
		if err := first(ids("Curso", &in.ID), bodyIDs(&in.Body.MemberID)); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		return &enrollOutput{Body: in.Body}, db.Tx(ctx, s.DB, func(tx pgx.Tx) error {
			return enroll(ctx, tx, club, in.ID, in.Body.MemberID)
		})
	})

	clubRoute(s, api, http.MethodDelete, "/classes/{id}/enrollments/{memberId}", 200, adminOnly, func(ctx context.Context, in *unenrollInput) (*idOutput, error) {
		if err := ids("Inscrito", &in.ID, &in.MemberID); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		id, err := returningID(ctx, s.DB, "Inscrito", `
			update enrollments set ends_on = @today
			where club_id = @club and class_id = @class and member_id = @member and ends_on is null returning id`,
			pgx.NamedArgs{"club": club.ID, "class": in.ID, "member": in.MemberID, "today": club.today()})
		return idOf(id), err
	})
}

func createClass(ctx context.Context, tx pgx.Tx, club Club, c classBody) (id string, sessions int, err error) {
	if err := checkPoolAndCoach(ctx, tx, club.ID, c); err != nil {
		return "", 0, err
	}
	err = tx.QueryRow(ctx, `
		insert into classes (club_id, name, level_id, pool_id, coach_id, weekdays, start_time, duration_min,
		                     starts_on, ends_on, capacity)
		values (@club, @name, @level, @pool, @coach, @weekdays, @startTime, @duration, @startsOn, @endsOn, @capacity)
		returning id`, c.args(club, "")).Scan(&id)
	if err != nil {
		return "", 0, err
	}
	args := c.args(club, id)
	if _, err := tx.Exec(ctx, insertClassLanes, args); err != nil {
		return "", 0, err
	}
	// En un savepoint: si choca, la clase sigue visible para explicar con qué.
	err = db.Tx(ctx, tx, func(sp pgx.Tx) error {
		tag, err := sp.Exec(ctx, `
			insert into class_sessions (club_id, class_id, coach_id, starts_at, ends_at)
			select club_id, class_id, coach_id, starts_at, ends_at from (`+classSlots+`) slots`, args)
		if err != nil {
			return err
		}
		sessions = int(tag.RowsAffected())
		_, err = sp.Exec(ctx, bookLanes+`s.class_id = @class`, args)
		return err
	})
	if db.HasCode(err, db.ExclusionViolation) {
		return "", 0, describeConflict(ctx, tx, classSlots, db.PgError(err).ConstraintName, args)
	} else if err != nil {
		return "", 0, err
	}
	if sessions == 0 {
		return "", 0, badRequest("Ninguno de esos días cae entre las fechas elegidas")
	}
	return id, sessions, nil
}

func updateClass(ctx context.Context, tx pgx.Tx, club Club, id string, c classBody) (sessions int, err error) {
	if _, _, err := lockClass(ctx, tx, club.ID, id); err != nil {
		return 0, err
	}
	if err := checkPoolAndCoach(ctx, tx, club.ID, c); err != nil {
		return 0, err
	}
	args := c.args(club, id)
	var enrolled int
	err = tx.QueryRow(ctx, `select count(*) from enrollments where class_id = @class and ends_on is null`, args).Scan(&enrolled)
	if err != nil {
		return 0, err
	}
	if enrolled > c.Capacity {
		return 0, conflict(fmt.Sprintf("Hay %d personas inscritas: las plazas no pueden ser menos", enrolled))
	}

	for _, sql := range []string{
		// Primero las pistas: una clase no puede cambiar de piscina con pistas de la anterior.
		`delete from class_lanes where class_id = @class`,
		`update classes set name = @name, level_id = @level, pool_id = @pool, coach_id = @coach, weekdays = @weekdays,
			start_time = @startTime, duration_min = @duration, starts_on = @startsOn, ends_on = @endsOn, capacity = @capacity
		where id = @class`,
		insertClassLanes,
	} {
		if _, err := tx.Exec(ctx, sql, args); err != nil {
			return 0, err
		}
	}

	err = db.Tx(ctx, tx, func(sp pgx.Tx) error {
		for _, sql := range []string{
			`delete from lane_bookings b using class_sessions s where b.session_id = s.id and ` + movable,
			`delete from class_sessions s
			where ` + movable + ` and not exists (select 1 from (` + futureSlots + `) f where ` + sameDay + `)`,
			`update class_sessions s set coach_id = f.coach_id, starts_at = f.starts_at, ends_at = f.ends_at
			from (` + futureSlots + `) f where ` + movable + ` and ` + sameDay,
			`insert into class_sessions (club_id, class_id, coach_id, starts_at, ends_at)
			select f.club_id, f.class_id, f.coach_id, f.starts_at, f.ends_at
			from (` + futureSlots + `) f
			where not exists (select 1 from class_sessions s where s.class_id = f.class_id and ` + sameDay + `)`,
		} {
			if _, err := sp.Exec(ctx, sql, args); err != nil {
				return err
			}
		}
		tag, err := sp.Exec(ctx, bookLanes+movable+` and s.status = 'scheduled'`, args)
		sessions = int(tag.RowsAffected()) / len(c.LaneIDs)
		return err
	})
	if db.HasCode(err, db.ExclusionViolation) {
		return 0, describeConflict(ctx, tx, futureSlots, db.PgError(err).ConstraintName, args)
	}
	return sessions, err
}

// describeConflict explica con qué choca la clase en los horarios `slots`: pista
// o entrenador, otra clase y fecha.
func describeConflict(ctx context.Context, tx pgx.Tx, slots, constraint string, args pgx.NamedArgs) error {
	const when = `to_char(o.starts_at at time zone @tz, 'DD-MM-YYYY "a las" HH24:MI')`
	var name, at string
	if constraint == "coach_no_overlap" {
		err := tx.QueryRow(ctx, `
			with slots as (`+slots+`)
			select k.name, `+when+`
			from slots s
			join class_sessions o on o.coach_id = s.coach_id and o.class_id <> @class and o.status = 'scheduled'
			  and tstzrange(o.starts_at, o.ends_at) && tstzrange(s.starts_at, s.ends_at)
			join classes k on k.id = o.class_id
			order by o.starts_at limit 1`, args).Scan(&name, &at)
		if err == nil {
			return conflict(fmt.Sprintf("El entrenador ya tiene «%s» el %s", name, at))
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
	}
	var lane int
	err := tx.QueryRow(ctx, `
		with slots as (`+slots+`)
		select k.name, l.number, `+when+`
		from slots s
		join class_lanes cl on cl.class_id = s.class_id
		join lane_bookings o on o.lane_id = cl.lane_id
		  and tstzrange(o.starts_at, o.ends_at) && tstzrange(s.starts_at, s.ends_at)
		join lanes l on l.id = o.lane_id
		join class_sessions cs on cs.id = o.session_id and cs.class_id <> @class
		join classes k on k.id = cs.class_id
		order by o.starts_at, l.number limit 1`, args).Scan(&name, &lane, &at)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return conflict("Ese horario ya está ocupado")
	case err != nil:
		return err
	}
	return conflict(fmt.Sprintf("La pista %d ya está ocupada por «%s» el %s", lane, name, at))
}

// checkPoolAndCoach: la clase cabe en el horario de la piscina y su entrenador
// sigue activo.
func checkPoolAndCoach(ctx context.Context, tx pgx.Tx, clubID string, c classBody) error {
	// Bloqueo compartido: el horario de la piscina no cambia mientras se guarda la clase.
	var name, opens, closes string
	var fits bool
	err := tx.QueryRow(ctx, `
		select name, to_char(opens_at, 'HH24:MI'), to_char(closes_at, 'HH24:MI'),
		       @start::time >= opens_at
		         and extract(epoch from @start::time) / 60 + @duration::int <= extract(epoch from closes_at) / 60
		from pools where club_id = @club and id = @pool for share`,
		pgx.NamedArgs{"club": clubID, "pool": c.PoolID, "start": c.StartTime, "duration": c.DurationMin}).
		Scan(&name, &opens, &closes, &fits)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return notFound("Piscina")
	case err != nil:
		return err
	case !fits:
		return badRequest(fmt.Sprintf("%s abre de %s a %s", name, opens, closes))
	}
	_, err = returningID(ctx, tx, "Entrenador", `
		select id from members where club_id = @club and id = @coach and role = 'coach' and active`,
		pgx.NamedArgs{"club": clubID, "coach": c.CoachID})
	return err
}

// lockClass bloquea la clase y sus sesiones: nadie pasa lista ni se inscribe
// mientras tanto.
func lockClass(ctx context.Context, tx pgx.Tx, clubID, id string) (startsOn, endsOn string, err error) {
	err = tx.QueryRow(ctx, `
		select to_char(starts_on, 'YYYY-MM-DD'), to_char(ends_on, 'YYYY-MM-DD')
		from classes where club_id = $1 and id = $2 for update`, clubID, id).Scan(&startsOn, &endsOn)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", notFound("Curso")
	} else if err != nil {
		return "", "", err
	}
	_, err = tx.Exec(ctx, `select 1 from class_sessions where class_id = $1 for update`, id)
	return startsOn, endsOn, err
}

func enroll(ctx context.Context, tx pgx.Tx, club Club, classID, memberID string) error {
	args := pgx.NamedArgs{"club": club.ID, "class": classID, "member": memberID, "today": club.today()}
	// Bloquea la clase: dos inscripciones a la última plaza van una tras otra.
	var capacity int
	err := tx.QueryRow(ctx, `select capacity from classes where club_id = @club and id = @class for update`, args).Scan(&capacity)
	if errors.Is(err, pgx.ErrNoRows) {
		return notFound("Curso")
	} else if err != nil {
		return err
	}
	_, err = returningID(ctx, tx, "Nadador", `
		select id from members where club_id = @club and id = @member and role = 'swimmer' and active`, args)
	if err != nil {
		return err
	}
	var total int
	var already bool
	err = tx.QueryRow(ctx, `
		select count(*), coalesce(bool_or(member_id = @member), false)
		from enrollments where class_id = @class and ends_on is null`, args).Scan(&total, &already)
	switch {
	case err != nil:
		return err
	case already:
		return conflict("Este nadador ya está inscrito en la clase")
	case total >= capacity:
		return conflict("La clase está completa")
	}
	_, err = tx.Exec(ctx, `
		insert into enrollments (club_id, class_id, member_id, starts_on) values (@club, @class, @member, @today)`, args)
	return err
}
