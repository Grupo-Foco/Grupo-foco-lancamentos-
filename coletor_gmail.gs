/*
  GRUPO FOCO - Coletor de e-mails -> Bandeja de Pendentes (FINAL)
  ---------------------------------------------------------------
  Este script e "burro" de proposito: ele so ACHA o e-mail, SOBE os anexos e
  CRIA a pendencia. Quem decide se e boleto/NF/comprovante e LE os dados e o
  SISTEMA (site), nao este script. Assim, melhorias futuras sao feitas no site
  e voce NAO precisa re-colar este script. Instala uma vez por caixa e esquece.

  Para ligar OUTRA caixa: entre no Google com AQUELA conta, crie um novo projeto
  em script.google.com, cole este MESMO codigo e troque apenas a linha CAIXA
  abaixo pelo e-mail dela. Todas as caixas caem na MESMA bandeja.

  Nao ha senha aqui: usa a chave publica (anon) do Supabase, igual ao site.
*/

// ======= CONFIG =======
var SB_URL    = 'https://zdckrfthpfpnzcxzaghd.supabase.co';
var SB_KEY    = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpkY2tyZnRocGZwbnpjeHphZ2hkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMzNDIzOTksImV4cCI6MjA4ODkxODM5OX0.940y3Nhso4mHjSr8L1D_eRoQUH6Yg5uiqZ6sg4qRD7Y';
var SB_BUCKET = 'anexos';
var CAIXA     = 'nirlanny@ciagricola.com.br';  // <<< TROQUE por caixa (so um rotulo de origem)
var CORTE     = '2026/11/30';                  // pega e-mails DEPOIS desta data (=> 01/12 em diante)
var MAX_THREADS = 25;                           // teto por execucao (evita estourar cota)
// ======================

// FUNCAO PRINCIPAL (o gatilho de 15 min chama esta)
function coletarEmails() {
  var threads = GmailApp.search('is:unread has:attachment after:' + CORTE, 0, MAX_THREADS);
  var novos = 0;
  for (var t = 0; t < threads.length; t++) {
    var msgs = threads[t].getMessages();
    for (var m = 0; m < msgs.length; m++) {
      var msg = msgs[m];
      if (!msg.isUnread()) continue;

      var anexos = msg.getAttachments().filter(ehDocumento);
      if (!anexos.length) continue;

      var msgId = msg.getId();
      if (jaColetado(msgId)) continue;

      var arquivos = [];
      for (var a = 0; a < anexos.length; a++) {
        var att  = anexos[a];
        var nome = limparNome(att.getName());
        var path = 'inbox/' + msgId + '/' + a + '_' + nome;
        if (subirArquivo(path, att)) arquivos.push({ path: path, nome: nome });
      }
      if (!arquivos.length) continue;

      criarPendencia({
        message_id: msgId,
        origem:     CAIXA,
        remetente:  nomeRemetente(msg.getFrom()),
        titulo:     msg.getSubject() || '(sem assunto)',
        data_email: msg.getDate().toISOString(),
        arquivos:   arquivos
        // SEM 'tipo' e SEM 'slot' de proposito: o site classifica e le.
      });
      novos++;
    }
  }
  Logger.log('Coletados agora: ' + novos);
  return novos;
}

// Dedupe: ja existe essa pendencia? (pelo id do e-mail)
function jaColetado(msgId) {
  var url = SB_URL + '/rest/v1/lancamentos_pendentes?select=id&message_id=eq.' + encodeURIComponent(msgId);
  var res = UrlFetchApp.fetch(url, {
    method: 'get', muteHttpExceptions: true,
    headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY }
  });
  try { return JSON.parse(res.getContentText()).length > 0; } catch (e) { return false; }
}

// Sobe um anexo pro Storage (com o tipo certo pelo nome)
function subirArquivo(path, att) {
  var low = (path || '').toLowerCase();
  var ct = /\.pdf$/.test(low) ? 'application/pdf'
         : /\.xml$/.test(low) ? 'text/xml'
         : (att.getContentType() || 'application/pdf');
  var res = UrlFetchApp.fetch(SB_URL + '/storage/v1/object/' + SB_BUCKET + '/' + encodeURI(path), {
    method: 'post', contentType: ct,
    payload: att.getBytes(), muteHttpExceptions: true,
    headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'x-upsert': 'true' }
  });
  var ok = res.getResponseCode() === 200;
  if (!ok) Logger.log('Falha upload ' + path + ': ' + res.getContentText());
  return ok;
}

// Cria a pendencia (RPC gf_inbox_add; dedupe tambem no servidor)
function criarPendencia(dados) {
  var res = UrlFetchApp.fetch(SB_URL + '/rest/v1/rpc/gf_inbox_add', {
    method: 'post', contentType: 'application/json',
    payload: JSON.stringify({ p: dados }), muteHttpExceptions: true,
    headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY }
  });
  if (res.getResponseCode() >= 300) Logger.log('Falha pendencia: ' + res.getContentText());
}

// So entra PDF ou XML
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

// INSTALACAO DO GATILHO (rode UMA vez; cria a execucao a cada 15 min)
function instalarGatilho() {
  ScriptApp.getProjectTriggers().forEach(function (g) {
    if (g.getHandlerFunction() === 'coletarEmails') ScriptApp.deleteTrigger(g);
  });
  ScriptApp.newTrigger('coletarEmails').timeBased().everyMinutes(15).create();
  Logger.log('Gatilho criado: coletarEmails a cada 15 min.');
}
