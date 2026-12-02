# Puxar dados do e-mail → Bandeja de Pendentes (guia de implantação)

Como replicar na **Foco Logística** o que montamos no Grupo Foco: e-mails com boleto/NF/comprovante
viram **pendências** que o funcionário confere e lança com 1 clique.

## Arquitetura (3 peças)

1. **Coletor (Google Apps Script)** — preso a cada caixa Gmail. É **"burro"**: só acha o e-mail,
   sobe os anexos no Storage e cria a pendência. Instala **uma vez por caixa** e nunca mais mexe.
2. **Supabase** — tabela `lancamentos_pendentes` + RPC `gf_inbox_add` + colunas `titulo`/`origem`.
3. **Sistema (o HTML da Logística)** — a **bandeja** 📥, que baixa os anexos, **classifica, lê e
   preenche** o formulário, e ao salvar marca `origem='email'`.

**Princípio:** toda a inteligência (classificar, ler) fica no **sistema** (deploy central). O coletor
é fixo. Assim, melhorias futuras **não** exigem re-colar o script nas caixas.

**Fluxo:** coletor acha e-mail não-lido com PDF (a partir da data de corte) → sobe PDFs no bucket
`anexos/inbox/<id-do-email>/` → cria a pendência (dedupe pelo id do e-mail; **não** marca lido, **não**
rotula). No sistema, "📥 Pendentes" → **Lançar** baixa os PDFs, joga nas caixas certas, roda os
leitores e preenche o form (campos não-lidos ficam em vermelho). Ao salvar, a pendência vira
`lancado` e o lançamento ganha `origem='email'` (selo ✉ na lista).

> **Pré-requisito:** a Logística precisa já ter o **leitor de NF/boleto** (guia anterior) — ou seja, as
> funções `autoLerNf`, `autoLerBoleto`, `autoLerComprovante`, `_adicionarArquivos` (slots de anexo),
> `getUrlAnexo` (URL assinada do Storage), `sb()`, `showView`, `showToast`, `confirmar`, `clearForm`.
> Se já tem, a bandeja só **pluga**. Use **as credenciais do Supabase da Logística** em tudo (URL, anon key, bucket).

---

## 1) Supabase da Logística — rodar este SQL uma vez

```sql
-- titulo (assunto do e-mail) e origem (email/manual) no lançamento
alter table public.lancamentos add column if not exists titulo text;
alter table public.lancamentos add column if not exists origem text;

-- Bandeja de pendentes
create table if not exists public.lancamentos_pendentes (
  id          bigint generated always as identity primary key,
  message_id  text,                          -- id do e-mail (dedupe)
  origem      text,                          -- caixa que recebeu (rotulo)
  remetente   text,
  titulo      text,                          -- assunto do e-mail
  data_email  timestamptz,
  arquivos    jsonb   default '[]'::jsonb,   -- [{path, nome}] no bucket "anexos", pasta inbox/
  tipo        text,                          -- opcional (o site recalcula)
  chave_nf    text,
  hash        text,
  status      text    default 'pendente',    -- 'pendente' | 'lancado' | 'descartado'
  lancamento_id bigint,
  criado_em   timestamptz default now()
);
alter table public.lancamentos_pendentes enable row level security;
drop policy if exists pend_all on public.lancamentos_pendentes;
create policy pend_all on public.lancamentos_pendentes
  for all to anon, authenticated using (true) with check (true);

-- RPC do coletor: insere se ainda nao existe (dedupe por message_id/chave_nf/hash)
create or replace function public.gf_inbox_add(p jsonb)
returns bigint language plpgsql security definer set search_path = public, extensions as $$
declare novo bigint;
begin
  if exists (select 1 from public.lancamentos_pendentes lp
    where (nullif(p->>'message_id','') is not null and lp.message_id = p->>'message_id')
       or (nullif(p->>'chave_nf','')   is not null and lp.chave_nf   = p->>'chave_nf')
       or (nullif(p->>'hash','')       is not null and lp.hash       = p->>'hash')) then
    return null;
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
```

O bucket é o **mesmo dos anexos** que a Logística já usa (privado, URL assinada). Os arquivos entram
em `inbox/<id-do-email>/`.

---

## 2) Coletor Apps Script — instalar uma vez por caixa

Use o arquivo **`coletor_gmail.gs`** (o "final/burro"). No topo, ajuste 4 linhas para a Logística:

```js
var SB_URL    = 'https://SEU-PROJETO-LOGISTICA.supabase.co';  // Supabase da Logistica
var SB_KEY    = 'ANON_KEY_DA_LOGISTICA';
var SB_BUCKET = 'anexos';                        // nome do bucket de anexos da Logistica
var CAIXA     = 'email-da-caixa@dominio.com';    // so um rotulo de origem
var CORTE     = '2026/11/30';                    // pega e-mails DEPOIS desta data
```

**Instalar** (logado na conta da caixa):
1. `script.google.com` → confirme a conta no canto → **Novo projeto**.
2. Apague o código em branco, cole o `coletor_gmail.gs`, **Salvar**.
3. Rode **`coletarEmails`** → **Avançado → Acessar (não seguro) → Permitir** (Gmail + serviço externo + executar ausente). "Não verificado" é normal: é script interno.
4. Rode **`instalarGatilho`** → roda sozinho a cada 15 min.

Para **outra caixa**: novo projeto na conta dela, mesmo código, troca só o `CAIXA`. Todas caem na mesma bandeja.

O coletor só pega e-mail **não-lido**, **com PDF/XML**, **a partir do CORTE**; **não** marca lido nem
rotula (a caixa fica intocada); e **nunca** duplica (dedupe pelo id do e-mail).

---

## 3) Sistema (HTML da Logística) — adições

**a) Selo no cabeçalho** (perto dos outros botões do topo):
```html
<button id="btn-pendentes" onclick="abrirBandeja()" style="display:none;font-size:11px;padding:5px 13px;background:rgba(93,138,168,0.22);border:1px solid rgba(93,138,168,0.5);border-radius:8px;color:#b8d4e8;cursor:pointer;font-family:'DM Mono',monospace;letter-spacing:.05em;font-weight:600;position:relative;">📥 Pendentes<span id="pend-badge" style="display:none;position:absolute;top:-8px;right:-8px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:#c0392b;color:#fff;font-size:10px;font-weight:700;line-height:18px;text-align:center;font-family:'DM Mono',monospace;">0</span></button>
```
E no login/permissões, mostre e carregue:
```js
var btnPend = document.getElementById('btn-pendentes');
if(btnPend){ btnPend.style.display=''; if(typeof carregarPendentes==='function') carregarPendentes(); }
```

**b) Modal da bandeja** (no corpo da página):
```html
<div class="modal-overlay" id="bandejaOv">
  <div class="modal" style="max-width:720px;">
    <div class="modal-header">
      <div><h2 style="margin:0;font-size:18px;">📥 Pendentes de lançamento</h2>
      <p style="margin:4px 0 0;font-size:12px;color:#8a8a7a;">Itens recebidos por e-mail. Clique em Lançar para conferir.</p></div>
      <button onclick="fecharBandeja()" style="background:none;border:none;font-size:22px;cursor:pointer;">×</button>
    </div>
    <div id="bandeja-lista" style="padding:16px 24px 24px;"></div>
  </div>
</div>
```

**c) Campo Título no topo do formulário:**
```html
<div class="field" id="field_titulo" style="margin:0 0 16px;">
  <label>Título <span style="font-weight:400;font-size:11px;color:#8a8a7a;">· referência do e-mail (opcional)</span></label>
  <input type="text" id="f_titulo" placeholder="Ex.: SIGA NFE E BOLETO REFERENTE..." autocomplete="off">
</div>
```

**d) No salvar:** inclua `titulo` e `origem` no objeto do lançamento, e marque a pendência:
```js
// dentro do obj do lançamento:
titulo:(document.getElementById('f_titulo')||{value:''}).value.trim()||null,
// logo após montar o obj (só em lançamento novo):
if(!editingId) obj.origem = window._pendenteAtivo ? 'email' : 'manual';
// no sucesso do salvar, ANTES do clearForm():
if(window._pendenteAtivo){ try{ await marcarPendenteLancado(window._pendenteAtivo); }catch(e){} window._pendenteAtivo=null; }
// no clearForm(): window._pendenteAtivo=null; e limpar f_titulo
```

**e) Selo ✉ na lista** (na célula de selos B/NF da linha):
```js
if(String(l.origem||'')==='email') s += '<span title="Veio de e-mail — confira antes de pagar" style="display:inline-block;background:#5d8aa8;color:#fff;border-radius:4px;padding:2px 5px;margin:1px;">✉</span>';
```

**f) O módulo da bandeja (JS)** — cole este bloco inteiro:
```js
/* ===== BANDEJA DE PENDENTES ===== */
var _pendentes = [];
window._pendenteAtivo = null;

async function carregarPendentes(){
  try{ var r = await sb('lancamentos_pendentes?select=*&status=eq.pendente&order=criado_em.desc');
    _pendentes = Array.isArray(r) ? r : []; }catch(e){ _pendentes = []; }
  atualizarBadgePend();
}
function atualizarBadgePend(){
  var b=document.getElementById('pend-badge'); if(!b) return;
  var n=_pendentes.length; b.textContent=n; b.style.display=n?'':'none';
}
function abrirBandeja(){ carregarPendentes().then(function(){ renderBandeja(); var ov=document.getElementById('bandejaOv'); if(ov) ov.classList.add('open'); }); }
function fecharBandeja(){ var ov=document.getElementById('bandejaOv'); if(ov) ov.classList.remove('open'); }

// Classificação dos anexos — fica AQUI (no sistema), não no coletor.
function classificarSlotApp(nome, titulo, nAnexos){
  var n=(nome||'').toLowerCase();
  if(/comprovante|recibo|\bpix\b|\bted\b|transfer/.test(n)) return 'comprovante';
  if(/boleto|titulo|cobran|fatura|sua.?conta|claro|vivo|\btim\b|enel|energia|equatorial|celg|sanea|\bagua\b/.test(n)) return 'boleto';
  if(/nfe|nf-e|danfe|\.xml$|nota|^nf[\s_.\-]/.test(n)) return 'nf';
  if(nAnexos===1 && titulo){ var a=String(titulo).toLowerCase();
    if(/comprovante|recibo/.test(a)) return 'comprovante';
    if(/boleto|fatura|cobran|t.tulo|\bconta\b/.test(a)) return 'boleto'; }
  return 'nf';
}
function _slotDoArquivo(a, titulo, nArq){
  var s=a&&a.slot; if(s==='boleto'||s==='nf'||s==='comprovante') return s;
  return classificarSlotApp(a&&a.nome, titulo, nArq);
}
function _tipoGeralApp(arqs, titulo){
  arqs=Array.isArray(arqs)?arqs:[];
  var slots=arqs.map(function(a){ return _slotDoArquivo(a,titulo,arqs.length); });
  if(slots.indexOf('comprovante')>=0) return 'comprovante';
  if(slots.indexOf('boleto')>=0) return 'boleto';
  if(slots.indexOf('nf')>=0) return 'nf';
  return 'desconhecido';
}
function _tipoBadge(tipo){
  var map={boleto:['🏦 Boleto','#5d8aa8'],nf:['🧾 Nota fiscal','#4a8c5c'],comprovante:['💸 Comprovante','#c8a84b'],desconhecido:['📎 A conferir','#8a8a7a']};
  var x=map[tipo]||map.desconhecido;
  return '<span style="font-size:10px;font-weight:700;color:#fff;background:'+x[1]+';border-radius:6px;padding:2px 8px;font-family:DM Mono,monospace;">'+x[0]+'</span>';
}
function renderBandeja(){
  var box=document.getElementById('bandeja-lista'); if(!box) return;
  if(!_pendentes.length){ box.innerHTML='<div style="text-align:center;color:#8a8a7a;padding:30px 0;">Nenhum item pendente. 🎉</div>'; return; }
  box.innerHTML=_pendentes.map(function(p){
    var arqs=Array.isArray(p.arquivos)?p.arquivos:[]; var nArq=arqs.length;
    var dt=p.data_email?new Date(p.data_email).toLocaleDateString('pt-BR'):'';
    return '<div style="border:1px solid #e8e0d0;border-radius:12px;padding:14px 16px;margin-bottom:12px;display:flex;gap:12px;flex-wrap:wrap;">'+
      '<div style="flex:1;min-width:220px;">'+
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:4px;">'+_tipoBadge(p.tipo||_tipoGeralApp(p.arquivos,p.titulo))+
          '<span style="font-size:11px;color:#8a8a7a;font-family:DM Mono,monospace;">'+(p.remetente?_escapeHtml(p.remetente):'')+(dt?' · '+dt:'')+'</span></div>'+
        '<div style="font-weight:600;font-size:14px;">'+_escapeHtml(p.titulo||'(sem assunto)')+'</div>'+
        '<div style="font-size:11px;color:#8a8a7a;margin-top:3px;">'+(nArq?('📎 '+nArq+' anexo(s)'):'sem anexo')+(p.origem?(' · '+_escapeHtml(p.origem)):'')+'</div>'+
      '</div>'+
      '<div style="display:flex;gap:8px;">'+
        '<button class="btn btn-primary" style="padding:7px 14px;font-size:12px;" onclick="abrirPendente('+p.id+')">Lançar</button>'+
        '<button class="btn" style="padding:7px 12px;font-size:12px;background:transparent;color:#8a8a7a;border:1.5px solid #e8e0d0;" onclick="descartarPendente('+p.id+')">Descartar</button>'+
      '</div></div>';
  }).join('');
}

// Baixa anexo do Storage -> File (FORÇA application/pdf; Storage entrega octet-stream)
async function _pendenteBaixarArquivo(path, nome){
  var url=await getUrlAnexo(path); if(!url) return null;
  var resp=await fetch(url); if(!resp.ok) return null;
  var blob=await resp.blob();
  nome=nome||(path.split('/').pop()||'arquivo.pdf');
  var low=nome.toLowerCase(), tipo;
  if(/\.pdf$/.test(low)) tipo='application/pdf';
  else if(/\.xml$/.test(low)) tipo='text/xml';
  else if(/\.(png|jpe?g|gif|webp)$/.test(low)) tipo='image/'+low.split('.').pop().replace('jpg','jpeg');
  else tipo=blob.type||'application/pdf';
  return new File([blob], nome, {type:tipo});
}

async function abrirPendente(id){
  var p=_pendentes.find(function(x){return x.id===id;}); if(!p) return;
  clearForm();
  var ft=document.getElementById('f_titulo'); if(ft) ft.value=p.titulo||'';
  window._pendenteAtivo=id;
  fecharBandeja(); showView('form');
  try{ window.scrollTo({top:0,behavior:'smooth'}); }catch(e){}
  showToast('📥 Lendo anexos do item…');
  var arqs=Array.isArray(p.arquivos)?p.arquivos:[];
  var porSlot={boleto:[],nf:[],comprovante:[]};
  for(var i=0;i<arqs.length;i++){
    var a=arqs[i]||{}; var slot=_slotDoArquivo(a,p.titulo,arqs.length);
    var file=null; try{ file=await _pendenteBaixarArquivo(a.path,a.nome); }catch(e){}
    if(file){ porSlot[slot].push(file); if(typeof _adicionarArquivos==='function') _adicionarArquivos(slot,[file]); }
  }
  try{
    if(porSlot.comprovante.length){ if(typeof autoLerComprovante==='function') await autoLerComprovante(porSlot.comprovante); }
    else { if(porSlot.nf.length && typeof autoLerNf==='function') await autoLerNf(porSlot.nf);
           if(porSlot.boleto.length && typeof autoLerBoleto==='function') await autoLerBoleto(porSlot.boleto); }
  }catch(e){}
  showToast('✅ Confira os campos em vermelho e salve.');
}

async function marcarPendenteLancado(id){
  await sb('lancamentos_pendentes?id=eq.'+id, { method:'PATCH', body: JSON.stringify({ status:'lancado' }) });
  _pendentes=_pendentes.filter(function(x){return x.id!==id;}); atualizarBadgePend();
}
async function descartarPendente(id){
  var ok=await confirmar('Descartar este item? Ele sai da bandeja e não vira lançamento.', {titulo:'Descartar pendente', okLabel:'Descartar'});
  if(!ok) return;
  try{ await sb('lancamentos_pendentes?id=eq.'+id, { method:'PATCH', body: JSON.stringify({ status:'descartado' }) });
    _pendentes=_pendentes.filter(function(x){return x.id!==id;}); atualizarBadgePend(); renderBandeja();
    showToast('Item descartado.'); }catch(e){ showToast('Erro ao descartar',true); }
}
```

---

## Lições aprendidas (não repetir os erros)

- **Storage entrega `application/octet-stream`.** Ao baixar da bandeja, **force** `application/pdf`
  pelo nome do arquivo — senão o "ver" (iframe) não renderiza e parece que o anexo não está lá.
- **Dedupe pelo `message_id`.** O coletor não marca lido nem rotula; a caixa fica intocada. O que
  evita reprocessar é o id do e-mail na tabela.
- **Não varrer o histórico.** `is:unread has:attachment after:<CORTE>`. Comece do dia da implantação.
- **Classificação pelo NOME do arquivo** (+ assunto quando há 1 anexo só). Fica no **sistema**, não no
  coletor — assim ajustes são deploy central.
- **Comentários do `.gs` só em ASCII.** Caracteres enfeitados (═, →) quebram a colagem no Apps Script.
- **Content-type no upload:** mande `.pdf` como `application/pdf` e `.xml` como `text/xml`.
- **Boleto "carnê" (vários boletos num PDF):** trate como N parcelas com os vencimentos/valores reais.
- **Alerta de duplicata:** normalize acento/maiúsculas e compare também pelo nº da nota (ex.: "OPÇÃO"
  × "OPCAO" são o mesmo fornecedor).
