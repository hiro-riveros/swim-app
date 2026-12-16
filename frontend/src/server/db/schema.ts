// Archivo generado por `npm run db:types`. No editar a mano.
/* eslint-disable @typescript-eslint/no-unused-vars */
import { user } from "./auth-schema"
import { pgTable, check, uuid, text, timestamp, foreignKey, unique, smallint, index, boolean, date, time, uniqueIndex, integer, primaryKey, pgEnum } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"

export const attendanceStatus = pgEnum("attendance_status", ['present', 'absent', 'excused'])
export const memberRole = pgEnum("member_role", ['admin', 'coach', 'swimmer'])
export const sessionStatus = pgEnum("session_status", ['scheduled', 'cancelled'])
export const stroke = pgEnum("stroke", ['freestyle', 'backstroke', 'breaststroke', 'butterfly', 'medley'])


export const clubs = pgTable("clubs", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	name: text().notNull(),
	timezone: text().default('America/Santiago').notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
}, (table) => [
	check("clubs_name_check", sql`length(TRIM(BOTH FROM name)) > 0`),
]);

export const levels = pgTable("levels", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	clubId: uuid("club_id").notNull(),
	name: text().notNull(),
	position: smallint().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.clubId],
			foreignColumns: [clubs.id],
			name: "levels_club_id_fkey"
		}).onDelete("cascade"),
	unique("levels_club_id_id_key").on(table.id, table.clubId),
	unique("levels_club_id_name_key").on(table.clubId, table.name),
	check("levels_name_check", sql`length(TRIM(BOTH FROM name)) > 0`),
]);

export const members = pgTable("members", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	clubId: uuid("club_id").notNull(),
	userId: text("user_id"),
	role: memberRole().notNull(),
	fullName: text("full_name").notNull(),
	levelId: uuid("level_id"),
	active: boolean().default(true).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
}, (table) => [
	index("members_user_idx").using("btree", table.userId.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.clubId],
			foreignColumns: [clubs.id],
			name: "members_club_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [user.id],
			name: "members_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.clubId, table.levelId],
			foreignColumns: [levels.id, levels.clubId],
			name: "members_club_id_level_id_fkey"
		}).onDelete("set null"),
	unique("members_club_id_id_key").on(table.id, table.clubId),
	unique("members_club_id_user_id_key").on(table.clubId, table.userId),
	check("members_full_name_check", sql`length(TRIM(BOTH FROM full_name)) > 0`),
]);

export const skills = pgTable("skills", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	clubId: uuid("club_id").notNull(),
	levelId: uuid("level_id").notNull(),
	name: text().notNull(),
	position: smallint().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.clubId, table.levelId],
			foreignColumns: [levels.id, levels.clubId],
			name: "skills_club_id_level_id_fkey"
		}).onDelete("cascade"),
	unique("skills_club_id_id_key").on(table.id, table.clubId),
	unique("skills_level_id_name_key").on(table.levelId, table.name),
	check("skills_name_check", sql`length(TRIM(BOTH FROM name)) > 0`),
]);

export const levelChanges = pgTable("level_changes", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	clubId: uuid("club_id").notNull(),
	memberId: uuid("member_id").notNull(),
	levelId: uuid("level_id").notNull(),
	changedOn: date("changed_on").notNull(),
	changedBy: uuid("changed_by"),
}, (table) => [
	index("level_changes_member_idx").using("btree", table.memberId.asc().nullsLast().op("date_ops"), table.changedOn.asc().nullsLast().op("date_ops")),
	foreignKey({
			columns: [table.clubId, table.memberId],
			foreignColumns: [members.id, members.clubId],
			name: "level_changes_club_id_member_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.clubId, table.levelId],
			foreignColumns: [levels.id, levels.clubId],
			name: "level_changes_club_id_level_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.clubId, table.changedBy],
			foreignColumns: [members.id, members.clubId],
			name: "level_changes_club_id_changed_by_fkey"
		}).onDelete("set null"),
]);

export const pools = pgTable("pools", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	clubId: uuid("club_id").notNull(),
	name: text().notNull(),
	lengthM: smallint("length_m").notNull(),
	opensAt: time("opens_at").notNull(),
	closesAt: time("closes_at").notNull(),
}, (table) => [
	foreignKey({
			columns: [table.clubId],
			foreignColumns: [clubs.id],
			name: "pools_club_id_fkey"
		}).onDelete("cascade"),
	unique("pools_club_id_id_key").on(table.id, table.clubId),
	unique("pools_club_id_name_key").on(table.clubId, table.name),
	check("pools_name_check", sql`length(TRIM(BOTH FROM name)) > 0`),
	check("pools_length_m_check", sql`(length_m >= 10) AND (length_m <= 50)`),
	check("pools_check", sql`closes_at > opens_at`),
]);

export const lanes = pgTable("lanes", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	clubId: uuid("club_id").notNull(),
	poolId: uuid("pool_id").notNull(),
	number: smallint().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.clubId, table.poolId],
			foreignColumns: [pools.id, pools.clubId],
			name: "lanes_club_id_pool_id_fkey"
		}).onDelete("cascade"),
	unique("lanes_club_id_pool_id_id_key").on(table.id, table.clubId, table.poolId),
	unique("lanes_pool_id_number_key").on(table.poolId, table.number),
	check("lanes_number_check", sql`number > 0`),
]);

export const classes = pgTable("classes", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	clubId: uuid("club_id").notNull(),
	name: text().notNull(),
	levelId: uuid("level_id"),
	poolId: uuid("pool_id").notNull(),
	coachId: uuid("coach_id").notNull(),
	weekdays: smallint().array().notNull(),
	startTime: time("start_time").notNull(),
	durationMin: smallint("duration_min").notNull(),
	startsOn: date("starts_on").notNull(),
	endsOn: date("ends_on").notNull(),
	capacity: smallint().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.clubId],
			foreignColumns: [clubs.id],
			name: "classes_club_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.clubId, table.levelId],
			foreignColumns: [levels.id, levels.clubId],
			name: "classes_club_id_level_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.clubId, table.poolId],
			foreignColumns: [pools.id, pools.clubId],
			name: "classes_club_id_pool_id_fkey"
		}),
	foreignKey({
			columns: [table.clubId, table.coachId],
			foreignColumns: [members.id, members.clubId],
			name: "classes_club_id_coach_id_fkey"
		}),
	unique("classes_club_id_id_key").on(table.id, table.clubId),
	unique("classes_club_id_pool_id_id_key").on(table.id, table.clubId, table.poolId),
	check("classes_name_check", sql`length(TRIM(BOTH FROM name)) > 0`),
	check("classes_weekdays_check", sql`((cardinality(weekdays) >= 1) AND (cardinality(weekdays) <= 7)) AND (weekdays <@ '{1,2,3,4,5,6,7}'::smallint[])`),
	check("classes_duration_min_check", sql`(duration_min >= 15) AND (duration_min <= 240)`),
	check("classes_capacity_check", sql`capacity > 0`),
	check("classes_check", sql`(ends_on >= starts_on) AND (ends_on <= (starts_on + 366))`),
]);

export const classSessions = pgTable("class_sessions", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	clubId: uuid("club_id").notNull(),
	classId: uuid("class_id").notNull(),
	coachId: uuid("coach_id").notNull(),
	startsAt: timestamp("starts_at", { withTimezone: true, mode: 'date' }).notNull(),
	endsAt: timestamp("ends_at", { withTimezone: true, mode: 'date' }).notNull(),
	status: sessionStatus().default('scheduled').notNull(),
}, (table) => [
	index("class_sessions_club_time_idx").using("btree", table.clubId.asc().nullsLast().op("timestamptz_ops"), table.startsAt.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.clubId, table.classId],
			foreignColumns: [classes.id, classes.clubId],
			name: "class_sessions_club_id_class_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.clubId, table.coachId],
			foreignColumns: [members.id, members.clubId],
			name: "class_sessions_club_id_coach_id_fkey"
		}),
	unique("class_sessions_club_id_id_key").on(table.id, table.clubId),
	unique("class_sessions_club_id_id_starts_at_ends_at_key").on(table.id, table.clubId, table.startsAt, table.endsAt),
	unique("class_sessions_class_id_starts_at_key").on(table.classId, table.startsAt),
	check("class_sessions_check", sql`ends_at > starts_at`),
]);

export const enrollments = pgTable("enrollments", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	clubId: uuid("club_id").notNull(),
	classId: uuid("class_id").notNull(),
	memberId: uuid("member_id").notNull(),
	startsOn: date("starts_on").notNull(),
	endsOn: date("ends_on"),
}, (table) => [
	uniqueIndex("enrollments_active_idx").using("btree", table.classId.asc().nullsLast().op("uuid_ops"), table.memberId.asc().nullsLast().op("uuid_ops")).where(sql`(ends_on IS NULL)`),
	index("enrollments_member_idx").using("btree", table.memberId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.clubId, table.classId],
			foreignColumns: [classes.id, classes.clubId],
			name: "enrollments_club_id_class_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.clubId, table.memberId],
			foreignColumns: [members.id, members.clubId],
			name: "enrollments_club_id_member_id_fkey"
		}).onDelete("cascade"),
]);

export const trainingPlans = pgTable("training_plans", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	clubId: uuid("club_id").notNull(),
	levelId: uuid("level_id"),
	name: text().notNull(),
	goal: text(),
	archived: boolean().default(false).notNull(),
}, (table) => [
	foreignKey({
			columns: [table.clubId],
			foreignColumns: [clubs.id],
			name: "training_plans_club_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.clubId, table.levelId],
			foreignColumns: [levels.id, levels.clubId],
			name: "training_plans_club_id_level_id_fkey"
		}).onDelete("set null"),
	unique("training_plans_club_id_id_key").on(table.id, table.clubId),
	check("training_plans_name_check", sql`length(TRIM(BOTH FROM name)) > 0`),
]);

export const planWorkouts = pgTable("plan_workouts", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	clubId: uuid("club_id").notNull(),
	planId: uuid("plan_id").notNull(),
	week: smallint().notNull(),
	day: smallint().notNull(),
	title: text().notNull(),
	description: text(),
	distanceM: integer("distance_m").notNull(),
}, (table) => [
	foreignKey({
			columns: [table.clubId, table.planId],
			foreignColumns: [trainingPlans.id, trainingPlans.clubId],
			name: "plan_workouts_club_id_plan_id_fkey"
		}).onDelete("cascade"),
	unique("plan_workouts_club_id_id_key").on(table.id, table.clubId),
	unique("plan_workouts_plan_id_week_day_key").on(table.planId, table.week, table.day),
	check("plan_workouts_distance_m_check", sql`(distance_m >= 0) AND (distance_m <= 20000)`),
	check("plan_workouts_week_check", sql`(week >= 1) AND (week <= 52)`),
	check("plan_workouts_day_check", sql`(day >= 1) AND (day <= 7)`),
	check("plan_workouts_title_check", sql`length(TRIM(BOTH FROM title)) > 0`),
]);

export const planAssignments = pgTable("plan_assignments", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	clubId: uuid("club_id").notNull(),
	planId: uuid("plan_id").notNull(),
	memberId: uuid("member_id").notNull(),
	startsOn: date("starts_on").notNull(),
	endedOn: date("ended_on"),
	assignedBy: uuid("assigned_by"),
}, (table) => [
	uniqueIndex("plan_assignments_active_idx").using("btree", table.memberId.asc().nullsLast().op("uuid_ops")).where(sql`(ended_on IS NULL)`),
	foreignKey({
			columns: [table.clubId, table.planId],
			foreignColumns: [trainingPlans.id, trainingPlans.clubId],
			name: "plan_assignments_club_id_plan_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.clubId, table.memberId],
			foreignColumns: [members.id, members.clubId],
			name: "plan_assignments_club_id_member_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.clubId, table.assignedBy],
			foreignColumns: [members.id, members.clubId],
			name: "plan_assignments_club_id_assigned_by_fkey"
		}).onDelete("set null"),
]);

export const timeTrials = pgTable("time_trials", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	clubId: uuid("club_id").notNull(),
	memberId: uuid("member_id").notNull(),
	stroke: stroke().notNull(),
	distanceM: smallint("distance_m").notNull(),
	poolLengthM: smallint("pool_length_m").notNull(),
	timeMs: integer("time_ms").notNull(),
	swumOn: date("swum_on").notNull(),
	recordedBy: uuid("recorded_by"),
}, (table) => [
	index("time_trials_member_idx").using("btree", table.memberId.asc().nullsLast().op("int2_ops"), table.stroke.asc().nullsLast().op("int2_ops"), table.distanceM.asc().nullsLast().op("int2_ops"), table.poolLengthM.asc().nullsLast().op("int2_ops"), table.swumOn.asc().nullsLast().op("int2_ops")),
	foreignKey({
			columns: [table.clubId, table.memberId],
			foreignColumns: [members.id, members.clubId],
			name: "time_trials_club_id_member_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.clubId, table.recordedBy],
			foreignColumns: [members.id, members.clubId],
			name: "time_trials_club_id_recorded_by_fkey"
		}).onDelete("set null"),
	check("time_trials_distance_m_check", sql`(distance_m >= 25) AND (distance_m <= 1500)`),
	check("time_trials_pool_length_m_check", sql`(pool_length_m >= 10) AND (pool_length_m <= 50)`),
	check("time_trials_time_ms_check", sql`(time_ms >= 5000) AND (time_ms <= 7200000)`),
]);

export const classLanes = pgTable("class_lanes", {
	clubId: uuid("club_id").notNull(),
	poolId: uuid("pool_id").notNull(),
	classId: uuid("class_id").notNull(),
	laneId: uuid("lane_id").notNull(),
}, (table) => [
	foreignKey({
			columns: [table.clubId, table.poolId, table.classId],
			foreignColumns: [classes.id, classes.clubId, classes.poolId],
			name: "class_lanes_club_id_pool_id_class_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.clubId, table.poolId, table.laneId],
			foreignColumns: [lanes.id, lanes.clubId, lanes.poolId],
			name: "class_lanes_club_id_pool_id_lane_id_fkey"
		}),
	primaryKey({ columns: [table.classId, table.laneId], name: "class_lanes_pkey"}),
]);

export const memberSkills = pgTable("member_skills", {
	clubId: uuid("club_id").notNull(),
	memberId: uuid("member_id").notNull(),
	skillId: uuid("skill_id").notNull(),
	achievedOn: date("achieved_on").notNull(),
	assessedBy: uuid("assessed_by"),
}, (table) => [
	foreignKey({
			columns: [table.clubId, table.memberId],
			foreignColumns: [members.id, members.clubId],
			name: "member_skills_club_id_member_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.clubId, table.skillId],
			foreignColumns: [skills.id, skills.clubId],
			name: "member_skills_club_id_skill_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.clubId, table.assessedBy],
			foreignColumns: [members.id, members.clubId],
			name: "member_skills_club_id_assessed_by_fkey"
		}).onDelete("set null"),
	primaryKey({ columns: [table.memberId, table.skillId], name: "member_skills_pkey"}),
]);

export const laneBookings = pgTable("lane_bookings", {
	clubId: uuid("club_id").notNull(),
	sessionId: uuid("session_id").notNull(),
	poolId: uuid("pool_id").notNull(),
	laneId: uuid("lane_id").notNull(),
	startsAt: timestamp("starts_at", { withTimezone: true, mode: 'date' }).notNull(),
	endsAt: timestamp("ends_at", { withTimezone: true, mode: 'date' }).notNull(),
}, (table) => [
	foreignKey({
			columns: [table.clubId, table.sessionId, table.startsAt, table.endsAt],
			foreignColumns: [classSessions.id, classSessions.clubId, classSessions.startsAt, classSessions.endsAt],
			name: "lane_bookings_club_id_session_id_starts_at_ends_at_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
			columns: [table.clubId, table.poolId, table.laneId],
			foreignColumns: [lanes.id, lanes.clubId, lanes.poolId],
			name: "lane_bookings_club_id_pool_id_lane_id_fkey"
		}),
	primaryKey({ columns: [table.sessionId, table.laneId], name: "lane_bookings_pkey"}),
]);

export const attendance = pgTable("attendance", {
	clubId: uuid("club_id").notNull(),
	sessionId: uuid("session_id").notNull(),
	memberId: uuid("member_id").notNull(),
	status: attendanceStatus().notNull(),
	distanceM: integer("distance_m"),
	effort: smallint(),
	notes: text(),
	planWorkoutId: uuid("plan_workout_id"),
	recordedBy: uuid("recorded_by"),
	recordedAt: timestamp("recorded_at", { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
}, (table) => [
	index("attendance_member_idx").using("btree", table.memberId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.clubId, table.sessionId],
			foreignColumns: [classSessions.id, classSessions.clubId],
			name: "attendance_club_id_session_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.clubId, table.memberId],
			foreignColumns: [members.id, members.clubId],
			name: "attendance_club_id_member_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.clubId, table.planWorkoutId],
			foreignColumns: [planWorkouts.id, planWorkouts.clubId],
			name: "attendance_club_id_plan_workout_id_fkey"
		}),
	foreignKey({
			columns: [table.clubId, table.recordedBy],
			foreignColumns: [members.id, members.clubId],
			name: "attendance_club_id_recorded_by_fkey"
		}).onDelete("set null"),
	primaryKey({ columns: [table.sessionId, table.memberId], name: "attendance_pkey"}),
	check("attendance_distance_m_check", sql`(distance_m >= 0) AND (distance_m <= 20000)`),
	check("attendance_effort_check", sql`(effort >= 1) AND (effort <= 10)`),
	check("attendance_check", sql`(status = 'present'::attendance_status) OR ((distance_m IS NULL) AND (effort IS NULL) AND (plan_workout_id IS NULL))`),
]);
