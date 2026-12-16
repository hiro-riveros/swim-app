package api

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"

	"swimapp/internal/db"
)

type ProgressMember struct {
	ID        string  `json:"id"`
	FullName  string  `json:"fullName"`
	LevelID   *string `json:"levelId"`
	LevelName *string `json:"levelName"`
}

type ProgressSummary struct {
	Attended  int `json:"attended"`
	Total     int `json:"total"`
	DistanceM int `json:"distanceM"`
}

type WeekDistance struct {
	Week      string `json:"week" doc:"Lunes de esa semana"`
	DistanceM int    `json:"distanceM"`
}

type TimeTrial struct {
	ID          string `json:"id"`
	Stroke      string `json:"stroke" enum:"freestyle,backstroke,breaststroke,butterfly,medley"`
	DistanceM   int    `json:"distanceM"`
	PoolLengthM int    `json:"poolLengthM"`
	TimeMs      int    `json:"timeMs"`
	SwumOn      string `json:"swumOn"`
}

type SkillProgress struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	LevelID    string  `json:"levelId"`
	LevelName  string  `json:"levelName"`
	AchievedOn *string `json:"achievedOn"`
}

type LevelChange struct {
	LevelName string `json:"levelName"`
	ChangedOn string `json:"changedOn"`
}

type PlanStep struct {
	ID          string  `json:"id"`
	Week        int     `json:"week"`
	Day         int     `json:"day"`
	Title       string  `json:"title"`
	Description *string `json:"description"`
	DistanceM   int     `json:"distanceM"`
	DoneOn      *string `json:"doneOn"`
}

type PlanProgress struct {
	_        struct{}   `nullable:"true"`
	Name     string     `json:"name"`
	Goal     *string    `json:"goal"`
	StartsOn string     `json:"startsOn"`
	Workouts []PlanStep `json:"workouts"`
}

type CoachNote struct {
	Date   string  `json:"date"`
	Notes  string  `json:"notes"`
	Author *string `json:"author"`
}

type Progress struct {
	Member       ProgressMember  `json:"member"`
	Summary      ProgressSummary `json:"summary"`
	Weekly       []WeekDistance  `json:"weekly"`
	Trials       []TimeTrial     `json:"trials"`
	Skills       []SkillProgress `json:"skills"`
	LevelHistory []LevelChange   `json:"levelHistory"`
	Plan         *PlanProgress   `json:"plan"`
	Notes        []CoachNote     `json:"notes"`
}

type progressOutput struct{ Body Progress }

type ProgressPath struct {
	ClubPath
	MemberID string `path:"memberId"`
}

type timeTrialInput struct {
	ProgressPath
	Body struct {
		Stroke      string `json:"stroke" enum:"freestyle,backstroke,breaststroke,butterfly,medley"`
		DistanceM   int    `json:"distanceM" minimum:"25" maximum:"1500"`
		PoolLengthM int    `json:"poolLengthM" minimum:"10" maximum:"50"`
		TimeMs      int    `json:"timeMs"`
		SwumOn      string `json:"swumOn"`
	}
}

type TimeTrialPath struct {
	ProgressPath
	ID string `path:"id"`
}

type skillCheckInput struct {
	ProgressPath
	SkillID string `path:"skillId"`
	Body    struct {
		Achieved bool `json:"achieved"`
	}
}

type skillCheckOutput struct {
	Body struct {
		SkillID string `json:"skillId"`
	}
}

func (s *Server) progressRoutes(api huma.API) {
	clubRoute(s, api, http.MethodGet, "/members/{memberId}/progress", 200, anyone, func(ctx context.Context, in *ProgressPath) (*progressOutput, error) {
		if err := ids("Nadador", &in.MemberID); err != nil {
			return nil, err
		}
		club, me := clubFrom(ctx)
		if err := canView(me, in.MemberID); err != nil {
			return nil, err
		}
		progress, err := s.progress(ctx, club, me, in.MemberID)
		return &progressOutput{Body: progress}, err
	})

	clubRoute(s, api, http.MethodPost, "/members/{memberId}/time-trials", 201, staff, func(ctx context.Context, in *timeTrialInput) (*idOutput, error) {
		if err := ids("Nadador", &in.MemberID); err != nil {
			return nil, err
		}
		if in.Body.TimeMs < 5_000 || in.Body.TimeMs > 7_200_000 {
			return nil, badRequest("Tiempo no válido")
		}
		if err := checkDates(in.Body.SwumOn); err != nil {
			return nil, err
		}
		club, me := clubFrom(ctx)
		if _, err := s.findSwimmer(ctx, club.ID, in.MemberID); err != nil {
			return nil, err
		}
		id, err := returningID(ctx, s.DB, "Nadador", `
			insert into time_trials (club_id, member_id, stroke, distance_m, pool_length_m, time_ms, swum_on, recorded_by)
			values (@club, @member, @stroke, @distance, @poolLength, @time, @swumOn, @me) returning id`,
			pgx.NamedArgs{
				"club": club.ID, "member": in.MemberID, "stroke": in.Body.Stroke, "distance": in.Body.DistanceM,
				"poolLength": in.Body.PoolLengthM, "time": in.Body.TimeMs, "swumOn": in.Body.SwumOn, "me": me.ID,
			})
		return idOf(id), err
	})

	clubRoute(s, api, http.MethodDelete, "/members/{memberId}/time-trials/{id}", 200, staff, func(ctx context.Context, in *TimeTrialPath) (*idOutput, error) {
		if err := ids("Tiempo", &in.MemberID, &in.ID); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		id, err := returningID(ctx, s.DB, "Tiempo", `
			delete from time_trials where club_id = @club and member_id = @member and id = @id returning id`,
			pgx.NamedArgs{"club": club.ID, "member": in.MemberID, "id": in.ID})
		return idOf(id), err
	})

	clubRoute(s, api, http.MethodPut, "/members/{memberId}/skills/{skillId}", 200, staff, func(ctx context.Context, in *skillCheckInput) (*skillCheckOutput, error) {
		if err := first(ids("Nadador", &in.MemberID), ids("Objetivo", &in.SkillID)); err != nil {
			return nil, err
		}
		club, me := clubFrom(ctx)
		if _, err := s.findSwimmer(ctx, club.ID, in.MemberID); err != nil {
			return nil, err
		}
		args := pgx.NamedArgs{
			"club": club.ID, "member": in.MemberID, "skill": in.SkillID, "today": club.today(), "me": me.ID,
		}
		_, err := returningID(ctx, s.DB, "Objetivo", `select id from skills where club_id = @club and id = @skill`, args)
		if err != nil {
			return nil, err
		}
		sql := `delete from member_skills where club_id = @club and member_id = @member and skill_id = @skill`
		if in.Body.Achieved {
			sql = `
				insert into member_skills (club_id, member_id, skill_id, achieved_on, assessed_by)
				values (@club, @member, @skill, @today, @me) on conflict do nothing`
		}
		out := &skillCheckOutput{}
		out.Body.SkillID = in.SkillID
		_, err = s.DB.Exec(ctx, sql, args)
		return out, err
	})
}

func (s *Server) findSwimmer(ctx context.Context, clubID, memberID string) (ProgressMember, error) {
	member, err := db.One[ProgressMember](ctx, s.DB, `
		select m.id, m.full_name as "fullName", m.level_id as "levelId", l.name as "levelName"
		from members m left join levels l on l.id = m.level_id
		where m.club_id = $1 and m.id = $2 and m.role = 'swimmer'`, clubID, memberID)
	if found, err := db.Found(err); err != nil || !found {
		if err == nil {
			err = notFound("Nadador")
		}
		return member, err
	}
	return member, nil
}

func (s *Server) progress(ctx context.Context, club Club, me Me, memberID string) (p Progress, err error) {
	if p.Member, err = s.findSwimmer(ctx, club.ID, memberID); err != nil {
		return p, err
	}
	args := pgx.NamedArgs{"club": club.ID, "tz": club.Timezone, "member": memberID, "today": club.today()}
	const localDate = `(s.starts_at at time zone @tz)::date`

	if p.Summary, err = db.One[ProgressSummary](ctx, s.DB, `
		select count(*) filter (where a.status = 'present') as attended, count(*) as total,
		       coalesce(sum(a.distance_m), 0) as "distanceM"
		from attendance a where a.club_id = @club and a.member_id = @member`, args); err != nil {
		return p, err
	}
	// Últimas 12 semanas, con ceros en las semanas sin entrenar.
	if p.Weekly, err = db.All[WeekDistance](ctx, s.DB, `
		select to_char(w, 'YYYY-MM-DD') as week, coalesce(sum(a.distance_m), 0) as "distanceM"
		from generate_series(
			date_trunc('week', @today::timestamp) - interval '11 weeks',
			date_trunc('week', @today::timestamp), interval '1 week') w
		left join (attendance a join class_sessions s on s.id = a.session_id)
		  on a.member_id = @member and a.club_id = @club
		  and date_trunc('week', `+localDate+`::timestamp) = w
		group by w order by w`, args); err != nil {
		return p, err
	}
	if p.Trials, err = db.All[TimeTrial](ctx, s.DB, `
		select id, stroke::text as stroke, distance_m as "distanceM", pool_length_m as "poolLengthM", time_ms as "timeMs",
		       to_char(swum_on, 'YYYY-MM-DD') as "swumOn"
		from time_trials where club_id = @club and member_id = @member
		order by swum_on, id`, args); err != nil {
		return p, err
	}
	if p.Skills, err = db.All[SkillProgress](ctx, s.DB, `
		select k.id, k.name, l.id as "levelId", l.name as "levelName",
		       to_char(ms.achieved_on, 'YYYY-MM-DD') as "achievedOn"
		from skills k join levels l on l.id = k.level_id
		left join member_skills ms on ms.skill_id = k.id and ms.member_id = @member
		where k.club_id = @club
		order by l.position, k.position`, args); err != nil {
		return p, err
	}
	if p.LevelHistory, err = db.All[LevelChange](ctx, s.DB, `
		select l.name as "levelName", to_char(h.changed_on, 'YYYY-MM-DD') as "changedOn"
		from level_changes h join levels l on l.id = h.level_id
		where h.club_id = @club and h.member_id = @member
		order by h.changed_on, h.id`, args); err != nil {
		return p, err
	}
	plan, err := db.One[PlanProgress](ctx, s.DB, `
		select p.name, p.goal, to_char(pa.starts_on, 'YYYY-MM-DD') as "startsOn", (
			select coalesce(json_agg(json_build_object(
				'id', w.id, 'week', w.week, 'day', w.day, 'title', w.title, 'description', w.description,
				'distanceM', w.distance_m,
				'doneOn', (select to_char(min(`+localDate+`), 'YYYY-MM-DD')
				           from attendance a join class_sessions s on s.id = a.session_id
				           where a.member_id = pa.member_id and a.plan_workout_id = w.id
				             and `+localDate+` >= pa.starts_on)
			) order by w.week, w.day), '[]'::json)
			from plan_workouts w where w.plan_id = p.id) as workouts
		from plan_assignments pa join training_plans p on p.id = pa.plan_id
		where pa.club_id = @club and pa.member_id = @member and pa.ended_on is null`, args)
	if found, err := db.Found(err); err != nil {
		return p, err
	} else if found {
		p.Plan = &plan
	}

	// Las notas son del equipo técnico: un nadador nunca las recibe.
	p.Notes = []CoachNote{}
	if me.Role == swimmer {
		return p, nil
	}
	p.Notes, err = db.All[CoachNote](ctx, s.DB, `
		select to_char(`+localDate+`, 'YYYY-MM-DD') as date, a.notes, r.full_name as author
		from attendance a join class_sessions s on s.id = a.session_id
		left join members r on r.id = a.recorded_by
		where a.club_id = @club and a.member_id = @member and a.notes <> ''
		order by s.starts_at desc limit 10`, args)
	return p, err
}
