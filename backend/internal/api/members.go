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

type Member struct {
	ID        string  `json:"id"`
	FullName  string  `json:"fullName"`
	Role      string  `json:"role" enum:"admin,coach,swimmer"`
	Active    bool    `json:"active"`
	LevelID   *string `json:"levelId"`
	LevelName *string `json:"levelName"`
	Email     *string `json:"email"`
}

type memberListInput struct {
	ClubPath
	Role string `query:"role" enum:"admin,coach,swimmer"`
}

type memberInput struct {
	ClubPath
	Body struct {
		FullName string  `json:"fullName"`
		Role     string  `json:"role" enum:"admin,coach,swimmer"`
		LevelID  *string `json:"levelId,omitempty" nullable:"true"`
	}
}

type MemberPath struct {
	ClubPath
	ID string `path:"id"`
}

type memberPatchInput struct {
	MemberPath
	Body struct {
		FullName *string `json:"fullName,omitempty"`
		Active   *bool   `json:"active,omitempty"`
	}
}

type memberDeletedOutput struct {
	Body struct {
		ID string `json:"id"`
		// Siempre false: la ficha y la cuenta se borran en la misma transacción.
		AccountLeft bool `json:"accountLeft"`
	}
}

type accountInput struct {
	MemberPath
	Body struct {
		Email string `json:"email"`
	}
}

type accountOutput struct {
	Body struct {
		ID string `json:"id"`
		// Created es false si la persona ya tenía cuenta por otro club.
		Created bool `json:"created"`
	}
}

type levelChangeInput struct {
	MemberPath
	Body struct {
		LevelID string `json:"levelId"`
	}
}

const insertLevelChange = `
	insert into level_changes (club_id, member_id, level_id, changed_on, changed_by)
	values (@club, @member, @level, @today, @me)`

func (s *Server) memberRoutes(api huma.API) {
	clubRoute(s, api, http.MethodGet, "/members", 200, staff, func(ctx context.Context, in *memberListInput) (*listOutput[Member], error) {
		club, _ := clubFrom(ctx)
		rows, err := db.All[Member](ctx, s.DB, `
			select m.id, m.full_name as "fullName", m.role::text as role, m.active,
			       m.level_id as "levelId", l.name as "levelName", u.email
			from members m
			left join levels l on l.id = m.level_id
			left join auth.users u on u.id = m.user_id
			where m.club_id = $1 and ($2::text = '' or m.role::text = $2)
			order by m.full_name`, club.ID, in.Role)
		return &listOutput[Member]{Body: rows}, err
	})

	clubRoute(s, api, http.MethodPost, "/members", 201, adminOnly, func(ctx context.Context, in *memberInput) (*idOutput, error) {
		if err := first(checkName(&in.Body.FullName), bodyIDs(in.Body.LevelID)); err != nil {
			return nil, err
		}
		if in.Body.Role != swimmer {
			in.Body.LevelID = nil
		}
		club, me := clubFrom(ctx)
		var id string
		err := db.Tx(ctx, s.DB, func(tx pgx.Tx) error {
			err := tx.QueryRow(ctx, `
				insert into members (club_id, full_name, role, level_id) values ($1, $2, $3, $4) returning id`,
				club.ID, in.Body.FullName, in.Body.Role, in.Body.LevelID).Scan(&id)
			if err != nil || in.Body.LevelID == nil {
				return err
			}
			_, err = tx.Exec(ctx, insertLevelChange, pgx.NamedArgs{
				"club": club.ID, "member": id, "level": in.Body.LevelID, "today": club.today(), "me": me.ID,
			})
			return err
		})
		return idOf(id), err
	})

	clubRoute(s, api, http.MethodPatch, "/members/{id}", 200, adminOnly, func(ctx context.Context, in *memberPatchInput) (*idOutput, error) {
		if err := ids("Miembro", &in.ID); err != nil {
			return nil, err
		}
		if in.Body.FullName == nil && in.Body.Active == nil {
			return nil, badRequest("No hay cambios que guardar")
		}
		if in.Body.FullName != nil {
			if err := checkName(in.Body.FullName); err != nil {
				return nil, err
			}
		}
		club, me := clubFrom(ctx)
		if in.Body.Active != nil && !*in.Body.Active && in.ID == me.ID {
			return nil, conflict("No puedes desactivar tu propia ficha")
		}
		id, err := returningID(ctx, s.DB, "Miembro", `
			update members set full_name = coalesce(@name, full_name), active = coalesce(@active, active)
			where club_id = @club and id = @id returning id`,
			pgx.NamedArgs{"club": club.ID, "id": in.ID, "name": in.Body.FullName, "active": in.Body.Active})
		return idOf(id), err
	})

	// Borra a una persona con todo su historial, y su cuenta de acceso si no la
	// usa en otro club. No se puede deshacer.
	clubRoute(s, api, http.MethodDelete, "/members/{id}", 200, adminOnly, func(ctx context.Context, in *MemberPath) (*memberDeletedOutput, error) {
		if err := ids("Miembro", &in.ID); err != nil {
			return nil, err
		}
		club, me := clubFrom(ctx)
		if in.ID == me.ID {
			return nil, conflict("No puedes eliminar tu propia ficha")
		}
		out := &memberDeletedOutput{}
		out.Body.ID = in.ID
		return out, db.Tx(ctx, s.DB, func(tx pgx.Tx) error { return deleteMember(ctx, tx, club.ID, in.ID) })
	})

	// Crea la cuenta de acceso de una ficha, sin clave. La persona la fija desde
	// «¿Olvidaste tu clave?», que le envía el enlace por correo.
	clubRoute(s, api, http.MethodPost, "/members/{id}/account", 201, adminOnly, func(ctx context.Context, in *accountInput) (*accountOutput, error) {
		if err := ids("Miembro", &in.ID); err != nil {
			return nil, err
		}
		email, err := auth.NormalizeEmail(in.Body.Email)
		if err != nil {
			return nil, badRequest(err.Error())
		}
		club, _ := clubFrom(ctx)
		out := &accountOutput{}
		out.Body.ID = in.ID
		err = db.Tx(ctx, s.DB, func(tx pgx.Tx) error {
			out.Body.Created, err = createAccount(ctx, tx, club.ID, in.ID, email)
			return err
		})
		return out, err
	})

	clubRoute(s, api, http.MethodPost, "/members/{id}/level", 200, staff, func(ctx context.Context, in *levelChangeInput) (*idOutput, error) {
		if err := first(ids("Nadador", &in.ID), bodyIDs(&in.Body.LevelID)); err != nil {
			return nil, err
		}
		club, me := clubFrom(ctx)
		args := pgx.NamedArgs{"club": club.ID, "member": in.ID, "level": in.Body.LevelID, "today": club.today(), "me": me.ID}
		return idOf(in.ID), db.Tx(ctx, s.DB, func(tx pgx.Tx) error {
			_, err := returningID(ctx, tx, "Nadador", `
				update members set level_id = @level
				where club_id = @club and id = @member and role = 'swimmer' returning id`, args)
			if err != nil {
				return err
			}
			_, err = tx.Exec(ctx, insertLevelChange, args)
			return err
		})
	})
}

func deleteMember(ctx context.Context, tx pgx.Tx, clubID, id string) error {
	var userID *string
	err := tx.QueryRow(ctx, `delete from members where club_id = $1 and id = $2 returning user_id`, clubID, id).Scan(&userID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return notFound("Miembro")
	case db.HasCode(err, db.ForeignKeyViolation):
		return conflict("Tiene clases a su cargo, también las pasadas. Desactiva su ficha en vez de eliminarla.")
	case err != nil || userID == nil:
		return err
	}
	// Bloquea la cuenta: nadie la enlaza a otro club mientras se comprueba.
	if _, err := tx.Exec(ctx, `select 1 from auth.users where id = $1 for update`, *userID); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `
		delete from auth.users u where u.id = $1
		  and not exists (select 1 from members m where m.user_id = u.id)`, *userID)
	return err
}

// createAccount enlaza la ficha con la cuenta de ese correo. Quien ya entra en
// otro club conserva la suya; si no, la crea y devuelve true.
func createAccount(ctx context.Context, tx pgx.Tx, clubID, id, email string) (bool, error) {
	var name string
	var linked bool
	err := tx.QueryRow(ctx, `
		select full_name, user_id is not null from members where club_id = $1 and id = $2 for update`, clubID, id).
		Scan(&name, &linked)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return false, notFound("Miembro")
	case err != nil:
		return false, err
	case linked:
		return false, conflict("Esta persona ya tiene cuenta")
	}
	tag, err := tx.Exec(ctx, `insert into auth.users (email, name) values ($1, $2) on conflict (email) do nothing`, email, name)
	if err != nil {
		return false, err
	}
	_, err = tx.Exec(ctx, `
		update members set user_id = (select id from auth.users where email = $1) where id = $2`, email, id)
	return tag.RowsAffected() == 1, err
}
