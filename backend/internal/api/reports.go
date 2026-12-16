package api

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"

	"swimapp/internal/db"
)

type LaneUsage struct {
	PoolID      string  `json:"poolId"`
	PoolName    string  `json:"poolName"`
	Lane        int     `json:"lane"`
	BookedHours float64 `json:"bookedHours"`
	OpenHours   float64 `json:"openHours"`
}

type laneUsageInput struct {
	ClubPath
	Range
}

func (s *Server) reportRoutes(api huma.API) {
	// Uso de pistas: horas reservadas frente a horas que la piscina está abierta.
	clubRoute(s, api, http.MethodGet, "/reports/lane-usage", 200, adminOnly, func(ctx context.Context, in *laneUsageInput) (*listOutput[LaneUsage], error) {
		if err := in.Range.check(); err != nil {
			return nil, err
		}
		club, _ := clubFrom(ctx)
		rows, err := db.All[LaneUsage](ctx, s.DB, `
			select p.id as "poolId", p.name as "poolName", l.number as lane,
			       coalesce(sum(extract(epoch from b.ends_at - b.starts_at)) / 3600, 0)::float as "bookedHours",
			       (extract(epoch from p.closes_at - p.opens_at) / 3600 * (@to::date - @from::date + 1))::float
			         as "openHours"
			from lanes l join pools p on p.id = l.pool_id
			left join lane_bookings b on b.lane_id = l.id
			  and b.starts_at >= @from::date::timestamp at time zone @tz
			  and b.starts_at < (@to::date + 1)::timestamp at time zone @tz
			where l.club_id = @club
			group by p.id, l.id
			order by p.name, l.number`,
			pgx.NamedArgs{"club": club.ID, "tz": club.Timezone, "from": in.From, "to": in.To})
		return &listOutput[LaneUsage]{Body: rows}, err
	})
}
