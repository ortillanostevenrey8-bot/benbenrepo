create extension if not exists vector with schema extensions;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'walastik-documents',
  'walastik-documents',
  true,
  52428800,
  array['application/pdf', 'text/plain', 'text/markdown', 'text/csv']
)
on conflict (id) do update
set public = true,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.walastik_document_chunks (
  id bigint generated always as identity primary key,
  document_id text not null,
  filename text not null,
  chunk_index integer not null,
  section text not null default 'Document',
  page_number integer,
  content text not null,
  keywords text[] not null default '{}',
  embedding extensions.vector(768) not null,
  created_at timestamptz not null default now(),
  unique (document_id, chunk_index)
);

create index if not exists walastik_document_chunks_embedding_idx
  on public.walastik_document_chunks
  using hnsw (embedding extensions.vector_cosine_ops);

create index if not exists walastik_document_chunks_keywords_idx
  on public.walastik_document_chunks
  using gin (keywords);

alter table public.walastik_document_chunks enable row level security;
revoke all on public.walastik_document_chunks from anon, authenticated;
grant all on public.walastik_document_chunks to service_role;
grant usage, select on sequence public.walastik_document_chunks_id_seq to service_role;

create or replace function public.match_walastik_document_chunks(
  query_embedding extensions.vector(768),
  match_count integer default 30
)
returns table (
  id bigint,
  document_id text,
  filename text,
  section text,
  page_number integer,
  content text,
  keywords text[],
  vector_distance double precision
)
language sql
stable
set search_path = public, extensions
as $$
  select
    chunk.id,
    chunk.document_id,
    chunk.filename,
    chunk.section,
    chunk.page_number,
    chunk.content,
    chunk.keywords,
    (chunk.embedding <=> query_embedding)::double precision as vector_distance
  from public.walastik_document_chunks as chunk
  order by chunk.embedding <=> query_embedding
  limit greatest(1, least(match_count, 30));
$$;

create or replace function public.search_walastik_document_keywords(
  search_terms text[],
  result_limit integer default 100
)
returns table (
  id bigint,
  document_id text,
  filename text,
  section text,
  page_number integer,
  content text,
  keywords text[]
)
language sql
stable
set search_path = public
as $$
  select
    chunk.id,
    chunk.document_id,
    chunk.filename,
    chunk.section,
    chunk.page_number,
    chunk.content,
    chunk.keywords
  from public.walastik_document_chunks as chunk
  where chunk.keywords && search_terms
  limit greatest(1, least(result_limit, 100));
$$;

revoke all on function public.match_walastik_document_chunks(extensions.vector, integer)
  from public, anon, authenticated;
revoke all on function public.search_walastik_document_keywords(text[], integer)
  from public, anon, authenticated;
grant execute on function public.match_walastik_document_chunks(extensions.vector, integer)
  to service_role;
grant execute on function public.search_walastik_document_keywords(text[], integer)
  to service_role;
