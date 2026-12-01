-- ══════════════════════════════════════════════════════════════════
-- GRUPO FOCO — Restauração da tabela de usuários (Opção A)
-- Recria: tabela usuarios + view usuarios_pub + funções (login/senha/perfil)
-- Seed: 7 usuários com as senhas padrão (SEM a Renara — removida a pedido)
-- Não toca em nenhum dado financeiro. Seguro para rodar novamente.
-- ══════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;

-- 1) Tabela base (senha em bcrypt)
create table if not exists public.usuarios (
  login text primary key,
  nome  text,
  senha text,
  role  text default 'funcionario',
  perms jsonb default '{}'::jsonb,
  ativo boolean default true
);

-- RLS tranca o acesso direto (esconde a senha). O acesso é só pela view + funções.
alter table public.usuarios enable row level security;

-- 2) Seed dos 7 usuários (senhas padrão, em bcrypt). Renara foi removida.
insert into public.usuarios (login, nome, senha, role, perms, ativo) values
  ('rodolfo', 'Rodolfo',  crypt('foco2026',     gen_salt('bf')), 'gestor',      '{}'::jsonb, true),
  ('ivan',    'Ivan',     crypt('ivan2026',     gen_salt('bf')), 'gestor',      '{}'::jsonb, true),
  ('joao',    'Joao',     crypt('joao2026',     gen_salt('bf')), 'gestor',      '{}'::jsonb, true),
  ('adriana', 'Adriana',  crypt('adriana2026',  gen_salt('bf')), 'gestor',      '{}'::jsonb, true),
  ('nirlany', 'Nirlany',  crypt('nirlany2026',  gen_salt('bf')), 'funcionario', '{}'::jsonb, true),
  ('wenya',   'Wenya',    crypt('wenya2026',    gen_salt('bf')), 'funcionario', '{}'::jsonb, true),
  ('henrique','Henrique', crypt('henrique2026', gen_salt('bf')), 'funcionario', '{}'::jsonb, true)
on conflict (login) do nothing;

-- 3) View pública SEM a senha (o app lê daqui)
create or replace view public.usuarios_pub as
  select login, nome, role, perms, ativo from public.usuarios;
grant select on public.usuarios_pub to anon, authenticated;

-- 4) Funções (SECURITY DEFINER — executam com privilégio para ler/gravar a tabela)

-- Login: confere a senha (bcrypt) e devolve {login,nome,role,perms} ou null
create or replace function public.gf_login(p_login text, p_senha text)
returns jsonb language sql security definer set search_path = public, extensions as $$
  select jsonb_build_object('login', u.login, 'nome', u.nome, 'role', u.role,
                            'perms', coalesce(u.perms, '{}'::jsonb))
  from public.usuarios u
  where lower(u.login) = lower(p_login)
    and u.ativo
    and u.senha = crypt(p_senha, u.senha)
  limit 1;
$$;

-- Gestor altera perfil + permissões de um usuário
create or replace function public.gf_set_perfil(p_login text, p_role text, p_perms jsonb)
returns void language sql security definer set search_path = public, extensions as $$
  update public.usuarios
     set role = p_role, perms = coalesce(p_perms, '{}'::jsonb)
   where lower(login) = lower(p_login);
$$;

-- Gestor troca a senha de um usuário
create or replace function public.gf_set_senha(p_login text, p_nova text)
returns void language sql security definer set search_path = public, extensions as $$
  update public.usuarios
     set senha = crypt(p_nova, gen_salt('bf'))
   where lower(login) = lower(p_login);
$$;

-- Usuário troca a própria senha (confere a atual). Retorna true/false.
create or replace function public.gf_set_minha_senha(p_login text, p_atual text, p_nova text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare ok boolean;
begin
  select (senha = crypt(p_atual, senha)) into ok
    from public.usuarios where lower(login) = lower(p_login) and ativo;
  if coalesce(ok, false) then
    update public.usuarios set senha = crypt(p_nova, gen_salt('bf')) where lower(login) = lower(p_login);
    return true;
  end if;
  return false;
end;
$$;

grant execute on function public.gf_login(text, text)                 to anon, authenticated;
grant execute on function public.gf_set_perfil(text, text, jsonb)     to anon, authenticated;
grant execute on function public.gf_set_senha(text, text)             to anon, authenticated;
grant execute on function public.gf_set_minha_senha(text, text, text) to anon, authenticated;

-- 5) Conferência
select login, nome, role, ativo from public.usuarios order by nome;
