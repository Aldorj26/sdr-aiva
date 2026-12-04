# HANDOFF — SDR AIVA

> Leia ao abrir a sessão; atualize ao encerrar (`/handoff`). Estado ATUAL, não log: o log é o git e
> `docs/HISTORICO-OPERACAO-AIVA.md`. Push na `main` = deploy em produção.

## 04/12/2026 — tela "Cadastro de Interesse" (lojas que caem no formulário errado)

- **Relatório:** `../listas/lojas-cadastro-de-interesse-aiva-2026-12-03.xlsx`. 26 lojas caíram no "Cadastro de
  Interesse" (ago–nov); 21 enviaram. Sem loja criada: CerqueiraCell, Smartcell (Pereira Barreto), SmartCell
  (Joinville), Prime Cell, Pixelsmartphones, Conserta Center. Conferir RID: LeanDroid, Gean do celular.
  Fonte: leitura da VictorIA + texto do lojista (os prints não foram reabertos; o painel pede senha).
- **Publicado (`361e864`):** as telas "Cadastro de Interesse" / "Obrigado pelo interesse!" deixaram de ser "começo
  do fluxo". A VictorIA não manda preencher, clicar em "Enviar Interesse" nem reabrir o link; aciona o time na
  primeira vez (`dificuldade_onboarding_caf`, relato em texto basta). Portal em biometria: segue a etapa, sem
  acionar. Mexido em `prompts/aiva.ts` (Fase 4 + EXCEÇÃO 5 da regra 📸) e 3 trechos de `lib/claude.ts`.
  Correção da curadoria do TH Multimarcas (`8734b248…`) reescrita no banco pra não ensinar o contrário.
- **Não provado:** revisor rodou antes dos últimos ajustes e não foi repetido; sem teste contra a API real.
  A frase "o link cai nele quando a AIVA não abre o cadastro completo pro CNPJ" é leitura do Aldo, não confirmada
  pela AIVA.
- **Em aberto (Aldo):** texto de `dificuldade_onboarding_caf` em `lib/atendimento-orientacao.ts` não diz ao Nei que
  é a AIVA quem libera; `cobranca-formulario` segue oferecendo reenviar o link a quem está preso na tela; levar as
  6 lojas sem loja criada à AIVA.

## 03/12/2026 — VictorIA respondendo em texto puro (erro "não retornou JSON válido")

- **Causa:** desde a troca pro `claude-sonnet-4-6` sem prefill (30/11, `4039303`) o modelo às vezes ignora o
  `FORMATO_JSON` e responde em texto puro. O turno caía, o lojista recebia "volume alto de atendimentos" e saía o
  alerta "Erro ao processar mensagem". 35 erros em 20 lojas de 30/11 a 03/12 (caso trazido: KMP).
- **Publicado (`49ac310`, deploy ok):** texto puro → o turno devolve o texto ao modelo e pede o JSON uma vez
  (`turnosDeCorrecao` em `lib/claude-json.ts`, usado em `lib/claude.ts`). Só cai no fallback se a segunda também
  falhar. `test:json` 13/13, `tsc` limpo. **Não provado contra a API real:** conferir em `sdr_mensagens` se os
  `CLAUDE_ERR` de "não retornou JSON válido" pararam depois de 03/12 10h15 BRT (log novo: `[claude-json] resposta
  veio em texto puro`).
- **Em aberto (Aldo):** Cell Haus (INTERESSADO, `[REPROCESS_ESGOTADO]`) sem resposta desde 01/12 14h21 a uma
  pergunta sobre boletos: clicar em Reprocessar no card. As outras 19 lojas se recuperaram sozinhas.
- `scripts/sonda-api-aiva.mjs` segue modificado e fora do commit (já estava antes desta sessão).

## 02/12/2026 — plano pro Maurício (reunião 03/12 14h) e consulta da Bw10 Repair

- **Nenhum código, prompt ou automação mudou.** Nada enviado a lojista, time ou AIVA.
- **Plano pra reunião:** doc "Plano para o Maurício: pré-cadastros e avisos de outro parceiro" em
  https://claude.ai/artifact/AwX9eeULv6kmxgWg8pNKK2 (privado até o Aldo compartilhar) e PDF em
  `docs/Plano-Mauricio-pre-cadastro-outro-parceiro-2026-12-02.pdf` (fora do git; layout não conferido visualmente).
  Cobre 21 CNPJs contestados: 11 com aviso no mesmo dia em que entraram no nosso portal, 5 com reserva que começa
  no dia do nosso envio e 5 em que tínhamos o CNPJ antes da reserva. Traz 4 hipóteses e 6 passos de verificação.
  Anexo citado: `docs/precadastro-emails-iury-2026-12-01-v2.xlsx`.
- **Antes da reunião (Aldo):** confirmar com o Nei se há envio em duplicidade (planilha + formulário, ou os dois
  logins); a linha da Center Tech pode sair do plano. Ficaram fora do plano os 14 CNPJs não contestados e as 119
  lojas fora do portal.
- **Bw10 Repair (61.245.532/0001-83, opp 59318):** não é dos 21. Reserva de outro parceiro válida até 28/11
  (início calculado 29/10), nosso primeiro contato em 06/11 14h39. Recebeu 7 avisos iguais (4 ao Nei, 3 ao Aldo,
  último 23/11 15h00). Card em Cadastro Recebido, `[PRE_CAD_NAO_CHEGOU:23/11 15h00]`, sem RID, fora do portal em
  01/12. Reserva vencida e nenhum envio depois: reenviar o formulário é o teste (decisão do Aldo/Nei).
- **Em aberto (Aldo):** os itens da seção de 01/12 (tarde) abaixo continuam valendo.

## 01/12/2026 (tarde) — e-mails do Iury (pré-cadastro), tickets e reunião com a AIVA em 03/12 14h

- **Nenhum código, prompt ou automação mudou nesta parte da sessão.** Só leitura (Gmail, Drive, portal, banco).
- **E-mails automáticos "Pré-cadastro de Varejo" (iury.barbosa@ume.com.br):** só existem 3 assuntos: "CNPJ já
  cadastrado", "CNPJ reservado" (outro parceiro até dd/mm) e "CNPJ já reservado por você" (reserva de 30 dias).
  Não existe e-mail de aprovado; o sucesso é silencioso.
- **Planilha: `docs/precadastro-emails-iury-2026-12-01-v2.xlsx`** (fora do git). Caixa do Aldo (entrada + lixeira)
  + planilha do Nei (208 e-mails): 392 e-mails, 159 CNPJs. Pelo último e-mail: 95 já cadastrado, 34 reservado por
  nós, 30 outro parceiro. A v1 (`…-2026-12-01.xlsx`) tem só a caixa do Aldo.
- **35 CNPJs já receberam "outro parceiro":** A 11 (entraram no NOSSO portal no mesmo dia do aviso: aviso
  indevido) · B 6 (reserva de outro venceu, depois entrou no nosso) · C 5 (reserva de outro começa no dia do nosso
  envio, nunca entrou no nosso portal: Edson Cell, Ismacel, Universo On, Esmeraldas, Central do Eletrônico) ·
  D 5 (tínhamos o CNPJ antes da reserva: World Cell, Center Tech, Clínica do Celular, RAS Informática, Mais Case
  Cell) · E 8 (outro reservou antes do nosso primeiro contato).
- **Achado pra reunião:** em ~20 casos o aviso de "outro parceiro" chegou no mesmo minuto do nosso clique no
  formulário (ex.: Oz Celulares, clique 11h22, aviso 11h23, criado no nosso portal 11h38). Leitura nossa, não
  provada: o aviso é disparado pelo nosso próprio envio; no grupo C o cadastro se perdeu do lado da AIVA.
- **Aldo × Nei:** nenhum caso de um login "reservado por você" e o outro "outro parceiro" na mesma reserva; a
  hipótese de os dois logins se bloquearem não se confirmou nem foi descartada.
- **CNPJs dos e-mails do Nei fora da base (6, todos "já cadastrado"):** 21.667.312/0001-23, 37.027.895/0001-68,
  41.238.442/0001-58, 56.917.205/0001-90, 60.438.480/0001-07, 68.458.085/0001-90. Com registro e sem lead: Olivercell,
  DHtech e Pulse, FC Celulares, Gold Store Cotia.
- **Ressalvas da planilha:** início da reserva é calculado (validade − 30 dias); "nosso envio" = hora do aviso
  `aiva_loja_pre_aprovada`; 10 e-mails da lixeira (04/11, ao Nei) não abriram; grupo D sem data de envio de setembro.
- **Esmeraldas (50.231.457/0001-85, opp 57069):** CNPJ dado 25/11 14h30, card em Cadastro Recebido 14h45, clique no
  formulário registrado 29/11 11h42; fora do nosso portal; Iury diz reservado por outro parceiro até 25/12. O mesmo
  CNPJ está em card antigo (opp 19512, importado do portal em 16/09).
- **Tickets da AIVA:** o resumo "🎫 Tickets da AIVA — novidades" vai só pra Aldo e Nei; o lojista só é avisado
  quando o ticket vira `resolvido`. O Aldo cogitou a VictorIA parar de abrir ticket e só encaminhar ao suporte da
  AIVA, e **cancelou: nada muda até conversar com a AIVA**. Pontos pra conversa: qual é o canal de suporte do
  lojista; o que ainda vai por ticket (a AIVA disse painel = formulário, repasse = chamado na central + print, o
  que contraria a regra de 13/10); tickets abertos 1211 e 1212 (Dolfimports, `aguardando_parceiro`), 1214 (RID 8277,
  sem lead), 1193 (AF Celulares, fechado sem solução).
- **Em aberto (Aldo):** levar os grupos A/C/D à reunião de 03/12; decidir o fluxo de tickets depois dela; avisar
  ou não a Dolfimports; os 6 CNPJs do Nei fora da base; pendências da manhã (3 cards do mesmo sócio, 20 CNPJs em
  mais de um lead, 2 leads sem prova de nome, frase "os dois aprovados").
- **Como retomar:** os scripts da análise ficaram no scratchpad da sessão (pode ter sido apagado). Recriar:
  Gmail `from:iury.barbosa@ume.com.br` (entrada + lixeira) × `sdr_registros_cnpj` × primeiro `aiva_loja_pre_aprovada`
  em `sdr_mensagens` (`enviado_em`) × `/onboardings` (`created_at` em UTC; lote no minuto 38).

## 01/12/2026 — Top Case: lembrete de biometria depois do aviso "biometria aprovada" (lead com 2 CNPJs)

- Caso (opp 10125, lead 5517992009197): o lead tem dois CNPJs. A filial 39.748.060/0001-22 já estava aprovada no
  portal; ao ser vinculada em 25/11 o card foi pra 97 e saiu "biometria aprovada, do seu lado está tudo certo".
  A matriz 45.734.137/0001-08 seguia pendente e levou os 3 lembretes (25, 27 e 30/11 16h), todos como "a loja
  Top Case". A matriz foi aprovada em 30/11 18h38, depois do último lembrete. **Hoje os dois estão aprovados**
  (`biometria_aprovada`, sem RID); os lembretes pararam (esgotado) e o aviso do painel foi fechado em 01/12.
- Varredura: 45 leads com lembrete desde 15/10. Só a Top Case recebeu lembrete depois do aviso de aprovada; os 19
  que seguem em análise sem aviso estão pendentes de fato no portal. 56 leads têm mais de um CNPJ.
- **Correção local, NÃO commitada nem publicada (texto ao lojista, espera o OK do Aldo):** lead com mais de um CNPJ
  recebe o lembrete com o CNPJ no nome da loja (`lojaComCnpj` em `lib/template-utilidade-calc.ts`, usado em
  `app/api/sdr/biometria/route.ts`). `test:utilidade` 14/14, `tsc` limpo.
- **Aviso ao Robson enviado em 01/12 12h58 BRT** (aprovado pelo Aldo): modelo 86, "reconhecimento facial aprovado
  pela AIVA nos dois CNPJs… pode desconsiderar o lembrete de ontem". Portal conferido antes do envio (os dois
  `aprovado`, sem `retailer_id`). Evo respondeu `success`; gravado em `sdr_mensagens` com o rótulo
  `aiva_biometria_aprovada`. Envio avulso, por script fora do repo.
- **Publicado em 01/12:** lembrete com CNPJ (`6134995`) e, com textos aprovados pelo Aldo, o aviso de "biometria
  aprovada" pra lead com mais de um CNPJ. Em `avisarEtapa` (etapa 97) o aviso lê o portal: um aprovado e outro
  pendente = diz os dois CNPJs e grava `[BIO2CNPJ_PENDENTE:cnpj]`; todos aprovados = "nos N CNPJs da loja"; portal
  fora do ar = texto de sempre. A rotina de biometria manda UM aviso de fechamento quando o último pendente é
  aprovado e tira o marcador (campo `fechamento` na resposta, também no `?dry`). Lead com um CNPJ não muda.
  Funções puras em `lib/template-utilidade-calc.ts` (`classificarCnpjs`, `biometriaAprovadaVarios`,
  `biometriaFechamento`), `test:utilidade` 15/15. **A conferir:** a frase "a AIVA cria a loja depois que os dois
  estiverem aprovados" é suposição nossa sobre matriz e filial; confirmar com a AIVA.
- **01/12, 2º caso (Top Case Acessórios Celulares, opp 13794):** aviso de 24/11 saiu "Olá lojista… A loja Loja
  teve uma etapa concluída". Causa: o lead se chamava "Loja" (lista do disparo sem nome do varejo) e chegou na 97
  pelo vínculo `portal-telefone`; o nome foi corrigido à mão depois. Nada pendente do lojista (os dois CNPJs do
  card estão com biometria aprovada, sem loja criada).
  Varredura: 175 mensagens pra 138 leads desde 17/11 com "A loja Loja/Lojista" (151 de retomada, 15 do D+0, 7 da
  régua, 1 de biometria aprovada); 23.967 leads AIVA têm nome genérico hoje (416 em AGUARDANDO/INTERESSADO).
  Renomeados com prova (opp): Gold Store (2414), Kero Celular (2139), Infinty Tech (10107).
  Sem prova: "Loja" opp 1791 (vendendo, sem CNPJ) e "loja 2" opp 6266.
  **Correção LOCAL, não publicada (texto novo, espera o OK do Aldo):** `lojaDe` ignora nome genérico e o {{2}} vira
  "deste número" ("A loja deste número tem uma pendência…"; antes o padrão era "sua loja", que dava "A loja sua
  loja"); a régua de alerta passa a usar a mesma função; `avisarEtapa` busca a razão social no portal quando o
  lead não tem nome e grava em `sdr_leads.nome`. `test:utilidade` 17/17, `tsc` limpo.
  **Pro Aldo decidir:** o mesmo sócio tem 3 cards vivos (10125, 13794 e 10882 Top Case - Plaza, já vendendo) e um
  CNPJ está em dois deles; 20 CNPJs da base estão em mais de um lead.
- **Histórico da decisão:** (1) publicar a correção (commit por nome de arquivo + push); (2) decidir se o aviso da etapa 97
  também leva o CNPJ e deixa de dizer "do seu lado está tudo certo" quando outro CNPJ do lead segue pendente
  (`AVISO_ETAPA_UTIL[97]`, enviado por `app/api/sdr/opportunity-stage/route.ts`; não mexido).

## 30/11/2026 — modelo aposentado (VictorIA parou 16h08–17h08) + nono dígito no disparo (no ar)

- **Causa:** `claude-sonnet-4-5` foi aposentado em 30/11; toda chamada devolvia 404 e o lojista recebia só o
  "volume alto de atendimentos". Caso trazido pelo Aldo: lead 553180401412 ("Boa tarde", "????" sem resposta).
- **Correção no ar: `4039303`** — modelo `claude-sonnet-4-6` em `lib/claude.ts` (4 chamadas), `lib/assistente.ts`,
  `lib/admin-commands.ts`, `aquecer-cache` e `scripts/destilador-rodada.mjs`. **Prefill `{` removido** (o 4.6 recusa
  mensagem final de assistant com 400); o formato JSON é pedido no último bloco do system (`FORMATO_JSON`, depois dos
  breakpoints de cache). Conferido no banco: resposta às 17h12 e aquecer-cache das 17h30 com 78.689 tokens de cache lidos.
- `lib/saude-contas.ts` segue em `claude-haiku-4-5-20251001` (não aposentado). Scripts `mineracao-*` antigos não mexidos.
- **Nono dígito, no ar: `a58b405`** — `send-initial` buscava o telefone por igualdade exata; lista sem o 9 e lead com o 9
  viravam 2º lead + convite repetido. Agora busca as duas grafias (`variantesTelefone`) e aplica o bloqueio por status.
  **Não visto em disparo real:** conferir a rodada de 01/12 8h (não deve nascer duplicado novo).
- **Base:** 29 telefones com 2 cadastros (5 nos últimos 30 dias; 2 são lojas ativas: Planeta cell 5537998041810 e
  Neo Tech 5565999060205, cada uma com um 2º lead em INICIO). **Não unificados** — decisão do Aldo.
- **Pré-cadastro fora do portal:** 15 lojas em CADASTRO_RECEBIDO com formulário reenviado até 5× desde 04/11
  (caso trazido: Central do Eletrônico Lion Imports, 52.972.462/0001-74, 4 reenvios). Lista em
  `docs/Pre-cadastro-nao-chegou-AIVA-2026-11-30.xlsx` (fora do git). Mensagem para o Mauricio entregue no chat; o Aldo envia.
- **Em aberto (Aldo/Nei):** "Reprocessar" no lead 5531980401412 (escreveu durante a queda); enviar a mensagem ao Mauricio;
  decidir a unificação dos 29 duplicados.
- **Próximos passos:** (1) migrar para `claude-sonnet-5-5` (substituto oficial, ~1/3 mais barato) em sessão própria: lá o
  raciocínio fica sempre ligado e consome `max_tokens`, então as chamadas de 30/200/250 tokens precisam de ajuste e teste;
  (2) alerta no vigia das 17h para 404 de modelo, avisando Aldo e Nei.

## 30/11/2026 — 119 lojas da Track fora do portal de parceiros da AIVA (comissão em risco)

- Caso trazido pelo Aldo: **Upcell** (58.267.251/0001-17, Camaquã/RS, varejo 4948). Fora da API de onboardings; na
  nossa base como LOJA_FINALIZADA_E_VENDENDO desde 10/07; comissão paga jun–set só por "retroativo" (39 contratos,
  R$ 1.228,10); ausente do `aiva_desempenho` e do relatório Ume de outubro.
- Varredura (base Track × API, 1.099 cadastros, o mais antigo de 28/08): **119 CNPJs fora do portal**.
  - 36 já tiveram comissão paga (R$ 19.702 jul–set): 7 seguem no relatório de out; **29 sumiram em out**, das quais
    **7 ainda recebiam em set** (R$ 843,29/mês, 34 contratos; Upcell na frente) e 22 pararam em jul/ago.
  - 83 nunca apareceram em relatório de comissão: 28 ativas na base Track, 33 pré-cadastro enviado, 22 indicadas que
    não seguiram. 51 sem retailer ID. Uma com venda em out pelo portal (Maria Eliete Cardoso/WM Celulares, 2 vendas).
- **Lista única pro Gerisson:** `docs/Relacao-Gerisson-comissao-e-vinculo-Track-2026-11-30.xlsx` (abas: 1 Comissão a
  validar 29 · 2 Vínculo a conferir 83 · 3 Pagas em outubro 7). **Não enviada; o Aldo envia.** Substitui
  `Comissao-lojas-ausentes-outubro-Gerisson-…xlsx` e, pro Gerisson, `Relacao-lojas-Track-fora-da-base-AIVA-…xlsx`
  (esta ainda serve pro Mauricio, que cuida de onboarding). `Lojas-fora-do-portal-AIVA-…xlsx` é a visão interna.
- Listas antigas: 18 das 119 estavam na conciliação de 45 CNPJs (13/10, todas "Encontrado"); 14 na de 49 lojas (09/11).
  "Encontrado" não prova comissão paga (a Upcell estava lá). 99 das 119 nunca foram revisadas.
- Combinado no WhatsApp (30/11): **Gerisson só valida comissão; onboarding/portal é com o Mauricio.** Nei lembrou que há
  casos como a Upcell, pagos sem estar no sistema de onboarding. Vão separar por interlocutor e marcar call.
- **Não dá pra ver daqui:** retroativo de outubro em NF separada; novembro (não fechado); se as 83 vendem sem
  atribuição. `ume_comissoes` só tem até 2026-09 (outubro foi conferido em 09/11 pela planilha
  `docs/Conferencia-comissao-UME-2026-10.xlsx`, não importado na tabela).
- **Em aberto (Aldo):** enviar a lista ao Gerisson; levar ao Mauricio a inclusão das 119 no portal; importar out na
  `ume_comissoes`. Scripts da varredura ficaram no scratchpad da sessão (recriar: cruzar `/onboardings` com
  `sdr_registros_cnpj`, `ume_comissoes` INSIDE_SALES e `aiva_desempenho`).

## 30/11/2026 — proposta de melhorias pra AIVA a partir das queixas dos lojistas

- `docs/Proposta-melhorias-AIVA-atendimentos-2026-11-30.md` (não commitada) + apresentação publicada em
  https://claude.ai/artifact/9hPZUEKioShiqXvyU6Ft7C. Causas que lideram novembro: dados bancários e login do portal
  de vendas; biometria caiu de 31 pra 3 depois do link dedicado. **Não enviada à AIVA; o Aldo decide.**

## 30/11/2026 — sondagem da API pública da AIVA: nada novo

- Rodada só leitura (`node --env-file=.env.local scripts/sonda-api-aiva.mjs`): `/onboardings` com os mesmos 29 campos,
  `/retailers/attention` com os mesmos 3 (`retailer_id`, `attention_status`, `mes`), `/tickets` igual. ~80 caminhos
  testados, o resto 404. Tudo que existe já é consumido.
- **Continua faltando (só o Mauricio expondo):** `retailer_performance`, `training_sessions` (0 `training_at` futuro em
  198), `training_label` 0/1.095, motivo de reprovação, restaurar cadastro. A mensagem de 24/11 segue valendo como está.
- Retrato: 1.095 cadastros (587 em 30/09); 341 lojas em alerta, todas com `mes` 2026-11-01 (272 antigo_sem_engajamento,
  51 baixa_performance, 18 novo_sem_engajamento). **Conferir na virada do mês** o que o `mes` passa a devolver.
- A sonda agora confere também alertas e tickets (chaves novas/sumidas) e conta `training_at` futuro. Não commitada.
- `updated_since` não reconfirmado: a página veio cheia (500), não dá pra dizer se filtra.

## 30/11/2026 — destilador parado 7 semanas + pré-aprovação sem CNPJ (trava no ar)

- **Destilador (`aiva-destilador-semanal`, sexta 10h05):** ligado, mas sem rodada concluída de 09/10 a 27/11. As
  rodadas agendadas morrem num pedido de permissão sem ninguém pra aprovar (status "succeeded" engana; a prova é a
  linha `RODADA:` em `docs/destilador-enviar-info.log`). Rodada de 27/11 12h12 fechou com o Aldo presente: fonte A
  (respostas do Nei) cobriu a janela toda, 0 gravadas; fonte B (leads que avançaram) só 13/11→27/11, 1 'boa' gravada
  (Conserta Smart). **Avanços de 09/10 a 13/11 não foram minerados** (limite de 40 leads em `scripts/destilador-rodada.mjs`).
- **Roteiro da tarefa reescrito em 30/11** (`~/.claude/scheduled-tasks/aiva-destilador-semanal/SKILL.md`, bloco "COMO
  EXECUTAR"): um comando simples por chamada, sem `cd &&`/pipe/heredoc, leitura só por Read/Grep/Glob, arquivo só por
  Write/Edit, se travar grava `RODADA: ... | INCOMPLETA`. Com isso sobram 4 permissões a aprovar: `Edit`, `Write`,
  `Bash(git add:*)`, `Bash(git commit:*)`. Causas das travas antigas: 22/11 `cd ... && tail`; 11/11 saída redirecionada
  pra fora do projeto; 27/11 manhã `cat > ... <<EOF`.
- **Rodada de teste disparada 30/11** (sessão `local_707b7a38-a272-45d2-aad3-b9de1199e529`), rodada real (grava
  curadoria, manda digest). **Resultado não conferido**: ver a linha `RODADA:` de 30/11 no log e se pediu permissão
  fora das 4. Aprovação dada na sessão da rodada fica guardada na tarefa e vale pra 04/12.
- **Em aberto (Aldo):** aprovar os pedidos na sessão da rodada (ou colar as 4 regras em
  `sdr-aiva/.claude/settings.local.json` → `permissions.allow`); o Claude não altera as próprias permissões.
  `C:\projetos claude\.claude\settings.local.json` tem segredos em texto puro dentro de regras de curl (chave da Brevo e
  Bearer do webhook): apagar as linhas e trocar a chave da Brevo. Parqueados da rodada sem
  decisão: SSFIX (assistência que também vende entra?), Chagascell, Zion Tech/Top Case, MS CELL; de outubro: biometria
  negada, erro "Não foi possível carregar os dados do CNPJ", My Tech, prazos do Nei.
- **Caso HC Tech → trava do CNPJ (commit `866e721`, push feito 30/11; deploy não conferido):** o lojista respondeu
  "Sim" à pergunta do CNPJ, o modelo gravou `cnpj_matriz=Sim` e a pré-aprovação saiu sem CNPJ, porque "não vazio"
  bastava. Agora `cnpj_matriz` só conta com 14 dígitos e DV válido (`app/api/sdr/webhook/route.ts` ~2484, `cnpjDvValido`).
- **Varredura: 4 lojas na Pré-aprovação/Cadastro sem CNPJ válido.** Corrigidas em 30/11, em silêncio (0 mensagens):
  HC Tech (opp 19409) → etapa 47, INTERESSADO, "Sim" apagado do CNPJ e do telefone; Breno iPhone (opp 6043, mandou
  CPF) → lead NAO_QUALIFICADO, card não moveu (encerrado no Evo desde 17/06, `OPP_002`). Marcador
  `[PRE_SEM_CNPJ_CORRIGIDO:<ISO>]` nos dois.
- **Em aberto (Aldo/Nei confirmam o CNPJ com a loja):** Jm Celular (opp 39898, 13 dígitos, na 54 desde 15/10) e
  AS Imports (opp 13170, 17 dígitos, na 49 desde 17/10; CNPJ provável 13653153000197 anotado no campo do telefone).
- Script `scripts/corrigir-pre-aprovacao-sem-cnpj-2026-11-30.mjs` **não commitado** (alvos fixos, já aplicado).
- Como retomar: `select nome, status, observacoes from sdr_leads where evotalks_opportunity_id in ('39898','13170')`;
  rodadas do destilador em `mcp scheduled-tasks list_task_runs` + o log acima.

## 27/11/2026 — 12 lojas da lista "pré-cadastro não chegou" já eram cadastradas na AIVA (Carol)

- A Carol (AIVA) respondeu a lista: 12 CNPJs já existem na AIVA, com ID (5637 Lb Cell, 7539 Street Cell, 7595 Central
  Tech, 7777 Minas, 7778 Peninha, 7905 ML Cell, 7972 SmartTech, 8015 JR Imports, 8025 VIPCELL matriz, 8258 Imports dv,
  8725 JB Smartphones, 8826 Center Tech). Isso confirma a hipótese de 26/11: CNPJ que já existe na AIVA não vira
  onboarding da Track, então a API de parceiro nunca mostra a loja.
- Ordem do Aldo (27/11): cards movidos 49 → **51 Loja Finalizada e Vendendo** (o funil 15 não tem "Loja Ativa"),
  avisos `pre_cadastro_nao_chegou`/`fase3_destravada` fechados, `rid` gravado em `sdr_registros_cnpj`. Webhook conferido:
  12 em LOJA_FINALIZADA_E_VENDENDO, relógio da consultoria iniciado, alerta 🏆 a Aldo/Nei, 0 aviso aberto.
- **Em aberto:** 17 CNPJs da lista que a Carol não citou (inclui Central do Eletrônico, MS CELL, Esmeraldas, filial
  VIPCELL 63.946.037/0001-27). Perguntar se ela conferiu. Também não se sabe se as 12 estão na carteira da Track ou de
  outro parceiro/Odres (comissão). Planilha `docs/Pre-cadastro-nao-chegou-AIVA-2026-11-26.xlsx` tem a coluna da Carol.

## 26/11/2026 — MS CELL: pré-cadastro marcado como enviado e fora do portal (avisos corrigidos, no ar)

- **Produção:** commit `3e1301d` na `main`, deploy conferido 26/11 por dry (`?dry=1` com `Bearer WEBHOOK_SECRET`; o
  `CRON_SECRET` local dá 401): `fase3-destravada` → 17 presos, 13 `ja_lancados`, 0 novos; `espelho-portal` →
  28 em `pre_cadastro_nao_chegou` (MS CELL e Imports dv já dentro). Nenhum card/dado de loja foi alterado (sem prova).
- **Não visto:** a rodada real das 16h de 27/11 fechando os avisos falsos abertos; o digest de 3h chegando a Aldo/Nei.

- Caso: MS CELL (47.691.598/0001-76, opp 66398). "Abrir form" clicado 26/11 10h06; fora do portal por CNPJ, raiz e
  telefone (API 17h22, 1.083 registros). Na conversa (25/11 16h31) o lojista disse que já tinha feito pré-análise
  "por outro contato" na véspera e que "falou que estava ativo" (mandou print, não visto).
- **Achado:** o portal cria os cadastros em lote no minuto **38 de cada hora**. Em 24–26/11 tudo que o Nei abriu
  chegou no lote seguinte, menos 5 CNPJs: VIPCELL (2; lojista disse ter cadastro AIVA/Odres), Esmeraldas,
  MS CELL e Imports dv. Os 24 antigos da lista de 23/11 seguem fora (relógio reiniciado 23/11 15h pelo "Resolvido").
- Lista: `docs/Pre-cadastro-nao-chegou-AIVA-2026-11-26.xlsx` (29 CNPJs, 28 lojas; 6 com fala de outro canal).
- **Causa não provada:** hipótese = a AIVA ignora CNPJ que já existe por outro parceiro (a API só mostra o aceito);
  alternativa = formulário aberto e não submetido. `aiva_base_cnpjs` está parada desde 02/10, não serve de prova.
- **Avisos corrigidos (ordem do Aldo, 26/11):** (1) `fase3-destravada` não avisa mais lead com TODOS os CNPJs já
  lançados em Registros (saída `ja_lancados`) e fecha sozinho o aviso aberto desses. Causa do falso: desde 16/10 o
  `[CAD_ALERTADO]` quase nunca é gravado (`FASE3_CAMPOS_DADOS = ['email_socio']`, campo não mais coletado), então às
  16h caía ali todo lead ainda em Cadastro Recebido. (2) `pre_cadastro_nao_chegou` entra na fila do Nei (painel +
  digest) com **3h** do clique (`PRE_CAD_AVISO_HORAS`, conjunto `atrasados`), não 24h. O marcador
  `[PRE_CAD_NAO_CHEGOU]` (fala da VictorIA) **segue em 24h**. O aviso fecha sozinho sem depender do marcador; os de
  LOJA NOVA ficam fora desse fechamento. Efeito colateral: "Resolvido" sem o CNPJ chegar volta em 6h (soneca), não 24h.
- **Em aberto (Aldo):** perguntar ao Mauricio sobre MS CELL e VIPCELL (CNPJ já existe por outro parceiro?); proposta
  de cobrança diária à AIVA dos CNPJs enviados e não registrados (não implementada; Aldo disse "só o push" em 26/11).
  Desenho sugerido: lista diária só quando houver pendência (+3h fora do portal), enviada a Aldo/Nei pra encaminhar
  no grupo Track <> AIVA; pedir ao Mauricio que a API devolva recusa na entrada com motivo.
- **Em aberto (Nei):** reenviar o formulário do MS CELL e conferir após o próximo minuto 38.
- A planilha `docs/Pre-cadastro-nao-chegou-AIVA-2026-11-26.xlsx` está **fora do git** (não commitada).

## 26/11/2026 — novidades do Flexfone no prompt e nas mensagens automáticas (no ar)

- Comunicado Flexfone trazido pelo Aldo: (1) boleto/link Pix e 2ª via de contrato/CCB de qualquer data pela aba
  **Histórico de Vendas**; (2) login de operador criado pela própria loja na aba **Colaboradores** do site
  (gerente/financeiro), o operador só redefine a própria senha; (3) app de pagamento AIVA e Odres Cred na Play Store.
- Commit `6ad6cc2`: seção "🆕 NOVIDADES DO FLEXFONE" em `prompts/aiva.ts` (antes de CANAIS OFICIAIS) + ~20 passagens
  antigas reconciliadas, blocos de fase em `lib/claude.ts` e `lib/regua-alerta-calc.ts`. Revisor rodou 1× (8 achados,
  todos corrigidos); **não foi rodado de novo depois das correções**.
- Commit `cf00239`: mensagens ao lojista (aviso de treinamento e kit pós-fechamento em `lib/text.ts`, modelo 69 e
  utilidade da etapa de treinamento, dica "parou" e dica do relatório) ensinam a aba primeiro. Textos aprovados pelo
  Aldo. A dica "parou" ficou sem o formulário (limite de caracteres do modelo).
- Desenho adotado (interpretação, não está no comunicado): o formulário de Login de operadores continua como saída pra
  quem não achar a aba e pra inativar/cargo/loja/reset. Operador criado na aba que não consegue redefinir a senha →
  Live Chat, sem `senha_usuario_nao_chegou`.
- Testes: `tsc`, `test:desempenho` (28), `test:utilidade` (13), `test:regua` (15). **Deploy e envio real não vistos.**
- **Em aberto (Aldo confirma com a AIVA):** o formulário de operadores segue ativo? o login do SÓCIO enxerga a aba
  Colaboradores (os textos dizem "usuário de gerente ou financeiro")? onde o operador redefine a senha?
- **Em aberto:** conferir em `/curadoria` se alguma das 12 correções ativas ensina "só o sócio, pelo formulário";
  avisos internos/painel ainda citam só o formulário (`webhook/route.ts` ~3464/3468/3539, `lib/atendimento-orientacao.ts`,
  `/excecoes`, `/registros`); nome/link dos apps e existência pra iPhone desconhecidos (a VictorIA não afirma).

## 25/11/2026 — espelho: "acessou é ativa", marcador de reprovado e regra de varredura

- **Regra nova do Aldo (CLAUDE.md da raiz):** todo cliente trazido com problema → achar a causa, varrer a base
  atrás dos iguais, corrigir todos e a regra, e reportar quem ficou de fora.
- **"Acessou é ativa" (commit `1204ab5`, no ar):** coluna `primeiro_acesso` do portal vale etapa **51**. Quem
  chega de antes passa pela 99 (sai o aviso de primeiro acesso); a 99 não segura mais ninguém. Motivo: desde o
  bloqueio do login (26/10) a API não traz consulta. Migração concluída em 25/11 12h02: 161 pelo espelho, 0 na 99,
  0 falhas. `[ALERTA_ETAPA:51]` pré-gravado em 61 leads pra não sair ~120 avisos a Aldo/Nei.
- **Movidos à mão pra 51:** RM Celulares, Conserttechcell, Conect CEEL, 13 com consulta declarada na conversa,
  Contel Telecom e Andrey Cell (estes dois **fora do portal** — o espelho não mexe neles).
- **`[PORTAL_REPROVADO_CONFERIR]` (commit `0e29195`, no ar):** o espelho agora TIRA o marcador quando há CNPJ do
  lead no portal e nenhum `not_approved` (saída `conferir_resolvidos`). Caso Eduardo Cell: 6 limpos na 1ª rodada.
  À mão: 9 lojas vendendo tiveram `[PORTAL_REPROVADO]` e `[PORTAL_REPROVADO_CONFERIR]` removidos (cortavam a dica).
  Restam com o marcador: UTI do Celular, Teccell, DHtech, Cell Maxx (reprovados de fato), Iphonix e Phonetec.
- **Etapa 51 exige o formulário 10 do Evo preenchido:** card com `formsdata` vazio é recusado (`{"result":false}`)
  e vira alerta de "card travado". Corrigidos à mão com dados do portal: opp 10126 (Waze Celulares, RID 6570) e
  opp 13794 (Top Case, Araçatuba, etapa 97). Varridos 56 cards sem `DADOS_COLETADOS`: só esses dois.
  **Não feito:** o espelho preencher o formulário sozinho antes de mover pra 51.
- **E.M. da Rosa (RID 6667, primeira venda):** card 18604 estava encerrado no Evo desde 14/09 (API recusa mover,
  `OPP_002`; não há reabrir pela API). Criado card novo **66375** direto na 51 e vinculado ao lead.
- **Em aberto (Aldo):** 5 lojas com sinal fraco de consulta já foram pra 51 pela regra nova; 6 descartadas à mão
  com loja criada na AIVA seguem descartadas (Loosetech, Apcell, Bussis Store, Dragon Cell, Dr iPhone Ibiúna,
  Planeta cell opp 50090 duplicada). `CLAUDE.md` do repo já traz a tabela do funil nova.
- Commit `0139355` (card em 51 não volta com portal em primeiro_acesso) ficou superado pelo `1204ab5`.

## ⚠️ 23/11/2026 — 26 lojas com pré-cadastro marcado como enviado que NÃO estão no portal da AIVA

- Conferido direto na API de onboardings (1.037 registros, 23/11): **0 das 26** no portal, nem por CNPJ exato, nem
  por raiz do CNPJ, nem por telefone. Lista: `docs/Pre-cadastro-nao-chegou-AIVA-2026-11-23.xlsx`.
- Todas em Cadastro Recebido (etapa 49), aviso `pre_cadastro_nao_chegou` aberto. 11 paradas há mais de 30 dias
  (maior: Clínica do Celular, desde 09/09); 23 com último envio marcado em 18/11 (16h42–18h31) e 3 em 19/11.
- O portal recebeu 15 cadastros da Track em 18–19/11, nenhum destes. Último cadastro da Track no portal: 19/11 16h38;
  nada de 20 a 23/11.
- **Causa não determinada:** `sdr_registros_cnpj.enviado_em` grava só o clique no `/registros`, não a submissão do
  formulário. Hipóteses: botão clicado sem submeter, ou a AIVA recusa na entrada (a API só mostra o aceito).
- **Em aberto (Aldo/Nei):** reenviar uma (ex.: BW10 Repair, 61.245.532/0001-83, opp 59318) e conferir se aparece no
  portal; se não aparecer, perguntar ao Mauricio. Nenhum lojista foi avisado do atraso.
- Painel financeiro (24/11): Aldo trouxe dois links do Looker; o 2 (`d5e20107…`) já é o que está em produção
  (`LINK_PAINEL_FINANCEIRO` e `prompts/aiva.ts` ~950). Decisão: não alterar. O 1 (`af7b8905…`) não é usado.

## ✅ 23/11/2026 — Recusa da loja nova: o robô avisa o lojista, o Nei não é mais acionado (pedido do Aldo)

- Espelho (passo 12, `lib/espelho-portal.ts`): recusa da AIVA virou envio ao lojista, pelo mesmo caminho do link e da
  loja criada (texto com janela aberta; modelo 86 com janela fechada). Textos aprovados pelo Aldo em 23/11:
  `textoRecusadaLojaNova` / `utilRecusadaLojaNova` (`lib/loja-nova-calc.ts`); sem motivo (a API só devolve `not_approved`).
- Uma vez por CNPJ: reserva `loja_nova_recusada:<cnpj>` antes do envio; `loja_nova_recusa_avisada:<cnpj>` depois do
  envio aceito (faz o papel do carimbo, a linha não tem coluna pra recusa).
- Time só é avisado se o robô não puder enviar (lead sem telefone/opt-out/descartado) ou se o envio falhar no Evo.
- Nenhuma recusa aconteceu ainda (só Eduardo Cell e RG Cell no fluxo): **envio real não visto**.
- **Em aberto (Aldo):** regra no prompt pra quando o lojista perguntar o motivo da recusa (a VictorIA não tem; pode
  improvisar). Sugestão: "a AIVA não informa o motivo; se insistir, chama o time", passando pelo revisor.
- Testes: `test:lojanova` (55), `test:espelho` (37), `test:utilidade` (13), `tsc`.

## ✅ 23/11/2026 — Evo fila 10: fechamento automático em 2 dias + limpeza dos atendimentos abertos

**Estado (23/11 ~10h22 BRT):** fila 10 com **425 atendimentos abertos** (421 de 23/11, 4 de 21/11). Antes: 6.600+.
`clienttimeout` da fila 10 = **172800** (era 0), gravado pelo omni `queues_update` (campo dentro de `advanced`);
`clienttimeouttext` e `closetext` vazios = nada vai pro lojista. Fila 21 (Parcelex) e funil 15 não foram tocados.

**Feito (ordens do Aldo):**
- Fechados pela API 5.137 atendimentos abertos antes de 16/11 (obs "Encerrado +7d (ordem do Aldo 23/11)") e depois
  1.077 abertos há mais de 48 h (obs "Encerrado +2d (ordem do Aldo 23/11)"). Zero erro nas duas rodadas. Critério =
  data de abertura (`beginTime`), não última mensagem.
- Planilhas do retrato: `docs/Atendimentos-abertos-funil-AIVA-2026-11-23.xlsx` (09h32, por etapa do funil 15) e
  `docs/Atendimentos-abertos-por-dia-AIVA-2026-11-23.xlsx` (10h16, por dia de abertura).
- Script guardado: `scripts/fechar-atendimentos-evo.mjs`. Uso: `node --env-file=.env.local
  scripts/fechar-atendimentos-evo.mjs <arquivoIds> <log> [limite] [--dry]`, com `CORTE` (ISO) e `OBS` no ambiente.
  O arquivo de IDs é a saída do cubo `Chathistory` (`"chathistory__id": N`); 5 chamadas em paralelo, para sozinho
  com 10 erros 5xx. ID que não é da fila 10 devolve 404 e é pulado.

**Em aberto:**
- **Não confirmado que o Evo fecha sozinho.** A unidade do `clienttimeout` (segundos) é suposição, por analogia com
  `locktime`/`importtime`; como ele conta a inatividade também não foi visto. Teste: os 4 abertos de 21/11
  (IDs 61498, 61499, 61500, 61502) devem sumir dos abertos até a madrugada de 25/11. Se continuarem: ajustar o valor
  ou perguntar à Maísa (Evo). Conferir com omni `chats_list` (fila 10, status open).
- Não investigado: 661 atendimentos abertos em 18/11 (provável régua de alerta) e ~420 abertos em 23/11 de manhã em
  ritmo de lote (rotina não identificada).
- Efeito esperado da régua de 2 dias: lojista que responde depois do prazo cai em atendimento novo; a URA 86
  revincula a oportunidade pelo telefone e o funil não muda.

## ✅ 22/11/2026 — "Loja nova de outra empresa" NO AR (vale por cima do que conflitar abaixo)

**Produção:** `main` = `21a838f`, deploy da Vercel concluído 22/11 ~21h BRT. Nada pendente de push. SQL
`docs/sql/2026-11-19-loja-nova-empresa.sql` aplicado (colunas `fluxo`, `socio_nome`, `socio_telefone`, `link_enviado_em`,
`criada_avisada_em` em `sdr_registros_cnpj`).

**O que faz:** cliente em TREINAR/LOGIN/LOJA_FINALIZADA_E_VENDENDO manda CNPJ de outra raiz (ou digita `NOVA LOJA`) →
sistema classifica e confere antes do modelo (`lib/loja-nova-calc.ts`, marcador `[LOJA_NOVA:…]`) → VictorIA confirma + pergunta
do sócio → motivo `loja_nova_empresa:` grava `fluxo = 'loja_nova_empresa'` na linha `adicional` e troca o marcador por
`[LOJA_NOVA_PEDIDA:…]` → Nei só clica "Abrir form" no `/atendimento` → espelho (passo novo) manda o link quando o CNPJ chega
a `dados_varejo` e avisa "loja criada" com RID. Um de cada por CNPJ (`link_enviado_em`/`criada_avisada_em` + chaves
`loja_nova_%` em `sdr_avisos_chave`). Linhas do fluxo ficam FORA da lógica de card (`registrosDoCard`). Filial de mesma raiz
não mudou. Textos e ordem de publicação: `docs/Textos-loja-nova-outra-empresa-2026-11-19.md`.

**Feito em 22/11:** plano de 5 tarefas com revisão por tarefa + revisão final (`17f7813`…`b6793fb`), publicação `b128339`,
texto próprio do link no modelo 86 (`21a838f`: "abertura do cadastro da loja nova na AIVA"; o prospect segue com
`linkCadastro`). Revisor do prompt: limpo. Curadoria conferida (30 correções, nenhuma ensina a regra antiga).
Eduardo Cell (59.218.413/0001-90) e RG Cell (69.849.333/0001-96): marcados, link enviado 19h46 e ENTREGUE (recibo da Meta);
ambos em `dados_varejo`, sem RID.

**Em aberto:**
- Aldo/Nei: tratam Eduardo Cell e RG Cell direto (inclui corrigir a promessa de Osasco feita à RG Cell em 19/11).
- Não visto em conversa real: passos 1–3 (CNPJ novo → confirmação → fila com selo). Acompanhar o PRIMEIRO pedido de ponta
  a ponta (logs `[LOJA_NOVA_EMPRESA]` e `[espelho-portal] loja nova`). Selo do `/atendimento` nunca visto na tela.
- Nei precisa saber: só clicar "Abrir form" depois do aviso "LOJA NOVA DE CLIENTE ATIVO — na fila de pré-cadastro".
- Sugestões do revisor não aplicadas (opcionais): bloco elegível diz "Não mande link" (`lib/loja-nova-calc.ts` ~198);
  "sem link" nos blocos TREINAR/LOGIN (`lib/claude.ts` ~354/357) → "sem link no pedido — o sistema manda quando abrir".
- Riscos aceitos: mesmo CNPJ pedido por dois leads (só o 1º recebe link); quem cancela e reenvia o CNPJ é perguntado de
  novo; campanha de boas-vindas pode disparar no 1º acesso da loja nova; avisos do painel dessa fila não fecham sozinhos;
  envio retido por falha ambígua só é liberado à mão (apagar as chaves citadas no aviso).

**Como retomar:** `npm run test:lojanova` (53) · `test:espelho` (37) · `test:tickets` · `test:utilidade` · `tsc`.
`GET /api/sdr/espelho-portal?dry=1` → olhar `loja_nova`. Desligar sem deploy: `update sdr_registros_cnpj set fluxo = null`
(para o passo do espelho); sem `[LOJA_NOVA:` nas observações o bloco não aparece. Decisões da execução:
`.superpowers/sdd/2026-11-19-loja-nova-outra-empresa/progress.md` (fora do git; apagar quando não for mais útil).

## ⚠️ LEIA PRIMEIRO — estado em 17/11/2026 à noite (vale por cima do que conflitar abaixo)

**Três mudanças grandes no dia. Tudo publicado e no ar: último commit `7a18edc`, deploy READY em 17/11 ~19h20 BRT. Nada pendente de push.**

### 1. Régua de alerta — LIGADA e agendada
- Fonte nova: `GET /api/public/partner/retailers/attention` (Maurício liberou em 17/11). Só `retailer_id`,
  `attention_status`, `mes` — **sem número nenhum**. Cruzada com `board_column` vira trilha: A fechar a venda ·
  B reconquista · C primeira venda · D primeira consulta. Regra em `lib/regua-alerta-calc.ts` (`npm run test:regua`),
  rota `/api/sdr/regua-alerta`, proposta em `docs/Proposta-regua-ativacao-alertas-2026-11-17.md`.
- **Permanente** (decisão do Aldo): toda loja que entra no alerta entra na régua; quem sai recebe reconhecimento.
- Cron `0,30 12-14 * * 1-5` (9h–11h30 BRT, 6 rodadas × 45). Liga/desliga: chave `regua_alerta_ativa` em
  `sdr_avisos_chave` — **LIGADA**. 1º lote 17/11 17h48: 10 da trilha A, 0 falha, 7/10 com recibo, 2 respostas.
  **18/11 de manhã saem os ~236 restantes.**
- Conversa: bloco dinâmico `blocoPromptRegua` (só pra loja que já recebeu toque) + motivo declarado em
  `dados_coletados.motivo_alerta` → marca `[REGUA_MOTIVO:codigo:ISO]`. Marca da régua: `[REGUA_ALERTA:trilha=X|toque=N|ultima=ISO]`.

### 2. Tudo que dependia do login do portal — DESLIGADO
- Fora do `vercel.json`: `/api/cron/portal-aiva` e `/api/sdr/dicas-desempenho`. Vigia não avisa mais de coleta
  parada (`COLETA_PORTAL_DESLIGADA`). Limite de originação não tenta mais o login (`LEITURA_LIMITE_DESLIGADA`).
- Bloco NÚMEROS DA LOJA: semana fechada velha (> ~28 dias) vira a variante "números indisponíveis"
  (`blocoPromptSemNumeros`) — mantém a linha 💰 da comissão.
- Segue sem dado e sem aviso: conferência de comissão, placar da campanha de boas-vindas (a rota se recusa a
  enviar: `dados_frescos:false`), relatório semanal da loja.

### 3. NADA mais sai por template de marketing — tudo pelos de utilidade (ordem do Aldo, repetida 3×)
- Templates de utilidade no Evo (fila 10): **85** alteração na conta (sem uso), **86** etapa concluída, **87** pendência.
- Textos todos em `lib/template-utilidade-calc.ts` (`npm run test:utilidade`); envio em `lib/template-utilidade.ts`
  (`enviarCoringa` pro que era 48, `enviarUtilidadeOu` pro que era outro template). Tabela antes/depois em
  `docs/Troca-coringa-por-utilidade-2026-11-18.md`.
- Chave `coringa_utilidade_ativo` em `sdr_avisos_chave` — **LIGADA**. Apagar = cada envio volta ao template antigo,
  sem deploy (volta de emergência; quem decide é o Aldo). Falha de leitura da chave NÃO cai no antigo.
- Convertidos: cobrança de formulário, cadastro recebido, biometria, acesso pendente, check-treinamento, tickets,
  avisos de etapa, alertas internos + briefing, retomada de interessado, campanha, painel (enviar info / follow-up),
  **D+0 (era 41 → 86, sem botão "Saber Mais", saudação "Olá pessoal")**, link de cadastro (34 → 86),
  treinamento (69 → 86), régua D+3 (→ 87). Único `sendTemplate` direto que resta: a régua de alerta.
- ⚠️ **Risco avisado e assumido pelo Aldo:** a Meta reclassificou 41 e 48 pra marketing em ~10/11 por uso em
  prospecção; D+0 (500/dia) e retomada (até 420/dia) pelo 86/87 expõem os dois ao mesmo. Se acontecer, tudo encarece
  junto. O campo "UTILITY" do catálogo do Evo NÃO prova a categoria da Meta — **conferir no WhatsApp Manager/fatura**.
- **Nenhum envio real por utilidade foi conferido na fatura ainda.** Recibo de entrega prova entrega, não categoria.

### Amanhã (18/11)
- 5h: briefing do pipeline chega por 87 (1º envio real das rotinas convertidas). Se não chegar: apagar a chave.
- 9h–11h30: régua de alerta (236).
- **(Superado: D+0 voltou em 23/11, ver "D+0 ATIVO" abaixo.)** D+0 PAUSADO — o Aldo vai dar `/retomar` pra testar a abertura nova. Antes, vale `/disparar <telefone do Aldo>`
  pra ele ver a mensagem. Sem botão a resposta tende a cair; medir resposta e entrega do dia contra o histórico.
- Conferir no fim do dia: recibos (`clientrcvtime`) por rótulo, respostas da régua, motivos `[REGUA_MOTIVO]`.

### Como mexer nas chaves (tabela `sdr_avisos_chave`, sem deploy)
- Ver: `select chave, ultimo_aviso from sdr_avisos_chave where chave in ('regua_alerta_ativa','coringa_utilidade_ativo','silencio_templates','silencio_global')`
- Desligar a régua: `delete ... where chave = 'regua_alerta_ativa'` · voltar aos templates antigos: `delete ... where chave = 'coringa_utilidade_ativo'`
- Simular sem enviar: `GET /api/sdr/regua-alerta?dry=1` (e `?dry=1` em qualquer rotina), Bearer `WEBHOOK_SECRET`.
- D+0 sem botão foi escolha consciente do Aldo (17/11): medir a resposta; se cair, ele pede ao Gustavo um 4º template
  de utilidade com botão "Saiba Mais" (aí a Maísa sincroniza e o D+0 aponta pra ele).

### Pendências
- Vercel: o Aldo está sem acesso (pediu desligar o 2FA). A conexão da sessão lê deploys mas não cria variável de
  produção (403). Nada depende mais de variável nova.
- `CLAUDE.md` do repo (gitignored) ainda lista dicas-desempenho e portal-aiva como automações — atualizar.
- `test:campanha` tem 1 teste falhando por data (campanha encerrada em 05/11) — pré-existente.
- Lista de ligação do Nei (trilhas A/B, 3º toque), retrato diário do alerta e quadro semanal de motivos: não feitos.
- **Flexfone Academy (24/11 18h17):** a Karol (UME) pediu cadastro na nova plataforma de treinamento
  (`https://flexfone-academy.lovable.app/`) pra turma de 25/11. Enviado pelo 87 só a HD Distribuidora (Eric) e Choque
  Celulares (Anthony), rótulo `aiva_aviso_academy`, 2/2 com recibo da Meta. Script
  `scripts/aviso-flexfone-academy-2026-11-24.mjs` (não commitado). A VictorIA não conhece a plataforma no prompt.
- Mensagem pro Maurício reescrita em 24/11: `docs/Mensagem-Mauricio-desempenho-novembro-2026-11-24.md` (pede planilha
  de out+nov das lojas da Track e `retailer_performance` + agenda de turmas na API). **Não enviada — o Aldo envia.**
  Painel `/desempenho` segue parado em 2026-10 (retrato de 26/10); API conferida em 24/11, sem números de desempenho.
  Quando a planilha chegar: importar em `aiva_desempenho` (mes 2026-10 e 2026-11).

## Estado de produção (16/11/2026)

- **16/11 09h27 BRT — TEMPLATES RELIGADOS (ordem do Aldo: "pode, mesmo em marketing"):** teste do 48 pro Aldo
  entregue em 2 s e lido (chat 59230); chave `silencio_templates` apagada. D+0 SEGUE PAUSADO (superado: voltou em 23/11). Botão "Saber Mais"
  do 41 nunca parou (40/40 respondidos desde 10/11). Os 3 templates novos da Evo ainda não aparecem no `getTemplates`
  (fila 10) — quando o Aldo avisar, trocar o 48 rota a rota (ver abaixo).
- **16/11 ~09h45 — REENVIO do apagão feito (ordem do Aldo):** dos 74 templates de 10/11 18h45 UTC → 11/11 19h30 UTC,
  61 reenviados (37 retomada, 11 Black November, 10 D+0/41, 2 acesso pendente, 1 pronto pra operar); **54 entregues
  em 1 min (89%)**, 7 sem recibo (4 D+0 frios, 2 retomada, 1 BN). Gravados em `sdr_mensagens` com prefixo
  `[REENVIO 16/11 apagão]` e o mesmo rótulo. Ficaram de fora 13: 3 já entregues, 2 que responderam, 1 descartado,
  biometria/treinamento/link de cadastro desatualizados (lead já avançou) e os **3 "Info pendente" manuais
  (7f574c37, be9e9233, f72f21ce — texto não gravado: Nei reenvia pelo botão do painel, que voltou a funcionar)**.
- ~~TEMPLATES TRAVADOS: chave `silencio_templates` em `sdr_avisos_chave` LIGADA desde 11/11 12h48, até ordem do Aldo.~~
  Só o `/int/sendWaTemplate` é bloqueado (`lib/evotalks.ts`, `7ec8f41`; erro `SILENCIO_TEMPLATES`, lead não é marcado);
  texto de sessão passa — a VictorIA respondeu 44 mensagens em 11/11 à tarde, todas com recibo em 1–7 s. Existe também
  `silencio_global` (bloqueia tudo), hoje desligada. Ligar/desligar = insert/delete da chave, sem deploy, cache 20 s.
- **Por que travou (apagão 10/11 15h45 → 11/11 16h30):** o Evo reconectou o +55 47 9204-2626 numa conta de mensagens
  NOVA da Meta ("Track … - Habilis", asset `1836233717512412`); o Aldo recriou os 12 templates e a Maisa sincronizou o Evo
  (IDs 21–70 do Evo seguem válidos mesmo com `cloudApiId` antigo no `getTemplates`). A não entrega era a conta de cobrança
  sem dados fiscais ("Faltam informações da empresa"): texto (grátis) passava, template (conversa paga) ganhava `wamid` e
  morria. Aldo preencheu em 11/11 16h30 → 48 pro Aldo 7 s, 48 pro Nei 4 s, 69 pro Aldo 3 s.
- **Hoje (12/11) a Evo reclassifica os 8 templates que a Meta marcou MARKETING (41, 48, 34, 38, 32, 31…) de volta pra
  UTILITY.** Quando o Aldo avisar: (1) testar 48 pro Aldo e conferir `clientrcvtime`; (2) `delete from sdr_avisos_chave
  where chave='silencio_templates'`; (3) decidir **reenvios** marcados como enviados sem entrega: Black November de 10/11
  após 15h45 + 12 de 11/11, retomada/acesso-pendente de 11/11, biometria aprovada do lead `c999b0f1`, treinamento liberado
  Casa Brasileira (aviso no painel). **Remover o cron do Black November do `vercel.json`** (janela 10–11/11 encerrada).
- **Decisão do Aldo 12/11 ~10h: chave `silencio_templates` CONTINUA ligada, ninguém recebe template** até ele
  criar os 3 templates novos na Meta/Evo. Proposta em `docs/Proposta-3-templates-Evo-2026-11-12.md` e PDF de
  submissão `docs/templates-3-evo-meta-2026-11.pdf` (principal `aiva_comunicado_parceiro` + gêmeo MARKETING
  `aiva_novidade_parceiro`, coringas `aiva_atualizacao_loja` e `aiva_pendencia_loja`). Quando aprovados: trocar
  `AIVA_REATIVACAO_TEMPLATE_ID` (48) pelos novos IDs rota a rota (status → atualização, cobrança/retomada →
  pendência), adicionar as 3 travas (janela aberta = texto; sanitizar vars; palavras promocionais → gêmeo MARKETING).
  Conferido 12/11: a trava é tudo-ou-nada e o botão "Enviar informação pendente" do painel também usa o 48
  (`app/api/leads/[id]/action/route.ts`, comentário diz 21 mas o env é 48). Evo `getTemplates` ainda mostra 48
  UTILITY/APPROVED (cadastro antigo); categoria não impede entrega, só muda o preço.
- **Apagão Evo 12/11 10h17 → ~13h45 BRT (filas 10 E 21 caíram juntas; a Evo religou).** Conferido 13h55:
  `/int/getQueueStatus` das duas `connected:true, authenticated:true`; VictorIA respondeu no chat 59229 às 13h47 e
  13h49 com recibo `clientrcvtime` em 3 s e leitura em 1–9 s; webhook recebendo. Nada nosso derruba o Evo (sem
  rota de login/logout/config no código; só leituras, `endChat` no 18136 e `openChat` no 59226 antes da queda) —
  a Maisa (Evo) desconfiou do Claude; resposta dada ao Aldo com a lista de chamadas 10h10–10h20 pra ela cruzar no log.
- **Fechar atendimentos (teste 12/11, pedido do Aldo):** 18.667 chats abertos na fila 10 e 15.316 na 21, todos no
  Nei (507); fila sem `clienttimeout` (0) e cada template abre chat novo → nunca fecha. **`POST /int/endChat
  {chatId}` fecha** (chave da fila ou global; testado no chat 18136 do Aldo: `endTime` gravado, some do
  `getClientOpenChats`). Texto em chat fechado = **404 "Chat not found"** → o fallback do `sendText` cobre
  (busca chat aberto, senão `openChat`). URA 86 (entrada da fila 10) revincula a oportunidade pelo telefone em chat
  novo e transfere pro Nei; funil, janela 24 h e custo Meta não mudam. **`endChat` exige o motivo** (fila tem
  `requirereasontoclose`): sem `endReason` devolve 400 "Required data missing"; mandar `{chatId, reason,
  endReason:'ATENDIMENTO FINALIZADO'}` + `queueId`/`apiKey` da fila. Chat vazio 59226 fechado 12/11 13h58.
  Fechamento automático e limpeza da fila 10: feitos em 23/11 (seção do topo). Fila 21 segue sem `clienttimeout`.
- **FAQ Flexfone no prompt (12/11, NÃO commitado):** Aldo mandou treinar a VictorIA com os 2 guias oficiais da
  Flexfone ("FAQ do vendedor" e "Resolver Rápido", HTMLs em Downloads). Entrou em `prompts/aiva.ts` a subseção
  `### 📗 FAQ DO VENDEDOR — FLEXFONE` (+ bloco 🧭 Guia 2) antes da FASE 5, e 4 passagens antigas foram alinhadas:
  desbloqueio temporário "24 h" → "até o fim do dia" + site do cliente `clientes.aivapay.com.br` virou link oficial;
  compensação Pix "na hora/2–3 dias" → "2 h / 72 h úteis"; suporte ao cliente final 9h–23h → 8h–23h (dom 10h–19h);
  Live Chat da Central do Vendedor "seg–sex 9h–18h" → "seg–sáb 8h–23h, dom 10h–19h" (login/financeiro/preço seguem
  9h–18h); preço tabelado agora pelo Painel do Varejo (24 h úteis); tabela ⏱ PRAZOS oficiais (repasse 48 h úteis,
  incentivos até o 10º dia útil) citável como "prazo da Flexfone". **Ficou de fora por contradizer regra AIVA 01/10
  (Aldo decide):** guia manda login de vendedor por "Chat › Cadastrar/Remover Usuário" (48 h úteis) + senha por "Esqueci
  minha senha" no site, e financeiro por "Site financeiro › Ajuda / Chat › Financeiro"; o prompt segue com o formulário
  de Login de operadores, a atualização cadastral do sócio e os tickets. Revisor `revisor-prompt-victoria` rodou nos 2
  lotes: 8 achados, todos aplicados (horário antigo em 5 pontos, "só o Live Chat altera preço" no 3️⃣b, 48 h de login
  tirado da tabela de prazos, ressalva "cliente bloqueado por atraso ≠ trava de venda" no prompt e nos blocos TREINAR/
  LOGIN de `lib/claude.ts`, checklist Odres qualificado, acesso ao site = CPF + nascimento, "responsável comercial" =
  da Flexfone). Curadoria conferida: nada conflita. `tsc` ok; testes json/reconhecimento/desistencia ok. **Falta commitar
  e dar push (= deploy)** — Aldo decide.
- **D+0 ATIVO desde 23/11** (conferido no banco em 24/11 10h50; esteve pausado de 10/11 a 22/11): 500 em 23/11 e 501
  em 24/11 (8h02–10h33). Fila `sdr_fila_disparo` PENDENTE: 15.788. Pausa+retomada pelo painel em 24/11 10h35 (6 s, teto
  já batido). Entrega de 24/11 pelo recibo da Meta (amostra de 30): 13/29 = 45%, acima do piso de 30% e abaixo dos 49–62% de meados de outubro. Cron 5 min, 8h–19h BRT, teto 500.
- **Bug a corrigir:** com silêncio ligado o webhook grava a resposta em `sdr_mensagens` como `out` mesmo bloqueada
  (3 casos 11/11 12h31–12h33; lead `14c80fe6` disse "Oi" e ficou sem resposta).
- **Tokens (10/11, `e4de388`):** `montarSystemBlocks()` em `lib/claude.ts` (4 blocos, cache 1 h, HORA só no bloco por lead)
  + `/api/sdr/aquecer-cache` (30 min). Auditoria: `docs/Auditoria-tokens-VictorIA-2026-11-10.md`. **Medir ~17/11**
  (cache_creation <5/dia; custo/dia ~US$ 20 → ~US$ 13). Próximo: dieta do prompt (67 mil → 35 mil tokens).
- **Black November (`e5bd706`):** comissão até R$ 50/venda em novembro; regras em `lib/black-november-calc.ts`. Dúvidas sem
  resposta do Aldo: gerente (20% sobre R$ 50?), vendas Odres contam?
- **Painel financeiro (`6f4e384`):** link do Looker no aviso de ticket resolvido e no prompt (REPASSE DE VENDA) — mudar nos DOIS.
- **Login do portal bloqueado desde 26/10, e o Mauricio confirmou em 15/11 que é DEFINITIVO** (bloqueou de
  propósito; só a API pública `x-api-key` fica). Em 16/11 tiramos espelho e turmas do login morto (commit
  `bca2166`, no ar): espelho lê `board_column`/`primeiro_acesso_em` (loginEnviado 371, vendeu 126 reais, sem o
  aviso "não avaliados"); turmas usam a regra fixa + `training_at` retrospectivo. **Ainda cegos (só o Mauricio
  expondo `retailer_performance` na API):** dicas-desempenho e limite de originação. Análise completa em
  `docs/Analise-recuperar-dados-portal-pos-login-2026-11-16.md`.
- **Templates HSM:** 13 no Evo (21 e 48 = mesmo nome na Meta). Em uso: 41 (D+0), 48 (coringa), 34, 29, 69; 21 manual;
  28 sem rota. Lista: `POST /int/getTemplates` {queueId, apiKey, limit}. Planilha `docs/Templates-HSM-AIVA-categorias-2026-11-10.xlsx`.
  Marketing custa ~8× utilidade no Brasil; prazo de 24 h pra pedir análise de reclassificação na Meta.
- `send-initial` sem autenticação (Aldo: não mexer agora). Biometria negada: cron DESLIGADO. Retomada, boas-vindas e dicas: HISTORICO.

## Feito em 16/11 (publicado `bca2166`)

- **Mauricio confirmou (15/11): o login do portal foi bloqueado DE PROPÓSITO e não volta** — daqui pra frente só
  a API pública de parceiros (`parceiro-aiva.lovable.app/api/public/partner/...`, `x-api-key`). O pedido ao
  Mauricio deixa de ser "religar o login" e passa a ser **expor na API** o que o login lia.
- **espelho e turmas tirados do login morto (commit `bca2166`, deploy de produção feito 16/11):** `tsc` limpo,
  42 testes verdes. O que mudou:
  - **espelho-portal** — `sinaisPortal` não chama mais o login; "operando"/"login enviado" saem de
    `board_column`/`primeiro_acesso_em`. Sumiu o aviso "Login/Vendendo não avaliados" de toda rodada.
    Teste real: loginEnviado **371**, vendeu **126** (antes 0/0 + erro).
  - **turmas-treinamento** — login removido das 3 funções; `inscricoesPorCnpj` volta (training_at por loja,
    retrospectivo); `houveTurmaHoje` usa a cadência oficial seg/qua/sex; `proximasTurmas` tenta a API e cai no
    fallback da regra fixa (a API NÃO traz agenda futura — `training_at` é só retrospectivo, 0 datas futuras no teste).
  - Arquivos: `lib/espelho-portal.ts`, `lib/turmas-treinamento.ts`, `lib/turmas-treinamento-calc.ts`,
    `lib/portal-aiva.ts` (nova `listarTreinamentosApi`), `lib/turmas-treinamento-calc.test.ts` (+2 testes).
- **Veredito (doc `docs/Analise-recuperar-dados-portal-pos-login-2026-11-16.md`):** números de desempenho
  (consultas/vendas/R$/inadimplência) **não** vêm pela API — só o Mauricio expondo `retailer_performance`.
  Agenda FUTURA de turmas também **não** — só expondo `training_sessions` (starts_at + invite_id/link).
- **Feito em 24/11** (ver `docs/Mensagem-Mauricio-desempenho-novembro-2026-11-24.md`): reescrever `docs/Mensagem-Mauricio-login-portal-2026-11-13.md` (ela ainda pede religar login;
  trocar por pedir só `retailer_performance` e `training_sessions` na API). Ainda não commitada.

## Feito em 12–15/11 (Evo: fechamento em massa; portal: diagnóstico do login)

- **Atendimentos abertos no Evo (filas 10 e 21):** eram 33.847 em 12/11. A Evo fechou 18.859 em lote em 12/11 16h08
  (motivo "Encerrado +15d sem interação (ticket 17055)"). Nós fechamos pela API os que sobraram com >30 dias:
  30 em 12/11 + 163 em 13–15/11 (72 fila 10, 91 fila 21), zero erro. Em 15/11 restam ~144 com >30 dias (envelhecem
  ~50/dia; todos tiveram interação nos últimos 15 dias). Receita: `getChatDetail` por ID (tenta fila 10, 404 → 21),
  `status===1` e `beginTime` < corte → `endChat` {chatId, reason, endReason:'ATENDIMENTO FINALIZADO'} (fila exige
  motivo; chat já fechado devolve 404 "Chat not found"). **Não existe endpoint de listagem de abertos** na API
  `/int` (`getChatsByDateRange` filtra por endTime); a contagem vem do MCP omni `chats_list` (status=open, dateTo).
  ⚠️ Concorrência: 20 chamadas paralelas em 12/11 coincidiram com um 502 da Evo (~14h50, reiniciou e ficou ~1 h
  recarregando, filas desconectadas até a noite) — rodar com 5. Script: `closebulk2.mjs` no scratchpad da sessão 12/11.
- **Portal AIVA — causa do 422 confirmada (13/11):** `/auth/v1/settings` do Supabase do portal mostra provedor
  `email: false`, só `google: true` — desligaram o login por e-mail/senha; magic link/OTP dão o mesmo 422; API pública
  `x-api-key` segue 200. Última coleta boa 27/10 (dados de 26/10, 371 lojas). Mensagem pronta pro Mauricio com 3
  saídas (religar Email provider / liberar nossa conta no Google / expor as 3 tabelas na API):
  `docs/Mensagem-Mauricio-login-portal-2026-11-13.md` — **Aldo envia**.

## Feito em 11/11 (publicado `eebbdcf`, `7ec8f41`; docs locais `ab2fd63`, `6ba451b`)

- Travas `silencio_global` e `silencio_templates`; rota `GET /api/admin/test-alert?number=&secret=` (WEBHOOK_SECRET) pra testar texto em prod.
- Diagnóstico do apagão (Evo × Meta × cobrança) e testes de entrega; monitoramento da VictorIA 12h55–17h16 sem problema
  (script `monitor_victoria.mjs` no scratchpad da sessão 11/11 — recriar se precisar: inbound × out × recibo no Evo).
- 09–10/11: sonda da API, diagnóstico "não chegou à AIVA" e lição do lead NAO_QUALIFICADO → movidos pro HISTORICO (seção 11/11).

## Em aberto (quem decide)

- **Aldo:** avisar quando a Evo terminar a reclassificação → religar templates (passos acima). Pedir análise de categoria na Meta?
- **Aldo → Mauricio:** mensagens de 09/11 (20 CNPJs) e, agora, pedir na API `retailer_performance` (números de venda) + `training_sessions` (agenda+link) — o login não volta. **Nei:** 14 CNPJs "nunca apareceram" — viu "resposta registrada"?
- **Aldo — Evo:** excluir automações 80 e 81. **Aldo — Vercel:** remover `GOOGLE_SHEETS_WEBHOOK_URL`, `HUBSPOT_*`.
- **Aldo × AIVA:** material diz "R$ 10 por venda" sem "primeiro mês"? **Viagem até 15/11:** Aldo/Nei respondem o briefing das 5h.

## Próximos passos sugeridos

1. Religar templates (ordem do Aldo) → reenvios → tirar cron Black November → corrigir o bug do `out` gravado com silêncio.
2. ~17/11: medir cache em `sdr_token_usage`; depois dieta do prompt em sessão nova, com o revisor.
3. Aldo enviar a mensagem do Mauricio de 24/11 (planilha out+nov; `retailer_performance` + `training_sessions` na API). Medir toque 3/descarte e dicas+link (23/10).
4. Depois da viagem: auth no `send-initial` + desfazer o lead quando o template falha.

## Como retomar rápido

- Testes: `npm run test:<nome>` (retomada, desempenho, campanha, avisos, disparo, tickets…) · `npx tsc --noEmit -p tsconfig.json`.
  Mudança de comportamento da VictorIA passa pelo `revisor-prompt-victoria` (rode um `general-purpose` com `.claude/agents/revisor-prompt-victoria.md`).
- Dry das rotas: `GET /api/sdr/<rota>?dry=1` com `Bearer CRON_SECRET` (local: `preview_start "SDR AIVA"`, porta 3012).
- Estado: `sdr_disparo_estado` (id=1) · chaves `sdr_avisos_chave` (`silencio_%`, `disparo:%`, `vigia:%`) · `sdr_etapa_log` ·
  `sdr_avisos_painel` (`resolvido_em is null`) · curadoria `/curadoria`. Recibo da Meta: `getChatMessages` → `clientrcvtime`/`clientreadtime`.
- Logs: Vercel → sdr-aiva. Vigia 17h BRT (`/vigia?dry=1`). Scripts ad hoc: `node --env-file=.env.local -e '…'` (fetch direto; `@/lib` não resolve).
