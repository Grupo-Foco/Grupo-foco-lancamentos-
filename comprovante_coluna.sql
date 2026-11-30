-- Grupo Foco · adiciona a coluna para guardar o(s) comprovante(s) de pagamento no lançamento.
-- Rode no Supabase (SQL Editor). Cria a coluna com o MESMO tipo de boleto_paths/nf_paths.
-- Seguro para rodar mais de uma vez (IF NOT EXISTS).

DO $$
DECLARE t text;
BEGIN
  SELECT data_type INTO t
    FROM information_schema.columns
   WHERE table_schema='public' AND table_name='lancamentos' AND column_name='boleto_paths';

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema='public' AND table_name='lancamentos' AND column_name='comprovante_paths'
  ) THEN
    IF t = 'jsonb' THEN
      EXECUTE 'ALTER TABLE public.lancamentos ADD COLUMN comprovante_paths jsonb DEFAULT ''[]''::jsonb';
    ELSE
      EXECUTE 'ALTER TABLE public.lancamentos ADD COLUMN comprovante_paths text[]';
    END IF;
  END IF;
END $$;
