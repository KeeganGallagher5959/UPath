DROP INDEX "public"."one_default_per_weekday";
DROP INDEX "public"."schedules_uid_weekday";
ALTER TABLE "public"."events"
  DROP CONSTRAINT "schedule_stops_location_id_fkey";
ALTER TABLE "public"."events"
  DROP CONSTRAINT "schedule_stops_schedule_id_fkey";
ALTER TABLE "public"."route_cache"
  DROP CONSTRAINT "route_cache_mode_check";
ALTER TABLE "public"."schedules"
  DROP CONSTRAINT "default_on_weekday";
ALTER TABLE "public"."schedules"
  DROP CONSTRAINT "schedules_weekday_check";
ALTER TABLE "public"."schedules"
  DROP COLUMN "is_default";
ALTER TABLE "public"."schedules"
  DROP COLUMN "weekday";
DROP TABLE "public"."events";
ALTER TABLE "public"."profiles"
  ADD COLUMN "push_notifications" boolean NOT NULL DEFAULT true;
ALTER TABLE "public"."profiles"
  ADD COLUMN "class_alerts" boolean NOT NULL DEFAULT true;
ALTER TABLE "public"."schedules"
  ADD COLUMN "ics" text NOT NULL DEFAULT 'BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//UPath//EN
END:VCALENDAR
'::text;
ALTER TABLE "public"."route_cache"
  ADD CONSTRAINT "route_cache_mode_check" CHECK ((mode = ANY (ARRAY['foot'::text, 'bike'::text, 'car'::text])));
ALTER TABLE "public"."schedules"
  ADD CONSTRAINT "schedules_ics_check" CHECK ((octet_length(ics) <= 1000000));
CREATE INDEX schedules_uid ON public.schedules USING btree (uid);
REVOKE ALL ("class_alerts") ON TABLE "public"."profiles" FROM "authenticated";
GRANT UPDATE ("class_alerts") ON TABLE "public"."profiles" TO "authenticated";
REVOKE ALL ("push_notifications") ON TABLE "public"."profiles" FROM "authenticated";
GRANT UPDATE ("push_notifications") ON TABLE "public"."profiles" TO "authenticated";
