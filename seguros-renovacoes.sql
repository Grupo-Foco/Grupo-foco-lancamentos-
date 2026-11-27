create table if not exists public.seguros_renovacoes (
  id                bigint generated always as identity primary key,
  seguro_id         bigint references public.seguros(id) on delete cascade,
  apolice_anterior  text,
  vigencia_anterior date,
  apolice_nova      text,
  vigencia_nova     date,
  valor_segurado    numeric,
  seguradora        text,
  corretor          text,
  observacoes       text,
  boleto_path       text,
  nota_path         text,
  renovado_por      text,
  renovado_em       timestamptz default now()
);

alter table public.seguros_renovacoes add column if not exists boleto_path text;
alter table public.seguros_renovacoes add column if not exists nota_path text;

create index if not exists idx_seg_renov on public.seguros_renovacoes(seguro_id);

alter table public.seguros_renovacoes enable row level security;
drop policy if exists seg_renov_all on public.seguros_renovacoes;
create policy seg_renov_all on public.seguros_renovacoes for all using (true) with check (true);
grant select, insert, update, delete on public.seguros_renovacoes to anon, authenticated;
