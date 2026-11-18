// ============================================================================
// checklist-acao — ESCRITA/LEITURA dos checklists pré-operacionais no Supabase.
// Fluxo NOVO e ISOLADO (webhook/tabelas/bucket próprios — não toca nada existente):
// pode ser criado direto no n8n de PRODUÇÃO (carajasnet-n8n.bwadmr.easypanel.host).
// Node: Webhook(POST /checklist-acao) -> Code(este) -> Respond to Webhook.
// ----------------------------------------------------------------------------
// Ações:
//   enviar  { tipo, tecnico_id, tecnico_nome, local, identificacao, cabecalho,
//             respostas[], observacoes, geo, app_versao, fotos[] }
//       foto = { categoria:'obrigatoria'|'problema', slot, item_id, item_label,
//                dataUrl:'data:image/jpeg;base64,...' }
//       -> grava a linha, sobe cada foto no Storage (bucket "checklists") e
//          grava 1 linha por foto. tem_problema/qtd_problemas vêm das respostas.
//   listar  { tipo?, data_ref?, identificacao?, tecnico_id?, tem_problema?, limit? }
//   obter   { id }            -> checklist + fotos
//   comparar{ placa, slot? }  -> view v_cks_pwa_veiculo_fotos_comparar (p/ Hermes)
// ============================================================================
const SUPA_URL = 'https://carajasnet-supabase.bwadmr.easypanel.host'; // base do Supabase
const SUPA_KEY = 'COLE_A_SERVICE_ROLE_KEY_AQUI';                      // service_role (NÃO a anon)
const BUCKET   = 'checklists';
const FALLBACK_BASE64 = true;  // se o upload no Storage falhar, guarda base64 na linha
// Este n8n corrompe upload binário (todos os helpers HTTP serializam o Buffer como JSON,
// e fetch/require estão bloqueados). Por isso guardamos a foto como base64 no banco.
// Quando o Storage binário for viável (nó HTTP Request binário ou upgrade do n8n), por true.
const USAR_STORAGE = false;

const REST = SUPA_URL.replace(/\/+$/,'') + '/rest/v1';
const STO  = SUPA_URL.replace(/\/+$/,'') + '/storage/v1';
function supaHeaders(extra){ return Object.assign({ 'apikey':SUPA_KEY, 'Authorization':'Bearer '+SUPA_KEY }, extra||{}); }

async function supaInsert(table, row, representation){
  return await this.helpers.httpRequest({ method:'POST', url:`${REST}/${table}`,
    headers: supaHeaders({ 'Content-Type':'application/json', 'Prefer': representation?'return=representation':'return=minimal' }),
    body: row, json:true });
}
async function supaSelect(table, qs){
  return await this.helpers.httpRequest({ method:'GET', url:`${REST}/${table}?${qs}`,
    headers: supaHeaders({ 'Accept':'application/json' }), json:true });
}
async function supaUpdate(table, qs, patch){
  return await this.helpers.httpRequest({ method:'PATCH', url:`${REST}/${table}?${qs}`,
    headers: supaHeaders({ 'Content-Type':'application/json', 'Prefer':'return=representation' }),
    body: patch, json:true });
}
function num(v){ if(v==null||v==='') return null; const n=Number(String(v).replace(/[^0-9.,-]/g,'').replace(',','.')); return isFinite(n)?n:null; }
function slug(s){ return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-zA-Z0-9]+/g,'_').replace(/^_+|_+$/g,'').toLowerCase()||'x'; }
function nowSP(){ const d=new Date(); return d.toISOString(); }
function dateRef(body){ if(body && body.data_ref) return String(body.data_ref).slice(0,10); const d=new Date(Date.now()-3*3600*1000); return d.toISOString().slice(0,10); }

// sobe UMA foto no Storage; devolve {url, storage_path}.
// IMPORTANTE: o this.helpers.httpRequest do n8n JSON-ifica o Buffer
// ({"type":"Buffer","data":[...]}) mesmo com json:false — guardava TEXTO no lugar
// da imagem. Usamos fetch nativo (undici manda o Buffer CRU); fallback via stream.
async function storagePut(path, buffer, contentType){
  const url = `${STO}/object/${BUCKET}/${path}`;
  const headers = supaHeaders({ 'Content-Type':contentType||'image/jpeg', 'x-upsert':'true' });
  // helper LEGADO request (lib `request`): manda Buffer cru, sem JSON-ificar.
  if (this.helpers && typeof this.helpers.request === 'function'){
    await this.helpers.request({ method:'POST', uri:url, headers, body: buffer, encoding:null });
    return { url: `${STO}/object/public/${BUCKET}/${path}`, storage_path: `${BUCKET}/${path}` };
  }
  // sem helper binário → joga pro fallback base64 (a foto não se perde; o BI renderiza por data URI)
  throw new Error('sem helper binario p/ Storage');
}
function decodeDataUrl(dataUrl){
  const m = String(dataUrl||'').match(/^data:([^;]+);base64,(.*)$/s);
  if(!m) return null;
  return { contentType:m[1], buffer: Buffer.from(m[2],'base64'), ext: (m[1].split('/')[1]||'jpg').replace('jpeg','jpg') };
}
function errInfo(e){ const c=e.httpCode||e.statusCode||(e.response&&e.response.statusCode)||''; let d=''; try{ const b=e.response&&e.response.body; if(b) d=typeof b==='string'?b:JSON.stringify(b);}catch(_){} return 'HTTP '+c+' '+(e.message||'')+(d?(' :: '+String(d).slice(0,500)):''); }

// sobe cada foto no Storage e grava 1 linha por foto (com momento abertura/entrega).
async function processarFotos(fotos, meta){
  let ok=0; const falhas=[]; const arr=Array.isArray(fotos)?fotos:[];
  for(let i=0;i<arr.length;i++){
    const ft=arr[i]||{}; const dec=decodeDataUrl(ft.dataUrl);
    if(!dec){ falhas.push('foto '+i+': dataUrl inválida'); continue; }
    const momento = ft.momento || meta.momentoPadrao || 'abertura';
    const nome = [slug(meta.tipo), slug(ft.categoria||'foto'), slug(momento), slug(ft.slot||ft.item_id||i)].join('_')+'_'+meta.checklist_id+'_'+i+'.'+dec.ext;
    const path = [meta.tipo, slug(meta.identificacao||'sem_id'), meta.data_ref, nome].join('/');
    let up=null;
    if (USAR_STORAGE){
      try { up = await storagePut.call(this, path, dec.buffer, dec.contentType); }
      catch(e){ falhas.push('foto '+i+' storage: '+errInfo(e)); up=null; }
    }
    // USAR_STORAGE=false → up fica null → guarda base64 (FALLBACK_BASE64), BI renderiza por data URI
    const fRow = { checklist_id:meta.checklist_id, tipo:meta.tipo, identificacao:meta.identificacao||null, data_ref:meta.data_ref,
      categoria: ft.categoria||'obrigatoria', momento, slot: ft.slot||null,
      item_id: ft.item_id!=null?String(ft.item_id):null, item_label: ft.item_label||null,
      url: up?up.url:null, storage_path: up?up.storage_path:null,
      foto_base64: (!up && FALLBACK_BASE64)?ft.dataUrl:null,
      tecnico_id: meta.tecnico_id||null, tecnico_nome: meta.tecnico_nome||null };
    try { await supaInsert.call(this,'cks_pwa_checklist_fotos', fRow, false); ok++; }
    catch(e){ falhas.push('foto '+i+' insert: '+errInfo(e)); }
  }
  return { ok, falhas };
}

const body = ($input.first().json.body) || $input.first().json || {};
const acao = String(body.acao||'enviar').trim();

try {
  // ───────────────────────── LEITURA ─────────────────────────
  if (acao === 'listar'){
    const f=[];
    if(body.tipo)          f.push('tipo=eq.'+encodeURIComponent(body.tipo));
    if(body.data_ref)      f.push('data_ref=eq.'+encodeURIComponent(String(body.data_ref).slice(0,10)));
    if(body.identificacao) f.push('identificacao=eq.'+encodeURIComponent(body.identificacao));
    if(body.tecnico_id)    f.push('tecnico_id=eq.'+encodeURIComponent(body.tecnico_id));
    if(body.status)        f.push('status=eq.'+encodeURIComponent(body.status));
    if(body.tem_problema!=null) f.push('tem_problema=is.'+(body.tem_problema?'true':'false'));
    f.push('order=data_hora.desc'); f.push('limit='+(parseInt(body.limit,10)||100));
    const rows = await supaSelect.call(this,'cks_pwa_checklists', f.join('&'));
    return [{ json:{ ok:true, total:(rows||[]).length, checklists:rows||[] } }];
  }
  if (acao === 'obter'){
    const id=String(body.id||'').trim(); if(!id) return [{json:{ok:false,erro:'id'}}];
    const rows = await supaSelect.call(this,'cks_pwa_checklists','id=eq.'+id+'&limit=1');
    const fotos= await supaSelect.call(this,'cks_pwa_checklist_fotos','checklist_id=eq.'+id+'&order=id.asc&select=id,categoria,momento,slot,item_id,item_label,url,storage_path');
    return [{ json:{ ok:true, checklist:(rows&&rows[0])||null, fotos:fotos||[] } }];
  }
  if (acao === 'comparar'){
    const f=[]; if(body.placa) f.push('placa=eq.'+encodeURIComponent(body.placa));
    if(body.slot) f.push('slot=eq.'+encodeURIComponent(body.slot));
    f.push('order=placa.asc,slot.asc,data_ref.desc'); f.push('limit='+(parseInt(body.limit,10)||200));
    const rows = await supaSelect.call(this,'v_cks_pwa_veiculo_fotos_comparar', f.join('&'));
    return [{ json:{ ok:true, total:(rows||[]).length, comparacoes:rows||[] } }];
  }

  // ───────────── FINALIZAR (fim do dia: KM final / data final) ─────────────
  if (acao === 'finalizar'){
    const id=String(body.id||'').trim(); if(!id) return [{ json:{ ok:false, erro:'id' } }];
    const rowsNow = await supaSelect.call(this,'cks_pwa_checklists','id=eq.'+id+'&limit=1&select=id,cabecalho,observacoes,tipo,status,identificacao,data_ref,tecnico_id,tecnico_nome');
    const atual = rowsNow&&rowsNow[0]; if(!atual) return [{ json:{ ok:false, erro:'checklist não encontrado' } }];
    const patch = { status:'finalizado', finalizado_em: nowSP() };
    const kmf = num(body.km_final); if(kmf!=null) patch.km_final = kmf;
    const cabNew = Object.assign({}, atual.cabecalho||{});
    if(body.km_final!=null)   cabNew.km_final   = body.km_final;
    if(body.data_final!=null) cabNew.data_final = body.data_final;
    if(body.hora_final!=null) cabNew.hora_final = body.hora_final;
    patch.cabecalho = cabNew;
    if(body.observacoes!=null && String(body.observacoes).trim())
      patch.observacoes = [atual.observacoes||'', String(body.observacoes).trim()].filter(Boolean).join(' | ');
    const upd = await supaUpdate.call(this,'cks_pwa_checklists','id=eq.'+id, patch);
    // fotos de ENTREGA (fim do dia) — prova de que o carro voltou como saiu
    let fr={ok:0,falhas:[]};
    if(Array.isArray(body.fotos) && body.fotos.length){
      fr = await processarFotos.call(this, body.fotos, { checklist_id:id, tipo:atual.tipo, identificacao:atual.identificacao,
        data_ref:atual.data_ref, tecnico_id:atual.tecnico_id, tecnico_nome:atual.tecnico_nome, momentoPadrao:'entrega' });
    }
    return [{ json:{ ok:true, id, fotos_gravadas:fr.ok, falhas:(fr.falhas.length?fr.falhas:undefined), checklist:(Array.isArray(upd)?upd[0]:upd) } }];
  }

  // ───────────────────────── ESCRITA (enviar) ─────────────────────────
  if (acao === 'enviar'){
    const tipo = String(body.tipo||'').trim();
    const TIPOS = ['veiculo','escada','cinto','furadeira','pt'];
    if(TIPOS.indexOf(tipo)<0) return [{ json:{ ok:false, erro:'tipo inválido: '+tipo } }];

    const respostas = Array.isArray(body.respostas)?body.respostas:[];
    const problemas = respostas.filter(r => String(r&&r.resposta||'').toLowerCase()==='nao');
    const data_ref  = dateRef(body);

    // ciclo abrir->finalizar: veículo (precisa KM final) e PT (precisa data final)
    const cab = body.cabecalho||{};
    const km_inicial = num(body.km_inicial!=null?body.km_inicial:cab.km_inicial);
    const km_final   = num(body.km_final  !=null?body.km_final  :cab.km_final);
    const temDataFinal = !!(cab.data_final && String(cab.data_final).trim());
    const finalizavel = (tipo==='veiculo' || tipo==='pt');
    const jaFinalizou = (tipo==='veiculo') ? (km_final!=null) : (tipo==='pt' ? temDataFinal : true);
    const statusCiclo = finalizavel ? (jaFinalizou?'finalizado':'pendente') : 'finalizado';

    const linha = {
      tipo,
      tecnico_id:   body.tecnico_id!=null?String(body.tecnico_id):null,
      tecnico_nome: body.tecnico_nome||null,
      data_ref,
      data_hora:    nowSP(),
      local:        body.local||null,
      identificacao:body.identificacao||null,
      cabecalho:    body.cabecalho||{},
      respostas,
      tem_problema: problemas.length>0,
      qtd_problemas:problemas.length,
      observacoes:  body.observacoes||null,
      geo:          body.geo||null,
      app_versao:   body.app_versao||null,
      km_inicial, km_final,
      finalizado_em: statusCiclo==='finalizado' ? nowSP() : null,
      status:       statusCiclo,
      assinatura_hash:      body.assinatura_hash||null,
      assinatura_evidencia: body.assinatura_evidencia||null
    };
    const ins = await supaInsert.call(this,'cks_pwa_checklists', linha, true);
    const checklist = Array.isArray(ins)?ins[0]:ins;
    const id = checklist && checklist.id;
    if(!id) return [{ json:{ ok:false, erro:'falha ao gravar checklist', resp:ins } }];

    // fotos (abertura)
    const fotos = Array.isArray(body.fotos)?body.fotos:[];
    const r = await processarFotos.call(this, fotos, { checklist_id:id, tipo, identificacao:body.identificacao,
      data_ref, tecnico_id:linha.tecnico_id, tecnico_nome:linha.tecnico_nome, momentoPadrao:'abertura' });
    return [{ json:{ ok:true, id, tipo, data_ref, status:statusCiclo, tem_problema:linha.tem_problema,
      qtd_problemas:linha.qtd_problemas, fotos_gravadas:r.ok, fotos_enviadas:fotos.length,
      falhas: r.falhas.length?r.falhas:undefined } }];
  }

  return [{ json:{ ok:false, erro:'ação não suportada: '+acao } }];
} catch(e){
  return [{ json:{ ok:false, erro: errInfo(e) } }];
}
