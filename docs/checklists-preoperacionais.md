# Checklists pré-operacionais (PWA do técnico)

Checklists de segurança **diários**, preenchidos pelo técnico no PWA, cada tipo
registrado **separadamente**. Fotos obrigatórias e foto automática quando um item
é marcado como problema. Dados vão para o Supabase via webhook n8n, prontos para
a auditoria do **Hermes** (varredura + comparação de fotos dia-a-dia).

> Frontend sendo testado no repo `ixc-lookup-app-teste` (vai para o PWA de
> produção `ixc-lookup-app`). O **backend é um fluxo NOVO e isolado** (webhook,
> tabelas próprias — não toca nada que já roda): n8n `carajasnet-n8n…` +
> Supabase `carajasnet-supabase…`.
>
> **ATUALIZAÇÃO (fotos = base64 no banco, não Storage):** este n8n corrompe
> upload binário (todos os helpers HTTP serializam o Buffer como JSON; `fetch`
> indisponível e `require` bloqueado no Code node). Por isso `USAR_STORAGE=false`
> e a foto é guardada em `cks_pwa_checklist_fotos.foto_base64` (data URI); `url`
> fica null. **Não precisa do bucket.** O gestor (BI) renderiza por base64.
> **Privacidade = RLS** (bloco 5 do SQL): só usuário autenticado lê; anônimo não;
> n8n grava via service_role. Follow-up: consertar Storage binário (nó HTTP
> Request binário ou upgrade do n8n) p/ não pesar o banco em escala.

## Tipos (5, separados)
| tipo | o quê | itens | fotos |
|------|-------|-------|-------|
| `veiculo`   | Veículo leve        | 16 Sim/Não/NA | **5 obrigatórias** (lat.esq/dir, frente, traseira, interna) + foto por "Não" |
| `escada`    | Escadas/passarelas  | 8 Sim/Não/NA  | foto por "Não" |
| `cinto`     | Cinto de segurança  | 12 Sim/Não/NA | foto por "Não" |
| `furadeira` | Furadeira portátil  | 12 Sim/Não/NA | foto por "Não" |
| `pt`        | Permissão de Trabalho | formulário (atividade, perigos, EPIs, medidas) | fotos opcionais |

Regra comum: qualquer **"Não"** bloqueia o uso até avaliação da Segurança do
Trabalho **e exige foto** do problema (além das 5 do veículo).

## Ciclo abrir → finalizar (fim do dia)
Veículo e PT **não** são preenchidos de uma vez:
- **Abrir (manhã):** inspeção + fotos + **KM inicial** (veículo) / **data inicial** (PT).
  KM/data final ficam em branco → o registro nasce `status = pendente`.
- **Finalizar (fim do dia):** o seletor de Checklists mostra os **pendentes de hoje**;
  o técnico toca, informa **KM final** (veículo) ou **data/hora final** (PT) → `status = finalizado`.

Escada/cinto/furadeira são instantâneos → já nascem `finalizado`.

## Arquitetura
```
PWA (popup.js, módulo checklist)
  └─ POST WEBHOOK_CHECKLIST  (testes-n8n-testes…/webhook/checklist-acao)
       └─ n8n Code node (n8n/checklist-acao.code.js)
            ├─ Supabase REST  → cks_pwa_checklists / cks_pwa_checklist_fotos
            └─ Supabase Storage (bucket "checklists") → URLs públicas das fotos
```
- Frontend: módulo autossuficiente no fim de `popup.js` (`__cklInit`), botão
  `📋 Checklists` na barra de sessão. Fotos comprimidas (JPEG ~1600px) antes do envio.
- Contrato do webhook: ver cabeçalho de `n8n/checklist-acao.code.js`.
  Ações: `enviar`, `finalizar`, `listar`, `obter`, `comparar`.

## Modelo de dados
`sql/cks_pwa_checklists.sql`:
- **cks_pwa_checklists** — cabeçalho + `respostas` (jsonb) + `tem_problema`/`qtd_problemas`
  + ciclo (`km_inicial/km_final/finalizado_em/status`).
- **cks_pwa_checklist_fotos** — 1 linha/foto com **identidade estável**
  (`identificacao`=placa, `slot`=face, `data_ref`) → base da comparação do Hermes.
- **v_cks_pwa_veiculo_fotos_comparar** — view que já traz, por (placa, face), a foto
  de hoje e a anterior lado a lado.

## Assinatura e validade jurídica (doc interno)
Cada checklist é **assinado pelo responsável** no próprio PWA, com **trilha de
evidência** (caminho escolhido p/ as 72h; gov.br fica como Fase 2):
- **Assinatura** no canvas (imagem salva como foto `categoria='assinatura'`).
- **Termo de aceite** por documento (texto + versão em `assinatura_evidencia.aceite`).
- **Identidade** do signatário = login IXC (`tecnico_id/nome`).
- **Carimbo de data/hora** (`assinado_em`), **GPS** e **user agent**.
- **Hash SHA-256** (`assinatura_hash`) do conteúdo canônico (chaves ordenadas:
  `{tipo, identificacao, cabecalho, respostas, observacoes, assinado_em}`) →
  **integridade reverificável**: o Hermes recomputa o hash e detecta alteração.

Base legal (doc interno, partes aceitam): MP 2.200-2/2001, art. 10, §2 + Lei
14.063/2020 (assinatura simples/avançada). **O jurídico/RH deve validar o texto do
termo de aceite** antes de produção. `crypto.subtle` exige HTTPS (GitHub Pages ✓).

## Deploy (passo a passo)
Backend é fluxo isolado → vai direto para **produção** (não interfere no que roda).
1. **Supabase (produção) — tabelas:** rode `sql/cks_pwa_checklists.sql` no SQL Editor.
2. **Supabase — Storage:** crie um bucket **público** `checklists`
   (Storage → New bucket → name `checklists`, Public = ON).
3. **n8n (produção `carajasnet-n8n…`):** importe `n8n/checklist-acao.workflow.json`
   (fluxo novo, webhook `/checklist-acao`). No Code node preencha `SUPA_KEY` com a
   **service_role key** (não a anon). **Ative** o workflow.
4. **PWA:** publique. `WEBHOOK_CHECKLIST` já aponta para `carajasnet-n8n…`; SW em `v50`.
   Botão `📋 Checklists` aparece após login. Para produção real, portar o módulo
   do `popup.js` + o `WEBHOOK_CHECKLIST` para o repo `ixc-lookup-app`.
5. **Testar:** login como técnico → 📋 Checklists → Veículo → preencher, 5 fotos,
   marcar um "Não" (exige foto), **assinar + aceite** → Enviar (nasce pendente) →
   reabrir Checklists → Pendentes → Finalizar com KM final.

## Hermes (auditoria) — pronta para produção
`hermes/cks-checklist-auditoria/SKILL.md`: skill no padrão `cks-*` que varre os
checklists do dia, sinaliza quem marcou problema e **detecta dano novo no veículo**
comparando a mesma face com o dia anterior. Mover para
`cks-comercial-main/.claude/skills/` quando subir à produção.
Campos de veredito do agente na própria linha: `hermes_status/hermes_resumo/hermes_em`.

## Arquivos
- `sql/cks_pwa_checklists.sql` — tabelas, índices, view, grants.
- `n8n/checklist-acao.code.js` / `.workflow.json` — webhook.
- `popup.js` (módulo no fim) + `index.html`/`sw.js` — frontend.
- `hermes/cks-checklist-auditoria/SKILL.md` — skill de auditoria.
