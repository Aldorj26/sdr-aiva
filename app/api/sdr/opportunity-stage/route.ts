import { NextRequest, NextResponse } from 'next/server'
import { MIOLO_PRIMEIRO_ACESSO } from '@/lib/primeiro-acesso'
import { alertHuman, criarContaMrr, getOpportunity, getOpenChatId, openChat, sendMessageToChat, sendTemplate, sendText, STAGES, STAGE_TO_STATUS, statusFromOpp } from '@/lib/evotalks'
import { supabaseAdmin } from '@/lib/supabase'
import { enviarCoringa, enviarUtilidadeOu } from '@/lib/template-utilidade'

/** Link do cadastro da AIVA (o mesmo que vai dentro do APROVACAO_TEMPLATE_VAR, lib/text.ts). */
const LINK_CADASTRO_AIVA = 'https://retail-onboarding-hub.vercel.app/'
import { AVISO_ETAPA_UTIL, PRE_APROVADA_UTIL, lojaDe, linkCadastro, treinamentoLiberado, classificarCnpjs, biometriaAprovadaVarios, gravarParcial, LOJA_SEM_NOME, nomeLojaDoPortal } from '@/lib/template-utilidade-calc'
import { listarOnboardingsApi } from '@/lib/portal-aiva'
import { normalizaNome, APROVACAO_TEMPLATE_VAR, buildAvisoMatrizMsg, buildAvisoCadastroMsg, buildAvisoColetandoComplementoMsg, buildKitPosFechamentoMsg, PRE_APROVADA_MIOLO } from '@/lib/text'
import { extrairCnpjs } from '@/lib/pre-cadastro-form'
import { proximasTurmas, resumoDias, rotulo } from '@/lib/turmas-treinamento'

/**
 * Normaliza telefone brasileiro para o formato E.164 (com 55 no início).
 * O Evo Talks indexa chats por esse formato internamente.
 *
 * - "47996085000" (11 dígitos) → "5547996085000"
 * - "5547996085000" (13 dígitos) → "5547996085000" (já normalizado)
 * - "479960850" (10 dígitos) → "55479960850" (legacy, mas tratado)
 */
function normalizePhoneBR(raw: string | null | undefined): string {
  const digits = (raw ?? '').replace(/\D/g, '')
  if (!digits) return ''
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    return digits
  }
  if (digits.length === 10 || digits.length === 11) {
    return '55' + digits
  }
  return digits
}

/**
 * Verifica se a janela WhatsApp de 24h está aberta pro lead.
 * Retorna true se o lead enviou alguma msg (direcao=in) nas últimas 24h.
 *
 * Importante: textos livres só entregam ao WhatsApp dentro dessa janela.
 * Se a janela estiver fechada no momento de uma transição de stage, os
 * avisos enviados via sendText ficam queued no painel Evo Talks mas o
 * WhatsApp bloqueia silenciosamente — daí precisamos do mecanismo de
 * reforço (Caminho 2): marcar flag de aviso pendente, e quando o lead
 * responder o webhook reenvia.
 */
/** Mensagem de etapa sai UMA vez por loja (Aldo 07/10/2026): o funil espelha o quadro da AIVA e o card
 *  pode voltar (Treinamento agendado → Cadastro finalizado 4h depois da turma). Se o template da etapa já
 *  está no histórico do lead, a reentrada só atualiza o status. */
async function jaRecebeuTemplate(leadId: string, templateHsm: string): Promise<boolean> {
  const { data } = await supabaseAdmin.from('sdr_mensagens').select('id').eq('lead_id', leadId).eq('template_hsm', templateHsm).limit(1)
  return !!data?.length
}

// ─── Aviso ao lojista nas etapas do quadro da AIVA (Aldo 07/10/2026) ───────────────────────────────
// Biometria aprovada (97) e Pronto para operar (71) mandavam NADA pro lojista. Vai pelo HSM 48 ("Olá {{1}},
// {{2}}" — o mesmo da cobrança/dicas), então entrega com a janela de 24h fechada. Uma vez por loja (rótulo
// em sdr_mensagens.template_hsm). {{2}} é UMA linha só: a Meta recusa quebra de linha em variável.
const TEMPLATE_AVISO_ETAPA = Number(process.env.AIVA_REATIVACAO_TEMPLATE_ID ?? 0)
const AVISO_ETAPA: Record<number, { rotulo: string; status: string; miolo: string }> = {
  97: {
    rotulo: 'aiva_biometria_aprovada', status: 'EM_ANALISE_AIVA',
    miolo: 'sua biometria foi aprovada pela AIVA ✅ Do seu lado está tudo certo: agora é a AIVA criar a sua loja no sistema. Assim que ela criar, eu te mando aqui o material do treinamento e o seu acesso chega pelo WhatsApp do número +55 21 4020-2024. Por enquanto não precisa fazer mais nada 😊',
  },
  99: {
    rotulo: 'aiva_primeiro_acesso', status: 'LOGIN',
    miolo: MIOLO_PRIMEIRO_ACESSO, // mesmo texto do aviso atrasado da rodada das dicas (lib/primeiro-acesso.ts)
  },
  71: {
    rotulo: 'aiva_pronto_operar', status: 'LOGIN',
    miolo: 'seu acesso à AIVA foi liberado 🎉 O login e a senha vêm pelo WhatsApp do número +55 21 4020-2024 — se ainda não viu, procura essa mensagem. É só entrar em https://vendas.flexfone.com.br/login e fazer a primeira consulta, de qualquer cliente. Se não chegou ou travou em algum passo, me chama aqui que eu te ajudo!',
  },
}
const SEM_AVISO_STATUS = ['OPT_OUT', 'DESCARTADO', 'NAO_QUALIFICADO', 'BOT_DETECTADO']

async function avisarEtapa(opportunityId: string | number, stageNum: number): Promise<NextResponse> {
  const cfg = AVISO_ETAPA[stageNum]
  const opp = await getOpportunity(Number(opportunityId))
  const forms = (opp.formsdata ?? {}) as Record<string, string | null>
  const telefone = normalizePhoneBR((opp.mainphone ?? forms['db8569f0'] ?? '').toString())
  if (!telefone) return NextResponse.json({ ok: false, erro: 'telefone_nao_encontrado' }, { status: 400 })
  const { data: lead } = await supabaseAdmin.from('sdr_leads').select('id, nome, status, observacoes').eq('telefone', telefone).maybeSingle()
  if (!lead?.id) return NextResponse.json({ ok: true, ignorado: 'lead_nao_encontrado', telefone })
  if (SEM_AVISO_STATUS.includes(lead.status)) return NextResponse.json({ ok: true, ignorado: `status ${lead.status}`, telefone })
  // 71 tira da fila humana como sempre fez; 97 só espelha o status
  await supabaseAdmin.from('sdr_leads').update(stageNum === 71 ? { status: cfg.status, acionar_humano: false } : { status: cfg.status }).eq('id', lead.id)
  if (await jaRecebeuTemplate(lead.id, cfg.rotulo)) return NextResponse.json({ ok: true, ignorado: 'aviso_ja_enviado', status_atualizado: cfg.status, telefone })
  if (!TEMPLATE_AVISO_ETAPA) return NextResponse.json({ ok: false, erro: 'AIVA_REATIVACAO_TEMPLATE_ID não configurado', status_atualizado: cfg.status })
  const socio = (lead.observacoes ?? '').match(/nome_socio=([^|\]]+)/)?.[1]
  const nome = normalizaNome(forms['da6ddf70']) || normalizaNome(socio ?? null) || normalizaNome(lead.nome) || 'lojista'
  let loja = lojaDe(lead.nome, lead.observacoes)
  let util = AVISO_ETAPA_UTIL[stageNum]
  // Biometria aprovada em lead com MAIS DE UM CNPJ (Top Case, 01/12/2026): o aviso diz de qual CNPJ é e,
  // se outro segue pendente, não diz "do seu lado está tudo certo". Qualquer falha (portal fora do ar,
  // CNPJ fora do portal) cai no texto de sempre — o aviso nunca deixa de sair por causa disso.
  let pendentes: string[] = []
  // Lead sem nome de loja ("Loja", da lista do disparo) que chegou aqui pelo vínculo do portal: o aviso saía
  // "Olá lojista… A loja Loja teve uma etapa concluída" (Top Case Acessórios, 24/11/2026). Pega o nome no
  // cadastro do portal e grava no lead, pro painel e pras próximas mensagens.
  const semNome = loja === LOJA_SEM_NOME
  if (stageNum === 97 || semNome) {
    try {
      const { data: regs } = await supabaseAdmin.from('sdr_registros_cnpj').select('cnpj').eq('lead_id', lead.id)
      const cnpjs = [...new Set((regs ?? []).map((r) => String(r.cnpj ?? '').replace(/\D/g, '')).filter((c) => c.length === 14))]
      const onbs = cnpjs.length && (semNome || cnpjs.length > 1) ? await listarOnboardingsApi() : []
      if (semNome) {
        const doPortal = nomeLojaDoPortal(onbs.filter((o) => cnpjs.includes(String(o.cnpj ?? '').replace(/\D/g, ''))).map((o) => o.legal_name))
        if (doPortal) {
          loja = doPortal
          await supabaseAdmin.from('sdr_leads').update({ nome: doPortal }).eq('id', lead.id)
        }
      }
      if (stageNum === 97 && cnpjs.length > 1) {
        const sit = classificarCnpjs(cnpjs, onbs)
        const v = biometriaAprovadaVarios(loja, sit.aprovados, sit.pendentes)
        if (v) { loja = v.loja; util = v.util; pendentes = v.pendentes }
      }
    } catch (e) {
      console.warn(`[aviso-etapa-lojista] etapa ${stageNum}: não consegui ler o portal, sai o texto padrão (opp #${opportunityId}):`, String(e).slice(0, 160))
    }
  }
  const env = await enviarCoringa(telefone, { nome, loja, coringaId: TEMPLATE_AVISO_ETAPA, miolo: cfg.miolo, conteudoAntigo: `Olá ${nome}, ${cfg.miolo}`, util })
  await supabaseAdmin.from('sdr_mensagens').insert({ lead_id: lead.id, direcao: 'out', conteudo: env.conteudo, template_hsm: cfg.rotulo })
  // Só marca a espera do fechamento se o texto de "um aprovado, outro pendente" SAIU (pelo coringa antigo não sai).
  const comMarcador = pendentes.length && env.viaUtilidade
    ? { observacoes: gravarParcial((await supabaseAdmin.from('sdr_leads').select('observacoes').eq('id', lead.id).maybeSingle()).data?.observacoes ?? lead.observacoes, pendentes) }
    : {}
  await supabaseAdmin.from('sdr_leads').update({ ...comMarcador, data_ultimo_contato: new Date().toISOString() }).eq('id', lead.id)
  console.log(`[aviso-etapa-lojista] ${cfg.rotulo} → ${telefone} (opp #${opportunityId})`)
  return NextResponse.json({ ok: true, aviso_enviado: cfg.rotulo, status_atualizado: cfg.status, telefone })
}

async function janela24hAberta(leadId: string): Promise<boolean> {
  const { data: ultimaIn } = await supabaseAdmin
    .from('sdr_mensagens')
    .select('enviado_em')
    .eq('lead_id', leadId)
    .eq('direcao', 'in')
    .order('enviado_em', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (!ultimaIn) return false
  const idadeMs = Date.now() - new Date(ultimaIn.enviado_em).getTime()
  return idadeMs < 24 * 60 * 60 * 1000
}

/**
 * Marca uma flag de aviso pendente em observacoes do lead.
 * Quando o lead responder, o webhook detecta a flag e reenvia os avisos
 * (que estavam queued sem entregar por causa da janela 24h fechada).
 *
 * Formato: [AVISO_50_PENDENTE:ISO] ou [AVISO_70_PENDENTE:ISO]
 */
async function marcarAvisoPendente(leadId: string, codigo: 'AVISO_49_PENDENTE' | 'AVISO_50_PENDENTE' | 'AVISO_70_PENDENTE' | 'AVISO_70KIT_PENDENTE'): Promise<void> {
  const { data: lead } = await supabaseAdmin
    .from('sdr_leads')
    .select('observacoes')
    .eq('id', leadId)
    .maybeSingle()
  const obsAtual = lead?.observacoes ?? ''
  // Remove flag anterior do mesmo código se houver, e adiciona a nova
  const obsLimpa = obsAtual.replace(new RegExp(`\\[${codigo}:[^\\]]+\\]\\s*`, 'g'), '').trim()
  const novaFlag = `[${codigo}:${new Date().toISOString()}]`
  await supabaseAdmin
    .from('sdr_leads')
    .update({ observacoes: `${novaFlag} ${obsLimpa}`.trim() })
    .eq('id', leadId)
  console.log(`Lead ${leadId}: flag ${codigo} marcada (janela 24h fechada — reforço quando lead responder)`)
}

/**
 * Envia uma lista de textos livres após um template HSM.
 *
 * O template abre o chat no Evo Talks, mas o chat pode não estar
 * imediatamente disponível em /int/getClientOpenChats. Aguarda até
 * 3s tentando obter o chatId; se encontrar, envia via sendMessageToChat
 * (sem abrir novo chat). Se não encontrar, usa sendText como fallback.
 *
 * `telefone` deve estar normalizado (com 55) para o getClientOpenChats encontrar o chat.
 */
async function sendTextsAfterTemplate(
  telefone: string,
  msgs: string[],
  knownChatId?: number | string | null
): Promise<void> {
  const phone = normalizePhoneBR(telefone)

  // Aguarda 1.5s pro Evo Talks processar o template antes de tentar enviar textos
  await new Promise(r => setTimeout(r, 1500))

  // Usa sendText com knownChatId — mesmo padrão do /api/sdr/webhook que funciona
  // (sendText prioriza sendMessageToChat com chatId conhecido, depois fallback)
  for (let i = 0; i < msgs.length; i++) {
    const msg = msgs[i]
    try {
      await sendText(phone, msg, knownChatId ?? null)
      console.log(`sendTextsAfterTemplate: msg ${i + 1}/${msgs.length} enviada para ${phone} (chatId=${knownChatId ?? 'auto'})`)
      if (i < msgs.length - 1) await new Promise(r => setTimeout(r, 500))
    } catch (err) {
      console.error(`sendTextsAfterTemplate: falha ao enviar msg ${i + 1}/${msgs.length} para ${phone}:`, err)
    }
  }
}

/**
 * Webhook chamado pelo Evo Talks quando uma oportunidade muda de etapa.
 * - Stage CADASTRO_RECEBIDO (49) → envia dados para o HubSpot
 * - Stage EM_ANALISE (50) "Em Análise CAF" → dispara template de aprovação AIVA
 *   com link de onboarding completo (retail-onboarding-hub).
 */
export async function POST(req: NextRequest) {
  // Captura headers e body pra debug (SEMPRE loga, mesmo em 401)
  const headersObj: Record<string, string> = {}
  req.headers.forEach((value, key) => { headersObj[key] = value })

  let rawBody = ''
  let payload: Record<string, unknown> = {}
  try {
    rawBody = await req.text()
    payload = rawBody ? JSON.parse(rawBody) : {}
  } catch {
    payload = { _raw: rawBody }
  }

  // Valida autenticação
  const secret = req.headers.get('x-internal-secret') ?? ''
  const authOk = secret === process.env.WEBHOOK_SECRET

  // Log do request recebido (pra debug do Evo Talks)
  try {
    await supabaseAdmin.from('webhook_debug').insert({
      endpoint: '/api/sdr/opportunity-stage',
      method: 'POST',
      headers: headersObj,
      body: payload,
      status_code: authOk ? 200 : 401,
      ip: req.headers.get('x-forwarded-for') ?? req.headers.get('x-real-ip') ?? null,
      user_agent: req.headers.get('user-agent') ?? null,
    })
  } catch (err) {
    console.error('webhook_debug insert falhou:', err)
  }

  if (!authOk) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  }

  // Extrai dados do payload do Evo Talks
  const opportunityId = payload.opportunityId ?? (payload as Record<string, unknown>).id ?? (payload.opportunity as Record<string, unknown>)?.id ?? null
  const destStageId = payload.destStageId ?? (payload as Record<string, unknown>).stageId ?? (payload as Record<string, unknown>).fkStage ?? (payload.opportunity as Record<string, unknown>)?.fkStage ?? null

  console.log(`Opportunity stage webhook: oppId=${opportunityId}, stageId=${destStageId}`)

  if (!opportunityId) {
    return NextResponse.json({ ok: false, erro: 'opportunityId não encontrado' }, { status: 400 })
  }

  const stageNum = Number(destStageId)

  // ─── ARRUMAÇÃO SEM MENSAGEM (Aldo 28/09/2026) ────────────────────────────────
  // Card corrigido pra trás por nós (ex.: estava em 51 sem a loja operar) NÃO pode
  // reenviar o que o lojista já recebeu quando passou pela etapa: o HSM 69 da 70 e o
  // link de cadastro da 50 não têm trava de repetição. Quem move grava antes no lead
  // [MOVE_SILENCIOSO:<etapa>:<ISO>]; se a marca for desta etapa e tiver < 30 min, aqui
  // só atualizamos o status, apagamos a marca e encerramos — sem alerta, sem HSM, sem
  // texto. Sem a marca, o fluxo normal segue igual.
  // 07/10/2026: vale pra qualquer etapa com status espelho (a virada do funil pro quadro da AIVA reposiciona
  // todos os cards em silêncio — inclusive nas etapas novas 96/97/98 e na 71).
  const STATUS_SILENCIOSO: Record<number, string> = STAGE_TO_STATUS
  if (STATUS_SILENCIOSO[stageNum]) {
    try {
      const oppS = await getOpportunity(Number(opportunityId))
      const formsS = (oppS.formsdata ?? {}) as Record<string, string | null>
      const telS = normalizePhoneBR((oppS.mainphone ?? formsS['db8569f0'] ?? '').toString())
      const { data: leadS } = telS
        ? await supabaseAdmin.from('sdr_leads').select('id, observacoes').eq('telefone', telS).maybeSingle()
        : { data: null }
      const m = (leadS?.observacoes ?? '').match(new RegExp(`\\[MOVE_SILENCIOSO:${stageNum}:([^\\]]+)\\]`))
      if (leadS?.id && m && Date.now() - Date.parse(m[1]) < 30 * 60_000) {
        const obsSem = (leadS.observacoes ?? '').replace(/\s*\[MOVE_SILENCIOSO:[^\]]*\]/g, '').trim()
        await supabaseAdmin.from('sdr_leads')
          // não mexe em acionar_humano: a virada de 07/10 reposiciona centenas de cards e não pode tirar ninguém da fila humana
          .update({ status: STATUS_SILENCIOSO[stageNum], observacoes: obsSem })
          .eq('id', leadS.id)
        console.log(`[move-silencioso] opp #${opportunityId} → ${stageNum}: só status (${STATUS_SILENCIOSO[stageNum]}), sem mensagens`)
        return NextResponse.json({ ok: true, silencioso: true, status: STATUS_SILENCIOSO[stageNum] })
      }
    } catch (err) {
      console.error(`[move-silencioso] falha ao checar opp #${opportunityId} — segue o fluxo normal:`, err)
    }
  }

  // ─── Aviso Aldo + Nei nas etapas pós-aprovação (pedido do Aldo 2026-07-16) ───
  // Roda ANTES dos handlers específicos de propósito: cada bloco abaixo pode
  // retornar cedo (telefone ausente, template não configurado, erro de API) e
  // aí o aviso nunca sairia. Aqui o alerta é o primeiro efeito — se a etapa
  // mudou, vocês ficam sabendo, aconteça o que acontecer depois.
  // Dedupe por marcador [ALERTA_ETAPA:<stage>] nas observações: se o Evo
  // reenviar o webhook da mesma etapa, não repete o aviso.
  const ETAPAS_AVISO: Record<number, { emoji: string; label: string }> = {
    [STAGES.EM_ANALISE_AIVA]: { emoji: '🔎', label: 'Formulário do varejo pendente' },
    [STAGES.TREINAR]: { emoji: '🎓', label: 'Cadastro finalizado' },
    [STAGES.LOGIN]: { emoji: '🔑', label: 'Pronto para operar' },
    [STAGES.LOJA_FINALIZADA_E_VENDENDO]: { emoji: '🏆', label: 'Loja Finalizada e Vendendo' },
  }
  const etapaAviso = ETAPAS_AVISO[stageNum]
  if (etapaAviso) {
    try {
      const oppAviso = await getOpportunity(Number(opportunityId))
      const formsAviso = (oppAviso.formsdata ?? {}) as Record<string, string | null>
      const telAviso = normalizePhoneBR((oppAviso.mainphone ?? formsAviso['db8569f0'] ?? '').toString())
      const tituloOpp = typeof oppAviso.title === 'string' ? oppAviso.title.split('—')[0].trim() : ''

      const { data: leadAviso } = telAviso
        ? await supabaseAdmin
            .from('sdr_leads')
            .select('id, nome, cidade, observacoes')
            .eq('telefone', telAviso)
            .maybeSingle()
        : { data: null }

      const marcador = `[ALERTA_ETAPA:${stageNum}]`
      const jaAvisou = (leadAviso?.observacoes ?? '').includes(marcador)

      if (!jaAvisou) {
        const nomeLoja = leadAviso?.nome && leadAviso.nome !== 'Loja' ? leadAviso.nome : tituloOpp || 'Loja'
        const msg =
          `${etapaAviso.emoji} *${nomeLoja}* (${telAviso || 'telefone n/d'}${leadAviso?.cidade ? ` — ${leadAviso.cidade}` : ''})\n` +
          `Movida para *${etapaAviso.label}* no funil AIVA.`
        if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, msg)
        if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, msg)

        if (leadAviso?.id) {
          // 07/10/2026: NÃO limpa mais os marcadores das outras etapas — o card agora vai e volta junto com
          // o quadro da AIVA (Treinamento agendado ↔ Cadastro finalizado) e o aviso repetiria a cada volta.
          // Cada etapa avisa uma vez por loja.
          const obsLimpa = (leadAviso.observacoes ?? '').trim()
          await supabaseAdmin
            .from('sdr_leads')
            .update({ observacoes: `${marcador} ${obsLimpa}`.trim() })
            .eq('id', leadAviso.id)
        }
        console.log(`[aviso-etapa] ${etapaAviso.label} avisado p/ ${telAviso} (opp #${opportunityId})`)
      } else {
        console.log(`[aviso-etapa] ${etapaAviso.label} já avisado p/ ${telAviso} — sem repetir`)
      }
    } catch (err) {
      console.error(`[aviso-etapa] falha ao avisar etapa ${stageNum} (opp #${opportunityId}):`, err)
    }
  }

  // Stage 49 — Cadastro Recebido (manual) → dispara HSM "Complete o Cadastro".
  //
  // Fluxo: operador/Eduardo aprovou a pré-análise e move manualmente o card de
  // Pré Aprovação (54) → Cadastro Recebido (49). Isso reabre a janela WhatsApp
  // via HSM coringa 48 com o texto de loja pré-aprovada.
  //
  // 16/10/2026 (Aldo): a FASE 3 acabou. Mover pro 49 É, sozinho, o cadastro completo — não há
  // mais nada a coletar deste lado, porque quem pede o resto é a AIVA, no formulário do varejo.
  // Por isso o status aqui vira CADASTRO_RECEBIDO direto (antes voltava pra INTERESSADO, o que
  // deixava o lead indistinguível de um de Fase 1 e o entregava aos crons de retomada).
  if (stageNum === STAGES.CADASTRO_RECEBIDO) {
    try {
      const opp = await getOpportunity(Number(opportunityId))
      const forms = (opp.formsdata ?? {}) as Record<string, string | null>
      const telefone = normalizePhoneBR((opp.mainphone ?? forms['db8569f0'] ?? '').toString())

      if (!telefone) {
        console.error(`Opp #${opportunityId}: telefone não encontrado pra template Complete o Cadastro`)
        return NextResponse.json({ ok: false, erro: 'telefone_nao_encontrado' }, { status: 400 })
      }

      // Busca o lead no Supabase pra pegar nome + id + chatId + status
      // (observacoes é necessário pra anexar o marcador de Fase 3 sem apagar
      // os marcadores já existentes — o campo é append-only na prática)
      const { data: lead } = await supabaseAdmin
        .from('sdr_leads')
        .select('id, nome, evotalks_chat_id, status, observacoes')
        .eq('telefone', telefone)
        .maybeSingle()

      // Idempotência: se o lead já passou da Fase 3 (CADASTRO_RECEBIDO/EM_ANALISE_AIVA/
      // TREINAMENTO), NÃO re-dispara o HSM nem volta o status pra INTERESSADO.
      // Bug que isso resolve: Nei moveu o card no Evo Talks → CRM trigger disparou
      // stage 49 de novo → re-enviou HSM "Complete o Cadastro" duplicado pro lead
      // que já completou tudo.
      const STATUS_JA_PASSOU_FASE3 = ['CADASTRO_RECEBIDO', 'EM_ANALISE_AIVA', 'TREINAR']
      if (lead?.id && STATUS_JA_PASSOU_FASE3.includes(lead.status)) {
        console.log(`Stage 49 ignorado — lead ${telefone} já está em ${lead.status} (passou da Fase 3). Opp #${opportunityId}.`)
        return NextResponse.json({
          ok: true,
          ignorado: 'lead_ja_passou_fase_3',
          status_atual: lead.status,
        })
      }

      const nomeSocio = normalizaNome(forms['da6ddf70']) || normalizaNome(lead?.nome ?? null) || 'Lojista'

      // HSM 48 coringa, com o texto na variável {{2}} (lib/text.ts, PRE_APROVADA_MIOLO).
      // 16/10/2026 (Aldo): antes era o template 29 ("[AIVA] Loja Pré-Aprovada"), cujo corpo
      // aprovado na Meta diz "preciso de mais alguns dados rapidinho. Posso seguir?" — com o
      // fim da FASE 3 isso virou mentira, e corpo aprovado não é editável. O coringa resolve
      // sem passar por aprovação nova e deixa o texto do nosso lado.
      // {{1}} = nome do sócio  ·  {{2}} = PRE_APROVADA_MIOLO
      const templateId = Number(process.env.AIVA_REATIVACAO_TEMPLATE_ID ?? 0)
      if (!templateId) {
        console.warn(`AIVA_REATIVACAO_TEMPLATE_ID não configurado — aviso de loja pré-aprovada não enviado (opp #${opportunityId})`)
        return NextResponse.json({
          ok: false,
          erro: 'template_coringa_nao_configurado',
        })
      }

      // O coringa carrega a mensagem inteira: nada de texto livre em seguida, que diria
      // a mesma coisa duas vezes na mesma janela.
      const env49 = await enviarCoringa(telefone, { nome: nomeSocio, loja: lojaDe(lead?.nome, lead?.observacoes), coringaId: templateId, miolo: PRE_APROVADA_MIOLO, conteudoAntigo: `Oi ${nomeSocio}, tudo bem?\n${PRE_APROVADA_MIOLO}`, util: PRE_APROVADA_UTIL })
      const tplResult49 = env49.resultado
      const chatId49 = tplResult49.chatId ?? (lead?.evotalks_chat_id ? Number(lead.evotalks_chat_id) : undefined)

      // Muda status do lead pra INTERESSADO (se o lead existir no Supabase)
      if (lead?.id) {
        // Sem MARCADOR_FASE3: ele existia só pra distinguir "INTERESSADO de Fase 1" de
        // "INTERESSADO já aprovado". Com o status indo direto pra CADASTRO_RECEBIDO não há
        // mais ambiguidade, e o sync-from-evo limpa o marcador de quem ficou com ele gravado.

        await supabaseAdmin
          .from('sdr_leads')
          .update({
            status: 'CADASTRO_RECEBIDO',
            data_ultimo_contato: new Date().toISOString(),
            // Operador moveu o card = atendimento feito → limpa a flag de
            // "aguardando humano" (senão o lead fica eterno na fila do Nei)
            acionar_humano: false,
          })
          .eq('id', lead.id)

        await supabaseAdmin.from('sdr_mensagens').insert([
          {
            lead_id: lead.id,
            direcao: 'out',
            conteudo: env49.conteudo,
            template_hsm: 'aiva_loja_pre_aprovada',
          },
        ])

        // Caminho 2: se janela 24h fechada, marca flag pra reforço futuro
        const janelaAberta = await janela24hAberta(lead.id)
        if (!janelaAberta) {
          await marcarAvisoPendente(lead.id, 'AVISO_49_PENDENTE')
        }
      }

      // ─── PRÉ-CADASTRO ANTECIPADO (pedido do Aldo 02/09) ─────────────────────
      // O CNPJ da matriz já foi coletado e validado na Fase 1 — não precisa
      // esperar os 5 dados da Fase 3 pra liberar o pré-cadastro. Registra AGORA
      // no painel /registros (status 'informada') e o alerta abaixo leva o link.
      // Os CNPJs adicionais continuam entrando na conclusão do cadastro (fluxo
      // existente; o upsert de lá é idempotente e não mexe nesta linha).
      let cnpjMatriz49: string | null = null
      try {
        const obsCnpj = (lead?.observacoes ?? '').match(/cnpj_matriz=([^|\]\n]+)/)?.[1] ?? ''
        cnpjMatriz49 = extrairCnpjs(String(forms['dd2ab580'] ?? ''))[0] ?? extrairCnpjs(obsCnpj)[0] ?? null
        if (cnpjMatriz49 && lead?.id) {
          await supabaseAdmin.from('sdr_registros_cnpj').upsert(
            [{ lead_id: lead.id, loja: lead.nome, telefone, cnpj: cnpjMatriz49, tipo: 'matriz', status: 'informada' }],
            { onConflict: 'lead_id,cnpj', ignoreDuplicates: true },
          )
          console.log(`[PRE_CADASTRO_49] ${telefone}: matriz ${cnpjMatriz49} liberada pro pré-cadastro (antecipado)`)
        }
      } catch (err) {
        console.error(`[PRE_CADASTRO_49] Falha ao registrar CNPJ matriz de ${telefone}:`, err)
      }

      // 17/09/2026: o card pode ter chegado aqui PELO clique do Nei no /registros
      // (POST /api/registros avança pra 49 quando ele marca o CNPJ como enviado).
      // Nesse caso o alerta não pode mandar ele "lançar agora" o que ele acabou
      // de lançar — a mensagem muda de tom.
      let jaLancado = false
      try {
        if (cnpjMatriz49 && lead?.id) {
          const { data: reg } = await supabaseAdmin
            .from('sdr_registros_cnpj')
            .select('enviado')
            .eq('lead_id', lead.id)
            .eq('cnpj', cnpjMatriz49)
            .maybeSingle()
          jaLancado = reg?.enviado === true
        }
      } catch { /* alerta é secundário: na dúvida, manda o texto padrão */ }

      // Alerta Aldo + Nei de que a oportunidade foi aprovada internamente e
      // o cadastro já está completo — nada a coletar (a Fase 3 acabou em 16/10/2026).
      try {
        const msg =
          `🟢 *${lead?.nome ?? nomeSocio}* (${telefone}) movido pra Cadastro Recebido.\n` +
          `HSM de loja pré-aprovada disparado — cadastro completo, nada a coletar: quem pede o resto é a AIVA, no formulário do varejo.` +
          (jaLancado
            ? `\n\n📝 Pré-cadastro do CNPJ ${cnpjMatriz49} já foi lançado por você no painel — foi ele que trouxe o card pra cá. Nada a fazer.`
            : cnpjMatriz49
            ? `\n\n📝 *Pré-cadastro já LIBERADO (antecipado):* CNPJ matriz ${cnpjMatriz49} está no painel com o form preenchido — pode lançar agora:\nhttps://sdr-aiva.vercel.app/registros`
            : `\n\n⚠️ CNPJ matriz não encontrado nos dados — o pré-cadastro vai ser liberado na conclusão do cadastro, como antes.`)
        if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, msg)
        if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, msg)
      } catch (err) {
        console.error('Falha ao alertar humanos sobre stage 49:', err)
      }

      console.log(`Template Complete o Cadastro enviado: opp #${opportunityId} → ${telefone}, status → INTERESSADO`)
      return NextResponse.json({
        ok: true,
        template_enviado: true,
        status_atualizado: 'INTERESSADO',
      })
    } catch (err) {
      console.error('Erro ao disparar template Complete o Cadastro:', err)
      return NextResponse.json({ ok: false, erro: 'template_error' }, { status: 500 })
    }
  }

  // Stage 54 — Pré Aprovação → envia dados pra planilha AIVA APROVAÇÃO
  //
  // Usado quando o time preenche manualmente os dados no CRM a partir de um
  // lead INTERESSADO e move pra Pré Aprovação (fluxo manual, sem passar pelo chat).
  //
  // ATENÇÃO: o trigger desse webhook no Evo Talks foi DESABILITADO pelo Gustavo,
  // então este handler está dormente — só roda se o trigger for reativado.
  // O envio principal pra planilha (quando a VictorIA qualifica via chat) é
  // feito DIRETAMENTE no /api/sdr/webhook. Se reativar o trigger aqui, REMOVA
  // a chamada direta de lá pra evitar duplicação na planilha.
  if (stageNum === STAGES.PRE_APROVACAO) {
    try {
      const opp = await getOpportunity(Number(opportunityId))
      const forms = (opp.formsdata ?? {}) as Record<string, string | null>
      const telefone = normalizePhoneBR((opp.mainphone ?? forms['db8569f0'] ?? '').toString())

      // 19/10/2026 (Aldo): o envio pra planilha "AIVA APROVAÇÃO" saiu daqui — o pré-cadastro vai
      // direto pro formulário da AIVA pelo /registros. `opp`/`forms` ficam: é deles que sai o
      // telefone usado logo abaixo.

      // Registra no histórico do lead (se existir)
      if (telefone) {
        const { data: lead } = await supabaseAdmin
          .from('sdr_leads')
          .select('id')
          .eq('telefone', telefone)
          .maybeSingle()

        if (lead?.id) {
          await supabaseAdmin.from('sdr_mensagens').insert({
            lead_id: lead.id,
            direcao: 'out',
            conteudo: `[Dados enviados pra planilha AIVA APROVAÇÃO via Pré Aprovação manual — opp #${opportunityId}]`,
          })
        }
      }

      console.log(`Google Sheets: dados enviados via Pré Aprovação manual — opp #${opportunityId}`)
      return NextResponse.json({ ok: true, google_sheets: true, opportunity_id: opportunityId })
    } catch (err) {
      console.error('Erro ao enviar dados pra Google Sheets (stage 54):', err)
      return NextResponse.json({ ok: false, erro: 'google_sheets_error' }, { status: 500 })
    }
  }

  // Stage 50 — Em Análise CAF → dispara template de aprovação AIVA
  if (stageNum === STAGES.EM_ANALISE_AIVA) {
    try {
      const opp = await getOpportunity(Number(opportunityId))
      const forms = (opp.formsdata ?? {}) as Record<string, string | null>

      // Nome do contato (preferimos nome do sócio; fallback para título da opp)
      const nomeRaw =
        forms['da6ddf70'] ||
        (typeof opp.title === 'string' ? opp.title.split('—')[0].trim() : '') ||
        ''
      const nomeContato = normalizaNome(nomeRaw)

      // Telefone da oportunidade
      const telefone = normalizePhoneBR((opp.mainphone ?? forms['db8569f0'] ?? '').toString())
      if (!telefone) {
        console.error(`Opp #${opportunityId}: telefone não encontrado para envio de template`)
        return NextResponse.json({ ok: false, erro: 'telefone_nao_encontrado' }, { status: 400 })
      }

      const templateId = Number(process.env.AIVA_APROVACAO_TEMPLATE_ID ?? 0)
      if (!templateId) {
        console.warn(
          `AIVA_APROVACAO_TEMPLATE_ID não configurado — template de aprovação não enviado (opp #${opportunityId})`
        )
        return NextResponse.json({
          ok: false,
          erro: 'template_aprovacao_nao_configurado',
          aviso: 'Aguardando Gustavo criar o template HSM de aprovação AIVA',
        })
      }

      // Busca o lead ANTES do template pra ter o chatId disponível pros textos seguintes
      const { data: lead } = await supabaseAdmin
        .from('sdr_leads')
        .select('id, nome, evotalks_chat_id, observacoes')
        .eq('telefone', telefone)
        .maybeSingle()

      // Reentrada na etapa (o card voltou da Biometria pendente, ou foi reposicionado): o link do cadastro
      // já foi — só o status (07/10/2026).
      if (lead?.id && await jaRecebeuTemplate(lead.id, 'aiva_link_cadastro')) {
        await supabaseAdmin.from('sdr_leads').update({ status: 'EM_ANALISE_AIVA' }).eq('id', lead.id)
        return NextResponse.json({ ok: true, ignorado: 'link_cadastro_ja_enviado', status_atualizado: 'EM_ANALISE_AIVA', telefone })
      }

      // (TRAVA DE QSA removida em 2026-08-24 — o Nei resolveu com a AIVA.
      // Este bloco LIA o marcador [TRAVA_QSA] e fazia return ANTES do HSM de
      // aprovação: o lead ficava em Em Análise sem nunca receber o link do CAF.
      // Sem trava, todo mundo segue direto pro fluxo normal abaixo.)

      // Dispara HSM de aprovação. Template 15 "(CAMPANHA) Link de Cadastro" tem
      // 1 variável {{1}} que carrega todo o conteúdo do meio (incluindo o link).
      // Corpo do template:
      //   Bem vindo{{1}}
      //   Assim que finalizar, retorne aqui.
      const tplResult = (await enviarUtilidadeOu(telefone, { nome: nomeContato || 'lojista', loja: lojaDe(lead?.nome, lead?.observacoes), util: linkCadastro(LINK_CADASTRO_AIVA) }, () => sendTemplate(telefone, templateId, [APROVACAO_TEMPLATE_VAR]))).resultado

      // Texto livre reforçando o preenchimento completo do cadastro CAF —
      // incluindo a biometria facial obrigatória ao final.
      // Entrega no WhatsApp só quando a janela 24h está aberta (lead respondeu
      // nas últimas 24h). Se janela fechada, marcamos flag pra reforço quando
      // o lead responder (Caminho 2 — reforço via webhook).
      const avisoCadastroMsg = buildAvisoCadastroMsg(nomeContato)
      const chatIdParaTextos = tplResult.chatId ?? (lead?.evotalks_chat_id ? Number(lead.evotalks_chat_id) : undefined)
      await sendTextsAfterTemplate(telefone, [avisoCadastroMsg], chatIdParaTextos)

      // Caminho 2: se janela 24h fechada, marca flag pra reforço futuro
      if (lead?.id) {
        const janelaAberta = await janela24hAberta(lead.id)
        if (!janelaAberta) {
          await marcarAvisoPendente(lead.id, 'AVISO_50_PENDENTE')
        }
      }

      if (lead?.id) {
        await supabaseAdmin.from('sdr_mensagens').insert([
          {
            lead_id: lead.id,
            direcao: 'out',
            conteudo: `[Template (CAMPANHA) Link de Cadastro enviado — ${nomeContato ?? 'Lojista'}]`,
            template_hsm: 'aiva_link_cadastro',
          },
          {
            lead_id: lead.id,
            direcao: 'out',
            conteudo: avisoCadastroMsg,
          },
        ])

        // Muda status para EM_ANALISE_AIVA — VictorIA passa a responder nessa fase
        // e o cron cobranca-formulario (D+1/3/7/14, pela etapa real do portal) cobra
        // o formulário do varejo enquanto o portal seguir em dados_varejo.
        await supabaseAdmin
          .from('sdr_leads')
          .update({
            status: 'EM_ANALISE_AIVA',
            data_ultimo_contato: new Date().toISOString(),
            acionar_humano: false, // card avançou = humano já atendeu
          })
          .eq('id', lead.id)

        console.log(`Lead ${telefone}: status atualizado → EM_ANALISE_AIVA (stage 50 EM_ANALISE)`)
      }

      // 19/10/2026 (Aldo): o complemento da planilha "AIVA APROVAÇÃO" saiu daqui também.
      // `google_sheets` sumiu da resposta junto — quem chama esta rota é o Evo e o painel, e
      // anunciar um envio que não acontece mais é pior do que não anunciar nada.

      console.log(`Template link cadastro + aviso matriz enviados: opp #${opportunityId} → ${telefone}`)
      return NextResponse.json({ ok: true, template_enviado: true, aviso_matriz_enviado: true, status_atualizado: 'EM_ANALISE_AIVA', telefone })
    } catch (err) {
      console.error('Erro ao enviar template de aprovação:', err)
      return NextResponse.json({ ok: false, erro: 'template_error' }, { status: 500 })
    }
  }

  // Stage 70 — Treinar → dispara template [AIVA] TREINAMENTO (id 25) + envia
  // links de reunião online, materiais e formulário de cadastro dos funcionários.
  //
  // Fluxo: Nei move o card de EM_ANALISE_AIVA → Treinar após a loja ser aprovada
  // pela AIVA. O template HSM reabre a janela WhatsApp e os textos seguintes
  // entregam os 3 links necessários pro lojista dar início ao treinamento.
  if (stageNum === STAGES.TREINAR) {
    try {
      const opp = await getOpportunity(Number(opportunityId))
      const forms = (opp.formsdata ?? {}) as Record<string, string | null>
      const telefone = normalizePhoneBR((opp.mainphone ?? forms['db8569f0'] ?? '').toString())

      if (!telefone) {
        console.error(`Opp #${opportunityId}: telefone não encontrado para template Treinamento`)
        return NextResponse.json({ ok: false, erro: 'telefone_nao_encontrado' }, { status: 400 })
      }

      // Busca lead no Supabase
      const { data: lead } = await supabaseAdmin
        .from('sdr_leads')
        .select('id, nome, observacoes, status')
        .eq('telefone', telefone)
        .maybeSingle()

      // Loja que JÁ VENDE não recebe "liberada para o treinamento" nem volta pra TREINAR (Aldo 20/10/2026):
      // o card chegou aqui por reposicionamento (ex.: voltou de 50 pra 51) ou por um 2º card do mesmo
      // telefone (filial). Caso real: Fone Express, 13/10.
      if (lead?.status === 'LOJA_FINALIZADA_E_VENDENDO') {
        return NextResponse.json({ ok: true, ignorado: 'loja_ja_vende', status_mantido: lead.status, telefone })
      }

      const nomeContato = normalizaNome(forms['da6ddf70']) || normalizaNome(lead?.nome ?? null) || 'Lojista'
      // Biometria aprovada e a AIVA ainda não criou a loja (vem pra 70 desde 06/10/2026): não existe senha
      // nem formulário de vendedor ainda — o espelho grava este marcador ANTES de mover o card.
      const semLoja = (lead?.observacoes ?? '').includes('[ONB_ETAPA:aguardando_aiva')

      // Reentrada (Treinamento agendado → Cadastro finalizado 4h depois da turma, ou reposicionamento):
      // o treinamento já foi mandado — só o status (07/10/2026).
      if (lead?.id && await jaRecebeuTemplate(lead.id, 'aiva_treinamento_completo')) {
        await supabaseAdmin.from('sdr_leads').update({ status: 'TREINAR' }).eq('id', lead.id)
        return NextResponse.json({ ok: true, ignorado: 'treinamento_ja_enviado', status_atualizado: 'TREINAR', telefone })
      }

      // Template HSM 69 — [AIVA] Treinamento Completo (UTILITY, aprovado).
      // Substitui o antigo fluxo "template 28 + 3 textos livres": os links
      // (reunião, materiais e cadastro) agora vão DENTRO do HSM, então entregam
      // mesmo com a janela de 24h FECHADA (lead frio). Não dependemos mais de
      // texto livre nem de reforço na resposta pra entregar os links.
      //
      // O template tem 5 variáveis de corpo ({{1}}..{{5}}):
      //   {{1}} = Nome do Cliente (dinâmico)
      //   {{2}}..{{5}} = texto fixo (treinamento, reunião, materiais, cadastro)
      // Enviar menos que 5 causa #131008 (Meta: "parameter is missing text value").
      const TREINAMENTO_TEMPLATE_ID = 69
      // Dias e links vêm da agenda oficial do portal AIVA (lib/turmas-treinamento) —
      // desde 16/09/2026 nada de "segundas e quintas" nem link fixo no código.
      const { turmas } = await proximasTurmas(3)
      const linkTurmas = turmas.length
        ? `🔗 Reunião ao vivo (1h, horário de Brasília) — próximas turmas: ${turmas.map((t) => `${rotulo(t)} ${t.link}`).join(' | ')}`
        : '🔗 Reunião ao vivo: me responde aqui que eu te passo a data e o link da próxima turma.'
      await enviarUtilidadeOu(telefone, { nome: nomeContato, loja: lojaDe(lead?.nome, lead?.observacoes), util: treinamentoLiberado(turmas.map((t) => `${rotulo(t)} ${t.link}`), 'https://drive.google.com/drive/folders/1t0WpRYg7b5TIb7Hbbkjg9oyMI1bGXe-w', semLoja, 'https://forms.gle/izjwzRDXzYWDvtEt6') }, () => sendTemplate(telefone, TREINAMENTO_TEMPLATE_ID, [
        nomeContato,
        turmas.length
          ? `🎓 Treinamento: temos turmas ao vivo às ${resumoDias(turmas)} (1h cada; horários e links na próxima linha) — participa da próxima! O vídeo Curso_Treinamento na pasta de materiais adianta o aprendizado.`
          : '🎓 Treinamento: temos turmas ao vivo durante a semana — participa da próxima! O vídeo Curso_Treinamento na pasta de materiais adianta o aprendizado.',
        linkTurmas,
        '📚 Materiais (documentos e vídeos): https://drive.google.com/drive/folders/1t0WpRYg7b5TIb7Hbbkjg9oyMI1bGXe-w',
        semLoja
          ? '🔑 Acessos: seu cadastro e a biometria estão aprovados — assim que a AIVA concluir a criação da sua loja, o SEU login (sócio) chega automático no WhatsApp pelo +55 21 4020-2024. Os logins dos vendedores você pede depois disso.'
          : '🔑 Acessos: o SEU login (sócio) chega automático no WhatsApp pelo número +55 21 4020-2024 depois do treinamento. Logins dos vendedores: você cria no site do Flexfone, aba Colaboradores (usuário de gerente ou financeiro); se não achar a aba, pede neste formulário da AIVA: https://forms.gle/izjwzRDXzYWDvtEt6',
      ]))

      // Atualiza status no Supabase e registra histórico
      if (lead?.id) {
        await supabaseAdmin
          .from('sdr_leads')
          .update({
            status: 'TREINAR',
            data_ultimo_contato: new Date().toISOString(),
            acionar_humano: false, // card avançou = humano já atendeu
          })
          .eq('id', lead.id)

        await supabaseAdmin.from('sdr_mensagens').insert({
          lead_id: lead.id,
          direcao: 'out',
          conteudo: `[Template [AIVA] Treinamento Completo enviado — ${nomeContato}]`,
          template_hsm: 'aiva_treinamento_completo',
        })

        // Kit pós-fechamento (curadoria 2026-07-27): resumo comercial (taxa 12%,
        // regra dos 15%, repasse D+2, zero inadimplência) + próximos passos.
        // Texto livre → só entrega com a janela 24h aberta; se fechada, marca
        // flag e o webhook reenvia quando o lead responder (Caminho 2).
        try {
          const kitMsg = buildKitPosFechamentoMsg(nomeContato, turmas, semLoja ? 'sem_loja' : (lead?.observacoes ?? '').includes('[SENHA_PENDENTE_DESDE:'))
          const janelaAberta = await janela24hAberta(lead.id)
          if (janelaAberta) {
            await sendText(telefone, kitMsg)
            await supabaseAdmin.from('sdr_mensagens').insert({
              lead_id: lead.id,
              direcao: 'out',
              conteudo: kitMsg,
            })
            console.log(`Lead ${lead.id}: kit pós-fechamento enviado (janela aberta)`)
          } else {
            await marcarAvisoPendente(lead.id, 'AVISO_70KIT_PENDENTE')
          }
        } catch (err) {
          console.error(`Lead ${lead.id}: falha ao enviar kit pós-fechamento:`, err)
        }
      }

      // (O aviso 🎓 pro Aldo/Nei já saiu no bloco ETAPAS_AVISO, no topo do handler
      // — antes de qualquer validação que pudesse abortar. Não repetir aqui.)

      console.log(`Template Treinamento + links enviados: opp #${opportunityId} → ${telefone}, status → TREINAMENTO`)
      return NextResponse.json({
        ok: true,
        template_enviado: true,
        links_enviados: true,
        status_atualizado: 'TREINAR',
        telefone,
      })
    } catch (err) {
      console.error('Erro ao disparar template Treinamento:', err)
      return NextResponse.json({ ok: false, erro: 'template_error' }, { status: 500 })
    }
  }

  // Stage 51 — Loja Finalizada e Vendendo → inicia o RELÓGIO da Consultoria de Vendas.
  // NÃO conversa agora: a loja acabou de ativar e ainda não vendeu. Só registra a
  // data de entrada; o cron /api/sdr/consultoria-vendas dispara a 1ª abordagem em
  // D+7 e depois a cada 15 dias (4 toques no total). Marca [CONSULTORIA_INICIO] e
  // [CONSULTORIA_COUNT:0] em observacoes (idempotente — não reinicia se já existe).
  if (stageNum === STAGES.LOJA_FINALIZADA_E_VENDENDO) {
    try {
      const opp = await getOpportunity(Number(opportunityId))
      const forms = (opp.formsdata ?? {}) as Record<string, string | null>
      const telefone = normalizePhoneBR((opp.mainphone ?? forms['db8569f0'] ?? '').toString())

      if (!telefone) {
        return NextResponse.json({ ok: false, erro: 'telefone_nao_encontrado' }, { status: 400 })
      }

      const { data: lead } = await supabaseAdmin
        .from('sdr_leads')
        .select('id, observacoes')
        .eq('telefone', telefone)
        .maybeSingle()

      if (lead?.id) {
        const obsAtual = lead.observacoes ?? ''
        const jaIniciou = /\[CONSULTORIA_INICIO:/.test(obsAtual)
        const novaObs = jaIniciou
          ? obsAtual
          : `${obsAtual.trim()} [CONSULTORIA_INICIO:${new Date().toISOString()}] [CONSULTORIA_COUNT:0]`.trim()
        await supabaseAdmin
          .from('sdr_leads')
          .update({ status: 'LOJA_FINALIZADA_E_VENDENDO', observacoes: novaObs, acionar_humano: false })
          .eq('id', lead.id)
        console.log(`Stage 51: relógio da consultoria ${jaIniciou ? 'já existia' : 'iniciado'} p/ ${telefone} (opp #${opportunityId})`)
      }

      // Conta-espelho no funil Contas fechadas MRR (pedido do Aldo 26/08/2026).
      // Toda loja que chega em Loja Finalizada e Vendendo ganha uma conta no
      // funil 11. Dupla proteção contra duplicata: marcador [MRR_OPP:id] no
      // lead e varredura por telefone dentro do criarContaMrr. Fail-soft — a
      // conta MRR nunca pode derrubar o registro da consultoria acima.
      let contaMrr: number | null = null
      try {
        const jaTemMarcador = /\[MRR_OPP:\d+\]/.test(lead?.observacoes ?? '')
        if (!jaTemMarcador) {
          const cnpj =
            (lead?.observacoes ?? '').match(/cnpj_matriz=([\d.\/-]{14,18})/)?.[1]?.replace(/\D/g, '') ??
            (lead?.observacoes ?? '').match(/CNPJ_RECEITA:cnpj=(\d{14})/)?.[1] ??
            (forms['dd2ab580'] ?? '').replace(/\D/g, '') ??
            null
          const r = await criarContaMrr({
            titulo: (opp.title ?? '').toString() || telefone,
            telefone,
            cnpj: cnpj && cnpj.length === 14 ? cnpj : null,
            origemOppId: Number(opportunityId),
          })
          if (r) {
            contaMrr = r.id
            if (lead?.id) {
              const { data: leadFresco } = await supabaseAdmin
                .from('sdr_leads').select('observacoes').eq('id', lead.id).maybeSingle()
              await supabaseAdmin
                .from('sdr_leads')
                .update({ observacoes: `${(leadFresco?.observacoes ?? '').trim()} [MRR_OPP:${r.id}]`.trim() })
                .eq('id', lead.id)
            }
            console.log(`Stage 51: conta MRR ${r.jaExistia ? 'já existia' : 'criada'} — #${r.id} (opp origem #${opportunityId})`)
          }
        }
      } catch (err) {
        console.error(`Stage 51: falha ao criar conta MRR pra opp #${opportunityId} (segue sem):`, err)
      }

      return NextResponse.json({ ok: true, consultoria: 'relogio_registrado', telefone, conta_mrr: contaMrr })
    } catch (err) {
      console.error('Erro ao registrar consultoria (stage 51):', err)
      return NextResponse.json({ ok: false, erro: 'consultoria_error' }, { status: 500 })
    }
  }

  // Etapa 71 (Login): o Evo dispara o webhook (19 eventos em 14 dias, 08/09)
  // mas caía no "sem ação configurada" — o painel só virava LOGIN no sync
  // diário. Agora espelha na hora. Sem template: o login chega pela AIVA.
  // 71 Pronto para operar e 97 Biometria aprovada: status + aviso ao lojista, uma vez por loja (07/10/2026)
  if (stageNum === STAGES.LOGIN || stageNum === STAGES.BIOMETRIA_APROVADA || stageNum === STAGES.PRIMEIRO_ACESSO) {
    try {
      return await avisarEtapa(String(opportunityId), stageNum)
    } catch (err) {
      console.error(`Erro no aviso da etapa ${stageNum}:`, err)
      return NextResponse.json({ ok: false, erro: 'aviso_etapa_error' }, { status: 500 })
    }
  }

  // ESPELHO GENÉRICO (08/09/2026 — Aldo: "sincronização em tempo real"). O Evo
  // agora notifica TODAS as etapas do funil 15 (automações 97–101 + elemento
  // extra na 88). Qualquer etapa mapeada que não tenha handler próprio acima
  // vira status no painel na hora, com as MESMAS exceções do sync-from-evo.
  const statusEspelho = STAGE_TO_STATUS[stageNum]
  if (statusEspelho) {
    try {
      const opp = await getOpportunity(Number(opportunityId))
      const forms = (opp.formsdata ?? {}) as Record<string, string | null>
      const telefone = normalizePhoneBR((opp.mainphone ?? forms['db8569f0'] ?? '').toString())
      if (!telefone) return NextResponse.json({ ok: false, erro: 'telefone_nao_encontrado' }, { status: 400 })
      const { data: lead } = await supabaseAdmin
        .from('sdr_leads').select('id, status, observacoes').eq('telefone', telefone).maybeSingle()
      if (!lead?.id) return NextResponse.json({ ok: true, espelho: statusEspelho, ignorado: 'lead_nao_encontrado', telefone })

      const novo = statusFromOpp(opp as { fkStage?: number; formsdata?: Record<string, string | null> | null }) ?? statusEspelho
      const obs = lead.observacoes ?? ''
      let motivoSkip: string | null = null
      if (lead.status === novo) motivoSkip = 'ja_estava'
      else if (lead.status === 'DESCARTADO' && obs.includes('[DESCARTADO_MANUAL')) motivoSkip = 'descarte_manual'
      else if (lead.status === 'OPT_OUT' || lead.status === 'NAO_QUALIFICADO') motivoSkip = 'terminal'
      else if (lead.status === 'AGUARDANDO' && novo === 'INTERESSADO') motivoSkip = 'sub_estado_aguardando'
      else if (lead.status === 'DESCARTADO' && novo === 'SEM_RESPOSTA') motivoSkip = 'sub_estado_descartado'
      if (motivoSkip) return NextResponse.json({ ok: true, espelho: novo, ignorado: motivoSkip, telefone })

      const patch: Record<string, unknown> = { status: novo }
      if (['BOT_DETECTADO', 'DESCARTADO', 'OPT_OUT', 'NAO_QUALIFICADO'].includes(novo)) patch.acionar_humano = false
      await supabaseAdmin.from('sdr_leads').update(patch).eq('id', lead.id)
      console.log(`Espelho stage ${stageNum}: ${telefone} ${lead.status} → ${novo} (opp #${opportunityId})`)
      return NextResponse.json({ ok: true, espelho: novo, de: lead.status, telefone })
    } catch (err) {
      console.error(`Erro no espelho genérico (stage ${stageNum}):`, err)
      return NextResponse.json({ ok: false, erro: 'espelho_error' }, { status: 500 })
    }
  }

  return NextResponse.json({ ok: true, ignorado: `stage ${destStageId} sem ação configurada` })
}
