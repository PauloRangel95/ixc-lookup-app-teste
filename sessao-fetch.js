/* IXC Lookup — injeção central da sessão assinada (JWT) nas chamadas ao n8n.
 * v1.13.0 — Carregado ANTES de chrome-shim.js / auth.js / logger.js / popup.js / permissoes.js.
 *
 * Todo POST para https://carajasnet-n8n.bwadmr.easypanel.host/webhook/* (exceto ixc-login
 * e ixc-sessao-renovar) recebe o campo `sessao` no corpo JSON. Nada mais muda: os campos
 * existentes (token, usar_token_master, ...) são preservados e NENHUM header é adicionado
 * (header customizado dispararia preflight CORS).
 *
 * Como este arquivo envolve window.fetch antes do chrome-shim, o proxy OLT do PWA
 * (ixc-olt-proxy) também passa por aqui. Chamadas diretas a outros hosts (ex.: carajas.oltcloud.co
 * na extensão) não são tocadas.
 *
 * v1.13.0 — Gate do servidor: quando um webhook rejeita, ele responde HTTP 401 com
 * {ok:false, sessao_invalida:true, erro}. 401 pode ser sessão vencida/inválida OU falta de
 * permissão para a ação. Aqui distinguimos os dois casos e disparamos um evento na window:
 *   - 'ixc-sessao-invalida' → sem JWT salvo, sessao_expira_em vencido ou renovação falhou;
 *   - 'ixc-sem-permissao'   → sessão continua válida (renovou) → é negação de permissão.
 * A resposta original é SEMPRE devolvida ao chamador sem alteração.
 */
(function () {
  var N8N_WEBHOOK = 'https://carajasnet-n8n.bwadmr.easypanel.host/webhook/';
  var EXCLUIDOS = ['ixc-login', 'ixc-sessao-renovar'];

  // Cache em memória (atualizado por Auth no login/renovação/logout). Se vazio, lê do storage.
  var cacheJwt = null;

  function lerSessaoStorage() {
    return new Promise(function (resolve) {
      try {
        if (!window.chrome || !chrome.storage || !chrome.storage.local) return resolve(null);
        chrome.storage.local.get(['ixc_sessao'], function (r) {
          var s = r && r.ixc_sessao;
          resolve((s && s.sessao) || null);
        });
      } catch (e) { resolve(null); }
    });
  }

  async function obterJwt() {
    if (cacheJwt) return cacheJwt;
    var jwt = await lerSessaoStorage();
    if (jwt) cacheJwt = jwt;
    return jwt;
  }

  function precisaSessao(url, metodo) {
    if (typeof url !== 'string' || url.indexOf(N8N_WEBHOOK) !== 0) return false;
    if (String(metodo || 'GET').toUpperCase() !== 'POST') return false;
    var nome = url.slice(N8N_WEBHOOK.length).split(/[?#\/]/)[0];
    return EXCLUIDOS.indexOf(nome) === -1;
  }

  // Devolve o novo corpo (string) com `sessao`, ou null se não der para injetar.
  function injetarNoCorpo(body, jwt) {
    if (typeof body !== 'string' || !jwt) return null;
    var obj;
    try { obj = JSON.parse(body); } catch (e) { return null; }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    if (!obj.sessao) obj.sessao = jwt;
    return JSON.stringify(obj);
  }

  // ── Tratamento de 401 do gate ──────────────────────────────────────────
  var RENOVAR_INTERVALO_MS = 30 * 1000; // no máximo 1 tentativa de renovação a cada 30s
  var ultimaRenovacao = { em: 0, ok: false, promessa: null };

  function lerSessaoCompleta() {
    return new Promise(function (resolve) {
      try {
        if (!window.chrome || !chrome.storage || !chrome.storage.local) return resolve(null);
        chrome.storage.local.get(['ixc_sessao'], function (r) { resolve((r && r.ixc_sessao) || null); });
      } catch (e) { resolve(null); }
    });
  }

  function disparar(nome, detalhe) {
    try { window.dispatchEvent(new CustomEvent(nome, { detail: detalhe })); } catch (e) {}
  }

  // Tenta renovar (com trava de 30s). Dentro da janela, reaproveita o último resultado.
  function tentarRenovar() {
    var agora = Date.now();
    if (ultimaRenovacao.promessa) return ultimaRenovacao.promessa;
    if (ultimaRenovacao.em && agora - ultimaRenovacao.em < RENOVAR_INTERVALO_MS) {
      return Promise.resolve(ultimaRenovacao.ok);
    }
    ultimaRenovacao.em = agora;
    var p = Promise.resolve()
      .then(function () {
        if (!window.Auth || typeof window.Auth.renovarSessao !== 'function') return null;
        return window.Auth.renovarSessao();
      })
      .then(function (s) { return !!(s && s.sessao); }, function () { return false; })
      .then(function (ok) { ultimaRenovacao.ok = ok; ultimaRenovacao.promessa = null; return ok; });
    ultimaRenovacao.promessa = p;
    return p;
  }

  async function tratar401(res, caminho) {
    var dados = null;
    try { dados = await res.clone().json(); } catch (e) { return; }
    if (typeof dados === 'string') { try { dados = JSON.parse(dados); } catch (e) { return; } }
    if (!dados || dados.sessao_invalida !== true) return;
    var detalhe = { webhook: caminho, erro: dados.erro || null };
    var s = await lerSessaoCompleta();
    var exp = s && Number(s.sessao_expira_em);
    if (!s || !s.sessao || (exp && exp <= Date.now())) {
      disparar('ixc-sessao-invalida', detalhe);
      return;
    }
    var ok = await tentarRenovar();
    disparar(ok ? 'ixc-sem-permissao' : 'ixc-sessao-invalida', detalhe);
  }

  var _fetch = window.fetch.bind(window);

  window.fetch = function (input, init) {
    var url = (typeof input === 'string') ? input
      : (input && typeof input.href === 'string') ? input.href   // URL
      : (input && input.url) || '';
    var metodo = (init && init.method) || (input && typeof input === 'object' && input.method) || 'GET';
    if (!init || !precisaSessao(url, metodo)) return _fetch(input, init);

    var caminho = url.slice(N8N_WEBHOOK.length).split(/[?#]/)[0];
    return obterJwt().then(function (jwt) {
      var novo = injetarNoCorpo(init.body, jwt);
      var init2 = (novo === null) ? init : Object.assign({}, init, { body: novo });
      return _fetch(input, init2);
    }).then(function (res) {
      // Não bloqueia o chamador: o tratamento roda em paralelo e a resposta volta intacta.
      if (res && res.status === 401) { tratar401(res, caminho).catch(function () {}); }
      return res;
    });
  };

  window.IxcSessaoFetch = {
    definirJwt: function (jwt) { cacheJwt = jwt || null; },
    limpar: function () { cacheJwt = null; },
    obterJwt: obterJwt,
    // exportados p/ testes
    _tratar401: tratar401,
    _resetRenovacao: function () { ultimaRenovacao = { em: 0, ok: false, promessa: null }; },
    _precisaSessao: precisaSessao,
    _injetarNoCorpo: injetarNoCorpo
  };
})();
