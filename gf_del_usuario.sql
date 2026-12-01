-- ══════════════════════════════════════════════════════════════════
-- GRUPO FOCO — Função para excluir usuário (botão "Excluir" nos Acessos)
-- Remove o usuário da tabela. Não toca em dados financeiros.
-- ══════════════════════════════════════════════════════════════════
create or replace function public.gf_del_usuario(p_login text)
returns void language sql security definer set search_path = public, extensions as $$
  delete from public.usuarios where lower(login) = lower(p_login);
$$;

grant execute on function public.gf_del_usuario(text) to anon, authenticated;
