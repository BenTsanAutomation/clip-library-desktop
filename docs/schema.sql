-- Founder-ready upgrade schema for Postgres / Supabase later

create table users (
  id uuid primary key,
  email text unique not null,
  display_name text,
  avatar_url text,
  created_at timestamptz default now() not null
);

create table libraries (
  id uuid primary key,
  owner_user_id uuid references users(id),
  name text not null,
  description text,
  visibility text not null check (visibility in ('private', 'shared')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null
);

create table saved_items (
  id uuid primary key,
  library_id uuid not null references libraries(id) on delete cascade,
  source_url text not null,
  canonical_url text not null,
  source_platform text not null,
  content_type text not null,
  title text,
  caption_text text,
  creator_name text,
  creator_handle text,
  thumbnail_url text,
  primary_category text,
  summary text,
  classification_confidence numeric,
  processing_status text not null,
  metadata_json jsonb default '{}'::jsonb,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null
);

create table tags (
  id uuid primary key,
  name text unique not null,
  slug text unique not null,
  tag_type text not null
);

create table item_tags (
  item_id uuid not null references saved_items(id) on delete cascade,
  tag_id uuid not null references tags(id) on delete cascade,
  source text not null,
  confidence numeric,
  primary key (item_id, tag_id)
);

create index idx_saved_items_library_created_at on saved_items(library_id, created_at desc);
create index idx_saved_items_platform on saved_items(source_platform);
create index idx_saved_items_category on saved_items(primary_category);
