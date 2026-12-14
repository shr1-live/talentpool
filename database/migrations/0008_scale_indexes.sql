-- Indexes for a few hundred people and a busy pipeline (sized for 300+ users). Safe to re-run.
set search_path = talentpool, public;

-- talent pool and ranking: active candidates, ordered by free hours
create index if not exists profiles_active_candidates_idx on profiles (hours_booked, full_name) where role = 'candidate' and active;
create index if not exists profiles_project_end_idx on profiles (project_end_date) where project_end_date is not null;
create index if not exists profiles_email_lower_idx on profiles (lower(email));

-- unread badge: count only what's unread
create index if not exists notifications_unread_idx on notifications (profile_id) where read_at is null;
create index if not exists notifications_req_type_idx on notifications (requirement_id, type);

-- pipeline lookups by person (requirements a person is on, interests a person sent)
create index if not exists shortlists_profile_idx on shortlists (profile_id);
create index if not exists interests_profile_idx on interests (profile_id);
create index if not exists match_scores_profile_idx on match_scores (profile_id, total desc);

-- reminders worker and clash checks
create index if not exists interviews_upcoming_idx on interviews (starts_at) where status in ('scheduled', 'rescheduled');
create index if not exists participants_pending_feedback_idx on interview_participants (interview_id) where outcome = 'pending';

-- resumes by person
create index if not exists resumes_profile_idx on resumes (profile_id, updated_at desc);

analyze profiles; analyze notifications; analyze match_scores;
