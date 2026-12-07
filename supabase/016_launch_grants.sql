-- Shakewise: let the server (secret key = service_role) use the tables from 015_launch.sql.
-- This project doesn't grant new tables to service_role by itself, so without this the Pro code,
-- welcome email and feedback routes get "permission denied". Already run in production (Dec 7, 2026).
-- Safe to run again.
grant select, update on table public.pro_codes to service_role;
grant select, insert, delete on table public.welcome_emails to service_role;
grant select, insert on table public.feedback to service_role;
