-- ══════════════════════════════════════════════════════════════════
-- GRUPO FOCO — Leitura automática por e-mail · FASE 1 (estrutura)
-- 1) Título do e-mail no lançamento   2) Bandeja de pendentes   3) RPC do coletor
-- Não toca em nenhum dado financeiro existente. Seguro para rodar de novo.
-- ══════════════════════════════════════════════════════════════════

-- 1) Título (assunto do e-mail) no lançamento — rastro de qual e-mail veio
alter table public.lancamentos add column if not exists titulo text;

-- 2) Bandeja de pendentes (itens coletados do e-mail, aguardando confirmação)
create table if not exists public.lancamentos_pendentes (
  id          bigint generated always as identity primary key,
  message_id  text,                               -- id do e-mail (dedupe)
  origem      text,                               -- caixa que recebeu (ex.: nirlanny@ciagricola.com.br)
  remetente   text,                               -- quem enviou
  titulo      text,                               -- assunto do e-mail
  data_email  timestamptz,                        -- data do e-mail
  arquivos    jsonb   default '[]'::jsonb,         -- caminhos no Storage (bucket "anexos", pasta inbox/)
  tipo        text,                               -- 'boleto' | 'nf' | 'comprovante' | 'desconhecido'
  chave_nf    text,                               -- 44 dígitos (dedupe NF)
  hash        text,                               -- hash do anexo principal (dedupe)
  status      text    default 'pendente',         -- 'pendente' | 'lancado' | 'descartado'
  lancamento_id bigint,                            -- id do lançamento gerado (quando confirmado)
  criado_em   timestamptz default now()
);

-- Mesma confiança da tabela de lançamentos: a chave anon já lê/grava via app (auth no app).
alter table public.lancamentos_pendentes enable row level security;
drop policy if exists pend_all on public.lancamentos_pendentes;
create policy pend_all on public.lancamentos_pendentes
  for all to anon, authenticated using (true) with check (true);

-- 3) RPC do coletor (Fase 2): insere só se ainda não existe (dedupe por message_id / chave_nf / hash)
create or replace function public.gf_inbox_add(p jsonb)
returns bigint language plpgsql security definer set search_path = public, extensions as $$
declare novo bigint;
begin
  if exists (
    select 1 from public.lancamentos_pendentes lp
    where (nullif(p->>'message_id','') is not null and lp.message_id = p->>'message_id')
       or (nullif(p->>'chave_nf','')   is not null and lp.chave_nf   = p->>'chave_nf')
       or (nullif(p->>'hash','')       is not null and lp.hash       = p->>'hash')
  ) then
    return null;  -- já existe, não duplica
  end if;
  insert into public.lancamentos_pendentes
    (message_id, origem, remetente, titulo, data_email, arquivos, tipo, chave_nf, hash)
  values
    (nullif(p->>'message_id',''), nullif(p->>'origem',''), nullif(p->>'remetente',''),
     nullif(p->>'titulo',''), (nullif(p->>'data_email',''))::timestamptz,
     coalesce(p->'arquivos','[]'::jsonb),
     nullif(p->>'tipo',''), nullif(p->>'chave_nf',''), nullif(p->>'hash',''))
  returning id into novo;
  return novo;
end; $$;
grant execute on function public.gf_inbox_add(jsonb) to anon, authenticated;

-- Conferência
select 'coluna titulo' as item, count(*) filter (where column_name='titulo') as ok
  from information_schema.columns where table_name='lancamentos'
union all
select 'tabela pendentes', count(*) from information_schema.tables where table_name='lancamentos_pendentes';
