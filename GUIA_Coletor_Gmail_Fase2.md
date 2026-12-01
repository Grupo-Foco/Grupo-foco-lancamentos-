# Coletor de e-mails → Bandeja de Pendentes (Fase 2)

Isto liga a caixa **nirlanny@ciagricola.com.br** à bandeja **📥 Pendentes** do sistema.
Depois de instalado, roda **sozinho** de 15 em 15 minutos. Você faz a instalação **uma vez**.

> **Importante:** quem lê a caixa é o **seu próprio script**, rodando nos servidores do Google.
> O Claude **não** fica com acesso ao seu e-mail e **não** roda no dia a dia.
> Não há senha no script — ele usa a mesma chave pública do Supabase que o sistema já usa.

---

## Passo a passo (≈ 5 minutos)

**1. Entre no Gmail com a conta certa.**
Abra o Gmail **logado em nirlanny@ciagricola.com.br** (é essa conta que vai ser lida).

**2. Abra o Apps Script.**
Em outra aba, vá em **https://script.google.com** → **Novo projeto**.
(Confirme no canto superior direito que está logado como **nirlanny**.)

**3. Cole o código.**
Apague o conteúdo do arquivo `Código.gs` que veio em branco e **cole todo o conteúdo de `coletor_gmail.gs`** (o arquivo que mandei). Clique no **disquete (Salvar)**.

**4. Autorize (é aqui que você dá o "ok" — uma vez só).**
No topo, no seletor de função escolha **`coletarEmails`** e clique em **▶ Executar**.
O Google vai pedir autorização:
- **Revisar permissões** → escolha a conta **nirlanny@ciagricola.com.br**;
- se aparecer "Google não verificou este app", clique em **Avançado → Acessar (nome do projeto)**;
- **Permitir**.

> Essas permissões são do **seu** script: ler os e-mails desta caixa e fazer requisições ao Supabase. Nada além disso.

**5. Confira o primeiro teste.**
Depois de executar, abra o sistema (**grupo-foco.github.io**), dê **⌘+Shift+R** e veja a bandeja **📥 Pendentes** — os e-mails não-lidos com PDF a partir de **01/12** devem aparecer, já **com os anexos**. Clique em **Lançar** em um deles: agora ele baixa o boleto/NF, põe nas caixas e lê sozinho.

**6. Ligue o automático (gatilho de 15 min).**
Volte ao Apps Script, no seletor de função escolha **`instalarGatilho`** e clique em **▶ Executar** uma vez.
Pronto — a partir daí ele roda sozinho a cada 15 minutos. (Dá pra conferir/editar em **⏰ Acionadores**, no menu da esquerda.)

---

## Como ele decide o que entra

- Só entra e-mail **não-lido**, **com anexo PDF (ou XML)**, **a partir de 01/12/2026**.
- O marketing (Syngenta, Claro Clube, Onvio) normalmente vem **sem anexo** → é ignorado sozinho.
- O mesmo e-mail **nunca entra duas vezes** (dedupe pelo id do e-mail).
- O e-mail **continua não-lido e sem rótulo** — a caixa fica igual pra vocês.
- Cada anexo cai na caixa certa pelo nome: *boleto/título/fatura* → Boleto; *nfe/danfe/nota/xml* → NF; *comprovante/recibo/pix* → Comprovante. Se errar, é só ajustar na hora do lançamento.

## Ajustes rápidos (se quiser)

Tudo no topo do `coletor_gmail.gs`:
- **`CORTE`** — a data de corte (hoje `2026/11/30`, ou seja, pega de 01/12 em diante).
- **`MAX_THREADS`** — quantos e-mails olha por execução (25).
- Para **ligar outra caixa** depois, é só criar **outro projeto** Apps Script logado naquela conta, colar o mesmo código e trocar o `CAIXA`. Todas as caixas caem na **mesma** bandeja.

## Como desligar

No Apps Script → **⏰ Acionadores** → apague o acionador de `coletarEmails`. Ele para na hora. (Nada é apagado; só deixa de coletar.)

## Se algo não aparecer

- Confirme que o e-mail está **não-lido** e é **de 01/12 em diante**.
- Em **Execuções** (menu esquerdo) dá pra ver se rodou e eventuais erros (`Logger.log`).
- Anexo muito grande (>~25 MB) pode não subir; o resto do e-mail segue normal.
