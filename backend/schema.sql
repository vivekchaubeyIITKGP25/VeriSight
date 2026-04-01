create extension if not exists "uuid-ossp";

create table workspaces (
  id uuid primary key default uuid_generate_v4(),
  name text not null,
  slug text not null unique,
  retention_days integer not null default 7,
  created_at timestamptz not null default now()
);

create table users (
  id uuid primary key default uuid_generate_v4(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  email text not null,
  full_name text,
  role text not null default 'analyst',
  created_at timestamptz not null default now(),
  unique (workspace_id, email)
);

create table api_clients (
  id uuid primary key default uuid_generate_v4(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  client_name text not null,
  api_key_hash text not null,
  scopes jsonb not null default '[]'::jsonb,
  rate_limit_per_minute integer not null default 60,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table verification_jobs (
  id uuid primary key default uuid_generate_v4(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  submitted_by uuid references users(id) on delete set null,
  source_surface text not null,
  input_type text not null,
  privacy_mode text not null default 'ephemeral',
  status text not null default 'queued',
  final_score numeric(5,2),
  verdict text,
  confidence_level text,
  agreement_score numeric(5,2),
  summary text,
  latency_ms integer,
  reverse_search_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  deleted_at timestamptz
);

create index verification_jobs_workspace_created_idx
  on verification_jobs (workspace_id, created_at desc);

create table media_assets (
  id uuid primary key default uuid_generate_v4(),
  job_id uuid not null references verification_jobs(id) on delete cascade,
  storage_key text,
  external_url text,
  media_type text not null,
  mime_type text,
  file_size_bytes bigint,
  width integer,
  height integer,
  duration_seconds numeric(10,3),
  sha256 text,
  exif jsonb,
  preprocessing jsonb,
  created_at timestamptz not null default now()
);

create table model_runs (
  id uuid primary key default uuid_generate_v4(),
  job_id uuid not null references verification_jobs(id) on delete cascade,
  media_asset_id uuid references media_assets(id) on delete cascade,
  model_family text not null,
  model_name text not null,
  version text not null,
  prediction text not null,
  confidence numeric(6,5) not null,
  weight numeric(6,5),
  latency_ms integer,
  explanation text,
  raw_output jsonb not null default '{}'::jsonb,
  calibration jsonb,
  created_at timestamptz not null default now()
);

create index model_runs_job_family_idx
  on model_runs (job_id, model_family);

create table evidence_artifacts (
  id uuid primary key default uuid_generate_v4(),
  job_id uuid not null references verification_jobs(id) on delete cascade,
  model_run_id uuid references model_runs(id) on delete cascade,
  artifact_type text not null,
  label text,
  storage_key text,
  geometry jsonb,
  explanation text,
  created_at timestamptz not null default now()
);

create table feedback_reports (
  id uuid primary key default uuid_generate_v4(),
  job_id uuid not null references verification_jobs(id) on delete cascade,
  submitted_by uuid references users(id) on delete set null,
  feedback_type text not null,
  corrected_verdict text,
  notes text,
  created_at timestamptz not null default now()
);

create table job_events (
  id uuid primary key default uuid_generate_v4(),
  job_id uuid not null references verification_jobs(id) on delete cascade,
  event_type text not null,
  actor_type text not null,
  actor_id uuid,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index job_events_job_created_idx
  on job_events (job_id, created_at desc);
