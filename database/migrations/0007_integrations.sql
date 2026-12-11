-- Microsoft 365: Outlook event id for each interview, so reschedules and cancellations update the same event. Safe to re-run.
set search_path = talentpool, public;
alter table interviews add column if not exists graph_event_id text;
