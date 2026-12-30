-- Avisos de renovação às seguradoras parceiras. Pode rodar mais de uma vez.
create table if not exists public.seguros_contatos (
  id bigint generated always as identity primary key,
  tipo text not null default 'parceiro',      -- 'parceiro' ou 'resposta' (quem recebe as propostas)
  nome text not null, empresa text, whats text, email text,
  ativo boolean not null default true, observacoes text,
  criado_por text, criado_em timestamptz default now()
);
create table if not exists public.seguros_avisos (
  id bigint generated always as identity primary key,
  chave text not null, apolice text, vigencia date,
  contato_id bigint references public.seguros_contatos(id) on delete set null,
  contato_nome text, etapa text, canal text,
  enviado_por text, enviado_em timestamptz default now()
);
create table if not exists public.seguros_propostas (
  id bigint generated always as identity primary key,
  chave text not null, apolice text, vigencia date, seguro_ids bigint[], itens text,
  contato_id bigint references public.seguros_contatos(id) on delete set null,
  contato_nome text, seguradora text,
  situacao text not null default 'proposta',  -- 'proposta' ou 'sem_interesse'
  valor numeric, observacoes text, escolhida boolean not null default false,
  criado_por text, criado_em timestamptz default now()
);
create index if not exists idx_seg_avisos_chave on public.seguros_avisos(chave);
create index if not exists idx_seg_prop_chave on public.seguros_propostas(chave);
do $$ declare t text; begin
  foreach t in array array['seguros_contatos','seguros_avisos','seguros_propostas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t||'_all', t);
    execute format('create policy %I on public.%I for all using (true) with check (true)', t||'_all', t);
    execute format('grant select, insert, update, delete on public.%I to anon, authenticated', t);
  end loop;
end $$;
notify pgrst, 'reload schema';
