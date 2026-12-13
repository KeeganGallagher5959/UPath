-- Remove the bus option and drop push_notification + class_alert  
UPDATE public.profiles
SET mode = 'foot'
WHERE mode = 'bus';
ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_mode_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_mode_check
  CHECK (mode IN ('foot', 'bike', 'car'));
ALTER TABLE public.profiles
  DROP COLUMN push_notifications,
  DROP COLUMN class_alerts;
