/*  ════════════════════════════════════════════════════════════════════
    GRUPO FOCO — Coletor de e-mails → Bandeja de Pendentes  (Fase 2)
    Preso à conta  nirlanny@ciagricola.com.br
    ────────────────────────────────────────────────────────────────────
    O que faz, a cada execução:
      1. procura e-mails NÃO LIDOS, com anexo PDF, a partir da data de corte;
      2. para cada um ainda não coletado (dedupe pelo id do e-mail):
         - sobe os PDFs/XML pro Storage do Supabase (bucket "anexos", pasta inbox/);
         - cria a pendência na bandeja (gf_inbox_add) com título = assunto.
      3. NÃO marca o e-mail como lido e NÃO põe rótulo — a caixa fica intocada.
    Nada de senha aqui: usa a chave pública (anon) do Supabase, igual ao app.
    ════════════════════════════════════════════════════════════════════ */

// ── CONFIG (já preenchido para o Grupo Foco) ──────────────────────────
var SB_URL    = 'https://zdckrfthpfpnzcxzaghd.supabase.co';
var SB_KEY    = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpkY2tyZnRocGZwbnpjeHphZ2hkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMzNDIzOTksImV4cCI6MjA4ODkxODM5OX0.940y3Nhso4mHjSr8L1D_eRoQUH6Yg5uiqZ6sg4qRD7Y';
var SB_BUCKET = 'anexos';
var CAIXA     = 'nirlanny@ciagricola.com.br';  // só pra registrar a origem
var CORTE     = '2026/11/30';                  // pega e-mails DEPOIS desta data (=> 01/12 em diante)
var MAX_THREADS = 25;                           // teto por execução (evita estourar cota)

// ── FUNÇÃO PRINCIPAL (é a que o gatilho de 15 min chama) ──────────────
function coletarEmails() {
  var query = 'is:unread has:attachment after:' + CORTE;
  var threads = GmailApp.search(query, 0, MAX_THREADS);
  var novos = 0;

  for (var t = 0; t < threads.length; t++) {
    var msgs = threads[t].getMessages();
    for (var m = 0; m < msgs.length; m++) {
      var msg = msgs[m];
      if (!msg.isUnread()) continue;                 // só não-lidos

      var anexos = msg.getAttachments().filter(ehDocumento);
      if (!anexos.length) continue;                  // sem PDF/XML → ignora

      var msgId = msg.getId();
      if (jaColetado(msgId)) continue;               // dedupe: já está na bandeja

      // Sobe os anexos e monta a lista {path, nome, slot}
      var arquivos = [];
      for (var a = 0; a < anexos.length; a++) {
        var att  = anexos[a];
        var nome = limparNome(att.getName());
        var path = 'inbox/' + msgId + '/' + a + '_' + nome;
        if (subirArquivo(path, att)) {
          arquivos.push({ path: path, nome: nome, slot: classificarSlot(nome) });
        }
      }
      if (!arquivos.length) continue;                // nada subiu → não cria pendência

      // Cria a pendência na bandeja
      criarPendencia({
        message_id: msgId,
        origem:     CAIXA,
        remetente:  nomeRemetente(msg.getFrom()),
        titulo:     msg.getSubject() || '(sem assunto)',
        data_email: msg.getDate().toISOString(),
        arquivos:   arquivos,
        tipo:       tipoGeral(arquivos)
      });
      novos++;
    }
  }
  Logger.log('Coletados agora: ' + novos);
  return novos;
}

// ── Já existe essa pendência? (dedupe pelo id do e-mail) ──────────────
function jaColetado(msgId) {
  var url = SB_URL + '/rest/v1/lancamentos_pendentes?select=id&message_id=eq.' + encodeURIComponent(msgId);
  var res = UrlFetchApp.fetch(url, {
    method: 'get', muteHttpExceptions: true,
    headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY }
  });
  try { return JSON.parse(res.getContentText()).length > 0; } catch (e) { return false; }
}

// ── Sobe um anexo pro Storage ─────────────────────────────────────────
function subirArquivo(path, att) {
  var res = UrlFetchApp.fetch(SB_URL + '/storage/v1/object/' + SB_BUCKET + '/' + encodeURI(path), {
    method: 'post', contentType: att.getContentType() || 'application/pdf',
    payload: att.getBytes(), muteHttpExceptions: true,
    headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'x-upsert': 'true' }
  });
  var ok = res.getResponseCode() === 200;
  if (!ok) Logger.log('Falha upload ' + path + ': ' + res.getContentText());
  return ok;
}

// ── Cria a pendência (RPC gf_inbox_add; dedupe também no servidor) ─────
function criarPendencia(dados) {
  var res = UrlFetchApp.fetch(SB_URL + '/rest/v1/rpc/gf_inbox_add', {
    method: 'post', contentType: 'application/json',
    payload: JSON.stringify({ p: dados }), muteHttpExceptions: true,
    headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY }
  });
  if (res.getResponseCode() >= 300) Logger.log('Falha pendência: ' + res.getContentText());
}

// ── Classifica o anexo numa das caixas do lançamento ──────────────────
function classificarSlot(nome) {
  var n = (nome || '').toLowerCase();
  if (/comprovante|recibo|\bpix\b|\bted\b|transfer/.test(n)) return 'comprovante';
  if (/boleto|titulo|t[íi]tulo|cobran|fatura/.test(n))       return 'boleto';
  if (/nfe|nf-e|danfe|\.xml$|nota|^nf[\s_.-]/.test(n))       return 'nf';
  return 'nf'; // desconhecido → cai na caixa de NF (o funcionário ajusta se precisar)
}
// Tipo geral da pendência (o que aparece na etiqueta da bandeja)
function tipoGeral(arqs) {
  var slots = arqs.map(function (x) { return x.slot; });
  if (slots.indexOf('comprovante') >= 0) return 'comprovante';
  if (slots.indexOf('boleto') >= 0)      return 'boleto';
  if (slots.indexOf('nf') >= 0)          return 'nf';
  return 'desconhecido';
}

// ── Utilidades ────────────────────────────────────────────────────────
function ehDocumento(att) {
  var n = (att.getName() || '').toLowerCase();
  var ct = (att.getContentType() || '').toLowerCase();
  return /\.(pdf|xml)$/.test(n) || ct.indexOf('pdf') >= 0;
}
function limparNome(nome) {
  return (nome || 'arquivo.pdf').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_+/g, '_');
}
function nomeRemetente(from) {
  var m = String(from || '').match(/^\s*"?([^"<]+?)"?\s*</);
  return (m ? m[1] : String(from || '')).trim();
}

// ── INSTALAÇÃO DO GATILHO (rode UMA vez; cria a execução a cada 15 min) ─
function instalarGatilho() {
  // remove gatilhos antigos desta função (evita duplicar)
  ScriptApp.getProjectTriggers().forEach(function (g) {
    if (g.getHandlerFunction() === 'coletarEmails') ScriptApp.deleteTrigger(g);
  });
  ScriptApp.newTrigger('coletarEmails').timeBased().everyMinutes(15).create();
  Logger.log('Gatilho criado: coletarEmails a cada 15 min.');
}
