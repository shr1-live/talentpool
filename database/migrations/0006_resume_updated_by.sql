-- Sales can build a candidate's tailored resume; remember who last saved it. Safe to run more than once.
set search_path = talentpool, public;
alter table resumes add column if not exists updated_by uuid references profiles(id) on delete set null;
