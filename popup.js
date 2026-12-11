// ═══════════════════════════════════════════════
// IXC LOOKUP — popup.js v1.6
// ═══════════════════════════════════════════════

const WEBHOOK_CONTRATO = 'https://carajasnet-n8n.bwadmr.easypanel.host/webhook/ixc-lookup';
const WEBHOOK_CPF      = 'https://carajasnet-n8n.bwadmr.easypanel.host/webhook/ixc-busca-cpf';
const IXC_URL          = 'https://ixc.carajasnet.com';
const WEBHOOK_ACOES    = 'https://carajasnet-n8n.bwadmr.easypanel.host/webhook/ixc-desbloqueio';
const WEBHOOK_LEITURAS = 'https://carajasnet-n8n.bwadmr.easypanel.host/webhook/ixc-leituras';
const WEBHOOK_OZMAP    = 'https://carajasnet-n8n.bwadmr.easypanel.host/webhook/ixc-ozmap'; // rede física (OZmap) por login
const WEBHOOK_OZMAP_MAPA = 'https://carajasnet-n8n.bwadmr.easypanel.host/webhook/ixc-ozmap-mapa'; // CTOs+postes p/ o mapa (Fase 3)
const WEBHOOK_OZMAP_CRIAR = 'https://carajasnet-n8n.bwadmr.easypanel.host/webhook/ixc-ozmap-criar'; // criar/apagar no OZmap (Fase 3, escrita)
const OZMAP_CRIAR_LOGIN_TESTE = '9441'; // nesta fase, criação liberada só p/ este login de teste
const WEBHOOK_HISTSZ   = 'https://carajasnet-n8n.bwadmr.easypanel.host/webhook/ixc-histsz'; // histórico SZ Chat (Supabase via n8n)
const WEBHOOK_OS_ACAO  = 'https://testes-n8n-testes.bwadmr.easypanel.host/webhook/os-acao'; // ESCRITA de OS (n8n de TESTE)
const WEBHOOK_CHECKLIST = 'https://carajasnet-n8n.bwadmr.easypanel.host/webhook/checklist-acao'; // Checklists pré-operacionais (fluxo NOVO e isolado — n8n de produção)

// ── Toggle de token (v1.6) ──
// Modo padrão na 1ª vez: master (mais seguro — não dá erro inesperado)
let modoToken = 'master'; // 'master' | 'meu'
function usarTokenMaster() { return modoToken === 'master'; }

// ── Timer de sessão (v1.6) ──
const AVISO_SESSAO_MIN = 5;       // avisa quando faltam 5min
const ESTENDER_MIN     = 30;      // botão estende para 30min completos
let timerSessao = null;
let avisoMostrado = false;

// PDF.js removido — CSP bloqueia scripts externos
// Boleto disponível apenas como download direto

// ── Histórico de consultas ────────────────────────
const MAX_HISTORICO = 5;
const HIST_KEY = 'ixc_historico_consultas';

// v1.7.6 — persiste em chrome.storage (sobrevive ao fechar do panel),
// mas Auth.clearSessao() limpa tudo no logout.
let historicoMem = []; // cache em memória pra UI rápida

async function salvarNoHistorico(contrato_id, cliente_nome, status) {
  const novo = { contrato_id, cliente_nome, status, ts: Date.now() };
  historicoMem = [novo, ...historicoMem.filter(h => h.contrato_id !== contrato_id)].slice(0, MAX_HISTORICO);
  // Persistir
  await new Promise(r => chrome.storage.local.set({ [HIST_KEY]: historicoMem }, r));
}

async function carregarHistoricoConsultas() {
  if (historicoMem.length > 0) return historicoMem;
  // Carregar do storage
  const r = await new Promise(res => chrome.storage.local.get([HIST_KEY], d => res(d[HIST_KEY] || [])));
  historicoMem = r;
  return historicoMem;
}

function renderHistorico(hist) {
  const el = document.getElementById('historico-lista');
  if (!el) return;
  if (!hist || !hist.length) { el.style.display = 'none'; return; }
  el.style.display = '';
  // v1.7.6 — classe hist-N controla grid (1=cheio, 3=2col+1cheio, 5=2col+2col+1cheio)
  el.className = 'hist-' + hist.length;
  el.innerHTML = hist.map(h => {
    const ativo = h.status && ['Ativo'].includes(h.status);
    const cls = ativo ? 'hist-ativo' : 'hist-inativo';
    return '<button class="hist-item ' + cls + '" data-contrato="' + h.contrato_id + '" title="' + (h.cliente_nome || '') + ' — ' + (h.status || '') + '">'
      + '<span class="hist-nome">' + (h.cliente_nome || 'Contrato') + '</span>'
      + '<span class="hist-num">#' + h.contrato_id + '</span>'
      + '</button>';
  }).join('');
}

// ── Áudio de alerta (Web Audio API) ───────────
function tocarAlerta(tipo) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc  = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    if (tipo === 'manutencao') {
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(660, ctx.currentTime + 0.15);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.30);
      gain.gain.setValueAtTime(0.3,  ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.45);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.45);
    } else if (tipo === 'financeiro') {
      osc.frequency.setValueAtTime(440, ctx.currentTime);
      osc.frequency.setValueAtTime(330, ctx.currentTime + 0.20);
      gain.gain.setValueAtTime(0.3,  ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.40);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.40);
    } else {
      osc.frequency.setValueAtTime(600, ctx.currentTime);
      gain.gain.setValueAtTime(0.2,  ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.20);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.20);
    }
  } catch(e) {}
}

// ── Elementos DOM ──────────────────────────────
const elInput    = document.getElementById('input-id');
const elBtn      = document.getElementById('btn-buscar');
const elIdle     = document.getElementById('state-idle');
const elLoad     = document.getElementById('state-loading');
const elError    = document.getElementById('state-error');
const elErrMsg   = document.getElementById('error-msg');
const elRes      = document.getElementById('results');
const elLast     = document.getElementById('last-query');
const elLogin    = document.getElementById('login-screen');
const elBusca    = document.getElementById('busca-area');
const elSessao   = document.getElementById('sessao-bar');
const elSessNome = document.getElementById('sessao-nome');
const elBtnLogin = document.getElementById('btn-login');
const elBtnLogout= document.getElementById('btn-logout');
const elLoginErr = document.getElementById('login-erro');

let sessaoAtual  = null;
let dadosAtual   = null; // guarda dados do contrato atual

// ── Init ───────────────────────────────────────
// v1.7.3 — sessão expira via expira_em (definido em auth.js como 4h)
async function init() {
  const sessao = await Auth.getSessao();
  // v1.13.0 — migração: sessão antiga (sem JWT assinado) → força novo login uma única vez
  if (sessao && !sessao.sessao) {
    await Auth.clearSessao();
    historicoMem = [];
    mostrarLogin();
    setTimeout(() => toast('Atualização de segurança: faça login novamente.', 'err'), 300);
    return;
  }
  if (sessao) {
    // Verificar expiração usando expira_em (timestamp ms)
    const expirado = !sessao.expira_em || sessao.expira_em <= Date.now();
    if (expirado) {
      await Auth.clearSessao();
      historicoMem = [];
      mostrarLogin();
      return;
    }
    sessaoAtual = sessao;
    mostrarApp(sessao);
  } else {
    mostrarLogin();
  }
}

function mostrarLogin() {
  elLogin.style.display = '';
  elBusca.style.display = 'none';
  elSessao.style.display = 'none';
  // v1.7.3 — esconder elementos que ficavam vazando na tela de login
  const bc = document.getElementById('cliente-ativo');
  if (bc) bc.style.display = 'none';
  const hist = document.getElementById('historico-lista');
  if (hist) hist.style.display = 'none';
  const aviso = document.getElementById('sessao-aviso');
  if (aviso) aviso.style.display = 'none';
  setState('none');
}

async function mostrarApp(sessao) {
  elLogin.style.display = 'none';
  elBusca.style.display = '';
  elSessao.style.display = '';
  elSessNome.textContent = sessao.usuario_nome;
  // Atualizar botão OLT com status de configuração
  const oltSessao = await new Promise(r=>chrome.storage.local.get(['olt_sessao'],d=>r(d.olt_sessao||null)));
  const btnOlt = document.getElementById('btn-olt-config');
  if (btnOlt) {
    if (oltSessao?.access) {
      btnOlt.textContent = '⚡ OLT ✓';
      btnOlt.style.borderColor = 'var(--g3)';
      btnOlt.style.color = 'var(--g)';
    } else {
      btnOlt.textContent = '⚡ OLT ⚠';
      btnOlt.style.borderColor = 'var(--y3)';
      btnOlt.style.color = 'var(--y)';
    }
  }
  // Botão de Gestão (uso + logs) — só para supervisores
  // v1.7.8 — fetch direto Supabase (dispensa workflow)
  {
    let ehSupervisor = false;
    try {
      const emailBusca = sessao.usuario_email || sessao.usuario_login || '';
      const SUPABASE_KEY = '';
      const supRes = await fetch(
        `https://carajasnet-supabase.bwadmr.easypanel.host/rest/v1/colaboradores_tokens?email=eq.${encodeURIComponent(emailBusca)}&select=supervisor,email`,
        { headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` } }
      );
      const supData = await supRes.json();
      if (Array.isArray(supData) && supData.length > 0) {
        ehSupervisor = supData[0]?.supervisor === true;
      }
    } catch(e) {
      console.warn('[IXC] Erro supervisor:', e.message);
    }
    const btnGestao = document.getElementById('btn-gestao');
    if (btnGestao) btnGestao.style.display = ehSupervisor ? '' : 'none';
    if (ehSupervisor) sessao._supervisor = true;
  }
  // Toggle de token + timer de sessão (v1.6)
  await carregarToggleToken();
  iniciarTimerSessao();

  carregarHistoricoConsultas().then(renderHistorico);
  setState('idle');
  elInput.focus();
  // Técnico: tela inicial = Minhas OS. (id_grupo às vezes não vem no login → também abre se resolver o funcionário.)
  setTimeout(async()=>{ try{ if (String(sessao.id_grupo)==='4'){ abrirMinhasOS(); return; } const f=await _mosResolverTecnico(); if (f) abrirMinhasOS(); }catch(e){} }, 300);
}

function setState(s) {
  elIdle.style.display  = s==='idle'   ? '':'none';
  elLoad.style.display  = s==='loading'? '':'none';
  elError.style.display = s==='error'  ? '':'none';
  elRes.style.display   = s==='result' ? '':'none';
  if (s==='none') { elIdle.style.display='none'; elLoad.style.display='none'; elError.style.display='none'; elRes.style.display='none'; }
  // Minhas OS (inline) e barra de OS só aparecem quando chamados; qualquer estado esconde
  var _mov=document.getElementById('minhas-os-view'); if(_mov) _mov.style.display='none';
}

// ── Login ──────────────────────────────────────
elBtnLogin.addEventListener('click', async () => {
  const user = document.getElementById('login-user').value.trim();
  const pass = document.getElementById('login-pass').value;
  if (!user || !pass) { elLoginErr.textContent='Preencha usuário e senha.'; elLoginErr.style.display='block'; return; }
  elBtnLogin.disabled = true; elBtnLogin.textContent = 'Entrando...';
  elLoginErr.style.display = 'none';
  try {
    const sessao = await Auth.fazerLogin(user, pass);
    sessaoAtual = sessao;
    await Logger.registrarLog(sessao, 'LOGIN', {});
    mostrarApp(sessao);
    // Verificar se OLT Cloud está configurado — se não, sugerir
    const oltSessao = await new Promise(r=>chrome.storage.local.get(['olt_sessao'],d=>r(d.olt_sessao||null)));
    if (!oltSessao) {
      setTimeout(()=>{
        document.getElementById('olt-config-modal').style.display='flex';
      }, 800);
    }
  } catch(e) { elLoginErr.textContent = e.message||'Erro ao fazer login.'; elLoginErr.style.display='block'; }
  finally { elBtnLogin.disabled=false; elBtnLogin.textContent='Entrar'; }
});
document.getElementById('login-pass').addEventListener('keydown', e => { if(e.key==='Enter') elBtnLogin.click(); });
document.getElementById('login-user').addEventListener('keydown', e => { if(e.key==='Enter') elBtnLogin.click(); }); // v1.6

// Clique no histórico
document.addEventListener('click', e => {
  const btn = e.target.closest('.hist-item');
  if (!btn) return;
  const id = btn.getAttribute('data-contrato');
  if (id) {
    document.getElementById('input-id').value = id;
    buscar();
  }
});

elBtnLogout.addEventListener('click', async () => {
  await Logger.registrarLog(sessaoAtual, 'LOGOUT', {});
  await Auth.clearSessao(); // v1.7 — limpa todo o storage exceto tema/faixas/olt_sessao
  historicoMem = [];        // v1.7 — limpa histórico em memória
  sessaoAtual = null; dadosAtual = null;
  const bc2 = document.getElementById('cliente-ativo');
  if (bc2) bc2.style.display = 'none';
  const histEl = document.getElementById('historico-lista');
  if (histEl) histEl.style.display = 'none';
  mostrarLogin();
});

document.getElementById('btn-olt-config').addEventListener('click', async () => {
  const modal = document.getElementById('olt-config-modal');
  modal.style.display = 'flex';
  const s = await new Promise(r => chrome.storage.local.get(['olt_sessao'], d => r(d.olt_sessao||null)));
  if (s?.username) document.getElementById('olt-user').value = s.username;
});
document.getElementById('olt-config-cancel').addEventListener('click', () => { document.getElementById('olt-config-modal').style.display='none'; });

// ── Logs (aba dentro de Gestão) ───────────────────────
let logsCache = [];        // últimos logs buscados (p/ exportar PDF)
let logsFiltroCache = '';  // descrição do filtro aplicado
document.getElementById('logs-buscar').addEventListener('click', async () => {
  const cpf     = document.getElementById('logs-filtro-cpf').value.trim();
  const usuario = document.getElementById('logs-filtro-usuario').value.trim();
  const resEl   = document.getElementById('logs-resultado');
  resEl.innerHTML = '<div style="color:var(--tx2)">⏳ Buscando...</div>';

  try {
    // PWA — logs via n8n (sem anon key); o servidor valida supervisor
    const email = sessaoAtual?.usuario_email || sessaoAtual?.usuario_login || '';
    const res = await fetch('https://carajasnet-n8n.bwadmr.easypanel.host/webhook/ixc-gestao-pwa', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, modo: 'logs', cpf, usuario })
    });
    const resp = await res.json();
    const logs = Array.isArray(resp?.logs) ? resp.logs : [];
    logsCache = logs;
    logsFiltroCache = [cpf && ('contrato/cliente: '+cpf), usuario && ('colaborador: '+usuario)].filter(Boolean).join(' · ') || 'sem filtro';

    if (!logs?.length) {
      resEl.innerHTML = '<div class="empty">Nenhum log encontrado.</div>';
      return;
    }

    const ACAO_COR = {
      'LOGIN':'azul','LOGOUT':'cinza','CONSULTA_CONTRATO':'azul',
      'CONSULTA_CPF':'azul','DESBLOQUEIO_CONFIANCA':'amarelo','DESCONEXAO_LOGIN':'amarelo'
    };
    const ACAO_ICON = {
      'LOGIN':'🔑','LOGOUT':'🚪','CONSULTA_CONTRATO':'🔍',
      'CONSULTA_CPF':'🔍','DESBLOQUEIO_CONFIANCA':'🔓','DESCONEXAO_LOGIN':'⚡'
    };

    resEl.innerHTML = logs.map(l => {
      const cor  = ACAO_COR[l.acao] || 'cinza';
      const icon = ACAO_ICON[l.acao] || '•';
      const dt   = new Date(l.criado_em).toLocaleString('pt-BR');
      const det  = l.detalhes ? (typeof l.detalhes === 'string' ? JSON.parse(l.detalhes) : l.detalhes) : {};
      const detTxt = Object.entries(det).map(([k,v])=>`${k}: ${v}`).join(' | ');
      return `<div style="border:1px solid var(--b);border-radius:var(--radius-sm);padding:8px 10px;margin-bottom:5px;background:var(--bg3)">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
          <span class="badge ${cor}">${icon} ${l.acao}</span>
          <span style="font-family:var(--font-mono);font-size:10px;color:var(--tx2)">${dt}</span>
          ${l.sucesso?'':'<span class="badge vermelho">FALHOU</span>'}
        </div>
        <div style="font-size:11px;color:var(--tx);font-weight:600">${l.usuario_nome} (${l.usuario_login})</div>
        ${l.cliente_nome?`<div style="font-size:11px;color:var(--tx2)">Cliente: ${l.cliente_nome} — Contrato: #${l.contrato_id||'—'}</div>`:''}
        ${detTxt?`<div style="font-size:10px;color:var(--tx3);margin-top:2px;font-family:var(--font-mono)">${detTxt}</div>`:''}
        ${l.erro?`<div style="font-size:10px;color:var(--r);margin-top:2px">Erro: ${l.erro}</div>`:''}
      </div>`;
    }).join('');

  } catch(e) {
    resEl.innerHTML = `<div style="color:var(--r)">Erro ao buscar logs: ${e.message}</div>`;
  }
});

// ── Gestão de Uso (supervisor) ─────────────────────────
const GESTAO_KEY = '';
const GESTAO_LOGS_URL = 'https://carajasnet-supabase.bwadmr.easypanel.host/rest/v1/ixc_logs';

let gestaoAbaAtiva = 'uso';
let gestaoPeriodoAtivo = '7';
let gestaoCargoFiltro = 'todos';   // 'todos' | 'tecnico' | 'atendente'
let gestaoAgregadoCache = null; // { ag, periodo } — ag é SEMPRE o agregado completo (sem filtro de cargo)

// Grupo de usuário do IXC -> cargo (1 = técnico, 2 = atendente)
function cargoDeGrupo(g) {
  const n = Number(g);
  if (n === 1) return 'tecnico';
  if (n === 2) return 'atendente';
  return 'outro';
}
function cargoLabel(c) { return c === 'tecnico' ? 'Técnico' : c === 'atendente' ? 'Atendente' : '—'; }

(function initGestao(){
  const btnG = document.getElementById('btn-gestao');
  if (btnG) btnG.addEventListener('click', () => {
    document.getElementById('gestao-modal').style.display = 'flex';
    setGestaoAba('uso');
    gestaoCargoFiltro = 'todos';
    atualizarBotoesCargo();
    setGestaoPeriodo('7');
  });
  const fecharG = document.getElementById('gestao-fechar');
  if (fecharG) fecharG.addEventListener('click', () => {
    document.getElementById('gestao-modal').style.display = 'none';
  });
  document.querySelectorAll('.gestao-periodo').forEach(b => {
    b.addEventListener('click', () => setGestaoPeriodo(b.dataset.periodo));
  });
  document.querySelectorAll('.gestao-tab').forEach(b => {
    b.addEventListener('click', () => setGestaoAba(b.dataset.gtab));
  });
  document.querySelectorAll('.gestao-cargo').forEach(b => {
    b.addEventListener('click', () => setGestaoCargo(b.dataset.cargo));
  });
  const btnPdf = document.getElementById('gestao-pdf');
  if (btnPdf) btnPdf.addEventListener('click', exportarRelatorioPDF);
})();

function setGestaoAba(aba) {
  gestaoAbaAtiva = aba;
  document.querySelectorAll('.gestao-tab').forEach(b => b.classList.toggle('ativa', b.dataset.gtab === aba));
  const uso  = document.getElementById('gtab-uso');
  const logs = document.getElementById('gtab-logs');
  if (uso)  uso.style.display  = aba === 'uso'  ? '' : 'none';
  if (logs) logs.style.display = aba === 'logs' ? '' : 'none';
}

function setGestaoPeriodo(p) {
  gestaoPeriodoAtivo = p;
  document.querySelectorAll('.gestao-periodo').forEach(b => {
    const ativo = b.dataset.periodo === p;
    b.classList.toggle('btn-blue', ativo);
    b.classList.toggle('btn-gray', !ativo);
  });
  carregarGestao(p);
}

function atualizarBotoesCargo() {
  document.querySelectorAll('.gestao-cargo').forEach(b => {
    const ativo = b.dataset.cargo === gestaoCargoFiltro;
    b.classList.toggle('btn-blue', ativo);
    b.classList.toggle('btn-gray', !ativo);
  });
}

function setGestaoCargo(c) {
  gestaoCargoFiltro = c || 'todos';
  atualizarBotoesCargo();
  // Re-renderiza a partir do cache (não precisa buscar de novo no servidor)
  const el = document.getElementById('gestao-resultado');
  if (el && gestaoAgregadoCache) el.innerHTML = renderGestao(filtrarAgregadoPorCargo(gestaoAgregadoCache.ag, gestaoCargoFiltro));
}

// Recalcula os conjuntos derivados (ativos/ociosos/total) sobre uma lista já filtrada
function derivarConjuntosGestao(lista) {
  const AGORA = Date.now();
  const SESSAO_MS = 4*3600*1000;
  const totalAcoes = lista.reduce((s,u)=>s+u.acoes,0);
  const ativos  = lista.filter(u => (AGORA-u.ultimo) < SESSAO_MS && u.ultimaAcao!=='LOGOUT');
  const ociosos = lista.filter(u => (u.byAcao['LOGIN']||0)>0 && u.acoes<=1);
  return { AGORA, lista, totalAcoes, ativos, ociosos };
}

// Aplica o filtro de cargo ao agregado completo, devolvendo um novo agregado
function filtrarAgregadoPorCargo(ag, cargo) {
  if (!cargo || cargo === 'todos') return ag;
  // 'atendente' inclui quem não é técnico (grupo desconhecido = atendente por padrão)
  const lista = ag.lista.filter(u => cargo === 'tecnico' ? u.cargo === 'tecnico' : u.cargo !== 'tecnico');
  return derivarConjuntosGestao(lista);
}

function gestaoPeriodoLabel(p) {
  return p === 'hoje' ? 'Hoje' : (p === '30' ? 'Últimos 30 dias' : 'Últimos 7 dias');
}

function gestaoSinceISO(p) {
  if (p === 'hoje') { const d = new Date(); d.setHours(0,0,0,0); return d.toISOString(); }
  const dias = p === '30' ? 30 : 7;
  return new Date(Date.now() - dias*86400000).toISOString();
}

async function carregarGestao(periodo) {
  const el = document.getElementById('gestao-resultado');
  if (!el) return;
  el.innerHTML = '⏳ Carregando...';
  try {
    // PWA — Uso via n8n (sem anon key); o servidor valida supervisor
    const email = sessaoAtual?.usuario_email || sessaoAtual?.usuario_login || '';
    const res = await fetch('https://carajasnet-n8n.bwadmr.easypanel.host/webhook/ixc-gestao-pwa', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, modo: 'uso', periodo })
    });
    const resp = await res.json();
    const logs = Array.isArray(resp?.logs) ? resp.logs : [];
    if (!Array.isArray(logs) || !logs.length) { gestaoAgregadoCache = null; el.innerHTML = '<div class="empty">Nenhuma atividade no período.</div>'; return; }
    const ag = agregarGestao(logs);
    gestaoAgregadoCache = { ag, periodo };
    el.innerHTML = renderGestao(filtrarAgregadoPorCargo(ag, gestaoCargoFiltro));
  } catch(e) {
    el.innerHTML = `<div style="color:var(--r)">Erro ao carregar gestão: ${e.message}</div>`;
  }
}

function agregarGestao(logs) {
  const AGORA = Date.now();
  const SESSAO_MS = 4*3600*1000;
  const NAO_ACAO = new Set(['LOGIN','LOGOUT']);
  const users = {};
  logs.forEach(l => {
    const key = l.usuario_login || l.usuario_nome || ('id'+l.usuario_id) || '—';
    if (!users[key]) users[key] = { login:key, nome:l.usuario_nome||key, total:0, acoes:0, falhas:0, byAcao:{}, ultimo:null, ultimaAcao:null, versao:null, id_grupo:null, cargo:'outro' };
    const u = users[key];
    u.byAcao[l.acao] = (u.byAcao[l.acao]||0)+1;
    u.total++;
    if (!NAO_ACAO.has(l.acao)) u.acoes++;
    if (l.sucesso === false) u.falhas++;
    const t = new Date(l.criado_em).getTime();
    if (u.ultimo===null || t>u.ultimo) { u.ultimo=t; u.ultimaAcao=l.acao; }
    if (!u.versao && l.extensao_versao) u.versao = l.extensao_versao; // logs DESC → 1º não-nulo = mais recente
    if (u.id_grupo==null && l.id_grupo!=null) { u.id_grupo = l.id_grupo; u.cargo = cargoDeGrupo(l.id_grupo); }
  });
  const lista = Object.values(users);
  const totalAcoes = lista.reduce((s,u)=>s+u.acoes,0);
  const ativos  = lista.filter(u => (AGORA-u.ultimo) < SESSAO_MS && u.ultimaAcao!=='LOGOUT');
  const ociosos = lista.filter(u => (u.byAcao['LOGIN']||0)>0 && u.acoes<=1);
  return { AGORA, lista, totalAcoes, ativos, ociosos };
}

function renderGestao(ag) {
  const { AGORA, lista, totalAcoes, ativos, ociosos } = ag;
  const GROW = 'display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 8px;border-bottom:1px solid var(--b);font-size:11px;color:var(--tx)';
  const tempoRel = ms => { if(!ms) return '—'; const m=Math.floor((AGORA-ms)/60000); if(m<1)return 'agora'; if(m<60)return m+'min atrás'; const h=Math.floor(m/60); if(h<24)return h+'h atrás'; return Math.floor(h/24)+'d atrás'; };
  const consultas = u => (u.byAcao['CONSULTA_CONTRATO']||0)+(u.byAcao['CONSULTA_CPF']||0);

  let html = `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
    ${cardGestao('Colaboradores', lista.length, 'acc')}
    ${cardGestao('Ações no período', totalAcoes, 'acc')}
    ${cardGestao('Ativos agora', ativos.length, ativos.length?'g':'tx2')}
    ${cardGestao('Ociosos', ociosos.length, ociosos.length?'y':'tx2')}
  </div>`;

  html += secaoGestao('🟢 Ativos agora <span style="font-weight:400;color:var(--tx3);font-size:10px">(login nas últimas 4h, sem logout)</span>', ativos.length
    ? ativos.sort((a,b)=>b.ultimo-a.ultimo).map(u=>`<div style="${GROW}"><span>${u.nome}</span><span style="color:var(--g)">${tempoRel(u.ultimo)} · ${u.acoes} ação(ões)</span></div>`).join('')
    : '<div style="color:var(--tx3);font-size:11px">Ninguém ativo na janela de sessão.</div>');

  const ranking = [...lista].sort((a,b)=>b.acoes-a.acoes).slice(0,15);
  const maxR = ranking[0]?.acoes || 1;
  html += secaoGestao('🏆 Ranking de uso', ranking.map((u,i)=>{
    const pct = Math.round((u.acoes/maxR)*100);
    return `<div style="${GROW}"><span>${i+1}. ${u.nome}</span><span style="display:flex;align-items:center;gap:6px"><span style="width:60px;height:6px;background:var(--bg4);border-radius:3px;overflow:hidden;display:inline-block"><span style="display:block;height:100%;width:${pct}%;background:var(--acc)"></span></span><strong>${u.acoes}</strong></span></div>`;
  }).join(''));

  html += secaoGestao('💤 Logados sem (quase) atividade', ociosos.length
    ? ociosos.sort((a,b)=>(b.byAcao['LOGIN']||0)-(a.byAcao['LOGIN']||0)).map(u=>`<div style="${GROW}"><span>${u.nome}</span><span style="color:var(--tx3)">${u.byAcao['LOGIN']||0} login(s) · ${u.acoes} ação(ões)</span></div>`).join('')
    : '<div style="color:var(--tx3);font-size:11px">Nenhum colaborador ocioso.</div>');

  const linhas = [...lista].sort((a,b)=>b.acoes-a.acoes).map(u=>`<tr style="border-bottom:1px solid var(--b)">
    <td style="padding:4px 6px">${u.nome}</td>
    <td style="text-align:center">${cargoLabel(u.cargo)}</td>
    <td style="text-align:center">${u.versao?('v'+u.versao):'—'}</td>
    <td style="text-align:center">${consultas(u)}</td>
    <td style="text-align:center">${u.byAcao['DESBLOQUEIO_CONFIANCA']||0}</td>
    <td style="text-align:center">${u.byAcao['ENVIAR_BOLETO_EMAIL']||0}</td>
    <td style="text-align:center">${u.byAcao['AGENDAR_OS']||0}</td>
    <td style="text-align:center;color:${u.falhas?'var(--r)':'var(--tx3)'}">${u.falhas}</td>
    <td style="font-size:9px;color:var(--tx3)">${tempoRel(u.ultimo)}</td>
  </tr>`).join('');
  html += secaoGestao('👤 Por colaborador', `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:10px;color:var(--tx)">
    <thead><tr style="color:var(--tx3);text-align:left">
      <th style="padding:4px 6px">Colaborador</th><th style="text-align:center">Cargo</th><th style="text-align:center">Versão</th><th style="text-align:center" title="Consultas (contrato + CPF)">🔍</th><th style="text-align:center" title="Desbloqueios">🔓</th><th style="text-align:center" title="Boletos por e-mail">✉</th><th style="text-align:center" title="OS agendadas">🛠</th><th style="text-align:center" title="Falhas">⚠</th><th>Último acesso</th>
    </tr></thead><tbody>${linhas}</tbody></table></div>`);

  return html;
}

function cardGestao(label, val, cor) {
  return `<div style="flex:1;min-width:110px;background:var(--bg3);border:1px solid var(--b);border-radius:var(--radius-sm);padding:8px 10px">
    <div style="font-size:9px;color:var(--tx3);text-transform:uppercase;letter-spacing:.5px">${label}</div>
    <div style="font-size:20px;font-weight:700;color:var(--${cor})">${val}</div>
  </div>`;
}
function secaoGestao(titulo, conteudo) {
  return `<div style="margin-bottom:16px">
    <div style="font-family:var(--font-head);font-size:12px;font-weight:700;color:var(--tx);margin-bottom:6px">${titulo}</div>
    ${conteudo}
  </div>`;
}

// ── Exportar relatório em PDF ─────────────────────────
// Abre uma página da extensão (relatorio.html) que imprime → "Salvar como PDF".
// Feito assim (e não inline) por causa da CSP da extensão.
function escPdf(s){ return String(s==null?'':s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }

function abrirRelatorioPDF(titulo, corpoHtml) {
  chrome.storage.local.set({ ixc_relatorio: { titulo, corpoHtml, ts: Date.now() } }, () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('relatorio.html') });
  });
}

function exportarRelatorioPDF() {
  if (gestaoAbaAtiva === 'logs') exportarLogsPDF();
  else exportarUsoPDF();
}

function exportarUsoPDF() {
  if (!gestaoAgregadoCache) { toast('Nada para exportar — carregue a aba Uso primeiro.','err'); return; }
  const { periodo } = gestaoAgregadoCache;
  // Respeita o filtro de cargo ativo (Todos / Técnicos / Atendentes)
  const ag = filtrarAgregadoPorCargo(gestaoAgregadoCache.ag, gestaoCargoFiltro);
  const { lista, totalAcoes, ativos, ociosos, AGORA } = ag;
  const tempoRel = ms => { if(!ms) return '—'; const m=Math.floor((AGORA-ms)/60000); if(m<1)return 'agora'; if(m<60)return m+'min atrás'; const h=Math.floor(m/60); if(h<24)return h+'h atrás'; return Math.floor(h/24)+'d atrás'; };
  const consultas = u => (u.byAcao['CONSULTA_CONTRATO']||0)+(u.byAcao['CONSULTA_CPF']||0);
  const subtitulo = 'font-weight:400;color:#666;font-size:11px';
  const ranking = [...lista].sort((a,b)=>b.acoes-a.acoes);

  const linhasColab = ranking.map((u,i)=>`<tr>
    <td class="tcenter">${i+1}</td><td>${escPdf(u.nome)}</td>
    <td class="tcenter">${cargoLabel(u.cargo)}</td>
    <td class="tcenter">${u.versao?('v'+escPdf(u.versao)):'—'}</td>
    <td class="tcenter">${u.acoes}</td>
    <td class="tcenter">${consultas(u)}</td>
    <td class="tcenter">${u.byAcao['DESBLOQUEIO_CONFIANCA']||0}</td>
    <td class="tcenter">${u.byAcao['ENVIAR_BOLETO_EMAIL']||0}</td>
    <td class="tcenter">${u.byAcao['AGENDAR_OS']||0}</td>
    <td class="tcenter ${u.falhas?'err':''}">${u.falhas}</td>
    <td>${tempoRel(u.ultimo)}</td>
  </tr>`).join('');

  const linhasAtivos = ativos.length
    ? ativos.sort((a,b)=>b.ultimo-a.ultimo).map(u=>`<tr><td>${escPdf(u.nome)}</td><td>${tempoRel(u.ultimo)}</td><td class="tcenter">${u.acoes}</td></tr>`).join('')
    : `<tr><td colspan="3">Ninguém ativo na janela de sessão (4h).</td></tr>`;

  const linhasRanking = ranking.map((u,i)=>`<tr><td class="tcenter">${i+1}</td><td>${escPdf(u.nome)}</td><td class="tcenter">${u.acoes}</td></tr>`).join('');

  const ociososOrd = [...ociosos].sort((a,b)=>(b.byAcao['LOGIN']||0)-(a.byAcao['LOGIN']||0));
  const linhasOciosos = ociososOrd.length
    ? ociososOrd.map(u=>`<tr><td>${escPdf(u.nome)}</td><td class="tcenter">${u.byAcao['LOGIN']||0}</td><td class="tcenter">${u.acoes}</td></tr>`).join('')
    : `<tr><td colspan="3">Nenhum colaborador ocioso.</td></tr>`;

  const corpo = `
    <h1>Relatório de Uso — CKS Lookup</h1>
    <div class="muted">Período: ${escPdf(gestaoPeriodoLabel(periodo))} · Filtro: ${escPdf(gestaoCargoFiltro==='tecnico'?'Técnicos':gestaoCargoFiltro==='atendente'?'Atendentes':'Todos')} · Gerado em ${new Date().toLocaleString('pt-BR')}</div>

    <h2>Resumo</h2>
    <table><thead><tr><th>Colaboradores</th><th>Ações no período</th><th>Ativos agora</th><th>Ociosos</th></tr></thead>
    <tbody><tr><td class="tcenter">${lista.length}</td><td class="tcenter">${totalAcoes}</td><td class="tcenter">${ativos.length}</td><td class="tcenter">${ociosos.length}</td></tr></tbody></table>

    <h2>🟢 Ativos agora <span style="${subtitulo}">(login nas últimas 4h, sem logout)</span></h2>
    <table><thead><tr><th>Colaborador</th><th>Último acesso</th><th>Ações</th></tr></thead><tbody>${linhasAtivos}</tbody></table>

    <h2>🏆 Ranking de uso</h2>
    <table><thead><tr><th>#</th><th>Colaborador</th><th>Ações</th></tr></thead><tbody>${linhasRanking}</tbody></table>

    <h2>💤 Logados sem (quase) atividade</h2>
    <table><thead><tr><th>Colaborador</th><th>Logins</th><th>Ações</th></tr></thead><tbody>${linhasOciosos}</tbody></table>

    <h2>👤 Por colaborador</h2>
    <table><thead><tr><th>#</th><th>Colaborador</th><th>Cargo</th><th>Versão</th><th>Ações</th><th>Consultas</th><th>Desbloq.</th><th>Boletos</th><th>OS</th><th>Falhas</th><th>Último acesso</th></tr></thead>
    <tbody>${linhasColab}</tbody></table>`;
  abrirRelatorioPDF('Relatório de Uso — CKS Lookup', corpo);
}

function exportarLogsPDF() {
  if (!logsCache.length) { toast('Busque os logs antes de exportar.','err'); return; }
  const linhas = logsCache.map(l=>{
    const det = l.detalhes ? (typeof l.detalhes==='string'? l.detalhes : JSON.stringify(l.detalhes)) : '';
    return `<tr>
      <td>${new Date(l.criado_em).toLocaleString('pt-BR')}</td>
      <td>${escPdf(l.usuario_nome)} (${escPdf(l.usuario_login)})</td>
      <td>${escPdf(l.acao)}</td>
      <td>${escPdf(l.cliente_nome||'')}${l.contrato_id?(' #'+escPdf(l.contrato_id)):''}</td>
      <td class="${l.sucesso===false?'err':'ok'}">${l.sucesso===false?'FALHOU':'OK'}</td>
      <td>${escPdf(det)}${l.erro?(' | erro: '+escPdf(l.erro)):''}</td>
    </tr>`;
  }).join('');
  const corpo = `
    <h1>Relatório de Logs — CKS Lookup</h1>
    <div class="muted">Filtro: ${escPdf(logsFiltroCache||'sem filtro')} · ${logsCache.length} registro(s) · Gerado em ${new Date().toLocaleString('pt-BR')}</div>
    <table><thead><tr><th>Data/Hora</th><th>Colaborador</th><th>Ação</th><th>Cliente / Contrato</th><th>Status</th><th>Detalhes</th></tr></thead>
    <tbody>${linhas}</tbody></table>`;
  abrirRelatorioPDF('Relatório de Logs — CKS Lookup', corpo);
}

// ── Sinal OLT (somente informativo — faixas padrão fixas para todos) ──
document.getElementById('btn-config').addEventListener('click', () => {
  const set = (id,v)=>{ const el=document.getElementById(id); if(el) el.value=v; };
  set('cfg-sinal-verde', CFG_SINAL.verde);
  set('cfg-sinal-amarelo', CFG_SINAL.amarelo);
  set('cfg-temp-amarelo', CFG_SINAL.tempAmarelo);
  set('cfg-temp-vermelho', CFG_SINAL.tempVermelho);
  document.getElementById('config-modal').style.display = 'flex';
});
document.getElementById('cfg-cancelar').addEventListener('click', ()=>{
  document.getElementById('config-modal').style.display='none';
});

// ── Tema claro/escuro ─────────────────────────────────
document.getElementById('btn-tema').addEventListener('click', async () => {
  const atual = document.documentElement.getAttribute('data-tema')||'escuro';
  const novo  = atual==='claro'?'escuro':'claro';
  document.documentElement.setAttribute('data-tema', novo);
  document.getElementById('btn-tema').textContent = novo==='claro'?'🌙':'☀';
  await new Promise(r=>chrome.storage.local.set({tema:novo},r));
});
// v1.13.1 — traduz falhas da OLT Cloud em mensagem clara
function oltMsgErro(status, data, netErr) {
  if (netErr) return 'Sem conexão com a OLT Cloud. Verifique a internet e tente de novo.';
  const txt = JSON.stringify(data || {}).toLowerCase();
  if (status === 401 && data && data.sessao_invalida) return 'Seu login no app venceu. Saia e entre de novo.';
  if (/timeout|econn|enotfound|eai_again|socket hang|bad gateway|service unavailable/.test(txt) || status >= 500)
    return 'A OLT Cloud não está respondendo agora (servidor fora do ar). Tente mais tarde.';
  if (status === 400 || status === 401 || status === 403 || /no active account|credenciais|invalid|incorret|unauthorized/.test(txt))
    return 'E-mail ou senha da OLT Cloud incorretos.';
  return 'A OLT Cloud não aceitou o login (código ' + (status || '?') + '). Confira e-mail e senha.';
}
document.getElementById('olt-config-save').addEventListener('click', async () => {
  const user = document.getElementById('olt-user').value.trim();
  const pass = document.getElementById('olt-pass').value;
  const erro = document.getElementById('olt-config-erro');
  if (!user||!pass) { erro.textContent='Preencha e-mail e senha.'; erro.style.display='block'; return; }
  erro.style.display='none';
  document.getElementById('olt-config-save').textContent='Verificando...';
  try {
    let res;
    try {
      res = await fetch('https://carajas.oltcloud.co/api/token', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({username:user,password:pass})
      });
    } catch(_) { throw new Error(oltMsgErro(0, null, true)); }
    let data = null; try { data = await res.json(); } catch(_) {}
    if (!res.ok || !data || !data.access) throw new Error(oltMsgErro(res.status, data, false));
    await new Promise(r => chrome.storage.local.set({olt_sessao:{username:user,password:pass,access:data.access,refresh:data.refresh}},r));
    document.getElementById('olt-config-modal').style.display='none';
    toast('OLT Cloud configurado!','ok');
    // Atualizar botão
    const btnOlt2 = document.getElementById('btn-olt-config');
    if (btnOlt2) { btnOlt2.textContent='⚡ OLT ✓'; btnOlt2.style.borderColor='var(--g3)'; btnOlt2.style.color='var(--g)'; }
  } catch(e) { erro.textContent=e.message||'Erro ao conectar'; erro.style.display=''; }
  finally { document.getElementById('olt-config-save').textContent='Salvar'; }
});

// ── Event Delegation ───────────────────────────
document.addEventListener('click', e => {
  // v1.7.5 — troca de aba
  const tabBtn = e.target.closest('[data-tab-target]');
  if (tabBtn) { trocarAba(tabBtn.getAttribute('data-tab-target')); return; }

  const h = e.target.closest('[data-toggle]');
  if (h) { toggle(h.getAttribute('data-toggle')); return; }
  const cc = e.target.closest('[data-contrato-id]');
  if (cc) { selecionarContrato(cc.getAttribute('data-contrato-id')); return; }
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.getAttribute('data-action');
  const p  = btn.getAttribute('data-p') ||'';
  const p2 = btn.getAttribute('data-p2')||'';
  const p3 = btn.getAttribute('data-p3')||'';
  if (action==='copy')        copiarSecao(p);
  if (action==='copiar-tudo') copiarTudo();
  if (action==='atualizar-cache') buscarContrato(p, true);
  if (action==='boleto')      carregarBoleto(p, p2);
  if (action==='link')        abrirLink(p);
  if (action==='whatsapp')    abrirWhatsApp(p);
  if (action==='roteador')    abrirRoteador(p,p2);
  if (action==='desbloquear') desbloquearConfianca(p,p2);
  if (action==='desconectar') desconectarLogin(p,p2,p3);
  if (action==='reboot-onu')  rebootONU(p,p2,p3);
  if (action==='pix')         copiarPIX(p);
  if (action==='enviar-boleto-email') enviarBoletoEmail(p, p2);
  if (action==='abrir-agendar')       abrirAgendarOS(p, p2);
  if (action==='potencia-onu')        consultarPotenciaONU(p, p2);
  if (action==='mapear-ozmap')        abrirMapaOZmap(p, p2);
  if (action==='mos-abrir')           { const m=document.getElementById('minhas-os-modal'); if(m) m.style.display='none'; selecionarContrato(p); }
  if (action==='mos-detalhe')         _mosDetalhe(p);
  if (action==='mos-voltar')          _mosRenderAba(_mosState.aba);
  if (action==='mos-entrar')          _mosEntrarOS(p);
  if (action==='mos-voltar-lista')    abrirMinhasOS();
  if (action==='os-mensagem')         _osRegistrarMensagem(p);
  if (action==='os-reagendar')        _osReagendar(p);
  if (action==='os-atender')          _osAtendimento(p);
  if (action==='os-deslocamento')     _osDeslocamento(p);
  if (action==='os-executar')         _osExecutar(p);
  if (action==='os-finalizar')        _osFinalizar(p);
  if (action==='mos-detalhe-modal')   { const v=document.getElementById('minhas-os-view'); const c=document.getElementById('os-contexto'); if(c)c.style.display='none'; setState('none'); if(v)v.style.display=''; _mosDetalhe(p); }
  if (action==='toggle-pppoe-pass') {
    const disp = btn.parentElement.querySelector('.pass-display');
    if (disp) {
      const showing = disp.getAttribute('data-showing') === '1';
      if (showing) {
        disp.textContent = '••••••••';
        disp.removeAttribute('data-showing');
        btn.textContent = '👁';
      } else {
        disp.textContent = disp.getAttribute('data-pass') || '';
        disp.setAttribute('data-showing','1');
        btn.textContent = '🙈';
      }
    }
  }
});

// Mostrar/ocultar senha
document.addEventListener('click', e => {
  const btn = e.target.closest('.btn-show-pass');
  if (!btn) return;
  const targetId = btn.getAttribute('data-target');
  const input = document.getElementById(targetId);
  if (!input) return;
  if (input.type === 'password') {
    input.type = 'text';
    btn.textContent = '🙈';
  } else {
    input.type = 'password';
    btn.textContent = '👁';
  }
});

function toggle(id) {
  let b = document.querySelector(`[data-item-id="body-${id}"]`)||document.getElementById('body-'+id);
  const c = document.getElementById('chev-'+id);
  if (!b) return;
  const open = !b.classList.contains('collapsed');
  b.classList.toggle('collapsed',open);
  if (c) c.classList.toggle('open',!open);
}

// v1.7.5 — troca de aba ativa + lazy-load on-demand
let abaAtual = 'geral';
function trocarAba(tab) {
  if (!tab || tab === abaAtual) return;
  abaAtual = tab;
  // Atualiza estado visual dos botões
  document.querySelectorAll('.tab-btn').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-tab-target') === tab);
  });
  // Mostra/esconde cards conforme aba
  document.querySelectorAll('.card[data-tab]').forEach(c => {
    c.style.display = c.getAttribute('data-tab') === tab ? '' : 'none';
  });
  // Lazy-load: dispara carregamento das seções pesadas só quando a aba é aberta
  // (mantém comportamento original que era ao clicar no card)
  if (tab === 'atendimento') triggerLazyByCardId('tickets');
  if (tab === 'historicos')  { triggerLazyByCardId('hist-contrato'); triggerLazyByCardId('negociacoes'); }
  if (tab === 'sz')          triggerLazyByCardId('histsz');
  if (tab === 'servicos')    { triggerLazyByCardId('produtos-contrato'); triggerLazyByCardId('tv-sva'); }
}

// Helper — dispara o lazy-load do card pela aba (não precisa de clique no placeholder)
async function triggerLazyByCardId(cardId) {
  const body = document.getElementById('body-' + cardId);
  if (!body) return;
  if (body.dataset.loaded === 'true') return;

  // Encontra o elemento placeholder .lazy-load dentro do body
  const lazy = body.querySelector('.lazy-load');
  if (!lazy) { body.dataset.loaded = 'true'; return; }

  // Abre o card automaticamente para o usuário ver o carregamento
  if (body.classList.contains('collapsed')) {
    body.classList.remove('collapsed');
    const chev = document.getElementById('chev-' + cardId);
    if (chev) chev.classList.add('open');
  }

  // Marca como carregado antes de chamar (evita disparo duplo)
  body.dataset.loaded = 'true';

  const tipo = lazy.getAttribute('data-load');
  lazy.textContent = '⏳ Carregando...';
  try {
    if (tipo === 'tickets')     await carregarTickets(lazy);
    if (tipo === 'historico')   await carregarHistoricoContrato(lazy);
    if (tipo === 'negociacoes') await carregarNegociacoes(lazy);
    if (tipo === 'histsz')      await carregarHistSZ(lazy);
    if (tipo === 'produtos')    await carregarProdutos(lazy);
    if (tipo === 'tvsva')       await carregarTVSVA(lazy);
  } catch(e) {
    console.error('Lazy load erro:', tipo, e);
    if (lazy.parentElement) lazy.innerHTML = `❌ Erro: ${e.message}`;
    body.dataset.loaded = 'false'; // permite tentar de novo
  }
}

// ── Helpers ────────────────────────────────────
function bc(v) {
  if (!v) return 'cinza';
  const s=(v||'').toLowerCase();
  if (['ativo','online','finalizada','pago','quitado','disponível'].some(x=>s===x||s.startsWith(x+' '))) return 'verde';
  if (['inativo','negativad','desistiu','suspenso','vencido','indisponível','loss','sem energia'].some(x=>s.includes(x))) return 'vermelho';
  if (['pré','pendente','aberta','offline','análise','encaminhada','assumida','agendada','deslocamento','execução','aguard'].some(x=>s.includes(x))) return 'amarelo';
  return 'cinza';
}
function bcSLA(s){const v=(s||'N').toString().toUpperCase();if(v==='N')return 'azul';if(v==='A')return 'vermelho';if(v==='C')return 'roxo';return 'cinza';}
function slaLabel(s){const v=(s||'N').toString().toUpperCase();if(v==='N')return 'No prazo';if(v==='A')return 'Atrasado';if(v==='C')return 'Crítico';return 'SLA '+s;}
// Legenda de cores das faturas (IXC): a receber em dia/hoje/vencido, recebido em dia/atraso, cancelado, renegociado
function statusFatura(t){
  const hoje = new Date(); hoje.setHours(0,0,0,0);
  const venc = t.vencimento ? new Date((''+t.vencimento).slice(0,10)+'T00:00:00') : null;
  const vencOk = venc && !isNaN(venc.getTime());
  if (t.renegociado) return {label:'Renegociado', cor:'roxo'};
  if (t.cancelado)   return {label:'Cancelado', cor:'cinza'};
  if (t.status === 'A') {
    if (vencOk) {
      if (venc.getTime() === hoje.getTime()) return {label:'Vence hoje', cor:'amarelo'};
      if (venc < hoje) return {label:'Vencido', cor:'vermelho'};
    }
    return {label:'A receber', cor:'azul'};
  }
  const baixa = t.data_baixa ? new Date((''+t.data_baixa).slice(0,10)+'T00:00:00') : null;
  if (baixa && vencOk && !isNaN(baixa.getTime()) && baixa > venc) return {label:'Recebido em atraso', cor:'verde-esc'};
  return {label:'Recebido', cor:'verde'};
}
function badge(v,cls){if(!v)return '';return `<span class="badge ${cls||bc(v)}">${v}</span>`;}
function fmt(dt){if(!dt||dt.startsWith('0000')||dt===''||dt==='0000-00-00 00:00:00')return null;return dt.replace('T',' ').substring(0,16);}
function row(k,v,cls){if(!v&&v!==0)return '';const val=cls?badge(v,cls):`<span class="row-val">${v}</span>`;return `<div class="row"><span class="row-key">${k}</span>${val}</div>`;}
function mrow(k,v,cls){if(!v&&v!==0)return '';const val=cls?badge(v,cls):v;return `<div class="meta-row"><span class="meta-key">${k}</span><span class="meta-val">${val}</span></div>`;}
function infoBox(t,txt,cls){if(!txt)return '';return `<div class="info-box ${cls||''}"><strong>${t}</strong>${txt}</div>`;}
function secT(t){return `<div class="sec-title">${t}</div>`;}
function fmtOLT(v,dec,unit){if(v==null)return '—';const n=parseFloat(v);if(isNaN(n))return '—';return n.toFixed(dec)+(unit||'');}
// Faixas de sinal/temperatura — PADRÃO FIXO para todos (somente informativo, sem edição)
const CFG_SINAL = { verde:-20, amarelo:-22, tempAmarelo:60, tempVermelho:75 };

function sinalCls(v){
  const s=parseFloat(v); if(isNaN(s))return 'cinza';
  if(s>=CFG_SINAL.verde)  return 'verde';
  if(s>=CFG_SINAL.amarelo)return 'amarelo';
  return 'vermelho';
}
function tempCls(v){
  const t=parseFloat(v); if(isNaN(t))return 'cinza';
  if(t>CFG_SINAL.tempVermelho)return 'vermelho';
  if(t>CFG_SINAL.tempAmarelo) return 'amarelo';
  return 'verde';
}

// "Copiar tudo" = copia EXATAMENTE o que está na tela, agrupado por card/seção.
// Puxa do DOM renderizado: assim respeita a visão do colaborador (cards escondidos
// pela permissão têm .ixc-perm-hidden e são pulados) e nunca "esquece" um campo novo.
// Senha: usa o valor real em data-pass (mesmo mascarada na tela).
function _copiaLinhasDoCard(body) {
  const out = [];
  const SEL = '.item-header, .sec-title, .row, .meta-row, .olt-item, .olt-alarme, .olt-status-msg, .info-box';
  body.querySelectorAll(SEL).forEach(function(n) {
    if (n.classList.contains('ixc-perm-hidden')) return;
    const clean = function(s){ return (s||'').replace(/\s+/g,' ').trim(); };
    if (n.classList.contains('item-header')) {
      const t = n.querySelector('.item-title'), s = n.querySelector('.item-sub');
      const txt = clean((t?t.innerText:'') + (s?(' — '+s.innerText):''));
      if (txt) { out.push(''); out.push('• ' + txt); }
    } else if (n.classList.contains('sec-title')) {
      const t = clean(n.innerText);
      if (t) out.push('  [' + t + ']');
    } else if (n.classList.contains('row') || n.classList.contains('meta-row')) {
      const k = n.querySelector('.row-key,.meta-key');
      const pd = n.querySelector('.pass-display');
      const v = n.querySelector('.row-val,.meta-val');
      const key = k ? clean(k.innerText) : '';
      let val = pd ? (pd.getAttribute('data-pass') || pd.innerText) : (v ? v.innerText : '');
      val = clean(val);
      if (key && val) out.push('  ' + key + ': ' + val);
      else { const t = clean(n.innerText); if (t) out.push('  ' + t); }
    } else if (n.classList.contains('olt-item')) {
      const k = n.querySelector('.olt-label'), v = n.querySelector('.olt-val');
      if (k && v) out.push('  ' + clean(k.innerText) + ': ' + clean(v.innerText));
    } else if (n.classList.contains('olt-alarme') || n.classList.contains('olt-status-msg') || n.classList.contains('info-box')) {
      const t = clean(n.innerText);
      if (t) out.push('  ' + t);
    }
  });
  return out;
}

function copiarTudo() {
  const d = dadosAtual;
  const root = document.getElementById('results');
  if (!d || !root) return;
  const clean = function(s){ return (s||'').replace(/\s+/g,' ').trim(); };
  const L = [];
  L.push('==============================');
  if (d.cliente && d.cliente.nome) L.push('Cliente: ' + d.cliente.nome);
  if (d.contrato && (d.contrato.numero || d.contrato.id)) L.push('Contrato: #' + (d.contrato.numero || d.contrato.id));
  L.push('==============================');

  // Agrupa como no PWA: Aba → Card → Seção → Item. Rótulo da aba vem da própria barra de abas.
  const ORDEM = ['geral','conexao','financas','atendimento','historicos','servicos'];
  const rotuloAba = function(t){
    const b = document.querySelector('.tab-btn[data-tab-target="'+t+'"]');
    return b ? clean(b.innerText) : t;
  };
  const cards = Array.prototype.slice.call(root.querySelectorAll('.card'))
    .filter(function(c){ return !c.classList.contains('ixc-perm-hidden'); });   // respeita permissão
  const porAba = {};
  cards.forEach(function(c){ const t = c.getAttribute('data-tab') || 'outros'; (porAba[t] = porAba[t] || []).push(c); });
  const abas = ORDEM.filter(function(t){ return porAba[t]; })
    .concat(Object.keys(porAba).filter(function(t){ return ORDEM.indexOf(t) < 0; }));

  abas.forEach(function(t){
    const blocos = [];
    porAba[t].forEach(function(card){
      const labelEl = card.querySelector('.card-label');
      const body = card.querySelector('.card-body');
      if (!labelEl || !body) return;
      const linhas = _copiaLinhasDoCard(body);
      if (!linhas.length) return;                                     // card vazio/não carregado
      const bloco = ['', '----- ' + clean(labelEl.innerText) + ' -----'];
      linhas.forEach(function(x){ bloco.push(x); });
      blocos.push(bloco.join('\n'));
    });
    if (!blocos.length) return;                                       // aba sem conteúdo visível
    L.push('');
    L.push('═════ ' + rotuloAba(t).toUpperCase() + ' ═════');
    blocos.forEach(function(b){ L.push(b); });
  });

  L.push('');
  L.push('==============================');

  navigator.clipboard.writeText(L.join('\n')).then(function() {
    toast('Tudo copiado!', 'ok');
  }).catch(function() {
    toast('Erro ao copiar', 'err');
  });
}

async function copiarSecao(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const linhas = [];
  el.querySelectorAll('.meta-row,.row,.olt-item,.olt-alarme').forEach(r => {
    const k = r.querySelector('.meta-key,.row-key,.olt-label');
    const v = r.querySelector('.meta-val,.row-val,.olt-val');
    if (k && v) linhas.push(k.innerText.trim() + ': ' + v.innerText.trim());
    else linhas.push(r.innerText.trim());
  });
  const txt = linhas.filter(Boolean).join('\n') || el.innerText.trim();
  try { await navigator.clipboard.writeText(txt); toast('Copiado!','ok'); }
  catch(e) { toast('Erro ao copiar','err'); }
};

function secTCopy(titulo, copyId) {
  return '<div class="sec-title">' + titulo + '</div>';
}

function toast(msg,tipo) {
  const t=document.createElement('div');t.className='toast';
  t.style.borderColor=tipo==='ok'?'#1a5c3a':tipo==='err'?'#5c1a1a':'var(--color-border-tertiary)';
  t.textContent=msg; document.body.appendChild(t);
  setTimeout(()=>t.remove(),3000);
}

// v1.7 — Tradução padronizada de erros para toast amigável
function traduzirErro(err) {
  if (!err) return 'Erro desconhecido';
  const msg = err.message || String(err);
  // Erros de rede do navegador
  if (/Failed to fetch|NetworkError|ERR_INTERNET|ERR_NAME/i.test(msg))
    return 'Sem conexão com o servidor. Verifique sua internet.';
  if (/AbortError|timeout/i.test(msg))
    return 'Servidor demorou demais. Tente novamente.';
  // Categorias vindas do n8n
  if (err.categoria === 'TIMEOUT') return 'IXC demorou para responder. Tente novamente.';
  if (err.categoria === 'REDE')    return 'Falha de rede ao acessar IXC.';
  if (err.categoria === 'IXC')     return 'IXC retornou erro: ' + (err.erro || msg);
  // Fallback — devolve a mensagem do servidor se for compreensível
  return msg.length < 200 ? msg : 'Erro ao processar. Tente novamente.';
}

// v1.7 — fetch com timeout configurável (usar em todas as chamadas)
async function fetchComTimeout(url, opts = {}, timeoutMs = 30000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

function confirmar(titulo,msg,onConfirm) {
  const m=document.createElement('div'); m.className='confirm-modal';
  m.innerHTML=`<div class="confirm-box"><h3>${titulo}</h3><p>${msg}</p>
    <div class="confirm-btns">
      <button class="btn-sm btn-gray" id="c-nao">Cancelar</button>
      <button class="btn-sm btn-yellow" id="c-sim">Confirmar</button>
    </div></div>`;
  document.body.appendChild(m);
  let executando = false;
  const btnSim = m.querySelector('#c-sim');
  const btnNao = m.querySelector('#c-nao');
  btnNao.onclick = () => m.remove();
  // v1.7 — bloqueio de duplo-clique com loading state
  btnSim.onclick = async () => {
    if (executando) return;
    executando = true;
    btnSim.disabled = true; btnNao.disabled = true;
    btnSim.textContent = '⏳ Processando...';
    try {
      await onConfirm();
    } finally {
      m.remove();
    }
  };
}

// ── Ações ──────────────────────────────────────
// ixcAction removida — todas as escritas passam pelo WEBHOOK_ACOES (n8n)
// para evitar conflito de sessão com o painel IXC da atendente



async function ixcGet(endpoint, filtro) {
  const res = await fetch(WEBHOOK_LEITURAS, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint, filtro, token: sessaoAtual?.token })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${endpoint}`);
  return await res.json();
}

// ═══════════════════════════════════════════════════════════════
// Fase 0 — Minhas OS (visão do técnico, SÓ LEITURA). Ambiente de TESTE.
// Filtra su_oss_chamado por id_tecnico (= funcionarios.id do usuário logado).
// ═══════════════════════════════════════════════════════════════
const MOS_STATUS = {
  agendadas: ['A','AN','EN','AS','AG','DS','EX'], // em aberto / a fazer
  reagendar: ['RAG'],                              // aguardando reagendamento
  encerradas:['F']                                 // finalizadas
};
const MOS_ST_LABEL = {A:'Aberta',AN:'Análise',EN:'Encaminhada',AS:'Assumida',AG:'Agendada',DS:'Deslocamento',EX:'Execução',F:'Finalizada',RAG:'Aguard. reagend.'};
const MOS_ST_COR   = {A:'azul',AN:'azul',EN:'azul',AS:'azul',AG:'amarelo',DS:'amarelo',EX:'amarelo',F:'verde',RAG:'cinza'};
const MOS_PRIOR = {B:['Baixa','cinza'],N:['Normal','azul'],A:['Alta','amarelo'],C:['Crítica','vermelho']};
let _mosState = { funcId:null, funcNome:null, assuntos:null, aba:'agendadas', osAll:null };

async function _mosResolverTecnico(){
  if (_mosState.funcId) return _mosState.funcId;
  _mosState._erro = null; _mosState._dbg = [];
  const uid   = sessaoAtual && sessaoAtual.usuario_id;
  const email = sessaoAtual && sessaoAtual.usuario_email;
  const nome  = sessaoAtual && sessaoAtual.usuario_nome;
  _mosState._dbg.push('sessão: usuario_id='+uid+' · nome='+nome+' · email='+email);
  // usuarios é bloqueado no ixc-leituras → resolve por funcionarios (nome → email → usuario_id)
  const tries = [];
  if (nome)  tries.push(['funcionarios', {qtype:'funcionarios.funcionario', query:String(nome)},  'id']);
  if (email) tries.push(['funcionarios', {qtype:'funcionarios.email',       query:String(email)}, 'id']);
  if (uid)   tries.push(['funcionarios', {qtype:'funcionarios.usuario_id',  query:String(uid)},   'id']);
  for (const t of tries){
    const ep=t[0], filt=t[1], campo=t[2];
    try {
      const r = await ixcGet(ep, Object.assign({oper:'=',page:'1',rp:'1',sortname:ep+'.id',sortorder:'asc'}, filt));
      const topKeys = (r && typeof r==='object') ? Object.keys(r).join(',') : ('tipo:'+typeof r);
      const reg = r && r.registros && r.registros[0];
      _mosState._dbg.push(ep+'['+filt.qtype.split('.')[1]+'='+filt.query+']: top={'+topKeys+'} total='+(r&&r.total)+' reg='+(!!reg));
      if (reg){
        const val = reg[campo];
        _mosState._dbg.push('  → '+campo+'='+val+' nome='+(reg.nome||reg.funcionario||reg.usuario||''));
        if (val && String(val)!=='0'){ _mosState.funcId=String(val); _mosState.funcNome=reg.nome||reg.funcionario||null; return _mosState.funcId; }
      }
    } catch(e){ _mosState._dbg.push(ep+' ERRO: '+(e.message||e)); }
  }
  return null;
}
async function _mosCarregarAssuntos(){
  if (_mosState.assuntos) return _mosState.assuntos;
  const map={};
  try {
    const r = await ixcGet('su_oss_assunto', { qtype:'su_oss_assunto.id', query:'0', oper:'>', page:'1', rp:'500', sortname:'su_oss_assunto.id', sortorder:'asc' });
    (r && r.registros || []).forEach(a=>{ map[String(a.id)] = a.assunto || a.titulo || a.descricao || ('#'+a.id); });
  } catch(e){}
  _mosState.assuntos = map; return map;
}
async function abrirMinhasOS(){
  const view=document.getElementById('minhas-os-view'); if(!view) return;
  const ctx=document.getElementById('os-contexto'); if(ctx) ctx.style.display='none';
  setState('none');
  view.style.display='';
  const cont=document.getElementById('mos-conteudo');
  const tec=document.getElementById('mos-tecnico');
  cont.innerHTML='<div class="olt-status-msg cinza">Localizando suas OS...</div>';
  const funcId = await _mosResolverTecnico();
  if (!funcId){
    const dbg = (_mosState._dbg||[]).map(x=>'• '+x).join('<br>');
    cont.innerHTML='<div class="olt-status-msg amarelo">Não achei seu cadastro de <b>funcionário</b> (Colaborador/Responsável) no IXC.'
      +(_mosState._erro?('<br><small>Erro: '+_mosState._erro+'</small>'):'')
      +(dbg?('<div style="margin-top:8px;font-size:10px;color:var(--tx2);text-align:left;white-space:normal">'+dbg+'</div>'):'')+'</div>';
    if(tec) tec.textContent=''; return;
  }
  if (tec) tec.textContent = (_mosState.funcNome||('Téc. #'+funcId));
  await _mosCarregarAssuntos();
  cont.innerHTML='<div class="olt-status-msg cinza">Carregando OS...</div>';
  try {
    const r = await ixcGet('su_oss_chamado', { qtype:'su_oss_chamado.id_tecnico', query:String(funcId), oper:'=', page:'1', rp:'300', sortname:'su_oss_chamado.id', sortorder:'desc' });
    _mosState.osAll = (r && r.registros) || [];
    _mosState.osById = {}; _mosState.osAll.forEach(o=>{ _mosState.osById[String(o.id)]=o; });
  } catch(e){ cont.innerHTML='<div class="olt-status-msg amarelo">Erro ao carregar OS: '+(e.message||'')+'</div>'; return; }
  // Nomes dos clientes em lote (IN) p/ mostrar na lista
  try {
    const ids=[...new Set((_mosState.osAll||[]).map(o=>String(o.id_cliente)).filter(x=>x&&x!=='0'))];
    _mosState.clienteMap={};
    if (ids.length){
      const rc=await ixcGet('cliente',{qtype:'cliente.id',query:ids.join(','),oper:'IN',page:'1',rp:'500',sortname:'cliente.id',sortorder:'asc'});
      (rc&&rc.registros||[]).forEach(c=>{ _mosState.clienteMap[String(c.id)]=c.razao||c.fantasia||('#'+c.id); });
    }
  } catch(e){ _mosState.clienteMap=_mosState.clienteMap||{}; }
  _mosRenderAba(_mosState.aba);
}
function _mosRenderAba(aba){
  _mosState.aba=aba;
  document.querySelectorAll('#minhas-os-view .gestao-tab').forEach(b=>b.classList.toggle('ativa', b.dataset.mostab===aba));
  const cont=document.getElementById('mos-conteudo'); if(!cont) return;
  const alvo = MOS_STATUS[aba]||[];
  const lista = (_mosState.osAll||[]).filter(o => alvo.includes(String(o.status)));
  if (!lista.length){ cont.innerHTML='<div class="empty">Nenhuma OS nesta aba.</div>'; return; }
  const asn=_mosState.assuntos||{};
  cont.innerHTML = lista.map(o=>{
    const assunto = asn[String(o.id_assunto)] || ('Assunto #'+o.id_assunto);
    const endereco = [o.endereco, o.bairro].filter(Boolean).join(' · ');
    const data = fmt(o.data_agenda) || fmt(o.data_abertura) || '';
    const pr = MOS_PRIOR[o.prioridade];
    const prB = pr ? badge(pr[0], pr[1]) : '';
    const stB = badge(MOS_ST_LABEL[o.status]||o.status, MOS_ST_COR[o.status]||'cinza');
    const msg = (o.mensagem||'').trim();
    const msgCut = msg.slice(0,180);
    const contrato = (o.id_contrato_kit && String(o.id_contrato_kit)!=='0') ? String(o.id_contrato_kit) : '';
    const cliNome=(_mosState.clienteMap && _mosState.clienteMap[String(o.id_cliente)]) || (o.id_cliente?('Cliente #'+o.id_cliente):'');
    const readOnly=(aba==='reagendar'); // OS marcada p/ reagendar: vê mas não interage
    return '<div '+(readOnly?'':'data-action="mos-entrar" data-p="'+o.id+'" style="cursor:pointer" ')+'style="background:var(--bg);border:1px solid var(--b);border-radius:8px;padding:10px;margin-bottom:8px'+(readOnly?';opacity:.85':';cursor:pointer')+'"'+(readOnly?'':' title="Abrir OS (carrega o cliente completo)"')+'>'
      +'<div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;flex-wrap:wrap">'
      +'<strong style="font-size:13px;color:var(--tx)">OS #'+o.id+'</strong> '+stB+' '+prB
      +(data?'<span style="margin-left:auto;font-size:11px;color:var(--tx2)">📅 '+data+'</span>':'')+'</div>'
      +(cliNome?'<div style="font-size:13px;color:var(--tx);font-weight:700;margin-bottom:2px">👤 '+cliNome+'</div>':'')
      +'<div style="font-size:12px;color:var(--acc);margin-bottom:3px">🏷 '+assunto+'</div>'
      +(endereco?'<div style="font-size:11px;color:var(--tx2)">📍 '+endereco+(o.complemento?(' — '+o.complemento):'')+'</div>':'')
      +(msgCut?'<div style="font-size:11px;color:var(--tx2);margin-top:4px;white-space:pre-wrap">'+msgCut+(msg.length>180?'…':'')+'</div>':'')
      +'<div class="btns" style="margin-top:6px">'
      +(readOnly
          ? '<button class="btn-sm btn-gray" data-action="mos-detalhe" data-p="'+o.id+'">🔎 Ver (somente leitura)</button><span style="font-size:11px;color:var(--tx2);align-self:center;margin-left:4px">🔒 aguardando reagendamento</span>'
          : '<button class="btn-sm btn-blue" data-action="mos-entrar" data-p="'+o.id+'">📂 Abrir OS (cliente completo)</button><button class="btn-sm btn-gray" data-action="mos-detalhe" data-p="'+o.id+'">🔎 Só a OS</button>')
      +'</div>'
      +'</div>';
  }).join('');
}
async function _mosReg(endpoint, id){
  if(!id || String(id)==='0') return null;
  try{ const r=await ixcGet(endpoint,{qtype:endpoint+'.id',query:String(id),oper:'=',page:'1',rp:'1',sortname:endpoint+'.id',sortorder:'asc'}); return (r&&r.registros&&r.registros[0])||null; }catch(e){ return null; }
}
const MOS_HORARIO={M:'Manhã',T:'Tarde',N:'Noite',Q:'Qualquer'};
const MOS_CT_STATUS={P:['Pré-contrato','amarelo'],A:['Ativo','verde'],I:['Inativo','vermelho'],N:['Negativado','vermelho'],D:['Desistiu','vermelho']};
async function _mosDetalhe(osId){
  const o = _mosState.osById && _mosState.osById[String(osId)];
  const cont=document.getElementById('mos-conteudo'); if(!cont||!o) return;
  cont.innerHTML='<button class="btn-sm btn-gray" data-action="mos-voltar" style="margin-bottom:10px">← Voltar</button><div class="olt-status-msg cinza">Carregando dados da OS...</div>';
  // Resolve nomes completos (cliente, login, contrato, setor) em paralelo
  const [cli, lg, ct, se] = await Promise.all([
    _mosReg('cliente', o.id_cliente),
    _mosReg('radusuarios', o.id_login),
    _mosReg('cliente_contrato', o.id_contrato_kit),
    _mosReg('empresa_setor', o.setor)
  ]);
  const asn=_mosState.assuntos||{};
  const assunto = asn[String(o.id_assunto)] || ('Assunto #'+o.id_assunto);
  const stB = badge(MOS_ST_LABEL[o.status]||o.status, MOS_ST_COR[o.status]||'cinza');
  const pr = MOS_PRIOR[o.prioridade]; const prB = pr?badge(pr[0],pr[1]):'';
  const endereco = [o.endereco,o.bairro,o.complemento].filter(Boolean).join(', ');
  const contrato = (o.id_contrato_kit && String(o.id_contrato_kit)!=='0') ? String(o.id_contrato_kit) : '';
  const latlng = (o.latitude && o.longitude && String(o.latitude)!=='0') ? (o.latitude+','+o.longitude) : '';
  const cliNome = cli ? (cli.razao||cli.fantasia||('#'+o.id_cliente)) : (o.id_cliente?('#'+o.id_cliente):null);
  const lgNome  = lg ? (lg.login||('#'+o.id_login)) : (o.id_login?('#'+o.id_login):null);
  const ctDesc  = ct ? [ct.contrato, (MOS_CT_STATUS[ct.status]?badge(MOS_CT_STATUS[ct.status][0],MOS_CT_STATUS[ct.status][1]):'')].filter(Boolean).join(' ') : (contrato?('#'+contrato):null);
  const seNome  = se ? (se.setor||null) : null;
  let h = '<button class="btn-sm btn-gray" data-action="mos-voltar" style="margin-bottom:10px">← Voltar</button>';
  h += '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px"><strong style="font-size:14px;color:var(--tx)">OS #'+o.id+(o.protocolo?' · '+o.protocolo:'')+'</strong> '+stB+' '+prB+'</div>';
  h += mrow('Assunto', assunto);
  h += mrow('Cliente', cliNome);
  h += mrow('Login',   lgNome);
  h += mrow('Contrato', contrato?('#'+contrato+(ct&&ct.contrato?(' — '+ctDesc):'')) : ctDesc);
  if (seNome) h += mrow('Setor', seNome);
  if (_mosState.funcNome) h += mrow('Colaborador', _mosState.funcNome);
  h += mrow('Prioridade', pr?pr[0]:o.prioridade);
  if (o.melhor_horario_agenda) h += mrow('Melhor horário', MOS_HORARIO[o.melhor_horario_agenda]||o.melhor_horario_agenda);
  h += mrow('Aberta em', fmt(o.data_abertura));
  h += mrow('Agendada',  fmt(o.data_agenda));
  if (fmt(o.data_hora_execucao)) h += mrow('Execução',  fmt(o.data_hora_execucao));
  if (fmt(o.data_fechamento))    h += mrow('Fechada em', fmt(o.data_fechamento));
  if (endereco) h += mrow('Endereço', endereco);
  if (o.mensagem) h += '<div style="margin-top:6px;font-size:12px"><b>Relato:</b><div style="white-space:pre-wrap;color:var(--tx2)">'+o.mensagem+'</div></div>';
  let btns='';
  if (contrato) btns += '<button class="btn-sm btn-blue" data-action="mos-entrar" data-p="'+o.id+'">📂 Entrar na OS (carregar cliente)</button>';
  if (latlng)   btns += '<button class="btn-sm btn-gray" data-action="link" data-p="https://www.google.com/maps?q='+latlng+'">📍 Mapa</button>';
  if (btns) h += '<div class="btns" style="margin-top:8px">'+btns+'</div>';
  h += '<div style="margin-top:10px;padding:8px;border:1px dashed var(--b2);border-radius:8px;font-size:11px;color:var(--tx2)">⚙ Ações (assumir · iniciar deslocamento · executar · finalizar · reagendar) — <b>em breve</b> (fase de escrita, no n8n de teste).</div>';
  h += '<div id="mos-msgs" style="margin-top:10px"><div class="olt-status-msg cinza">Carregando histórico...</div></div>';
  cont.innerHTML = h;
  try {
    const r = await ixcGet('su_oss_chamado_mensagem', { qtype:'su_oss_chamado_mensagem.id_chamado', query:String(o.id), oper:'=', page:'1', rp:'50', sortname:'su_oss_chamado_mensagem.id', sortorder:'desc' });
    const msgs = (r && r.registros) || [];
    const el=document.getElementById('mos-msgs'); if(!el) return;
    if (!msgs.length){ el.innerHTML='<div class="empty">Sem mensagens/interações.</div>'; return; }
    el.innerHTML = '<div style="font-size:12px;font-weight:700;color:var(--tx);margin-bottom:6px">Histórico ('+msgs.length+')</div>'+
      msgs.map(m=>{
        const d=fmt(m.data_final)||fmt(m.data_inicio)||fmt(m.data)||'';
        const st=m.status?(' '+badge(MOS_ST_LABEL[m.status]||m.status, MOS_ST_COR[m.status]||'cinza')):'';
        return '<div style="border-left:2px solid var(--b2);padding:4px 8px;margin-bottom:6px"><div style="font-size:10px;color:var(--tx2)">'+d+st+'</div><div style="font-size:12px;white-space:pre-wrap;color:var(--tx)">'+((m.mensagem||'').trim()||'—')+'</div></div>';
      }).join('');
  } catch(e){ const el=document.getElementById('mos-msgs'); if(el) el.innerHTML='<div class="olt-status-msg amarelo">Erro ao carregar histórico: '+(e.message||'')+'</div>'; }
}
function _mosRenderContexto(o){
  const bar=document.getElementById('os-contexto'); if(!bar) return;
  if(!o){ bar.style.display='none'; bar.innerHTML=''; return; }
  const asn=_mosState.assuntos||{}; const assunto=asn[String(o.id_assunto)]||('Assunto #'+o.id_assunto);
  const stB=badge(MOS_ST_LABEL[o.status]||o.status, MOS_ST_COR[o.status]||'cinza');
  const ag=fmt(o.data_agenda);
  bar.style.display='';
  bar.innerHTML='<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">'
    +'<button class="btn-sm btn-gray" data-action="mos-voltar-lista" title="Voltar à lista de OS">← Minhas OS</button>'
    +'<strong style="font-size:12px;color:var(--acc)">OS #'+o.id+'</strong> '+stB
    +'<span style="font-size:11px;color:var(--tx2)">'+assunto+(ag?(' · 📅 '+ag):'')+'</span>'
    +'<button class="btn-sm btn-blue" data-action="mos-detalhe-modal" data-p="'+o.id+'" style="margin-left:auto" title="Detalhe e ações da OS">📋 OS / Ações</button>'
    +'</div>';
}
async function _mosEntrarOS(osId){
  const o=_mosState.osById && _mosState.osById[String(osId)]; if(!o) return;
  _mosState.osAtiva=o;
  const contrato=(o.id_contrato_kit && String(o.id_contrato_kit)!=='0')?String(o.id_contrato_kit):'';
  if(!contrato){ setState('idle'); toast('OS sem contrato vinculado','err'); return; }
  try { elInput.value=contrato; setState('loading'); await buscarContrato(contrato); }
  catch(e){ setState('error'); if(elErrMsg) elErrMsg.textContent='Falha ao carregar o cliente da OS.'; return; }
  _mosPrependOSCard(o);   // cola o resumo da OS no topo do dossiê
}
function _mosPrependOSCard(o){
  const el=document.getElementById('results'); if(!el) return;
  const old=document.getElementById('os-card-topo'); if(old) old.remove();
  const asn=_mosState.assuntos||{}; const assunto=asn[String(o.id_assunto)]||('Assunto #'+o.id_assunto);
  const stB=badge(MOS_ST_LABEL[o.status]||o.status, MOS_ST_COR[o.status]||'cinza');
  const pr=MOS_PRIOR[o.prioridade]; const prB=pr?badge(pr[0],pr[1]):'';
  const endereco=[o.endereco,o.bairro,o.complemento].filter(Boolean).join(', ');
  const ag=fmt(o.data_agenda); const hor=o.melhor_horario_agenda?(MOS_HORARIO[o.melhor_horario_agenda]||o.melhor_horario_agenda):'';
  const latlng=(o.latitude && o.longitude && String(o.latitude)!=='0')?(o.latitude+','+o.longitude):'';
  let body=mrow('Assunto',assunto)+mrow('Status',MOS_ST_LABEL[o.status]||o.status);
  if(ag) body+=mrow('Agendada',ag);
  if(hor) body+=mrow('Melhor horário',hor);
  if(endereco) body+=mrow('Endereço',endereco);
  if(o.mensagem) body+='<div style="margin-top:4px;font-size:12px"><b>Relato:</b> <span style="color:var(--tx2);white-space:pre-wrap">'+o.mensagem+'</span></div>';
  let topBtns='';
  if(latlng) topBtns+='<button class="btn-sm btn-gray" data-action="link" data-p="https://www.google.com/maps?q='+latlng+'">📍 Mapa</button>';
  topBtns+='<button class="btn-sm btn-gray" data-action="mos-voltar-lista">← Minhas OS</button>';
  body+='<div class="btns" style="margin-top:8px">'+topBtns+'</div>';
  // Deslocamento = botão rápido (AG). Do Executar pra frente = fluxo contínuo (modal).
  var st=String(o.status||'');
  var acao='';
  if (['A','AN','EN','AS','AG'].indexOf(st)>=0) acao='<button class="btn-sm btn-blue" data-action="os-deslocamento" data-p="'+o.id+'">🚚 Iniciar deslocamento</button>';
  else if (st==='DS') acao='<button class="btn-sm btn-green" data-action="os-atender" data-p="'+o.id+'">▶ Executar (cheguei)</button>';
  else if (st==='EX') acao='<button class="btn-sm btn-blue" data-action="os-atender" data-p="'+o.id+'">▶ Continuar atendimento</button>';
  var reag=(['F','RAG'].indexOf(st)<0)?'<button class="btn-sm btn-yellow" data-action="os-reagendar" data-p="'+o.id+'">🕐 P/ agendamento</button>':'';
  var inner = (st==='F') ? '<span style="font-size:12px;color:var(--g)">✅ OS finalizada</span>'
            : (st==='RAG') ? '<span style="font-size:12px;color:var(--tx2)">🔒 aguardando reagendamento</span>'
            : (acao+reag);
  body+='<div style="margin-top:8px"><div style="font-size:11px;color:var(--tx2);margin-bottom:4px">Status: '+(MOS_ST_LABEL[st]||st)+'</div>'
    +'<div class="btns">'+inner+'</div></div>';
  const html='<div id="os-card-topo" style="background:var(--bg2);border:1px solid var(--y3);border-radius:10px;padding:12px;margin-bottom:10px">'
    +'<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px"><strong style="font-family:var(--font-head);color:var(--acc);font-size:14px">🧰 OS #'+o.id+(o.protocolo?' · '+o.protocolo:'')+'</strong> '+stB+' '+prB+'</div>'
    +body+'</div>';
  const wrap=document.createElement('div'); wrap.innerHTML=html;
  el.insertBefore(wrap.firstElementChild, el.firstChild);
}
// ESCRITA de OS (fase teste) — registrar mensagem. Vai pro n8n de TESTE, travado na OS de teste.
async function _osRegistrarMensagem(idChamado){
  const o = _mosState.osById && _mosState.osById[String(idChamado)];
  const status = (o && o.status) || 'AG';                 // mantém o status atual da OS
  const msg = prompt('Mensagem para registrar na OS #'+idChamado+':');
  if (!msg || !msg.trim()) return;
  try {
    const r = await fetch(WEBHOOK_OS_ACAO, { method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ acao:'mensagem', id_chamado:String(idChamado), mensagem:msg.trim(), id_tecnico:(_mosState.funcId||''),
        id_evento:'17', status:status, tipo_cobranca:'NENHUM' }) }).then(x=>x.json());  // 17 = REGISTRO DE INFORMAÇÃO
    const ok = r && r.ok && r.resposta && (r.resposta.type==='success' || r.resposta.id);
    if (ok) toast('Mensagem registrada na OS ✓','ok');
    else toast('Falha: '+((r&&r.erro)||(r&&r.resposta&&r.resposta.message)||'erro'),'err');
  } catch(e){ toast('Erro ao registrar: '+(e.message||''),'err'); }
}
// Marcar p/ agendamento = OS vai pra RAG (O&M reagenda). mensagem status=RAG + evento 10 (REAGENDAR).
async function _osReagendar(idChamado){
  if (!confirm('Marcar a OS #'+idChamado+' para AGENDAMENTO?\n\nEla sai da sua lista e vai pra fila do O&M reagendar. Você só recebe de volta quando for reagendada.')) return;
  const motivo = prompt('Motivo (opcional):') || '';
  const msg = motivo.trim() || 'Marcada para agendamento pelo técnico.';
  try {
    const r = await fetch(WEBHOOK_OS_ACAO, { method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ acao:'reagendar', id_chamado:String(idChamado), mensagem:msg, id_tecnico:(_mosState.funcId||'') }) }).then(x=>x.json());
    const ok = r && r.ok && r.resposta && (r.resposta.type==='success' || r.resposta.id);
    if (ok){ toast('OS marcada para agendamento ✓','ok'); _mosState.osAll=null; setTimeout(abrirMinhasOS, 700); }
    else toast('Falha: '+((r&&r.erro)||(r&&r.resposta&&r.resposta.message)||'erro'),'err');
  } catch(e){ toast('Erro: '+(e.message||''),'err'); }
}
async function _osAcaoSimples(idChamado, acao, mensagem, okMsg){
  try {
    const r = await fetch(WEBHOOK_OS_ACAO, { method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ acao, id_chamado:String(idChamado), mensagem, id_tecnico:(_mosState.funcId||'') }) }).then(x=>x.json());
    const ok = r && r.ok && r.resposta && (r.resposta.type==='success' || r.resposta.id);
    if (ok){ toast(okMsg,'ok'); _mosState.osAll=null; setTimeout(abrirMinhasOS, 700); }
    else toast('Falha: '+((r&&r.erro)||(r&&r.resposta&&r.resposta.message)||'erro'),'err');
  } catch(e){ toast('Erro: '+(e.message||''),'err'); }
}
async function _osDeslocamento(idChamado){
  if(!confirm('Iniciar DESLOCAMENTO para a OS #'+idChamado+'?')) return;
  _osAcaoSimples(idChamado, 'deslocamento', 'Em deslocamento para o atendimento.', 'Deslocamento iniciado ✓');
}
async function _osExecutar(idChamado){
  if(!confirm('Iniciar EXECUÇÃO da OS #'+idChamado+'?')) return;
  const obs = (prompt('Observação (opcional):')||'').trim();
  _osAcaoSimples(idChamado, 'executar', obs || 'Em execução.', 'OS em execução ✓');
}
// Dados coletados no encerramento (persistem entre as telas)
let _encDados = {};
// ── Diagnóstico POR ASSUNTO (regra do IXC) ──
// O assunto da OS define o setor (su_oss_assunto.setor_su_oss_chamado); os diagnósticos
// mostrados são SÓ os de su_diagnostico com esse id_setor. O assunto também diz se o
// diagnóstico é obrigatório para finalizar (diagnostico_obrigatorio_finalizacao_os).
let _encDiag = null;            // su_diagnostico do assunto (já filtrado por setor)
let _encDiagSetor = null;       // setor_su_oss_chamado usado
let _encDiagObrig = false;      // diagnóstico obrigatório p/ fechar?
let _encDiagPromise = null;
let _encResp = null;            // resposta padrão do assunto (su_oss_respostas) {id,titulo,texto}
async function _encCarregarDiag(os){
  _encDiag=null; _encDiagSetor=null; _encDiagObrig=false; _encResp=null;
  _encDiagPromise = (async ()=>{
    try {
      let setorDiag = (os && os.setor) || null;
      const idAssunto = os && os.id_assunto;
      if (idAssunto){
        const ra = await fetch(WEBHOOK_OS_ACAO, { method:'POST', headers:{'Content-Type':'application/json'},
          body: JSON.stringify({ acao:'listar', endpoint:'su_oss_assunto', params:{ qtype:'su_oss_assunto.id', query:String(idAssunto), oper:'=', rp:'1', page:'1' } }) }).then(x=>x.json());
        const a = ra && Array.isArray(ra.registros) ? ra.registros[0] : null;
        if (a){
          if (a.setor_su_oss_chamado && String(a.setor_su_oss_chamado)!=='0') setorDiag = a.setor_su_oss_chamado;
          _encDiagObrig = String(a.diagnostico_obrigatorio_finalizacao_os||'N')==='S';
          // Resposta padrão do assunto (finalização tem prioridade sobre a geral)
          const idResp = (a.id_resposta_padrao_finalizacao && a.id_resposta_padrao_finalizacao!=='0') ? a.id_resposta_padrao_finalizacao
                        : ((a.id_resposta_padrao && a.id_resposta_padrao!=='0') ? a.id_resposta_padrao : null);
          if (idResp){
            try {
              const rr = await fetch(WEBHOOK_OS_ACAO, { method:'POST', headers:{'Content-Type':'application/json'},
                body: JSON.stringify({ acao:'listar', endpoint:'su_oss_respostas', params:{ qtype:'su_oss_respostas.id', query:String(idResp), oper:'=', rp:'1', page:'1' } }) }).then(x=>x.json());
              const rp = rr && Array.isArray(rr.registros) ? rr.registros[0] : null;
              if (rp && String(rp.ativo||'S')==='S') _encResp = { id:String(rp.id), titulo:String(rp.titulo||''), texto:String(rp.resposta||'') };
            } catch(_){}
          }
        }
      }
      _encDiagSetor = setorDiag;
      const params = setorDiag
        ? { qtype:'su_diagnostico.id_setor', query:String(setorDiag), oper:'=', rp:'1000', page:'1', sortname:'su_diagnostico.descricao', sortorder:'asc' }
        : { qtype:'su_diagnostico.ativo',    query:'S',             oper:'=', rp:'1000', page:'1', sortname:'su_diagnostico.descricao', sortorder:'asc' };
      const r = await fetch(WEBHOOK_OS_ACAO, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ acao:'listar', endpoint:'su_diagnostico', params }) }).then(x=>x.json());
      const arr = (r && Array.isArray(r.registros)) ? r.registros : [];
      _encDiag = arr.filter(d=>String(d.ativo||'S')==='S');
    } catch(e){ _encDiag = []; }
    // Pré-preenche o relato assim que soubermos a resposta padrão (se o técnico ainda não digitou)
    if (_encDados && !(_encDados.relato||'').trim()){ try{ _encDados.relato=_encRelatoPadrao(); }catch(_){} }
    return _encDiag;
  })();
  return _encDiagPromise;
}
function _encDiagWire(ov){
  const inp=ov.querySelector('#enc-diag-busca'), lista=ov.querySelector('#enc-diag-lista');
  if(!inp||!lista) return;
  const pinta=(term)=>{
    term=(term||'').trim().toUpperCase();
    if(!_encDiag){ lista.innerHTML='<div class="olt-status-msg cinza">Carregando diagnósticos do assunto...</div>'; return; }
    let arr=_encDiag;
    if(term) arr=arr.filter(d=>String(d.descricao||'').toUpperCase().indexOf(term)>=0);
    const tot=arr.length; arr=arr.slice(0,120);
    if(!arr.length){ lista.innerHTML='<div class="empty">Nenhum diagnóstico'+(term?' para "'+term+'"':' cadastrado para este assunto')+'.</div>'; return; }
    lista.innerHTML=arr.map(d=>{
      const sel=String(_encDados.id_su_diagnostico||'')===String(d.id);
      return '<div data-diag="'+d.id+'" data-desc="'+String(d.descricao||'').replace(/"/g,'&quot;')+'" style="padding:6px 8px;border-radius:6px;cursor:pointer;font-size:12px;margin-bottom:3px;border:1px solid '+(sel?'var(--acc)':'var(--b)')+';background:'+(sel?'rgba(0,180,255,.12)':'var(--bg)')+';color:var(--tx)">'+(sel?'✓ ':'')+d.descricao+'</div>';
    }).join('')+(tot>120?'<div style="font-size:10px;color:var(--tx2);margin-top:4px">+'+(tot-120)+' — refine a busca</div>':'');
  };
  inp.oninput=()=>pinta(inp.value);
  lista.onclick=(e)=>{ const row=e.target.closest('[data-diag]'); if(!row) return; _encDados.id_su_diagnostico=row.getAttribute('data-diag'); _encDados.diag_desc=row.getAttribute('data-desc'); pinta(inp.value); };
  pinta(''); if(!_encDiag && _encDiagPromise) _encDiagPromise.then(()=>pinta(inp.value));
}
// ── Autorizar ONU (fluxo IXC): listar OLTs/perfis/ONUs não autorizadas, casar e autorizar ──
let _onuOlts=null, _onuPerfis=null;
async function _encOnuRefs(){
  if(_onuOlts && _onuPerfis) return;
  try{
    const [ro,rp]=await Promise.all([
      fetch(WEBHOOK_OS_ACAO,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'listar',endpoint:'radpop_radio',params:{qtype:'radpop_radio.id',query:'0',oper:'>',rp:'2000',page:'1',sortname:'radpop_radio.descricao',sortorder:'asc'}})}).then(x=>x.json()),
      fetch(WEBHOOK_OS_ACAO,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'listar',endpoint:'radpop_radio_cliente_fibra_perfil',params:{qtype:'radpop_radio_cliente_fibra_perfil.id',query:'0',oper:'>',rp:'200',page:'1',sortname:'radpop_radio_cliente_fibra_perfil.nome',sortorder:'asc'}})}).then(x=>x.json())
    ]);
    _onuOlts=(ro&&Array.isArray(ro.registros))?ro.registros:[];
    _onuPerfis=(rp&&Array.isArray(rp.registros))?rp.registros:[];
  }catch(e){ _onuOlts=_onuOlts||[]; _onuPerfis=_onuPerfis||[]; }
}
function _onuDecodeBlob(b64){ try{ const s=atob(b64); const t=[...s.matchAll(/s:\d+:"([^"]*)"/g)].map(m=>m[1]); const kv={}; for(let i=0;i<t.length-1;i+=2)kv[t[i]]=t[i+1]; return kv; }catch(e){ return {}; } }
// Perfil é pelo MODELO da ONU (não por plano). Bridge opcional (padrão router).
function _onuMatchPerfil(modelo, bridge){
  const ps=_onuPerfis||[]; const m=String(modelo||'').toUpperCase();
  if(bridge){ const b=ps.find(p=>/BRIDGE/.test((p.nome||'').toUpperCase())&&!/521/.test((p.nome||'').toUpperCase())); if(b) return b.id; }
  const key = /121/.test(m)?'121': /120/.test(m)?'120': /(XX530|530)/.test(m)?'530': /(AX3000|3000)/.test(m)?'3000': /(HUAWEI|HG8|EG8)/.test(m)?'HUAWEI': /(ZTE|F6600)/.test(m)?'ZTE': null;
  if(key){ const p=ps.find(x=>new RegExp(key).test((x.nome||'').toUpperCase())); if(p) return p.id; }
  return '';
}
// Coords do cliente p/ caixas próximas: GPS primeiro, senão as coords do OZmap (coords_cliente [lng,lat]).
let _onuCli=null, _onuCaixasCache=null, _onuCaixaSel=null;
async function _encOnuClienteCoord(){
  if(_onuCli) return _onuCli;
  try{ const pos=await new Promise((res,rej)=>navigator.geolocation.getCurrentPosition(res,rej,{timeout:6000,maximumAge:60000,enableHighAccuracy:true})); _onuCli={lat:pos.coords.latitude,lng:pos.coords.longitude,src:'GPS'}; return _onuCli; }catch(e){}
  try{ const oz=((dadosAtual&&dadosAtual._ozmap)||{})[_encDados.id_login]; const cc=oz&&oz.coords_cliente; if(Array.isArray(cc)&&cc.length===2&&cc[1]){ _onuCli={lat:+cc[1],lng:+cc[0],src:'cadastro'}; return _onuCli; } }catch(e){}
  _onuCli={lat:null,lng:null,src:null}; return _onuCli;
}
async function _encOnuCaixas(ov, idOlt){
  const lista=ov.querySelector('#onu-caixa-lista'), busca=ov.querySelector('#onu-caixa-busca'), selDiv=ov.querySelector('#onu-caixa-sel');
  if(!lista) return;
  lista.innerHTML='<div style="font-size:11px;color:var(--tx2)">Carregando caixas da OLT...</div>';
  if(!_onuCaixasCache || _onuCaixasCache._olt!==String(idOlt)){
    try{ const r=await fetch(WEBHOOK_OS_ACAO,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'caixas_olt',id_transmissor:String(idOlt)})}).then(x=>x.json()); _onuCaixasCache=(r&&r.caixas)||[]; }catch(e){ _onuCaixasCache=[]; }
    _onuCaixasCache._olt=String(idOlt);
  }
  const cli=await _encOnuClienteCoord();
  const withDist=(arr)=>arr.map(c=>Object.assign({},c,{dist:(cli.lat!=null&&c.lat!=null)?_ozDist(cli.lat,cli.lng,c.lat,c.lng):null}));
  const pinta=(term)=>{
    term=(term||'').trim().toUpperCase();
    let arr;
    if(term) arr=withDist(_onuCaixasCache).filter(c=>String(c.nome||'').toUpperCase().indexOf(term)>=0).sort((a,b)=>(a.dist==null?9e9:a.dist)-(b.dist==null?9e9:b.dist));
    else if(cli.lat!=null) arr=withDist(_onuCaixasCache).filter(c=>c.dist!=null&&c.dist<=500).sort((a,b)=>a.dist-b.dist);
    else arr=withDist(_onuCaixasCache);
    const hdr=cli.lat!=null?'<div style="font-size:10px;color:var(--g);margin-bottom:2px">📍 ≤500m ('+cli.src+')'+(term?' + busca':'')+'</div>':'<div style="font-size:10px;color:var(--y);margin-bottom:2px">Sem localização — busque a caixa pelo nome</div>';
    arr=arr.slice(0,40);
    if(!arr.length){ lista.innerHTML=hdr+'<div class="empty" style="font-size:11px">Nenhuma caixa'+(cli.lat!=null&&!term?' ≤500m. Busque pelo nome.':'.')+'</div>'; return; }
    lista.innerHTML=hdr+arr.map(c=>{ const s=_onuCaixaSel&&String(_onuCaixaSel.id)===String(c.id); return '<div data-caixa="'+c.id+'" data-proj="'+(c.id_projeto||'')+'" data-nome="'+String(c.nome||'').replace(/"/g,'&quot;')+'" style="padding:5px 8px;border:1px solid '+(s?'var(--acc)':'var(--b)')+';border-radius:6px;margin-bottom:3px;cursor:pointer;font-size:12px;color:var(--tx)">'+(c.dist!=null?('<b>'+Math.round(c.dist)+'m</b> · '):'')+String(c.nome||'').replace(/</g,'')+'</div>'; }).join('');
  };
  if(busca) busca.oninput=function(){ pinta(this.value); };
  lista.onclick=(e)=>{ const row=e.target.closest('[data-caixa]'); if(!row) return; _onuCaixaSel={id:row.getAttribute('data-caixa'),proj:row.getAttribute('data-proj'),nome:row.getAttribute('data-nome')};
    [...lista.querySelectorAll('[data-caixa]')].forEach(x=>x.style.borderColor='var(--b)'); row.style.borderColor='var(--acc)';
    if(selDiv){ selDiv.style.color='var(--tx2)'; selDiv.innerHTML='✓ '+_onuCaixaSel.nome+' — carregando portas...'; }
    const pSel=ov.querySelector('#onu-porta'); if(pSel) pSel.innerHTML='<option value="">...</option>';
    fetch(WEBHOOK_OS_ACAO,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'caixa_portas',id_caixa_ftth:_onuCaixaSel.id})}).then(x=>x.json()).then(r=>{
      const lv=(r&&r.livres)||[];
      if(pSel) pSel.innerHTML='<option value="">porta</option>'+lv.map(p=>'<option value="'+p+'">porta '+p+'</option>').join('');
      if(selDiv){ selDiv.style.color=lv.length?'var(--g)':'var(--r)'; selDiv.innerHTML='✓ '+_onuCaixaSel.nome+' · '+(lv.length?(lv.length+' porta(s) livre(s)'):'SEM porta livre'); }
    }).catch(()=>{ if(pSel) pSel.innerHTML='<option value="">porta</option>'; if(selDiv) selDiv.innerHTML='✓ '+_onuCaixaSel.nome+' (erro ao ler portas)'; }); };
  pinta('');
}
function _encOnuWire(ov){
  if(_encDados._onu_ok) return;
  _onuCaixaSel=null; _onuCli=null;
  const q=id=>ov.querySelector('#'+id);
  const selOlt=q('onu-olt'), lista=q('onu-lista'), pbox=q('onu-perfil-box'), selPer=q('onu-perfil'), chkBr=q('onu-bridge');
  let sel=null;
  _encOnuRefs().then(()=>{
    if(selOlt){
      selOlt.innerHTML='<option value="">— selecione a OLT —</option>'+(_onuOlts||[]).map(o=>'<option value="'+o.id+'">'+String(o.descricao||('#'+o.id)).replace(/</g,'')+'</option>').join('');
      try{ const oc=((dadosAtual&&dadosAtual._olt_cloud)||{})[_encDados.id_login]; const nm=oc&&oc.olt; if(nm){ const tok=String(nm).toUpperCase().split(/\s+/)[0]; const mt=(_onuOlts||[]).find(o=>String(o.descricao||'').toUpperCase().indexOf(tok)>=0); if(mt) selOlt.value=mt.id; } }catch(_){}
    }
    if(selPer) selPer.innerHTML=(_onuPerfis||[]).map(p=>'<option value="'+p.id+'">'+String(p.nome||('#'+p.id)).replace(/</g,'')+'</option>').join('');
  });
  const setPerfilAuto=()=>{ if(!sel||!selPer) return; const id=_onuMatchPerfil(sel.modelo, chkBr&&chkBr.checked); if(id) selPer.value=id; };
  if(chkBr) chkBr.onchange=setPerfilAuto;
  const btnBuscar=ov.querySelector('[data-onu="buscar"]');
  if(btnBuscar) btnBuscar.onclick=async function(){
    const idOlt=selOlt&&selOlt.value; if(!idOlt){ toast('Selecione a OLT','err'); return; }
    const slot=(q('onu-slot').value||'').trim(), pon=(q('onu-pon').value||'').trim();
    this.disabled=true; const orig=this.textContent; this.textContent='⏳'; lista.innerHTML='<div style="font-size:11px;color:var(--tx2)">Procurando...</div>';
    try{
      const r=await fetch(WEBHOOK_OS_ACAO,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'listar',endpoint:'fh_onu_nao_autorizadas',params:{grid_param:'[{"TB":"id_olt","P":"'+idOlt+'"}]'}})}).then(x=>x.json());
      const reg=r&&r.registros; const rows=(reg&&reg.rows)?reg.rows:[];
      let items=rows.map(row=>{ const kv=_onuDecodeBlob(row.id); return {getId:row.id, mac:kv.MAC||'', slot:kv.SLOT||'', pon:kv.PON||'', ponid:kv.PONID||'', modelo:kv.MODELO||kv.EQID||''}; });
      if(slot) items=items.filter(it=>String(it.slot)===slot);
      if(pon) items=items.filter(it=>String(it.pon)===pon);
      if(!items.length){ lista.innerHTML='<div style="font-size:11px;color:var(--y)">Nenhuma ONU não autorizada'+((slot||pon)?(' em '+slot+'/'+pon):'')+' nessa OLT.</div>'; pbox.style.display='none'; }
      else { lista.innerHTML=items.map((it,i)=>'<div data-onusel="'+i+'" style="padding:6px 8px;border:1px solid var(--b);border-radius:6px;margin-bottom:4px;cursor:pointer;font-size:12px;color:var(--tx)"><b>'+it.mac+'</b> · '+it.modelo+' · slot/pon '+it.slot+'/'+it.pon+'</div>').join(''); lista._items=items; }
    }catch(e){ lista.innerHTML='<div style="color:var(--r);font-size:11px">Erro ao procurar.</div>'; }
    this.disabled=false; this.textContent=orig;
  };
  if(lista) lista.onclick=(e)=>{ const row=e.target.closest('[data-onusel]'); if(!row||!lista._items) return; sel=lista._items[+row.getAttribute('data-onusel')]; _encDados._onu_sel=sel;
    [...lista.querySelectorAll('[data-onusel]')].forEach(x=>x.style.borderColor='var(--b)'); row.style.borderColor='var(--acc)';
    if(pbox) pbox.style.display='block'; setPerfilAuto(); _encOnuCaixas(ov, selOlt&&selOlt.value);
  };
  const btnAut=ov.querySelector('[data-onu="autorizar"]');
  if(btnAut) btnAut.onclick=async function(){
    if(!sel){ toast('Selecione a ONU','err'); return; }
    const porta=((ov.querySelector('#onu-porta')||{}).value||'').trim();
    if(!_onuCaixaSel){ toast('Selecione a caixa (CTO)','err'); return; }
    if(!porta){ toast('Informe a porta da caixa','err'); return; }
    const _warnSenha=!_encDados.login_tem_senha?'\n\n⚠ ATENÇÃO: login SEM senha PPPoE — o cliente não vai autenticar até preencher a senha no IXC.':'';
    if(!confirm('AUTORIZAR a ONU '+sel.mac+' ('+sel.modelo+', slot/pon '+sel.slot+'/'+sel.pon+')\nCaixa: '+_onuCaixaSel.nome+' porta '+porta+'?\n\n⚠ Isto GRAVA na OLT REAL.'+_warnSenha)) return;
    this.disabled=true; this.textContent='⏳ Autorizando...';
    try{
      const r=await fetch(WEBHOOK_OS_ACAO,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ acao:'onu_autorizar',
        id_chamado:_encDados.id_chamado, get_id:sel.getId, id_transmissor:(selOlt&&selOlt.value)||'', id_perfil:(selPer&&selPer.value)||'',
        id_login:_encDados.id_login, id_contrato:(dadosAtual&&dadosAtual.contrato&&(dadosAtual.contrato.id||dadosAtual.contrato.numero))||'',
        id_caixa_ftth:_onuCaixaSel.id, porta_ftth:porta, id_projeto:_onuCaixaSel.proj||'',
        onu_tipo:sel.modelo, mac:sel.mac, slotno:sel.slot, ponno:sel.pon, nome:_encDados.login_pppoe, bridge:(chkBr&&chkBr.checked)?'1':'0' })}).then(x=>x.json());
      if(r&&r.ok){ _encDados._onu_ok=true; _encDados._onu_mac=sel.mac; toast('ONU autorizada ✓','ok'); this.textContent='✓ Autorizada'; if(pbox) pbox.innerHTML='<div style="color:var(--g);font-size:12px">✓ ONU '+sel.mac+' autorizada (fibra #'+(r.id_cliente_fibra||'?')+').</div>'; }
      else { this.disabled=false; this.textContent='📡 Autorizar ONU na OLT'; toast('Falha: '+((r&&(r.erro||(r.gravar&&r.gravar.message)))||'erro'),'err'); }
    }catch(e){ this.disabled=false; this.textContent='📡 Autorizar ONU na OLT'; toast('Erro ao autorizar','err'); }
  };
}
// ── Configurar Dispositivo (ACS/TR-069): acha o aparelho do cliente e envia WiFi ──
let _cfgDev=null;
// Handler compartilhado do "Gravar na ONU" (envia o script de config/PPPoE via IXC — _24700).
// Funciona mesmo sem aparelho no ACS: a config fica pendente e aplica quando o aparelho conectar.
function _encGravarOnu(ov){
  return async function(){
    this.disabled=true; this.textContent='⏳ Gravando na ONU...'; const m=ov.querySelector('#cfg-onu-msg');
    try{ const rr=await fetch(WEBHOOK_OS_ACAO,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'onu_gravar',id_login:_encDados.id_login})}).then(x=>x.json());
      if(rr&&rr.ok){ toast('Config enviada à ONU ✓','ok'); this.textContent='✓ Gravado na ONU'; if(m){m.style.color='var(--g)';m.textContent='✓ '+(typeof rr.resumo==='string'?rr.resumo.slice(0,180):'ok');} }
      else { this.disabled=false; this.textContent='📡 Gravar na ONU (enviar PPPoE/config)'; if(m){m.style.color='var(--r)';m.textContent='Falha: '+((rr&&(rr.erro||(typeof rr.resumo==='string'?rr.resumo:'')))||'erro');} }
    }catch(e){ this.disabled=false; this.textContent='📡 Gravar na ONU (enviar PPPoE/config)'; toast('Erro ao gravar na ONU','err'); }
  };
}
// Card "Configurar no roteador (manual)": enquanto o PPPoE não é automático, entrega
// login + senha + VLAN prontos (com copiar) pro técnico digitar no WAN do equipamento.
function _encManualCard(ov){
  const host=ov.querySelector('#cfg-manual'); if(!host) return;
  const lg=(dadosAtual&&dadosAtual.logins&&dadosAtual.logins[_encDados.login_idx])||{};
  const login=String(_encDados.login_pppoe||lg.login||'');
  const senha=String(lg.senha||lg.password||'');
  const esc=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
  const bs='padding:4px 7px;border:1px solid var(--b2);border-radius:5px;background:var(--bg);color:var(--tx);cursor:pointer;font-size:12px;flex:0 0 auto';
  const draw=(vlan)=>{
    const row=(lbl,val,id,hid)=>'<div style="display:flex;align-items:center;gap:6px;margin-top:5px">'
      +'<span style="width:88px;color:var(--tx2);font-size:11px">'+lbl+'</span>'
      +'<code id="'+id+'" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:var(--bg);border:1px solid var(--b2);border-radius:5px;padding:4px 6px;color:var(--tx);font-size:12px">'+(hid?'••••••••':(esc(val)||'—'))+'</code>'
      +(hid?'<button data-eye="'+id+'" style="'+bs+'">👁</button>':'')
      +'<button data-cp="'+esc(val)+'" style="'+bs+'">📋</button></div>';
    host.innerHTML='<div style="border:1px solid var(--y);background:rgba(234,179,8,.08);border-radius:8px;padding:10px;margin-bottom:10px">'
      +'<div style="font-size:12px;color:var(--tx);font-weight:600">📋 Configurar no roteador (manual)</div>'
      +'<div style="font-size:10px;color:var(--tx2);margin:2px 0">Digite no WAN/PPPoE do equipamento.</div>'
      +row('PPPoE login', login, 'encman-login', false)
      +row('PPPoE senha', senha, 'encman-senha', true)
      +row('VLAN (WAN)', vlan, 'encman-vlan', false)
      +'</div>';
    host.querySelectorAll('[data-cp]').forEach(b=>b.onclick=async()=>{ try{ await navigator.clipboard.writeText(b.getAttribute('data-cp')||''); toast('Copiado ✓','ok'); }catch(_){ toast('Erro ao copiar','err'); } });
    const eye=host.querySelector('[data-eye]'); if(eye) eye.onclick=()=>{ const c=host.querySelector('#encman-senha'); if(!c)return; c._sh=!c._sh; c.textContent=c._sh?(senha||'—'):'••••••••'; };
  };
  draw('…');
  fetch(WEBHOOK_OS_ACAO,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'listar',endpoint:'radpop_radio_cliente_fibra',params:{qtype:'radpop_radio_cliente_fibra.id_login',query:_encDados.id_login,oper:'=',rp:'1',page:'1',sortname:'radpop_radio_cliente_fibra.id',sortorder:'desc'}})}).then(x=>x.json()).then(r=>{ const reg=(r&&r.registros&&r.registros[0])||{}; draw(String(reg.vlan||'')); }).catch(()=>draw(''));
}
function _encCfgWire(ov){
  _cfgDev=null;
  _encManualCard(ov);
  const box=ov.querySelector('#cfg-dev'); if(!box) return;
  box.innerHTML='<div class="olt-status-msg cinza">Buscando aparelho do cliente no ACS...</div>';
  fetch(WEBHOOK_OS_ACAO,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'acs_dispositivo',id_login:_encDados.id_login})}).then(x=>x.json()).then(r=>{
    const d=(r&&r.dispositivos&&r.dispositivos[0])||null;
    if(!d){
      box.innerHTML='<div style="font-size:12px;color:var(--y);line-height:1.45">⚠ Aparelho ainda <b>não aparece no ACS</b> para este login.<br><span style="color:var(--tx2)">Se for ONU <b>bridge/Intelbras</b>, é normal (configuração local). Se for <b>TP-Link/roteador TR-069</b>, ele ainda não informou o ACS — confira se está ligado e online, e atualize. Pode já mandar a config abaixo: ela fica pendente e aplica quando o aparelho conectar.</span></div>'
        +'<button class="btn-sm btn-blue" id="cfg-gravaronu" style="margin-top:8px;width:100%">📡 Gravar na ONU (enviar PPPoE/config)</button>'
        +'<div id="cfg-onu-msg" style="font-size:11px;margin-top:3px;color:var(--tx2);word-break:break-word"></div>'
        +'<button class="btn-sm btn-gray" id="cfg-refresh" style="margin-top:6px;width:100%">🔄 Atualizar status</button>';
      const bg=ov.querySelector('#cfg-gravaronu'); if(bg) bg.onclick=_encGravarOnu(ov);
      const rf0=ov.querySelector('#cfg-refresh'); if(rf0) rf0.onclick=()=>_encCfgWire(ov);
      return;
    }
    _cfgDev=d;
    const wf=r.wifi||{};
    const esc=s=>String(s==null?'':s).replace(/"/g,'&quot;');
    const on=String(d.status||'').toLowerCase()==='online';
    const inp=(id,ph,v)=>'<input id="'+id+'" placeholder="'+ph+'" value="'+esc(v)+'" style="flex:1;min-width:0;padding:6px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx)">';
    box.innerHTML='<div style="border:1px solid var(--b2);border-radius:8px;padding:10px;font-size:12px;color:var(--tx)">'
      +'<div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:4px"><strong>'+String((d.manufacturer||'')+' '+(d.model||'')).replace(/</g,'')+'</strong>'+(on?'<span style="color:var(--g)">● online</span>':'<span style="color:var(--r)">● '+String(d.status||'offline').replace(/</g,'')+'</span>')+'</div>'
      +'<div style="color:var(--tx2)">Serial '+(d.serial||'-')+' · IP '+(d.ipv4||'-')+' · internet '+(d.internet==='A'?'OK':(d.internet||'-'))+'</div>'
      +'<div style="color:var(--tx2);font-size:10px">último inform: '+(d.last_inform||'-')+'</div></div>'
      +'<button class="btn-sm btn-blue" id="cfg-gravaronu" style="margin-top:8px;width:100%">📡 Gravar na ONU (enviar PPPoE/config)</button>'
      +'<div id="cfg-onu-msg" style="font-size:11px;margin-top:3px;color:var(--tx2);word-break:break-word"></div>'
      +(on
        ? '<div style="margin-top:8px;font-size:11px;color:var(--tx)">WiFi do cadastro do login — confira e envie ao aparelho:</div>'
          +'<div style="display:flex;gap:6px;margin-top:4px">'+inp('cfg-ssid','SSID 2.4G',wf.ssid)+inp('cfg-senha','Senha 2.4G',wf.senha)+'</div>'
          +'<div style="display:flex;gap:6px;margin-top:4px">'+inp('cfg-ssid5','SSID 5G',wf.ssid5)+inp('cfg-senha5','Senha 5G',wf.senha5)+'</div>'
          +'<button class="btn-sm btn-blue" id="cfg-enviar" style="margin-top:6px;width:100%">📶 Enviar WiFi ao aparelho</button>'
          +'<div id="cfg-msg" style="font-size:11px;margin-top:4px;color:var(--tx2);word-break:break-word"></div>'
        : '<div style="margin-top:8px;font-size:12px;color:var(--y);line-height:1.4">⚠ Aparelho <b>offline</b> no ACS. Autorize a ONU (passo 📡) e aguarde o roteador conectar (1–2 min). O WiFi só sobe com o aparelho online.</div>'
          +'<button class="btn-sm btn-gray" id="cfg-refresh" style="margin-top:6px;width:100%">🔄 Atualizar status</button>');
    const bgrav=ov.querySelector('#cfg-gravaronu');
    if(bgrav) bgrav.onclick=_encGravarOnu(ov);
    if(on){
      const btn=ov.querySelector('#cfg-enviar');
      if(btn) btn.onclick=async function(){
        const ssid=(ov.querySelector('#cfg-ssid').value||'').trim(), senha=(ov.querySelector('#cfg-senha').value||'').trim();
        const ssid5=(ov.querySelector('#cfg-ssid5').value||'').trim(), senha5=(ov.querySelector('#cfg-senha5').value||'').trim();
        if(!ssid&&!senha&&!ssid5&&!senha5){ toast('Nada de WiFi preenchido','err'); return; }
        this.disabled=true; this.textContent='⏳ Enviando...';
        const payload={acao:'acs_wifi',id_login:_encDados.id_login,id_device:_cfgDev.id,
          ssid_router_wifi:ssid, senha_router_wifi:senha, ssid_router_wifi_2:ssid5, senha_router_wifi_2:senha5};
        const m=ov.querySelector('#cfg-msg');
        try{ const r=await fetch(WEBHOOK_OS_ACAO,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}).then(x=>x.json());
          if(r&&r.ok){ toast('WiFi enviado ✓','ok'); this.textContent='✓ Enviado'; if(m){m.style.color='var(--g)';m.textContent='✓ '+(typeof r.resumo==='string'?r.resumo.slice(0,160):'enviado');} }
          else { this.disabled=false; this.textContent='📶 Enviar WiFi ao aparelho'; if(m){m.style.color='var(--r)';m.textContent='Falha: '+((r&&(r.erro||(typeof r.resumo==='string'?r.resumo:'')))||'erro');} }
        }catch(e){ this.disabled=false; this.textContent='📶 Enviar WiFi ao aparelho'; toast('Erro ao enviar','err'); }
      };
    } else {
      const rf=ov.querySelector('#cfg-refresh'); if(rf) rf.onclick=()=>_encCfgWire(ov);
    }
  }).catch(()=>{ box.innerHTML='<div style="color:var(--r);font-size:12px">Erro ao buscar aparelho.</div>'; });
}
// ── Produtos/materiais: lista o almox do técnico e lança na OS (baixa estoque) ──
let _prodAlmox=null, _prodList=null, _prodPromise=null;
async function _encProdCarregar(){
  if(_prodList) return _prodPromise;
  _prodPromise=(async()=>{
    try{
      const r=await fetch(WEBHOOK_OS_ACAO,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'os_produtos',nome_tecnico:(_mosState.funcNome||'')})}).then(x=>x.json());
      if(r&&r.ok){ _prodAlmox={id:String(r.id_almox),nome:r.almox}; _prodList=r.produtos||[]; } else { _prodList=[]; }
    }catch(e){ _prodList=[]; }
  })();
  return _prodPromise;
}
function _encProdWire(ov){
  const inp=ov.querySelector('#prod-busca'), lista=ov.querySelector('#prod-lista'), feitos=ov.querySelector('#prod-feitos');
  if(!lista) return;
  const addFeito=(q,nome)=>{ _encDados._produtos=_encDados._produtos||[]; _encDados._produtos.push({q,nome}); if(feitos) feitos.innerHTML=_encDados._produtos.map(p=>'✓ '+p.q+'x '+p.nome).join('<br>'); };
  const isOnu=(desc)=>/\bON[UT]\b|ONT|ONU/.test(String(desc||'').toUpperCase());
  const pinta=(term)=>{
    if(!_prodList){ lista.innerHTML='<div class="olt-status-msg cinza">Carregando materiais do seu almox...</div>'; return; }
    if(!_prodList.length){ lista.innerHTML='<div class="empty">Nenhum material com saldo no seu almoxarifado'+(_prodAlmox?' ('+_prodAlmox.nome+')':'')+'.</div>'; return; }
    term=(term||'').trim().toUpperCase();
    let arr=_prodList; if(term) arr=arr.filter(p=>String(p.descricao||'').toUpperCase().indexOf(term)>=0);
    const tot=arr.length; arr=arr.slice(0,60);
    lista.innerHTML=arr.map(p=>{
      const onu=isOnu(p.descricao);
      return '<div style="padding:6px 8px;border:1px solid var(--b);border-radius:6px;margin-bottom:4px;font-size:12px;color:var(--tx)">'
        +'<div style="display:flex;justify-content:space-between;gap:8px"><span>'+(onu?'📟 ':'')+String(p.descricao||'').replace(/</g,'')+'</span><span style="color:var(--tx2);white-space:nowrap">saldo '+p.saldo+' · R$'+p.preco+'</span></div>'
        +'<div style="display:flex;gap:6px;margin-top:4px;align-items:center">'
          +'<input type="number" min="0" step="any" value="1" data-q="'+p.id_produto+'" style="width:64px;padding:4px;border:1px solid var(--b2);border-radius:5px;background:var(--bg);color:var(--tx)">'
          +(onu?'<input placeholder="nº patrimônio" data-patr="'+p.id_produto+'" style="flex:1;min-width:0;padding:4px;border:1px solid var(--b2);border-radius:5px;background:var(--bg);color:var(--tx)">':'')
          +'<button class="btn-sm btn-blue" data-lanc="'+p.id_produto+'">Lançar</button>'
        +'</div></div>';
    }).join('')+(tot>60?'<div style="font-size:10px;color:var(--tx2);margin-top:4px">+'+(tot-60)+' — refine a busca</div>':'');
  };
  if(inp) inp.oninput=()=>pinta(inp.value);
  lista.onclick=async(e)=>{
    const b=e.target.closest('[data-lanc]'); if(!b) return;
    const id=b.getAttribute('data-lanc'); const p=(_prodList||[]).find(x=>String(x.id_produto)===String(id)); if(!p) return;
    const q=((ov.querySelector('[data-q="'+id+'"]')||{}).value||'1').trim();
    const patrEl=ov.querySelector('[data-patr="'+id+'"]'); const patr=patrEl?(patrEl.value||'').trim():'';
    if(!(Number(q)>0)){ toast('Quantidade inválida','err'); return; }
    if(isOnu(p.descricao)&&!patr){ toast('Informe o nº de patrimônio da ONU','err'); return; }
    b.disabled=true; const orig=b.textContent; b.textContent='⏳';
    const payload={ acao:'os_mov_produto', id_chamado:_encDados.id_chamado, id_produto:String(id), qtde:String(q),
      id_almox:(_prodAlmox&&_prodAlmox.id)||'', valor_unitario:p.preco, id_unidade:p.id_unidade, id_class_fiscal:p.id_class_fiscal, descricao:p.descricao };
    if(patr){ payload.imobilizado='S'; payload.patrimonio=patr; }
    try{ const r=await fetch(WEBHOOK_OS_ACAO,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}).then(x=>x.json());
      if(r&&r.ok){ toast('Material lançado ✓','ok'); addFeito(q,p.descricao); b.textContent='✓'; }
      else { b.disabled=false; b.textContent=orig; toast('Falha: '+((r&&(r.erro||(r.resposta&&r.resposta.message)))||'erro'),'err'); }
    }catch(e){ b.disabled=false; b.textContent=orig; toast('Erro ao lançar','err'); }
  };
  if(_prodList) pinta(''); else { pinta(''); _encProdCarregar().then(()=>pinta(inp?inp.value:'')); }
}
// ── Anexos: upload (base64) + geração de imagem a partir dos dados que já temos ──
async function _encUploadAnexo(dataUrl, nome, descricao){
  try {
    const b64 = String(dataUrl).replace(/^data:[^;]+;base64,/,''); // IXC quer o base64 CRU
    const r = await fetch(WEBHOOK_OS_ACAO, { method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ acao:'anexo', id_chamado:_encDados.id_chamado, arquivo:b64, nome_arquivo:nome, descricao:descricao||nome }) }).then(x=>x.json());
    return !!(r && r.ok && r.resposta && (r.resposta.type==='success' || r.resposta.id || r.id));
  } catch(e){ return false; }
}
function _encImgTexto(titulo, linhas){
  const W=560, pad=18, lh=24, H=pad*2+34+linhas.length*lh;
  const cv=document.createElement('canvas'); cv.width=W; cv.height=H; const x=cv.getContext('2d');
  x.fillStyle='#0f1420'; x.fillRect(0,0,W,H);
  x.fillStyle='#00c4ff'; x.font='bold 18px sans-serif'; x.fillText(titulo, pad, pad+18);
  x.fillStyle='#e6edf6'; x.font='14px sans-serif';
  linhas.forEach((l,i)=>x.fillText(String(l), pad, pad+44+i*lh));
  x.strokeStyle='#2a3550'; x.strokeRect(1,1,W-2,H-2);
  return cv.toDataURL('image/png');
}
// "Print" do card REAL do PWA (igual à tela) via html2canvas. Fallback = desenho de texto.
// Emoldura qualquer nó (card real clonado OU card montado) com respiro e fundo escuro, e captura.
async function _encSnapWrap(node){
  if (!node || typeof html2canvas!=='function') return null;
  let wrap=null;
  try {
    const pad=22;
    wrap=document.createElement('div');
    wrap.style.cssText='position:fixed;left:-10000px;top:0;padding:'+pad+'px;background:#0f1420;box-sizing:border-box';
    node.style.margin='0';
    wrap.appendChild(node); document.body.appendChild(wrap);
    const cv = await html2canvas(wrap, { backgroundColor:'#0f1420', scale:2, useCORS:true, logging:false });
    return cv.toDataURL('image/png');
  } catch(e){ return null; }
  finally { if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap); }
}
async function _encSnapEl(el){
  if (!el) return null;
  const clone=el.cloneNode(true);
  clone.style.width=(el.offsetWidth||360)+'px'; clone.style.maxWidth='none';
  return await _encSnapWrap(clone);
}
// Card "resumo" montado (título + linhas chave:valor) no visual do PWA.
function _encResumoCard(titulo, rows){
  const esc=s=>String(s==null?'':s).replace(/[<>]/g,'');
  const card=document.createElement('div');
  card.style.cssText='width:430px;background:#141b2a;border:1px solid #243049;border-radius:10px;padding:14px 16px;font-family:system-ui,Segoe UI,sans-serif';
  let h='<div style="color:#00c4ff;font-weight:800;font-size:14px;letter-spacing:.5px;margin-bottom:10px">'+esc(titulo)+'</div>';
  (rows||[]).filter(r=>r&&r[1]!=null&&String(r[1]).trim()!=='').forEach(r=>{
    h+='<div style="display:flex;justify-content:space-between;gap:14px;padding:5px 0;border-bottom:1px solid #1c2740;font-size:13px">'
      +'<span style="color:#8aa0c0;white-space:nowrap">'+esc(r[0])+'</span>'
      +'<span style="color:#e6edf6;font-weight:600;text-align:right">'+esc(r[1])+'</span></div>';
  });
  card.innerHTML=h; return card;
}
// Resumo IXC — dados essenciais pra validação sistêmica (sem senha, por segurança).
async function _encImgIXC(){
  const d=dadosAtual||{}; const cl=d.cliente||{}, c=d.contrato||{};
  const lg=(d.logins||[]).find(l=>String(l.id)===String(_encDados.id_login))||(d.logins||[])[0]||{};
  const co=(d.comodatos||[])[0]||{};
  const rows=[
    ['Cliente', cl.nome],
    ['Contrato', (c.numero||c.id)?('#'+(c.numero||c.id)):null],
    ['Plano', c.plano],
    ['Status', c.status_acesso||c.status],
    ['Login PPPoE', lg.login],
    ['IP', lg.ip],
    ['MAC cliente', lg.mac],
    ['ONU MAC', lg.onu_mac],
    ['Equipamento', co.produto||co.nome_produto||co.nome],
    ['Modelo', co.modelo||co.nome_modelo],
    ['Serial', co.serial||co.numero_serie||co.sn],
    ['MAC comodato', co.mac||co.mac_address],
    ['Caixa FTTH', lg.caixa_ftth],
    ['Porta FTTH', lg.ftth_porta]
  ];
  return await _encSnapWrap(_encResumoCard('Resumo IXC — dados de validação', rows));
}
// Relato pré-preenchido e enriquecido (o técnico valida/complementa).
function _encRelatoPadrao(){
  const d=dadosAtual||{}; const cl=d.cliente||{}, c=d.contrato||{};
  const lg=(d.logins||[]).find(l=>String(l.id)===String(_encDados.id_login))||(d.logins||[])[0]||{};
  const co=(d.comodatos||[])[0]||{};
  const equip=co.produto||co.nome_produto||co.modelo||'';
  const serial=co.serial||co.numero_serie||co.sn||'';
  const mac=co.mac||co.mac_address||'';
  const oc=((d._olt_cloud||{})[_encDados.id_login])||{};
  const oz=((d._ozmap||{})[_encDados.id_login])||{}; const cx=oz.caixa||{};
  const L=['ATENDIMENTO — dados de validação:'];
  if (cl.nome) L.push('• Cliente: '+cl.nome+((c.numero||c.id)?('  (Contrato #'+(c.numero||c.id)+')'):''));
  if (c.plano) L.push('• Plano: '+c.plano);
  if (lg.login) L.push('• Login PPPoE: '+lg.login);
  if (equip||serial||mac) L.push('• Equipamento: '+[equip, serial?('S/N '+serial):'', mac?('MAC '+mac):''].filter(Boolean).join(' · '));
  if (cx.nome||oz.porta!=null) L.push('• CTO/Porta: '+(cx.nome||'-')+' / '+(oz.porta!=null?oz.porta:'-')+(oz.drop_m!=null?('  · Drop '+oz.drop_m+' m'):''));
  if (oc.sinal_onu!=null||oc.olt) L.push('• Sinal ONU: '+(oc.sinal_onu!=null?oc.sinal_onu+' dBm':'-')+'  · OLT '+(oc.olt||'-')+' '+(oc.slot_pon_onu||''));
  // Resposta padrão do assunto (checklist oficial) vem quando o assunto tiver texto
  if (_encResp && _encResp.texto.trim()){
    L.push(''); L.push('— RESPOSTA PADRÃO'+(_encResp.titulo?(': '+_encResp.titulo):'')+' —'); L.push(_encResp.texto.trim());
  } else {
    L.push(''); L.push('Serviço executado: ');
  }
  return L.join('\n');
}
// Preenche o textarea do relato quando o assunto (e sua resposta padrão) terminar de carregar.
function _encRelatoWire(ov){
  const ta=ov.querySelector('#enc-relato'); if(!ta) return;
  if((ta.value||'').trim()) return;
  const fill=()=>{ if((ta.value||'').trim()) return; if(!(_encDados.relato||'').trim()){ try{_encDados.relato=_encRelatoPadrao();}catch(_){}} ta.value=_encDados.relato||''; };
  if(_encDiagPromise && !_encDiag){ const ph=ta.placeholder; ta.placeholder='Carregando modelo do assunto...'; _encDiagPromise.then(()=>{ fill(); ta.placeholder=ph; }); }
  else fill();
}
function _encCardEl(tipo){
  const i = (_encDados && _encDados.login_idx!=null) ? _encDados.login_idx : 0;
  if (tipo==='potencia') return document.querySelector('#body-login-'+i+' .olt-section') || document.querySelector('.olt-section');
  return document.getElementById('ozmap-'+i) || document.querySelector('.ozmap-section');
}
async function _encImgPotencia(){
  const snap = await _encSnapEl(_encCardEl('potencia')); if (snap) return snap;
  const oc=(dadosAtual&&dadosAtual._olt_cloud)||{}; const o=oc[_encDados.id_login]; if(!o) return null;
  return _encImgTexto('Potência da ONU — OLT Cloud', [
    'Login: '+(_encDados.login_pppoe||_encDados.id_login||'-'),
    'OLT: '+(o.olt||'-')+'   Slot/PON/ONU: '+(o.slot_pon_onu||((o.slot||'-')+'/'+(o.pon||'-'))),
    'Sinal ONU (RX): '+(o.sinal_onu!=null?o.sinal_onu+' dBm':'-')+'   Sinal OLT: '+(o.sinal_olt!=null?o.sinal_olt+' dBm':'-'),
    'Status: '+(o.status||'-')+'   Modelo: '+(o.modelo||'-'),
    'Coletado: '+new Date().toLocaleString('pt-BR') ]);
}
async function _encImgOZmap(){
  const snap = await _encSnapEl(_encCardEl('ozmap')); if (snap) return snap;
  const oz=(dadosAtual&&dadosAtual._ozmap)||{}; const d=oz[_encDados.id_login]; if(!d||!d.encontrado) return null;
  const cx=d.caixa||{};
  return _encImgTexto('Rede FTTH — OZmap', [
    'Caixa (CTO): '+(cx.nome||'-')+'   Porta: '+(d.porta!=null?d.porta:'-')+'   Drop: '+(d.drop_m!=null?d.drop_m+' m':'-'),
    (d.onu?('ONU: '+[d.onu.serial,d.onu.pppoe].filter(Boolean).join(' · ')):'ONU: -'),
    'Endereço: '+(d.endereco||'-'),
    'Coletado: '+new Date().toLocaleString('pt-BR') ]);
}
function _encAnexosWire(ov){
  const addFeito=(n)=>{ _encDados._anexos=_encDados._anexos||[]; _encDados._anexos.push(n); const el=ov.querySelector('#enc-anexos-feitos'); if(el) el.innerHTML=_encDados._anexos.map(a=>'✓ '+a).join('<br>'); };
  ov.querySelectorAll('[data-encanexo]').forEach(b=>b.onclick=async function(){
    const tipo=this.getAttribute('data-encanexo'); const orig=this.textContent; this.disabled=true; this.textContent='⏳';
    let img, desc;
    if (tipo==='potencia'){ img=await _encImgPotencia(); desc='Potência da ONU (OLT Cloud)'; }
    else if (tipo==='ozmap'){ img=await _encImgOZmap(); desc='Rede OZmap'; }
    else { img=await _encImgIXC(); desc='Resumo IXC (validação)'; }
    if(!img){ toast('Sem dados de '+desc,'err'); this.disabled=false; this.textContent=orig; return; }
    const ok=await _encUploadAnexo(img, tipo+'.png', desc);
    if(ok){ toast('Anexado ✓','ok'); addFeito(desc); this.textContent='✓'; } else { this.disabled=false; this.textContent=orig; toast('Falha ao anexar','err'); }
  });
  const foto=ov.querySelector('#enc-foto'); if(foto) foto.onchange=function(){ const f=this.files&&this.files[0]; if(!f) return; const rd=new FileReader(); rd.onload=async()=>{ const ok=await _encUploadAnexo(rd.result, f.name||'foto.jpg', 'Foto do atendimento'); if(ok){ toast('Foto anexada ✓','ok'); addFeito('Foto: '+(f.name||'foto')); } else toast('Falha ao anexar foto','err'); this.value=''; }; rd.readAsDataURL(f); };
}
function _encAssinaturaWire(ov){
  const cv=ov.querySelector('#enc-assina'); if(!cv) return; const ctx=cv.getContext('2d');
  ctx.fillStyle='#fff'; ctx.fillRect(0,0,cv.width,cv.height); ctx.lineWidth=2; ctx.strokeStyle='#111'; ctx.lineCap='round';
  let drawing=false, last=null;
  const pos=(e)=>{ const r=cv.getBoundingClientRect(); const t=e.touches?e.touches[0]:e; return {x:(t.clientX-r.left)*(cv.width/r.width), y:(t.clientY-r.top)*(cv.height/r.height)}; };
  const start=(e)=>{ drawing=true; last=pos(e); e.preventDefault(); };
  const move=(e)=>{ if(!drawing)return; const p=pos(e); ctx.beginPath(); ctx.moveTo(last.x,last.y); ctx.lineTo(p.x,p.y); ctx.stroke(); last=p; _encDados._assinou=true; e.preventDefault(); };
  const end=()=>{ drawing=false; };
  cv.onmousedown=start; cv.onmousemove=move; cv.onmouseup=end; cv.onmouseleave=end;
  cv.ontouchstart=start; cv.ontouchmove=move; cv.ontouchend=end;
  const lim=ov.querySelector('#enc-assina-limpar'); if(lim) lim.onclick=()=>{ ctx.fillStyle='#fff'; ctx.fillRect(0,0,cv.width,cv.height); _encDados._assinou=false; };
  const sv=ov.querySelector('#enc-assina-salvar'); if(sv) sv.onclick=async()=>{ if(!_encDados._assinou){ toast('Assine primeiro','err'); return; } sv.disabled=true; sv.textContent='⏳'; const ok=await _encUploadAnexo(cv.toDataURL('image/png'),'assinatura.png','Assinatura do cliente'); if(ok){ _encDados.assinatura_ok=true; toast('Assinatura anexada ✓','ok'); sv.textContent='✓ Anexada'; } else { sv.disabled=false; sv.textContent='Salvar assinatura'; toast('Falha ao anexar','err'); } };
}
// FLUXO ÚNICO de atendimento: deslocamento → execução → encerramento (wizard) → finalizar.
// Uma tela só que avança por status, sem recarregar a lista entre os passos.
function _osAtendimento(idChamado){
  const o = _mosState.osById && _mosState.osById[String(idChamado)];
  if(!o) return;
  const nome = (_mosState.clienteMap && _mosState.clienteMap[String(o.id_cliente)])||'';
  const _lgs = (dadosAtual && dadosAtual.logins ? dadosAtual.logins : []);
  const _lgIdx = _lgs.findIndex(function(l){return String(l.id)===String(o.id_login);});
  const _lg = _lgIdx>=0 ? _lgs[_lgIdx] : null;
  _encDados = { id_chamado:String(idChamado), relato:'', id_login:String(o.id_login||''), login_pppoe:(_lg&&_lg.login)||'', login_idx:(_lgIdx>=0?_lgIdx:0), login_tem_senha:!!(_lg&&String(_lg.senha||_lg.password||'').trim()) };
  _encCarregarDiag(o);
  let status = String(o.status||'');
  let idx = 0;
  const emConstr = (txt)=>'<div style="padding:18px 8px;text-align:center;color:var(--tx2);font-size:12px">🚧 '+txt+'<br><small>em construção</small></div>';
  const passos = [
    { ic:'🩺', titulo:'Diagnóstico', render:()=>{
        const obrig=_encDiagObrig?' <span style="color:var(--r);font-weight:700">(obrigatório)</span>':'';
        const head=_encDados.diag_desc
          ? '<div style="font-size:12px;color:var(--g);margin-bottom:6px">Selecionado: <strong>'+_encDados.diag_desc+'</strong></div>'
          : '<div style="font-size:11px;color:var(--tx2);margin-bottom:6px">Diagnósticos do assunto desta OS'+obrig+' — busque e selecione.</div>';
        return head
        +'<input id="enc-diag-busca" placeholder="🔎 buscar diagnóstico..." style="width:100%;padding:7px 8px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx);margin-bottom:6px"><div id="enc-diag-lista" style="max-height:190px;overflow-y:auto"></div>'; },
      after:(ov)=>_encDiagWire(ov) },
    { ic:'📝', titulo:'Relato', render:()=>
        '<label style="font-size:12px;color:var(--tx);font-weight:600">Relato do técnico *</label>'
        +'<div style="font-size:10px;color:var(--tx2);margin:3px 0 2px">Pré-preenchido com os dados de validação'+(_encResp?' + resposta padrão do assunto':'')+' — complete o atendimento.</div>'
        +'<textarea id="enc-relato" rows="10" style="width:100%;margin-top:4px;padding:8px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx);font-family:inherit;font-size:12px" placeholder="O que foi feito no atendimento...">'+(_encDados.relato||'')+'</textarea>',
      after:(ov)=>_encRelatoWire(ov) },
    { ic:'📡', titulo:'Autorizar ONU', render:()=>{
        if(_encDados._onu_ok) return '<div style="color:var(--g);font-size:12px">✓ ONU autorizada — MAC '+(_encDados._onu_mac||'')+'</div>';
        const _avSenha=!_encDados.login_tem_senha?'<div style="font-size:11px;color:var(--y);background:rgba(234,179,8,.12);border:1px solid var(--y);border-radius:6px;padding:6px 8px;margin-bottom:6px;line-height:1.4">⚠ O login <b>'+(_encDados.login_pppoe||_encDados.id_login)+'</b> está <b>sem senha PPPoE</b> no cadastro. Autorize se quiser, mas o cliente <b>não vai autenticar</b> até a senha ser preenchida no IXC.</div>':'';
        return _avSenha+'<div style="font-size:11px;color:var(--tx2);margin-bottom:6px">ONU ligada? Selecione a OLT e informe a GPON (slot/pon) para localizar.</div>'
        +'<label style="font-size:11px;color:var(--tx)">OLT / transmissor</label>'
        +'<select id="onu-olt" style="width:100%;margin:2px 0 6px;padding:6px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx)"><option value="">Carregando...</option></select>'
        +'<div style="display:flex;gap:6px;align-items:flex-end">'
          +'<div style="flex:1"><label style="font-size:11px;color:var(--tx)">Slot</label><input id="onu-slot" inputmode="numeric" style="width:100%;padding:6px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx)"></div>'
          +'<div style="flex:1"><label style="font-size:11px;color:var(--tx)">PON</label><input id="onu-pon" inputmode="numeric" style="width:100%;padding:6px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx)"></div>'
          +'<button class="btn-sm btn-blue" data-onu="buscar">🔎 Procurar</button>'
        +'</div>'
        +'<div id="onu-lista" style="margin-top:6px"></div>'
        +'<div id="onu-perfil-box" style="display:none;margin-top:8px;border-top:1px solid var(--b);padding-top:8px">'
          +'<label style="font-size:11px;color:var(--tx)">Perfil (automático pelo modelo)</label>'
          +'<select id="onu-perfil" style="width:100%;margin:2px 0;padding:6px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx)"></select>'
          +'<label style="font-size:12px;color:var(--tx);display:flex;align-items:center;gap:6px;margin-top:4px"><input type="checkbox" id="onu-bridge"> Bridge <span style="color:var(--tx2)">(padrão: router)</span></label>'
          +'<div style="margin-top:8px;border-top:1px solid var(--b);padding-top:6px"><label style="font-size:11px;color:var(--tx)">📍 Caixa (CTO) — próximas do cliente</label>'
          +'<div style="display:flex;gap:6px;margin-top:2px"><input id="onu-caixa-busca" placeholder="🔎 buscar caixa..." style="flex:1;min-width:0;padding:6px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx)"><select id="onu-porta" style="width:100px;padding:6px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx)"><option value="">porta</option></select></div>'
          +'<div id="onu-caixa-lista" style="max-height:150px;overflow-y:auto;margin-top:4px"></div>'
          +'<div id="onu-caixa-sel" style="font-size:11px;color:var(--tx2);margin-top:2px">Nenhuma caixa selecionada</div></div>'
          +'<button class="btn-sm btn-green" data-onu="autorizar" style="margin-top:8px;width:100%">📡 Autorizar ONU na OLT</button>'
          +'<div style="font-size:10px;color:var(--y);margin-top:4px">⚠ Grava na OLT real. VLAN herda da OLT. Confira MAC/slot/pon e a caixa.</div>'
        +'</div>'; },
      after:(ov)=>_encOnuWire(ov) },
    { ic:'⚙️', titulo:'Configurar Dispositivo', render:()=>'<div style="font-size:11px;color:var(--tx2);margin-bottom:6px">Dados pra configurar no equipamento + status/WiFi (ACS).</div><div id="cfg-manual"></div><div id="cfg-dev"></div>',
      after:(ov)=>_encCfgWire(ov) },
    { ic:'📦', titulo:'Produtos / materiais', render:()=>'<div style="font-size:11px;color:var(--tx2);margin-bottom:6px">Materiais do seu almoxarifado'+(_prodAlmox?' ('+_prodAlmox.nome+')':'')+'. Busque, defina a quantidade e lance (ONU = informe o patrimônio).</div>'
        +'<input id="prod-busca" placeholder="🔎 buscar material..." style="width:100%;padding:7px 8px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx);margin-bottom:4px">'
        +'<div id="prod-lista" style="max-height:220px;overflow-y:auto"></div>'
        +'<div id="prod-feitos" style="font-size:11px;color:var(--g);margin-top:8px">'+((_encDados._produtos||[]).map(p=>'✓ '+p.q+'x '+p.nome).join('<br>'))+'</div>',
      after:(ov)=>_encProdWire(ov) },
    { ic:'📎', titulo:'Anexos', render:()=>'<div style="font-size:11px;color:var(--tx2);margin-bottom:6px">Anexos automáticos (reaproveita o que já temos) + foto:</div>'
        +'<div class="btns"><button class="btn-sm btn-blue" data-encanexo="ixc">📄 Resumo IXC</button><button class="btn-sm btn-blue" data-encanexo="potencia">⚡ Potência (OLT)</button><button class="btn-sm btn-blue" data-encanexo="ozmap">🗺️ OZmap</button></div>'
        +'<div style="margin-top:8px"><label style="font-size:12px;color:var(--tx)">📷 Foto do atendimento</label><input type="file" id="enc-foto" accept="image/*" capture="environment" style="display:block;margin-top:4px;font-size:12px;color:var(--tx)"></div>'
        +'<div id="enc-anexos-feitos" style="font-size:11px;color:var(--g);margin-top:8px">'+((_encDados._anexos||[]).map(a=>'✓ '+a).join('<br>'))+'</div>',
      after:(ov)=>_encAnexosWire(ov) },
    { ic:'✍️', titulo:'Assinatura', render:()=>(_encDados.assinatura_ok?'<div style="color:var(--g);font-size:12px;margin-bottom:6px">✓ Assinatura anexada</div>':'<div style="font-size:11px;color:var(--tx2);margin-bottom:6px">Colete a assinatura do cliente (opcional conforme o assunto).</div>')
        +'<canvas id="enc-assina" width="320" height="140" style="width:100%;background:#fff;border:1px solid var(--b2);border-radius:6px;touch-action:none;cursor:crosshair"></canvas>'
        +'<div class="btns" style="margin-top:6px"><button class="btn-sm btn-gray" id="enc-assina-limpar">Limpar</button><button class="btn-sm btn-blue" id="enc-assina-salvar">Salvar assinatura</button></div>',
      after:(ov)=>_encAssinaturaWire(ov) },
    { ic:'✅', titulo:'Resumo',                render:()=>'<div style="font-size:12px;color:var(--tx);line-height:1.9">'
        +'Cliente: <strong>'+(nome||'—')+'</strong><br>'
        +'Diagnóstico: <strong>'+(_encDados.diag_desc||'—')+'</strong><br>'
        +'Relato: <strong>'+((_encDados.relato||'').trim()||'<span style="color:var(--r)">não preenchido</span>')+'</strong><br>'
        +'<span style="color:var(--tx2);font-size:11px">Ao encerrar, a OS vai para Finalizada no IXC.</span></div>' }
  ];
  const ov=document.createElement('div');
  ov.style.cssText='position:fixed;inset:0;z-index:600;background:rgba(0,0,0,.8);display:flex;align-items:flex-start;justify-content:center;padding:16px;overflow-y:auto';
  ov.innerHTML='<div style="background:var(--bg2);border:1px solid var(--b2);border-radius:10px;padding:16px;max-width:460px;width:100%;margin:auto">'
    +'<div style="display:flex;align-items:center;gap:8px;margin-bottom:4px"><h3 style="font-family:var(--font-head);color:var(--acc);flex:1;font-size:16px">▶ Atendimento · OS #'+idChamado+'</h3><button class="btn-sm btn-gray" id="at-x">✕</button></div>'
    +'<div style="font-size:11px;color:var(--tx2);margin-bottom:10px">'+(nome?('👤 '+nome):'')+'</div>'
    +'<div id="at-content" style="min-height:120px"></div>'
    +'<div id="at-msg" style="font-size:11px;margin:8px 0;min-height:14px"></div>'
    +'<div id="at-footer" style="display:flex;gap:8px;justify-content:space-between;margin-top:8px"></div>'
    +'</div>';
  document.body.appendChild(ov);
  const fechar=()=>ov.remove();
  const setMsg=(t,cor)=>{ const m=ov.querySelector('#at-msg'); if(m){m.style.color=cor||'var(--r)'; m.textContent=t||'';} };
  const salvarRelato=()=>{ const ta=ov.querySelector('#enc-relato'); if(ta) _encDados.relato=ta.value; };
  const btn=(id,cls,txt)=>'<button class="btn-sm '+cls+'" id="'+id+'">'+txt+'</button>';
  async function _atAcao(acao, extra){
    const payload=Object.assign({ acao, id_chamado:String(idChamado), id_tecnico:(_mosState.funcId||'') }, extra||{});
    try { const r=await fetch(WEBHOOK_OS_ACAO,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}).then(x=>x.json());
      return { ok:!!(r&&r.ok&&r.resposta&&(r.resposta.type==='success'||r.resposta.id)), r }; }
    catch(e){ return { ok:false, r:{erro:e.message} }; }
  }
  function render(){
    const c=ov.querySelector('#at-content'), f=ov.querySelector('#at-footer'); setMsg('');
    const reagBtn=(['F','RAG'].indexOf(status)<0)?btn('at-reag','btn-yellow','🕐 P/ agendamento'):'';
    if (status==='DS'){
      c.innerHTML='<div style="text-align:center;padding:14px 8px"><div style="font-size:34px">📍</div><div style="font-size:13px;color:var(--tx);margin-top:6px">Em deslocamento. Ao chegar, inicie a execução.</div></div>';
      f.innerHTML='<div>'+reagBtn+'</div>'+btn('at-exec','btn-green','📍 Cheguei — iniciar execução');
    } else if (status==='EX'){
      const steps=passos.map((p,i)=>'<span title="'+p.titulo+'" style="font-size:14px;opacity:'+(i===idx?'1':(i<idx?'.6':'.3'))+'">'+p.ic+'</span>').join('<span style="color:var(--tx3)">·</span>');
      c.innerHTML='<div style="display:flex;gap:4px;margin-bottom:8px;flex-wrap:wrap">'+steps+'</div>'
        +'<div style="font-size:13px;font-weight:700;color:var(--tx);margin-bottom:8px">'+passos[idx].ic+' '+passos[idx].titulo+' ('+(idx+1)+'/'+passos.length+')</div>'
        +'<div id="enc-conteudo">'+passos[idx].render()+'</div>';
      if (passos[idx].after){ try{ passos[idx].after(ov); }catch(e){} }
      const ultimo=idx===passos.length-1;
      f.innerHTML='<div>'+(idx>0?btn('at-ant','btn-gray','← Anterior'):'')+'</div>'
        +'<div style="display:flex;gap:8px">'+reagBtn+(ultimo?btn('at-fim','btn-green','✅ Encerrar OS'):btn('at-prox','btn-blue','Próximo →'))+'</div>';
    } else if (status==='F'){
      c.innerHTML='<div style="text-align:center;padding:20px 8px;color:var(--g)"><div style="font-size:34px">✅</div><div style="margin-top:6px">OS finalizada.</div></div>';
      f.innerHTML='<div></div>'+btn('at-fechar','btn-gray','Fechar');
    } else {
      c.innerHTML='<div style="padding:18px;text-align:center;color:var(--tx2)">Status: '+(MOS_ST_LABEL[status]||status)+'</div>';
      f.innerHTML='<div></div>'+btn('at-fechar','btn-gray','Fechar');
    }
    wire();
  }
  function wire(){
    const q=id=>ov.querySelector('#'+id);
    if(q('at-fechar')) q('at-fechar').onclick=fechar;
    if(q('at-ant')) q('at-ant').onclick=()=>{ salvarRelato(); if(idx>0){idx--; render();} };
    if(q('at-prox')) q('at-prox').onclick=()=>{ salvarRelato(); if(idx<passos.length-1){idx++; render();} };
    if(q('at-desloc')) q('at-desloc').onclick=async function(){ this.disabled=true; setMsg('Registrando...','var(--tx2)'); const {ok,r}=await _atAcao('deslocamento'); if(ok){ status='DS'; o.status='DS'; toast('Deslocamento iniciado ✓','ok'); render(); } else { this.disabled=false; setMsg('Falha: '+((r&&r.erro)||(r&&r.resposta&&r.resposta.message)||'erro')); } };
    if(q('at-exec')) q('at-exec').onclick=async function(){ this.disabled=true; setMsg('Registrando...','var(--tx2)'); const {ok,r}=await _atAcao('executar'); if(ok){ status='EX'; o.status='EX'; idx=0; toast('Execução iniciada ✓','ok'); render(); } else { this.disabled=false; setMsg('Falha: '+((r&&r.erro)||(r&&r.resposta&&r.resposta.message)||'erro')); } };
    if(q('at-reag')) q('at-reag').onclick=async function(){ if(!confirm('Marcar a OS para AGENDAMENTO? Ela sai do seu atendimento (O&M reagenda).')) return; const motivo=(prompt('Motivo (opcional):')||'').trim(); this.disabled=true; const {ok,r}=await _atAcao('reagendar',{mensagem:motivo||'Marcada para agendamento pelo técnico.'}); if(ok){ toast('OS marcada p/ agendamento ✓','ok'); fechar(); _mosState.osAll=null; setTimeout(abrirMinhasOS,700);} else { this.disabled=false; setMsg('Falha: '+((r&&r.erro)||(r&&r.resposta&&r.resposta.message)||'erro')); } };
    if(q('at-fim')) q('at-fim').onclick=async function(){ salvarRelato(); if(!(_encDados.relato||'').trim()){ setMsg('Preencha o Relato (passo 📝).'); return; } if(_encDiagObrig && !(_encDados.id_su_diagnostico||'').trim()){ setMsg('Diagnóstico é obrigatório para este assunto (passo 🩺).'); return; } if(!confirm('Encerrar a OS #'+idChamado+'?')) return; this.disabled=true; this.textContent='⏳...'; const {ok,r}=await _atAcao('finalizar',{mensagem:_encDados.relato.trim(), id_su_diagnostico:(_encDados.id_su_diagnostico||''), id_resposta:(_encResp&&_encResp.id)||''}); if(ok){ toast('OS encerrada ✓','ok'); fechar(); _mosState.osAll=null; setTimeout(abrirMinhasOS,700);} else { this.disabled=false; this.textContent='✅ Encerrar OS'; setMsg('Falha: '+((r&&r.erro)||(r&&r.resposta&&r.resposta.message)||'erro')); } };
  }
  ov.querySelector('#at-x').onclick=fechar;
  ov.addEventListener('click',e=>{ if(e.target===ov) fechar(); });
  render();
}
async function _osFinalizar(idChamado){ _osAtendimento(idChamado); }
// Wiring (os elementos já existem no index.html)
(function(){
  const b=document.getElementById('btn-minhas-os'); if(b) b.addEventListener('click', abrirMinhasOS);
  const a=document.getElementById('mos-atualizar');  if(a) a.addEventListener('click', ()=>{ _mosState.osAll=null; abrirMinhasOS(); });
  document.querySelectorAll('#minhas-os-view .gestao-tab').forEach(t=> t.addEventListener('click', ()=> _mosRenderAba(t.dataset.mostab)));
})();

window.abrirLink = url => {
  if (typeof chrome!=='undefined'&&chrome.tabs) chrome.tabs.create({url});
  else window.open(url,'_blank');
};
window.abrirRoteador = (ip,porta) => abrirLink(`http://${ip}:${porta||'8080'}/`);
window.abrirWhatsApp = num => {
  const n=num.replace(/\D/g,'');
  abrirLink(`https://wa.me/${n.startsWith('55')?n:'55'+n}`);
};
window.copiarPIX = async (pix) => {
  try { await navigator.clipboard.writeText(pix); toast('PIX copiado!','ok'); }
  catch(e) { toast('Erro ao copiar PIX','err'); }
};

window.selecionarContrato = async function(id) {
  elInput.value=id; elLast.textContent='#'+id;
  setState('loading'); elBtn.disabled=true;
  try { await buscarContrato(id); }
  catch(e) { elErrMsg.textContent='Falha ao carregar contrato.'; setState('error'); }
  finally { elBtn.disabled=false; }
};

window.desbloquearConfianca = function(contrato_id, desbloq) {
  if (desbloq==='Indisponível') {
    const motivo = dadosAtual?.contrato?.desbloqueio_motivo;
    toast(motivo || 'Desbloqueio indisponível para este contrato','err');
    return;
  }
  confirmar('Desbloqueio de confiança',
    `Confirma o desbloqueio de confiança para o contrato #${contrato_id}?`,
    async () => {
      try {
        toast('Processando...','');
        const result = await fetch(WEBHOOK_ACOES, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ acao: 'desbloqueio', usar_token_master: usarTokenMaster(), contrato_id: String(contrato_id), token: sessaoAtual?.token })
        }).then(r => r.json());
        // Verificar se o IXC realmente confirmou o desbloqueio
        // O IXC retorna: {type:'success',...} ou {type:'error',...} ou {msg:'...',tipo:'sucesso'/'erro'}
        const tipo = result?.type || result?.tipo || '';
        const msg  = result?.message || result?.msg || result?.mensagem || '';
        const ok   = tipo === 'success' || tipo === 'sucesso'
                  || result?.retorno === 'S'
                  || result?.sucesso === true
                  || (msg && !tipo && !msg.toLowerCase().includes('erro') && !msg.toLowerCase().includes('error'));

        if (ok) {
          await Logger.registrarLog(sessaoAtual,'DESBLOQUEIO_CONFIANCA',{
            contrato_id,
            cliente_nome: dadosAtual?.cliente?.nome,
            cliente_id:   dadosAtual?.cliente?.id,
            sucesso: true,
            detalhes: { resultado: msg||tipo, plano: dadosAtual?.contrato?.plano }
          });
          toast(msg || 'Desbloqueio realizado com sucesso!','ok');
          invalidarCache(contrato_id); setTimeout(()=>buscarContrato(contrato_id, true),2000);
        } else {
          const errMsg = msg || tipo || 'Desbloqueio não foi aplicado pelo IXC.';
          await Logger.registrarLog(sessaoAtual,'DESBLOQUEIO_CONFIANCA',{
            contrato_id,
            cliente_nome: dadosAtual?.cliente?.nome,
            cliente_id:   dadosAtual?.cliente?.id,
            sucesso: false,
            detalhes: { erro: errMsg, retorno_raw: JSON.stringify(result) }
          });
          toast('❌ ' + errMsg,'err');
        }
      } catch(e) {
        await Logger.registrarLog(sessaoAtual,'DESBLOQUEIO_CONFIANCA',{contrato_id,sucesso:false,erro:e.message});
        toast('Erro ao realizar desbloqueio','err');
      }
    }
  );
};

window.rebootONU = function(eq_id, login, contrato_id) {
  confirmar('Reboot ONU', `Confirma o reinício da ONU do login "${login}"?`,
    async () => {
      try {
        toast('Enviando comando de reinício...', '');
        const oltSessao = await new Promise(r => chrome.storage.local.get(['olt_sessao'], d => r(d.olt_sessao || null)));
        if (!oltSessao) { toast('OLT Cloud não configurado', 'err'); return; }

        // Refresh do token
        let token = '';
        try {
          const rr = await fetch('https://carajas.oltcloud.co/api/token/refresh', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refresh: oltSessao.refresh })
          });
          if (rr.ok) { const rd = await rr.json(); token = rd?.access || ''; }
        } catch(e) {}
        if (!token) token = oltSessao.access || '';
        if (!token) { toast('Token OLT expirado — reconfigure', 'err'); return; }

        const url = `https://carajas.oltcloud.co/api/v2/ftth/equipment/restart/${eq_id}`;
const res = await fetch(url, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }
        });

        let ok = res.ok, msg = '';
        try {
          const d = await res.json();
          ok = ok || d?.return === true || d?.success === true;
          msg = d?.message || d?.detail || '';
        } catch(e) {}

        if (ok) {
          toast('Reinício enviado! ONU vai reiniciar em instantes.', 'ok');
          await Logger.registrarLog(sessaoAtual, 'REBOOT_ONU', { contrato_id, detalhes: { eq_id, login }, sucesso: true });
        } else {
          toast('Falha: ' + (msg || `HTTP ${res.status}`), 'err');
        }
      } catch(e) {
        toast(traduzirErro(e), 'err');
      }
    }
  );
}

window.desconectarLogin = function(login_id,login,contrato_id) {
  confirmar('Desconectar login',`Confirma a desconexão do login "${login}"?`,
    async () => {
      // v1.7.7 — feedback imediato
      toast('⚡ Desconectando...','');
      try {
        const res = await fetch(WEBHOOK_ACOES, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ acao: 'desconectar', usar_token_master: usarTokenMaster(), login_id: String(login_id), token: sessaoAtual?.token })
        }).then(r => r.json());

        // Log em PARALELO (fire-and-forget) — não bloqueia o usuário
        Logger.registrarLog(sessaoAtual,'DESCONEXAO_LOGIN',{
          contrato_id,
          cliente_nome: dadosAtual?.cliente?.nome,
          cliente_id:   dadosAtual?.cliente?.id,
          sucesso: res?.ok !== false,
          detalhes: { login_id, login, resultado: res?.mensagem||'Desconectado' }
        }).catch(() => {/* ignora — não atrapalha UX */});

        if (res?.ok === false) {
          toast('❌ ' + (res?.mensagem || res?.erro || 'Falha ao desconectar'),'err');
          return;
        }
        toast('✓ ' + (res?.mensagem||'Login desconectado!'),'ok');
        // v1.7.7 — reduzido de 2000→700ms (Mikrotik leva ~500ms pra atualizar o status)
        invalidarCache(contrato_id); setTimeout(()=>buscarContrato(contrato_id, true), 700);
      } catch(e) {
        toast('Erro ao desconectar: ' + traduzirErro(e), 'err');
      }
    }
  );
};

// ── Card e Item builders ───────────────────────
// v1.7.5 — Mapeamento de cards para abas
const CARD_TAB = {
  'contrato':         'geral',
  'cliente':          'geral',
  'logins':           'conexao',
  'fin-ajustes':      'financas',
  'fin':              'financas',
  'os-ab':            'atendimento',
  'os-en':            'atendimento',
  'tickets':          'atendimento',
  'hist-contrato':    'historicos',
  'negociacoes':      'historicos',
  'histsz':           'sz',
  'comodatos':        'servicos',
  'produtos-contrato':'servicos',
  'tv-sva':           'servicos'
};

function card(id,label,badges,html,open) {
  const bHtml=(badges||[]).map(([v,c])=>badge(v,c||bc(v))).join(' ');
  const tab = CARD_TAB[id] || 'geral';
  return `<div class="card" data-tab="${tab}">
    <div class="card-header" data-toggle="${id}">
      <span class="card-label">${label}</span>
      <span class="card-status">${bHtml}</span>
      <span class="chevron ${open?'open':''}" id="chev-${id}">▼</span>
    </div>
    <div class="card-body ${open?'':'collapsed'}" id="body-${id}">${html}</div>
  </div>`;
}

function item(id,titleHtml,bodyHtml,open,extraBadge,loginIdx) {
  const bodyId = loginIdx!==undefined?`body-login-${loginIdx}`:`body-${id}`;
  return `<div class="item">
    <div class="item-header" data-toggle="${id}">${titleHtml}${extraBadge||''}
      <span class="chevron ${open?'open':''}" id="chev-${id}">▼</span>
    </div>
    <div class="item-body ${open?'':'collapsed'}" id="${bodyId}" data-item-id="body-${id}">${bodyHtml}</div>
  </div>`;
}

// ── Render seleção CPF ─────────────────────────
function renderSelecao(contratos) {
  if (!contratos || !Array.isArray(contratos)) { setState('error'); document.getElementById('error-msg').textContent='Nenhum contrato encontrado.'; return; }
  elRes.innerHTML='';
  const clientes={};
  contratos.forEach(c=>{
    const cid=c.cliente.id;
    if (!clientes[cid]) clientes[cid]={info:c.cliente,contratos:[]};
    clientes[cid].contratos.push(c);
  });

  let html='';
  Object.values(clientes).forEach(cli=>{
    let cliHtml=`<div class="cli-info">
      <span class="cli-nome">${cli.info.nome}</span>
      <span class="cli-cpf">${cli.info.cpf}</span>
      ${cli.info.celular?`<button class="btn-sm btn-green" style="margin-left:auto" data-action="whatsapp" data-p="${cli.info.celular}">💬</button>`:''}
    </div>`;

    cli.contratos.forEach(c=>{
      const onlineB = c.login?badge(c.login.online,bc(c.login.online)):'';
      const statusB = badge(c.status,bc(c.status));
      let alertaOS='';
      if (c.em_manutencao&&c.os_do_login?.length>0) {
        alertaOS=`<div class="alerta-manutencao"><strong>⚠ LOGIN EM ÁREA DE MANUTENÇÃO</strong>
          <div><div style="font-weight:700;margin-bottom:2px">OS do login em manutenção:</div>
          ${c.os_do_login.map(o=>`<div style="margin-top:3px"><span style="font-weight:600">#${o.id} — ${o.assunto}</span>
            ${o.mensagem?`<div style="opacity:.85;margin-top:2px">${o.mensagem.substring(0,160)}</div>`:''}</div>`).join('')}
          </div></div>`;
      } else if (c.em_manutencao&&c.os_abertas_qtd>0) {
        alertaOS=`<div class="alerta-os"><span class="alerta-os-icon">⚠</span>
          <div>${c.os_abertas_qtd} OS aberta(s)${c.os_resumo?.length?' : '+c.os_resumo.join(' · '):''}</div></div>`;
      }
      cliHtml+=`<div class="contrato-card ${c.em_manutencao?'card-alerta':''}" data-contrato-id="${c.contrato_id}">
        <div class="contrato-top"><span class="contrato-id">#${c.numero}</span>${statusB} ${onlineB}${c.em_manutencao?'<span class="badge vermelho" style="margin-left:auto">⚠ EM MANUTENÇÃO</span>':''}</div>
        <div class="contrato-plano">${c.plano||'—'}</div>${alertaOS}
        <div class="contrato-meta">
          ${c.endereco?`<span>📍 ${c.endereco}</span>`:''}
          ${c.mensalidade?`<span>R$ ${c.mensalidade}</span>`:''}
          ${c.login?.login?`<span>👤 ${c.login.login}</span>`:''}
          ${c.login?.ip?`<span>🌐 ${c.login.ip}</span>`:''}
        </div>
        <div class="contrato-hint">Clique para ver detalhes →</div>
      </div>`;
    });
    html+=`<div class="cli-block">${cliHtml}</div>`;
  });
  elRes.innerHTML=html;
  setState('result');
}

// ── Render principal ───────────────────────────
function render(d) {
  dadosAtual = d;
  elRes.innerHTML='';
  const c=d.contrato, cl=d.cliente, fin=d.financeiro;
  // Salvar no histórico (protegido contra erro)
  try {
    salvarNoHistorico(c.numero||c.id, cl.nome, c.status_acesso||c.status).then(()=>{
      carregarHistoricoConsultas().then(renderHistorico);
    });
  } catch(e) {}

  // ── Barra cliente ativo no topo ──
  const barCli = document.getElementById('cliente-ativo');
  if (barCli) {
    const stAcesso = c.status_acesso || c.status;
    const stCls = bc(stAcesso);
    barCli.style.display = 'flex';
    barCli.innerHTML = `
      <span class="cli-ativo-nome">👤 ${cl.nome}</span>
      <span class="cli-ativo-num">#${c.numero}</span>
      <span class="cli-ativo-status ${stCls}">${stAcesso}</span>
    `;
  }

  // ── CONTRATO ──
  // Status de bloqueio do acesso
  const bloqueado = c.status_acesso && !['Ativo','Disponível'].includes(c.status_acesso);
  const desbDisp  = c.desbloqueio_conf === 'Disponível';
  const desbAtivo = c.desbloqueio_conf_ativo === 'S'; // já em uso
  // Contrato encerrado (inativo/desistiu/negativado) — sem desbloqueio; mostra data de encerramento
  const encerrado = ['I','D','N'].includes(c.status_raw);

  // Cadeado: estado visual
  let cadeadoCls, cadeadoIcon, cadeadoTip;
  if (!bloqueado) {
    cadeadoCls='cadeado-aberto'; cadeadoIcon='🔓'; cadeadoTip='Acesso liberado';
  } else if (desbDisp) {
    cadeadoCls='cadeado-disponivel'; cadeadoIcon='🔒'; cadeadoTip='Bloqueado — desbloqueio disponível. Clique para desbloquear';
  } else {
    cadeadoCls='cadeado-bloqueado'; cadeadoIcon='🔒';
    cadeadoTip='Bloqueado — desbloqueio indisponível' + (c.desbloqueio_motivo ? ': ' + c.desbloqueio_motivo : '');
  }

  // Botão único de copiar tudo — no início dos resultados
  elRes.innerHTML = `<button class="btn-copiar-tudo" id="btn-copiar-tudo" data-action="copiar-tudo">
    ⎘ Copiar tudo
  </button>`;

  // v1.7.5 — Barra de abas
  elRes.innerHTML += `<div class="tabs-bar" id="tabs-bar">
    <button class="tab-btn active" data-tab-target="geral">🏠 Geral</button>
    <button class="tab-btn" data-tab-target="conexao">🔌 Conexão</button>
    <button class="tab-btn" data-tab-target="financas">💰 Finanças</button>
    <button class="tab-btn" data-tab-target="atendimento">🛠 Atendimento</button>
    <button class="tab-btn" data-tab-target="historicos">📜 Históricos</button>
    <button class="tab-btn" data-tab-target="servicos">📦 Serviços</button>
    <button class="tab-btn" data-tab-target="sz">💬 SZ Chat</button>
  </div>`;

  let cHtml='';

  // Faixa de bloqueio — destaque máximo
  if (bloqueado) {
    const isCM = (c.status_acesso||'').includes('Manual');
    const isCA = (c.status_acesso||'').includes('Automático') || (c.status_acesso||'').includes('Atraso');
    const corFaixa = isCM ? 'faixa-bloqueio-manual' : 'faixa-bloqueio-auto';
    cHtml += `<div class="faixa-bloqueio ${corFaixa}">
      <span class="faixa-icon">${isCM?'🔒':'⛔'}</span>
      <span class="faixa-txt">${c.status_acesso.toUpperCase()}</span>
      <span class="faixa-icon">${isCM?'🔒':'⛔'}</span>
    </div>`;
  }

  // Barra de status + cadeado
  cHtml += `<div class="contrato-status-bar">
    <div class="status-bar-info">
      <span class="status-bar-item ${bc(c.status)}">${c.status}</span>
      ${c.status_acesso&&c.status_acesso!==c.status?`<span class="status-bar-item ${bc(c.status_acesso)}">${c.status_acesso}</span>`:''}
      ${desbAtivo&&!encerrado?'<span class="status-bar-item amarelo">🕐 Desbloqueio ativo</span>':''}
    </div>
    ${encerrado ? '' : `<button class="cadeado-btn ${cadeadoCls}" data-action="desbloquear" data-p="${c.id}" data-p2="${c.desbloqueio_conf}" title="${cadeadoTip}">
      <span class="cadeado-icon">${cadeadoIcon}</span>
      <span class="cadeado-label">${bloqueado?(desbDisp?'Desbloquear':'Bloqueado'):'Liberado'}</span>
    </button>`}
  </div>`;

  // Alertas no topo
  if (fin?.titulos_vencidos>0) cHtml+=`<div class="alerta-financeiro">
    <div class="af-titulo">⚠ Financeiro em atraso</div>
    <div class="af-detalhe">${fin.titulos_vencidos} título(s) vencido(s) — verifique antes de desbloquear</div>
  </div>`;
  if (c.motivo_restricao) cHtml += infoBox('⚠ Restrição de acesso',c.motivo_restricao,'warn');

  cHtml += '<div id="copy-contrato">';
  cHtml += row('Nº contrato', c.numero);
  cHtml += row('Plano', c.plano);
  cHtml += row('Velocidade', c.velocidade);
  cHtml += row('Vencimento', c.vencimento);
  cHtml += row('Mensalidade', c.mensalidade?'R$ '+c.mensalidade:null);
  cHtml += row('Pago até', fmt(c.pago_ate));
  cHtml += row('Ativação', fmt(c.data_ativacao));
  cHtml += row('Última renovação', fmt(c.data_renovacao));
  cHtml += row('Expiração', fmt(c.data_expiracao));
  cHtml += row('Fidelidade', c.fidelidade?c.fidelidade+' meses':null);
  // Datas de encerramento (quando houver)
  cHtml += row('Cancelamento', fmt(c.data_cancelamento), 'vermelho');
  cHtml += row('Desistência', fmt(c.data_desistencia), 'vermelho');
  cHtml += row('Negativação', fmt(c.data_negativacao), 'vermelho');
  cHtml += row('Desativação', fmt(c.data_desativacao));
  // Desbloqueio só faz sentido em contrato não encerrado
  if (!encerrado) cHtml += row('Desbl. conf.', c.desbloqueio_conf, bc(c.desbloqueio_conf));
  cHtml += '</div>';

  if (c.obs) cHtml += infoBox('Observação',c.obs);

  // Link de assinatura digital (quando disponível)
  if (c.url_assinatura) {
    cHtml += `<div class="btns" style="margin-top:8px">
      <button class="btn-sm btn-gray" data-action="pix" data-p="${c.url_assinatura}" title="Copiar link de assinatura digital">📋 Copiar link de assinatura digital</button>
    </div>`;
  }

  // v1.7.7 — Indicador discreto da versão do workflow que respondeu (debug)
  if (d._workflow_version) {
    cHtml += `<div style="text-align:right;font-size:9px;color:var(--tx3);margin-top:4px;font-family:var(--font-mono);opacity:.5">⚙ workflow v${d._workflow_version}</div>`;
  } else {
    cHtml += `<div style="text-align:right;font-size:9px;color:var(--y);margin-top:4px;font-family:var(--font-mono)">⚠ workflow antigo (sem versão)</div>`;
  }

  elRes.innerHTML += card('contrato','Contrato #'+c.id, [], cHtml, true); // sempre aberto

  // ── CLIENTE ──
  let clHtml='';
  clHtml += '<div id="copy-cliente">';
  clHtml += row('Nome', cl.nome);
  clHtml += row('CPF/CNPJ', cl.cpf_cnpj);
  clHtml += row('Telefone', cl.telefone);
  clHtml += row('Celular', cl.celular);
  clHtml += row('WhatsApp', cl.whatsapp);
  clHtml += row('E-mail', cl.email);
  clHtml += row('Endereço', cl.endereco);
  clHtml += row('CEP', cl.cep);
  clHtml += row('Referência', cl.referencia);
  clHtml += '</div>';

  const wa=cl.whatsapp||cl.celular;

  elRes.innerHTML += card('cliente','Cliente — '+cl.nome, [], clHtml, true);

  // ── LOGINS ──
  let logHtml = d.logins.length===0?'<div class="empty">Nenhum login</div>':'';
  d.logins.forEach((l,i)=>{
    let body='';
    body += secT('Status do acesso');
    body += mrow('Status', l.status_acesso, bc(l.status_acesso));
    body += mrow('Online', l.online, bc(l.online));

    if (l.em_os_manutencao&&l.os_do_login?.length>0) {
      body+=`<div class="alerta-manutencao" style="margin:6px 0"><strong>⚠ LOGIN EM ÁREA DE MANUTENÇÃO</strong></div>`;
      l.os_do_login.forEach(o=>{
        body+=`<div class="alerta" style="margin:4px 0">
          <strong>#${o.id} — ${o.assunto} ${badge(o.status,'amarelo')} ${o.tipo?badge(o.tipo,'azul'):''}</strong>
          <div style="font-size:10px;opacity:.7;margin:3px 0">${o.abertura?'Aberta: '+fmt(o.abertura):''}${o.previsao?' | Prev: '+fmt(o.previsao):''}${o.tecnico?' | '+o.tecnico:''}</div>
          ${o.mensagem?infoBox('Descrição',o.mensagem):''}
          ${o.mensagem_resposta?infoBox('Atualização',o.mensagem_resposta,'resp'):''}
          <div class="btns"><button class="btn-sm btn-blue" data-action="link" data-p="${o.link_ixc}">🔗 Abrir OS</button></div>
        </div>`;
      });
    }

    body += mrow('Conexão', l.conexao);

    // v1.9.2 — Senha PPPoE (mascarada, com revelar/copiar)
    const _senhaPPPoE = l.senha || l.password || '';
    if (_senhaPPPoE) {
      const _esc = String(_senhaPPPoE).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
      body += `<div class="meta-row">
        <span class="meta-key">Senha</span>
        <span class="meta-val" style="display:flex;align-items:center;gap:6px;justify-content:flex-end">
          <span class="pass-display" data-pass="${_esc}" style="font-family:var(--font-mono);letter-spacing:.5px">••••••••</span>
          <button data-action="toggle-pppoe-pass" title="Mostrar/ocultar senha" style="background:transparent;border:none;color:var(--acc);cursor:pointer;font-size:13px;padding:0 2px;line-height:1">👁</button>
          <button data-action="pix" data-p="${_esc}" title="Copiar senha" style="background:transparent;border:none;color:var(--acc);cursor:pointer;font-size:12px;padding:0 2px;line-height:1">📋</button>
        </span>
      </div>`;
    }

    body += `<div id="copy-rede-${i}">`;
    body += secT('Rede');
    body += mrow('IP', l.ip);
    body += mrow('MAC cliente', l.mac);
    body += mrow('ONU MAC', l.onu_mac);
    body += mrow('Tipo conexão', l.tipo_conexao);
    body += mrow('MTU', l.mtu);
    body += mrow('Concentrador', l.concentrador);
    body += secT('Fibra FTTH');
    body += mrow('Caixa FTTH', l.caixa_ftth);
    body += mrow('Porta', l.ftth_porta);
    body += mrow('Splitter', l.splitter);
    body += mrow('Transmissor', l.id_transmissor);
    if (l.historico_fibra?.length>0) {
      body+=secT('Histórico sinal fibra');
      l.historico_fibra.forEach(h=>{ body+=`<div class="meta-row"><span class="meta-key">${fmt(h.data)||'—'}</span><span class="meta-val">ONU: ${h.potencia_onu||'—'} | OLT: ${h.potencia_olt||'—'}</span></div>`; });
    }
    body += secT('Histórico de conexão');
    body += mrow('Última conexão', fmt(l.ultima_conexao));
    body += mrow('Última descon.', fmt(l.ultima_desconexao));
    body += mrow('Tempo conectado', l.tempo_conectado);
    body += mrow('Desconexões', l.count_desconexao);
    body += mrow('Motivo descon.', l.motivo_desconexao);
    body += secT('Consumo');
    body += mrow('Download', l.download_atual);
    body += mrow('Upload', l.upload_atual);
    body += mrow('Franquia', l.franquia_consumo);
    body += '</div>';

    // OZmap placeholder (rede física) — entre os dados do IXC e o OLT — preenchido por buscarOZmap()
    body+=`<div class="ozmap-section" id="ozmap-${i}" style="margin-top:6px"><div class="sec-title">Rede (OZmap)</div><div class="olt-status-msg cinza">⏳ Carregando rede...</div></div>`;

    // OLT Cloud placeholder
    body+=`<div class="olt-section"><div class="sec-title">OLT Cloud — Sinal em tempo real</div><div class="olt-status-msg cinza">⏳ Carregando dados da OLT...</div></div>`;

    body+=`<div class="btns">
      ${l.link_roteador?`<button class="btn-sm btn-blue" data-action="roteador" data-p="${l.ip}" data-p2="${l.porta_http}">🌐 Roteador</button>`:''}
      <span id="btn-reboot-${i}"></span>
      <button class="btn-sm btn-red" data-action="desconectar" data-p="${l.id}" data-p2="${l.login}" data-p3="${c.id}">⚡ Desconectar</button>
    </div>`;

    const emOS=l.em_os_manutencao?`<span class="os-em-os">EM OS</span> `:'';
    const extraB=emOS+badge(l.status_acesso,bc(l.status_acesso))+' '+badge(l.online,bc(l.online));
    logHtml+=item(`login-${i}`,`<span class="item-title">${l.login}</span>`,body,true,extraB,i);
  });
  elRes.innerHTML += card('logins',`Logins PPPoE (${d.logins.length})`, [], logHtml, true);

  // ── ACRÉSCIMOS E DESCONTOS DO CONTRATO (aba Finanças) ──
  if (d.descontos?.length || d.acrescimos?.length) {
    let ajHtml = '';
    (d.acrescimos||[]).forEach(x => {
      const det = [x.descricao, x.validade?('até '+x.validade):null].filter(Boolean).join(' · ');
      ajHtml += mrow('Acréscimo', '+ R$ '+(x.valor||'—')+(x.percentual&&Number(x.percentual)>0?' ('+x.percentual+'%)':'')+(det?' — '+det:''), 'amarelo');
    });
    (d.descontos||[]).forEach(x => {
      const det = [x.descricao, x.validade?('até '+x.validade):null].filter(Boolean).join(' · ');
      ajHtml += mrow('Desconto', '− R$ '+(x.valor||'—')+(x.percentual&&Number(x.percentual)>0?' ('+x.percentual+'%)':'')+(det?' — '+det:''), 'verde');
    });
    const nAj = (d.acrescimos?.length||0)+(d.descontos?.length||0);
    elRes.innerHTML += card('fin-ajustes','Acréscimos e descontos', [[nAj+' item(ns)','amarelo']], ajHtml, true);
  }

  // ── FINANCEIRO ──
  if (fin?.titulos?.length>0) {
    const SF={A:'Em aberto',C:'Pago',B:'Baixado',P:'Pago parcial'};
    const fB=fin.titulos_vencidos>0?[[fin.titulos_vencidos+' vencido(s)','vermelho']]:fin.titulos_abertos>0?[[fin.titulos_abertos+' aberto(s)','amarelo']]:[['Em dia','verde']];
    let finHtml='<div id="fin-loading" style="text-align:center;padding:10px;color:var(--acc);font-size:11px">⏳ Carregando boletos e PIX...</div>';
    elRes.innerHTML += card('fin','Financeiro', fB, finHtml, fin.titulos_vencidos>0);

    // Carregar boletos+PIX em background via n8n
    if (d.cliente?.id) {
      fetch(WEBHOOK_ACOES, {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ acao:'titulos_abertos', cliente_id:String(d.cliente.id), contrato_id:String(d.contrato?.id||d.contrato_id||''), token:sessaoAtual?.token })
      }).then(r=>r.json()).then(res=>{
        const loadEl = document.getElementById('fin-loading');
        if (!loadEl) return;
        // v1.7.7 — se webhook retornou vazio/erro, manter os títulos do lookup original (não sobrescrever com [])
        const titulosWebhook = Array.isArray(res?.titulos) ? res.titulos : null;
        const titulos = (titulosWebhook && titulosWebhook.length > 0) ? titulosWebhook : (fin.titulos || []);
        let finHtml2='';
        // Separar abertos e pagos
        const abertos = titulos.filter(t => t.status === 'A');
        const pagos   = titulos.filter(t => t.status !== 'A').slice(0, 5); // 5 pagos mais recentes (lista já vem DESC)
        const ordenados = [...abertos, ...pagos];

        if (ordenados.length === 0) {
          loadEl.outerHTML = '<div class="empty">Nenhum título encontrado</div>';
          return;
        }

        ordenados.forEach((t,i)=>{
          const sf = statusFatura(t);
          let tBody = mrow('Vencimento',t.vencimento)
                    + mrow('Valor','R$ '+(t.valor||t.valor_aberto||'—'))
                    + mrow('Status', sf.label, sf.cor)
                    + mrow('Origem', t.tipo_contrato==='avulso'?'Avulso':'Recorrente');

          // Desconto / acréscimo (juros+multa) + descrição — quando houver
          if (t.desconto)  tBody += mrow('Desconto', '− R$ '+t.desconto + (t.desconto_validade?' (válido até '+t.desconto_validade+')':''), 'verde');
          if (t.acrescimo) tBody += mrow('Acréscimo', '+ R$ '+t.acrescimo + (t.juros&&t.multa?' (juros + multa)':t.juros?' (juros)':' (multa)'), 'amarelo');
          if (t.valor_total) tBody += mrow('Valor total', 'R$ '+t.valor_total);
          if ((t.desconto||t.acrescimo) && t.obs) tBody += mrow('Descrição', t.obs);

          // PIX — mostrar sempre que tiver qr_code ou copia e cola
          const temPix = t.pix_copia_cola || t.qr_code;
          if (temPix) {
            let pixHtml = '<div class="pix-box"><div class="pix-label">⚡ PIX</div>';
            if (t.qr_code) pixHtml += '<img src="data:image/png;base64,' + t.qr_code + '" class="pix-qr">';
            if (t.pix_copia_cola) {
              pixHtml += '<div class="pix-code">' + t.pix_copia_cola + '</div>';
              pixHtml += '<button class="btn-sm btn-green" data-action="pix" data-p="' + t.pix_copia_cola + '">⚡ Copiar PIX</button>';
            } else {
              pixHtml += '<div style="font-size:10px;color:var(--tx3);margin-top:4px">PIX copia e cola indisponível nesta carteira</div>';
            }
            pixHtml += '</div>';
            tBody += pixHtml;
          }

          // Linha digitável
          if (t.linha_digitavel) {
            tBody += `<div style="margin:6px 0;padding:6px 8px;background:var(--bg3);border-radius:6px;border:1px solid var(--b)">
              <div style="font-size:9px;color:var(--tx3);font-family:var(--font-head);text-transform:uppercase;letter-spacing:.5px;margin-bottom:3px">Linha digitável</div>
              <div style="font-family:var(--font-mono);font-size:10px;color:var(--tx);word-break:break-all;line-height:1.5">${t.linha_digitavel}</div>
              <button class="btn-sm btn-gray" style="margin-top:6px" data-action="pix" data-p="${t.linha_digitavel}">📋 Copiar linha dig.</button>
            </div>`;
          }

          // Boleto — Demanda 1: quando NÃO comunicado ao banco, geração é opcional (botão)
          const emailBtn = '<button class="btn-sm btn-gray" data-action="enviar-boleto-email" data-p="' + t.id + '" data-p2="' + (d.cliente?.email||'') + '">✉ Enviar por e-mail</button>';
          if (t.status==='A' && t.comunicado_banco === false) {
            tBody += '<div class="boleto-aviso"><span class="ba-ic">⚠</span><span>Boleto ainda não comunicado ao banco — geração opcional</span></div>'
              + '<div class="btns" id="boleto-btns-' + t.id + '">'
              + '<button class="btn-sm btn-gray" data-action="boleto" data-p="' + t.id + '">📄 Gerar dados do boleto</button>'
              + '</div>';
          } else if (t.boleto_base64) {
            const blobUrl  = 'data:application/pdf;base64,' + t.boleto_base64;
            const fileName = 'boleto_' + (t.documento||t.id) + '.pdf';
            tBody += '<div class="btns" id="boleto-btns-' + t.id + '">'
              + '<a class="btn-sm btn-blue" href="' + blobUrl + '" download="' + fileName + '">📄 Baixar boleto PDF</a>'
              + emailBtn
              + '</div>';
          } else if (t.status==='A' && !temPix && !t.linha_digitavel) {
            tBody += '<div class="btns" id="boleto-btns-' + t.id + '">'
              + '<button class="btn-sm btn-gray" data-action="boleto" data-p="' + t.id + '">🔄 Tentar gerar boleto</button>'
              + emailBtn
              + '</div>';
          } else if (t.status==='A') {
            tBody += '<div class="btns" id="boleto-btns-' + t.id + '">'
              + emailBtn
              + '</div>';
          }

          const expandir = t.status==='A'; // abertos sempre expandidos
          const avulsoBadge = t.tipo_contrato==='avulso' ? ' '+badge('Avulso','cinza') : '';
          finHtml2+=item(`fin-${i}`,
            `<span class="item-title">R$ ${t.valor||'—'}</span><span class="item-sub">${t.vencimento||'—'} · ${sf.label}</span>`,
            tBody, expandir,
            badge(sf.label, sf.cor) + avulsoBadge);
        });
        loadEl.parentElement.innerHTML = finHtml2 || '<div class="empty">Sem títulos</div>';
      }).catch(()=>{
        // Fallback: exibir sem boleto/PIX
        const loadEl = document.getElementById('fin-loading');
        if (loadEl) {
          let finHtml2='';
          fin.titulos.forEach((t,i)=>{
            const vencido = t.status==='A'&&new Date(t.vencimento)<new Date();
            const sl=SF[t.status]||(vencido?'Vencido':'—');
            let tBody=mrow('Vencimento',t.vencimento)+mrow('Valor','R$ '+t.valor);
            tBody+=`<div class="btns"><button class="btn-sm btn-blue" data-action="boleto" data-p="${t.id}">📄 Ver boleto/PIX</button></div>`;
            finHtml2+=item(`fin-${i}`,`<span class="item-title">R$ ${t.valor}</span><span class="item-sub">${t.vencimento||'—'}</span>`,tBody,false,badge(vencido?'Vencido':sl,vencido?'vermelho':bc(sl)));
          });
          loadEl.parentElement.innerHTML=finHtml2;
        }
      }).catch(err => {
        // v1.7.7 — Se webhook caiu, renderiza com dados do lookup (sem boleto/PIX) em vez de mostrar "carregando" pra sempre
        console.warn('[FIN] Erro ao enriquecer títulos:', err);
        const loadEl = document.getElementById('fin-loading');
        if (!loadEl) return;
        const titulos = fin.titulos || [];
        if (titulos.length === 0) {
          loadEl.outerHTML = '<div class="empty">⚠ Erro ao carregar boletos. Tente recarregar a busca.</div>';
          return;
        }
        let finHtml2 = '<div style="background:rgba(255,180,0,.1); color:var(--y); padding:6px 10px; border-radius:6px; font-size:11px; margin-bottom:8px">⚠ Boletos/PIX indisponíveis (mostrando dados básicos)</div>';
        titulos.forEach((t,i)=>{
          const vencido = t.status==='A'&&new Date(t.vencimento)<new Date();
          const sl=SF[t.status]||(vencido?'Vencido':'—');
          let tBody=mrow('Vencimento',t.vencimento)+mrow('Valor','R$ '+t.valor);
          finHtml2+=item(`fin-${i}`,`<span class="item-title">R$ ${t.valor}</span><span class="item-sub">${t.vencimento||'—'}</span>`,tBody,false,badge(vencido?'Vencido':sl,vencido?'vermelho':bc(sl)));
        });
        loadEl.parentElement.innerHTML = finHtml2;
      });
    }
  }

  // ── OS ABERTAS ──
  let osAbHtml=d.os_abertas.length===0?'<div class="empty">Nenhuma OS em aberto</div>':'';
  d.os_abertas.forEach((o,i)=>{
    let b=mrow('Protocolo',o.protocolo)+mrow('Abertura',fmt(o.abertura))+mrow('Técnico',o.tecnico);
    if(o.diagnostico) b+=infoBox('Diagnóstico',o.diagnostico,'diag');
    if(o.mensagem) b+=infoBox('Mensagem',o.mensagem);
    if(o.mensagem_resposta) b+=infoBox('Atualização',o.mensagem_resposta,'resp');
    b+=`<div class="ozmap-os-section" style="margin-top:6px"></div>`; // resumo OZmap (preenchido após buscarOZmap)
    const labelAg = o.status_raw === 'AG' ? '🔄 Reagendar' : '📅 Agendar';
    b+=`<div class="btns">
      <button class="btn-sm btn-yellow" data-action="abrir-agendar" data-p="${o.id}" data-p2="${(o.assunto||'').replace(/"/g,'&quot;')}">${labelAg}</button>
    </div>`;
    const extraB=badge(o.status,bc(o.status))+' '+badge('🕐 SLA: '+slaLabel(o.status_sla),bcSLA(o.status_sla));
    osAbHtml+=item(`os-ab-${i}`,`<span class="item-title">#${o.id}</span><span class="item-sub">${o.assunto||'—'}</span>`,b,true,extraB);
  });
  elRes.innerHTML += card('os-ab','OS Abertas', d.os_abertas.length>0?[[d.os_abertas.length+' aberta(s)','amarelo']]:[], osAbHtml, d.os_abertas.length>0);

  // ── OS ENCERRADAS ──
  let osEnHtml=d.os_encerradas.length===0?'<div class="empty">Sem OS encerradas recentes</div>':'';
  d.os_encerradas.forEach((o,i)=>{
    let b=mrow('Protocolo',o.protocolo)+mrow('Abertura',fmt(o.abertura))+mrow('Fechamento',fmt(o.fechamento))+mrow('Técnico',o.tecnico);
    if(o.diagnostico) b+=infoBox('Diagnóstico',o.diagnostico,'diag');
    if(o.mensagem) b+=infoBox('Mensagem',o.mensagem);
    if(o.mensagem_resposta) b+=infoBox('Encerramento',o.mensagem_resposta,'resp');
    osEnHtml+=item(`os-en-${i}`,`<span class="item-title">#${o.id}</span><span class="item-sub">${o.assunto||'—'}</span>`,b,false,badge('Finalizada','verde'));
  });
  elRes.innerHTML += card('os-en',`OS Encerradas (${d.os_encerradas.length})`, [], osEnHtml, false);

  // ── COMODATOS ──
  if (d.comodatos?.length>0) {
    let comHtml=d.comodatos.map((co,i)=>{
      // v1.7.6 — tipo já vem do workflow enriquecido
      const tipoBadge = co.tipo ? badge(co.tipo, 'cinza') + ' ' : '';
      let b=mrow('Equipamento',  co.produto||co.nome_produto||co.descricao_produto||co.nome)
           +mrow('Tipo',         co.tipo||null)
           +mrow('Descrição',    co.descricao||co.obs||co.observacao||null)
           +mrow('Modelo',       co.modelo||co.nome_modelo||null)
           +mrow('Serial',       co.serial||co.numero_serie||co.sn||null)
           +mrow('MAC',          co.mac||co.mac_address||null)
           +mrow('Patrimônio',   co.patrimonio||co.num_patrimonio||co.id_patrimonio||null)
           +mrow('Entrega',      fmt(co.entrega||co.data_entrega||null))
           +mrow('Devolução',    fmt(co.devolucao||co.data_devolucao||null));
      const titulo=co.produto||co.nome_produto||('Equip. #'+co.id);
      return item(`com-${i}`,`<span class="item-title">${titulo}</span>`,b,false,tipoBadge + badge('Comodato','azul'));
    }).join('');
    elRes.innerHTML += card('comodatos',`Comodatos (${d.comodatos.length})`,[['Equipamentos','azul']],comHtml,false);
  }

  // ── CARDS EXTRAS — carregamento lazy ──
  elRes.innerHTML += card('tickets','Tickets de Atendimento',[],
    `<div id="tickets-content"><div class="lazy-load" data-load="tickets">📂 Clique para carregar tickets do cliente</div></div>`, false);

  elRes.innerHTML += card('hist-contrato','Histórico do Contrato',[],
    `<div id="hist-content"><div class="lazy-load" data-load="historico">📋 Clique para carregar histórico</div></div>`, false);

  elRes.innerHTML += card('negociacoes','Negociações CRM',[],
    `<div id="negoc-content"><div class="lazy-load" data-load="negociacoes">🤝 Clique para carregar negociações</div></div>`, false);

  elRes.innerHTML += card('histsz','Histórico SZ Chat',[],
    `<div id="histsz-content"><div class="lazy-load" data-load="histsz">💬 Clique para carregar conversas do SZ Chat</div></div>`, false);

  elRes.innerHTML += card('produtos-contrato','Produtos do Contrato',[],
    `<div id="prod-content"><div class="lazy-load" data-load="produtos">📦 Clique para carregar produtos</div></div>`, false);

  elRes.innerHTML += card('tv-sva','TV / SVA',[],
    `<div id="tvsva-content"><div class="lazy-load" data-load="tvsva">📺 Clique para carregar TV/SVA</div></div>`, false);

  setState('result');

  // v1.7.5 — Mostra só os cards da aba 'geral' por padrão
  abaAtual = 'geral';
  document.querySelectorAll('.card[data-tab]').forEach(card => {
    card.style.display = card.getAttribute('data-tab') === 'geral' ? '' : 'none';
  });
  document.querySelectorAll('.tab-btn').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-tab-target') === 'geral');
  });

  // Carregar OLT Cloud em paralelo
  // OLT primeiro (sinal em tempo real = prioridade); OZmap (estático) só depois,
  // pra não competir com o OLT pelas conexões do mesmo n8n.
  if (d.logins?.length>0) {
    buscarOLT(d.logins)
      .catch(e=>console.warn('OLT:',e))
      .finally(()=>{ buscarOZmap(d.logins).catch(e=>console.warn('OZmap:',e)); });
  }

  // Log
  Logger.registrarLog(sessaoAtual,'CONSULTA_CONTRATO',{
    contrato_id:d.contrato_id, cliente_nome:cl.nome, cliente_id:cl.id,
    detalhes:{plano:c.plano,status:c.status}
  });
}

// ── Lazy load dos cards extras (fallback se usuário clicar manual) ─────
document.addEventListener('click', async e => {
  const lazy = e.target.closest('.lazy-load');
  if (!lazy) return;
  const tipo = lazy.getAttribute('data-load');
  if (!tipo||!dadosAtual) return;
  // v1.7.5 — marca o body do card como loaded pra não disparar de novo na troca de aba
  const card = lazy.closest('.card-body');
  if (card) card.dataset.loaded = 'true';
  lazy.textContent = '⏳ Carregando...';
  try {
    if (tipo==='tickets')     await carregarTickets(lazy);
    if (tipo==='historico')   await carregarHistoricoContrato(lazy);
    if (tipo==='negociacoes') await carregarNegociacoes(lazy);
    if (tipo==='histsz')      await carregarHistSZ(lazy);
    if (tipo==='produtos')    await carregarProdutos(lazy);
    if (tipo==='tvsva')       await carregarTVSVA(lazy);
  } catch(e) {
    console.error('Lazy load erro:', tipo, e);
    if (lazy.parentElement) lazy.innerHTML=`❌ Erro: ${traduzirErro(e)}`;
    if (card) card.dataset.loaded = 'false';
  }
});

async function carregarTickets(el) {
  const cl = dadosAtual.cliente;
  // Buscar por id_cliente
  const res = await ixcGet('su_ticket',{
    qtype:'su_ticket.id_cliente', query:String(cl.id),
    oper:'=', page:'1', rp:'5',
    sortname:'su_ticket.id', sortorder:'desc'
  });
  const tickets = res?.registros||[];
  if (!tickets.length) {
    if (el.parentElement) el.parentElement.innerHTML=`<div class="empty">Nenhum ticket encontrado</div>`;
    return;
  }

  // v1.7.6 — Buscar descrição de cada assunto único (em paralelo)
  const idsAssunto = [...new Set(tickets.map(t => t.id_assunto).filter(Boolean))];
  const mapaAssunto = {};
  if (idsAssunto.length > 0) {
    await Promise.all(idsAssunto.map(async idA => {
      try {
        // v1.8.4 — su_ticket_assunto não é exposto na API; o assunto do ticket vive em su_oss_assunto
        const ra = await ixcGet('su_oss_assunto', {
          qtype: 'su_oss_assunto.id', query: String(idA),
          oper: '=', page: '1', rp: '1',
          sortname: 'su_oss_assunto.id', sortorder: 'asc'
        });
        const a = ra?.registros?.[0];
        if (a) mapaAssunto[idA] = a.assunto || a.descricao || a.nome || ('Assunto #'+idA);
      } catch(e) { /* fallback abaixo */ }
    }));
  }

  const STATUS={A:'Aberto',F:'Finalizado',C:'Cancelado',R:'Respondido',P:'Pendente',E:'Encaminhado'};
  let html=tickets.map((t,i)=>{
    const sl=STATUS[t.status]||t.status;
    // Prioridade: descrição vinda do lookup, depois campos que o IXC pode mandar
    const assunto = mapaAssunto[t.id_assunto] || t.titulo || t.assunto || t.nome_assunto || t.descricao_assunto || ('Assunto #'+(t.id_assunto||t.id));
    let b=mrow('Assunto',   assunto)
         +mrow('Abertura',  fmt(t.data_abertura))
         +mrow('Fechamento',fmt(t.data_fechamento))
         +mrow('Setor',     t.nome_setor)
         +mrow('Atendente', t.nome_atendente||t.nome_colaborador);
    if(t.descricao||t.mensagem)         b+=infoBox('Descrição',  t.descricao||t.mensagem);
    if(t.resposta||t.mensagem_resposta) b+=infoBox('Resposta',   t.resposta||t.mensagem_resposta,'resp');
    return item(`tkt-${i}`,`<span class="item-title">#${t.id} — ${assunto}</span>`,b,i===0,badge(sl,bc(sl)));
  }).join('');
  if (el.parentElement) el.parentElement.innerHTML=html;
}

// ── Histórico SZ Chat (conversas migradas do SZ Chat; Supabase via n8n) ──
function _histszDigits(v){ return (v||'').replace(/\D/g,''); }
function _histszValores(cl){
  // Identificadores do cliente p/ localizar as conversas. O CPF é a âncora
  // estável (não muda se o cliente trocar de número); os telefones cobrem o
  // resto. Gera variações de telefone com/sem o DDI 55.
  const out = new Set();
  const cpf = _histszDigits(cl && (cl.cpf || cl.cpf_cnpj));
  if (cpf.length === 11 || cpf.length === 14) out.add(cpf);
  [cl && cl.whatsapp, cl && cl.celular, cl && cl.telefone].forEach(t => {
    const d = _histszDigits(t);
    if (d.length < 8) return;
    out.add(d);
    if (d.startsWith('55')) out.add(d.slice(2)); else out.add('55' + d);
  });
  return [...out];
}
function _histszFmt(s){ try { return new Date(s).toLocaleString('pt-BR'); } catch(_) { return s || ''; } }

async function carregarHistSZ(el) {
  const container = document.getElementById('histsz-content') || el?.parentElement;
  if (!container) return;
  const cl = dadosAtual?.cliente;
  const contratoAberto = String(dadosAtual?.contrato?.id || dadosAtual?.contrato_id || '');
  const valores = _histszValores(cl);
  if (!valores.length) { container.innerHTML = '<div class="empty">Sem CPF/telefone do cliente para buscar</div>'; return; }
  container.innerHTML = '<div class="empty">⏳ Buscando conversas do SZ Chat...</div>';

  let convs = [];
  try {
    const r = await fetch(WEBHOOK_HISTSZ, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acao: 'conversas', valores, cliente_id: cl?.id, token: sessaoAtual?.token })
    });
    convs = await r.json();
    if (!Array.isArray(convs)) convs = convs?.conversas || [];
  } catch(e) { container.innerHTML = `❌ Erro ao buscar: ${e.message}`; return; }

  if (!convs.length) { container.innerHTML = '<div class="empty">Nenhuma conversa do SZ Chat encontrada para este cliente</div>'; return; }

  // markup de uma conversa (classe .histsz-conv p/ abrir mensagens)
  const convCard = (c) => `<div class="histsz-conv" data-prot="${c.protocolo}" style="border:1px solid rgba(128,128,128,.25);border-radius:8px;padding:8px;margin-bottom:6px;cursor:pointer">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        ${badge(c.canal || '—', bc(c.canal))}${c.assunto ? ' ' + badge(c.assunto, 'azul') : ''}${(contratoAberto && Array.isArray(c.contratos) && c.contratos.map(String).includes(contratoAberto)) ? ' ' + badge('deste contrato', 'verde') : ''}
        <b>#${c.protocolo}</b>
        <span style="margin-left:auto;font-size:11px;color:var(--tx2)">${_histszFmt(c.inicio)}</span>
      </div>
      <div style="font-size:11px;color:var(--tx2);margin-top:4px">
        ${c.qtd_mensagens || 0} msgs · cliente ${c.msgs_cliente || 0} · atend. ${c.msgs_atendente || 0}${c.qtd_midia ? ` · 📎 ${c.qtd_midia}` : ''}
      </div>
      <div class="histsz-msgs" id="histsz-msgs-${c.protocolo}" style="display:none;margin-top:8px"></div>
    </div>`;

  // cabeçalho colapsável genérico
  const grpHtml = (titulo, count, inner, aberto, nivel) => {
    const est = nivel === 0 ? 'font-weight:600;border-bottom:1px solid rgba(128,128,128,.2)' : 'color:var(--tx2)';
    return `<div class="histsz-grp">
      <div class="histsz-h" style="cursor:pointer;padding:${nivel===0?'4px':'3px'} 2px;${est}"><span class="histsz-chev">${aberto?'▾':'▸'}</span> ${titulo} <span style="color:var(--tx2);font-weight:400">(${count})</span></div>
      <div class="histsz-body" style="display:${aberto?'block':'none'};margin-left:6px;margin-top:4px">${inner}</div>
    </div>`;
  };

  let modo = 'data'; // 'data' | 'assunto'

  const renderData = () => {
    const g = {};
    convs.forEach(c => { const d=new Date(c.inicio); const ano=isNaN(d.getTime())?'—':String(d.getFullYear()); const mk=isNaN(d.getTime())?'—':`${ano}-${String(d.getMonth()+1).padStart(2,'0')}`; (g[ano]=g[ano]||{}); (g[ano][mk]=g[ano][mk]||[]).push(c); });
    const nomeMes=(mk)=>{ if(mk==='—')return 'Sem data'; const [y,m]=mk.split('-'); return new Date(Number(y),Number(m)-1,1).toLocaleString('pt-BR',{month:'long'}).replace(/^./,s=>s.toUpperCase())+' '+y; };
    const anos=Object.keys(g).sort((a,b)=>b.localeCompare(a));
    let h='';
    anos.forEach((ano,ai)=>{
      const meses=Object.keys(g[ano]).sort((a,b)=>b.localeCompare(a));
      const totAno=meses.reduce((s,mk)=>s+g[ano][mk].length,0);
      let inner='';
      meses.forEach((mk,mi)=>{ inner += grpHtml(nomeMes(mk), g[ano][mk].length, g[ano][mk].map(convCard).join(''), ai===0&&mi===0, 1); });
      h += grpHtml(ano, totAno, inner, ai===0, 0);
    });
    return h;
  };

  const renderAssunto = () => {
    const g = {};
    convs.forEach(c => { const a=c.assunto||'Outros'; (g[a]=g[a]||[]).push(c); });
    const chaves=Object.keys(g).sort((a,b)=>{ if(a==='Outros')return 1; if(b==='Outros')return -1; return g[b].length-g[a].length; });
    let h='';
    chaves.forEach((a,ai)=>{
      const lista=g[a].slice().sort((x,y)=>String(y.inicio).localeCompare(String(x.inicio)));
      h += grpHtml(a, lista.length, lista.map(convCard).join(''), ai===0, 0);
    });
    return h;
  };

  const attachListeners = () => {
    container.querySelectorAll('.histsz-h').forEach(h => {
      h.addEventListener('click', () => {
        const body = h.nextElementSibling; if (!body) return;
        const chev = h.querySelector('.histsz-chev');
        const open = body.style.display !== 'none';
        body.style.display = open ? 'none' : 'block';
        if (chev) chev.textContent = open ? '▸' : '▾';
      });
    });
    container.querySelectorAll('.histsz-conv').forEach(div => {
      div.addEventListener('click', async (ev) => {
        if (ev.target.closest('.histsz-msgs')) return;
        const prot = div.getAttribute('data-prot');
        const box = document.getElementById('histsz-msgs-' + prot);
        if (!box) return;
        if (box.style.display !== 'none') { box.style.display = 'none'; return; }
        box.style.display = 'block';
        if (box.dataset.loaded === 'true') return;
        box.innerHTML = '<div class="empty">⏳ Carregando mensagens...</div>';
        try {
          const r = await fetch(WEBHOOK_HISTSZ, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ acao: 'mensagens', protocolo: prot, token: sessaoAtual?.token })
          });
          let msgs = await r.json();
          if (!Array.isArray(msgs)) msgs = msgs?.mensagens || [];
          box.dataset.loaded = 'true';
          if (!msgs.length) { box.innerHTML = '<div class="empty">Sem mensagens</div>'; return; }
          box.innerHTML = msgs.map(m => {
            const who = m.remetente || '—';
            const txt = (m.mensagem || '').replace(/<br\s*\/?>/gi, ' ');
            const indisp = (m.tem_midia && !m.midia_url) ? ` ${badge('📎 ' + (m.midia_tipo || 'mídia') + ' · indisponível', 'cinza')}` : '';
            let anexo = '';
            if (m.midia_url) {
              anexo = (m.midia_tipo === 'images')
                ? `<div style="margin-top:4px"><a href="${m.midia_url}" target="_blank" rel="noopener"><img src="${m.midia_url}" style="max-width:180px;max-height:180px;border-radius:6px"></a></div>`
                : `<div style="margin-top:4px"><a href="${m.midia_url}" target="_blank" rel="noopener">📎 abrir ${m.midia_tipo || 'anexo'}</a></div>`;
            }
            return `<div style="border-left:3px solid ${who==='cliente'?'#22c55e':who==='atendente'?'#00c4ff':'#888'};padding:2px 8px;margin:3px 0">
              <div style="font-size:10px;color:var(--tx2)">${_histszFmt(m.data_hora)} · ${who}${indisp}</div>
              <div style="font-size:12px">${txt}${anexo}</div>
            </div>`;
          }).join('');
        } catch(e) { box.innerHTML = `❌ ${e.message}`; }
      });
    });
  };

  const render = () => {
    const btn = (id, txt) => `<button class="histsz-modo" data-modo="${id}" style="flex:1;padding:5px 6px;border:1px solid rgba(128,128,128,.3);border-radius:6px;cursor:pointer;font-size:11px;background:${modo===id?'#00c4ff':'transparent'};color:${modo===id?'#00141f':'inherit'};font-weight:${modo===id?'600':'400'}">${txt}</button>`;
    const head = `<div style="display:flex;gap:6px;margin-bottom:8px">${btn('data','📅 Ano/Mês')}${btn('assunto','🏷️ Assunto')}</div>
      <div style="font-size:11px;color:var(--tx2);margin-bottom:6px">Histórico do cliente · todos os contratos · ${convs.length} conversa(s)</div>`;
    container.innerHTML = head + (modo === 'data' ? renderData() : renderAssunto());
    container.querySelectorAll('.histsz-modo').forEach(b => b.addEventListener('click', () => { modo = b.getAttribute('data-modo'); render(); }));
    attachListeners();
  };

  render();
}

async function carregarHistoricoContrato(el) {
  // Salvar referência ao container ANTES de qualquer await
  const container = document.getElementById('hist-content') || el?.parentElement;
  if (!container) return;

  if (!dadosAtual?.contrato_id) {
    container.innerHTML = '<div class="empty">Sem dados de contrato</div>';
    return;
  }

  const cid = String(dadosAtual.contrato_id);

  let hist = [];
  // Mostrar loading
  container.innerHTML = '<div class="empty">⏳ Buscando histórico...</div>';

  // Tentativa 1: filtrar por id_contrato (v1.7.6 — aumentado pra 30 registros)
  try {
    const r1 = await ixcGet('cliente_contrato_historico', {
      qtype: 'cliente_contrato_historico.id_contrato',
      query: cid, oper: '=', page: '1', rp: '30',
      sortname: 'cliente_contrato_historico.id', sortorder: 'desc'
    });
    console.log('[HIST] id_contrato → total:', r1?.total, 'regs:', r1?.registros?.length);
    if (r1?.registros?.length) hist = r1.registros;
  } catch(e) { console.warn('[HIST] erro 1:', e.message); }

  // Tentativa 2: filtrar por id_cliente_contrato
  if (!hist.length) {
    try {
      const r2 = await ixcGet('cliente_contrato_historico', {
        qtype: 'cliente_contrato_historico.id_cliente_contrato',
        query: cid, oper: '=', page: '1', rp: '30',
        sortname: 'cliente_contrato_historico.id', sortorder: 'desc'
      });
      if (r2?.registros?.length) hist = r2.registros;
    } catch(e) { console.warn('[HIST] erro 2:', e.message); }
  }

  // Reduzir ao mês passado e atual
  const _iniHist = new Date(); _iniHist.setDate(1); _iniHist.setMonth(_iniHist.getMonth()-1); _iniHist.setHours(0,0,0,0);
  hist = hist.filter(h => {
    const raw = (h.data || h.data_alteracao || '').toString().replace(' ','T');
    const dt = new Date(raw);
    return !isNaN(dt.getTime()) && dt >= _iniHist;
  });

  if (!hist.length) {
    container.innerHTML = '<div class="empty">Sem alterações no mês passado/atual</div>';
    return;
  }

  function buildHistItem(h,i) {
    const data    = fmt(h.data||h.data_alteracao)||'—';
    const tipo    = h.tipo||h.tipo_historico||h.acao||null;
    const resp    = h.nome_usuario||h.usuario||h.responsavel||h.nome_responsavel||null;
    const campo   = h.campo||h.descricao||null;
    const antes   = h.valor_anterior||h.antes||null;
    const depois  = h.valor_novo||h.depois||null;
    const hist_tx = h.historico||h.texto||h.mensagem||null;
    let b = mrow('Data', data)
          + mrow('Tipo', tipo)
          + mrow('Responsável', resp)
          + mrow('Campo', campo)
          + mrow('Antes', antes)
          + mrow('Depois', depois);
    if (hist_tx) b += infoBox('Histórico', hist_tx);
    const sub = campo || tipo || 'Alteração';
    return item(`hist-${i}`, `<span class="item-title">${data}</span><span class="item-sub">${sub}</span>`, b, false, '');
  }

  container.innerHTML = hist.map(buildHistItem).join('');
}

async function carregarNegociacoes(el) {
  const cl = dadosAtual.cliente;
  const res = await ixcGet('crm_negociacoes',{
    qtype:'crm_negociacoes.id_cliente', query:String(cl.id),
    oper:'=', page:'1', rp:'10',
    sortname:'crm_negociacoes.id', sortorder:'desc'
  });
  const negs = res?.registros||[];
  if (!negs.length) { el.parentElement.innerHTML='<div class="empty">Nenhuma negociação</div>'; return; }
  let html=negs.map((n,i)=>{
    let b=mrow('Data',fmt(n.data))+mrow('Status',n.status,bc(n.status))
         +mrow('Situação', n.descricao_status||n.status_descricao||n.situacao||null)
         +mrow('Plano',n.nome_plano)+mrow('Atendente',n.nome_atendente);
    if(n.observacao||n.descricao) b+=infoBox('Observação',n.observacao||n.descricao);
    return item(`neg-${i}`,`<span class="item-title">${n.nome_plano||'#'+n.id}</span><span class="item-sub">${fmt(n.data)||'—'}</span>`,b,i===0,badge(n.status,bc(n.status)));
  }).join('');
  el.parentElement.innerHTML=html;
}

async function carregarProdutos(el) {
  const res = await ixcGet('vd_contratos_produtos',{
    qtype:'vd_contratos_produtos.id_contrato', query:String(dadosAtual.contrato_id),
    oper:'=', page:'1', rp:'20',
    sortname:'vd_contratos_produtos.id', sortorder:'asc'
  });
  const prods = res?.registros||[];
  if (!prods.length) { el.parentElement.innerHTML='<div class="empty">Nenhum produto</div>'; return; }
  let html=prods.map((p,i)=>{
    let b=mrow('Produto',p.descricao||p.nome_produto)+mrow('Quantidade',p.quantidade)
         +mrow('Valor unit.',p.valor_unitario?'R$ '+p.valor_unitario:null)
         +mrow('Valor total',p.valor_total?'R$ '+p.valor_total:null)
         +mrow('Status',p.status,bc(p.status));
    return item(`prod-${i}`,`<span class="item-title">${p.descricao||p.nome_produto||'Produto #'+p.id}</span>`,b,false,p.valor_total?badge('R$ '+p.valor_total,'cinza'):'');
  }).join('');
  el.parentElement.innerHTML=html;
}

async function carregarTVSVA(el) {
  // v1.7.5 — proteger contra elemento removido do DOM durante carregamento
  if (!el || !el.parentElement) {
    console.warn('[IXC] carregarTVSVA: elemento alvo não está mais no DOM, abortando');
    return;
  }
  const cl  = dadosAtual.cliente;
  const cid = String(dadosAtual.contrato_id);
  const clid = String(cl.id);

  // Tentar múltiplos campos possíveis em sequência
  async function buscarTV() {
    const tentativas = [
      {qtype:'tv_usuarios.id_cliente_contrato', query:cid},
      {qtype:'tv_usuarios.id_contrato',         query:cid},
      {qtype:'tv_usuarios.id_cliente',          query:clid},
    ];
    for (const t of tentativas) {
      try {
        const r = await ixcGet('tv_usuarios', {...t, oper:'=', page:'1', rp:'10', sortname:'tv_usuarios.id', sortorder:'asc'});
        if (r?.registros?.length) return r.registros;
        if (r?.total > 0)         return r.registros || [];
      } catch(e) {}
    }
    return [];
  }

  async function buscarSVA() {
    const tentativas = [
      {qtype:'sva_usuarios.id_cliente_contrato', query:cid},
      {qtype:'sva_usuarios.id_contrato',         query:cid},
      {qtype:'sva_usuarios.id_cliente',          query:clid},
    ];
    for (const t of tentativas) {
      try {
        const r = await ixcGet('sva_usuarios', {...t, oper:'=', page:'1', rp:'10', sortname:'sva_usuarios.id', sortorder:'asc'});
        if (r?.registros?.length) return r.registros;
        if (r?.total > 0)         return r.registros || [];
      } catch(e) {}
    }
    return [];
  }

  const [tvs, svas] = await Promise.all([buscarTV(), buscarSVA()]);

  if (!tvs.length&&!svas.length) { el.parentElement.innerHTML='<div class="empty">Nenhum serviço TV/SVA</div>'; return; }

  let html='';
  if (tvs.length>0) {
    html+=secT('TV');
    html+=tvs.map((t,i)=>{
      let b=mrow('Login',      t.login||t.usuario||t.login_tv)
           +mrow('Senha',      t.senha||t.password)
           +mrow('Status',     t.status,bc(t.status))
           +mrow('Plataforma', t.descricao_plataforma||t.plataforma||t.nome_plataforma||null)
           +mrow('Plano',      t.nome_plano||t.descricao_plano||t.plano)
           +mrow('Servidor',   t.servidor||t.host||null)
           +mrow('Validade',   fmt(t.data_validade||t.validade||null))
           +mrow('Observação', t.obs||t.observacao||null);
      const titulo=t.login||t.usuario||t.login_tv||('TV #'+t.id);
      return item(`tv-${i}`,`<span class="item-title">${titulo}</span>`,b,i===0,badge(t.status,bc(t.status)));
    }).join('');
  }
  if (svas.length>0) {
    html+=secT('SVA');
    html+=svas.map((s,i)=>{
      let b=mrow('Login',   s.login||s.usuario)
           +mrow('Senha',   s.senha||s.password)
           +mrow('Status',  s.status,bc(s.status))
           +mrow('Serviço', s.nome_sva||s.descricao||s.id_sva)
           +mrow('Validade',fmt(s.data_validade||null));
      return item(`sva-${i}`,`<span class="item-title">${s.nome_sva||s.login||'SVA #'+s.id}</span>`,b,false,badge(s.status,bc(s.status)));
    }).join('');
  }
  // v1.7.5 — revalida antes de escrever (pode ter sido removido durante o await)
  if (!el.parentElement) return;
  el.parentElement.innerHTML=html;
}

// ── Boleto / PIX ──────────────────────────────
window.carregarBoleto = async function(titulo_id, idx) {
  const container = document.getElementById(`boleto-btns-${titulo_id}`);
  const btn = container ? container.querySelector('button[data-action="boleto"]') : null;
  if (btn) { btn.textContent='⏳ Buscando...'; btn.disabled=true; }
  try {
    const [resBol,resPix] = await Promise.allSettled([
      fetch(WEBHOOK_ACOES,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({acao:'boleto',titulo_id:String(titulo_id),token:sessaoAtual?.token})}).then(r=>r.json()),
      fetch(WEBHOOK_ACOES,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({acao:'pix',titulo_id:String(titulo_id),token:sessaoAtual?.token})}).then(r=>r.json())
    ]);
    // v1.8.4 — formato atual do webhook: boleto_base64 / raw.linha_digitavel / pix_copia_cola / qr_code
    const bol = resBol.status==='fulfilled' ? resBol.value : null;
    const pix = resPix.status==='fulfilled' ? resPix.value : null;
    const base64 = bol?.boleto_base64 || null;
    const linha  = bol?.raw?.linha_digitavel || bol?.raw?.registros?.[0]?.linha_digitavel || null;
    const email  = dadosAtual?.cliente?.email || '';

    let html='';
    if (base64) {
      const blobUrl = 'data:application/pdf;base64,' + base64;
      html += `<a class="btn-sm btn-blue" href="${blobUrl}" download="boleto_${titulo_id}.pdf">📄 Baixar boleto PDF</a>`;
    }
    if (linha) {
      html += `<div style="margin:6px 0;padding:6px 8px;background:var(--bg3);border-radius:6px;border:1px solid var(--b)">
        <div style="font-size:9px;color:var(--tx3);font-family:var(--font-head);text-transform:uppercase;letter-spacing:.5px;margin-bottom:3px">Linha digitável</div>
        <div style="font-family:var(--font-mono);font-size:10px;color:var(--tx);word-break:break-all;line-height:1.5">${linha}</div>
        <button class="btn-sm btn-gray" style="margin-top:6px" data-action="pix" data-p="${linha}">📋 Copiar linha dig.</button>
      </div>`;
    }
    if (pix?.pix_copia_cola) html+=`<button class="btn-sm btn-green" data-action="pix" data-p="${pix.pix_copia_cola}">⚡ Copiar PIX</button>`;
    if (pix?.qr_code) html+=`<div style="margin-top:8px"><img src="data:image/png;base64,${pix.qr_code}" style="width:120px;height:120px;border-radius:6px"></div>`;
    if (!base64 && !linha && !pix?.pix_copia_cola) html='<div style="color:var(--y);font-size:11px;margin-bottom:6px">Boleto/PIX não disponível para este título</div>';
    html += `<button class="btn-sm btn-gray" data-action="enviar-boleto-email" data-p="${titulo_id}" data-p2="${email}">✉ Enviar por e-mail</button>`;

    if (container) container.innerHTML=html;
  } catch(e) {
    if (container) container.innerHTML='<div style="color:#e05252;font-size:11px">Erro ao carregar boleto</div>';
  }
};

// ── OLT Cloud ─────────────────────────────────
function atualizarOLTStatus(msg,cor) {
  document.querySelectorAll('.olt-section').forEach(el=>{
    el.innerHTML=`<div class="sec-title">OLT Cloud</div><div class="olt-status-msg ${cor||'cinza'}">${msg}</div>`;
  });
}

// fmtOLT já declarada no topo (dedup v1.6)

// ── Rede OZmap (Fase 1 — leitura: CTO, porta, drop real, coords) ──
function secTOZ(){ return '<div class="sec-title">Rede (OZmap)</div>'; }
function renderOZmapHTML(d) {
  const cx = d.caixa || {};
  const tipoB = cx.tipo ? ' ' + badge(cx.tipo, 'azul') : '';
  const implB = ' ' + (cx.implantada ? badge('Implantada','verde') : badge('Planejada','amarelo'));
  let h = secTOZ();
  h += mrow('Caixa (CTO)', (cx.nome || '—') + tipoB + implB);
  h += mrow('Porta',     d.porta != null ? String(d.porta) : null);
  h += mrow('Drop real', d.drop_m != null ? (d.drop_m + ' m') : null);
  if (d.onu && (d.onu.serial || d.onu.pppoe)) h += mrow('ONU (OZmap)', [d.onu.serial, d.onu.pppoe].filter(Boolean).join(' · '));
  if (d.endereco) h += mrow('Endereço', d.endereco);
  const cc = Array.isArray(d.coords_cliente) ? d.coords_cliente : null; // [lng, lat]
  const cb = (cx.coords && Array.isArray(cx.coords)) ? cx.coords : null; // [lng, lat]
  let btns = '';
  if (cc) btns += `<button class="btn-sm btn-blue" data-action="link" data-p="https://www.google.com/maps?q=${cc[1]},${cc[0]}">📍 Cliente no mapa</button>`;
  if (cb) btns += `<button class="btn-sm btn-gray" data-action="link" data-p="https://www.google.com/maps?q=${cb[1]},${cb[0]}">📦 Caixa no mapa</button>`;
  if (btns) h += `<div class="btns">${btns}</div>`;
  return h;
}
// Painel de alertas consolidado (leitura): bloqueado · OLT offline/sinal · sem OZmap.
// Lê o estado de dadosAtual; é chamado quando OLT/OZmap terminam (cada chamada reconstrói).
function _mosRenderAlertas(){
  const el=document.getElementById('results'); if(!el || !dadosAtual) return;
  const old=document.getElementById('pend-banner'); if(old) old.remove();
  const alertas=[]; // {cls, html, btn?}
  const logins = dadosAtual.logins||[];
  // Cliente bloqueado
  const stAcesso = dadosAtual.contrato && (dadosAtual.contrato.status_acesso || dadosAtual.contrato.status);
  if (stAcesso && !['Ativo','Disponível'].includes(stAcesso)) alertas.push({cls:'vermelho', html:'🔒 <b>Cliente bloqueado</b> ('+stAcesso+')'});
  // OLT: offline / sem energia / LOSS, ou sinal fraco
  const oc = dadosAtual._olt_cloud || {};
  logins.forEach(l=>{
    const o=oc[l.id]; if(!o) return;
    const nome=l.login||('#'+l.id);
    if (o.status && o.status!=='Online') alertas.push({cls:'vermelho', html:'🔴 <b>'+nome+'</b> — '+o.status});
    else if (o.sinal_onu!=null && isFinite(Number(o.sinal_onu)) && Number(o.sinal_onu) < CFG_SINAL.amarelo) alertas.push({cls:'amarelo', html:'📉 <b>'+nome+'</b> — sinal '+o.sinal_onu+' dBm (fraco)'});
  });
  // OZmap não mapeado
  (dadosAtual._oz_unmapped||[]).forEach(l=>alertas.push({cls:'amarelo', html:'🗺️ <b>'+(l.login||('#'+l.id))+'</b> — sem OZmap', btn:'<button class="btn-sm btn-blue" data-action="mapear-ozmap" data-p="'+l.id+'" data-p2="'+(l.login||'').replace(/"/g,'&quot;')+'">Mapear</button>'}));
  if(!alertas.length) return;
  const hasRed = alertas.some(a=>a.cls==='vermelho');
  const bc = hasRed?'var(--r)':'var(--y)';
  const bg = hasRed?'rgba(220,60,60,.12)':'rgba(245,158,11,.14)';
  const itens = alertas.map(a=>'<div style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--tx);padding:3px 0"><span style="flex:1">'+a.html+'</span>'+(a.btn||'')+'</div>').join('');
  const div=document.createElement('div'); div.id='pend-banner';
  div.style.cssText='background:'+bg+';border:1px solid '+bc+';border-left:4px solid '+bc+';border-radius:8px;padding:10px 12px;margin-bottom:10px';
  div.innerHTML='<div style="font-size:13px;font-weight:700;color:'+bc+';margin-bottom:4px">⚠ Pendências / alertas</div>'+itens;
  const osCard=document.getElementById('os-card-topo');
  if (osCard) el.insertBefore(div, osCard.nextSibling);
  else el.insertBefore(div, el.firstChild);
}
async function buscarOZmap(logins) {
  const resultados = new Array(logins.length).fill(null);
  const unmapped = [];
  await Promise.all(logins.map(async (l, i) => {
    const sec = document.getElementById('ozmap-' + i);
    try {
      const res = await fetch(WEBHOOK_OZMAP, {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ login_id: String(l.id), login: l.login || '', onu_mac: l.onu_mac || '' })
      });
      const d = await res.json();
      if (!d || d.ok === false) { if (sec) sec.innerHTML = secTOZ() + '<div class="olt-status-msg amarelo">⚠ OZmap indisponível</div>'; return; }
      if (!d.encontrado) {
        unmapped.push(l);
        if (sec) sec.innerHTML = secTOZ()
          + '<div class="olt-status-msg cinza">Login não mapeado no OZmap</div>'
          + '<div class="btns"><button class="btn-sm btn-blue" data-action="mapear-ozmap" data-p="'+String(l.id)+'" data-p2="'+(l.login||'').replace(/"/g,'&quot;')+'">🗺️ Mapear no OZmap</button></div>';
        return;
      }
      resultados[i] = d;
      if (dadosAtual) { dadosAtual._ozmap = dadosAtual._ozmap || {}; dadosAtual._ozmap[String(l.id)] = d; }
      if (sec) sec.innerHTML = renderOZmapHTML(d);
    } catch(e) {
      if (sec) sec.innerHTML = secTOZ() + '<div class="olt-status-msg amarelo">⚠ Erro ao consultar OZmap</div>';
    }
  }));
  // Resumo da rede dentro das OS abertas (mesma instalação física do contrato)
  const ozPrimeiro = resultados.find(r => r && r.encontrado);
  document.querySelectorAll('.ozmap-os-section').forEach(s => {
    if (ozPrimeiro) s.innerHTML = renderOZmapHTML(ozPrimeiro);
    else s.remove(); // sem dado no OZmap: não polui a OS
  });
  // Alertas no topo: guarda os não-mapeados e reconstrói o painel
  if (dadosAtual) dadosAtual._oz_unmapped = unmapped;
  _mosRenderAlertas();
}

// ═══════════════════════════════════════════════
// Fase 3 — Mapa p/ desenhar o drop no OZmap (SOMENTE LEITURA + desenho local;
// a gravação é um passo separado). Carrega Leaflet sob demanda.
// ═══════════════════════════════════════════════
let _ozEstado = null;
function _carregarLeaflet() {
  return new Promise(function(resolve, reject){
    if (window.L) { resolve(); return; }
    var css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';
    document.head.appendChild(css);
    var s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
    s.onload = function(){ resolve(); };
    s.onerror = function(){ reject(new Error('Falha ao carregar o mapa (Leaflet)')); };
    document.head.appendChild(s);
  });
}
function _ozStatus(txt){ var e=document.getElementById('ozmap-mapa-status'); if(e) e.textContent=txt; }
function _ozCoord(lat,lng){ var a=parseFloat(lat), b=parseFloat(lng); if(isFinite(a)&&isFinite(b)&&(a!==0||b!==0)&&Math.abs(a)<=90&&Math.abs(b)<=180) return [a,b]; return null; }
function _ozCoordStr(s){ if(!s) return null; var m=String(s).match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/); if(m){ var a=parseFloat(m[1]), b=parseFloat(m[2]); if(isFinite(a)&&isFinite(b)) return [a,b]; } return null; }
function _ozDist(aLat,aLng,bLat,bLng){ var R=6371000,dLat=(bLat-aLat)*Math.PI/180,dLng=(bLng-aLng)*Math.PI/180,s1=Math.sin(dLat/2),s2=Math.sin(dLng/2),a=s1*s1+Math.cos(aLat*Math.PI/180)*Math.cos(bLat*Math.PI/180)*s2*s2; return Math.round(2*R*Math.asin(Math.sqrt(a))); }
function _ozBuscarCTO(term){
  var st=_ozEstado; if(!st||!st.caixas) return; term=(term||'').trim().toUpperCase(); if(!term) return;
  var hit=st.caixas.filter(function(c){return c.coords && st.caixaMarkers && st.caixaMarkers[c.id];}).find(function(c){ return (c.nome||'').toUpperCase().indexOf(term)>=0; });
  if(!hit){ toast('CTO não encontrada: '+term,'err'); return; }
  try{ st.map.setView([hit.coords[1],hit.coords[0]],19); }catch(e){}
  var mk=st.caixaMarkers&&st.caixaMarkers[hit.id];
  if(mk){ try{ mk.openTooltip(); var r0=mk.options.radius,w0=mk.options.weight; mk.setStyle({radius:16,weight:5}); setTimeout(function(){try{mk.setStyle({radius:r0,weight:w0});}catch(e){}},1400); }catch(e){} }
}
function _ozRedesenhar(){
  var st=_ozEstado; if(!st||!st.map) return; var map=st.map;
  if (st.polyline){ map.removeLayer(st.polyline); st.polyline=null; }
  var pts=[];
  if (st.ctoSel && st.ctoSel.coords) pts.push([st.ctoSel.coords[1], st.ctoSel.coords[0]]);
  st.rota.forEach(function(p){ pts.push([p.lat,p.lng]); });
  if (st.cliente) pts.push([st.cliente.lat, st.cliente.lng]);
  if (pts.length>=2) st.polyline=L.polyline(pts,{color:'#00e676',weight:4}).addTo(map);
  _ozStatus('CTO: '+(st.ctoSel?st.ctoSel.nome:'— clique numa CTO')+' · postes: '+st.rota.length+' · cliente: '+(st.cliente?'✓ marcado':'— clique na casa'));
}
function _ozRecolorPostes(){
  var st=_ozEstado; if(!st||!st.posteMarkers) return;
  var naRota={}; st.rota.forEach(function(p){ naRota[p.id]=true; });
  Object.keys(st.posteMarkers).forEach(function(id){
    var m=st.posteMarkers[id];
    if (naRota[id]) m.setStyle({color:'#00e676',fillColor:'#00e676',radius:7,fillOpacity:.95});
    else m.setStyle({color:'#8aa4d0',fillColor:'#8aa4d0',radius:5,fillOpacity:.6});
  });
}
function _ozSelecionarCTO(cx, marker){
  var st=_ozEstado; if(!st) return;
  if (cx && cx.implantada===false) toast('⚠ "'+(cx.nome||'?')+'" é PLANEJADA (não implantada) — confirme se é a CTO real de campo','err');
  if (st._ctoMarker){ try{ st._ctoMarker.setStyle({radius:(st._ctoMarker._ozR||9),weight:2}); }catch(e){} }
  st.ctoSel=cx; st._ctoMarker=marker;
  if (marker){ try{ marker.setStyle({radius:12,weight:4}); }catch(e){} }
  _ozRedesenhar();
}
function _ozClicarPoste(p, marker){
  var st=_ozEstado; if(!st) return;
  if (!st.ctoSel){ toast('Clique na CTO de origem primeiro','err'); return; }
  if (st.rota.length && st.rota[st.rota.length-1].id===p.id) return; // evita duplicar em sequência
  st.rota.push({ id:p.id, lat:p.coords[1], lng:p.coords[0] });
  if (marker){ try{ marker.setStyle({color:'#00e676',fillColor:'#00e676',radius:7,fillOpacity:.95}); }catch(e){} }
  _ozRedesenhar();
}
function _ozSetCliente(latlng){
  var st=_ozEstado; if(!st) return;
  st.cliente={ lat:latlng.lat, lng:latlng.lng };
  if (st.clienteMarker){ try{ st.map.removeLayer(st.clienteMarker); }catch(e){} }
  st.clienteMarker=L.marker([latlng.lat,latlng.lng]).addTo(st.map).bindTooltip('Casa do cliente');
  _ozRedesenhar();
}
function _ozDesfazer(){
  var st=_ozEstado; if(!st) return;
  if (st.rota.length){ st.rota.pop(); _ozRecolorPostes(); _ozRedesenhar(); }
  else if (st.cliente){ st.cliente=null; if(st.clienteMarker){try{st.map.removeLayer(st.clienteMarker);}catch(e){} st.clienteMarker=null;} _ozRedesenhar(); }
}
function _ozLimpar(){
  var st=_ozEstado; if(!st) return;
  st.rota=[]; st.cliente=null;
  if(st.clienteMarker){try{st.map.removeLayer(st.clienteMarker);}catch(e){} st.clienteMarker=null;}
  _ozRecolorPostes(); _ozRedesenhar();
}
function fecharMapaOZmap(){
  var m=document.getElementById('ozmap-mapa-modal'); if(m) m.style.display='none';
  if (_ozEstado&&_ozEstado._fix){ window.removeEventListener('resize',_ozEstado._fix); window.removeEventListener('orientationchange',_ozEstado._fix); }
  if (_ozEstado&&_ozEstado.map){ try{_ozEstado.map.remove();}catch(e){} }
  _ozEstado=null;
}
function _ozSalvarPreview(){
  var st=_ozEstado; if(!st) return;
  if (!st.ctoSel){ toast('Selecione a CTO de origem (clique numa bolinha azul)','err'); return; }
  if (!st.cliente){ toast('Marque a casa do cliente (clique no mapa)','err'); return; }
  var drop_poles = st.rota.map(function(p){return p.id;});
  // ONU/conexão que o PWA já buscou (IXC + OLT Cloud) p/ preencher no OZmap
  var oltc = (dadosAtual && dadosAtual._olt_cloud && dadosAtual._olt_cloud[st.login_id]) || {};
  var loginObj = (dadosAtual && dadosAtual.logins ? dadosAtual.logins : []).find(function(x){ return String(x.id)===String(st.login_id); }) || {};
  var onu = {
    pppoe:  loginObj.login || st.login || null,
    serial: oltc.serial || null,
    mac:    loginObj.onu_mac || null
  };
  // potência da ONU vira potencyRead no OZ
  var potencia = (oltc.sinal_onu!=null ? oltc.sinal_onu : null);
  var payload = {
    acao:'criar',
    login_id:String(st.login_id),
    criado_por: (sessaoAtual && (sessaoAtual.usuario_nome || sessaoAtual.usuario_login)) || null,
    client:{ code:String(st.login_id), name:(dadosAtual&&dadosAtual.cliente&&dadosAtual.cliente.nome)||null },
    box: st.ctoSel.id,
    coords:[st.cliente.lng, st.cliente.lat],
    auto_connect:true,
    drop_poles: drop_poles,
    certificar: true,                 // estado de implantação → Certificado
    onu: onu,                         // preenche ONU (PPPoE/serial/MAC) no OZmap
    potencia: potencia,               // sinal da ONU → potencyRead
    endereco: (dadosAtual && ((dadosAtual.contrato && dadosAtual.contrato.endereco) || (dadosAtual.cliente && dadosAtual.cliente.endereco))) || null,
    cep:      (dadosAtual && dadosAtual.cliente && dadosAtual.cliente.cep) || null
  };
  console.log('[OZmap criar payload]', payload);
  var podeGravar = true; // liberado geral — cria para qualquer login não mapeado
  var ov=document.createElement('div');
  ov.style.cssText='position:fixed;inset:0;z-index:500;background:rgba(0,0,0,.78);display:flex;align-items:center;justify-content:center;padding:16px';
  ov.innerHTML='<div style="background:var(--bg2);border:1px solid var(--b2);border-radius:10px;padding:18px;max-width:380px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.6)">'
    +'<h3 style="font-family:var(--font-head);color:var(--acc);margin-bottom:10px">📋 Revisão — criar no OZmap</h3>'
    +'<div style="font-size:12px;color:var(--tx);line-height:1.8">'
    +'CTO: <strong>'+st.ctoSel.nome+'</strong><br>'
    +'Postes no caminho: <strong>'+drop_poles.length+'</strong><br>'
    +'Cliente (code): <strong>'+st.login_id+'</strong><br>'
    +'Coords: <strong>'+st.cliente.lat.toFixed(6)+', '+st.cliente.lng.toFixed(6)+'</strong><br>'
    +'ONU: <strong>'+([onu.pppoe,onu.serial,onu.mac].filter(Boolean).join(' · ')||'—')+'</strong><br>'
    +'Endereço: <strong>'+((payload.endereco||'—'))+'</strong><br>'
    +'Potência: <strong>'+(potencia!=null?potencia+' dBm':'—')+'</strong><br>'
    +'Estado: <strong>Certificado</strong>'
    +'</div>'
    +'<div style="font-size:10px;color:var(--y);margin:12px 0">⚠ Ao confirmar, <strong>CRIA de verdade</strong> no OZmap. Dá pra desfazer logo em seguida.</div>'
    +'<div id="oz-prev-msg" style="font-size:11px;margin:4px 0;min-height:14px"></div>'
    +'<div style="display:flex;gap:8px;justify-content:flex-end" id="oz-prev-btns">'
    +'<button class="btn-sm btn-gray" id="oz-prev-fechar">Fechar</button>'
    +(podeGravar?'<button class="btn-sm btn-blue" id="oz-prev-criar">✅ Criar no OZmap</button>':'')
    +'</div></div>';
  document.body.appendChild(ov);
  var fechar=function(){ ov.remove(); };
  ov.querySelector('#oz-prev-fechar').onclick=fechar;
  ov.addEventListener('click', function(e){ if(e.target===ov) fechar(); });
  var msg=ov.querySelector('#oz-prev-msg');
  var btnCriar=ov.querySelector('#oz-prev-criar');
  if (btnCriar) btnCriar.onclick=async function(){
    btnCriar.disabled=true; btnCriar.textContent='⏳ Criando...'; msg.textContent='';
    try {
      var r=await fetch(WEBHOOK_OZMAP_CRIAR,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}).then(function(x){return x.json();});
      if (!r || !r.ok){ msg.style.color='var(--r)'; msg.textContent='❌ '+((r&&r.erro)||'Falha ao criar'); btnCriar.disabled=false; btnCriar.textContent='✅ Criar no OZmap'; return; }
      var pid=r.property_id;
      if (r.conectado===false){ msg.style.color='var(--y)'; msg.textContent='✅ Criado · CTO sem porta livre → '+(r.pendencia?'enviado pro O&M revisar/liberar a porta':'avise o O&M')+' · id: '+(pid||'—'); }
      else { msg.style.color='var(--g)'; msg.textContent='✅ Criado e conectado na porta · id: '+(pid||'—'); }
      var btns=ov.querySelector('#oz-prev-btns');
      btns.innerHTML='<button class="btn-sm btn-gray" id="oz-prev-fechar2">Fechar</button>'+(pid?'<button class="btn-sm btn-red" id="oz-prev-undo">↩ Desfazer (apagar)</button>':'');
      ov.querySelector('#oz-prev-fechar2').onclick=function(){ fechar(); fecharMapaOZmap(); if(dadosAtual&&dadosAtual.logins) buscarOZmap(dadosAtual.logins).catch(function(){}); };
      var undo=ov.querySelector('#oz-prev-undo');
      if (undo) undo.onclick=async function(){
        undo.disabled=true; undo.textContent='⏳ Apagando...';
        try {
          var r2=await fetch(WEBHOOK_OZMAP_CRIAR,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'apagar',property_id:pid})}).then(function(x){return x.json();});
          if (r2 && r2.ok){ msg.style.color='var(--tx2)'; msg.textContent='↩ Desfeito (apagado no OZmap).'; undo.remove(); }
          else { msg.style.color='var(--r)'; msg.textContent='❌ '+((r2&&r2.erro)||'Falha ao apagar'); undo.disabled=false; undo.textContent='↩ Desfazer (apagar)'; }
        } catch(e){ msg.style.color='var(--r)'; msg.textContent='❌ '+(e.message||'erro'); undo.disabled=false; undo.textContent='↩ Desfazer (apagar)'; }
      };
    } catch(e){ msg.style.color='var(--r)'; msg.textContent='❌ '+(e.message||'erro'); btnCriar.disabled=false; btnCriar.textContent='✅ Criar no OZmap'; }
  };
}
async function _ozCarregarArea(lat, lng){
  var st=_ozEstado; if(!st||!st.map) return; var map=st.map;
  _ozStatus('Buscando CTOs e postes do OZmap...');
  if (st.layerBase){ try{ map.removeLayer(st.layerBase); }catch(e){} }
  st.layerBase=L.layerGroup().addTo(map);
  st.posteMarkers={}; st.caixaMarkers={};
  try {
    var res=await fetch(WEBHOOK_OZMAP_MAPA,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({lat:lat,lng:lng,radius:500})});
    var d=await res.json();
    if (!d||!d.ok){ _ozStatus('❌ Erro ao carregar o mapa do OZmap'); return; }
    st.caixas=d.caixas||[]; st.postes=d.postes||[];
    st.postes.forEach(function(p){
      if(!p.coords) return;
      var m=L.circleMarker([p.coords[1],p.coords[0]],{radius:5,color:'#8aa4d0',weight:1,fillColor:'#8aa4d0',fillOpacity:.6,bubblingMouseEvents:false});
      m.addTo(st.layerBase); m.bindTooltip('poste');
      m.on('click', function(){ _ozClicarPoste(p, m); });
      st.posteMarkers[p.id]=m;
    });
    var cli=st.cliente; // {lat,lng} p/ calcular distância da caixa até o cliente
    var nReal=0, nPad=0;
    st.caixas.forEach(function(cx){
      if(!cx.coords) return;
      var tipo=(cx.tipo||'');
      // Caixa REAL de campo = tipo com splitter (CTO_1x8, CD_1x8...). Tipo "CTO" puro = PADRÃO/template → NÃO existe em campo: oculta.
      var real=/_/.test(tipo);
      if(!real){ nPad++; return; }
      nReal++;
      var impl=cx.implantada!==false;              // implantada = já ativa; planejada = laranja + aviso
      var isCTO=tipo.toUpperCase().indexOf('CTO')===0;
      var cor = !impl ? '#f59e0b' : (isCTO?'#00c4ff':'#b060ff');
      var m=L.circleMarker([cx.coords[1],cx.coords[0]],{radius:impl?9:7,color:cor,weight:2,fillColor:cor,fillOpacity:impl?.7:.4,bubblingMouseEvents:false});
      m._ozR=impl?9:7;
      m.addTo(st.layerBase);
      var dist = cli ? ' · '+_ozDist(cli.lat,cli.lng,cx.coords[1],cx.coords[0])+'m' : '';
      if (impl) m.bindTooltip(cx.nome+dist, {permanent:true, direction:'top', offset:[0,-8], className:'oz-cto-lbl'});
      else      m.bindTooltip(cx.nome+' ⚠planejada'+dist);
      m.on('click', function(){ _ozSelecionarCTO(cx, m); });
      st.caixaMarkers[cx.id]=m;
    });
    _ozRecolorPostes(); // mantém verdes os postes que já estão na rota
    var info=document.getElementById('ozmap-mapa-info'); if(info) info.textContent=nReal+' CTOs reais · '+(st.postes.length)+' postes'+(nPad?' · '+nPad+' padrão ocultas':'');
    _ozStatus(st.statusBase || '1) CTO  2) postes  3) casa do cliente');
    setTimeout(function(){ try{map.invalidateSize();}catch(e){} },150);
  } catch(e){ _ozStatus('❌ '+(e.message||'erro')); }
}
window.abrirMapaOZmap = async function(login_id, login){
  var modal=document.getElementById('ozmap-mapa-modal');
  if (!modal){
    modal=document.createElement('div');
    modal.id='ozmap-mapa-modal';
    modal.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.9);z-index:400;display:flex;flex-direction:column';
    modal.innerHTML=''
      +'<style>.oz-cto-lbl{background:rgba(0,0,0,.72);color:#fff;border:1px solid #00c4ff;border-radius:4px;padding:1px 5px;font-size:10px;font-weight:700;box-shadow:none}.oz-cto-lbl:before{display:none}</style>'
      +'<div style="display:flex;align-items:center;gap:8px;padding:8px 12px;background:var(--bg2);border-bottom:1px solid var(--b)">'
      +'  <strong style="font-family:var(--font-head);color:var(--acc);flex:1">🗺️ Mapear no OZmap</strong>'
      +'  <span id="ozmap-mapa-info" style="font-size:11px;color:var(--tx2)"></span>'
      +'  <button class="btn-sm btn-gray" id="ozmap-mapa-fechar">✕</button>'
      +'</div>'
      +'<div id="ozmap-mapa-canvas" style="flex:1;min-height:0"></div>'
      +'<div style="padding:8px 12px;background:var(--bg2);border-top:1px solid var(--b);display:flex;gap:8px;align-items:center;flex-wrap:wrap">'
      +'  <input id="ozmap-mapa-busca" placeholder="🔎 CTO (ex: 637)" style="width:120px;padding:5px 8px;font-size:12px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx)">'
      +'  <span id="ozmap-mapa-status" style="flex:1;min-width:140px;font-size:11px;color:var(--tx2)">Carregando...</span>'
      +'  <button class="btn-sm btn-gray" id="ozmap-mapa-recarregar" title="Recarregar CTOs/postes na área que está vendo">↻ CTOs aqui</button>'
      +'  <button class="btn-sm btn-gray" id="ozmap-mapa-desfazer">↶ Desfazer</button>'
      +'  <button class="btn-sm btn-gray" id="ozmap-mapa-limpar">🗑 Limpar</button>'
      +'  <button class="btn-sm btn-blue" id="ozmap-mapa-salvar">💾 Ver dados p/ criar</button>'
      +'</div>';
    document.body.appendChild(modal);
    modal.querySelector('#ozmap-mapa-fechar').onclick=fecharMapaOZmap;
    modal.querySelector('#ozmap-mapa-desfazer').onclick=_ozDesfazer;
    modal.querySelector('#ozmap-mapa-limpar').onclick=_ozLimpar;
    modal.querySelector('#ozmap-mapa-salvar').onclick=_ozSalvarPreview;
    modal.querySelector('#ozmap-mapa-recarregar').onclick=function(){ var st=_ozEstado; if(st&&st.map){ var c=st.map.getCenter(); _ozCarregarArea(c.lat,c.lng); } };
    var busca=modal.querySelector('#ozmap-mapa-busca');
    if(busca){ busca.addEventListener('keydown',function(e){ if(e.key==='Enter'){ e.preventDefault(); _ozBuscarCTO(busca.value); } }); busca.addEventListener('change',function(){ _ozBuscarCTO(busca.value); }); }
  }
  modal.style.display='flex';
  _ozStatus('Carregando mapa...');
  try { await _carregarLeaflet(); } catch(e){ _ozStatus('❌ '+e.message); return; }

  // Centro: coordenada do CLIENTE no IXC (radusuarios) → GPS do técnico → fallback área padrão
  var center=null, clienteIXC=null, centerSource='padrao';
  _ozStatus('Localizando o cliente no IXC...');
  try {
    var rr=await ixcGet('radusuarios', { qtype:'radusuarios.id', query:String(login_id), oper:'=', page:'1', rp:'1', sortname:'radusuarios.id', sortorder:'asc' });
    var reg=rr && rr.registros && rr.registros[0];
    if (reg){ var c=_ozCoord(reg.latitude,reg.longitude)||_ozCoordStr(reg.complemento)||_ozCoordStr(reg.referencia); if(c){ center=[c[0],c[1]]; clienteIXC=c; centerSource='cliente'; } }
  } catch(e){}
  if (!center){ try { var pos=await new Promise(function(res,rej){ navigator.geolocation.getCurrentPosition(res,rej,{timeout:5000,maximumAge:60000,enableHighAccuracy:true}); }); center=[pos.coords.latitude,pos.coords.longitude]; centerSource='gps'; } catch(e){} }
  if (!center) center=[-6.09853457,-49.86056908];

  var canvas=modal.querySelector('#ozmap-mapa-canvas'); canvas.innerHTML='';
  var map=L.map(canvas).setView(center,18);
  // Satélite Google (mesmo do OZmap; lyrs=y = satélite + nomes de rua) + toggle p/ Ruas
  var satt=L.tileLayer('https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',{maxZoom:21,subdomains:['0','1','2','3'],attribution:'© Google'}).addTo(map);
  var ruas=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:20,attribution:'© OpenStreetMap'});
  L.control.layers({'Satélite':satt,'Ruas':ruas},null,{position:'topright'}).addTo(map);
  _ozEstado={ login_id:login_id, login:login, map:map, caixas:[], postes:[], posteMarkers:{}, caixaMarkers:{}, layerBase:null, statusBase:'', ctoSel:null, _ctoMarker:null, rota:[], cliente:null, polyline:null, clienteMarker:null };
  // Clique em espaço vazio = marca/move a casa do cliente
  map.on('click', function(e){ _ozSetCliente(e.latlng); });
  // Corrige "clique deslocado" (mobile): recalcula o tamanho do mapa após o layout fechar
  _ozEstado._fix=function(){ try{ map.invalidateSize(true); }catch(e){} };
  window.addEventListener('resize', _ozEstado._fix);
  window.addEventListener('orientationchange', _ozEstado._fix);
  requestAnimationFrame(_ozEstado._fix);
  setTimeout(_ozEstado._fix,120); setTimeout(_ozEstado._fix,450); setTimeout(_ozEstado._fix,1000);
  // Pré-marca a casa: coord do IXC, ou (se veio do GPS) a posição do técnico — o técnico ajusta clicando
  var preC = clienteIXC || (centerSource==='gps' ? center : null);
  if (preC){ _ozEstado.cliente={lat:preC[0],lng:preC[1]}; _ozEstado.clienteMarker=L.marker([preC[0],preC[1]]).addTo(map).bindTooltip(centerSource==='cliente'?'Casa do cliente (IXC)':'Sua localização (ajuste)'); }
  _ozEstado.statusBase=(centerSource==='cliente'?'📍 cliente (IXC)':centerSource==='gps'?'📍 sua localização':'📍 área padrão')+' · clique CTO → postes → casa';

  await _ozCarregarArea(center[0], center[1]);
};

async function buscarOLT(logins) {
  try {
    const OLT_BASE='https://carajas.oltcloud.co/api/v2';
    const oltSessao = await new Promise(r=>chrome.storage.local.get(['olt_sessao'],d=>r(d.olt_sessao||null)));
    if (!oltSessao) { atualizarOLTStatus('⚙ Configure o acesso OLT Cloud — clique em ⚡ OLT','amarelo'); return; }

    let oltToken='';
    try {
      const refreshRes = await fetch('https://carajas.oltcloud.co/api/token/refresh',{
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({refresh:oltSessao.refresh})
      });
      if (refreshRes.ok) { const rd=await refreshRes.json(); oltToken=rd?.access||''; }
    } catch(e) {}

    if (!oltToken) {
      try {
        const loginRes = await fetch('https://carajas.oltcloud.co/api/token',{
          method:'POST', headers:{'Content-Type':'application/json'},
          body: JSON.stringify({username:oltSessao.username,password:oltSessao.password})
        });
        let ld=null; try { ld=await loginRes.clone().json(); } catch(_) {}
        if (!loginRes.ok || !ld?.access) { atualizarOLTStatus('❌ '+oltMsgErro(loginRes.status, ld, false),'vermelho'); return; }
        oltToken=ld?.access||'';
        if (oltToken&&ld?.refresh) await new Promise(r=>chrome.storage.local.set({olt_sessao:{...oltSessao,access:oltToken,refresh:ld.refresh}},r));
      } catch(e) { atualizarOLTStatus(`❌ Erro de conexão OLT: ${e.message}`,'vermelho'); return; }
    }

    if (!oltToken) { atualizarOLTStatus('❌ Token OLT Cloud inválido','vermelho'); return; }

    const hdrs={'Authorization':`Bearer ${oltToken}`,'Content-Type':'application/json'};
    const olt_cloud={};
    const erros=[];

    for (const l of logins) {
      try {
        const pppoe=encodeURIComponent(l.login);
        const resEq=await fetch(`${OLT_BASE}/ftth/equipment/list?client_pppoe=${pppoe}`,{headers:hdrs});
        if (!resEq.ok) { erros.push(`${l.login}: HTTP ${resEq.status}`); continue; }
        const eqData=await resEq.json();
        const eq=eqData?.results?.[0];
        if (!eq?.id) { erros.push(`${l.login}: não encontrado no OLT Cloud`); continue; }

        // Buscar detalhes + alertas + histórico + PON realtime em paralelo
        // v1.7.5 — wrapper que silencia 404 (esperado quando não há alertas/dados)
        const fetchSilencioso = (url) => fetch(url, {headers:hdrs})
          .then(r => r.ok ? r.json() : null)
          .catch(() => null);
        const [resDetail,resAlerts,resHistory,resDisable,resRealtime] = await Promise.allSettled([
          fetchSilencioso(`${OLT_BASE}/ftth/equipment/${eq.id}`),
          fetchSilencioso(`${OLT_BASE}/client/device_alert?pppoe=${pppoe}`),
          fetchSilencioso(`${OLT_BASE}/ftth/equipment/${eq.id}/status_logs`),
          fetchSilencioso(`${OLT_BASE}/ftth/equipment/check_disable/${eq.id}`),
          Promise.resolve(null) // realtime será buscado com dados do equipment
        ]);

        const d=resDetail.status==='fulfilled'?resDetail.value?.equipment:null;
        if (!d) { erros.push(`${l.login}: sem detalhes`); continue; }

        // ── Caixa (CTO): validar IXC × OLT Cloud ──────────────────────────
        // No OLT Cloud a caixa é um "Box"; a associação ONU↔Box é MANUAL, então
        // pode divergir do IXC. Achamos o Box cujo occupation tem este pppoe.
        let caixaOlt = null;
        try {
          const pppoeL = (l.login || '').toLowerCase();
          const matchBox = (boxes) => {
            for (const b of (boxes || [])) {
              for (const o of (b.occupation || [])) {
                if ((o.pppoe || '').toLowerCase() === pppoeL) return { b, o };
              }
            }
            return null;
          };
          const getJson = async (url) => { try { const r = await fetch(url, { headers: hdrs }); return r.ok ? await r.json() : null; } catch (_) { return null; } };
          let hit = null;
          if (d.pon_id) { // caminho rápido: só as caixas do mesmo PON
            const j = await getJson(`${OLT_BASE}/box/list?pon_id=${encodeURIComponent(d.pon_id)}&page_size=1000`);
            hit = matchBox(j?.results);
          }
          // (removido) fallback que varria até 15 páginas de 1.000 caixas no OLT Cloud —
          // causava dezenas de chamadas lentas (6-9s). A CTO autoritativa vem do OZmap;
          // aqui mantemos só o caminho rápido por PON (1 chamada).
          if (hit) caixaOlt = { id: hit.b.id, name: hit.b.name, porta: hit.o.port };
        } catch (e) {}

        // extrai o código da caixa e normaliza (CT/CTO/CX, espaços, zeros à esquerda) -> "CT<num>"
        const codCaixa = (txt) => { const m = String(txt || '').toUpperCase().match(/C[TX]O?\s*0*(\d+)/); return m ? ('CT' + m[1]) : null; };
        const ixcCod = codCaixa(l.caixa_ftth);
        const oltCod = caixaOlt ? codCaixa(caixaOlt.name) : null;
        const caixaValidada = !!(ixcCod && oltCod);
        const caixaConflito = caixaValidada && ixcCod !== oltCod;

        // PON realtime com dados do equipment
        let realtimeData=null;
        if (d.olt_id&&d.slot&&d.pon) {
          try {
            const rr=await fetch(`${OLT_BASE}/ftth/equipment/realtime?olt_id=${d.olt_id}&slot=${d.slot}&pon=${d.pon}`,{headers:hdrs});
            if (rr.ok) realtimeData=await rr.json();
          } catch(e) {}
        }

        const alertsData  = resAlerts.status==='fulfilled'  ? resAlerts.value  : null;
        const historyData = resHistory.status==='fulfilled' ? resHistory.value  : null;
        const disableData = resDisable.status==='fulfilled' ? resDisable.value  : null;

        const alertas=(alertsData?.alerts||[]).filter(a=>!a.ignored).slice(0,5).map(a=>({
          tipo:a.alert_type, descricao:a.description, inicio:a.initial_date,
          fim:a.end_date, cto:a.cto_name||null
        }));

        const historico_status=(historyData?.results||[]).slice(0,20).map(h=>({data:h.date,status:h.status}));
        const sem_energia=historico_status.filter(h=>h.status==='Sem Energia').length;

        const pon_realtime=realtimeData?.results||[];
        const pon_total=pon_realtime.length;
        const pon_online=pon_realtime.filter(o=>o.status==='Online').length;
        const pon_offline=pon_total-pon_online;
        const problema_coletivo=pon_total>0&&(pon_offline/pon_total)>0.3;

        olt_cloud[l.id]={
          eq_id:eq.id||null,
          status:d.status, modelo:d.model||null, serial:d.serial_number||null,
          olt:d.olt||null, olt_id:d.olt_id||null, slot:d.slot||null, pon:d.pon||null,
          slot_pon_onu:d['slot/pon/onu_id']||null,
          sinal_onu:d.device_rx??null, sinal_olt:d.olt_rx??null,
          sinal_tx:(d.device_tx??d.tx_power??d.device_tx_power??d.onu_tx??null),
          catv_rx:(d.catv_rx??d.device_catv_rx??d.optical_module_catv_rx??d.catv??d.catv_power??null),
          temperatura:d.optical_module_temperature??null, tensao:d.optical_module_volt??null,
          corrente:d.optical_module_current??null, distancia:d.optical_module_distance??null,
          ultimo_alarme:d.optical_module_last_alarm||null, uptime:d.optical_module_uptime||null,
          ultima_desconexao:d.last_disconnection||null, online_desde:d.uptime_since||null,
          intermitencia:d.optical_module_intermittency||false,
          onu_desabilitada:disableData?.disable===true,
          alertas, historico_status, sem_energia,
          pon_total, pon_online, pon_offline, problema_coletivo,
          caixa_ixc_raw:l.caixa_ftth||null, caixa_ixc_cod:ixcCod,
          caixa_olt:caixaOlt, caixa_olt_cod:oltCod,
          caixa_validada:caixaValidada, caixa_conflito:caixaConflito
        };
      } catch(e) { erros.push(`${l.login}: ${e.message}`); }
    }

    // Salvar olt_cloud em dadosAtual para o copiar tudo
    if (dadosAtual) dadosAtual._olt_cloud = olt_cloud;
    try { _mosRenderAlertas(); } catch(e){}   // atualiza alertas (offline/sinal) quando a OLT responde

    // Mostrar erros + botão fallback IXC
    if (erros.length) {
      erros.forEach(erro=>{
        logins.forEach((l,i)=>{
          if (erro.includes(l.login)) {
            const bodyEl=document.getElementById(`body-login-${i}`);
            if (!bodyEl) return;
            const s=bodyEl.querySelector('.olt-section');
            if (s) {
              s.innerHTML=`<div class="sec-title">OLT Cloud</div>
                <div class="olt-status-msg vermelho">❌ ${erro}</div>
                <div class="btns" style="margin-top:6px">
                  <button class="btn-sm btn-yellow" data-action="potencia-onu" data-p="${l.id}" data-p2="${l.login}">📡 Consultar potência via IXC</button>
                </div>`;
            }
          }
        });
      });
    }

    // Atualizar cards
    logins.forEach((l,i)=>{
      const olt=olt_cloud[l.id];
      if (!olt) return;
      const bodyEl=document.getElementById(`body-login-${i}`);
      if (!bodyEl) return;
      let s=bodyEl.querySelector('.olt-section');
      if (!s) { s=document.createElement('div'); s.className='olt-section'; const btns=bodyEl.querySelector('.btns'); if(btns)bodyEl.insertBefore(s,btns); else bodyEl.appendChild(s); }

      const sid=`s${i}`;

      // Adicionar botão reboot agora que temos os dados da OLT
      const rebootSlot = document.getElementById(`btn-reboot-${i}`);
      if (rebootSlot && olt.eq_id) {
        rebootSlot.innerHTML = `<button class="btn-sm btn-yellow" data-action="reboot-onu" data-p="${olt.eq_id||''}" data-p2="${l.login}" data-p3="${dadosAtual?.contrato_id||''}">🔄 Reboot ONU</button>`;
      }

      let oltHtml='';
      // ── Validação de caixa (CTO): IXC × OLT Cloud ──
      const escCx=(t)=>String(t==null?'':t).replace(/[<>]/g,'');
      if (olt.caixa_conflito) {
        oltHtml+=`<div class="olt-alarme vermelho" style="border:2px solid #e05252;border-radius:8px;padding:14px 16px;margin-bottom:8px">
          <div style="font-size:17px;font-weight:800;letter-spacing:.3px">⚠️ CONFLITO DE CAIXA</div>
          <div style="margin-top:8px;font-weight:800;font-size:20px">IXC: ${escCx(olt.caixa_ixc_cod)} &nbsp;×&nbsp; OLT Cloud: ${escCx(olt.caixa_olt_cod)}</div>
          <div style="margin-top:8px;font-weight:600;opacity:.95;font-size:13px;line-height:1.5">
            IXC: ${escCx(olt.caixa_ixc_raw)}<br>OLT: ${escCx(olt.caixa_olt&&olt.caixa_olt.name)}${olt.caixa_olt&&olt.caixa_olt.porta?` (porta ${escCx(olt.caixa_olt.porta)})`:''}
          </div>
          <div style="margin-top:8px;font-weight:700;font-size:13px">As duas bases devem apontar a mesma caixa. Verifique e corrija.</div>
        </div>`;
      } else if (olt.caixa_validada) {
        oltHtml+=`<div class="olt-alarme verde" style="font-size:14px;font-weight:700;padding:8px 12px">✓ Caixa confere nas duas bases (${escCx(olt.caixa_ixc_cod)})</div>`;
      } else if (olt.caixa_ixc_cod || olt.caixa_olt) {
        oltHtml+=`<div class="olt-alarme amarelo" style="font-size:13px;font-weight:600;padding:8px 12px">🔎 Caixa não validada${olt.caixa_olt?'':' (não localizada no inventário do OLT Cloud)'}${olt.caixa_ixc_cod?' — IXC: '+escCx(olt.caixa_ixc_cod):''}</div>`;
      }
      oltHtml+=secTCopy('OLT Cloud — Sinal em tempo real','olt-sinal-'+sid)+`<div id="olt-sinal-${sid}">`;
      oltHtml+=`<div class="olt-grid">
        <div class="olt-item ${sinalCls(olt.sinal_onu)}"><div class="olt-label">RX ONU</div><div class="olt-val">${fmtOLT(olt.sinal_onu,2,' dBm')}</div></div>
        <div class="olt-item cinza"><div class="olt-label">TX ONU</div><div class="olt-val">${fmtOLT(olt.sinal_tx,2,' dBm')}</div></div>
        <div class="olt-item ${sinalCls(olt.sinal_olt)}"><div class="olt-label">RX OLT</div><div class="olt-val">${fmtOLT(olt.sinal_olt,2,' dBm')}</div></div>
        <div class="olt-item cinza"><div class="olt-label">CATV RX</div><div class="olt-val">${fmtOLT(olt.catv_rx,2,' dBm')}</div></div>
        <div class="olt-item ${tempCls(olt.temperatura)}"><div class="olt-label">Temperatura</div><div class="olt-val">${fmtOLT(olt.temperatura,1,'°C')}</div></div>
        <div class="olt-item cinza"><div class="olt-label">Tensão</div><div class="olt-val">${fmtOLT(olt.tensao,2,' V')}</div></div>
        <div class="olt-item cinza"><div class="olt-label">Corrente</div><div class="olt-val">${fmtOLT(olt.corrente,1,' mA')}</div></div>
        <div class="olt-item cinza"><div class="olt-label">Distância</div><div class="olt-val">${fmtOLT(olt.distancia,0,' m')}</div></div>
      </div>`;
      oltHtml+='</div>';

      oltHtml+=secTCopy('Status OLT','olt-status-'+sid)+`<div id="olt-status-${sid}">`;
      if (olt.onu_desabilitada) oltHtml+='<div class="olt-alarme vermelho">🚫 ONU desabilitada na OLT</div>';
      if (olt.ultimo_alarme) { const clr=olt.ultimo_alarme.toLowerCase().includes('energia')||olt.ultimo_alarme.toLowerCase().includes('loss')?'vermelho':'amarelo'; oltHtml+=`<div class="olt-alarme ${clr}">⚡ ${olt.ultimo_alarme}</div>`; }
      if (olt.intermitencia) oltHtml+='<div class="olt-alarme vermelho">⚠ Intermitência detectada</div>';
      if (olt.pon_total>0) { const pct=Math.round((olt.pon_offline/olt.pon_total)*100); oltHtml+=`<div class="olt-alarme ${olt.problema_coletivo?'vermelho':'verde'}">📡 PON: ${olt.pon_online}/${olt.pon_total} online${olt.problema_coletivo?' — ⚠ '+pct+'% offline':''}</div>`; }

      oltHtml+=mrow('Status OLT',olt.status,bc(olt.status));
      oltHtml+=mrow('Modelo',olt.modelo);
      oltHtml+=mrow('OLT',olt.olt);
      oltHtml+=mrow('Slot/PON/ONU',olt.slot_pon_onu);
      oltHtml+=mrow('Online desde',fmt(olt.online_desde));
      oltHtml+=mrow('Última descon.',fmt(olt.ultima_desconexao));

      oltHtml+='</div>';
      if (olt.historico_status?.length>0) {
        oltHtml+=secTCopy('Histórico de status ONU','olt-hist-'+sid)+`<div id="olt-hist-${sid}"`+'>';
        oltHtml+='<div style="display:flex;flex-wrap:wrap;gap:3px;margin:4px 0">';
        olt.historico_status.slice(0,15).forEach(h=>{
          const isOn=h.status==='Online',isSE=h.status==='Sem Energia';
          const bg=isOn?'#0a2318':isSE?'#220a0a':'#221600';
          const brd=isOn?'#1a5c3a':isSE?'#5c1a1a':'#5c3e00';
          const clr=isOn?'#3bc48a':isSE?'#e05252':'#f0a500';
          oltHtml+=`<span title="${h.data}" style="font-size:9px;padding:2px 6px;border-radius:10px;background:${bg};border:1px solid ${brd};color:${clr}">${h.status}</span>`;
        });
        oltHtml+='</div>';
        if (olt.sem_energia>0) oltHtml+=`<div style="font-size:10px;color:#f0a500;margin-top:2px">⚡ ${olt.sem_energia} evento(s) Sem Energia</div>`;
        oltHtml+='</div>';
      }

      const alertasAtivos=olt.alertas?.filter(a=>!a.ignorado)||[];
      if (alertasAtivos.length>0) {
        oltHtml+=secTCopy('Alertas OLT Cloud','olt-alert-'+sid)+`<div id="olt-alert-${sid}"`+'>';
        alertasAtivos.forEach(a=>{
          const tl={cto_loss:'CTO Loss',onu_loss:'ONU Loss',pon_loss:'PON Loss',no_power:'Sem Energia'}[a.tipo]||a.tipo;
          oltHtml+=`<div style="padding:5px 0;border-bottom:1px solid var(--color-border-tertiary);font-size:11px">
            <div style="font-weight:600;color:#e05252">${tl}${a.cto?' — '+a.cto:''}</div>
            <div style="opacity:.8;margin-top:1px">${a.descricao||''}</div>
            <div style="opacity:.6;font-size:10px;margin-top:1px">${a.inicio||''} ${a.fim?'→ '+a.fim:'(em aberto)'}</div>
          </div>`;
        });
        oltHtml+='</div>';
      }

      s.innerHTML=oltHtml;
    });

  } catch(e) { console.warn('Erro OLT Cloud:',e); atualizarOLTStatus(`❌ Erro: ${e.message}`,'vermelho'); }
}

// ── Busca ──────────────────────────────────────
elInput.addEventListener('keydown', e=>{ if(e.key==='Enter') buscar(); });
elBtn.addEventListener('click', buscar);

function formatarCPFCNPJ(v) {
  const n = v.replace(/\D/g,'');
  if (n.length === 11) return n.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (n.length === 14) return n.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return v;
}

async function buscar() {
  let v=elInput.value.trim();
  if (!v) { elInput.focus(); return; }
  // Normalizar CPF/CNPJ sem pontuação
  const soNumeros=v.replace(/\D/g,'');
  if (soNumeros.length===11||soNumeros.length===14) {
    v = formatarCPFCNPJ(v);
    elInput.value = v;
  }
  setState('loading'); elBtn.disabled=true; elLast.textContent=v;
  const bcBar = document.getElementById('cliente-ativo');
  if (bcBar) bcBar.style.display = 'none';
  try {
    const ehCPF=soNumeros.length===11||soNumeros.length===14;
    if (ehCPF) {
      const res=await fetch(WEBHOOK_CPF,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({cpf:v})});
      if (!res.ok) throw new Error('HTTP '+res.status);
      const data=await res.json();
      if (!data.ok) { elErrMsg.textContent=data.erro||'Nenhum cliente encontrado.'; setState('error'); return; }
      await Logger.registrarLog(sessaoAtual,'CONSULTA_CPF',{detalhes:{cpf:v.replace(/\d/g,'*'),total:data.total}});
      if (data.total===1) { elInput.value=data.contratos[0].contrato_id; await buscarContrato(data.contratos[0].contrato_id); }
      else renderSelecao(data.contratos);
    } else {
      await buscarContrato(v);
    }
  } catch(e) { elErrMsg.textContent='Falha ao conectar.'; setState('error'); console.error(e); }
  finally { elBtn.disabled=false; }
}

// ── Cache de consulta (reduz tempo em buscas repetidas) ──
const CACHE_TTL_MS = 180000; // 3 min
const _cacheKey = id => 'ixc_cache_' + id;
function _getCache(id){ return new Promise(r=>chrome.storage.local.get([_cacheKey(id)], d=>r(d[_cacheKey(id)]||null))); }
function _setCache(id, data){ try{ chrome.storage.local.set({ [_cacheKey(id)]: { ts: Date.now(), data } }); }catch(e){} }
function invalidarCache(id){ try{ chrome.storage.local.remove(_cacheKey(id)); }catch(e){} }

function indicadorTempo(ms, doCache) {
  const txt = doCache ? '⚡ cache' : '⚡ ' + (ms/1000).toFixed(2) + 's';
  const el = document.createElement('div');
  el.id = 'tempo-resp';
  el.style.cssText = 'text-align:right;font-size:9px;color:var(--tx3);margin:0 2px 3px;font-family:var(--font-mono);opacity:.65';
  el.textContent = txt;
  elRes.prepend(el);
}

function indicadorCache(id, ts) {
  const seg = Math.max(0, Math.round((Date.now()-ts)/1000));
  const idade = seg < 60 ? seg+'s' : Math.round(seg/60)+'min';
  const bar = document.createElement('div');
  bar.id = 'cache-bar';
  bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;background:var(--bg3);border:1px solid var(--b2);border-radius:6px;padding:5px 10px;margin-bottom:6px;font-size:10px;color:var(--tx3)';
  bar.innerHTML = `<span>⚡ Dados em cache (há ${idade})</span><button class="btn-sm btn-gray" data-action="atualizar-cache" data-p="${id}" style="font-size:10px;padding:2px 8px">↻ Atualizar</button>`;
  elRes.prepend(bar);
}

async function buscarContrato(id, force=false) {
  if (!force) {
    const c = await _getCache(id);
    if (c && c.data?.ok && (Date.now()-c.ts) < CACHE_TTL_MS) {
      render(c.data);
      indicadorCache(id, c.ts);
      indicadorTempo(0, true);
      return;
    }
  }
  const t0 = performance.now();
  const res=await fetch(WEBHOOK_CONTRATO,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contrato_id:String(id)})});
  if (!res.ok) throw new Error('HTTP '+res.status);
  const data=await res.json();
  const ms = performance.now() - t0;
  if (!data.ok) { elErrMsg.textContent=data.erro||'Contrato não encontrado.'; setState('error'); return; }
  _setCache(id, data);
  render(data);
  indicadorTempo(ms, false);
}

// ── Start ──────────────────────────────────────
init();

// ═══════════════════════════════════════════════
// v1.5 — Novas ações
// ═══════════════════════════════════════════════

// ── Enviar boleto por e-mail ──────────────────
window.enviarBoletoEmail = function(titulo_id, email) {
  const dest = email || dadosAtual?.cliente?.email || '(e-mail cadastrado no IXC)';
  confirmar('Enviar boleto por e-mail',
    `Confirma o envio do boleto #${titulo_id} para <strong>${dest}</strong>?<br><br><span style="font-size:10px;color:var(--tx3)">O boleto será enviado para o e-mail cadastrado na ficha do cliente. Para alterar, edite a ficha no IXC antes.</span>`,
    async () => {
      try {
        toast('Enviando boleto...','');
        const res = await fetch(WEBHOOK_ACOES, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            acao: 'enviar_boleto_email', usar_token_master: usarTokenMaster(),
            titulo_id: String(titulo_id),
            token: sessaoAtual?.token
          })
        }).then(r => r.json());

        // v1.8.4 — detecção de sucesso ampla (get_boleto tipo 'mail' nem sempre devolve marcador)
        const tipoEnv = (res?.type || res?.tipo || '').toLowerCase();
        const msgEnv  = res?.mensagem || res?.message || res?.msg || '';
        const okEnv   = res?.ok === true || tipoEnv==='success' || tipoEnv==='sucesso'
                      || (msgEnv && !tipoEnv && !msgEnv.toLowerCase().includes('erro') && !msgEnv.toLowerCase().includes('falha'));

        if (okEnv) {
          await Logger.registrarLog(sessaoAtual,'ENVIAR_BOLETO_EMAIL',{
            contrato_id: dadosAtual?.contrato_id,
            cliente_nome: dadosAtual?.cliente?.nome,
            cliente_id: dadosAtual?.cliente?.id,
            sucesso: true,
            detalhes: { titulo_id, email: dest, resultado: msgEnv }
          });
          toast('✓ ' + (msgEnv||'Boleto enviado!'),'ok');
        } else {
          await Logger.registrarLog(sessaoAtual,'ENVIAR_BOLETO_EMAIL',{
            contrato_id: dadosAtual?.contrato_id, sucesso: false,
            detalhes: { titulo_id }, erro: msgEnv || res?.erro
          });
          toast('❌ ' + (msgEnv||res?.erro||'Falha ao enviar'),'err');
        }
      } catch(e) {
        toast(traduzirErro(e), 'err');
      }
    }
  );
};

// ── Consultar potência ONU via IXC (fallback OLT Cloud) ──
window.consultarPotenciaONU = async function(login_id, login) {
  toast('Consultando IXC...','');
  try {
    const res = await fetch(WEBHOOK_ACOES, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        acao: 'botao_potencia_onu',
        login_id: String(login_id),
        token: sessaoAtual?.token
      })
    }).then(r => r.json());

    if (!res?.ok) { toast('❌ '+(res?.erro||'Falha'),'err'); return; }

    // Renderizar resultado em modal simples
    const r = res.resultado || {};
    const m = document.createElement('div');
    m.className='confirm-modal';
    let html = `<div class="confirm-box" style="max-width:380px"><h3>📡 Potência ONU — ${login}</h3>`;
    html += '<div style="font-family:var(--font-mono);font-size:11px;color:var(--tx);background:var(--bg3);padding:10px;border-radius:6px;border:1px solid var(--b);max-height:400px;overflow-y:auto;white-space:pre-wrap;word-break:break-word">';
    if (typeof r === 'string') {
      html += r;
    } else {
      html += JSON.stringify(r, null, 2);
    }
    html += '</div><div class="confirm-btns"><button class="btn-sm btn-blue" id="pot-fechar">Fechar</button></div></div>';
    m.innerHTML = html;
    document.body.appendChild(m);
    m.querySelector('#pot-fechar').onclick = () => m.remove();
  } catch(e) {
    toast(traduzirErro(e), 'err');
  }
};

// ── Modal de Agendamento OS ───────────────────
let agendarOsAtual = null;
let agendarTecSelecionado = null;
let agendarTecTimeout = null;

window.abrirAgendarOS = function(os_id, assunto) {
  agendarOsAtual = os_id;
  agendarTecSelecionado = null;
  document.getElementById('agendar-info').innerHTML =
    `OS <strong>#${os_id}</strong> — ${assunto || 'Sem assunto'}`;
  document.getElementById('agendar-inicio').value = '';
  document.getElementById('agendar-fim').value = '';
  document.getElementById('agendar-tec').value = '';
  document.getElementById('agendar-tec-list').style.display = 'none';
  document.getElementById('agendar-tec-list').innerHTML = '';
  document.getElementById('agendar-tec-selected').innerHTML = '';
  document.getElementById('agendar-msg').value = '';
  document.getElementById('agendar-erro').style.display = 'none';
  document.getElementById('agendar-modal').style.display = 'flex';
  setTimeout(() => document.getElementById('agendar-inicio').focus(), 100);
};

document.getElementById('agendar-cancelar').addEventListener('click', () => {
  document.getElementById('agendar-modal').style.display = 'none';
  agendarOsAtual = null;
  agendarTecSelecionado = null;
});

// Atalhos rápidos de data
document.querySelectorAll('#agendar-modal .btn-rapido[data-rapido]').forEach(btn => {
  btn.addEventListener('click', e => {
    e.preventDefault();
    const tipo = btn.getAttribute('data-rapido');
    const d = new Date();
    if (tipo === 'hoje-tarde') {
      d.setHours(14, 0, 0, 0);
    } else if (tipo === 'amanha-manha') {
      d.setDate(d.getDate()+1); d.setHours(8, 0, 0, 0);
    } else if (tipo === 'amanha-tarde') {
      d.setDate(d.getDate()+1); d.setHours(14, 0, 0, 0);
    }
    document.getElementById('agendar-inicio').value = toDatetimeLocal(d);
    // Default fim = +2h
    const fim = new Date(d.getTime() + 2*60*60*1000);
    document.getElementById('agendar-fim').value = toDatetimeLocal(fim);
  });
});

// Atalhos de duração
document.querySelectorAll('#agendar-modal .btn-rapido[data-dur]').forEach(btn => {
  btn.addEventListener('click', e => {
    e.preventDefault();
    const minutos = parseInt(btn.getAttribute('data-dur'));
    const inicioVal = document.getElementById('agendar-inicio').value;
    if (!inicioVal) { toast('Defina o início primeiro','err'); return; }
    const inicio = new Date(inicioVal);
    const fim = new Date(inicio.getTime() + minutos*60*1000);
    document.getElementById('agendar-fim').value = toDatetimeLocal(fim);
  });
});

function toDatetimeLocal(d) {
  const pad = n => String(n).padStart(2,'0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Autocomplete de técnicos — debounce 300ms
document.getElementById('agendar-tec').addEventListener('input', e => {
  const termo = e.target.value.trim();
  agendarTecSelecionado = null;
  document.getElementById('agendar-tec-selected').innerHTML = '';
  clearTimeout(agendarTecTimeout);
  if (termo.length < 2) {
    document.getElementById('agendar-tec-list').style.display = 'none';
    return;
  }
  agendarTecTimeout = setTimeout(() => buscarTecnicos(termo), 300);
});

async function buscarTecnicos(termo) {
  const listEl = document.getElementById('agendar-tec-list');
  listEl.innerHTML = '<div class="tec-suggest-item" style="color:var(--tx3)">⏳ Buscando...</div>';
  listEl.style.display = 'block';
  try {
    const res = await fetch(WEBHOOK_ACOES, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        acao: 'buscar_tecnicos',
        extra: { termo },
        token: sessaoAtual?.token
      })
    }).then(r => r.json());

    const tecs = res?.tecnicos || [];
    if (!tecs.length) {
      listEl.innerHTML = '<div class="tec-suggest-item" style="color:var(--tx3)">Nenhum técnico encontrado</div>';
      return;
    }
    listEl.innerHTML = tecs.map(t =>
      `<div class="tec-suggest-item" data-tec-id="${t.id}" data-tec-nome="${t.nome.replace(/"/g,'&quot;')}">
        ${t.nome}<span class="tec-id">#${t.id}</span>
      </div>`
    ).join('');
  } catch(e) {
    listEl.innerHTML = `<div class="tec-suggest-item" style="color:var(--r)">Erro: ${e.message}</div>`;
  }
}

// Seleção de técnico via clique
document.getElementById('agendar-tec-list').addEventListener('click', e => {
  const item = e.target.closest('.tec-suggest-item[data-tec-id]');
  if (!item) return;
  const id = item.getAttribute('data-tec-id');
  const nome = item.getAttribute('data-tec-nome');
  agendarTecSelecionado = { id, nome };
  document.getElementById('agendar-tec').value = nome;
  document.getElementById('agendar-tec-list').style.display = 'none';
  document.getElementById('agendar-tec-selected').innerHTML =
    `<div class="tec-selected">✓ ${nome} <button title="Remover">×</button></div>`;
  document.getElementById('agendar-tec-selected').querySelector('button').onclick = () => {
    agendarTecSelecionado = null;
    document.getElementById('agendar-tec').value = '';
    document.getElementById('agendar-tec-selected').innerHTML = '';
  };
});

// Esconder lista ao clicar fora
document.addEventListener('click', e => {
  if (!e.target.closest('.tec-suggest-wrap')) {
    document.getElementById('agendar-tec-list').style.display = 'none';
  }
});

// Confirmar agendamento
document.getElementById('agendar-confirmar').addEventListener('click', async () => {
  const erroEl = document.getElementById('agendar-erro');
  erroEl.style.display = 'none';

  const inicio = document.getElementById('agendar-inicio').value;
  const fim    = document.getElementById('agendar-fim').value;
  const msg    = document.getElementById('agendar-msg').value.trim();

  if (!inicio || !fim) { erroEl.textContent = 'Preencha início e fim.'; erroEl.style.display=''; return; }
  if (!agendarTecSelecionado) { erroEl.textContent = 'Selecione um técnico da lista.'; erroEl.style.display=''; return; }
  if (new Date(fim) <= new Date(inicio)) { erroEl.textContent = 'Fim deve ser depois do início.'; erroEl.style.display=''; return; }

  const data_inicio = inicio.replace('T',' ') + ':00';
  const data_fim    = fim.replace('T',' ') + ':00';

  const btn = document.getElementById('agendar-confirmar');
  btn.disabled = true; btn.textContent = 'Agendando...';

  try {
    const res = await fetch(WEBHOOK_ACOES, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        acao: 'agendar_os', usar_token_master: usarTokenMaster(),
        os_id: String(agendarOsAtual),
        extra: {
          data_inicio,
          data_fim,
          id_tecnico: agendarTecSelecionado.id,
          mensagem: msg
        },
        token: sessaoAtual?.token
      })
    }).then(r => r.json());

    if (res?.ok) {
      await Logger.registrarLog(sessaoAtual,'AGENDAR_OS',{
        contrato_id: dadosAtual?.contrato_id,
        cliente_nome: dadosAtual?.cliente?.nome,
        cliente_id: dadosAtual?.cliente?.id,
        sucesso: true,
        detalhes: {
          os_id: agendarOsAtual,
          data_inicio, data_fim,
          tecnico_id: agendarTecSelecionado.id,
          tecnico_nome: agendarTecSelecionado.nome
        }
      });
      toast('✓ OS agendada!','ok');
      document.getElementById('agendar-modal').style.display = 'none';
      // Recarregar contrato pra ver a OS atualizada
      invalidarCache(dadosAtual.contrato_id); setTimeout(() => buscarContrato(dadosAtual.contrato_id, true), 1500);
    } else {
      await Logger.registrarLog(sessaoAtual,'AGENDAR_OS',{
        contrato_id: dadosAtual?.contrato_id, sucesso: false,
        detalhes: { os_id: agendarOsAtual, usou_master: res?.usou_master }, erro: res?.mensagem || res?.erro
      });
      let msgErro = res?.mensagem || res?.erro || 'Falha ao agendar';
      if (res?.sugestao) msgErro += '\n\n💡 ' + res.sugestao;
      erroEl.textContent = '❌ ' + msgErro;
      erroEl.style.display = '';
    }
  } catch(e) {
    erroEl.textContent = 'Erro: ' + traduzirErro(e);
    erroEl.style.display = '';
  } finally {
    btn.disabled = false;
    btn.textContent = '📅 Agendar';
  }
});

// ═══════════════════════════════════════════════
// v1.6 — Toggle de Token + Timer de Sessão
// ═══════════════════════════════════════════════

const elTokenToggle = document.getElementById('btn-token-toggle');
const elSessTempo   = document.getElementById('sessao-tempo');
const elAviso       = document.getElementById('sessao-aviso');
const elAvisoMin    = document.getElementById('sessao-aviso-min');
const elBtnEstender = document.getElementById('btn-estender');
const elBtnAvFechar = document.getElementById('btn-aviso-fechar');

async function carregarToggleToken() {
  // Carrega preferência salva (default: master)
  const r = await new Promise(res => chrome.storage.local.get(['ixc_modo_token'], d => res(d.ixc_modo_token)));
  modoToken = (r === 'meu') ? 'meu' : 'master';
  atualizarToggleUI();
}

function atualizarToggleUI() {
  if (!elTokenToggle) return;
  if (modoToken === 'master') {
    elTokenToggle.textContent = '🔓 master';
    elTokenToggle.classList.remove('modo-meu');
    elTokenToggle.classList.add('modo-master');
    elTokenToggle.title = 'Ações executadas com TOKEN MASTER. Clique para usar SEU token (registra como você no IXC).';
  } else {
    elTokenToggle.textContent = '👤 ' + (sessaoAtual?.usuario_nome?.split(' ')[0]?.toLowerCase() || 'meu');
    elTokenToggle.classList.remove('modo-master');
    elTokenToggle.classList.add('modo-meu');
    elTokenToggle.title = 'Ações registradas no IXC como VOCÊ. Clique para usar token master (se sua permissão API falhar).';
  }
}

if (elTokenToggle) {
  elTokenToggle.addEventListener('click', async () => {
    modoToken = (modoToken === 'master') ? 'meu' : 'master';
    await new Promise(r => chrome.storage.local.set({ ixc_modo_token: modoToken }, r));
    atualizarToggleUI();
    if (modoToken === 'meu') {
      toast('👤 Modo SEU token ativo. Se der erro de permissão, alterne para 🔓 master.','');
    } else {
      toast('🔓 Modo MASTER ativo','');
    }
  });
}

// ── Timer de sessão ──────────────────────────
function iniciarTimerSessao() {
  pararTimerSessao();
  avisoMostrado = false;
  atualizarTempoSessao(); // atualização imediata
  timerSessao = setInterval(atualizarTempoSessao, 30 * 1000); // a cada 30s
}

function pararTimerSessao() {
  if (timerSessao) { clearInterval(timerSessao); timerSessao = null; }
}

function fmtTempo(ms) {
  if (ms < 0) return '00:00';
  const min = Math.floor(ms / 60000);
  const sec = Math.floor((ms % 60000) / 1000);
  if (min >= 60) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return `${h}h${String(m).padStart(2,'0')}`;
  }
  return `${String(min).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
}

// v1.13.0 — caminho único de logout forçado (timer, renovação falha, 401 do gate)
let encerrandoSessao = false;
function encerrarSessaoForcada(msg) {
  if (encerrandoSessao) return;
  encerrandoSessao = true;
  pararTimerSessao();
  if (msg) toast(msg, 'err');
  setTimeout(() => {
    Auth.clearSessao().then(() => {
      historicoMem = [];
      sessaoAtual = null; dadosAtual = null;
      if (elAviso) elAviso.style.display = 'none';
      mostrarLogin();
    }).finally(() => { encerrandoSessao = false; });
  }, 1500);
}

// v1.13.0 — eventos do gate do n8n (disparados por sessao-fetch.js em respostas 401)
let ultimoToastGate = 0;
function toastGate(msg) {
  const agora = Date.now();
  if (agora - ultimoToastGate < 5000) return false; // no máximo 1 toast a cada 5s
  ultimoToastGate = agora;
  toast(msg, 'err');
  return true;
}
window.addEventListener('ixc-sessao-invalida', () => {
  if (!sessaoAtual || encerrandoSessao) return; // já deslogado / saindo
  toastGate('Sessão vencida. Faça login novamente.');
  encerrarSessaoForcada(null); // toast já tratado (com debounce) acima
});
window.addEventListener('ixc-sem-permissao', (ev) => {
  console.warn('[IXC] Sem permissão no webhook:', ev && ev.detail && ev.detail.webhook);
  // a checagem renovou a sessão no servidor → sincroniza o timer local com o novo expira_em
  Auth.getSessao().then(s => { if (s && s.sessao && sessaoAtual) sessaoAtual = s; }).catch(() => {});
  toastGate('Você não tem permissão para esta ação.');
});

async function atualizarTempoSessao() {
  if (!sessaoAtual?.expira_em) return;
  const restante = sessaoAtual.expira_em - Date.now();

  if (restante <= 0) {
    // Sessão expirou — força logout
    encerrarSessaoForcada('⏰ Sessão expirada. Faça login novamente.');
    return;
  }

  if (elSessTempo) {
    elSessTempo.textContent = '⏱ ' + fmtTempo(restante);
    elSessTempo.classList.remove('alerta','critico');
    if (restante < 60 * 1000)        elSessTempo.classList.add('critico');
    else if (restante < AVISO_SESSAO_MIN * 60 * 1000) elSessTempo.classList.add('alerta');
  }

  // Mostrar banner quando entrar na faixa de 5min
  if (restante < AVISO_SESSAO_MIN * 60 * 1000 && !avisoMostrado) {
    avisoMostrado = true;
    if (elAviso) {
      elAviso.style.display = 'flex';
      atualizarBannerAviso(restante);
    }
  } else if (avisoMostrado && elAviso && elAviso.style.display !== 'none') {
    atualizarBannerAviso(restante);
  }
}

function atualizarBannerAviso(restanteMs) {
  if (!elAviso || !elAvisoMin) return;
  const min = Math.max(0, Math.ceil(restanteMs / 60000));
  elAvisoMin.textContent = min;
  if (restanteMs < 60 * 1000) elAviso.classList.add('critico');
  else elAviso.classList.remove('critico');
}

if (elBtnEstender) {
  elBtnEstender.addEventListener('click', async () => {
    // v1.13.0 — renova a sessão assinada no servidor (não só o relógio local)
    elBtnEstender.disabled = true;
    let nova = null;
    try { nova = await Auth.renovarSessao(); } finally { elBtnEstender.disabled = false; }
    if (nova) {
      sessaoAtual = nova;
      avisoMostrado = false;
      if (elAviso) elAviso.style.display = 'none';
      atualizarTempoSessao();
      toast('✓ Sessão renovada','ok');
    } else {
      encerrarSessaoForcada('Sessão vencida. Faça login novamente.');
    }
  });
}

if (elBtnAvFechar) {
  elBtnAvFechar.addEventListener('click', () => {
    if (elAviso) elAviso.style.display = 'none';
  });
}

// Esconder o aviso e parar o timer no logout (já chamado pelo elBtnLogout existente)
const _origLogout = elBtnLogout.onclick;
// Garantir limpeza ao deslogar
document.getElementById('btn-logout').addEventListener('click', () => {
  pararTimerSessao();
  if (elAviso) elAviso.style.display = 'none';
});

// ═══════════════════════════════════════════════
// v1.7 — Versão visível no logo
// ═══════════════════════════════════════════════
(function injetarVersao() {
  try {
    const mf = chrome.runtime.getManifest();
    const logo = document.getElementById('logo-ixc');
    if (logo && mf?.version) {
      logo.title = `CKS Lookup v${mf.version}`;
    }
  } catch(e) { /* ignora — manifest sempre acessível */ }
})();


/* ======================================================================== *
 *  CHECKLISTS PRÉ-OPERACIONAIS (diários) — captura no PWA → webhook n8n     *
 *  Tipos separados: veiculo | escada | cinto | furadeira | pt              *
 *  Regra de foto: resposta "Não" exige foto do problema; veículo exige 5   *
 *  fotos obrigatórias (lat.esq, lat.dir, frente, traseira, interna).        *
 * ======================================================================== */
(function(){
  'use strict';
  if (window.__cklInit) return; window.__cklInit = true;

  const APP_VER = 'ckl-v1';

  // ---- Definições dos checklists -----------------------------------------
  const CKL = {
    veiculo: {
      titulo:'Veículo Leve', icone:'🚗', ident:'placa', identLabel:'Placa',
      header:[
        {k:'placa',       label:'Placa',        req:true},
        {k:'carro',       label:'Carro / Modelo'},
        {k:'matricula',   label:'Matrícula'},
        {k:'km_inicial',  label:'KM inicial', tipo:'number', hint:'na abertura'},
        {k:'km_final',    label:'KM final',   tipo:'number', hint:'no fim do dia — deixe em branco ao abrir'},
        {k:'local',       label:'Local'}
      ],
      fotosObrig:[
        {slot:'lateral_esq', label:'Lateral esquerda'},
        {slot:'lateral_dir', label:'Lateral direita'},
        {slot:'frente',      label:'Frente'},
        {slot:'traseira',    label:'Traseira'},
        {slot:'interna',     label:'Interna (painel)'}
      ],
      selfie:{slot:'selfie', label:'Selfie do colaborador com o veículo'},
      itens:[
        'Os faróis alto e baixo estão funcionando?',
        'As setas, luz de freio, luz traseira, de ré e advertência estão funcionando?',
        'Parabrisa, vidros laterais e traseiro estão em bom estado?',
        'Os limpadores de pára-brisa e o esguicho de água estão funcionando?',
        'Existe o kit de emergência (2 coletes e 2 cones), triângulo, macaco e chave de roda no veículo?',
        'A iluminação interna, buzina e luz da placa estão funcionando?',
        'O veículo está livre de vazamento de óleo/combustível/água?',
        'Pneus dianteiros, traseiros e sobressalente estão em bom estado?',
        'O retrovisor interno e externos estão em bom estado?',
        'Os indicadores de painel estão funcionando?',
        'Os cintos de segurança para todos os ocupantes do veículo estão funcionando?',
        'O extintor de incêndio pó ABC está pressurizado e dentro da validade?',
        'O sistema de freio e o freio de estacionamento estão funcionando?',
        'O sistema de registro/monitoramento de velocidade está funcionando?',
        'O documento do veículo (CRLV) está em dias?',
        'A validade e a categoria da CNH do condutor estão de acordo com o veículo que está conduzindo?'
      ]
    },
    escada: {
      titulo:'Escadas e Passarelas', icone:'🪜', ident:'tag', identLabel:'Identificação/TAG',
      selfie:{slot:'selfie', label:'Selfie do colaborador com o equipamento'},
      header:[
        {k:'objeto', label:'Objeto da inspeção'},
        {k:'tag',    label:'Identificação / TAG', req:true},
        {k:'local',  label:'Local'}
      ],
      itens:[
        'A escada simples possui comprimento máximo – 7m?',
        'A escada extensível possui comprimento máximo – 12m?',
        'Possui os degraus em material não condutor?',
        'Possui as condições originais do fabricante?',
        'Possui sapatas antiderrapantes?',
        'Possui sinalização da carga máxima?',
        'Possui espaçamento entre os degraus uniforme, não excedendo 30 cm?',
        'Estão pintadas?'
      ]
    },
    cinto: {
      titulo:'Cinto de Segurança', icone:'🦺', ident:'tag', identLabel:'Identificação/TAG',
      selfie:{slot:'selfie', label:'Selfie do colaborador com o equipamento'},
      header:[
        {k:'fornecedor', label:'Fornecedor de serviço'},
        {k:'objeto',     label:'Objeto da inspeção'},
        {k:'tag',        label:'Identificação / TAG', req:true},
        {k:'local',      label:'Local'}
      ],
      itens:[
        'As costuras são de cores contrastantes e estão livres de rupturas?',
        'O cinto está em boas condições e não possui sinais que já sofreu tensionamento de queda (costura de "marca de queda" solta)?',
        'Os cintos são do tipo pára-quedista dotados de argolas, fivelas, mosquetões de aço forjado com trava dupla, duplo talabarte em "Y" com amortecedor e mosquetão de 3" com trava dupla?',
        'Para atividade de corte ou à quente o cinto é de material não combustível e está equipado com talabarte provido de alma de aço?',
        'Travas, molas e conexões dos mosquetões estão livres de folga?',
        'Os ganchos e mosquetões não apresentam defeito pelo mau uso ou pelo uso excessivo?',
        'Os ganchos travam, não se encontram amassados, tortos, gatilho emperrado, deformações, oxidações, etc?',
        'Corda ou fita do talabarte está livre de avarias e danos?',
        'Os talabartes não apresentam costuras, desfiamento, fios rompidos?',
        'As fitas não apresentam cortes, furos, queimaduras, desgaste excessivo (fitas puídas), nem terem sofrido contato com produtos químicos?',
        'O absorvedor de energia não apresenta rompimento?',
        'Possui o talabarte de posicionamento?'
      ]
    },
    furadeira: {
      titulo:'Furadeira Portátil', icone:'🛠️', ident:'tag', identLabel:'Identificação/TAG',
      selfie:{slot:'selfie', label:'Selfie do colaborador com o equipamento'},
      header:[
        {k:'fornecedor', label:'Fornecedor de serviço'},
        {k:'objeto',     label:'Objeto da inspeção'},
        {k:'tag',        label:'Identificação / TAG', req:true},
        {k:'local',      label:'Local'}
      ],
      itens:[
        'A broca é adequada ao tipo de material a ser perfurado?',
        'A broca não se encontra torta e está afiada?',
        'Aterramento instalado adequadamente?',
        'Cabo com duplo isolamento e livre de emendas, avarias e danos?',
        'Corpo da máquina livre de avarias e danos?',
        'Existem chaves mandril apropriadas para troca da broca?',
        'Interruptor liga / desliga funcionando?',
        'Não existem vibrações anormais quando em funcionamento?',
        'O mandril está perfeito e sem dentes quebrados?',
        'Plug padrão industrial ou stack?',
        'Possui chave liga/desliga?',
        'Possui imã liga/desliga?'
      ]
    },
    pt: {
      titulo:'Permissão de Trabalho (PT)', icone:'📋', especial:true, ident:'local', identLabel:'Local de trabalho',
      selfie:{slot:'selfie', label:'Selfie do colaborador no local'},
      campos:[
        {k:'data_inicial', label:'Data inicial', tipo:'date'},
        {k:'hora_inicial', label:'Hora inicial', tipo:'time'},
        {k:'data_final',   label:'Data final',   tipo:'date', hint:'no fim do dia'},
        {k:'hora_final',   label:'Hora final',   tipo:'time', hint:'no fim do dia'},
        {k:'empresa',      label:'Nome da empresa'},
        {k:'encarregado',  label:'Encarregado(s)'},
        {k:'local',        label:'Local de trabalho', req:true},
        {k:'n_funcionarios', label:'Nº de funcionários', tipo:'number'}
      ],
      descricao:true,
      atividade:['Altura e/ou telhados, níveis elevados, escadas, postes, torres ou outros','Trabalhos próximos a eletricidade'],
      maodeobra:['Interna','Externa','Outros'],
      simnao:[{k:'fds',label:'Fim de semana / feriado'},{k:'area_restrita',label:'Área restrita'}],
      grupos:[
        {k:'perigos', titulo:'Perigos potenciais', ops:[
          'Projeção de partículas','Levantamento/transporte de peso','Detonações','Produtos inflamáveis',
          'Manuseio produtos inflamáveis (fogo, explosões)','Explosão','Choque elétrico','Demolição',
          'Exposição a poeiras','Ruído excessivo','Escavação/desmoronamento','Exposição a gases e vapores',
          'Queda diferença nível - trabalho em altura','Queda de escada','Manuseio de equipamento de guindar',
          'Piso escorregadio','Queda de andaimes','Movimentação de máquinas','Contato de produto químico com a pele',
          'Radiação não ionizante','Uso de veículo - atropelamento','Queda de objetos em geral','Exposição a fumos metálicos',
          'Trabalho em espaço confinado','Trabalho sobre telhado','Trabalho a quente','Expor terceiros a perigos',
          'Concentração de vapores orgânicos – incêndio, explosão','Trabalho a quente ou projeção de faíscas em áreas com risco de explosão',
          'Contato com ferramentas, equipamentos e peças com cantos vivos, rebarbas','Queda do poste','Queda da torre','Outros'
        ]},
        {k:'epis', titulo:'EPIs necessários', ops:[
          'Óculos de segurança incolor','Óculos de segurança lente escura','Capacete para eletricista','Protetor facial – escudo rosto',
          'Máscara de soldador - escudo','Escudo de proteção contra arco elétrico','Protetor auricular plug','Protetor auricular concha',
          'Capacete','Capacete com jugular - trabalho altura','Uniforme para eletricista','Respirador para poeiras, névoas e fumos',
          'Respirador para vapores orgânicos','Respiradores para gases ácidos','Respirador com filtros combinados','Cinto tipo paraquedista',
          'Talabarte Y ou 2 talabartes','Perneira','Sapato c/ biqueira','Sapatos / biqueira','Sapato de eletricista','Luva nitrílica',
          'Luva látex','Luva PVC','Luva malha','Luva vaqueta','Luva ryflex','Luva isolante classe 2','Luva isolante classe 0',
          'Luva alta tensão isolada','Avental de raspa','Macacão de tyvec','Macacão de pintor','Mangote raspa',
          'Guarda corpo','Linha de vida móvel','Linha de vida fixa','Placas de sinalização','Isolamento de área','Tapume para solda',
          'Tapete isolante','Coberturas isolantes','Conjunto ferramentas isoladas','Cones de sinalização','Fitas de sinalização',
          'Escoramento','Tapumes','Talabarte de posicionamento','Outros'
        ]},
        {k:'medidas', titulo:'Medidas preventivas', ops:[
          'Analisar o ambiente antes de iniciar o trabalho','Manter áreas sinalizadas ou isoladas','Informar pessoal da área e arredores',
          'Colocar anteparos/tapumes','Manter escavação devidamente escorada/tapumes','Manter ferramentas em boas condições de conservação',
          'Desenergizar as redes','Sinalizar equipamentos elétricos com cartões/cadeados/chaves','Trabalhador que realizará ligação/desligamento legalmente habilitado',
          'Atender NR-10','Cuidados com parte elétrica, cabos e extensões','Utilizar iluminação à prova de explosão','Embalar/amarrar peças para transporte',
          'Manter dispositivos de movimentação de material em condições adequadas','Afastar as mãos da zona de ação de equipamentos e ferramentas',
          'Armazenar materiais e equipamentos adequadamente','Usar escada com pé de borracha/antiderrapante','Usar escadas de madeira ou fibra em bom estado',
          'Prender escada extensível','No uso de maçarico, óculos com lente escura','Equipamento de solda com válvula contra retrocesso de chama',
          'Manter fogo e faíscas afastados de inflamáveis','Acender somente com acendedor de maçarico','Manter cilindros de gás na vertical, amarrados, em local seguro',
          'Acompanhamento de defesa interna em tempo integral','Condutor/operador de veículo habilitado','Dirigir em velocidade adequada às condições da via',
          'Operador capacitado e treinado (com certificado)','Empregados treinados e habilitados para trabalhos em altura','Utilizar linha de vida',
          'Manter seguro o transporte de ferramentas e materiais para o topo','Trabalho em altura externo: verificar condições climáticas favoráveis',
          'Não ficar ou passar embaixo de cargas suspensas','Não movimentar andaime com pessoas em cima','Ancorar andaime sempre',
          'Uso de guarda-corpo e rodapé no andaime','Andaimes com forração completa','Andaimes com rodas e elementos travados',
          'Proteger líquidos inflamáveis e materiais combustíveis','Não utilizar PTA para instalações energizadas','Armazenar inflamável em local adequado'
        ]}
      ]
    }
  };

  // ---- Estado ------------------------------------------------------------
  let S = null; // estado do form aberto

  // ---- Utilitários -------------------------------------------------------
  function el(html){ const d=document.createElement('div'); d.innerHTML=html.trim(); return d.firstChild; }
  function esc(s){ return String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
  function tecId(){ try{ return (typeof _mosState!=='undefined' && _mosState && _mosState.funcId)||''; }catch(e){ return ''; } }
  function tecNome(){ try{ return (typeof _mosState!=='undefined' && _mosState && _mosState.funcNome)||''; }catch(e){ return ''; } }
  function say(m,t){ try{ toast(m,t); }catch(e){ /* fallback */ if(t==='err') alert(m); } }

  // ---- Assinatura + trilha de evidência (validade jurídica de doc interno) ----
  const ACEITE_VERSAO = 'aceite-v1';
  const ACEITE_TXT = 'Declaro que realizei pessoalmente esta inspeção pré-operacional, que as informações e fotos aqui registradas são verdadeiras e, por este ato, assino eletronicamente o documento, reconhecendo sua validade (MP 2.200-2/2001, art. 10, §2).';
  // canonicaliza (chaves ordenadas) p/ hash estável e reverificável pelo Hermes
  function canon(o){ if(Array.isArray(o)) return '['+o.map(canon).join(',')+']'; if(o&&typeof o==='object'){ return '{'+Object.keys(o).sort().map(k=>JSON.stringify(k)+':'+canon(o[k])).join(',')+'}'; } return JSON.stringify(o===undefined?null:o); }
  async function sha256(str){ try{ const b=await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)); return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join(''); }catch(e){ return null; } }
  function assinaturaBloco(){
    return '<div style="margin-top:14px;border-top:1px solid var(--b);padding-top:10px">'
      +'<div style="font-weight:700;font-size:13px;color:var(--tx);margin-bottom:3px">✍️ Assinatura do responsável <span style="color:var(--r)">*</span></div>'
      +'<div style="font-size:11px;color:var(--tx2);margin-bottom:6px">Responsável pela inspeção: <strong>'+esc(tecNome()||('Téc. #'+(tecId()||'?')))+'</strong></div>'
      +'<canvas id="ckl-assina" width="320" height="130" style="width:100%;background:#fff;border:1px solid var(--b2);border-radius:6px;touch-action:none;cursor:crosshair"></canvas>'
      +'<div style="margin-top:6px"><button type="button" class="btn-sm btn-gray" data-assina-limpar>Limpar assinatura</button></div>'
      +'<label style="display:flex;gap:8px;align-items:flex-start;font-size:11px;color:var(--tx);margin-top:9px;line-height:1.45;background:var(--bg3);border:1px solid var(--b);border-radius:7px;padding:9px"><input type="checkbox" data-aceite style="margin-top:2px"><span>'+esc(ACEITE_TXT)+'</span></label>'
      +'</div>';
  }
  function wireAssinatura(ov){
    const box=ov.querySelector('.ckl-box'); const cv=box.querySelector('#ckl-assina'); if(!cv) return;
    const ctx=cv.getContext('2d'); ctx.fillStyle='#fff'; ctx.fillRect(0,0,cv.width,cv.height); ctx.lineWidth=2.2; ctx.strokeStyle='#111'; ctx.lineCap='round';
    let draw=false,last=null;
    const pos=(e)=>{ const r=cv.getBoundingClientRect(); const t=e.touches?e.touches[0]:e; return {x:(t.clientX-r.left)*(cv.width/r.width), y:(t.clientY-r.top)*(cv.height/r.height)}; };
    const st=(e)=>{ draw=true; last=pos(e); e.preventDefault(); };
    const mv=(e)=>{ if(!draw)return; const p=pos(e); ctx.beginPath(); ctx.moveTo(last.x,last.y); ctx.lineTo(p.x,p.y); ctx.stroke(); last=p; S.assina.feito=true; S.assina.dataUrl=cv.toDataURL('image/png'); e.preventDefault(); };
    const en=()=>{ draw=false; };
    cv.onmousedown=st; cv.onmousemove=mv; cv.onmouseup=en; cv.onmouseleave=en; cv.ontouchstart=st; cv.ontouchmove=mv; cv.ontouchend=en;
    const lim=box.querySelector('[data-assina-limpar]'); if(lim) lim.onclick=()=>{ ctx.fillStyle='#fff'; ctx.fillRect(0,0,cv.width,cv.height); S.assina={feito:false,dataUrl:null}; };
    const ac=box.querySelector('[data-aceite]'); if(ac) ac.onchange=function(){ S.aceite=this.checked; };
  }
  // monta payload de assinatura (hash do conteúdo + evidência); null se inválido
  async function montarAssinatura(conteudo){
    const assinado_em=new Date().toISOString();
    const base=Object.assign({}, conteudo, { assinado_em });
    const hash=await sha256(canon(base));
    return { assinado_em, hash, evidencia:{ assinado_em, user_agent:(navigator.userAgent||''), app_versao:APP_VER,
      aceite:{ versao:ACEITE_VERSAO, texto:ACEITE_TXT, aceito:true },
      tecnico_id:tecId(), tecnico_nome:tecNome() } };
  }

  // comprime/redimensiona a foto (resolução maior p/ enxergar dano) sem estourar o payload
  function compress(file, maxDim, q){
    return new Promise((res,rej)=>{
      const fr=new FileReader();
      fr.onload=()=>{ const img=new Image();
        img.onload=()=>{ let w=img.naturalWidth||img.width, h=img.naturalHeight||img.height; const m=maxDim||1920;
          if(w>m||h>m){ const s=Math.min(m/w,m/h); w=Math.round(w*s); h=Math.round(h*s); }
          const cv=document.createElement('canvas'); cv.width=w; cv.height=h;
          cv.getContext('2d').drawImage(img,0,0,w,h);
          res({ dataUrl:cv.toDataURL('image/jpeg', q||0.78), w, h }); };
        img.onerror=()=>rej(new Error('imagem inválida')); img.src=fr.result; };
      fr.onerror=()=>rej(new Error('falha ao ler arquivo')); fr.readAsDataURL(file);
    });
  }

  // ---- Grupo de fotos (múltiplas, com "+", SEM apagar depois de tirada) ----
  // S.fotos é um mapa gid -> [ {dataUrl,w,h}, ... ].  gid ex.: 'obrig:lateral_esq', 'prob:3', 'entrega:frente'
  function fgrupo(gid, label, obrig, dica, facing, btnTxt){
    return '<div class="fgrupo" data-fg="'+gid+'" style="border:1px dashed var(--b2);border-radius:8px;padding:8px;margin-bottom:8px">'
      +'<div style="font-size:11px;color:var(--tx);font-weight:600;margin-bottom:4px">'+esc(label)+(obrig?' <span style="color:var(--r)">*</span>':'')
        +(dica?' <span style="color:var(--tx2);font-weight:400">'+esc(dica)+'</span>':'')+'</div>'
      +'<div class="fthumbs" data-fthumbs="'+gid+'" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:5px"></div>'
      +'<label style="display:inline-block;background:var(--acc3);color:var(--acc);font-size:11px;font-weight:600;padding:6px 10px;border-radius:5px;cursor:pointer">'+(btnTxt||'📷 Adicionar foto')+'<input type="file" accept="image/*" capture="'+(facing||'environment')+'" data-fadd="'+gid+'" style="display:none"></label>'
      +'</div>';
  }
  function fthumb(dataUrl, n){
    return '<div style="position:relative;width:62px;height:62px;border-radius:6px;overflow:hidden;border:1px solid var(--b2)">'
      +'<img src="'+dataUrl+'" style="width:100%;height:100%;object-fit:cover">'
      +'<span style="position:absolute;top:1px;right:2px;font-size:9px;color:#fff;background:rgba(0,0,0,.55);border-radius:3px;padding:0 3px">🔒'+n+'</span></div>';
  }
  function wireFotoGrupos(box){
    box.querySelectorAll('[data-fadd]').forEach(inp=>inp.onchange=async function(){
      const f=this.files&&this.files[0]; if(!f) return; const gid=this.getAttribute('data-fadd');
      this.value=''; // nunca deixa "limpar": a foto entra e não sai
      try{
        const r=await compress(f);
        (S.fotos[gid]||(S.fotos[gid]=[])).push(r);
        const wrap=box.querySelector('[data-fthumbs="'+CSS.escape(gid)+'"]');
        if(wrap) wrap.insertAdjacentHTML('beforeend', fthumb(r.dataUrl, S.fotos[gid].length));
      }catch(e){ say('Falha na foto','err'); }
    });
  }
  function fcount(gid){ return (S.fotos[gid]||[]).length; }

  // ---- Overlay base ------------------------------------------------------
  function overlay(inner, maxw){
    const ov=document.createElement('div');
    ov.className='ckl-ov';
    ov.style.cssText='position:fixed;inset:0;z-index:650;background:rgba(0,0,0,.82);display:flex;align-items:flex-start;justify-content:center;padding:14px;overflow-y:auto;backdrop-filter:blur(3px)';
    ov.innerHTML='<div class="ckl-box" style="background:var(--bg2);border:1px solid var(--b2);border-radius:var(--radius);padding:16px;width:100%;max-width:'+(maxw||480)+'px;margin:auto">'+inner+'</div>';
    document.body.appendChild(ov);
    ov.addEventListener('click',e=>{ if(e.target===ov) {} }); // não fecha ao clicar fora (evita perder dados)
    return ov;
  }

  // ---- Seletor de tipo ---------------------------------------------------
  function abrirSeletor(){
    const cards = Object.keys(CKL).map(tp=>{
      const d=CKL[tp];
      return '<button class="ckl-card" data-tp="'+tp+'" style="display:flex;align-items:center;gap:12px;width:100%;text-align:left;background:var(--bg3);border:1px solid var(--b);border-radius:9px;padding:13px;margin-bottom:8px;cursor:pointer;color:var(--tx)">'
        +'<span style="font-size:26px;line-height:1">'+d.icone+'</span>'
        +'<span style="flex:1"><span style="display:block;font-weight:700;font-size:14px;color:var(--tx)">'+esc(d.titulo)+'</span>'
        +'<span style="font-size:11px;color:var(--tx2)">'+(d.especial?'Permissão de trabalho':((d.itens?d.itens.length:0)+' itens'))+(d.fotosObrig?' · '+d.fotosObrig.length+' fotos obrigatórias':'')+'</span></span>'
        +'<span style="color:var(--acc);font-size:18px">›</span></button>';
    }).join('');
    const ov=overlay(
      '<div style="display:flex;align-items:center;gap:8px;margin-bottom:12px"><h3 style="font-family:var(--font-head);font-size:17px;color:var(--acc);flex:1">📋 Checklists diários</h3><button class="btn-sm btn-gray" data-x>✕</button></div>'
      +'<div id="ckl-pendentes"></div>'
      +'<div style="font-size:11px;color:var(--tx2);margin-bottom:12px">Selecione o checklist pré-operacional a preencher. Cada um é registrado separadamente.</div>'
      +cards, 420);
    ov.querySelector('[data-x]').onclick=()=>ov.remove();
    ov.querySelectorAll('.ckl-card').forEach(b=>b.onclick=()=>{ ov.remove(); abrirForm(b.getAttribute('data-tp')); });
    carregarPendentes(ov);
  }

  // ---- Pendentes de hoje (abertos de manhã, aguardando finalização) ------
  async function carregarPendentes(ov){
    const box=ov.querySelector('#ckl-pendentes'); if(!box) return;
    const hoje=new Date(Date.now()-3*3600*1000).toISOString().slice(0,10);
    let rows=[];
    try{
      const q={ acao:'listar', data_ref:hoje, status:'pendente' }; const tid=tecId(); if(tid) q.tecnico_id=tid;
      const r=await fetch(WEBHOOK_CHECKLIST,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(q)}).then(x=>x.json());
      rows=(r&&r.ok&&r.checklists)||[];
    }catch(e){ return; } // offline/sem backend: some seção
    if(!rows.length){ box.innerHTML=''; return; }
    box.innerHTML='<div style="font-size:12px;font-weight:700;color:var(--y);margin-bottom:6px">⏳ Pendentes de hoje — finalizar no fim do dia</div>'
      + rows.map(row=>{
          const d=CKL[row.tipo]||{}; const idlbl=row.identificacao?(' · '+esc(row.identificacao)):'';
          return '<button class="ckl-fin" data-fin="'+row.id+'" style="display:flex;align-items:center;gap:10px;width:100%;text-align:left;background:var(--y2);border:1px solid var(--y3);border-radius:9px;padding:11px;margin-bottom:8px;cursor:pointer;color:var(--tx)">'
            +'<span style="font-size:20px">'+(d.icone||'📋')+'</span>'
            +'<span style="flex:1"><span style="display:block;font-weight:700;font-size:13px">'+esc(d.titulo||row.tipo)+idlbl+'</span>'
            +'<span style="font-size:11px;color:var(--y)">aberto hoje · toque para finalizar</span></span>'
            +'<span style="color:var(--y);font-size:16px">✓</span></button>';
        }).join('')
      + '<div style="border-top:1px solid var(--b);margin:4px 0 12px"></div>';
    box.querySelectorAll('.ckl-fin').forEach(b=>b.onclick=()=>{ const id=b.getAttribute('data-fin'); const row=rows.find(x=>String(x.id)===String(id)); ov.remove(); abrirFinalizar(row); });
  }

  // ---- Finalizar (fim do dia) --------------------------------------------
  function abrirFinalizar(row){
    if(!row) return; const d=CKL[row.tipo]||{};
    S={ fotos:{} };
    const fotosEntrega = (row.tipo==='veiculo' && d.fotosObrig) ? (
      '<div style="margin-top:12px;border-top:1px solid var(--b);padding-top:10px"><div style="font-weight:700;font-size:13px;color:var(--tx);margin-bottom:3px">📷 Fotos de entrega <span style="color:var(--r)">*</span></div>'
      +'<div style="font-size:11px;color:var(--tx2);margin-bottom:8px">Fotografe o veículo na devolução — prova de que voltou como saiu de manhã. As mesmas 5 faces (pode tirar mais de uma; não dá pra apagar).</div>'
      + d.fotosObrig.map(f=> fgrupo('entrega:'+f.slot, f.label, true)).join('')
      + (d.selfie ? fgrupo('entrega_selfie:'+d.selfie.slot, '🤳 '+d.selfie.label, true, '(na devolução — câmera frontal)', 'user', '🤳 Tirar selfie') : '')
      +'</div>'
    ) : '';
    const campos = (row.tipo==='veiculo')
      ? '<label style="display:block;font-size:12px;color:var(--tx);font-weight:600;margin-bottom:2px">KM final <span style="color:var(--r)">*</span></label>'
        +'<input id="fin-km" type="number" inputmode="numeric" style="width:100%;padding:9px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx);font-size:14px">'
        +(row.km_inicial!=null?'<div style="font-size:11px;color:var(--tx2);margin-top:3px">KM inicial registrado: <strong>'+esc(row.km_inicial)+'</strong></div>':'')
      : '<div style="display:flex;gap:8px"><div style="flex:1"><label style="display:block;font-size:12px;color:var(--tx);font-weight:600;margin-bottom:2px">Data final <span style="color:var(--r)">*</span></label><input id="fin-data" type="date" style="width:100%;padding:9px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx)"></div>'
        +'<div style="flex:1"><label style="display:block;font-size:12px;color:var(--tx);font-weight:600;margin-bottom:2px">Hora final</label><input id="fin-hora" type="time" style="width:100%;padding:9px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx)"></div></div>';
    const ov=overlay(
      '<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px"><span style="font-size:22px">'+(d.icone||'📋')+'</span><h3 style="font-family:var(--font-head);font-size:16px;color:var(--acc);flex:1">Finalizar — '+esc(d.titulo||row.tipo)+'</h3><button class="btn-sm btn-gray" data-x>✕</button></div>'
      +'<div style="font-size:11px;color:var(--tx2);margin-bottom:10px">'+(row.identificacao?('Identificação: <strong>'+esc(row.identificacao)+'</strong> · '):'')+'Aberto hoje. Informe o fechamento do dia.</div>'
      + campos
      + fotosEntrega
      +'<label style="display:block;font-size:12px;color:var(--tx);font-weight:600;margin:10px 0 2px">Observações finais</label>'
      +'<textarea id="fin-obs" rows="2" style="width:100%;padding:8px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx);font-size:12px;font-family:inherit" placeholder="opcional"></textarea>'
      +'<div id="fin-msg" style="font-size:11px;color:var(--r);min-height:14px;margin:8px 0 4px"></div>'
      +'<div style="display:flex;gap:8px"><button class="btn-sm btn-gray" data-x2 style="flex:1">Cancelar</button><button class="btn-sm btn-green" data-ok style="flex:2">✓ Finalizar</button></div>', 420);
    ov.querySelector('[data-x]').onclick=()=>ov.remove();
    ov.querySelector('[data-x2]').onclick=()=>ov.remove();
    wireFotoGrupos(ov.querySelector('.ckl-box'));
    ov.querySelector('[data-ok]').onclick=async function(){
      const msg=ov.querySelector('#fin-msg'); msg.style.color='var(--r)';
      const payload={ acao:'finalizar', id:row.id, observacoes:(ov.querySelector('#fin-obs').value||'') };
      if(row.tipo==='veiculo'){
        const km=ov.querySelector('#fin-km').value; if(!String(km).trim()){ msg.textContent='Informe o KM final'; return; } payload.km_final=km;
        for(const f of (d.fotosObrig||[])){ if(fcount('entrega:'+f.slot)<1){ msg.textContent='Falta a foto de entrega: '+f.label; return; } }
        if(d.selfie && fcount('entrega_selfie:'+d.selfie.slot)<1){ msg.textContent='Falta a selfie do colaborador na devolução.'; return; }
        const fotos=[]; (d.fotosObrig||[]).forEach(f=>{ (S.fotos['entrega:'+f.slot]||[]).forEach(p=>fotos.push({categoria:'obrigatoria',momento:'entrega',slot:f.slot,item_label:f.label,dataUrl:p.dataUrl,largura:p.w,altura:p.h})); });
        if(d.selfie) (S.fotos['entrega_selfie:'+d.selfie.slot]||[]).forEach(p=>fotos.push({categoria:'selfie',momento:'entrega',slot:'selfie',item_label:d.selfie.label,dataUrl:p.dataUrl,largura:p.w,altura:p.h}));
        payload.fotos=fotos;
      } else { const dt=ov.querySelector('#fin-data').value; if(!dt){ msg.textContent='Informe a data final'; return; } payload.data_final=dt; payload.hora_final=ov.querySelector('#fin-hora').value||''; }
      this.disabled=true; const o=this.textContent; this.textContent='⏳...'; msg.style.color='var(--tx2)'; msg.textContent='Enviando'+(payload.fotos?' '+payload.fotos.length+' foto(s)':'')+'...';
      try{ const r=await fetch(WEBHOOK_CHECKLIST,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}).then(x=>x.json());
        if(r&&r.ok){ say('Checklist finalizado ✓','ok'); ov.remove(); }
        else { msg.style.color='var(--r)'; msg.textContent='Erro: '+((r&&r.erro)||'falhou'); this.disabled=false; this.textContent=o; }
      }catch(e){ msg.style.color='var(--r)'; msg.textContent='Falha de rede: '+e.message; this.disabled=false; this.textContent=o; }
    };
  }

  // ---- Form por tipo -----------------------------------------------------
  function abrirForm(tipo){
    const d=CKL[tipo]; if(!d) return;
    S={ tipo, header:{}, resp:{}, probObs:{}, fotos:{}, pt:{atividade:[],maodeobra:[],perigos:[],epis:[],medidas:[],simnao:{}}, descricao:'', obs:'', assina:{feito:false,dataUrl:null}, aceite:false };
    const ov = d.especial ? renderPT(d) : renderPadrao(tipo,d);
    document.body.appendChild(ov);
  }

  function campoInput(c){
    const t=c.tipo||'text';
    return '<label style="display:block;font-size:11px;color:var(--tx2);margin:6px 0 2px">'+esc(c.label)+(c.req?' <span style="color:var(--r)">*</span>':'')+(c.hint?' <span style="color:var(--y)">· '+esc(c.hint)+'</span>':'')+'</label>'
      +'<input data-hk="'+c.k+'" type="'+t+'" '+(t==='number'?'inputmode="numeric"':'')+' style="width:100%;padding:8px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx);font-size:13px">';
  }

  // ---- Form padrão (veiculo/escada/cinto/furadeira) ----------------------
  function renderPadrao(tipo,d){
    const hdr = d.header.map(campoInput).join('');
    const fotosObrig = d.fotosObrig ? (
      '<div style="margin-top:14px"><div style="font-weight:700;font-size:13px;color:var(--tx);margin-bottom:4px">📷 Fotos obrigatórias <span style="color:var(--r)">*</span></div>'
      +'<div style="font-size:11px;color:var(--tx2);margin-bottom:8px">Registre as 5 faces. Pode tirar <strong>mais de uma por face</strong> (carro grande, aproxime pra pegar o detalhe). A foto tirada <strong>não pode ser apagada</strong>.</div>'
      + d.fotosObrig.map(f=> fgrupo('obrig:'+f.slot, f.label, true, (f.slot==='lateral_esq'||f.slot==='lateral_dir')?'(use o "+" p/ frente e traseira da lateral)':'')).join('')
      +'</div>'
    ) : '';
    // selfie do colaborador (prova de presença) — em TODOS os tipos
    const selfieB = d.selfie ? ('<div style="margin-top:14px"><div style="font-weight:700;font-size:13px;color:var(--tx);margin-bottom:4px">🤳 Selfie <span style="color:var(--r)">*</span></div>'
      + fgrupo('selfie:'+d.selfie.slot, d.selfie.label, true, '(prova de presença — câmera frontal)', 'user', '🤳 Tirar selfie') + '</div>') : '';

    const itens = d.itens.map((q,i)=>{
      const id=i+1;
      return '<div class="ckl-item" data-item="'+id+'" style="border-top:1px solid var(--b);padding:10px 0">'
        +'<div style="font-size:12.5px;color:var(--tx);line-height:1.45;margin-bottom:7px"><strong style="color:var(--acc)">'+id+'.</strong> '+esc(q)+'</div>'
        +'<div class="ckl-opts" style="display:flex;gap:6px">'
          +optBtn(id,'sim','Sim','var(--g)')+optBtn(id,'nao','Não','var(--r)')+optBtn(id,'na','N/A','var(--tx3)')
        +'</div>'
        +'<div class="ckl-prob" data-prob="'+id+'" style="display:none;margin-top:8px;background:var(--r2);border:1px solid var(--r3);border-radius:7px;padding:9px">'
          +'<div style="font-size:11px;color:var(--r);font-weight:700;margin-bottom:6px">⚠ Problema identificado — foto obrigatória (pode anexar várias com o "+")</div>'
          + fgrupo('prob:'+id, 'Fotos do problema', true)
          +'<input data-probobs="'+id+'" type="text" placeholder="descreva o problema (opcional)" style="width:100%;margin-top:3px;padding:7px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx);font-size:12px">'
        +'</div>'
      +'</div>';
    }).join('');

    const inner =
      head(d,tipo)
      + '<div style="font-weight:700;font-size:12px;color:var(--tx);margin:6px 0 2px">Dados</div>'
      + hdr
      + fotosObrig
      + selfieB
      + '<div style="margin-top:14px;font-weight:700;font-size:13px;color:var(--tx)">Itens de verificação</div>'
      + '<div style="font-size:11px;color:var(--tx2);margin-bottom:2px">Qualquer "Não" bloqueia o uso até avaliação da Segurança do Trabalho e exige foto.</div>'
      + itens
      + obsBloco()
      + assinaturaBloco()
      + footer();

    const ov=overlay(inner, 480);
    wirePadrao(ov,tipo,d);
    return ov;
  }

  function head(d,tipo){
    return '<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">'
      +'<span style="font-size:24px">'+d.icone+'</span>'
      +'<h3 style="font-family:var(--font-head);font-size:16px;color:var(--acc);flex:1">'+esc(d.titulo)+'</h3>'
      +'<button class="btn-sm btn-gray" data-x>✕</button></div>'
      +'<div style="font-size:11px;color:var(--tx2);margin-bottom:8px">Periodicidade: diária · Técnico: <strong>'+esc(tecNome()||('#'+(tecId()||'?')))+'</strong></div>';
  }
  function optBtn(id,val,txt,cor){
    return '<button type="button" class="ckl-opt" data-r="'+id+'" data-v="'+val+'" style="flex:1;padding:8px 0;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx2);font-size:12px;font-weight:600;cursor:pointer" data-cor="'+cor+'">'+txt+'</button>';
  }
  function obsBloco(){
    return '<div style="margin-top:14px"><label style="font-size:12px;color:var(--tx);font-weight:600">Observações / recomendações</label>'
      +'<textarea data-obs rows="2" style="width:100%;margin-top:4px;padding:8px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx);font-size:12px;font-family:inherit" placeholder="opcional"></textarea></div>';
  }
  function footer(){
    return '<div id="ckl-msg" style="font-size:11px;color:var(--r);min-height:14px;margin:10px 0 4px"></div>'
      +'<div style="display:flex;gap:8px"><button class="btn-sm btn-gray" data-cancel style="flex:1">Cancelar</button>'
      +'<button class="btn-sm btn-green" data-enviar style="flex:2">✓ Enviar checklist</button></div>';
  }

  function setPrev(container, sel, dataUrl){
    const box=container.querySelector(sel); if(!box) return;
    box.style.display='flex';
    box.innerHTML='<img src="'+dataUrl+'" style="width:100%;height:100%;max-height:120px;object-fit:cover;border-radius:6px">';
  }

  function wirePadrao(ov,tipo,d){
    const box=ov.querySelector('.ckl-box');
    ov.querySelector('[data-x]').onclick=()=>confirmClose(ov);
    ov.querySelector('[data-cancel]').onclick=()=>confirmClose(ov);
    // header inputs
    box.querySelectorAll('[data-hk]').forEach(inp=>inp.oninput=()=>{ S.header[inp.getAttribute('data-hk')]=inp.value; });
    box.querySelector('[data-obs]').oninput=function(){ S.obs=this.value; };
    // opção sim/nao/na
    box.querySelectorAll('.ckl-opt').forEach(b=>b.onclick=function(){
      const id=this.getAttribute('data-r'), v=this.getAttribute('data-v');
      S.resp[id]=v;
      // visual
      this.parentNode.querySelectorAll('.ckl-opt').forEach(x=>{ x.style.background='var(--bg)'; x.style.color='var(--tx2)'; x.style.borderColor='var(--b2)'; });
      this.style.background=this.getAttribute('data-cor'); this.style.color='#001018'; this.style.borderColor=this.getAttribute('data-cor');
      const prob=box.querySelector('[data-prob="'+id+'"]');
      if(prob) prob.style.display = (v==='nao')?'block':'none';
      if(v!=='nao'){ delete S.fotos['prob:'+id]; const tw=box.querySelector('[data-fthumbs="prob:'+id+'"]'); if(tw) tw.innerHTML=''; }
    });
    wireFotoGrupos(box);
    box.querySelectorAll('[data-probobs]').forEach(inp=>inp.oninput=function(){ S.probObs[this.getAttribute('data-probobs')]=this.value; });
    wireAssinatura(ov);
    // enviar
    ov.querySelector('[data-enviar]').onclick=()=>enviarPadrao(ov,tipo,d);
  }

  async function enviarPadrao(ov,tipo,d){
    const box=ov.querySelector('.ckl-box'); const msg=box.querySelector('#ckl-msg');
    const fail=(t)=>{ msg.style.color='var(--r)'; msg.textContent=t; msg.scrollIntoView&&msg.scrollIntoView({block:'center'}); };
    // ident obrigatório
    const identCampo=(d.header.find(h=>h.req)||{}).k;
    if(identCampo && !String(S.header[identCampo]||'').trim()) return fail('Preencha: '+(d.header.find(h=>h.req).label));
    // todos itens respondidos
    for(let i=1;i<=d.itens.length;i++){ if(!S.resp[i]) return fail('Responda o item '+i+' ('+d.itens[i-1].slice(0,40)+'…)'); }
    // fotos obrigatórias (>=1 por face)
    if(d.fotosObrig){ for(const f of d.fotosObrig){ if(fcount('obrig:'+f.slot)<1) return fail('Falta a foto obrigatória: '+f.label); } }
    // selfie do colaborador com o veículo (prova de presença)
    if(d.selfie && fcount('selfie:'+d.selfie.slot)<1) return fail('Falta a selfie do colaborador com o veículo.');
    // >=1 foto p/ cada "não"
    for(let i=1;i<=d.itens.length;i++){ if(S.resp[i]==='nao' && fcount('prob:'+i)<1) return fail('Item '+i+' marcado "Não": registre a foto do problema.'); }
    // assinatura + aceite
    if(!S.assina||!S.assina.feito||!S.assina.dataUrl) return fail('Assine no campo de assinatura.');
    if(!S.aceite) return fail('Marque o termo de aceite para assinar.');

    const respostas=d.itens.map((q,i)=>{ const id=i+1; return {id, pergunta:q, resposta:S.resp[id], obs:S.probObs[id]||''}; });
    const identificacao=String(S.header[d.ident]||'').trim();
    const assin=await montarAssinatura({ tipo, identificacao, cabecalho:S.header, respostas, observacoes:S.obs||'' });
    const fotos=[];
    if(d.fotosObrig) d.fotosObrig.forEach(f=>{ (S.fotos['obrig:'+f.slot]||[]).forEach(p=>fotos.push({categoria:'obrigatoria',momento:'abertura',slot:f.slot,item_label:f.label,dataUrl:p.dataUrl,largura:p.w,altura:p.h})); });
    if(d.selfie) (S.fotos['selfie:'+d.selfie.slot]||[]).forEach(p=>fotos.push({categoria:'selfie',momento:'abertura',slot:'selfie',item_label:d.selfie.label,dataUrl:p.dataUrl,largura:p.w,altura:p.h}));
    d.itens.forEach((q,i)=>{ const id=i+1; (S.fotos['prob:'+id]||[]).forEach(p=>fotos.push({categoria:'problema',slot:'problema',item_id:String(id),item_label:q,dataUrl:p.dataUrl,largura:p.w,altura:p.h})); });
    fotos.push({categoria:'assinatura',slot:'responsavel',item_label:'Assinatura do responsável',dataUrl:S.assina.dataUrl});

    const payload={ acao:'enviar', tipo, tecnico_id:tecId(), tecnico_nome:tecNome(),
      local:S.header.local||'', identificacao,
      km_inicial:S.header.km_inicial||null, km_final:S.header.km_final||null,
      cabecalho:S.header, respostas, observacoes:S.obs||'', app_versao:APP_VER,
      assinatura_hash:assin.hash, assinatura_evidencia:assin.evidencia, fotos };
    submit(ov,box,payload);
  }

  // ---- Form PT -----------------------------------------------------------
  function renderPT(d){
    const campos=d.campos.map(campoInput).join('');
    const chkGroup=(arr,key,cols)=> '<div style="display:grid;grid-template-columns:repeat('+(cols||1)+',1fr);gap:4px 10px">'
      + arr.map((o,i)=>'<label style="display:flex;align-items:flex-start;gap:6px;font-size:12px;color:var(--tx);line-height:1.35"><input type="checkbox" data-grp="'+key+'" value="'+esc(o)+'" style="margin-top:2px">'+esc(o)+'</label>').join('')
      + '</div>';
    const grupos=d.grupos.map(g=>
      '<details style="margin-top:10px;border:1px solid var(--b);border-radius:8px;padding:8px 10px"><summary style="font-weight:700;font-size:13px;color:var(--acc);cursor:pointer">'+esc(g.titulo)+' <span data-cnt="'+g.k+'" style="color:var(--tx2);font-weight:400">(0)</span></summary><div style="margin-top:8px">'+chkGroup(g.ops,g.k,1)+'</div></details>'
    ).join('');
    const simnao=d.simnao.map(s=>
      '<div style="display:flex;align-items:center;gap:10px;margin-top:6px"><span style="flex:1;font-size:12px;color:var(--tx)">'+esc(s.label)+'</span>'
      +'<button type="button" class="pt-sn" data-sn="'+s.k+'" data-v="sim" style="padding:5px 12px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx2);font-size:12px;cursor:pointer">Sim</button>'
      +'<button type="button" class="pt-sn" data-sn="'+s.k+'" data-v="nao" style="padding:5px 12px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx2);font-size:12px;cursor:pointer">Não</button></div>'
    ).join('');
    const inner=
      head(d,'pt')
      +'<div style="font-weight:700;font-size:12px;color:var(--tx);margin:6px 0 2px">Identificação da atividade</div>'
      + chkGroup(d.atividade,'atividade',1)
      +'<div style="font-weight:700;font-size:12px;color:var(--tx);margin:12px 0 2px">Mão-de-obra</div>'
      + chkGroup(d.maodeobra,'maodeobra',3)
      + simnao
      +'<div style="font-weight:700;font-size:12px;color:var(--tx);margin:12px 0 2px">Dados</div>'
      + campos
      +'<label style="display:block;font-size:11px;color:var(--tx2);margin:6px 0 2px">Descrição do trabalho</label>'
      +'<textarea data-descricao rows="2" style="width:100%;padding:8px;border:1px solid var(--b2);border-radius:6px;background:var(--bg);color:var(--tx);font-size:12px;font-family:inherit"></textarea>'
      + grupos
      + (d.selfie ? ('<div style="margin-top:14px"><div style="font-weight:700;font-size:13px;color:var(--tx);margin-bottom:4px">🤳 Selfie <span style="color:var(--r)">*</span></div>'+fgrupo('selfie:'+d.selfie.slot, d.selfie.label, true, '(prova de presença — câmera frontal)', 'user', '🤳 Tirar selfie')+'</div>') : '')
      +'<div style="margin-top:14px"><div style="font-weight:700;font-size:13px;color:var(--tx);margin-bottom:4px">📷 Fotos (opcional)</div>'
        +'<div class="pt-fotos" style="display:flex;gap:6px;flex-wrap:wrap"></div>'
        +'<label style="display:inline-block;margin-top:6px;background:var(--acc3);color:var(--acc);font-size:11px;font-weight:600;padding:6px 10px;border-radius:5px;cursor:pointer">+ Adicionar foto<input type="file" accept="image/*" capture="environment" data-ptfoto style="display:none"></label></div>'
      + obsBloco()
      + assinaturaBloco()
      + footer();
    const ov=overlay(inner, 520);
    wirePT(ov,d);
    return ov;
  }

  function wirePT(ov,d){
    const box=ov.querySelector('.ckl-box');
    S.ptFotos=[];
    ov.querySelector('[data-x]').onclick=()=>confirmClose(ov);
    ov.querySelector('[data-cancel]').onclick=()=>confirmClose(ov);
    box.querySelectorAll('[data-hk]').forEach(inp=>inp.oninput=()=>{ S.header[inp.getAttribute('data-hk')]=inp.value; });
    box.querySelector('[data-descricao]').oninput=function(){ S.descricao=this.value; };
    box.querySelector('[data-obs]').oninput=function(){ S.obs=this.value; };
    box.querySelectorAll('[data-grp]').forEach(c=>c.onchange=function(){
      const g=this.getAttribute('data-grp'); const arr=S.pt[g]||(S.pt[g]=[]);
      if(this.checked){ if(arr.indexOf(this.value)<0) arr.push(this.value); }
      else { const k=arr.indexOf(this.value); if(k>=0) arr.splice(k,1); }
      const cnt=box.querySelector('[data-cnt="'+g+'"]'); if(cnt) cnt.textContent='('+arr.length+')';
    });
    box.querySelectorAll('.pt-sn').forEach(b=>b.onclick=function(){
      const k=this.getAttribute('data-sn'), v=this.getAttribute('data-v');
      S.pt.simnao[k]=v;
      this.parentNode.querySelectorAll('.pt-sn[data-sn="'+k+'"]').forEach(x=>{ x.style.background='var(--bg)'; x.style.color='var(--tx2)'; });
      this.style.background=(v==='sim')?'var(--g)':'var(--r)'; this.style.color='#001018';
    });
    box.querySelector('[data-ptfoto]').onchange=async function(){
      const f=this.files&&this.files[0]; if(!f) return;
      try{ const r=await compress(f); S.ptFotos.push(r);
        const wrap=box.querySelector('.pt-fotos');
        wrap.appendChild(el('<div style="width:60px;height:60px;border-radius:6px;overflow:hidden;border:1px solid var(--b2)"><img src="'+r.dataUrl+'" style="width:100%;height:100%;object-fit:cover"></div>'));
      }catch(e){ say('Falha na foto','err'); }
      this.value='';
    };
    wireFotoGrupos(box);
    wireAssinatura(ov);
    ov.querySelector('[data-enviar]').onclick=()=>enviarPT(ov,d);
  }

  async function enviarPT(ov,d){
    const box=ov.querySelector('.ckl-box'); const msg=box.querySelector('#ckl-msg');
    const fail=(t)=>{ msg.style.color='var(--r)'; msg.textContent=t; };
    if(!String(S.header.local||'').trim()) return fail('Preencha: Local de trabalho');
    if(d.selfie && fcount('selfie:'+d.selfie.slot)<1) return fail('Falta a selfie do colaborador no local.');
    if(!S.assina||!S.assina.feito||!S.assina.dataUrl) return fail('Assine no campo de assinatura.');
    if(!S.aceite) return fail('Marque o termo de aceite para assinar.');
    const cabecalho=Object.assign({}, S.header, {
      atividade:S.pt.atividade, maodeobra:S.pt.maodeobra, simnao:S.pt.simnao,
      perigos:S.pt.perigos, epis:S.pt.epis, medidas:S.pt.medidas, descricao:S.descricao||''
    });
    const identificacao=String(S.header.local||'').trim();
    const assin=await montarAssinatura({ tipo:'pt', identificacao, cabecalho, respostas:[], observacoes:S.obs||'' });
    const fotos=(S.ptFotos||[]).map((p,i)=>({categoria:'anexo',slot:'pt',item_id:String(i),item_label:'Anexo PT',dataUrl:p.dataUrl,largura:p.w,altura:p.h}));
    if(d.selfie) (S.fotos['selfie:'+d.selfie.slot]||[]).forEach(p=>fotos.push({categoria:'selfie',momento:'abertura',slot:'selfie',item_label:d.selfie.label,dataUrl:p.dataUrl,largura:p.w,altura:p.h}));
    fotos.push({categoria:'assinatura',slot:'responsavel',item_label:'Assinatura do responsável',dataUrl:S.assina.dataUrl});
    const payload={ acao:'enviar', tipo:'pt', tecnico_id:tecId(), tecnico_nome:tecNome(),
      local:S.header.local||'', identificacao,
      cabecalho, respostas:[], observacoes:S.obs||'', app_versao:APP_VER,
      assinatura_hash:assin.hash, assinatura_evidencia:assin.evidencia, fotos };
    submit(ov,box,payload);
  }

  // ---- Envio comum -------------------------------------------------------
  async function submit(ov,box,payload){
    const btn=ov.querySelector('[data-enviar]'); const msg=box.querySelector('#ckl-msg');
    btn.disabled=true; const orig=btn.textContent; btn.textContent='⏳ Enviando...'; msg.style.color='var(--tx2)'; msg.textContent='Enviando '+(payload.fotos?payload.fotos.length:0)+' foto(s)...';
    // geo (best-effort, não bloqueia)
    try{ const pos=await new Promise((res)=>{ if(!navigator.geolocation) return res(null); navigator.geolocation.getCurrentPosition(p=>res(p),()=>res(null),{timeout:4000,maximumAge:60000}); });
      if(pos) payload.geo={lat:pos.coords.latitude,lng:pos.coords.longitude}; }catch(e){}
    try{
      const r=await fetch(WEBHOOK_CHECKLIST,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}).then(x=>x.json());
      if(r&&r.ok){
        const pend = (r.status==='pendente');
        say((pend?'Checklist aberto ✓ — finalize no fim do dia':'Checklist enviado ✓')+(r.tem_problema?(' · '+r.qtd_problemas+' problema(s)'):''),'ok');
        ov.remove();
      } else { msg.style.color='var(--r)'; msg.textContent='Erro: '+((r&&r.erro)||'resposta inválida'); btn.disabled=false; btn.textContent=orig; }
    }catch(e){ msg.style.color='var(--r)'; msg.textContent='Falha de rede: '+e.message; btn.disabled=false; btn.textContent=orig; }
  }

  function confirmClose(ov){
    const temDados = S && (Object.keys(S.resp||{}).length || Object.keys(S.header||{}).some(k=>S.header[k]) || (S.ptFotos&&S.ptFotos.length));
    if(temDados && !confirm('Descartar este checklist? Os dados preenchidos serão perdidos.')) return;
    ov.remove();
  }

  // ---- Botão na barra de sessão ------------------------------------------
  function montarBotao(){
    const bar=document.getElementById('sessao-bar'); if(!bar) return;
    if(document.getElementById('btn-checklist')) return;
    const b=document.createElement('button');
    b.className='btn-sess'; b.id='btn-checklist'; b.title='Checklists pré-operacionais'; b.textContent='📋 Checklists';
    const ref=document.getElementById('btn-config')||document.getElementById('btn-tema');
    bar.insertBefore(b, ref||null);
    b.addEventListener('click', abrirSeletor);
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',montarBotao); else montarBotao();
  // reidrata o botão caso a barra seja recriada no login
  const _mo=new MutationObserver(()=>{ if(document.getElementById('sessao-bar') && !document.getElementById('btn-checklist')) montarBotao(); });
  try{ _mo.observe(document.body,{childList:true,subtree:true}); }catch(e){}

  window.abrirChecklists = abrirSeletor;
})();

