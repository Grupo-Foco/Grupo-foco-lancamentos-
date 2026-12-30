/* GRUPO FOCO - E-mail automatico de renovacao de seguro. Roda todo dia as 9h na conta admfocoagropecuaria.
   Um e-mail por apolice e por parceiro: 30 dias antes e reforco com 10. Aviao fica de fora.
   Contatos, propostas e pausas sao controlados na tela Seguros > Avisos. */
var SB_URL = 'https://zdckrfthpfpnzcxzaghd.supabase.co';
var SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpkY2tyZnRocGZwbnpjeHphZ2hkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMzNDIzOTksImV4cCI6MjA4ODkxODM5OX0.940y3Nhso4mHjSr8L1D_eRoQUH6Yg5uiqZ6sg4qRD7Y';
var TESTE_PARA = 'rodolfinhocp@gmail.com';
// Trava de seguranca: so sai e-mail para os enderecos desta lista
var PERMITIDOS = []; // preencher so no Apps Script (nao publicar e-mails de terceiros)
var DIAS = 30, REFORCO = 10, MAX_POR_DIA = 40;

function api(metodo, caminho, corpo, prefer) {
  var o = { method: metodo, muteHttpExceptions: true, contentType: 'application/json', headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY } };
  if (prefer) o.headers.Prefer = prefer;
  if (corpo) o.payload = JSON.stringify(corpo);
  var r = UrlFetchApp.fetch(SB_URL + caminho, o), t = r.getContentText();
  if (r.getResponseCode() >= 300) throw new Error(metodo + ' ' + caminho.slice(0, 60) + ': ' + t.slice(0, 200));
  return t ? JSON.parse(t) : null;
}
function norm(v) { return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
function esc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function dataBR(v) { return v.split('-').reverse().join('/'); }
function hoje() { return Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd'); }
function dias(v) { return Math.round((Date.parse(v + 'T00:00:00Z') - Date.parse(hoje() + 'T00:00:00Z')) / 86400000); }
function fone(v) { var d = String(v || '').replace(/\D/g, '').replace(/^0+/, ''); if (d.length === 10 || d.length === 11) d = '55' + d; return d.length >= 12 && d.length <= 15 ? d : ''; }
function reais(v) { return v ? 'R$ ' + Number(v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.') : 'a informar'; }
function atende(g, c) {
  var e = norm(c.empresa); if (!e) return false;
  return [g.seguradora, g.corretor].some(function (x) { x = norm(x); return x && ((' ' + x + ' ').indexOf(' ' + e + ' ') >= 0 || (' ' + e + ' ').indexOf(' ' + x + ' ') >= 0); });
}
function carregar() {
  var d = { contatos: api('get', '/rest/v1/seguros_contatos?limit=1000'), avisos: api('get', '/rest/v1/seguros_avisos?order=enviado_em.desc&limit=5000'),
    propostas: api('get', '/rest/v1/seguros_propostas?order=criado_em.desc&limit=5000'), arquivos: {}, grupos: [] }, m = {};
  api('get', '/rest/v1/seguros_renovacoes?select=seguro_id,nota_path&nota_path=not.is.null&order=renovado_em.desc&limit=5000').forEach(function (r) { if (!d.arquivos[r.seguro_id]) d.arquivos[r.seguro_id] = r.nota_path; });
  api('get', '/rest/v1/seguros?sem_seguro=is.false&seguradora=not.is.null&vigencia=not.is.null&order=id&limit=5000').forEach(function (s) {
    if (/\b(aviao|avioes|aeronave|aeronaves)\b/.test(norm(s.categoria + ' ' + s.item))) return;
    var n = dias(s.vigencia); if (n < 0 || n > DIAS) return;
    var k = (norm(s.apolice).replace(/ /g, '') || 'item' + s.id) + '|' + s.vigencia;
    (m[k] = m[k] || { chave: k, apolice: s.apolice || '', vigencia: s.vigencia, seguradora: s.seguradora || '', corretor: s.corretor || '', itens: [] }).itens.push(s);
  });
  Object.keys(m).forEach(function (k) { d.grupos.push(m[k]); });
  d.resposta = d.contatos.filter(function (c) { return c.tipo === 'resposta' && fone(c.whats); })[0];
  if (!d.resposta) throw new Error('Falta o WhatsApp de quem recebe as propostas (Seguros > Avisos > Contatos).');
  return d;
}
function pdfItens(g) {
  var h = '<html><body style="font-family:Arial;font-size:11px"><h2 style="color:#1a3a2a">Grupo Foco Agropecu\u00e1ria - Itens para cota\u00e7\u00e3o de seguro</h2><p>Vencimento do seguro atual: <b>' + dataBR(g.vigencia) + '</b> | Seguradora atual: ' + esc(g.seguradora) + ' | ' + g.itens.length + ' item(ns)</p>' +
    '<table border="1" cellspacing="0" cellpadding="5" style="border-collapse:collapse;width:100%;font-size:10px"><tr style="background:#1a3a2a;color:#fff"><th>Item</th><th>Marca / modelo</th><th>Ano</th><th>Chassi / s\u00e9rie</th><th>Valor segurado</th></tr>' +
    g.itens.map(function (s) { return '<tr><td>' + [s.item, [s.marca, s.modelo].filter(Boolean).join(' '), s.ano, s.chassi, reais(s.valor_segurado)].map(esc).join('</td><td>') + '</td></tr>'; }).join('') + '</table></body></html>';
  return Utilities.newBlob(h, 'text/html', 'itens.html').getAs('application/pdf').setName('Itens para cotacao - vencimento ' + g.vigencia + '.pdf');
}
function arquivoApolice(d, g) {
  var s = g.itens.filter(function (x) { return d.arquivos[x.id]; })[0], p = s && d.arquivos[s.id];
  if (!p || p.indexOf('seguros/') !== 0 || p.indexOf('..') >= 0) return null;
  var a = api('post', '/storage/v1/object/sign/anexos/' + encodeURI(p), { expiresIn: 600 });
  var r = UrlFetchApp.fetch(SB_URL + '/storage/v1' + a.signedURL, { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return null;
  var ext = p.split('.').pop().toLowerCase(), b = r.getBlob();
  if (ext === 'pdf') b.setContentType('application/pdf');
  if (b.getBytes().length > 18000000) return null;
  return b.setName('Apolice atual ' + (g.apolice || '').replace(/[^A-Za-z0-9.-]+/g, '_') + '.' + ext);
}
function montar(d, g, c) {
  var n = g.itens.length, s = g.itens[0], mm = [s.marca, s.modelo].filter(Boolean).join(' '), ref = dias(g.vigencia) <= REFORCO;
  var ja = ref && d.avisos.some(function (a) { return a.chave === g.chave && a.contato_id === c.id && a.etapa === 'primeiro'; });
  var oque = n === 1 ? 'do item ' + s.item + (mm ? ' (' + mm + ')' : '') : 'de ' + n + ' itens da nossa frota';
  var ap = atende(g, c) ? arquivoApolice(d, g) : null, anexos = [pdfItens(g)]; if (ap) anexos.push(ap);
  var t = 'Ol\u00e1, ' + c.nome + ', tudo bem? Aqui \u00e9 do Grupo Foco Agropecu\u00e1ria.\n\n' +
    (ja ? 'Passando para refor\u00e7ar: o seguro ' + oque + ' vence em ' + dataBR(g.vigencia) + ' e ainda d\u00e1 tempo de receber a sua proposta de renova\u00e7\u00e3o.'
        : 'O seguro ' + oque + ' vence em ' + dataBR(g.vigencia) + ' e temos interesse em receber uma proposta de renova\u00e7\u00e3o.') +
    '\n\nSeguem em anexo a rela\u00e7\u00e3o dos itens' + (ap ? ' e a ap\u00f3lice atual.' : '.') +
    '\n\nSe tiver interesse, envie uma mensagem para ' + d.resposta.nome + ' no WhatsApp: https://wa.me/' + fone(d.resposta.whats) + '\n\nObrigado!\nGrupo Foco Agropecu\u00e1ria';
  return { subject: 'Renova\u00e7\u00e3o de seguro - Grupo Foco Agropecu\u00e1ria - vence em ' + dataBR(g.vigencia), body: t, attachments: anexos, name: 'Grupo Foco Agropecu\u00e1ria' };
}

// 1) TESTE: manda SO para voce o e-mail da apolice que vence primeiro. Nao avisa parceiro nem registra nada.
function testar() {
  var d = carregar(), g = d.grupos.sort(function (a, b) { return a.vigencia < b.vigencia ? -1 : 1; })[0];
  if (!g) throw new Error('Nenhuma apolice vencendo em ' + DIAS + ' dias.');
  var ps = d.contatos.filter(function (c) { return c.tipo === 'parceiro' && c.ativo; });
  var c = ps.filter(function (x) { return atende(g, x); })[0] || ps[0]; if (!c) throw new Error('Nenhum parceiro cadastrado.');
  var m = montar(d, g, c); m.to = TESTE_PARA; m.subject = '[TESTE] ' + m.subject; MailApp.sendEmail(m);
  Logger.log('Teste enviado para ' + TESTE_PARA + ' (mensagem que iria para ' + c.nome + ').');
}
// 2) LIGAR: cria o envio diario das 9h. Rode uma vez, depois de conferir o teste.
function ligar() { desligar(); ScriptApp.newTrigger('enviarAvisos').timeBased().everyDays(1).atHour(9).inTimezone('America/Sao_Paulo').create(); Logger.log('Ligado: todo dia por volta das 9h.'); }
function desligar() { ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'enviarAvisos') ScriptApp.deleteTrigger(t); }); }

function enviarAvisos() {
  var trava = LockService.getScriptLock(); if (!trava.tryLock(1000)) return;
  try {
    var d = carregar(), n = 0, erros = [];
    d.grupos.forEach(function (g) {
      var etapa = dias(g.vigencia) <= REFORCO ? 'reforco' : 'primeiro';
      d.contatos.forEach(function (c) {
        if (n >= MAX_POR_DIA || c.tipo !== 'parceiro' || !c.ativo || !c.email) return;
        if (PERMITIDOS.indexOf(String(c.email).trim().toLowerCase()) < 0) { Logger.log('Fora da lista PERMITIDOS: ' + c.email); return; }
        if (d.propostas.some(function (p) { return p.chave === g.chave && p.contato_id === c.id; })) return;
        if (d.avisos.some(function (a) { return a.chave === g.chave && a.contato_id === c.id && a.etapa === etapa && (a.canal === 'email' || a.canal === 'manual'); })) return;
        var reg = null;
        try {
          var m = montar(d, g, c); m.to = String(c.email).trim();
          // registra ANTES: se algo falhar no meio, nunca repete e-mail no dia seguinte
          reg = api('post', '/rest/v1/seguros_avisos', { chave: g.chave, apolice: g.apolice || null, vigencia: g.vigencia, contato_id: c.id, contato_nome: c.nome, etapa: etapa, canal: 'email', enviado_por: 'automatico' }, 'return=representation')[0];
          MailApp.sendEmail(m); n++;
        } catch (e) {
          erros.push(c.nome + ' / ' + g.apolice + ': ' + e.message);
          if (reg) try { api('delete', '/rest/v1/seguros_avisos?id=eq.' + reg.id); } catch (x) {}
        }
      });
    });
    Logger.log('Enviados: ' + n + (erros.length ? ' | Erros: ' + erros.join('; ') : ''));
    if (erros.length) throw new Error(erros.join('; '));
  } finally { trava.releaseLock(); }
}
