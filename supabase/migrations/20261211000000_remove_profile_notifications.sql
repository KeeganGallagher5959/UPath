ALTER TABLE public.profiles
DROP COLUMN IF EXISTS push_notifications,
DROP COLUMN IF EXISTS class_alerts;
