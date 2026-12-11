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

  var _fetch = window.fetch.bind(window);

  window.fetch = function (input, init) {
    var url = (typeof input === 'string') ? input
      : (input && typeof input.href === 'string') ? input.href   // URL
      : (input && input.url) || '';
    var metodo = (init && init.method) || (input && typeof input === 'object' && input.method) || 'GET';
    if (!init || !precisaSessao(url, metodo)) return _fetch(input, init);

    return obterJwt().then(function (jwt) {
      var novo = injetarNoCorpo(init.body, jwt);
      if (novo === null) return _fetch(input, init);
      var init2 = Object.assign({}, init, { body: novo });
      return _fetch(input, init2);
    });
  };

  window.IxcSessaoFetch = {
    definirJwt: function (jwt) { cacheJwt = jwt || null; },
    limpar: function () { cacheJwt = null; },
    obterJwt: obterJwt,
    // exportados p/ testes
    _precisaSessao: precisaSessao,
    _injetarNoCorpo: injetarNoCorpo
  };
})();
