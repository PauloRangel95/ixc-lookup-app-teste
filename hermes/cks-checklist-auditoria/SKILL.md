---
name: cks-checklist-auditoria
description: Auditoria dos checklists pré-operacionais diários (veículo, escada, cinto, furadeira, PT) que os técnicos preenchem no PWA. Use sempre que pedirem para "revisar os checklists do dia", "ver quem sinalizou problema", "conferir as fotos do veículo", "comparar com ontem", ou para a varredura diária automática. Sinaliza quem marcou "Não"/problema e detecta dano NOVO nas fotos do veículo comparando a mesma face com o dia anterior (batida, arranhão, para-brisa trincado que ontem não existia).
---

# Auditoria de checklists pré-operacionais

## Por que existe
Todo dia os técnicos preenchem checklists de segurança no PWA (veículo, escada, cinto, furadeira, PT). Cada "Não" é um problema que **bloqueia o uso até avaliação da Segurança do Trabalho** e vem com foto obrigatória. O veículo ainda traz 5 fotos obrigatórias (lateral esq./dir., frente, traseira, interna). Ninguém tem tempo de abrir item por item e comparar foto a foto. Esta skill faz a varredura: lista os problemas sinalizados e **acha dano novo no veículo** comparando a mesma face com o dia anterior.

## Onde estão os dados (Supabase)
- `cks_pwa_checklists` — 1 linha por envio. Campos-chave: `tipo` (veiculo|escada|cinto|furadeira|pt), `tecnico_nome`, `data_ref` (data do checklist), `identificacao` (placa do veículo / TAG do EPI / local da PT), `respostas` (jsonb: `[{id,pergunta,resposta,obs}]`), `tem_problema`, `qtd_problemas`, `cabecalho` (jsonb específico do tipo), `observacoes`, `status` (ok|bloqueado).
- `cks_pwa_checklist_fotos` — 1 linha por foto. Campos: `checklist_id`, `tipo`, `identificacao`, `data_ref`, `categoria` (obrigatoria|problema|assinatura|anexo), `momento` (abertura|entrega), `slot` (veículo: lateral_esq|lateral_dir|frente|traseira|interna), `item_id`, `item_label`, `url`, `foto_base64`. **ATENÇÃO (modo atual):** a imagem vem em **`foto_base64`** (data URI `data:image/jpeg;base64,...`); `url` fica **null** (este n8n corrompe upload binário no Storage, então gravamos base64 no banco). Decodifique `foto_base64` pra ver/comparar a imagem. **RLS:** as tabelas só são lidas por usuário autenticado (service_role do agente/Hermes também lê).
- `v_cks_pwa_veiculo_fotos_comparar` — view pronta: para cada (placa, slot) traz `url`, `data_ref` e `url_anterior`, `data_ref_anterior`. É o atalho para a comparação dia-a-dia.

Leitura também pelo webhook de teste `POST /webhook/checklist-acao`:
`{acao:'listar', tipo?, data_ref?, identificacao?, tem_problema?}` · `{acao:'obter', id}` · `{acao:'comparar', placa?, slot?}`.

## Passo 0 — integridade e assinatura
Cada checklist é assinado (trilha de evidência). Antes de confiar no conteúdo:
- **Assinatura presente?** `assinatura_hash` e `assinatura_evidencia` preenchidos +
  foto `categoria='assinatura'`. Sem isso = não assinado (sinalizar).
- **Integridade:** recompute o SHA-256 do conteúdo canônico (chaves ordenadas)
  `{tipo, identificacao, cabecalho, respostas, observacoes, assinado_em}` (o
  `assinado_em` está em `assinatura_evidencia.assinado_em`) e compare com
  `assinatura_hash`. Divergência = conteúdo alterado após a assinatura → **alerta**.
- `assinatura_evidencia` traz identidade (tecnico_id/nome), data/hora, GPS, user
  agent e o aceite (versão/texto). É o que dá valor probatório ao registro.

## Passo 1 — problemas sinalizados do dia
```sql
select id, tipo, tecnico_nome, identificacao, qtd_problemas, observacoes
from cks_pwa_checklists
where data_ref = current_date and tem_problema = true
order by tipo, tecnico_nome;
```
Para cada um, abra `respostas` e liste só os `resposta='nao'`: **"{tecnico_nome} sinalizou em {identificacao}: {pergunta}"** + a `obs` + a foto `problema` (`cks_pwa_checklist_fotos` com `categoria='problema'` e `item_id`=o id). Ex.: "IAN sinalizou em ABC1D23: Parabrisa… em bom estado? → NÃO ('para-brisa trincado no canto') + foto".

## Passo 2 — dano NOVO no veículo (comparação de fotos)
Para cada veículo com checklist hoje:
```sql
select placa, slot, data_ref, url, data_ref_anterior, url_anterior
from v_cks_pwa_veiculo_fotos_comparar
where data_ref = current_date and url_anterior is not null;
```
Obs.: no modo base64 a view traz `url` null — compare direto pela tabela `cks_pwa_checklist_fotos` (mesma `identificacao`+`slot`+`categoria='obrigatoria'`+`momento='abertura'`, decodificando `foto_base64`), pegando a `data_ref` de hoje e a anterior.
Para cada par (hoje × anterior): **carregue as duas imagens e compare a MESMA face**. Reporte **apenas dano que apareceu hoje e não existia no dia anterior**: batida, amassado, arranhão/risco novo, farol/lanterna quebrado, trinca no vidro, pneu visivelmente diferente, adesivo/retrovisor faltando. Ignore diferença só de luz/ângulo/sujeira. Saída: **"Veículo {placa} — {slot}: possível dano novo ({descrição}). Compare {data_ref_anterior} × {data_ref}."** com as duas URLs.

Regras da comparação:
- Compare par a par por `slot` (nunca lateral esq. com lateral dir.).
- Se não houver `url_anterior`, é a 1ª vez daquele veículo/face — registre como baseline, não como dano.
- Dúvida real entre sujeira e risco → classifique como "verificar", não como dano confirmado.

## Passo 3 — faltas e inconsistências
- Técnico ativo no dia **sem** checklist de veículo → cobrar (cruze com a agenda/OS do técnico).
- `tipo='veiculo'` sem as 5 fotos obrigatórias (contar `categoria='obrigatoria'` por `checklist_id`) → checklist incompleto (não deveria passar pelo PWA; se passou, é bug de validação).
- "Não" sem foto de problema → idem.

## Entrega
Um resumo por dia: (1) problemas sinalizados por técnico/veículo com a foto, (2) danos novos de veículo com o par de fotos e a face, (3) faltas. Priorize o que **bloqueia** (qualquer "Não"). Para gravar o veredito do agente, atualize `cks_pwa_checklists.hermes_status` (analisado|alerta|ok), `hermes_resumo`, `hermes_em`. Nunca conclua "dano novo" sem ter aberto as duas fotos.

## Observações
- As fotos do veículo têm identidade estável (placa+slot+data) de propósito — é o que torna a comparação confiável. Se a placa vier errada no cabeçalho, a série quebra: confira `identificacao`.
- Fotos são comprimidas no envio (JPEG ~1600px). Suficiente para ver dano; não espere qualidade pericial.
