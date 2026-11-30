import { NextRequest, NextResponse } from 'next/server'
import { blocoPromptCampanha } from '@/lib/campanha-ativacao-calc'
import { ABERTOS, lerTicketsDoLead, ehMotivoTicket, lerMotivoRepasse, lerMotivoFilial, abrirTicketRepasse, abrirTicketFilial, mensagemRepasse, mensagemFilial, gravarTicketNoLead, fmtCnpj, blocoPromptTickets } from '@/lib/tickets-aiva'
import { emailDoMotivo, ehMotivoPainel, abrirTicketPainel, mensagemLojista, type ResultadoTicket } from '@/lib/painel-financeiro'
import { ehDesistencia, marcadoresDesistencia, statusDeVolta, obsDaVolta, retornoDeDescartado, obsReabertoAuto } from '@/lib/desistencia'
import {
  getLeadByTelefone,
  getLeadByChatId,
  updateLeadStatus,
  saveMensagem,
  getMensagens,
  acquireWebhookLock,
  releaseWebhookLock,
  mensagemMidExiste,
  supabaseAdmin,
  type Lead,
  type LeadStatus,
  type Mensagem,
} from '@/lib/supabase'
import {
  sendText, alertHuman, downloadAudio,
  createOpportunity, changeOpportunityStage, changeStageSeAvanco, addOpportunityNote, addOpportunityTags, transferirParaFunil19, STAGES, TAG_IDS,
  PIPELINE_SINGLO, SINGLO_STAGES,
  updateOpportunityForms, updateOpportunityTitle, linkChatToOpportunity,
  getOpportunity, getChatMessages, getPipeOpportunities, PIPELINE_FUNIL19, STAGE_TO_STATUS,
  statusFromOpp,
  MARCADOR_FASE3,
} from '@/lib/evotalks'
import type { DadosColetados } from '@/lib/claude'
import { processarMensagem, transcreverAudio, resumirProblemaChamado, FALLBACK_MENSAGEM_OVERLOADED } from '@/lib/claude'
import { registrarAvisos } from '@/lib/avisos-painel'
import { bloqueioDoLead, blocoPromptBloqueio } from '@/lib/limite-originacao'
import { blocoPromptRegua, normalizarMotivo, marcaMotivo } from '@/lib/regua-alerta-calc'
import { normalizaNome, buildAvisoCadastroMsg, buildAvisoTreinamentoMsgs, buildAvisoColetandoComplementoMsg, buildKitPosFechamentoMsg, formatarDadosLead } from '@/lib/text'
import { proximasTurmas } from '@/lib/turmas-treinamento'
import { classificarFalha, exigeAcaoHumana, textoAlertaConta, chaveAviso, JANELA_AVISO_MS } from '@/lib/saude-contas-calc'
import { RE_PEDIDO_EXCLUSAO, MARCADOR_DADOS_APAGADOS, apagarDadosLead, resumoExclusao } from '@/lib/lgpd'
import { consultarCNPJ, consultarCNPJDetalhado, cnpjInfoMarker, cnpjDvValido } from '@/lib/cnpj'
import { registrarAtendimento, registrarSenhaColab, registrarChamado, registrarRepasse } from '@/lib/manual-docs'
import { solicitarPainelRepasses, ehGmail, linkRepassesPreenchido } from '@/lib/repasses-form'
import { capturarColaborador } from '@/lib/colab-rede-seguranca'
import { extrairCnpjs } from '@/lib/pre-cadastro-form'
import { parseColaboradores, enviarColaboradorAoForm, linkColaboradorPreenchido, type Colaborador } from '@/lib/colaborador-form'
import { isAdmin, isCommand, handleCommand, respondToAdmin, conversarComAdmin } from '@/lib/admin-commands'
import { consumirBriefingFollowup } from '@/lib/pipeline-briefing'
import { ehSoReconhecimento } from '@/lib/reconhecimento'
import { reenviarSenhaApi, telefonePorRetailer, listarOnboardingsApi, type OnboardingApi } from '@/lib/portal-aiva'
import {
  STATUS_ABRE_FLUXO, FLUXO_LOJA_NOVA, ridDaRaiz, classificar, deveInstruirAtalho, planoAlertaCnpjNovo, elegibilidade, marcadorLojaNova, blocoPromptLojaNova,
  ehMotivoLojaNova, cnpjsDasObs, comMarcadorLojaNova, semMarcadorLojaNova, cnpjsParaConferir, marcadorPedido, avaliarPedidoLojaNova,
  resumoElegibilidade, avisoLojaNovaFila, instrucaoAtalhoLojaNova, lerMarcadorLojaNova, type Elegibilidade,
  reconferiveisDoLead, conferenciaParaFilial, ridDaLojaPrincipal, colunaLojaNovaAusente, avisoEscaladaLojaNova,
} from '@/lib/loja-nova-calc'
import { COLUNAS_FILIAL_AIVA, montarLinhaFilial, enderecoDaReceita, marcadorFilial } from '@/lib/filiais-aiva'
import { registrarFilialAiva } from '@/lib/manual-docs'
import { manterAntesDoInteresse, STATUS_ANTES_DO_INTERESSE, ehRespostaAutomatica } from '@/lib/resposta-automatica'
import { detectarLaco, obsComLaco, ehSaidaRepetida, STATUS_VIRA_BOT, JANELA_MIN, type MsgJanela } from '@/lib/laco-bot-calc'
import { TESTE_ABERTURA_ATIVO, varianteAbertura, ehPrimeiraResposta } from '@/lib/teste-abertura'
import { desempenhoDoLead } from '@/lib/desempenho-loja'
import { blocoPrompt as blocoPromptDesempenho, blocoPromptSemNumeros, numerosCongelados, diaBrtDe } from '@/lib/desempenho-loja-calc'

// Status que bloqueiam processamento (silenciosamente — sem alerta).
// Lead chegou no fim do funil (terminal positivo OU descartado/bot/opt-out/odres/ume).
const STATUS_IGNORAR: LeadStatus[] = ['OPT_OUT', 'NAO_QUALIFICADO', 'DESCARTADO', 'BOT_DETECTADO', 'ODRES', 'UME']

// Mensagem oficial da Odres — enviada VERBATIM quando o lojista informa que já
// trabalha com a Odres (novo_status = ODRES). Texto fixo (não parafrasear).
// [REVOGADO 10/09/2026] versão de 27/08 prometia o Flexfone (plataforma única,
// consulta combinada) e a migração das lojas Odres "aos poucos" — NÃO restaurar.
// 17/09/2026 (Aldo): a Odres VOLTOU pros NOSSOS clientes (regra 17/09 em
// prompts/aiva.ts) — mas este texto NÃO muda. Ele é pro cliente da BASE da Odres,
// que é da venda direta DELES e continua barrado: "nós somos distribuidores deles
// e trazemos clientes novos". O texto NÃO cita Flexfone, consulta
// combinada nem "quando chegar a vez da sua loja": a loja segue na Odres como
// está; qualquer novidade vem do time da Odres. (Texto anterior, 27/08, prometia
// a plataforma única — não usar mais.)
// Telefones que JÁ estão no funil 19 (Odres/UME barrado). O sync APAGA o lead
// quando o card vai pro 19 (decisão 29/05), então quando o lojista escreve de novo o
// telefone é 'desconhecido' e nascia lead + opp NOVOS no funil 15: a VictorIA
// recomeçava do zero, pedia nome e CNPJ, barrava de novo, o sync apagava de novo.
// Diniz Imports (21/09/2026) passou por isso 3 vezes (#7981, #11230, #21077) e na
// quarta ouviu 'qual seu nome?' depois de pedir um humano. Cache de 10 min: são
// ~500 cards e isso roda só pra telefone desconhecido.
let cacheFunil19: { em: number; tels: Map<string, string> } | null = null
async function noFunil19(tel: string): Promise<string | null> {
  if (!cacheFunil19 || Date.now() - cacheFunil19.em > 10 * 60_000) {
    const tels = new Map<string, string>()
    for (const o of await getPipeOpportunities(PIPELINE_FUNIL19)) {
      const d = String(o.mainphone ?? '').replace(/\D/g, '')
      if (d.length >= 10) tels.set(d.slice(-10), `#${o.id} ${o.title ?? ''}`.trim())
    }
    cacheFunil19 = { em: Date.now(), tels }
  }
  return cacheFunil19.tels.get(tel.replace(/\D/g, '').slice(-10)) ?? null
}

const ODRES_MENSAGEM =
  'Vimos que sua loja já trabalha com o crediário da Odres — e a AIVA e a Odres são parceiras, então você já está bem atendido por lá. 😊\n\n' +
  'Por enquanto nada muda pra você: continua operando com a Odres normalmente, sem nenhum cadastro novo. Se surgir alguma novidade pras lojas parceiras da Odres, é o próprio time da Odres que entra em contato.\n\n' +
  'Agradecemos pela parceria!'

// Mensagem oficial da UME — enviada VERBATIM quando o lojista informa que já
// trabalha com a UME (novo_status = UME). AIVA é a evolução da UME. Texto fixo.
const UME_MENSAGEM =
  'Identificamos que sua loja já trabalha com a UME.\n\n' +
  'A AIVA é justamente a evolução da UME — mesma empresa, mesmo grupo. Ou seja, quem já é parceiro da UME já conta com a AIVA!\n\n' +
  'Em breve nossa equipe entra em contato pra alinhar os detalhes e garantir que você aproveite todas as novidades da AIVA. Qualquer dúvida, estamos à disposição!'

// Status terminais positivos que disparam ALERTA pro Nei e encerram.
//
// REFATORADO 2026-05-28: CADASTRO_RECEBIDO foi colapsado em CADASTRO_RECEBIDO
// (alinhamento com funil Evo). Mas CADASTRO_RECEBIDO ainda processa mensagens
// (comentário histórico: Richard 5534988478275 mandou audio sobre treinamento
// e VictorIA ficou muda — Nei teve que responder manualmente). Por isso este
// array fica VAZIO — nenhum status post-qualificação bloqueia processamento.
// VictorIA trata lead pós-cadastro como cliente ativo (prompt orienta).
const STATUS_ALERTA_E_ENCERRA: LeadStatus[] = []

/**
 * Remove mensagens 'in' consecutivas com conteúdo idêntico.
 * Corrige rajadas onde o lead manda a mesma pergunta 3-4 vezes em segundos,
 * que antes confundiam a VictorIA e travavam o processamento.
 */
function dedupConsecutiveIn(msgs: Mensagem[]): Mensagem[] {
  const result: Mensagem[] = []
  for (const curr of msgs) {
    const prev = result[result.length - 1]
    if (
      curr.direcao === 'in' &&
      prev &&
      prev.direcao === 'in' &&
      curr.conteudo.trim() === prev.conteudo.trim()
    ) {
      continue
    }
    result.push(curr)
  }
  return result
}

/**
 * Remove mensagens 'out' que são apenas marcadores internos (ex: "[Template X
 * enviado — Fulano]"). Esses logs poluem o histórico passado pra VictorIA e
 * confundem a fase — ela pode interpretar como uma mensagem dela mesma e ficar
 * ambígua sobre o estado da conversa. Só mensagens conversacionais reais devem
 * chegar no Claude.
 */
function stripInternalMarkers(msgs: Mensagem[]): Mensagem[] {
  return msgs.filter((m) => {
    if (m.direcao !== 'out') return true
    return !/^\[.*\]$/.test(m.conteudo.trim())
  })
}

/**
 * Extrai dados acumulados do campo observacoes do lead.
 * Formato armazenado: [DADOS_COLETADOS:chave=valor|chave2=valor2]
 * Retorna objeto vazio se não houver dados.
 */
function parseDadosAcumulados(obs: string | null): Record<string, string> {
  if (!obs) return {}
  const match = obs.match(/\[DADOS_COLETADOS:([^\]]+)\]/)
  if (!match) return {}
  const result: Record<string, string> = {}
  for (const pair of match[1].split('|')) {
    const eqIdx = pair.indexOf('=')
    if (eqIdx > 0) {
      const key = pair.slice(0, eqIdx).trim()
      const val = pair.slice(eqIdx + 1).trim()
      if (key && val && val !== 'null') result[key] = val
    }
  }
  return result
}

/**
 * Serializa dados coletados para a flag [DADOS_COLETADOS:...] em observacoes.
 * Ignora valores null/undefined/vazios.
 */
function serializeDadosAcumulados(dados: Record<string, string>): string | null {
  const pairs = Object.entries(dados)
    .filter(([, v]) => v && v !== 'null' && v !== 'undefined')
    .map(([k, v]) => `${k}=${v}`)
  if (pairs.length === 0) return null
  return `[DADOS_COLETADOS:${pairs.join('|')}]`
}

// ─── PAINEL DE REPASSES / CONTEXTO DE REPASSE ───────────────────────────────
// ⛔ Coleta automática DESLIGADA em 01/10/2026 (ver o bloco PAINEL DE REPASSES no POST). O contexto continua
// calculado porque suprime o falso "CNPJ novo" no papo de repasse — antes (loja nova de outra empresa,
// 19/11/2026) e depois do modelo, pelo MESMO critério.
const REPASSE_AUTO_ATIVO = false
async function calcularContextoRepasse(leadId: string, obs: string, texto: string | null | undefined): Promise<boolean> {
  // com a coleta automática desligada, o marcador da campanha de 03/09 não deve mais
  // calar a captura de LOJA NOVA (183 leads ficariam sem registro de filial pra sempre)
  if ((REPASSE_AUTO_ATIVO && obs.includes('[CAMPANHA_PAINEL_REPASSES')) || /repasse|painel/i.test(texto ?? '')) return true
  const { data: ultimas } = await supabaseAdmin
    .from('sdr_mensagens').select('conteudo').eq('lead_id', leadId)
    .order('enviado_em', { ascending: false }).limit(6)
  return (ultimas ?? []).some((m) => /painel de repasse|repasses/i.test(m.conteudo ?? ''))
}

// ─── LOJA NOVA DE OUTRA EMPRESA (19/11/2026 — lib/loja-nova-calc.ts) ────────
// Conferência do CNPJ de outra empresa pedido por loja já ativa. Receita fora → `receita_indisponivel`
// (a própria regra trata); base Odres/UME ou API de onboardings fora → LANÇA (quem chama não grava marcador).
const comTeto = <T,>(p: Promise<T>, ms: number, oque: string): Promise<T> =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`${oque}: sem resposta em ${ms / 1000}s`)), ms))])
/** A API lista TUDO (não há consulta por CNPJ nem espelho local): quem confere vários CNPJs no turno busca uma vez e reparte. */
const onboardingsDoTurno = (): Promise<OnboardingApi[]> => comTeto(listarOnboardingsApi(), 30_000, 'API de onboardings')
async function conferirLojaNova(cnpj: string, onboardings: Promise<OnboardingApi[]> = onboardingsDoTurno()): Promise<Elegibilidade> {
  const [info, base, onbs] = await Promise.all([
    comTeto(consultarCNPJ(cnpj), 15_000, 'Receita').catch(() => null),
    supabaseAdmin.from('aiva_base_cnpjs').select('cnpj').eq('cnpj', cnpj).maybeSingle(),
    onboardings,
  ])
  if (base.error) throw new Error(`aiva_base_cnpjs: ${base.error.message}`)
  const onb = onbs.find((o) => String(o.cnpj ?? '').replace(/\D/g, '') === cnpj)
  return elegibilidade({
    situacao: info?.situacao ?? null,
    idadeAnos: info?.idadeAnos ?? null,
    odres: !!base.data, // qualquer CNPJ da base (Odres ou UME) é tratado à mão
    jaNaAiva: onb ? String(onb.board_column ?? onb.stage ?? 'cadastro aberto') : null,
  })
}
/** Grava o marcador no banco (lido fresco) e devolve as observações em memória já com ele. */
async function gravarMarcadorLojaNova(leadId: string, obsMemoria: string | null, cnpj: string, e: Elegibilidade): Promise<string> {
  const marca = marcadorLojaNova(cnpj, e, new Date().toISOString())
  const { data: fresco, error: errLer } = await supabaseAdmin.from('sdr_leads').select('observacoes').eq('id', leadId).maybeSingle()
  if (errLer) throw new Error(`ler observações: ${errLer.message}`)
  const { error } = await supabaseAdmin.from('sdr_leads').update({ observacoes: comMarcadorLojaNova(fresco?.observacoes, cnpj, marca) }).eq('id', leadId)
  if (error) throw new Error(`gravar marcador: ${error.message}`)
  return comMarcadorLojaNova(obsMemoria, cnpj, marca)
}

export async function POST(req: NextRequest) {
  // 1. Valida autenticação
  const secret = req.headers.get('x-internal-secret') ?? ''
  if (secret !== process.env.WEBHOOK_SECRET) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  }

  // Parse JSON com guarda — payload malformado nunca passa pra logica abaixo.
  let payload: Record<string, unknown>
  try {
    const parsed = await req.json()
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'payload deve ser objeto JSON' }, { status: 400 })
    }
    payload = parsed as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
  }

  // DEBUG: Log payload completo para mapear formato do Evo Talks
  console.log('WEBHOOK PAYLOAD:', JSON.stringify(payload).substring(0, 2000))

  // Helpers seguros pra extrair campos de objetos aninhados sem crashar
  // quando algum nivel é null/undefined ou tipo errado.
  const asObj = (v: unknown): Record<string, unknown> | null =>
    v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  const asStr = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v))
  const asNum = (v: unknown): number => {
    const n = typeof v === 'number' ? v : Number(v)
    return Number.isFinite(n) ? n : 0
  }
  const asBool = (v: unknown): boolean => v === true || v === 'true'

  // 2. Extrai dados do payload Evo Talks (msgreceivedhook)
  // O payload pode vir em diferentes formatos dependendo da configuração do hook
  const payloadMessageObj = asObj(payload.message)
  const payloadDataObj = asObj(payload.data)
  const dataMessageObj = payloadDataObj ? asObj(payloadDataObj.message) : null
  const message = payloadMessageObj ?? dataMessageObj ?? payload
  const direction = asStr((message as Record<string, unknown>).direction ?? payload.direction ?? 'in')
  const text: string = asStr((message as Record<string, unknown>).text ?? (message as Record<string, unknown>).conversation ?? '')
  const chatId: string = asStr((message as Record<string, unknown>).chatId ?? payload.chatId ?? '')
  const clientId: string = asStr((message as Record<string, unknown>).clientId ?? payload.clientId ?? '')
  const queueId: number = asNum((message as Record<string, unknown>).queueId ?? payload.queueId ?? 0)
  // mId = WhatsApp messageid (wamid.HBg...) — único por mensagem real do lead.
  // Usado pra idempotência: se Evo Talks reentregar o mesmo webhook, ignoramos.
  const mId: string = asStr((message as Record<string, unknown>).mId ?? payload.mId ?? '')

  // Extrai dados de áudio/arquivo (se houver)
  // fileId pode vir em diferentes lugares dependendo do formato do payload
  const messageObj = message as Record<string, unknown>
  const messageFileObj = asObj(messageObj.file)
  const payloadMessageFileObj = payloadMessageObj ? asObj(payloadMessageObj.file) : null
  const payloadFileObj = asObj(payload.file)

  const fileIdRaw =
    messageObj.fileId ?? messageObj.fk_file ?? messageFileObj?.fileId ?? messageFileObj?.fkFile ??
    payloadMessageObj?.fileId ?? payloadMessageObj?.fk_file ?? payloadMessageFileObj?.fkFile ??
    payload.fileId ?? payload.fk_file ?? payloadFileObj?.fkFile ?? null
  const fileId: number | null = fileIdRaw == null ? null : asNum(fileIdRaw) || null

  const mimeType: string = asStr(
    messageObj.mimeType ?? messageObj.file_mimetype ?? messageFileObj?.mimeType ??
    payloadMessageObj?.mimeType ?? payloadMessageObj?.file_mimetype ??
    payload.mimeType ?? '',
  )
  // Nome do arquivo — exibido no painel junto do link (formato pedido pelo Aldo
  // 23/07, inspirado no painel Parcelex). Tira ']' pra não quebrar o marcador.
  const fileName: string = asStr(
    messageObj.fileName ?? messageObj.file_name ?? messageFileObj?.fileName ??
    payloadMessageObj?.fileName ?? payloadMessageObj?.file_name ??
    payload.fileName ?? '',
  ).replace(/\]/g, '')

  const isAudio = !!fileId && fileId > 0 && (
    mimeType.startsWith('audio/') ||
    mimeType === 'application/ogg' ||
    mimeType.includes('opus')
  )
  // Imagem/foto: detectada pra que VictorIA saiba que recebeu uma mídia.
  // Não há OCR — o conteúdo entra como marcador especial e VictorIA é orientada
  // (via prompt) a pedir o dado em texto, já que ela não consegue ler imagem.
  const isImage = !!fileId && fileId > 0 && mimeType.startsWith('image/')

  // Também suporta formato antigo (Evo Talks v1 - remoteJid)
  const dataKeyObj = payloadDataObj ? asObj(payloadDataObj.key) : null
  const remoteJid: string = asStr(dataKeyObj?.remoteJid ?? '')
  const fromMe: boolean = asBool(dataKeyObj?.fromMe ?? false)
  const legacyText: string = asStr(dataMessageObj?.conversation ?? '')
  // Áudio no formato legado (v1)
  const legacyAudio = dataMessageObj?.audioMessage ?? null

  console.log(`Webhook: text="${text.substring(0,30)}" fileId=${fileId} mimeType="${mimeType}" isAudio=${isAudio}`)

  // 3. Mensagens com fromMe=true são saídas do nosso WhatsApp.
  //    Podem ser:
  //    a) Eco da própria VictorIA (Evo Talks às vezes devolve nossa msg como webhook)
  //    b) Resposta MANUAL do Nei via painel Evo Talks ou WhatsApp Business
  //
  //    Caso (b) é importante: se a gente ignora silenciosamente, a VictorIA
  //    perde contexto na próxima vez que o lead responder e fica perdida
  //    (responde como se o Nei não tivesse falado nada).
  //
  //    Estratégia: salva como direcao='out' com template_hsm='manual_humano'
  //    SE for diferente da última msg 'out' nos últimos 30s (dedup do eco).
  if (fromMe || direction === 'out') {
    const textoOut = (text || legacyText).trim()
    if (textoOut) {
      try {
        const phone = remoteJid?.replace(/@s\.whatsapp\.net$/, '').replace(/\D/g, '') ?? ''
        if (phone) {
          const { data: lead } = await supabaseAdmin
            .from('sdr_leads')
            .select('id, telefone')
            .eq('telefone', phone)
            .maybeSingle()
          if (lead?.id) {
            // Dedup por JANELA (21/10/2026): olhar só a última saída em 30 s deixou 219 cópias de 12 textos
            // num lead em laço com bot — webhooks concorrentes viam "última" diferente. lib/laco-bot-calc.ts.
            const { data: saidasRecentes } = await supabaseAdmin
              .from('sdr_mensagens')
              .select('direcao, conteudo, template_hsm, enviado_em')
              .eq('lead_id', lead.id)
              .eq('direcao', 'out')
              .gte('enviado_em', new Date(Date.now() - 10 * 60_000).toISOString())
              .order('enviado_em', { ascending: false })
              .limit(60)
            const ehEcoRecente = ehSaidaRepetida(textoOut, (saidasRecentes ?? []) as MsgJanela[])
            if (ehEcoRecente) {
              console.log(`Webhook fromMe: eco de msg própria pra ${phone}, pulando dedup`)
            } else {
              await supabaseAdmin.from('sdr_mensagens').insert({
                lead_id: lead.id,
                direcao: 'out',
                conteudo: textoOut,
                template_hsm: 'manual_humano',
              })
              console.log(`Webhook fromMe: msg manual humana salva pra ${phone} — VictorIA terá contexto na próxima resposta`)
            }
          }
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err)
        console.error('Falha ao salvar msg manual humana (fromMe):', errMsg)
      }
    }
    return NextResponse.json({ ok: true, ignorado: 'fromMe' })
  }

  // 4. Processa áudio se houver
  let conteudo = text || legacyText
  if (!conteudo.trim() && (isAudio || legacyAudio)) {
    try {
      console.log(`Áudio recebido — fileId: ${fileId}, mimeType: ${mimeType}`)
      if (fileId) {
        const audio = await downloadAudio(fileId)
        conteudo = await transcreverAudio(audio.buffer, audio.mimeType)
        console.log(`Áudio transcrito: "${conteudo.substring(0, 100)}"`)
      }
    } catch (err) {
      console.error('Erro ao transcrever áudio:', err)
      conteudo = '' // Não conseguiu transcrever
    }
  }

  // 4b. Imagem/foto recebida do lead — baixa e prepara pra envio multimodal pro Claude.
  // Claude Sonnet 4.5 tem visão e lê CNPJ, endereço, comprovantes etc. diretamente.
  // O prompt da VictorIA orienta a SEMPRE confirmar o dado com o lead antes de salvar
  // (evita gravar valores errados por causa de OCR).
  let imagemPraClaude: { base64: string; mimeType: string } | null = null
  // 08/09/2026: imagem COM legenda também conta (antes, "ó o erro aqui" + print
  // descartava a imagem: a VictorIA não via o print e pedia de novo). O marcador
  // vai PRIMEIRO e a legenda depois — o painel e o /atendimento reconhecem pelo prefixo.
  if (isImage && fileId) {
    const legenda = conteudo.trim()
    try {
      const img = await downloadAudio(fileId) // helper genérico — baixa qualquer fileId
      imagemPraClaude = {
        base64: img.buffer.toString('base64'),
        mimeType: img.mimeType || mimeType || 'image/jpeg',
      }
      // Marcador COM o fileId → o painel gera o link do Evo e exibe a imagem
      // (o link tem token que expira, então guardamos só o id e resolvemos na hora).
      conteudo = `[LEAD_ENVIOU_IMAGEM:${fileId}]${legenda ? `\n${legenda}` : ''}`
      console.log(`Imagem recebida e baixada — fileId: ${fileId}, mimeType: ${imagemPraClaude.mimeType}, ${img.buffer.byteLength} bytes${legenda ? ' (com legenda)' : ''}`)
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err)
      console.error(`Erro ao baixar imagem fileId=${fileId}: ${errMsg}`)
      // Fallback: marca a imagem (com id, ainda dá pra ver no painel) — VictorIA
      // pede em texto via prompt já que não conseguiu ler o conteúdo.
      conteudo = `[LEAD_ENVIOU_IMAGEM:${fileId}]${legenda ? `\n${legenda}` : ''}`
    }
  }

  // Arquivo não-imagem (PDF, documento) sem legenda. ANTES caía no
  // 'sem_conteudo' abaixo e era DESCARTADO — documentos de aprovação (RG,
  // certificado MEI, extrato bancário) se perdiam. Agora salva um marcador com
  // o fileId e o mimeType, e o painel mostra um link de download.
  // 19/10/2026: antes isto exigia legenda VAZIA. Arquivo COM legenda ("é esse aqui" + PDF) chegava
  // só como a legenda, sem sinal nenhum de que veio anexo — e a VictorIA respondia "não recebi
  // nada". Mesmo erro que a imagem com legenda tinha até 08/09. Agora o marcador é ANEXADO à
  // legenda quando ela existe, como já é feito com [LEAD_ENVIOU_IMAGEM].
  if (fileId && fileId > 0 && !isImage) {
    // Formato: [LEAD_ENVIOU_ARQUIVO:<id>:<mime>:<nome>] — o nome vai por último
    // (pode conter ':') e o painel mostra link + nome, estilo painel Parcelex.
    const marcadorArquivo = `[LEAD_ENVIOU_ARQUIVO:${fileId}:${mimeType || 'application/octet-stream'}:${fileName}]`
    conteudo = conteudo.trim() ? `${conteudo.trim()} ${marcadorArquivo}` : marcadorArquivo
    console.log(`Arquivo recebido — fileId: ${fileId}, mimeType: ${mimeType}, nome: ${fileName}`)
  }

  if (!conteudo.trim()) {
    return NextResponse.json({ ok: true, ignorado: 'sem_conteudo' })
  }

  // ─── Admin bot: intercepta comandos de números admin ───────────────────────
  const adminTelefone = remoteJid
    ? remoteJid.replace('@s.whatsapp.net', '').replace('@c.us', '')
    : clientId.startsWith('55') ? clientId : `55${clientId}`

  if (isAdmin(adminTelefone) && isCommand(conteudo)) {
    console.log(`Admin command from ${adminTelefone}: ${conteudo}`)
    const response = await handleCommand(adminTelefone, conteudo)
    await respondToAdmin(adminTelefone, response)
    return NextResponse.json({ ok: true, admin: true, comando: conteudo.split(/\s+/)[0] })
  }

  // Briefing das 5h — "responda pra receber o detalhado": se há um briefing
  // detalhado pendente de hoje pra este admin, a resposta dele (que acabou de
  // ABRIR a janela 24h) dispara o pipeline completo. Só na 1ª resposta do dia;
  // depois cai no modo equipe normal abaixo.
  if (isAdmin(adminTelefone)) {
    try {
      const detalhado = await consumirBriefingFollowup(adminTelefone)
      if (detalhado) {
        await respondToAdmin(adminTelefone, detalhado)
        return NextResponse.json({ ok: true, admin: true, modo: 'briefing_detalhado' })
      }
    } catch (err) {
      console.error(`[briefing-followup] falha p/ ${adminTelefone}:`, err instanceof Error ? err.message : err)
    }
  }

  // Admin mandando mensagem comum (não comando) → MODO EQUIPE: a VictorIA conversa
  // naturalmente (sem parede de comandos, sem tratar como cliente) e usa as funções
  // de dados como ferramentas (pipeline, lead, dados, incompletos, status). Os
  // /comandos continuam existindo como atalho, mas não são obrigatórios.
  if (isAdmin(adminTelefone)) {
    console.log(`Admin ${adminTelefone} (modo equipe): ${conteudo.slice(0, 60)}`)
    try {
      const resposta = await conversarComAdmin(conteudo)
      await respondToAdmin(adminTelefone, resposta)
    } catch (err) {
      console.error(`Falha na conversa com admin ${adminTelefone}:`, err)
      try {
        await respondToAdmin(adminTelefone, 'Tive um probleminha aqui agora 😅 tenta de novo? Se preferir um atalho: /pipeline, /dados <telefone>, /incompletos, /ajuda.')
      } catch { /* noop */ }
    }
    return NextResponse.json({ ok: true, admin: true, modo: 'conversa_equipe' })
  }

  // 4. Busca o lead — tenta por chatId, telefone do remoteJid, ou clientId
  let lead = chatId ? await getLeadByChatId(chatId) : null

  if (!lead && remoteJid) {
    const telefone = remoteJid.replace('@s.whatsapp.net', '').replace('@c.us', '')
    lead = await getLeadByTelefone(telefone)
  }

  // Tenta pelo clientId (formato Evo Talks: 554796085000 → 5547996085000)
  if (!lead && clientId) {
    lead = await getLeadByTelefone(clientId)
    // Tenta com 55 na frente se não encontrar
    if (!lead && !clientId.startsWith('55')) {
      lead = await getLeadByTelefone('55' + clientId)
    }
    // Tenta formato com 9 extra (celular BR)
    if (!lead) {
      const ddd = clientId.startsWith('55') ? clientId.slice(2, 4) : clientId.slice(0, 2)
      const num = clientId.startsWith('55') ? clientId.slice(4) : clientId.slice(2)
      if (num.length === 8) {
        lead = await getLeadByTelefone('55' + ddd + '9' + num)
      }
    }
  }

  // Tenta pelo userExtId (número sem DDI)
  const userExtId: string = asStr(payload.userExtId ?? messageObj.userExtId ?? '')
  if (!lead && userExtId) {
    lead = await getLeadByTelefone('55' + userExtId)
  }

  // ─── NOME REAL DA FILA NA PRIMEIRA RESPOSTA (pedido do Aldo 02/09) ──────────
  // O disparo semeia nome genérico 'Loja' de propósito (decisão 09/07 — as
  // listas antigas tinham nome ruim). A fila da varredura (Google Maps) tem
  // nome BOM: quando o lead responde, promove o nome da fila pro lead e pro
  // título da opp. A qualificação da VictorIA (nome_varejo) continua podendo
  // refinar depois — este é só o ponto de partida melhor que 'Loja'.
  if (lead && lead.nome === 'Loja') {
    try {
      const { data: filaRow } = await supabaseAdmin
        .from('sdr_fila_disparo').select('nome').eq('telefone', lead.telefone).maybeSingle()
      const nomeFila = (filaRow?.nome ?? '').trim()
      if (nomeFila && nomeFila.toLowerCase() !== 'loja') {
        const nomeCurto = nomeFila.split(/\s*[|–—-]\s+/)[0].slice(0, 48).trim() || nomeFila
        await supabaseAdmin.from('sdr_leads').update({ nome: nomeCurto }).eq('id', lead.id)
        lead.nome = nomeCurto
        if (lead.evotalks_opportunity_id) {
          try {
            await updateOpportunityTitle(Number(lead.evotalks_opportunity_id), `${nomeCurto} — AIVA`)
          } catch (err) {
            console.error(`[NOME_FILA] Falha ao renomear opp #${lead.evotalks_opportunity_id}:`, err)
          }
        }
        console.log(`[NOME_FILA] ${lead.telefone}: 'Loja' → '${nomeCurto}' (nome da varredura)`)
      }
    } catch (err) {
      console.error(`[NOME_FILA] Falha ao buscar nome na fila pra ${lead.telefone}:`, err)
    }
  }

  if (!lead) {
    // Lead desconhecido mandou mensagem → cria automaticamente e processa.
    // Isso captura leads orgânicos (indicação, busca, etc.) que mandam msg
    // pro número do WhatsApp direto, sem ter passado por uma campanha.
    const telNormalizado =
      remoteJid?.replace('@s.whatsapp.net', '').replace('@c.us', '') ||
      (clientId?.startsWith('55') ? clientId : `55${clientId}`) ||
      `55${userExtId}`

    if (!telNormalizado || telNormalizado.length < 12) {
      console.log(`Lead desconhecido com telefone inválido: ${telNormalizado}`)
      return NextResponse.json({ ok: true, ignorado: 'telefone_invalido' })
    }

    // ─── JÁ É BARRADO (funil 19)? Então NÃO nasce lead novo ─────────────────
    let cardFunil19: string | null = null
    try { cardFunil19 = await noFunil19(telNormalizado) } catch (e) { console.error('[FUNIL19] consulta falhou:', e) }
    if (cardFunil19) {
      const textoIn = (text || legacyText || '').trim()
      console.log(`[FUNIL19] ${telNormalizado} já está no funil 19 (${cardFunil19}) — não cria lead; encaminha pro Nei`)
      // 1× por 24h: responde ao lojista e avisa o Nei com a frase dele. Sem isso a
      // mensagem morria em silêncio (foi o '?' das 18h17 do Diniz).
      const chave = `funil19_retorno:${telNormalizado}`
      const { data: jaAvisou } = await supabaseAdmin.from('sdr_avisos_chave').select('ultimo_aviso').eq('chave', chave).maybeSingle()
      const recente = jaAvisou && Date.now() - Date.parse(jaAvisou.ultimo_aviso) < 24 * 60 * 60 * 1000
      if (!recente) {
        await supabaseAdmin.from('sdr_avisos_chave').upsert({ chave, ultimo_aviso: new Date().toISOString() }, { onConflict: 'chave' })
        try {
          await sendText(telNormalizado,
            'Oi! Aqui é a VictorIA, da Track. Vi que a sua loja já é atendida direto pela Odres — por isso o cadastro pela Track não se aplica ' +
            'e eu não consigo abrir um novo por aqui. Já passei a sua mensagem pro nosso comercial, o Nei, que é quem pode conversar sobre isso com você. 😊',
            chatId || undefined)
        } catch (e) { console.error('[FUNIL19] resposta ao lojista falhou:', e) }
        const aviso =
          `📇 *CLIENTE DA BASE ODRES VOLTOU A ESCREVER* — ${telNormalizado}\n` +
          `Card no funil 19: ${cardFunil19}\n` +
          `Ele disse: "${textoIn.slice(0, 200)}"\n\n` +
          'A VictorIA NÃO abriu lead novo (era isso que criava cards duplicados no funil 15) e avisou que o comercial responde. ' +
          'Se ele quer sair da Odres e vir pra Track, a conversa é sua — pela regra, cliente da base Odres é barrado.'
        for (const tel of [process.env.NEI_WHATSAPP, process.env.ALDO_WHATSAPP].filter(Boolean) as string[]) {
          try { await alertHuman(tel, aviso) } catch (e) { console.error('[FUNIL19] aviso falhou:', e) }
        }
      }
      return NextResponse.json({ ok: true, ignorado: 'ja_no_funil_19', card: cardFunil19 })
    }

    console.log(`Lead desconhecido ${telNormalizado} — criando como AIVA (inbound)`)

    // Lead inbound novo → produto AIVA direto. A TRIAGEM (AIVA vs Singlo) foi
    // REMOVIDA em 2026-07-14 (decisão do Aldo): este número atende SÓ AIVA.
    // A VictorIA usa o prompt AIVA desde a 1ª mensagem (claude.ts escolhe AIVA
    // pra qualquer produto != TRIAGEM). A oportunidade é aberta LOGO ABAIXO, na
    // chegada, pra o atendimento ficar registrado no funil desde o começo.
    const { data: novoLead, error: insertErr } = await supabaseAdmin
      .from('sdr_leads')
      .insert({
        nome: 'Loja',
        telefone: telNormalizado,
        produto: 'AIVA',
        status: 'INICIO',
        etapa_cadencia: 1,
        acionar_humano: false,
        observacoes: '[INBOUND] Lead organico — chegou sem prospeccao previa',
        data_disparo_inicial: new Date().toISOString(),
        data_ultimo_contato: new Date().toISOString(),
        evotalks_chat_id: chatId || null,
        evotalks_client_id: clientId || null,
      })
      .select('*')
      .single()

    let leadEhInboundNovo = false
    if (insertErr || !novoLead) {
      // Se falhou por UNIQUE constraint, o lead já existe mas não encontramos
      // (pode ser formato de telefone diferente). Tenta buscar mais uma vez.
      if (insertErr?.code === '23505') {
        lead = await getLeadByTelefone(telNormalizado)
      }
      if (!lead) {
        console.error(`Erro ao criar lead automático ${telNormalizado}:`, insertErr?.message)
        return NextResponse.json({ ok: true, ignorado: 'erro_criar_lead', erro: insertErr?.message })
      }
    } else {
      lead = novoLead as Lead
      leadEhInboundNovo = true
      console.log(`Lead AIVA inbound criado: ${lead.id} (${telNormalizado})`)
    }

    // Abre a oportunidade no funil AIVA JÁ NA CHEGADA (etapa Início), com o chat
    // vinculado (fkChat) — assim o atendimento fica registrado no funil desde a
    // 1ª mensagem. Antes a opp só nascia quando a VictorIA marcava INTERESSADO,
    // então a conversa inicial ficava fora do funil (pedido do Aldo 2026-07-14).
    if (leadEhInboundNovo) {
      try {
        const oppInbound = await createOpportunity({
          title: '(inbound) Loja — AIVA',
          number: lead.telefone,
          stageId: STAGES.INICIO,
          chatId: chatId || lead.evotalks_chat_id || undefined,
          clientId: clientId || lead.evotalks_client_id || undefined,
        })
        await supabaseAdmin
          .from('sdr_leads')
          .update({ evotalks_opportunity_id: String(oppInbound) })
          .eq('id', lead.id)
        lead.evotalks_opportunity_id = String(oppInbound)
        try {
          await addOpportunityTags(oppInbound, [TAG_IDS.AIVA, TAG_IDS.INBOUND])
        } catch (err) {
          console.log(`CRM: erro ao aplicar tags na opp inbound #${oppInbound}:`, err)
        }
        console.log(`CRM: Opp AIVA inbound #${oppInbound} criada na chegada (etapa Início) — ${lead.telefone}`)
      } catch (err) {
        console.error(`CRM: falha ao criar opp inbound pra ${lead.telefone}:`, err)
      }
    }

    // Alerta WhatsApp pra Aldo + Nei na PRIMEIRA mensagem inbound de lead novo.
    if (leadEhInboundNovo) {
      try {
        const msgPreview = (conteudo || '').slice(0, 200) || '(mensagem vazia ou só audio/midia)'
        const alerta =
          `🆕 *NOVO LEAD INBOUND*\n\n` +
          `📞 ${telNormalizado}\n` +
          `📩 Primeira msg:\n"${msgPreview}"\n\n` +
          `A VictorIA já se apresentou e vai conversando enquanto vocês não assumem.\n` +
          `→ Acessa o painel pra ver/responder direto: sdr-aiva.vercel.app`
        if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, alerta)
        if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, alerta)
      } catch (err) {
        console.error('[TRIAGEM] Erro ao alertar Aldo/Nei sobre lead inbound novo:', err)
      }
    }
  }

  // Guard: TypeScript não consegue inferir que lead é non-null depois de todos
  // os branches acima (cada um retorna ou atribui). Assert pra silenciar.
  if (!lead) {
    return NextResponse.json({ ok: true, ignorado: 'lead_null_inesperado' })
  }

  // 4b. EVO É A FONTE DA VERDADE — sincroniza o status em TEMPO REAL antes de
  // qualquer decisão. O sync diário (10h) deixa o Supabase defasado: o operador
  // move o card no Evo (ex: Treinar → Login) e a VictorIA continuava conversando
  // com a fase antiga. Aqui consultamos a etapa atual da oportunidade no Evo e,
  // se divergir, atualizamos o lead (memória + banco) — guards, prompt e
  // contexto passam a usar a fase certa. Fail-open: se o Evo falhar ou a etapa
  // não for do funil AIVA, mantém o status do Supabase.
  //
  // 16/10/2026: a FASE 3 acabou, e com ela a ambiguidade do stage 49 — ele agora
  // mapeia direto pra CADASTRO_RECEBIDO em statusFromOpp. Quem estava preso em
  // INTERESSADO esperando e-mail passa a CADASTRO_RECEBIDO na primeira mensagem
  // que mandar (ou no próximo sync), que é o destravamento que o Aldo pediu.
  if (lead.evotalks_opportunity_id && lead.produto === 'AIVA') {
    try {
      const oppAtual = (await getOpportunity(Number(lead.evotalks_opportunity_id))) as {
        fkStage?: number
        formsdata?: Record<string, string | null> | null
      }
      const statusEvo = statusFromOpp(oppAtual)
      const descarteManual = lead.status === 'DESCARTADO' && (lead.observacoes ?? '').includes('[DESCARTADO_MANUAL')
      if (statusEvo && statusEvo !== lead.status && !descarteManual) {
        console.log(
          `[evo-sync-realtime] Lead ${lead.telefone}: status Supabase=${lead.status} → Evo=${statusEvo}. ` +
          `Usando o Evo (fonte da verdade).`,
        )
        await supabaseAdmin
          .from('sdr_leads')
          .update({ status: statusEvo })
          .eq('id', lead.id)
        lead.status = statusEvo as typeof lead.status
      }
    } catch (err) {
      // Fail-open (mesma política de antes): mantém o status do Supabase e cai
      // no marcador pra decidir a Fase 3, em vez de tratar o lead como Fase 1.
      console.warn(`[evo-sync-realtime] Falha ao consultar opp de ${lead.telefone}:`, err)
    }
  }

  // 4z. LGPD — pedido de exclusão de dados (Aldo 08/09/2026, caso NanCell).
  // Vem ANTES do bloqueio de status final: quem já está OPT_OUT também tem
  // direito. Determinístico (regex), sem passar pela IA: confirma pro lead,
  // apaga o que está sob nosso controle e avisa Aldo/Nei do resto.
  if (RE_PEDIDO_EXCLUSAO.test(conteudo) && !(lead.observacoes ?? '').includes(MARCADOR_DADOS_APAGADOS)) {
    const nomeOriginal = lead.nome
    try {
      await sendText(
        lead.telefone,
        'Entendido! Vou remover seus dados dos nossos sistemas agora e você não vai mais receber mensagens nossas. Se um dia quiser retomar a conversa, é só nos chamar. 🙏',
        chatId || null,
      )
    } catch (err) {
      console.error('[LGPD] falha ao confirmar exclusão pro lead:', err)
    }
    let resumo: string
    try {
      const r = await apagarDadosLead(lead.id)
      resumo = resumoExclusao(r, nomeOriginal)
    } catch (err) {
      resumo = `🗑️ *EXCLUSÃO DE DADOS (LGPD)* — ${nomeOriginal} (${lead.telefone}) pediu pra apagar os dados e a exclusão automática FALHOU: ${err instanceof Error ? err.message : String(err)}. Rodar na mão: POST /api/sdr/lgpd-apagar.`
    }
    if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, resumo)
    if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, resumo)
    return NextResponse.json({ ok: true, lgpd: 'dados_apagados' })
  }

  // 4c. Lead TRAVADO por CNPJ (< 1 ano ou situação ≠ ATIVA) ou REPROVADO pela AIVA
  // (espelho do portal, etapa 95) que volta a falar: a VictorIA não responde (status
  // terminal), mas o time precisa saber — avisa Nei/Aldo, no máximo 1× por 24h por
  // lead. Reativar é manual: conferir, mover o card pra Interessado e clicar Reativar.
  if (lead.status === 'NAO_QUALIFICADO' && /cnpj_menos_de_1_ano|cnpj_irregular_receita|\[PORTAL_REPROVADO:/.test(lead.observacoes ?? '')) {
    const obsTrava = lead.observacoes ?? ''
    const ultimoAviso = obsTrava.match(/\[RETORNO_CNPJ_ALERTA:([^\]]+)\]/)?.[1]
    if (!ultimoAviso || Date.now() - new Date(ultimoAviso).getTime() > 24 * 3600 * 1000) {
      const sit = /cnpj_irregular_receita:?([A-Z]*)/.exec(obsTrava)
      const reprovado = obsTrava.includes('[PORTAL_REPROVADO:')
      const motivoTrava = reprovado
        ? 'pré-cadastro REPROVADO pela AIVA (portal)'
        : sit ? `situação ${sit[1] || 'irregular'} na Receita` : 'CNPJ com menos de 1 ano'
      const aviso =
        `🔁 *LEAD TRAVADO VOLTOU A FALAR*\n\n🏪 ${lead.nome}\n📱 ${lead.telefone}\n🧾 Motivo da trava: ${motivoTrava}\n💬 "${String(conteudo ?? '').slice(0, 300)}"\n\n` +
        (reprovado
          ? 'A VictorIA não responde (status travado). Se a AIVA reconsiderar (CNPJ aprovado no portal), o espelho destrava sozinho em até 15 min; se o portal segue reprovado, mova o card pra Interessado e clique Reativar no painel.'
          : 'A VictorIA não responde (status travado). Se regularizou: confira na Receita, mova o card pra Interessado e clique Reativar no painel.')
      if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, aviso)
      if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, aviso)
      const carimbo = `[RETORNO_CNPJ_ALERTA:${new Date().toISOString()}]`
      const novaObs = ultimoAviso ? obsTrava.replace(/\[RETORNO_CNPJ_ALERTA:[^\]]+\]/, carimbo) : `${obsTrava} ${carimbo}`.trim()
      await supabaseAdmin.from('sdr_leads').update({ observacoes: novaObs }).eq('id', lead.id)
    }
    return NextResponse.json({ ok: true, ignorado: 'status_NAO_QUALIFICADO', aviso_retorno_cnpj: true })
  }

  // 5. Ignora leads em status final (desistente passa: o 7b decide se reabre, depois da idempotência)
  // DESCARTADO também passa (18/11/2026): quem decide é o 7c, depois da idempotência — reabre o descarte
  // automático, avisa o time no descarte manual. Os outros status finais seguem ignorados aqui.
  if (STATUS_IGNORAR.includes(lead.status) && lead.status !== 'DESCARTADO' && !statusDeVolta(lead.status, lead.observacoes)) {
    return NextResponse.json({ ok: true, ignorado: `status_${lead.status}` })
  }

  // 5b. Pausa temporária manual via flag nas observações
  // Formato: [PAUSA_ATE:2026-04-13T17:00:00Z] — se now < data, ignora a mensagem
  if (lead.observacoes) {
    const m = lead.observacoes.match(/\[PAUSA_ATE:([^\]]+)\]/)
    if (m) {
      const ate = new Date(m[1])
      if (!Number.isNaN(ate.getTime()) && new Date() < ate) {
        console.log(`Lead ${lead.telefone} em pausa temporária até ${ate.toISOString()}`)
        return NextResponse.json({ ok: true, ignorado: 'pausa_temporaria', ate: ate.toISOString() })
      }
    }
  }

  // 5c. Atendimento automático / bot: o limite de tentativas agora é controlado pelo
  // contador [BOT_TROCAS:n] montado na seção de processamento da resposta (item 10).
  // Enquanto n < 10, a VictorIA segue TENTANDO furar o bot (status INTERESSADO, não
  // é ignorado aqui). Ao atingir 10, o próprio fluxo força BOT_DETECTADO (que entra
  // em STATUS_IGNORAR) e agenda um follow-up de reativação.

  // 6. Lead com cadastro finalizado — avisa Aldo+Nei e encerra.
  if (STATUS_ALERTA_E_ENCERRA.includes(lead.status)) {
    const alerta =
      `⚠️ *${lead.nome}* (${lead.telefone}) respondeu após cadastro completo.\n` +
      `Mensagem: "${conteudo}"\n\nAcompanhe no Evo Talks.`
    if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, alerta)
    if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, alerta)
    return NextResponse.json({ ok: true, ignorado: 'cadastro_ja_completo' })
  }

  // 7. Idempotência — se o mesmo mId (messageid do WhatsApp) já foi salvo,
  // é retry do Evo Talks de um webhook que já processamos. Ignoramos.
  if (mId && (await mensagemMidExiste(mId))) {
    console.log(`Lead ${lead.telefone}: mId ${mId} já processado, ignorando retry`)
    return NextResponse.json({ ok: true, ignorado: 'mid_duplicado' })
  }

  // 7a. LAÇO com robô da loja (Aldo 21/10/2026) — regra determinística em lib/laco-bot-calc.ts, independente
  // de a VictorIA perceber o bot (em 21/10 ela respondeu 77 vezes em 46 min a um bot de IA; o contador
  // [BOT_TROCAS] só conta quando ELA marca atendimento_automatico_detectado). ≥35 respostas dela na última
  // hora, ou a mesma frase do lojista 6+ vezes, = corta: não chama o modelo, não envia, pausa o lead 24h e,
  // se ele ainda não é cliente, vira BOT_DETECTADO (stage 69). Humano mais intenso medido: 23 respostas/h.
  {
    const desde = new Date(Date.now() - JANELA_MIN * 60_000).toISOString()
    const { data: janela } = await supabaseAdmin
      .from('sdr_mensagens')
      .select('direcao, conteudo, template_hsm, enviado_em')
      .eq('lead_id', lead.id)
      .gte('enviado_em', desde)
      .order('enviado_em', { ascending: false })
      .limit(400)
    const laco = detectarLaco((janela ?? []) as MsgJanela[])
    if (laco.laco) {
      const viraBot = STATUS_VIRA_BOT.has(lead.status)
      const patch: Record<string, unknown> = { observacoes: obsComLaco(lead.observacoes, laco), acionar_humano: false }
      if (viraBot) patch.status = 'BOT_DETECTADO'
      await supabaseAdmin.from('sdr_leads').update(patch).eq('id', lead.id)
      if (viraBot && lead.evotalks_opportunity_id) {
        try {
          await changeOpportunityStage(Number(lead.evotalks_opportunity_id), STAGES.BOT_DETECTADO)
          await addOpportunityNote(Number(lead.evotalks_opportunity_id), `Laço com robô da loja cortado pelo sistema (${laco.respostas} respostas da VictorIA em ${JANELA_MIN} min, motivo ${laco.motivo}). Sem acesso a humano.`)
        } catch (err) {
          console.error(`[laco_bot] Erro ao mover opp #${lead.evotalks_opportunity_id} pra Bot Detectado:`, err)
        }
      }
      try {
        await supabaseAdmin.from('sdr_alertas').insert({
          tipo: 'laco_bot', entregue: false,
          mensagem: `🔁 Laço com robô cortado: ${lead.nome} (${lead.telefone}) — ${laco.respostas} respostas em ${JANELA_MIN} min, repetição ${laco.repeticaoMax}x, motivo ${laco.motivo}${viraBot ? ', lead → BOT_DETECTADO' : ', lead pausado 24h'}.`,
        })
      } catch (err) {
        console.error('[laco_bot] Erro ao registrar alerta:', err)
      }
      console.log(`[laco_bot] ${lead.telefone}: ${laco.motivo} (${laco.respostas} respostas, repetição ${laco.repeticaoMax}x) → ${viraBot ? 'BOT_DETECTADO' : 'pausa 24h'}, sem resposta`)
      return NextResponse.json({ ok: true, ignorado: 'laco_bot', motivo: laco.motivo, respostas: laco.respostas, repeticao: laco.repeticaoMax, status: viraBot ? 'BOT_DETECTADO' : lead.status })
    }
  }

  // 7b. Lojista que DESISTIU ("vamos dar uma segurada, depois eu chamo") e voltou a escrever (Aldo 08/10/2026):
  // reabre na etapa em que estava — foi ele quem disse que voltaria. Ver lib/desistencia.ts.
  // Fica DEPOIS da idempotência (retry do Evo não reabre) e NÃO reabre com aceno ("obrigado", 👍), com
  // reprocessamento interno nem nas primeiras 12h (a resposta à despedida não é retomada) — esses caem no
  // "status final" abaixo e ficam sem resposta, como qualquer DESCARTADO.
  {
    const volta = statusDeVolta(lead.status, lead.observacoes)
    const quando = Date.parse((lead.observacoes ?? '').match(/\[DESISTIU:[A-Z_]+:([^\]]+)\]/)?.[1] ?? '')
    const recente = Number.isFinite(quando) && Date.now() - quando < 12 * 3600e3
    const reprocesso = req.headers.get('x-auto-reprocess') === 'true'
    if (volta && !recente && !reprocesso && !ehSoReconhecimento(conteudo)) {
      const obsVolta = obsDaVolta(lead.observacoes, new Date())
      await supabaseAdmin.from('sdr_leads').update({ status: volta, observacoes: obsVolta }).eq('id', lead.id)
      console.log(`[desistencia] ${lead.telefone}: voltou a falar — reaberto em ${volta}`)
      lead.status = volta as typeof lead.status
      lead.observacoes = obsVolta
      try {
        const aviso = `🔁 *${lead.nome}* (${lead.telefone}) tinha desistido e voltou a falar — reaberto em ${volta}, a VictorIA segue a conversa.\nMensagem: "${String(conteudo).slice(0, 200)}"`
        if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, aviso)
        if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, aviso)
      } catch (err) {
        console.error('[desistencia] aviso de retorno falhou:', err)
      }
    }
  }

  if (statusDeVolta(lead.status, lead.observacoes)) {
    // desistente que não reabriu (aceno, < 12h, reprocesso): fica quieto como qualquer DESCARTADO
    return NextResponse.json({ ok: true, ignorado: `status_${lead.status}` })
  }

  // 7c. DESCARTADO (não desistente) que voltou a escrever — Aldo 18/11/2026. Regra em lib/desistencia.ts.
  if (lead.status === 'DESCARTADO') {
    const acao = retornoDeDescartado(lead.observacoes, ehSoReconhecimento(conteudo), req.headers.get('x-auto-reprocess') === 'true')
    if (acao === 'ignorar') return NextResponse.json({ ok: true, ignorado: 'status_DESCARTADO' })
    if (acao === 'avisar') {
      // descarte MANUAL: a VictorIA não responde, mas a fala fica guardada (o painel mostra) e o time é avisado
      // 1× a cada 24h por lead, com o caminho pra reativar.
      await saveMensagem(lead.id, 'in', conteudo?.trim() || '[mídia/anexo sem texto]', undefined, mId || null)
      try {
        const chave = `descartado_voltou:${lead.id}`
        const { data: ja } = await supabaseAdmin.from('sdr_avisos_chave').select('ultimo_aviso').eq('chave', chave).maybeSingle()
        if (!ja || Date.now() - Date.parse(ja.ultimo_aviso) > 24 * 3600e3) {
          await supabaseAdmin.from('sdr_avisos_chave').upsert({ chave, ultimo_aviso: new Date().toISOString() }, { onConflict: 'chave' })
          const aviso = `🔔 *${lead.nome}* (${lead.telefone}) foi DESCARTADO manualmente e voltou a escrever. A VictorIA NÃO respondeu.\nMensagem: "${String(conteudo).slice(0, 200)}"\n\nPra ela assumir: abra o lead no painel e clique em *↺ Reativar* — ela responde essa mensagem na hora.`
          if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, aviso)
          if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, aviso)
        }
      } catch (err) {
        console.error('[descartado-voltou] aviso falhou:', err)
      }
      return NextResponse.json({ ok: true, ignorado: 'descartado_manual_voltou', mensagem_salva: true })
    }
    // descarte AUTOMÁTICO: reabre e segue o fluxo normal — a VictorIA responde neste mesmo turno.
    const obsNova = obsReabertoAuto(lead.observacoes, new Date())
    await supabaseAdmin.from('sdr_leads').update({ status: 'INTERESSADO', observacoes: obsNova }).eq('id', lead.id)
    console.log(`[descartado-voltou] ${lead.telefone}: descarte automático, voltou a falar — reaberto em INTERESSADO`)
    lead.status = 'INTERESSADO' as typeof lead.status
    lead.observacoes = obsNova
    try {
      const aviso = `🔁 *${lead.nome}* (${lead.telefone}) estava descartado por falta de resposta e voltou a falar — reaberto em Interessado, a VictorIA segue a conversa.\nMensagem: "${String(conteudo).slice(0, 200)}"\n\nSe o card dele no Evo estiver fora do funil da AIVA, mova pra Interessado.`
      if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, aviso)
    } catch (err) {
      console.error('[descartado-voltou] aviso de reabertura falhou:', err)
    }
  }


  // Auto-reprocess (interno) ja salvou a msg em sdr_mensagens antes de chamar
  // este webhook — pular o save abaixo evita linha duplicada com mesmo conteudo
  // e mId=null. O processamento Claude segue normal.
  const isAutoReprocess = req.headers.get('x-auto-reprocess') === 'true'

  if (!isAutoReprocess) {
    // Salva mensagem recebida imediatamente (antes do lock), já com o mId
    // pra travar futuros retries via índice UNIQUE.
    //
    // NUNCA gravar conteúdo vazio (bug 14/07 — lead Gfourr): mídia/reação sem
    // corpo virava uma linha 'in' vazia; no turno seguinte ela entrava no
    // histórico como user message "" e a Claude API rejeitava com 400
    // ("user messages must have non-empty content") em TODAS as voltas — o lead
    // ficava preso no fallback pra sempre. Marcador legível no lugar do vazio.
    const conteudoSalvar = conteudo?.trim() || '[mídia/anexo sem texto]'
    await saveMensagem(lead.id, 'in', conteudoSalvar, undefined, mId || null)
  }

  // 7b. Tenta adquirir lock de processamento exclusivo deste lead
  // Evita que 4 webhooks paralelos (rajada) rodem Claude simultaneamente e se atropelem.
  const gotLock = await acquireWebhookLock(lead.id, 60)
  if (!gotLock) {
    console.log(`Lead ${lead.telefone}: lock ocupado, mensagem acumulada`)
    return NextResponse.json({ ok: true, ignorado: 'lock_ocupado_msg_salva' })
  }

  // Daqui em diante, qualquer return precisa liberar o lock via finally.
  let respostaFinal: { novo_status: string } | null = null
  try {
    // 7c. RE-FETCH do lead pos-lock — defesa contra race conditions.
    // O lead foi lido inicialmente la na linha ~167 (antes do lock). Se um
    // webhook paralelo processou uma rajada antes deste, ele ja pode ter:
    //  - Criado a oportunidade no Evo (evotalks_opportunity_id setado)
    //  - Atualizado status (INTERESSADO -> PRE_APROVACAO)
    //  - Mudado nome via nome_varejo coletado
    // Sem o re-fetch, criariamos opp duplicada porque o local `lead` ta stale.
    const leadFresh = await getLeadByTelefone(lead.telefone)
    if (leadFresh) {
      lead = leadFresh
    }

    // 7d. Debounce — espera 7s pra capturar qualquer mensagem adicional da rajada.
    // Leads frequentemente mandam 2-3 msgs em sequência rápida (<5s entre elas).
    // Com 7s de espera, a maioria dos bursts já chegou ao DB antes de chamar o Claude.
    await new Promise((r) => setTimeout(r, 7000))

    // Loop de reprocessamento: se novas mensagens 'in' chegarem durante o
    // processamento (após o debounce), roda outra volta pra não deixar órfãs.
    let iteracao = 0
    const MAX_ITERACOES = 3
    while (iteracao < MAX_ITERACOES) {
      iteracao++
      const loopStart = new Date().toISOString()

    // 8a. Sync de mensagens manuais do Nei via Evo Talks API
    //
    // A Evo Talks NÃO dispara webhook fromMe pra mensagens manuais (Nei
    // respondendo via painel ou WhatsApp Business). Resultado: VictorIA
    // não vê o que Nei disse e perde contexto.
    //
    // Solução: antes de buscar o histórico do Supabase, consulta /int/getChatMessages
    // pra trazer as últimas msgs OUT (direction=3) do chat. Insere no Supabase
    // como direcao='out' template_hsm='manual_humano' as que ainda não estão lá.
    if (lead.evotalks_chat_id) {
      try {
        const evoMsgs = await getChatMessages(Number(lead.evotalks_chat_id), 20)
        const evoOuts = evoMsgs
          .filter(m => m.direction === 3 && (m.message?.trim() ?? ''))
          .sort((a, b) => a.messagetimestamp - b.messagetimestamp) // mais antigas primeiro

        if (evoOuts.length > 0) {
          // Pega últimos 20 OUTs do Supabase pra dedup por conteúdo
          const { data: dbOuts } = await supabaseAdmin
            .from('sdr_mensagens')
            .select('conteudo')
            .eq('lead_id', lead.id)
            .eq('direcao', 'out')
            .order('enviado_em', { ascending: false })
            .limit(50)
          const dbContents = new Set((dbOuts ?? []).map(m => (m.conteudo ?? '').trim()))

          // Cutoff: só sincroniza msgs das últimas 48h (evita ressuscitar
          // mensagens muito antigas que já são irrelevantes pro contexto)
          const cutoffSec = Math.floor((Date.now() - 48 * 60 * 60 * 1000) / 1000)

          let sincronizadas = 0
          for (const evoMsg of evoOuts) {
            const content = (evoMsg.message ?? '').trim()
            if (!content) continue
            if (evoMsg.messagetimestamp < cutoffSec) continue
            if (dbContents.has(content)) continue
            await supabaseAdmin.from('sdr_mensagens').insert({
              lead_id: lead.id,
              direcao: 'out',
              conteudo: content,
              template_hsm: 'manual_humano',
              enviado_em: new Date(evoMsg.messagetimestamp * 1000).toISOString(),
            })
            dbContents.add(content)
            sincronizadas++
          }
          if (sincronizadas > 0) {
            console.log(`[sync_evo] Lead ${lead.telefone}: ${sincronizadas} msg(s) manuais sincronizadas da Evo Talks`)
          }
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err)
        console.error(`[sync_evo] Falha ao sincronizar msgs do lead ${lead.telefone}:`, errMsg)
        // Não bloqueia o webhook — segue com o histórico do Supabase mesmo sem sync
      }
    }

    // 8. Busca histórico (inclui as msgs que chegaram durante o debounce),
    // remove marcadores internos ([Template X enviado]) que confundem a VictorIA,
    // e deduplica rajadas de 'in' consecutivas idênticas.
    // 20 mensagens (auditoria 10/11/2026: mediana 1 msg/lead em 14 d, p90 = 7; regra vem dos marcadores, não do histórico)
    const historicoRaw = await getMensagens(lead.id, 20)
    const historico = dedupConsecutiveIn(stripInternalMarkers(historicoRaw))

    // Usa a última mensagem 'in' como conteúdo efetivo (pode ser diferente da que
    // chegou neste request se o burst trouxe algo mais recente)
    const ultimaInNoHistorico = [...historico].reverse().find((m) => m.direcao === 'in')
    const conteudoEfetivo = ultimaInNoHistorico?.conteudo ?? conteudo

    // Extrai dados já coletados de turns anteriores (podem não estar mais no
    // histórico se a conversa passou de 30 msgs). Injetados no prompt pra
    // evitar que a VictorIA re-pergunte o que o lead já respondeu.
    const dadosAcumulados = parseDadosAcumulados(lead.observacoes ?? null)

    // 8b. Caminho 2 — Reforço de avisos pendentes
    // Quando o lead respondeu pela primeira vez após o stage 49/50/70 ter sido
    // movido com a janela 24h fechada, reenvia os avisos que ficaram apenas
    // queued no painel da Evo Talks (não chegaram ao WhatsApp na hora).
    // A janela agora está aberta porque o lead acabou de responder.
    //
    // - AVISO_49_PENDENTE: lista os 5 dados que faltam coletar (Fase 3)
    // - AVISO_50_PENDENTE: reforço cadastro CAF + biometria facial
    // - AVISO_70_PENDENTE: link Meet+calendário, Drive, acessos (fluxo 27/08)
    const obs = lead.observacoes ?? ''
    const aviso49Pendente = obs.includes('[AVISO_49_PENDENTE')
    const aviso50Pendente = obs.includes('[AVISO_50_PENDENTE')
    const aviso70Pendente = obs.includes('[AVISO_70_PENDENTE')
    const aviso70KitPendente = obs.includes('[AVISO_70KIT_PENDENTE')
    if (aviso49Pendente || aviso50Pendente || aviso70Pendente || aviso70KitPendente) {
      try {
        const nomeContato = normalizaNome(lead.nome) || 'Lojista'
        const msgsPraReenviar: string[] = []
        // agenda oficial do portal AIVA (só busca se algum aviso de treinamento/kit for reenviado)
        const turmas = aviso70Pendente || aviso70KitPendente ? (await proximasTurmas(3)).turmas : []
        // acesso do sócio pedido e não enviado: os textos fixos não podem prometer
        // que o login "chega automático" (revisor 16/09)
        const senhaPendente = obs.includes('[ONB_ETAPA:aguardando_aiva') ? 'sem_loja' as const : obs.includes('[SENHA_PENDENTE_DESDE:')
        if (aviso49Pendente) {
          msgsPraReenviar.push(buildAvisoColetandoComplementoMsg(nomeContato))
        }
        // Portal já passou do formulário: reenviar "preencha o cadastro" contradiria a
        // VictorIA no mesmo turno. A guarda olha a ETAPA REAL ([ONB_ETAPA], espelho a
        // cada 15 min) — o [BIOMETRIA_LINK] sozinho não serve: ele some quando a selfie
        // é aprovada e a loja fica esperando a AIVA (achado 18/09). A flag é limpa do
        // mesmo jeito abaixo (revisor 16/09).
        if (aviso50Pendente && !obs.includes('[BIOMETRIA_LINK:') && !/\[ONB_ETAPA:(biometria|aguardando_aiva)/.test(obs)) {
          msgsPraReenviar.push(buildAvisoCadastroMsg(nomeContato))
        }
        if (aviso70Pendente) {
          msgsPraReenviar.push(...buildAvisoTreinamentoMsgs(turmas, senhaPendente))
        }
        if (aviso70KitPendente) {
          msgsPraReenviar.push(buildKitPosFechamentoMsg(nomeContato, turmas, senhaPendente))
        }
        for (const msg of msgsPraReenviar) {
          try {
            await sendText(lead.telefone, msg, lead.evotalks_chat_id)
            await saveMensagem(lead.id, 'out', msg)
            await new Promise(r => setTimeout(r, 500)) // pequena pausa entre msgs
          } catch (sendErr) {
            console.error(`[Caminho2] Falha ao reenviar aviso pra ${lead.telefone}:`, sendErr)
          }
        }
        // Limpa as flags após o reforço (idempotência)
        const obsLimpa = obs
          .replace(/\[AVISO_49_PENDENTE:[^\]]+\]\s*/g, '')
          .replace(/\[AVISO_50_PENDENTE:[^\]]+\]\s*/g, '')
          .replace(/\[AVISO_70_PENDENTE:[^\]]+\]\s*/g, '')
          .replace(/\[AVISO_70KIT_PENDENTE:[^\]]+\]\s*/g, '')
          .trim()
        await supabaseAdmin
          .from('sdr_leads')
          .update({ observacoes: obsLimpa || null })
          .eq('id', lead.id)
        lead.observacoes = obsLimpa
        console.log(`[Caminho2] Lead ${lead.telefone}: ${msgsPraReenviar.length} aviso(s) reforçado(s) (flags limpas)`)
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err)
        console.error(`[Caminho2] Erro ao processar reforço de avisos pra ${lead.telefone}:`, errMsg)
      }
    }

    // 8b². GUIA DE VENDAS — link clicável e encaminhável (pedido do Aldo 2026-07-31)
    // O HSM do guia leva a URL como TEXTO (parâmetro de template não vira link
    // no WhatsApp). Na PRIMEIRA resposta do lojista após receber o aviso
    // ([GUIA_VENDAS_ENVIADO] sem [GUIA_LINK_OK]), manda uma mensagem separada
    // só com o link — clicável e pronta pro dono encaminhar pra equipe.
    {
      const obsGuia = lead.observacoes ?? ''
      if (obsGuia.includes('[GUIA_VENDAS_ENVIADO') && !obsGuia.includes('[GUIA_LINK_OK]')) {
        try {
          const msgGuia =
            `🎓 *Treinamento de Vendas no Crediário — AIVA × Track*\n` +
            `👉 https://sdr-aiva.vercel.app/treinamento-vendas.html\n\n` +
            `Encaminha essa mensagem pra sua equipe estudar — no final tem prova e certificado pra cada vendedor! 😉`
          await sendText(lead.telefone, msgGuia, lead.evotalks_chat_id)
          await saveMensagem(lead.id, 'out', msgGuia)
          const novaObsGuia = `${obsGuia.trim()} [GUIA_LINK_OK]`.trim()
          await supabaseAdmin.from('sdr_leads').update({ observacoes: novaObsGuia }).eq('id', lead.id)
          lead.observacoes = novaObsGuia
          console.log(`[GUIA_VENDAS] Link encaminhável enviado pra ${lead.telefone}`)
        } catch (err) {
          console.error(`[GUIA_VENDAS] Falha ao enviar link pra ${lead.telefone}:`, err)
        }
      }
    }

    // (8b³ removido em 2026-08-24: reforço/destrave de QSA existiam só pra
    // reverter a trava — sem trava, não há o que destravar.)
    const conteudoParaClaude = conteudoEfetivo

    // 8c. Detector de ERRO DE PORTAL (curadoria 2026-07-27)
    // Lead pós-cadastro relatando erro/travamento no portal UME (biometria,
    // "sistema pede sócio", senha incorreta, link quebrado...) → alerta 🛠
    // imediato pro time. A VictorIA não resolve erro de sistema — sem esse
    // alerta a queixa morria na conversa. Cooldown de 24h por lead (sdr_alertas).
    const STATUS_POS_CADASTRO = ['CADASTRO_RECEBIDO', 'EM_ANALISE_AIVA', 'TREINAR', 'LOGIN', 'LOJA_FINALIZADA_E_VENDENDO']
    // Loja BLOQUEADA POR LIMITE DE ORIGINAÇÃO na AIVA (Aldo 06/10/2026 — Ajucelulares ouvia "registrei pro
    // time verificar o que travou"). Lido ANTES do detector de erro: com a causa conhecida, "minha conta
    // travou" não pede print nem abre chamado de ERRO DE PORTAL (revisor). Falha na leitura não cala a VictorIA.
    let bloqueioLimite: string | null = null
    if (['TREINAR', 'LOGIN', 'LOJA_FINALIZADA_E_VENDENDO'].includes(lead.status)) {
      const b = await bloqueioDoLead(lead.id, lead.observacoes, [String(dadosAcumulados?.cnpj_matriz ?? '')])
      if (b) bloqueioLimite = blocoPromptBloqueio(b)
    }
    let instrucaoPedirPrint = ''
    if (STATUS_POS_CADASTRO.includes(lead.status) && conteudoEfetivo) {
      const txt = conteudoEfetivo
      // "erro"/travou/biometria sozinhos já bastam; "não consigo/funciona" só
      // conta se vier com contexto de portal (evita falso positivo tipo
      // "não consigo nesse horário" falando do treinamento).
      const erroForte = /\berro\b|travou|travando|senha incorreta|biometria|\bbug\b/i.test(txt)
      const naoConsigo = /n[ãa]o (?:consigo|consegui|t[ôo] conseguindo|est(?:ou|á) conseguindo|funciona|deixa)/i.test(txt)
      const contextoPortal = /cadastr|acess|login|senha|entrar|sistema|\bsite\b|\bapp\b|aplicativo|painel|plataforma|foto|finalizar|avan[çc]ar|\blink\b/i.test(txt)

      // ALGO QUE NÃO CHEGA (Carlos Celulares 11/08/2026): "o SMS não está chegando"
      // não tem "erro" nem "não consigo", então passava batido — e é queixa de
      // sistema igual às outras: a biometria não conclui sem o SMS.
      const naoChega =
        /n[ãa]o (?:chegou|chega|est[áa] chegando|recebi|recebo|veio|vem)/i.test(txt) &&
        // Em CADASTRO_RECEBIDO "o link não chegou" NÃO é erro de portal: o link do cadastro ainda nem foi enviado
        // (loja só pré-aprovada). Pedir print ali contradiz o bloco de fase, que manda dizer que o link chega por aqui.
        (lead.status === 'CADASTRO_RECEBIDO' ? /\bsms\b|c[óo]digo|e-?mail|acesso|senha|biometria|token/i : /\bsms\b|c[óo]digo|\blink\b|e-?mail|acesso|senha|biometria|token/i).test(txt)

      // FINANCEIRO / REPASSE (Conecta Cell 10-11/08/2026): repasse de venda que
      // não caiu é reclamação de sistema pro lojista — some no chat se não virar
      // chamado. Foi o caso que escalou até ameaça de parar de vender.
      // "prazo" sozinho fica de fora: "Qual o prazo de pagamento?" é pergunta, não
      // queixa — precisa de sinal explícito de atraso/não-recebimento.
      // prêmio da campanha de boas-vindas não pago é dúvida de campanha, não erro de repasse (09/10/2026)
      const financeiro = !/pr[êe]mio|campanha|b[ôo]nus/i.test(txt) &&
        /repasse|pagamento|transfer[êe]ncia|dep[óo]sito/i.test(txt) &&
        /n[ãa]o (?:caiu|recebi|foi|chegou|pagou|veio)|atras|pendente|ultrapass|sem retorno|n[ãa]o consta/i.test(txt)

      // RECLAMAÇÃO DE APROVAÇÃO (Tech Point 07/08/2026: "Não aprovou nada").
      // Regra deliberadamente estreita — na amostra de 6 semanas, a maioria das
      // frases com "não aprova" era PERGUNTA sobre a política ("não aprova MEI?",
      // "aprova negativado?"), não queixa. Por isso três travas juntas:
      //   1. só loja que JÁ está vendendo (quem ainda nem operou não tem o que reclamar);
      //   2. pergunta não conta (termina em "?");
      //   3. exige resultado ruim explícito — nada/ninguém/nenhum/só reprova.
      const reclamacaoAprovacao =
        lead.status === 'LOJA_FINALIZADA_E_VENDENDO' &&
        !/\?\s*$/.test(txt.trim()) &&
        /n[ãa]o (?:aprov(?:a|ou|aram)|passou|passa) (?:nada|ningu[ée]m|nenhum|nenhuma)|nenhuma aprova|nunca aprova|s[óo] (?:reprova|recusa|nega)|clientes? n[ãa]o (?:aprova|aprovam|aprovou)|aprova[çc][ãa]o (?:muito )?baixa|reprov(?:ou|a) (?:tudo|todos)|recus(?:ou|a) (?:tudo|todos)/i.test(txt)

      // TRAVA/DESBLOQUEIO DE APARELHO (Center Celulares 08/09/2026): "retirar a
      // trava de um celular", "destravar", "desbloquear o aparelho" NÃO é chamado
      // nosso — só o Live Chat da plataforma destrava (regra do Aldo). Sem isso o
      // "travou" abria chamado pro Nei e a VictorIA prometia "cobrar o time".
      const travaAparelho = /(retirar|tirar|remover|liberar) a trava|destrav|desbloque(?:ar|io|ia)/i.test(txt)

      // CATÁLOGO / PREÇO / LISTA DE APARELHOS da plataforma (HCELL 18/09/2026): "os valores
      // estão diferentes", "não consigo editar o catálogo", "tirar aparelhos que não vendo"
      // casava naoConsigo+contextoPortal → print "pro time ver" + chamado pro Nei — e
      // ninguém da Track altera isso (Aldo 21/09). É configuração da AIVA, só o Live
      // Chat. Fica FORA do print e do chamado, como travaAparelho.
      const configCatalogo = /cat[áa]logo|ajuste de (?:aparelho|valor|pre[çc]o)|aparelhos? e valores|valores? e aparelhos?|tabela de (?:aparelho|pre[çc]o)|(?:pre[çc]o|valor)(?:es)? (?:d[oe]s?|no|do) (?:aparelho|sistema|modelo)|(?:tirar|remover|excluir) (?:os |uns )?(?:aparelho|modelo)|(?:aparelho|modelo)s? (?:que|q) (?:eu )?n[ãa]o vendo|editar (?:os )?(?:cadastro|aparelho|modelo)s? (?:d[oe]s? )?(?:aparelho|modelo)?/i.test(txt)

      // Senha de VENDEDOR que não chegou por SMS (regra do Edu/AIVA 14/09): NÃO é
      // erro de sistema — o prazo é de até 2 dias e a mensagem costuma cair no
      // SPAM do SMS. Pedir print de um SMS que não chegou não faz sentido, e abrir
      // chamado antes da checagem do spam contraria a regra. Fica FORA do print e
      // do chamado, como travaAparelho.
      const senhaUsuarioSms =
        /n[ãa]o (?:chegou|chega|recebi|recebeu|veio|vem)/i.test(txt) &&
        /senha|acesso|login|usu[áa]rio/i.test(txt) &&
        /\bsms\b|vendedor|funcion[áa]ri|colaborador|usu[áa]rio|equipe|cadastrar\s*\/?\s*remover/i.test(txt)

      // 📸 REGRA DO PRINT (Aldo 08/09/2026): qualquer erro relatado → a VictorIA
      // pede o print da tela, se ainda não veio nesta conversa. Determinístico
      // (instrução injetada no turno), pra não depender só do prompt. O print
      // fica em sdr_mensagens ([LEAD_ENVIOU_IMAGEM:id]) e aparece no chamado.
      // travaAparelho fica FORA: desbloqueio é só Live Chat — não há time nosso
      // pra ver print, e pedir "assim o time vê" reabriria o caso Center Celulares.
      const naoAbre = /n[ãa]o (?:abre|abriu|carrega|carregou)/i.test(txt)
      // `biometria_negada` fica FORA (19/10/2026): ali o bloco "BIOMETRIA REPROVADA" manda ⛔ NÃO
      // pedir print e pedir foto do documento. O gatilho realista — "não consigo, o link não abre" —
      // caía direto aqui e mandava pedir print "ANTES de qualquer orientação", o oposto do bloco.
      // Mesma leitura de [ONB_ETAPA] que o chamador do Claude faz mais abaixo.
      const bioNegada = /\[ONB_ETAPA:biometria_negada/.test(lead.observacoes ?? '')
      const relatouErro = !bloqueioLimite && !senhaUsuarioSms && !configCatalogo && !bioNegada && (erroForte || naoChega || financeiro || reclamacaoAprovacao || (naoConsigo && contextoPortal) || (naoAbre && contextoPortal))
      const temPrintRecente = !!imagemPraClaude || historico.slice(-10).some((m) => m.direcao === 'in' && /\[LEAD_ENVIOU_IMAGEM/.test(m.conteudo))
      if (relatouErro && !temPrintRecente) {
        instrucaoPedirPrint =
          'O lojista acabou de relatar um ERRO/TRAVA e ainda NÃO mandou print nesta conversa. Na sua resposta, PEÇA o print da tela com a mensagem de erro (ex.: "me manda um print da tela com o erro? assim o time vê exatamente o que apareceu") ANTES de qualquer orientação. Não prometa resolver.'
      }

      // "não abre/carrega" com contexto de portal também vira chamado (Aldo: qualquer
      // erro) — assim o print pedido tem onde ficar guardado no painel.
      if (!bloqueioLimite && !travaAparelho && !senhaUsuarioSms && !configCatalogo && (erroForte || naoChega || financeiro || reclamacaoAprovacao || (naoConsigo && contextoPortal) || (naoAbre && contextoPortal))) {
        try {
          const cutoff24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
          const { data: jaAlertou } = await supabaseAdmin
            .from('sdr_alertas')
            .select('id')
            .like('mensagem', '%ERRO DE PORTAL%')
            .like('mensagem', `%${lead.telefone}%`)
            .gte('criado_em', cutoff24h)
            .limit(1)
            .maybeSingle()
          if (!jaAlertou) {
            const alerta =
              `🛠 *POSSÍVEL ERRO DE PORTAL/SISTEMA*\n\n` +
              `🏪 ${lead.nome}\n` +
              `📞 ${lead.telefone}\n` +
              `📌 Status: ${lead.status}\n\n` +
              `💬 "${txt.slice(0, 300)}"\n\n` +
              `Se for erro do portal UME, abrir chamado com a AIVA (Eduardo).`
            if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, alerta)
            if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, alerta)
            console.log(`[ERRO_PORTAL] Alerta disparado pra ${lead.telefone} (status ${lead.status})`)
            // Aba "Chamados" da planilha (pedido do Aldo 2026-08-05): registro
            // formal do problema pro Edu/Nei resolverem (coluna Resolvido = X
            // manual). Mesmo dedupe de 24h do alerta — 1 chamado por queixa.
            // O "Problema Relatado" é um RESUMO gerado da conversa (a frase
            // crua do lojista — "tá dando erro" — não diz nada); se o resumo
            // falhar, cai na frase crua.
            try {
              const cnpjChamado =
                String(dadosAcumulados?.cnpj_matriz ?? '').replace(/\D/g, '') ||
                ((lead.observacoes ?? '').match(/cnpj_matriz=(\d{14})/)?.[1] ?? '')
              let problemaResumo = ''
              try {
                problemaResumo = await resumirProblemaChamado(historico, lead.status)
              } catch (errRes) {
                console.error(`[ERRO_PORTAL] Resumo do chamado falhou pra ${lead.telefone}:`, errRes)
              }
              await registrarChamado({
                loja: lead.nome,
                telefone: lead.telefone,
                cnpj: cnpjChamado || null,
                problema: (problemaResumo || txt).slice(0, 400),
              })
              // Espelho gerenciável no banco (regra 03/09): alimenta os cards
              // "🛠 Chamados abertos" do pipeline e do CS, com botão Resolver.
              await supabaseAdmin.from('sdr_chamados').insert({
                lead_id: lead.id,
                loja: lead.nome,
                telefone: lead.telefone,
                cnpj: cnpjChamado || null,
                status_lead: lead.status,
                problema: (problemaResumo || txt).slice(0, 400),
                status: 'aberto',
              })
              console.log(`[ERRO_PORTAL] Chamado registrado (planilha + sdr_chamados) pra ${lead.telefone}`)
            } catch (errCh) {
              console.error(`[ERRO_PORTAL] Falha ao registrar chamado pra ${lead.telefone}:`, errCh)
            }
          }
        } catch (err) {
          console.error(`[ERRO_PORTAL] Falha no detector pra ${lead.telefone}:`, err)
        }
      }
    }

    // 8d. Detector de LOJA FINALIZADA SEM OPERAR (curadoria 2026-07-27)
    // Loja na etapa final do funil revelando que NUNCA operou ("não tenho
    // login", "ainda não vendemos", "não começamos") → alerta 🚩 pro time
    // reclassificar o card e destravar. Cooldown de 7 dias por lead.
    if (lead.status === 'LOJA_FINALIZADA_E_VENDENDO' && conteudoEfetivo) {
      const semOperar =
        /(?:ainda\s+)?n[ãa]o\s+(?:vendi|vendemos|come[çc](?:ei|amos|ou)|iniciamos|operamos|opero)|nenhuma venda|sem vender|n[ãa]o (?:recebi|tenho|chegou) (?:o |a |meu )?(?:login|acesso|senha|c[óo]digo)|aguardando (?:o |a )?(?:acesso|login|libera[çc][ãa]o)|n[ãa]o (?:fiz|fizemos|participei) (?:o |do )?treinamento/i
          .test(conteudoEfetivo)
      if (semOperar) {
        try {
          const cutoff7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
          const { data: jaAlertou } = await supabaseAdmin
            .from('sdr_alertas')
            .select('id')
            .like('mensagem', '%LOJA FINALIZADA SEM OPERAR%')
            .like('mensagem', `%${lead.telefone}%`)
            .gte('criado_em', cutoff7d)
            .limit(1)
            .maybeSingle()
          if (!jaAlertou) {
            const alerta =
              `🚩 *LOJA FINALIZADA SEM OPERAR*\n\n` +
              `🏪 ${lead.nome}\n` +
              `📞 ${lead.telefone}\n` +
              `📌 Etapa no funil: Loja Finalizada e Vendendo\n\n` +
              `💬 "${conteudoEfetivo.slice(0, 300)}"\n\n` +
              `A loja está na etapa final mas indica que ainda não opera. ` +
              `Verificar o que travou (acesso/treinamento) e reclassificar o card se preciso.`
            if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, alerta)
            if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, alerta)
            console.log(`[CHECK_VENDA] Loja finalizada sem operar detectada: ${lead.telefone}`)
          }
        } catch (err) {
          console.error(`[CHECK_VENDA] Falha no detector pra ${lead.telefone}:`, err)
        }
      }
    }

    // 8e. CHECK TREINAMENTO (Aldo 14/09/2026) — o lojista respondeu a pergunta
    // "já fez o treinamento?" que sai à tarde de cada dia de turma
    // (/api/sdr/check-treinamento). Avisa o Nei UMA vez por rodada de pergunta
    // pra ele mover o card: quem já treinou vai pra Login. A VictorIA segue
    // respondendo normalmente — este bloco só notifica, não muda status.
    if (lead.status === 'TREINAR' && conteudoEfetivo) {
      const obsCheck = lead.observacoes ?? ''
      const enviadoIso = obsCheck.match(/\[CHECK_TREINAMENTO:([^\]]+)\]/)?.[1]
      const enviadoMs = enviadoIso ? Date.parse(enviadoIso) : NaN
      const respondidoIso = obsCheck.match(/\[CHECK_TREINAMENTO_RESP:([^\]]+)\]/)?.[1]
      const respondidoMs = respondidoIso ? Date.parse(respondidoIso) : NaN
      // Só alerta se a pergunta saiu nos últimos 7 dias E ainda não avisamos
      // sobre ESTA rodada (o marcador de resposta é mais novo que o de envio).
      // 3 dias: a cadência é segunda/quinta, então a janela cobre a rodada
      // corrente sem transformar qualquer 'bom dia' da semana em alerta.
      const perguntaRecente = Number.isFinite(enviadoMs) && Date.now() - enviadoMs < 3 * 24 * 60 * 60 * 1000
      const jaAvisado = Number.isFinite(respondidoMs) && respondidoMs > enviadoMs
      // 17/09/2026 (Aldo): "ok" NAO e resposta. Antes qualquer mensagem carimbava
      // [CHECK_TREINAMENTO_RESP], o Nei era avisado de que ele "respondeu" e a
      // cadencia morria ali - sem ninguem saber se o lojista treinou. Um aceno
      // deixa tudo como esta: a VictorIA repergunta fechado no mesmo turno
      // (regra "OK" NAO E CONFIRMACAO DE FATO) e o proximo toque continua de pe.
      const soAceno = ehSoReconhecimento(conteudoEfetivo)
      if (perguntaRecente && !jaAvisado && soAceno) {
        console.log(`[CHECK_TREINAMENTO] ${lead.telefone} respondeu so "${conteudoEfetivo.slice(0, 20)}" - aceno, nao conta como resposta`)
      }
      if (perguntaRecente && !jaAvisado && !soAceno) {
        try {
          const alerta =
            `🎓 *RESPONDEU O CHECK DE TREINAMENTO*\n\n` +
            `🏪 ${lead.nome}\n` +
            `📞 ${lead.telefone}\n` +
            `📌 Etapa no funil: Treinar\n\n` +
            `💬 "${conteudoEfetivo.slice(0, 300)}"\n\n` +
            `Se ele confirmou o treinamento, mova o card pra *Login* no Evo. ` +
            `Se ainda não fez, a VictorIA já ofereceu a próxima turma (agenda do portal AIVA).`
          if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, alerta)
          const novaObs = respondidoIso
            ? obsCheck.replace(/\[CHECK_TREINAMENTO_RESP:[^\]]*\]/, `[CHECK_TREINAMENTO_RESP:${new Date().toISOString()}]`)
            : `${obsCheck} [CHECK_TREINAMENTO_RESP:${new Date().toISOString()}]`.trim()
          await supabaseAdmin.from('sdr_leads').update({ observacoes: novaObs }).eq('id', lead.id)
          lead.observacoes = novaObs // o remonte de observacoes lá embaixo parte daqui
          console.log(`[CHECK_TREINAMENTO] ${lead.telefone} respondeu — Nei avisado`)
        } catch (err) {
          console.error(`[CHECK_TREINAMENTO] Falha ao avisar o Nei sobre ${lead.telefone}:`, err)
        }
      }
    }

    // 9. Processa com Claude (VictorIA)
    // Passa o status atual pra Claude saber em qual fase do fluxo está
    // (Fase 1 = INTERESSADO, Fase 2 = PRE_APROVACAO, Fase 3 = INTERESSADO).
    // O produto determina o prompt: AIVA (default) ou TRIAGEM (lead inbound puro).
    let resposta
    // Teste A/B da 1ª resposta (lib/teste-abertura.ts, Aldo 28/09/2026): variante fixa
    // por lead; só vale quando é a 1ª fala da VictorIA a uma PESSOA nesta conversa.
    const testeAbertura =
      TESTE_ABERTURA_ATIVO && (lead.produto ?? 'AIVA') === 'AIVA' &&
      ehPrimeiraResposta({ status: lead.status, dados: dadosAcumulados, historico, mensagemEhAutomatica: ehRespostaAutomatica(conteudoEfetivo), observacoes: lead.observacoes })
        ? varianteAbertura(lead.id)
        : null
    // Números da loja no portal da AIVA (Aldo 02/10/2026): só pra loja que opera. Falha na
    // leitura não pode calar a VictorIA — sem números ela responde como sempre respondeu.
    // Régua de alerta (17/11/2026): bloco da loja que já recebeu aviso. NÃO entra com a loja bloqueada por limite
    // (o bloco do bloqueio proíbe dica e investigação). Com a régua, o bloco de NÚMEROS entra SEMPRE na variante
    // sem números (a régua diz "você não tem os números"; a linha 💰 da comissão continua vindo) — revisor 17/11.
    const blocoRegua = !bloqueioLimite && (lead.produto ?? 'AIVA') === 'AIVA' ? blocoPromptRegua(lead.observacoes, Date.now(), lead.status) : null
    let desempenhoLoja: string | null = null
    if (lead.status === 'LOJA_FINALIZADA_E_VENDENDO') {
      try {
        const r = await desempenhoDoLead(lead.id, lead.observacoes, [String(dadosAcumulados?.cnpj_matriz ?? '')])
        if (r) {
          // Números velhos não entram como atuais (17/11/2026): a coleta do portal morreu em 26/10 e não volta.
          // Semana fechada com mais de ~4 semanas = fonte parada → variante que proíbe citar número.
          const hojeBrt = diaBrtDe(Date.now())
          desempenhoLoja = blocoRegua || numerosCongelados(r.semanas[0]?.semana, hojeBrt) ? blocoPromptSemNumeros(r, hojeBrt) : blocoPromptDesempenho(r)
        }
      } catch (e) {
        console.error('[webhook] desempenho da loja:', e instanceof Error ? e.message : e)
      }
    }
    // LOJA NOVA DE OUTRA EMPRESA (19/11/2026): loja já ativa manda o CNPJ de OUTRA empresa (raiz diferente) →
    // o SISTEMA confere (Receita, base Odres/UME, cadastro na AIVA) e grava [LOJA_NOVA:…] ANTES do modelo,
    // pra VictorIA receber o bloco já neste turno. Mesma raiz (filial) segue como hoje. Falha = sem marcador.
    const lojaNovaTurno = new Map<string, Elegibilidade>()
    let instrucaoAtalho: string | null = null
    if ((STATUS_ABRE_FLUXO as readonly string[]).includes(lead.status)) {
      const leadIdLN = lead.id, statusLN = lead.status
      try {
        const cnpjsMsg = extrairCnpjs(conteudoEfetivo).filter((c) => cnpjDvValido(c))
        if (!cnpjsMsg.length && deveInstruirAtalho(conteudoEfetivo, lead.observacoes, Date.now())) instrucaoAtalho = instrucaoAtalhoLojaNova()
        if (cnpjsMsg.length) {
          const { data: regsLN, error: errRegs } = await supabaseAdmin.from('sdr_registros_cnpj').select('cnpj, tipo, status').eq('lead_id', leadIdLN)
          if (errRegs) throw new Error(`sdr_registros_cnpj: ${errRegs.message}`)
          const conferir = cnpjsParaConferir({
            status: statusLN, cnpjsMensagem: cnpjsMsg,
            cnpjsDoLead: [...(regsLN ?? []).map((r) => String(r.cnpj)), ...cnpjsDasObs(lead.observacoes)],
            contextoRepasse: await calcularContextoRepasse(leadIdLN, lead.observacoes ?? '', conteudoEfetivo),
            obs: lead.observacoes, agora: Date.now(),
            // linha só da captura (conferência que falhou não deixa marcador): reenvio confere de novo (Task 5, item 2)
            reconferiveis: reconferiveisDoLead(regsLN ?? [], lead.observacoes),
          })
          // uma busca de onboardings por turno, repartida entre os CNPJs (revisão 1, item 3)
          const onbsTurno = conferir.length ? onboardingsDoTurno() : null
          onbsTurno?.catch(() => { /* a rejeição chega pelo await em conferirLojaNova */ })
          for (const c of conferir) {
            const e = await conferirLojaNova(c, onbsTurno!)
            lead.observacoes = await gravarMarcadorLojaNova(leadIdLN, lead.observacoes, c, e)
            lojaNovaTurno.set(c, e)
            console.log(`[LOJA_NOVA_EMPRESA] ${lead.telefone}: ${c} → ${e.ok ? 'elegível' : e.motivo}`)
          }
        }
      } catch (err) {
        console.error(`[LOJA_NOVA_EMPRESA] conferência antes do modelo falhou para ${lead.telefone} — segue sem marcador:`, err instanceof Error ? err.message : err)
      }
    }
    try {
      const instrucaoTurno = [lead.instrucao_silvia, instrucaoPedirPrint, instrucaoAtalho].filter((s) => s && String(s).trim()).join('\n\n') || null
      resposta = await processarMensagem(
        conteudoParaClaude, historico, lead.nome, lead.status, lead.produto, dadosAcumulados, imagemPraClaude, instrucaoTurno, undefined, undefined,
        // cliente Track já ativo na AIVA (lote importado do portal 16/09): a FASE 4
        // normal cobraria formulário e mandaria link de onboarding pra quem já vende
        (lead.observacoes ?? '').includes('[IMPORTADO_PORTAL:'),
        // link do reconhecimento facial gravado pelo cron /api/sdr/biometria (portal em `biometria`)
        (lead.observacoes ?? '').match(/\[BIOMETRIA_LINK:([^\]\s]+)\]/)?.[1] ?? null,
        // acesso pedido à AIVA e senha ainda não enviada (cron /api/sdr/senha-pendente)
        (lead.observacoes ?? '').match(/\[SENHA_PENDENTE_DESDE:([^\]]+)\]/)?.[1] ?? null,
        // acesso JÁ enviado pela AIVA (mesmo cron) — "não recebi" aqui vira reenvio pelo painel
        (lead.observacoes ?? '').match(/\[SENHA_ENVIADA:([^\]]+)\]/)?.[1] ?? null,
        // cadastro ainda aberto no portal (espelho): quem não concluiu não tem senha pra receber
        (lead.observacoes ?? '').match(/\[ONB_ETAPA:([^:\]]+)/)?.[1] ?? null,
        // reenvio de senha JÁ pedido por nós — sem isso ela reprometeria a cada "não chegou"
        (lead.observacoes ?? '').match(/\[SENHA_REENVIADA:([^\]]+)\]/)?.[1] ?? null,
        testeAbertura,
        desempenhoLoja,
        (lead.observacoes ?? '').includes('[PRE_CAD_NAO_CHEGOU:'),
        // + campanha de boas-vindas (placar gravado pela /campanha-ativacao — lib/campanha-ativacao-calc.ts)
        [bloqueioLimite, !bloqueioLimite && ['TREINAR', 'LOGIN', 'LOJA_FINALIZADA_E_VENDENDO'].includes(lead.status) ? blocoPromptCampanha(lead.observacoes) : null, blocoPromptTickets(lead.observacoes), blocoPromptLojaNova(lead.observacoes), blocoRegua].filter(Boolean).join('\n\n') || null,
      )
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err)
      const errStack = err instanceof Error ? err.stack : undefined
      console.error('Erro ao processar com Claude:', errMsg, errStack)

      // ── Retry bounded: erro transitório da Claude se recupera sozinho ──
      // Conta tentativas em observacoes. Até MAX_RETRY, marca [REPROCESS_PENDENTE:n]
      // pra estratégia 0 do auto-reprocess re-disparar. Esgotou → para e escala humano.
      const agoraISO = new Date().toISOString()
      const errResumo = errMsg.substring(0, 150).replace(/[\[\]]/g, '')
      const isReprocess = req.headers.get('x-auto-reprocess') === 'true'
      const MAX_RETRY = 4
      const obsAtual = lead.observacoes ?? ''
      const tentativas = parseInt(obsAtual.match(/\[REPROCESS_PENDENTE:(\d+)\]/)?.[1] ?? '0', 10) + 1
      const obsLimpa = obsAtual
        .replace(/\[REPROCESS_PENDENTE:\d+\]\s*/g, '')
        .replace(/\[REPROCESS_ESGOTADO\]\s*/g, '')
        .replace(/\[CLAUDE_ERR:[^\]]+\]\s*/g, '')
        .trim()

      // Marcador OUT (balanceia IN/OUT → estratégias 1/2 do auto-reprocess não tocam;
      // quem cuida é a estratégia 0, guiada pela flag REPROCESS_PENDENTE). É filtrado
      // antes do prompt (stripInternalMarkers via regex /^\[.*\]$/).
      await saveMensagem(lead.id, 'out', `[CLAUDE_ERR:${agoraISO}:${errResumo}]`)

      if (tentativas >= MAX_RETRY) {
        // Esgotou o retry automático (Claude provavelmente fora do ar) → para e escala.
        await supabaseAdmin.from('sdr_leads')
          .update({ observacoes: `[REPROCESS_ESGOTADO] ${obsLimpa}`.trim() })
          .eq('id', lead.id)
        const msg = `🚨 *${lead.nome}* (${lead.telefone}) — a IA falhou ${tentativas}x seguidas processando "${conteudoEfetivo}". A Claude pode estar fora do ar. Precisa de intervenção MANUAL.`
        if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, msg)
        if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, msg)
        return NextResponse.json({ ok: false, erro: 'claude_error_esgotado', tentativas }, { status: 500 })
      }

      // Dentro do limite → marca pra retry automático.
      await supabaseAdmin.from('sdr_leads')
        .update({ observacoes: `[REPROCESS_PENDENTE:${tentativas}] ${obsLimpa}`.trim() })
        .eq('id', lead.id)

      // Só na PRIMEIRA falha (mensagem orgânica do lojista) manda o fallback amigável
      // e alerta o time. Nas retentativas automáticas não repete (evita spam pro lojista
      // e pros humanos) — o alerta volta só se o retry esgotar (bloco acima).
      if (!isReprocess) {
        try {
          await sendText(lead.telefone, FALLBACK_MENSAGEM_OVERLOADED, lead.evotalks_chat_id)
          await saveMensagem(lead.id, 'out', FALLBACK_MENSAGEM_OVERLOADED)
        } catch (sendErr) {
          console.error('Falha ao enviar fallback message ao lead:', sendErr instanceof Error ? sendErr.message : String(sendErr))
        }
        // ─── A CONTA PAROU? Então o alerta é OUTRO ────────────────────────────
        // Em 23/09 o crédito da Anthropic zerou às 10h44 e o time recebeu 18
        // alertas dizendo "erro ao processar mensagem de Fulano" — nenhum dizia a
        // causa, e por isso ninguém entendeu que era UMA coisa só. Erro de
        // cobrança/credencial não passa com retry e a ação é sempre a mesma:
        // manda UM alerta nomeando o problema, e cala o genérico por lead.
        const tipoFalha = classificarFalha(errMsg)
        if (exigeAcaoHumana(tipoFalha)) {
          const chaveConta = chaveAviso(tipoFalha)
          const { data: jaAvisouConta } = await supabaseAdmin.from('sdr_avisos_chave').select('ultimo_aviso').eq('chave', chaveConta).maybeSingle()
          const avisoRecente = jaAvisouConta && Date.now() - Date.parse(jaAvisouConta.ultimo_aviso) < JANELA_AVISO_MS
          if (!avisoRecente) {
            await supabaseAdmin.from('sdr_avisos_chave').upsert({ chave: chaveConta, ultimo_aviso: new Date().toISOString() }, { onConflict: 'chave' })
            // dimensão do estrago: quantas mensagens e quantos lojistas já caíram hoje
            const inicioDiaBrt = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10) + 'T03:00:00Z'
            const { data: errosHoje } = await supabaseAdmin.from('sdr_mensagens')
              .select('lead_id,enviado_em').like('conteudo', '[CLAUDE_ERR:%').gte('enviado_em', inicioDiaBrt)
            const primeiro = (errosHoje ?? []).map((m) => m.enviado_em).sort()[0]
            const texto = textoAlertaConta(tipoFalha, {
              erros: errosHoje?.length,
              lojistas: new Set((errosHoje ?? []).map((m) => m.lead_id)).size || undefined,
              desde: primeiro ? new Date(Date.parse(primeiro) - 3 * 3_600_000).toISOString().slice(11, 16).replace(':', 'h') : null,
            })
            for (const tel of [process.env.NEI_WHATSAPP, process.env.ALDO_WHATSAPP].filter(Boolean) as string[]) {
              try { await alertHuman(tel, texto) } catch (e) { console.error('[conta-parada] aviso falhou:', e) }
            }
          }
          console.error(`[conta-parada] ${tipoFalha} — ${lead.nome} (${lead.telefone})${avisoRecente ? ' (alerta ja enviado nas ultimas 6h)' : ''}`)
        } else {
          const msg = `🚨 Erro ao processar mensagem de *${lead.nome}* (${lead.telefone}).\nMensagem: "${conteudoEfetivo}"\nLead recebeu fallback; tentando recuperar automaticamente (até ${MAX_RETRY}x).`
          if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, msg)
          if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, msg)
        }
      }
      return NextResponse.json({ ok: false, erro: 'claude_error', tentativas, retry: true }, { status: 500 })
    }

    // Sucesso da IA → limpa flags de erro/retry (in-memory + DB) pra não re-disparar.
    if (/\[(REPROCESS_PENDENTE|CLAUDE_ERR|REPROCESS_ESGOTADO)/.test(lead.observacoes ?? '')) {
      lead.observacoes = (lead.observacoes ?? '')
        .replace(/\[REPROCESS_PENDENTE:\d+\]\s*/g, '')
        .replace(/\[REPROCESS_ESGOTADO\]\s*/g, '')
        .replace(/\[CLAUDE_ERR:[^\]]+\]\s*/g, '')
        .trim()
      await supabaseAdmin.from('sdr_leads').update({ observacoes: lead.observacoes }).eq('id', lead.id)
    }

  // 9·0. Régua de alerta (17/11/2026): o motivo declarado vem em dados_coletados.motivo_alerta, mas NÃO é
  // dado de cadastro — sai daqui antes de qualquer uso de dados_coletados (card, [DADOS_COLETADOS], alertas)
  // e vira a marca [REGUA_MOTIVO] no remonte das observações lá embaixo.
  let motivoAlerta: ReturnType<typeof normalizarMotivo> = null
  {
    const dc = resposta.dados_coletados as Record<string, unknown> | null | undefined
    if (dc && typeof dc === 'object' && 'motivo_alerta' in dc) {
      motivoAlerta = normalizarMotivo(dc.motivo_alerta)
      delete dc.motivo_alerta
      // só tinha o motivo: volta a ser "nenhum dado novo", como o resto do código espera
      if (!Object.values(dc).some((v) => v && v !== 'null')) resposta.dados_coletados = null
    }
  }

  // 9a. GUARD UNIVERSAL ANTI-REGRESSÃO (raiz do bug "Mundo das Capas", 03/06/2026)
  // ───────────────────────────────────────────────────────────────────────────
  // Sintoma: lead que JÁ avançou no funil (Cadastro Recebido, Em Análise, Treinar)
  // manda uma mensagem, a VictorIA retorna um status de fase ANTERIOR (mais comum:
  // INTERESSADO), e o sistema regredia a opp — tanto o status no Supabase (linha
  // ~858) quanto a stage no Evo (changeOpportunityStage, linhas ~991/1107, que são
  // condicionados a resposta.novo_status).
  //
  // Os guards 9b/9c abaixo cobriam só CADASTRO_RECEBIDO e PRE_APROVACAO como ALVO,
  // mas NÃO cobriam INTERESSADO — que foi exatamente o que regrediu os leads.
  //
  // Este guard é a defesa CENTRAL: se o status retornado representa uma etapa
  // ANTERIOR à etapa atual do lead (na progressão linear do funil), preserva o
  // status atual. Como roda ANTES de tudo, protege Supabase E Evo de uma vez.
  //
  // Stages laterais (SEM_RESPOSTA, OPT_OUT, NAO_QUALIFICADO, AGUARDANDO,
  // DESCARTADO, BOT_DETECTADO) ficam FORA da ordem → nunca bloqueiam (um lead
  // pode legitimamente pedir OPT_OUT ou ser detectado como bot em qualquer fase).
  const ORDEM_STATUS_FUNIL: Record<string, number> = {
    INICIO: 0,
    INTERESSADO: 1,
    PRE_APROVACAO: 2,
    CADASTRO_RECEBIDO: 3,
    EM_ANALISE_AIVA: 4,
    TREINAR: 5,
    LOGIN: 6,
    LOJA_FINALIZADA_E_VENDENDO: 7,
  }
  {
    const ordAtual = ORDEM_STATUS_FUNIL[lead.status]
    const ordNova = ORDEM_STATUS_FUNIL[resposta.novo_status]
    if (ordAtual !== undefined && ordNova !== undefined && ordNova < ordAtual) {
      console.log(
        `[guard-regressao] ${lead.telefone}: VictorIA retornou ${resposta.novo_status} ` +
        `(ordem ${ordNova}) mas lead está em ${lead.status} (ordem ${ordAtual}). ` +
        `REGRESSÃO BLOQUEADA — mantendo ${lead.status}.`,
      )
      resposta.novo_status = lead.status as typeof resposta.novo_status
    }
  }

  // 9a2. Só o ROBÔ da loja respondeu → não promove pra INTERESSADO (Aldo, 25/09/2026).
  // A mensagem automática do WhatsApp Business ("agradece seu contato", "seja
  // bem-vindo") chegava depois do disparo, a VictorIA tentava furar o bot e devolvia
  // INTERESSADO — o lead virava interessado sem nunca ter falado com uma pessoa. Na
  // fila da retomada de 25/09 eram 695 assim. A conversa segue IGUAL (o prompt trata
  // INICIO/SEM_RESPOSTA/INTERESSADO com o mesmo bloco de Fase 1, e o contador de 10
  // tentativas do bot continua valendo); muda só o status e, com ele, o card no Evo.
  // Na primeira fala de pessoa a promoção acontece normalmente. Regra em
  // lib/resposta-automatica.ts (`npm run test:auto`).
  if (resposta.novo_status === 'INTERESSADO' && STATUS_ANTES_DO_INTERESSE.has(lead.status)) {
    const temDados =
      (lead.observacoes ?? '').includes('[DADOS_COLETADOS:') ||
      Object.values((resposta.dados_coletados ?? {}) as Record<string, unknown>).some((v) => v && v !== 'null')
    if (!temDados) {
      const { data: insLead } = await supabaseAdmin
        .from('sdr_mensagens').select('conteudo')
        .eq('lead_id', lead.id).eq('direcao', 'in')
        .order('enviado_em', { ascending: false }).limit(50)
      const textosIn = (insLead ?? []).map((m) => m.conteudo as string)
      if (manterAntesDoInteresse({ statusAtual: lead.status, novoStatus: resposta.novo_status, textosIn, temDados })) {
        console.log(`[so-robo] ${lead.telefone}: só resposta automática da loja até agora — mantém ${lead.status} (não vira INTERESSADO)`)
        resposta.novo_status = lead.status as typeof resposta.novo_status
      }
    }
  }

  // 9b. Defesa em profundidade — bloqueia transição CADASTRO_RECEBIDO indevida.
  // VictorIA só pode marcar CADASTRO_RECEBIDO quando o lead JÁ ESTÁ em
  // INTERESSADO (Fase 3 ativada pelo operador via stage CADASTRO_RECEBIDO).
  // Se a IA tentar pular direto da Fase 1 (INTERESSADO) ou Fase 2 pra CADASTRO_RECEBIDO,
  // reescreve a mensagem e mantém o status atual antes de enviar qualquer coisa pro lead.
  // Pre-guard: se lead já está em fase SUPERIOR a CADASTRO_RECEBIDO
  // (EM_ANALISE_AIVA/TREINAR) e VictorIA retorna CADASTRO_RECEBIDO, isso é
  // REGRESSÃO disfarçada. Forçamos o status atual pra evitar:
  // 1) Disparar alerta "✅ completou o cadastro" repetidamente (race com opp-stage)
  // 2) Re-executar fluxos de Pré Aprovação / Google Sheets
  // 3) Confundir a VictorIA com regressão fantasma
  // Caso real Fone Express (5531972337505, 13/05 14:07): lead chegou em TREINAR
  // (após opp-stage handler stage 70), mas VictorIA continuou retornando
  // CADASTRO_RECEBIDO → alerta duplicado pro Aldo/Nei.
  const FASES_AVANCADAS_CADASTRO = ['EM_ANALISE_AIVA', 'TREINAR']
  if (
    resposta.novo_status === 'CADASTRO_RECEBIDO' &&
    FASES_AVANCADAS_CADASTRO.includes(lead.status)
  ) {
    console.log(
      `[guard] Lead ${lead.telefone}: VictorIA retornou CADASTRO_RECEBIDO mas lead ja em ${lead.status}. Mantendo status atual (sem regressao nem re-alerta).`,
    )
    resposta.novo_status = lead.status as typeof resposta.novo_status
  }

  // Guard só atua em TRANSIÇÕES inválidas. Se lead já está em CADASTRO_RECEBIDO
  // ou status superior (EM_ANALISE_AIVA/TREINAR) e VictorIA retorna CADASTRO_RECEBIDO
  // (mantendo), não é "pulo" — é manutenção idempotente.
  const ESTADOS_VALIDOS_CADASTRO_RECEBIDO = [
    'INTERESSADO', 'CADASTRO_RECEBIDO', 'EM_ANALISE_AIVA', 'TREINAR',
  ]
  if (
    resposta.novo_status === 'CADASTRO_RECEBIDO' &&
    !ESTADOS_VALIDOS_CADASTRO_RECEBIDO.includes(lead.status)
  ) {
    console.warn(
      `[guard] Lead ${lead.telefone}: VictorIA tentou CADASTRO_RECEBIDO com status atual = ${lead.status}. Bloqueado.`,
    )
    // Fallback seguro: SEMPRE preserva o status atual do lead (nunca regride).
    // Inclui fases avançadas (CADASTRO_RECEBIDO, EM_ANALISE_AIVA, TREINAR) pra
    // evitar o bug onde lead em CADASTRO_RECEBIDO era jogado de volta pra INTERESSADO
    // quando VictorIA retornava status errado. Só usa INTERESSADO como ultimo recurso
    // pra status totalmente inválidos (OPT_OUT/NAO_QUALIFICADO/DESCARTADO).
    const STATUS_VALIDOS_IA = [
      'INTERESSADO', 'AGUARDANDO', 'PRE_APROVACAO',
      'INTERESSADO', 'CADASTRO_RECEBIDO',
      'EM_ANALISE_AIVA', 'TREINAR',
    ]
    resposta.novo_status = (STATUS_VALIDOS_IA.includes(lead.status) ? lead.status : 'INTERESSADO') as typeof resposta.novo_status
    resposta.mensagem = 'Posso te tirar mais alguma dúvida sobre como a AIVA funciona?'
    try {
      const msg = `⚠️ *${lead.nome}* (${lead.telefone}) — VictorIA tentou pular direto pra CADASTRO_RECEBIDO sem passar pela Fase 1/2 (status atual: ${lead.status}). Mensagem reescrita e status mantido.`
      if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, msg)
      if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, msg)
    } catch (err) {
      console.error('[guard] falha ao alertar humanos:', err)
    }
  }

  // 9c. Defesa em profundidade — bloqueia transição PRE_APROVACAO indevida.
  // PRE_APROVACAO só pode vir de estados de Fase 1 (INTERESSADO, INICIO,
  // SEM_RESPOSTA) ou de uma re-mensagem espontânea quando já está PRE_APROVACAO/AGUARDANDO.
  // Se a IA tentar promover lead de Fase 3 (INTERESSADO/CADASTRO_RECEBIDO) ou de
  // estado terminal (NAO_QUALIFICADO/OPT_OUT/etc) pra PRE_APROVACAO, bloqueia.
  const ESTADOS_VALIDOS_PRE_APROVACAO = [
    'INTERESSADO', 'INICIO', 'SEM_RESPOSTA', 'PRE_APROVACAO', 'AGUARDANDO',
  ]
  if (
    resposta.novo_status === 'PRE_APROVACAO' &&
    !ESTADOS_VALIDOS_PRE_APROVACAO.includes(lead.status)
  ) {
    console.warn(
      `[guard] Lead ${lead.telefone}: VictorIA tentou PRE_APROVACAO com status atual = ${lead.status}. Bloqueado.`,
    )
    // SEMPRE preserva o status atual — nunca regride lead de fase avançada
    // (CADASTRO_RECEBIDO/EM_ANALISE_AIVA/TREINAR) pra INTERESSADO por engano.
    // Bug raiz fixado 2026-05-11: lead JF CELULARES regrediu de CADASTRO_RECEBIDO
    // pra PRE_APROVACAO porque CADASTRO_RECEBIDO não estava no fallback.
    const STATUS_FALLBACK = [
      'INTERESSADO', 'AGUARDANDO', 'INTERESSADO',
      'CADASTRO_RECEBIDO', 'EM_ANALISE_AIVA', 'TREINAR',
    ]
    resposta.novo_status = (STATUS_FALLBACK.includes(lead.status) ? lead.status : 'INTERESSADO') as typeof resposta.novo_status
    // Mensagem fallback adaptada ao status — não fica fora de contexto
    if (['CADASTRO_RECEBIDO', 'EM_ANALISE_AIVA', 'TREINAR'].includes(lead.status)) {
      resposta.mensagem = 'Show! Vou acompanhar aqui e te aviso quando tiver novidades. 👍'
    } else {
      resposta.mensagem = 'Tô seguindo aqui com você, qualquer dúvida me chama 👍'
    }
    try {
      const msg = `⚠️ *${lead.nome}* (${lead.telefone}) — VictorIA tentou voltar pra PRE_APROVACAO de um status inválido (atual: ${lead.status}). Mensagem reescrita e status mantido.`
      if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, msg)
      if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, msg)
    } catch (err) {
      console.error('[guard] falha ao alertar humanos:', err)
    }
  }

  // 9d. Check pré-envio: se nova mensagem 'in' chegou DURANTE o processamento do
  // Claude (ex.: lead mandou 2 msgs com >7s de intervalo), não envia a resposta
  // gerada agora — reprocessa na próxima iteração com contexto completo.
  // Isso evita o cenário "VictorIA pergunta a mesma coisa duas vezes".
  if (iteracao < MAX_ITERACOES) {
    const { data: orfasPre } = await supabaseAdmin
      .from('sdr_mensagens')
      .select('id')
      .eq('lead_id', lead.id)
      .eq('direcao', 'in')
      .gt('enviado_em', loopStart)
      .limit(1)

    if (orfasPre && orfasPre.length > 0) {
      console.log(
        `Lead ${lead.telefone}: nova msg durante Claude (iter ${iteracao}) — reprocessando sem enviar`,
      )
      continue
    }
  }

  // ═══ VALIDAÇÃO AUTOMÁTICA DO CNPJ (fluxo definido pelo Aldo 2026-07-27) ═══
  // Roda ANTES do envio da resposta, no turno em que o cnpj_matriz chega:
  //   1) Base AIVA/Odres (aiva_base_cnpjs) → já é cliente? mensagem oficial
  //      da Odres + funil 19 + encerra. NÃO consulta Receita (evita conflito).
  //   2) Receita (BrasilAPI):
  //      - idade < 1 ano  → NAO_QUALIFICADO automático + mensagem educada
  //      - situação ≠ ATIVA (INAPTA/SUSPENSA/BAIXADA/NULA) → TRAVA (NAO_QUALIFICADO) + aviso ao sócio + etapa 94 (10/09)
  //      - sem sócio (QSA vazio) → nada: fluxo de documentos e tag removidos em 10/09/2026
  let cnpjInfoNovo: import('@/lib/cnpj').CNPJInfo | null = null
  // As TRAVAS (idade < 1 ano, situação ≠ ATIVA) só valem no INÍCIO DA JORNADA. Em
  // fase pós-credenciamento o CNPJ que chega é de loja nova/filial ou confirmação
  // pro painel de repasses — aí só avisa o time (achado do revisor 10/09: sem este
  // gate, uma loja vendendo viraria NAO_QUALIFICADO e a conversa morreria).
  // Prospect que diz que JÁ trabalha com a AIVA por outro canal (Aldo 29/09/2026,
  // bloco 🚦 do prompt): a VictorIA pede o CNPJ só pra conferir na base e encerra.
  // Aqui vale SÓ a checagem da base — a da Receita existe pra quem vai ser
  // pré-aprovado, e com CNPJ inválido ela acionaria humano pra loja que nem é nossa.
  const jaClienteOutroCanal = resposta.motivo_humano === 'ja_cliente_aiva_outro_canal'
  if (jaClienteOutroCanal) resposta.acionar_humano = false
  // Lojista DISSE que concluiu o cadastro/biometria (Aldo 05/10/2026): quem confirma é o PORTAL,
  // não a fila humana. Com acionar_humano=true o lead saía da biometria automática e da cobrança
  // do formulário (as duas filtram acionar_humano=false) e ia pra "Mover card" — onde não há o que
  // mover: o card só anda quando a AIVA cria a loja, e isso o espelho já faz. Serginho Import ficou
  // 4 dias assim com a biometria PENDENTE no portal; Distribuidora de Varejo, 3 semanas.
  // O motivo continua sendo emitido (é ele que carimba [CAF_OK]); só não vira fila.
  // Se a AIVA demorar a criar a loja, quem avisa o time é o espelho (aiva_sem_criar, 24h).
  if (resposta.motivo_humano === 'cadastro_caf_confirmado' && lead.status === 'EM_ANALISE_AIVA') resposta.acionar_humano = false
  const faseInicialCnpj = ['DISPARO_REALIZADO', 'INICIO', 'INTERESSADO', 'SEM_RESPOSTA', 'PRE_APROVACAO', 'AGUARDANDO'].includes(lead.status)
  {
    let cnpjPraChecar = String(resposta.dados_coletados?.cnpj_matriz ?? '').replace(/\D/g, '')
    // ── O CNPJ QUE VAI NA PRÉ-APROVAÇÃO PRECISA TER PASSADO PELA CONFERÊNCIA (ARPF Tech, 07/10/2026) ──
    // A conferência só rodava no turno em que o cnpj_matriz chegava. Dois buracos:
    //  (1) o lojista mandou um CNPJ com dígito errado, a VictorIA pediu de novo, ele mandou o certo, ela pediu
    //      "só confirma" e o modelo NÃO regravou o cnpj_matriz — a pré-aprovação saiu com o número errado e o
    //      pré-cadastro chegou na AIVA como CNPJ inválido;
    //  (2) quando a Receita não respondia no turno do CNPJ (fail-open), nada conferia depois — o Luciano
    //      Celulares (CNPJ de 2 meses) passou assim em 01/10.
    // Agora, no turno da PRÉ-APROVAÇÃO, o CNPJ acumulado é conferido se ainda não tem [CNPJ_RECEITA] dele; e se
    // o gravado não fecha o dígito, vale o último CNPJ VÁLIDO que o lojista mandou na conversa.
    const vaiPreAprovar = resposta.novo_status === 'PRE_APROVACAO' && lead.status !== 'PRE_APROVACAO'
    if (!cnpjPraChecar && vaiPreAprovar) cnpjPraChecar = String(parseDadosAcumulados(lead.observacoes ?? null)?.cnpj_matriz ?? '').replace(/\D/g, '')
    if (cnpjPraChecar.length === 14 && !cnpjDvValido(cnpjPraChecar)) {
      try {
        const msgsLead = (await getMensagens(lead.id, 30)).filter((m) => m.direcao === 'in').map((m) => String(m.conteudo ?? ''))
        const numeros = msgsLead.flatMap((t) => (t.match(/\d[\d.\/\-\s]{12,20}\d/g) ?? []).map((x) => x.replace(/\D/g, '')).filter((x) => x.length === 14))
        const corrigido = [...numeros].reverse().find((x) => cnpjDvValido(x))
        if (corrigido && corrigido !== cnpjPraChecar) {
          console.log(`[CNPJ] ${lead.telefone}: gravado ${cnpjPraChecar} não fecha o DV — usando o corrigido pelo lojista ${corrigido}`)
          cnpjPraChecar = corrigido
        }
      } catch (e) { console.error('[CNPJ] busca do CNPJ corrigido falhou:', e) }
    }
    if (cnpjPraChecar.length === 14 && String(resposta.dados_coletados?.cnpj_matriz ?? '').replace(/\D/g, '') !== cnpjPraChecar) {
      resposta.dados_coletados = { ...((resposta.dados_coletados as Record<string, unknown>) ?? {}), cnpj_matriz: cnpjPraChecar } as typeof resposta.dados_coletados
    }
    const jaConsultado = (lead.observacoes ?? '').includes(`[CNPJ_RECEITA:cnpj=${cnpjPraChecar}`)
    if (cnpjPraChecar.length === 14 && !jaConsultado && resposta.novo_status !== 'ODRES' && resposta.novo_status !== 'UME') {
      // 1) Base AIVA/Odres
      let naBaseAiva = false
      try {
        const { data: naBase } = await supabaseAdmin
          .from('aiva_base_cnpjs')
          .select('cnpj, nome')
          .eq('cnpj', cnpjPraChecar)
          .maybeSingle()
        if (naBase) {
          naBaseAiva = true
          // O slug do Data Studio identifica a financeira: cliente Odres vem
          // com "odres" no nome (ex: fox-cel---matriz-...-odres-cred-2);
          // cliente AIVA/UME vem sem marcador. Confirmado com o Aldo em
          // 19/08/2026 (screenshots do relatório "Aldo&Nei - Checagem de
          // Cadastro"): 1.047 dos 5.919 CNPJs da base são Odres — os outros
          // 4.872 são AIVA/UME e recebiam ERRADO a mensagem da Odres.
          const ehOdres = /odres/i.test(naBase.nome ?? '')
          console.log(`[BASE_AIVA] CNPJ ${cnpjPraChecar} já está na base (${naBase.nome ?? '?'}) → fluxo ${ehOdres ? 'ODRES' : 'UME (cliente AIVA)'} automático`)
          resposta.novo_status = ehOdres ? 'ODRES' : 'UME'
          try {
            // 📇 (e não 📋): o emoji inicial define o TIPO na página /alertas —
            // 📋 é o filtro "Dados de colaborador" e colidia (bug 2026-07-29).
            const alerta = ehOdres
              ? `📇 *LEAD JÁ É DA BASE — CLIENTE ODRES*\n\n` +
                `🏪 ${lead.nome}\n` +
                `📞 ${lead.telefone}\n` +
                `🏢 CNPJ: ${cnpjPraChecar}\n` +
                `📄 Na base como: ${naBase.nome ?? '—'}\n\n` +
                `Barrado automaticamente: a VictorIA enviou o comunicado oficial da Odres (a loja segue na Odres, sem cadastro novo — regra 10/09) e a oportunidade vai pro funil de integração com a tag ODRES. Nenhuma ação necessária.`
              : `📇 *LEAD JÁ É DA BASE — CLIENTE AIVA/UME*\n\n` +
                `🏪 ${lead.nome}\n` +
                `📞 ${lead.telefone}\n` +
                `🏢 CNPJ: ${cnpjPraChecar}\n` +
                `📄 Na base como: ${naBase.nome ?? '—'}\n\n` +
                `Barrado automaticamente: a VictorIA enviou a mensagem de quem já é cliente (UME/AIVA) e a oportunidade vai pro funil de integração com a tag UME. Nenhuma ação necessária.`
            if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, alerta)
            if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, alerta)
          } catch (errAlerta) {
            console.error('[BASE_AIVA] Falha no alerta:', errAlerta)
          }
        }
      } catch (err) {
        console.error(`[BASE_AIVA] Falha na checagem do CNPJ ${cnpjPraChecar}:`, err)
      }

      // 2) Receita — só se NÃO for cliente da base (nem prospect já cliente por outro canal)
      if (!naBaseAiva && !jaClienteOutroCanal) {
        try {
          let consulta = await consultarCNPJDetalhado(cnpjPraChecar)
          // Receita fora do ar no turno da pré-aprovação: tenta mais uma vez; se seguir fora, a pré-aprovação
          // segue (fail-open de sempre) mas o time é avisado pra conferir a idade e a situação na mão.
          if (!consulta.info && consulta.status !== 'nao_encontrado' && consulta.status !== 'invalido' && vaiPreAprovar) {
            await new Promise((r) => setTimeout(r, 1500))
            consulta = await consultarCNPJDetalhado(cnpjPraChecar)
            if (!consulta.info && consulta.status !== 'nao_encontrado' && consulta.status !== 'invalido') {
              const alertaRf = `🧾 *PRÉ-APROVAÇÃO SEM CONFERIR O CNPJ NA RECEITA*\n\n🏪 ${lead.nome}\n📞 ${lead.telefone}\n🏢 CNPJ: ${cnpjPraChecar}\n\nA consulta pública não respondeu (2 tentativas). Conferir idade (≥ 1 ano) e situação ATIVA antes de enviar o pré-cadastro.`
              if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, alertaRf)
              if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, alertaRf)
            }
          }
          cnpjInfoNovo = consulta.info

          // CNPJ que a Receita não conhece NÃO passa (bug ICONNECT 11/08/2026).
          // É recém-aberto (logo, reprovado pela regra de 1 ano) ou digitado
          // errado — nos dois casos, pré-aprovar é o pior desfecho: o lojista
          // avança, empaca no portal da AIVA e volta reclamando. Não desqualifico
          // direto porque pode ser erro de digitação, e NAO_QUALIFICADO faria o
          // webhook ignorar a correção dele. Então: segura, pergunta e chama humano.
          if (!consulta.info && (consulta.status === 'nao_encontrado' || consulta.status === 'invalido')) {
            const ehInvalido = consulta.status === 'invalido'
            // Já dissemos "não aparece na base" pra ESTE CNPJ nesta conversa? Então o lojista está insistindo que o
            // número está certo: repetir a mesma mensagem é o laço da Lion Imports (16/11/2026, 5 vezes seguidas,
            // até o "você está errado"). Da 2ª vez em diante a resposta muda e o time NÃO é alertado de novo.
            const jaAvisouNaoConsta = !ehInvalido && historico.some((m) => m.direcao === 'out' && m.conteudo.includes('ainda não aparece na base') && m.conteudo.includes(cnpjPraChecar))
            resposta.novo_status = 'INTERESSADO'
            resposta.acionar_humano = true
            resposta.motivo_humano =
              `${ehInvalido ? 'cnpj_invalido' : 'cnpj_nao_encontrado_na_receita'} | ${lead.nome} | CNPJ ${cnpjPraChecar}`
            resposta.mensagem = ehInvalido
              ? // DV não fecha: é digitação errada, quase certeza. Pede de novo sem
                // acusar o lojista e sem falar em reprovação — o número pode estar certo no papel.
                `Obrigada! 😊 Tentei validar o CNPJ ${cnpjPraChecar} aqui e ele não passou na verificação — parece que algum dígito ficou trocado ou faltando.\n\n` +
                `Pode conferir no cartão CNPJ e me mandar de novo? São 14 números. Assim que chegar certinho eu valido na hora e seguimos! 🙌`
              : jaAvisouNaoConsta
              ? `Entendi! Se o número está certo, o problema pode ser na nossa consulta, não no seu CNPJ. Já passei pro nosso time conferir direto na Receita e, assim que confirmarem, eu sigo com o seu cadastro por aqui. Não precisa mandar o número de novo.`
              : `Obrigada, ${normalizaNome(lead.nome) || 'tudo bem'}! 😊 Consultei o CNPJ ${cnpjPraChecar} na Receita e ele ainda não aparece na base — isso costuma acontecer quando o CNPJ foi aberto há pouco tempo.\n\n` +
                `Só pra eu conferir: o número está certinho? Se tiver algum dígito trocado, me manda de novo que eu valido na hora.\n\n` +
                `Se estiver certo mesmo, é porque a empresa é bem recente — e hoje a AIVA pede CNPJ com pelo menos 1 ano de abertura. Nesse caso eu guardo seu contato e, assim que completar 1 ano, a gente segue o cadastro na hora! 🙌`
            const alerta = ehInvalido
              ? `🧾 *CNPJ INVÁLIDO (não passa no dígito verificador)*\n\n` +
                `🏪 ${lead.nome}\n📞 ${lead.telefone}\n🏢 CNPJ informado: ${cnpjPraChecar}\n\n` +
                `Esse número não é um CNPJ válido — erro de digitação ou inventado.\n` +
                `A VictorIA NÃO pré-aprovou: pediu o número correto. Nada a fazer por ora.`
              : `🧾 *CNPJ NÃO ENCONTRADO NA RECEITA*\n\n` +
                `🏪 ${lead.nome}\n📞 ${lead.telefone}\n🏢 CNPJ: ${cnpjPraChecar}\n\n` +
                `A consulta pública não achou esse CNPJ. Provável empresa recém-aberta (reprovaria pela regra de 1 ano) ou número digitado errado.\n` +
                `A VictorIA NÃO pré-aprovou: pediu confirmação do número e o lead está aguardando. Confiram se cabe exceção.`
            if (!jaAvisouNaoConsta) {
              if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, alerta)
              if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, alerta)
            }
            console.log(`[CNPJ] ${cnpjPraChecar} ${consulta.status} — pré-aprovação bloqueada${jaAvisouNaoConsta ? ' (lojista insistiu; sem repetir a mensagem)' : ''}`)
          }

          if (cnpjInfoNovo) {
            const info = cnpjInfoNovo
            const cabecalho =
              `🏪 ${lead.nome}\n` +
              `📞 ${lead.telefone}\n` +
              `🏢 CNPJ: ${info.cnpj}\n` +
              (info.razaoSocial ? `📄 Razão social: ${info.razaoSocial}\n` : '') +
              (info.abertura ? `📅 Abertura: ${info.abertura.split('-').reverse().join('/')}${info.idadeAnos != null ? ` (${info.idadeAnos} anos)` : ''}\n` : '') +
              (info.cnaeDescricao ? `🏷️ Atividade: ${info.cnaeDescricao}\n` : '')

            if (faseInicialCnpj && info.idadeAnos != null && info.idadeAnos < 1) {
              // Regra de corte: CNPJ < 1 ano → desqualifica na hora, mensagem educada.
              // motivo_humano vira o carimbo da razão (entra nas observações e na
              // nota da opp) e é o que manda o card pra etapa 93 no bloco do CRM
              // (Aldo 08/09/2026). acionar_humano segue false — ninguém é chamado.
              resposta.novo_status = 'NAO_QUALIFICADO'
              resposta.acionar_humano = false
              resposta.motivo_humano = 'cnpj_menos_de_1_ano'
              resposta.mensagem =
                `Obrigada pelas informações! 😊 Fiz a verificação aqui e o CNPJ informado tem menos de 1 ano de abertura — e hoje, pra cadastrar na AIVA, precisamos de CNPJ com pelo menos 1 ano.\n\n` +
                `Assim que a loja completar 1 ano de CNPJ, é só me chamar aqui que o nosso time retoma o cadastro com você, combinado? Vou deixar seu contato guardado! 🙌`
              const alerta =
                `🧾 *CNPJ REPROVADO — MENOS DE 1 ANO*\n\n` + cabecalho +
                `\n🚫 Desqualificado automaticamente (regra de corte). A VictorIA já respondeu com a mensagem educada. Nenhuma ação necessária.`
              if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, alerta)
              if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, alerta)
            } else if (faseInicialCnpj && info.situacao && info.situacao !== 'ATIVA') {
              // Regra 10/09/2026 (Aldo): CNPJ com situação cadastral ≠ ATIVA na Receita
              // (INAPTA, SUSPENSA, BAIXADA, NULA) TRAVA no início da jornada. A VictorIA
              // avisa o sócio da situação e orienta regularizar; o card vai pra etapa 94
              // "CNPJ Irregular na Receita" no bloco do CRM (via motivo_humano). Antes
              // (até 09/09) isso só gerava um alerta informativo pro time.
              const situacao = info.situacao
              resposta.novo_status = 'NAO_QUALIFICADO'
              resposta.acionar_humano = false
              resposta.motivo_humano = `cnpj_irregular_receita:${situacao}`
              resposta.mensagem =
                `Obrigada pelas informações! 😊 Fiz a consulta aqui e o CNPJ ${cnpjPraChecar} consta na Receita Federal com a situação cadastral *${situacao}* — e pra credenciar na AIVA o CNPJ precisa estar *ATIVO*.\n\n` +
                `Vale conferir com o seu contador o que está pendente (costuma ser declaração ou obrigação em atraso) e regularizar. Assim que a situação voltar a ATIVA na Receita, é só me chamar aqui que o nosso time retoma o cadastro com você, combinado? Vou deixar seu contato guardado! 🙌`
              const alerta =
                `🧾 *CNPJ TRAVADO — SITUAÇÃO ${situacao} NA RECEITA*\n\n` + cabecalho +
                `\n🚫 Travado automaticamente (regra 10/09). A VictorIA já avisou o sócio e orientou regularizar com o contador. Card vai pra "CNPJ Irregular na Receita". Nenhuma ação necessária.`
              if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, alerta)
              if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, alerta)
            } else if ((info.situacao && info.situacao !== 'ATIVA') || (info.idadeAnos != null && info.idadeAnos < 1)) {
              // Fase pós-credenciamento: não trava — só avisa o time (loja nova/filial
              // ou CNPJ confirmado pro painel de repasses).
              const avisos = [
                info.situacao && info.situacao !== 'ATIVA' ? `🚫 Situação cadastral: *${info.situacao}*` : null,
                info.idadeAnos != null && info.idadeAnos < 1 ? `⚠️ ${info.idadeAnos.toFixed(1)} ano(s) de abertura` : null,
              ].filter(Boolean).join('\n')
              const alerta = `🧾 *CONSULTA CNPJ (Receita) — ATENÇÃO (lead em ${lead.status})*\n\n` + cabecalho + `\n${avisos}\n\nLead já credenciado — sem trava automática; conferir se é loja nova/filial.`
              if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, alerta)
              if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, alerta)
            }
            console.log(`[CNPJ] ${cnpjPraChecar}: idade=${info.idadeAnos} situacao=${info.situacao} socios=${info.qsaCount}`)
          }
        } catch (err) {
          console.error(`[CNPJ] Falha na consulta pra ${lead.telefone}:`, err)
        }
      }
    }
  }

  // ⛔ TRAVA (2026-08-27, justificativa revista 10/09): cliente JÁ CREDENCIADO
  // nunca vira ODRES/UME. "Meu cliente caiu na Odres" só acontece em loja aberta
  // com a Odres antes do congelamento de 10/09 (cliente novo é só AIVA) — e mesmo
  // assim é a plataforma dele funcionando, não gatilho de transferência. Retornar
  // ODRES aqui apagaria a opp AIVA (funil 19) e silenciaria a conversa pra
  // sempre. A regra de transferência vale só na prospecção/qualificação.
  const STATUS_POS_CREDENCIAMENTO = ['CADASTRO_RECEBIDO', 'EM_ANALISE_AIVA', 'TREINAR', 'LOGIN', 'LOJA_FINALIZADA_E_VENDENDO']
  if ((resposta.novo_status === 'ODRES' || resposta.novo_status === 'UME') && STATUS_POS_CREDENCIAMENTO.includes(lead.status)) {
    console.warn(`[TRAVA_ODRES_POS] IA tentou ${resposta.novo_status} pra lead ${lead.telefone} em ${lead.status} — mantendo status atual`)
    resposta.novo_status = lead.status
  }
  // AGUARDANDO fica FORA de ORDEM_STATUS_FUNIL (nunca é bloqueado pelo guard de
  // regressão), então a seção "já é cliente AIVA" do prompt conseguia rebaixar um
  // lead pós-credenciamento pra AGUARDANDO — e no turno seguinte buildFaseInstrucao
  // não injeta bloco de fase nenhum (achado do revisor 27/08, junto do caso Gold
  // Case). Pós-credenciamento não regride pra estado de espera.
  if (resposta.novo_status === 'AGUARDANDO' && STATUS_POS_CREDENCIAMENTO.includes(lead.status)) {
    console.warn(`[TRAVA_AGUARDANDO_POS] IA tentou AGUARDANDO pra lead ${lead.telefone} em ${lead.status} — mantendo status atual`)
    resposta.novo_status = lead.status
  }

  // Lojista já usa Odres/UME → envia a mensagem OFICIAL (texto fixo, verbatim),
  // ignorando o que a IA gerou. A transferência da opp pro funil 19 acontece depois (§13).
  if (resposta.novo_status === 'ODRES') {
    resposta.mensagem = ODRES_MENSAGEM
    resposta.acionar_humano = false
  } else if (resposta.novo_status === 'UME') {
    resposta.mensagem = UME_MENSAGEM
    resposta.acionar_humano = false
  }

  // Cadastro completo é um MILESTONE automático — a partir daqui o lead só aguarda a
  // análise da AIVA (Eduardo). A VictorIA já fechou a conversa; não há nada pro Nei/Aldo
  // "atenderem". O alerta informativo de milestone (✅ "completou o cadastro", §alertas)
  // continua disparando na transição, mas NÃO acionamos humano — assim não vaza pro
  // "🔔 precisa de atendimento humano" nem estaciona o lead no filtro "aguardando humano".
  if (resposta.novo_status === 'CADASTRO_RECEBIDO' || resposta.motivo_humano === 'cadastro_completo') {
    resposta.acionar_humano = false
  }
  // Loja nova de outra empresa (19/11/2026): o pedido é do SISTEMA (bloco LOJA NOVA DE OUTRA EMPRESA, depois dos
  // tickets). Não vira fila humana por aqui — se o pedido não fechar, aquele bloco escala (e o 🔔 sai na transição).
  if (ehMotivoLojaNova(resposta.motivo_humano)) resposta.acionar_humano = false

  // 10. Bot/auto-reply — contador de tentativas de "furar o bot".
  // A VictorIA sinaliza motivo_humano = "atendimento_automatico_detectado" enquanto
  // tenta chegar num humano (pedindo o responsável / navegando menu). Contamos até
  // MAX_TROCAS_BOT: abaixo disso, a mensagem-tentativa dela é enviada normalmente;
  // ao atingir o limite, forçamos BOT_DETECTADO (sem enviar, sem acionar humano) e
  // agendamos um follow-up de reativação (§12).
  const MAX_TROCAS_BOT = 10
  const autoDetected = resposta.motivo_humano === 'atendimento_automatico_detectado'
  let trocasBot = 0
  let forcarBotDetectado = false
  if (autoDetected) {
    const m = lead.observacoes?.match(/\[BOT_TROCAS:(\d+)\]/)
    trocasBot = (m ? parseInt(m[1], 10) : 0) + 1
    forcarBotDetectado = trocasBot >= MAX_TROCAS_BOT
    resposta.acionar_humano = false // bot NUNCA aciona humano
    if (forcarBotDetectado) resposta.novo_status = 'BOT_DETECTADO'
    console.log(
      `Lead ${lead.telefone}: bot/auto-reply, tentativa ${trocasBot}/${MAX_TROCAS_BOT}` +
        (forcarBotDetectado ? ' → BOT_DETECTADO (desiste + agenda follow-up)' : ' (tentando furar)'),
    )
  }

  // Envia a mensagem quando há texto E não é o momento de desistir do bot.
  // Durante as tentativas (trocasBot < 10) a mensagem-tentativa da VictorIA VAI ao lead.
  const telefoneParaEnvio = lead.telefone
  if (resposta.mensagem?.trim() && !forcarBotDetectado) {
    try {
      await sendText(telefoneParaEnvio, resposta.mensagem, lead.evotalks_chat_id)
    } catch (err) {
      console.error('Erro ao enviar mensagem via Evo Talks:', err)
    }

    // 11. Salva resposta no histórico
    await saveMensagem(lead.id, 'out', resposta.mensagem)
  }

  // 12. Atualiza status e chatId se ainda não tiver
  const updates: Record<string, unknown> = {
    status: resposta.novo_status,
    data_ultimo_contato: new Date().toISOString(),
    acionar_humano: resposta.acionar_humano,
  }

  // Lojista desistiu (lib/desistencia.ts): sai de toda automação e da fila humana.
  // DESCARTADO só existe pra desistência no prompt — sem o prefixo, trata como desistência mesmo
  // (senão vira descarte "meio morto": sem carimbo, o sync revive e as automações seguem).
  if (resposta.novo_status === 'DESCARTADO' && !ehDesistencia(resposta.novo_status, resposta.motivo_humano)) {
    resposta.motivo_humano = `lojista_desistiu: ${resposta.motivo_humano ?? 'sem motivo registrado'}`
  }
  // Loja já criada na AIVA nunca é descartada pela VictorIA: mantém a etapa e vai pro time (regra 🚪).
  if (resposta.novo_status === 'DESCARTADO' && ['TREINAR', 'LOGIN', 'LOJA_FINALIZADA_E_VENDENDO'].includes(lead.status)) {
    console.warn(`[TRAVA_DESCARTE_POS] IA tentou DESCARTADO pra loja ${lead.telefone} em ${lead.status} — mantendo e acionando o time`)
    resposta.novo_status = lead.status as typeof resposta.novo_status
    resposta.acionar_humano = true
    resposta.motivo_humano = `loja_quer_parar: ${String(resposta.motivo_humano ?? '').replace(/^lojista_desistiu:?\s*/, '')}`
    updates.status = resposta.novo_status
    updates.acionar_humano = true
  }
  const desistiu = ehDesistencia(resposta.novo_status, resposta.motivo_humano)
  if (desistiu) {
    updates.data_proximo_followup = null
    updates.acionar_humano = false
  }

  // Bot esgotou as 10 tentativas → agenda follow-up de reativação em 5 dias.
  // O cron de followup (que agora inclui BOT_DETECTADO) manda um HSM novo e devolve
  // a conta pra cadência normal — dá uma segunda chance de cair num humano.
  if (forcarBotDetectado) {
    updates.etapa_cadencia = 3
    updates.data_proximo_followup = new Date(
      Date.now() + 5 * 24 * 60 * 60 * 1000,
    ).toISOString()
  }

  if (chatId && !lead.evotalks_chat_id) {
    updates.evotalks_chat_id = chatId
  }
  if (clientId && !lead.evotalks_client_id) {
    updates.evotalks_client_id = clientId
  }

  // Monta observações preservando flags importantes ([PAUSA_ATE:], [AUTO_DETECTED:],
  // [DADOS_COLETADOS:]) e sobrescrevendo o texto "solto" com o motivo mais recente.
  // Sempre atualiza observacoes para manter [DADOS_COLETADOS:...] acumulado.
  {
    const obsPrev = lead.observacoes ?? ''
    // Preserva TODOS os marcadores [FLAG...] já existentes (exceto DADOS_COLETADOS,
    // remontado abaixo) — assim flags operacionais como [CONSULTORIA_*],
    // [COBRANCA_CAD:*], [CAD_BLOQUEIO:*], [PAUSA_ATE:*], [AUTO_DETECTED:*],
    // [REATIVACAO_ENVIADA:*] NÃO se perdem quando o lead responde e o obs é remontado.
    const marcadores = (obsPrev.match(/\[[^\]]+\]/g) ?? [])
      .filter(
        (m) =>
          !m.startsWith('[DADOS_COLETADOS:') &&
          !m.startsWith('[BOT_TROCAS:') &&
          m !== '[BOT_REATIVAR]' &&
          // Consulta nova da Receita substitui a antiga (se houver)
          !(cnpjInfoNovo && m.startsWith('[CNPJ_RECEITA:')),
      )
    // [TICKET_AIVA] é escrito pelo cron tickets-aiva a qualquer hora: vale o que está no banco AGORA,
    // senão um turno longo devolve o status antigo e o ticket resolvido fica "aberto" pra sempre.
    const { data: obsAgora } = await supabaseAdmin.from('sdr_leads').select('observacoes').eq('id', lead.id).maybeSingle()
    const partes: string[] = obsAgora
      ? [...marcadores.filter((m) => !m.startsWith('[TICKET_AIVA:')), ...((obsAgora.observacoes ?? '').match(/\[TICKET_AIVA:[^\]]+\]/g) ?? [])]
      : [...marcadores]
    if (cnpjInfoNovo) partes.push(cnpjInfoMarker(cnpjInfoNovo))
    // Régua de alerta (17/11/2026): a VictorIA devolve o motivo declarado em dados_coletados.motivo_alerta.
    // Vira marca DURÁVEL [REGUA_MOTIVO:codigo:ISO] (a mais recente substitui a anterior).
    if (motivoAlerta && obsPrev.includes('[REGUA_ALERTA:')) {
      for (let i = partes.length - 1; i >= 0; i--) if (partes[i].startsWith('[REGUA_MOTIVO:')) partes.splice(i, 1)
      partes.push(marcaMotivo(motivoAlerta))
    }
    // Lojista recusou passar faturamento/venda parcelada (regra 2026-08-20).
    // O marcador faz o cron de cobrança parar de pedir esses campos por HSM —
    // sem ele a VictorIA para de insistir no chat mas a automação insiste
    // D+1/D+3/D+7 por fora (achado do revisor).
    if (
      String(resposta.motivo_humano ?? '').startsWith('recusou_email_socio') &&
      !obsPrev.includes('[RECUSA_DADO_SENSIVEL')
    ) {
      partes.push(`[RECUSA_DADO_SENSIVEL:${new Date().toISOString()}]`)
    }

    if (autoDetected && !obsPrev.includes('[AUTO_DETECTED')) {
      partes.push(`[AUTO_DETECTED:${new Date().toISOString()}]`)
    }
    // Teste A/B da abertura: marca a variante UMA vez, na 1ª resposta — é por aqui que se mede
    if (testeAbertura && !obsPrev.includes('[TESTE_ABERTURA:')) {
      partes.push(`[TESTE_ABERTURA:${testeAbertura}:${new Date().toISOString()}]`)
    }
    // CAF concluído pelo lojista → marcador DURÁVEL. O motivo_humano é texto
    // SOLTO e é substituído a cada turno (só o que está em [colchetes] sobrevive
    // ao remonte acima) — por isso "cadastro_caf_confirmado" só existia nos leads
    // cujo ÚLTIMO motivo tinha sido esse: 7 de 47 confirmações reais. Sem este
    // marcador não dá pra contar quem preencheu a biometria (card do painel).
    if (resposta.motivo_humano === 'cadastro_caf_confirmado' && !obsPrev.includes('[CAF_OK')) {
      partes.push(`[CAF_OK:${new Date().toISOString()}]`)
    }
    // Lojista disse que JÁ FEZ a biometria (ou mandou o print da tela "Tudo certo") com o portal
    // ainda em `biometria` — [BIOMETRIA_LINK] só existe enquanto o portal está nessa etapa (o cron
    // apaga quando sai). O cron /api/sdr/biometria lê este marcador: para os lembretes do link e
    // avisa o time pra conferir com a AIVA (Aldo 26/10/2026, Obattacell: "já fiz" em 21/10, mais um
    // lembrete em 26/10, aprovação registrada pela AIVA 2h depois).
    if (
      ['cadastro_caf_confirmado', 'biometria_em_analise_aiva', 'portal_nao_atualizou_cadastro'].includes(resposta.motivo_humano ?? '') &&
      obsPrev.includes('[BIOMETRIA_LINK:') && !obsPrev.includes('[BIOMETRIA_FEITA_LOJISTA:')
    ) {
      partes.push(`[BIOMETRIA_FEITA_LOJISTA:${new Date().toISOString()}]`)
    }
    // Contador de tentativas de furar o bot. Enquanto tentando, persiste n; ao forçar
    // BOT_DETECTADO, some (não regrava) pra que a reativação comece com contador zerado.
    if (autoDetected && !forcarBotDetectado) {
      partes.push(`[BOT_TROCAS:${trocasBot}]`)
    }
    // Marcador de reativação: só as contas marcadas aqui entram no follow-up de bot
    // (ver getLeadsForFollowup). Contas antigas de bot sem esse marcador ficam paradas.
    if (forcarBotDetectado) {
      partes.push('[BOT_REATIVAR]')
    }
    if (desistiu && !obsPrev.includes('[DESISTIU:')) {
      for (let i = partes.length - 1; i >= 0; i--) if (partes[i].startsWith('[DESCARTADO_MANUAL:')) partes.splice(i, 1)
      partes.push(...marcadoresDesistencia(lead.status, new Date()))
    }
    if (resposta.motivo_humano) partes.push(resposta.motivo_humano)

    // Merge dados novos com dados já acumulados e serializa como flag
    if (resposta.dados_coletados) {
      const novosDados = Object.fromEntries(
        Object.entries(resposta.dados_coletados as Record<string, string | null>)
          .filter(([, v]) => v && v !== 'null')
          .map(([k, v]) => [k, v as string])
      )
      const dadosMerged = { ...dadosAcumulados, ...novosDados }
      const dadosFlag = serializeDadosAcumulados(dadosMerged)
      if (dadosFlag) partes.push(dadosFlag)
    } else {
      // Nenhum dado novo, mas preserva os que já estavam acumulados
      const dadosFlag = serializeDadosAcumulados(dadosAcumulados)
      if (dadosFlag) partes.push(dadosFlag)
    }

    updates.observacoes = partes.join(' ').trim() || null
  }

  await supabaseAdmin.from('sdr_leads').update(updates).eq('id', lead.id)

  if (desistiu && lead.evotalks_opportunity_id) {
    try {
      await addOpportunityNote(Number(lead.evotalks_opportunity_id), `Lojista desistiu por enquanto — descartado pela VictorIA (estava em ${lead.status}). ${String(resposta.motivo_humano ?? '').replace(/^lojista_desistiu:?\s*/, '')}`.trim())
    } catch (err) {
      console.error('[desistencia] nota no card falhou:', err)
    }
  }


  // 12b. Nome do lead SEMPRE reflete o nome_varejo qualificado pela VictorIA —
  // mesmo nome que vai pro título da opp do Evo (linha ~1189). Assim painel e Evo
  // ficam sempre iguais e o nome (às vezes errado) da lista de disparo nunca prevalece.
  // Decisão do Aldo 2026-07-09: a fonte da verdade do nome é a qualificação → Evo.
  const nomeVarejo = resposta.dados_coletados?.nome_varejo as string | null | undefined
  if (nomeVarejo && lead.nome !== nomeVarejo) {
    await supabaseAdmin.from('sdr_leads').update({ nome: nomeVarejo }).eq('id', lead.id)
    lead.nome = nomeVarejo
    console.log(`Lead ${lead.id}: nome atualizado para "${nomeVarejo}" (qualificado)`)
  }

  // 13. CRM — Criar oportunidade, mover etapa e preencher formulário
  let oppId: number | null = lead.evotalks_opportunity_id ? Number(lead.evotalks_opportunity_id) : null
  // Sinal AUTORITATIVO de "cadastro completou AGORA" — vira true só quando os 12
  // campos passam na validação e o HubSpot é disparado (faltantes.length === 0).
  // O alerta ✅ se amarra nisso (não no frágil lead.status !== CADASTRO_RECEBIDO,
  // que pulava o alerta quando o card já estava na etapa Cadastro Recebido do Evo).
  let cadastroCompletoConfirmado = false
  try {
    // Detecta produto pra decidir pipeline:
    // - lead.produto === 'AIVA' (prospecção outbound) → sempre pipeline AIVA
    // - lead.produto === 'TRIAGEM' (lead inbound) → usa produto_interesse retornado
    //   pela TRIAGEM (AIVA ou SINGLO). Se ainda não foi detectado, espera próxima msg.
    const produtoInteresse = (resposta.dados_coletados?.produto_interesse ?? null) as 'AIVA' | 'SINGLO' | null
    const ehTriagem = lead.produto === 'TRIAGEM'
    const usarPipelineSinglo = ehTriagem && produtoInteresse === 'SINGLO'
    const usarPipelineAiva = !ehTriagem || produtoInteresse === 'AIVA'

    if (!oppId && (resposta.novo_status === 'INTERESSADO' || resposta.novo_status === 'PRE_APROVACAO')) {
      if (usarPipelineSinglo) {
        // Pipeline Singlo (17), stage Interessado (62)
        oppId = await createOpportunity({
          title: `${lead.nome} — Singlo (inbound)`,
          number: lead.telefone,
          city: lead.cidade ?? undefined,
          pipelineId: PIPELINE_SINGLO,
          stageId: SINGLO_STAGES.INTERESSADO,
          chatId: chatId || lead.evotalks_chat_id || undefined,
          clientId: clientId || lead.evotalks_client_id || undefined,
        })
        await supabaseAdmin
          .from('sdr_leads')
          .update({ evotalks_opportunity_id: String(oppId) })
          .eq('id', lead.id)
        console.log(`CRM: Oportunidade Singlo #${oppId} criada em "Interessado" pra ${lead.nome}`)

        // Lead inbound Singlo → aplica tag INBOUND
        try {
          await addOpportunityTags(oppId, [TAG_IDS.INBOUND])
        } catch (err) {
          console.log(`CRM: Erro ao adicionar tag INBOUND na opp Singlo #${oppId}:`, err)
        }
      } else if (usarPipelineAiva) {
        // Pipeline AIVA (15), stage Interessado (47) — comportamento padrão
        const tituloPrefixo = ehTriagem ? '(inbound) ' : ''
        oppId = await createOpportunity({
          title: `${tituloPrefixo}${lead.nome} — AIVA`,
          number: lead.telefone,
          city: lead.cidade ?? undefined,
          chatId: chatId || lead.evotalks_chat_id || undefined,
          clientId: clientId || lead.evotalks_client_id || undefined,
        })
        // Lead inbound (TRIAGEM) identificado como AIVA → CONVERTE pra produto AIVA.
        // A partir da próxima mensagem usa o prompt AIVA e segue a jornada completa
        // (coleta de dados → pré-aprovação → cadastro), igual lead disparado.
        // Sem isso o lead ficaria preso no prompt TRIAGEM pra sempre.
        const updateLead: Record<string, unknown> = { evotalks_opportunity_id: String(oppId) }
        if (ehTriagem) updateLead.produto = 'AIVA'
        await supabaseAdmin
          .from('sdr_leads')
          .update(updateLead)
          .eq('id', lead.id)
        console.log(`CRM: Oportunidade AIVA #${oppId} criada para ${lead.nome}${ehTriagem ? ' (inbound→AIVA convertido)' : ''}`)

        // Aplica tag AIVA (sempre) + tag INBOUND se for lead inbound (TRIAGEM)
        const tagsParaAplicar: number[] = [TAG_IDS.AIVA]
        if (ehTriagem) tagsParaAplicar.push(TAG_IDS.INBOUND)
        try {
          await addOpportunityTags(oppId, tagsParaAplicar)
        } catch (err) {
          console.log(`CRM: Erro ao adicionar tags na oportunidade #${oppId}:`, err)
        }
      } else {
        // TRIAGEM ainda sem produto identificado — espera próxima msg da VictorIA
        console.log(`[TRIAGEM] Lead ${lead.telefone}: aguardando produto_interesse antes de criar opp`)
      }
    }

    // Move de "Início" para "Interessado" quando lead responde.
    // changeStageSeAvanco NUNCA regride — se a opp já está em fase avançada
    // (Cadastro Recebido, Treinar, etc), o move é ignorado. Defesa dupla junto
    // com o guard universal de status no início do handler.
    if (oppId && resposta.novo_status === 'INTERESSADO') {
      try {
        const r = await changeStageSeAvanco(oppId, STAGES.INTERESSADO)
        console.log(`CRM: Oportunidade #${oppId} → Interessado (${r.moved ? 'movido' : r.motivo})`)
      } catch (err) {
        console.log(`CRM: Erro ao mover para Interessado #${oppId}:`, err)
      }
    }

    if (oppId) {
      // Vincula chat à oportunidade se ainda não tem (corrige oportunidades antigas)
      if (chatId) {
        try {
          await linkChatToOpportunity(oppId, Number(chatId))
        } catch (err) {
          console.log(`CRM: Não foi possível vincular chat à oportunidade #${oppId}:`, err)
        }
      }

      // Atualiza título da oportunidade se nome_varejo foi coletado agora
      if (nomeVarejo) {
        await updateOpportunityTitle(oppId, `${nomeVarejo} — AIVA`)
      }

      // Preenche dados coletados no formulário do CRM.
      // Envia TODOS os dados acumulados (não só os novos do turn atual) — bug raiz
      // detectado 2026-05-13 (GR Celulares): VictorIA marcava PRE_APROVACAO
      // mas updateOpportunityForms só atualizava os campos novos do turn, e a
      // validação subsequente da Fase 1 via formsdata via apenas 1-2 campos →
      // revertia status pra INTERESSADO. Mandar dados acumulados resolve isso.
      const dadosCompletos = {
        ...dadosAcumulados,
        ...(resposta.dados_coletados as Record<string, string | null | undefined> ?? {}),
      } as Record<string, string | null | undefined>
      // Cidade/UF vem da RECEITA, não do lojista (regra 16/09/2026, Aldo): a
      // pergunta "em que cidade fica a loja?" saiu do fluxo, mas o dado continua
      // útil (tela de Clientes, relatórios). Só preenche se ainda estiver vazio —
      // o que o lojista já tiver dito antes vale mais que o cadastro da Receita.
      if (cnpjInfoNovo?.cidadeUf && !dadosCompletos.regiao_varejo) {
        dadosCompletos.regiao_varejo = cnpjInfoNovo.cidadeUf
        if (!lead.cidade) {
          try {
            await supabaseAdmin.from('sdr_leads').update({ cidade: cnpjInfoNovo.cidadeUf }).eq('id', lead.id)
          } catch (e) { console.warn('[cidade-receita] não gravou no lead:', e) }
        }
      }
      if (Object.keys(dadosCompletos).length > 0) {
        await updateOpportunityForms(oppId, dadosCompletos, lead.telefone)
      }

      // Detecta 3+ lojas e aplica tag "Importante" (mantém AIVA)
      const numLojasRaw = resposta.dados_coletados?.numero_lojas
      if (numLojasRaw) {
        const num = Number(String(numLojasRaw).replace(/\D/g, ''))
        if (!Number.isNaN(num) && num >= 3) {
          try {
            await addOpportunityTags(oppId, [TAG_IDS.AIVA, TAG_IDS.IMPORTANTE])
            await supabaseAdmin.from('sdr_leads').update({ importante: true }).eq('id', lead.id)
            console.log(`CRM: Tag "Importante" aplicada na oportunidade #${oppId} (${num} lojas)`)
          } catch (err) {
            console.log(`CRM: Erro ao adicionar tag Importante na oportunidade #${oppId}:`, err)
          }
        }
      }

      // NOTA (29/05/2026): a etiqueta "Atend Humano" no Evo foi DESCONTINUADA.
      // Atendimento humano agora é controlado 100% pelo painel via acionar_humano
      // (Supabase). A VictorIA detecta na conversa e seta a flag; o Nei vê no
      // filtro "Aguardando humano" e clica "Atendido". Fonte única, sem dessync.

      // ── Detecção de Fase 3 completa PELOS DADOS (não pelo novo_status do modelo) ──
      // Bug raiz 2026-07-10 (Loja Allshopp): o lead mandou os 5 dados da Fase 3 numa
      // mensagem só, a VictorIA confirmou mas AINDA perguntou cnpjs_adicionais (não
      // marcou CADASTRO_RECEBIDO) e o lead nunca respondeu → o "turno de conclusão"
      // nunca veio → HubSpot e alerta ✅ nunca dispararam. O gatilho do bloco abaixo
      // agora é a COMPLETUDE DOS DADOS (determinística), com o novo_status do modelo
      // como caminho alternativo. Idempotência via flag [CAD_ALERTADO] em observacoes
      // (o write geral §12 preserva marcadores [..] entre turnos) — imune ao sync 4b
      // marcar CADASTRO_RECEBIDO antes (que roubava a transição do guard por status).
      // 16/09/2026: a Fase 3 encolheu pro e-mail do sócio. Se esta lista mantivesse os
      // campos removidos, `fase3NosDados` nunca mais seria true e a conclusão dependeria
      // só do modelo marcar CADASTRO_RECEBIDO — que é exatamente o bug Allshopp (10/07).
      const FASE3_CAMPOS_DADOS = ['email_socio'] as const
      const fase3NosDados = FASE3_CAMPOS_DADOS.every((k) => dadosCompletos[k]?.toString().trim())
      const cadJaAlertado = (lead.observacoes ?? '').includes('[CAD_ALERTADO]')
      const cadEntrouPeloModelo = resposta.novo_status === 'CADASTRO_RECEBIDO'

      // FASE 1 completa → move pra Pré Aprovação + envia Google Sheets.
      // 16/10/2026 (Aldo): nº de lojas saiu da checagem — o formulário do varejo, no portal
      // da AIVA, pede os mesmos dados de novo, e a Track não usa esse número pra nada. Ficam
      // os 4 que importam: nome e telefone do sócio (quem a cobrança procura), nome da loja
      // (título do card) e CNPJ — o único que é trava de verdade, porque roda na Receita e
      // barra loja com menos de 1 ano.
      // Só dispara na TRANSIÇÃO (lead estava em outro status antes). Se já estava
      // PRE_APROVACAO e só mandou uma msg espontânea, não re-executa.
      if (resposta.novo_status === 'PRE_APROVACAO' && lead.status !== 'PRE_APROVACAO') {
        // Validação dos 7 campos obrigatórios da Fase 1 ANTES de mover stage e
        // mandar Google Sheets. Defesa contra IA marcando completude prematura.
        //
        // Validação DUPLA:
        // 1) Evo Talks formsdata (estado oficial após updateOpportunityForms)
        // 2) dadosAcumulados do Supabase (fonte da verdade — VictorIA acumulou
        //    durante a conversa). Cobre o caso onde Evo Talks ainda não sincronizou.
        //
        // Um campo só é considerado "faltante" se ESTIVER VAZIO EM AMBOS os lugares.
        const oppPreCheck = await getOpportunity(oppId)
        const formsPreCheck = (oppPreCheck.formsdata ?? {}) as Record<string, string | null>
        const camposFase1: Record<string, { fieldId: string; dadosKey: string }> = {
          nome_socio:              { fieldId: 'da6ddf70', dadosKey: 'nome_socio' },
          telefone:                { fieldId: 'db8569f0', dadosKey: 'telefone_socio' },
          nome_varejo:             { fieldId: 'dcacfa00', dadosKey: 'nome_varejo' },
          cnpj_matriz:             { fieldId: 'dd2ab580', dadosKey: 'cnpj_matriz' },
        }
        const dadosMergedCheck: Record<string, string | undefined> = {
          ...dadosAcumulados,
          ...(resposta.dados_coletados as Record<string, string | undefined> ?? {}),
        }
        // Telefone do sócio: se VictorIA não preencheu mas o lead respondeu "Este"
        // ou similar, usa o telefone do próprio WhatsApp como fallback
        if (!dadosMergedCheck.telefone_socio?.toString().trim()) {
          dadosMergedCheck.telefone_socio = lead.telefone
        }
        const faltantesFase1 = Object.entries(camposFase1)
          .filter(([, { fieldId, dadosKey }]) => {
            // HC Tech (28/10/2026): o lojista respondeu "Sim" à pergunta do CNPJ, o modelo gravou
            // cnpj_matriz=Sim e, como "não vazio" bastava, a pré-aprovação saiu sem CNPJ. A conferência
            // da Receita também não pega (só roda com 14 dígitos). CNPJ só conta como preenchido se
            // tiver 14 dígitos e fechar o dígito verificador, no Evo ou no acumulado.
            if (dadosKey === 'cnpj_matriz') {
              const ehCnpj = (v: unknown) => {
                const d = String(v ?? '').replace(/\D/g, '')
                return d.length === 14 && cnpjDvValido(d)
              }
              return !ehCnpj(formsPreCheck[fieldId]) && !ehCnpj(dadosMergedCheck[dadosKey])
            }
            const evoVazio = !formsPreCheck[fieldId]?.toString().trim()
            const supaVazio = !dadosMergedCheck[dadosKey]?.toString().trim()
            return evoVazio && supaVazio
          })
          .map(([label]) => label)

        if (faltantesFase1.length > 0) {
          console.warn(`Pré Aprovação bloqueada — opp #${oppId} incompleto: ${faltantesFase1.join(', ')}`)
          await addOpportunityNote(oppId, `ℹ️ VictorIA marcou PRE_APROVACAO cedo, mas ainda faltam: ${faltantesFase1.join(', ')}. Etapa do Evo inalterada e Google Sheets não enviado — a VictorIA segue coletando esses dados (sem regressão de etapa).`)

          await supabaseAdmin
            .from('sdr_leads')
            .update({ status: 'INTERESSADO' })
            .eq('id', lead.id)

          // 08/09/2026 (caso Gzimports): a mensagem "já tenho tudo pra enviar
          // sua pré-aprovação" JÁ saiu — sem isto o lead ficava esperando 24h por
          // uma análise que nunca começa. Pergunta na hora o primeiro dado que
          // falta (1 pergunta por vez), como continuação natural da conversa.
          const PERGUNTA_FALTANTE: Record<string, string> = {
            nome_socio: 'Ah, só faltou um dado pra eu fechar: qual o nome do responsável pela loja (o sócio)?',
            cnpj_matriz: 'Ah, só faltou um dado pra eu fechar: qual o CNPJ da loja? (são 14 números)',
            nome_varejo: 'Ah, só faltou um dado pra eu fechar: qual o nome da loja?',
            telefone: 'Ah, só faltou um dado pra eu fechar: qual o telefone do responsável? (pode ser este mesmo)',
          }
          const perguntaFaltante = PERGUNTA_FALTANTE[faltantesFase1[0]]
          if (perguntaFaltante) {
            try {
              await sendText(lead.telefone, perguntaFaltante, chatId || null)
              await supabaseAdmin.from('sdr_mensagens').insert({ lead_id: lead.id, direcao: 'out', conteudo: perguntaFaltante })
            } catch (errPf) {
              console.error(`[fase1_incompleta] falha ao perguntar ${faltantesFase1[0]} pra ${lead.telefone}:`, errPf)
            }
          }

          const msg =
            `ℹ️ *${lead.nome}* (${lead.telefone}) — a VictorIA ainda está coletando a qualificação (faltam: ${faltantesFase1.join(', ')}).\n` +
            `Nada mudou de etapa no Evo — ela ${perguntaFaltante ? 'já perguntou o que falta e ' : ''}continua a conversa normalmente.`
          if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, msg)
          if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, msg)

          // Pula o resto do bloco de transição (não move stage, não envia Sheets)
          return NextResponse.json({ ok: true, bloqueado: 'fase1_incompleta', faltantes: faltantesFase1 })
        }

        const rPre = await changeStageSeAvanco(oppId, STAGES.PRE_APROVACAO)
        await addOpportunityNote(oppId, `Qualificação inicial (7 dados) coletada pela VictorIA via WhatsApp. Aguardando análise AIVA.`)
        console.log(`CRM: Oportunidade #${oppId} → Pré Aprovação (${rPre.moved ? 'movido' : rPre.motivo})`)

        // 19/10/2026 (Aldo): a planilha "AIVA APROVAÇÃO" saiu do fluxo. Ela existia pra AIVA ler os
        // dados que a VictorIA coletava; desde o fim da Fase 3 o pré-cadastro vai direto pro
        // formulário da AIVA pelo /registros, então a planilha só acumulava linha que ninguém lê —
        // e, com 3 dos 12 campos fora da coleta, linha cada vez mais vazia.
        // O `getOpportunity` continua: o bloco de pré-cadastro logo abaixo lê o CNPJ matriz de
        // `forms`, com `dadosCompletos` só como reserva.
        const opp = await getOpportunity(oppId)
        const forms = (opp.formsdata ?? {}) as Record<string, string | null>

        // ─── PRÉ-CADASTRO LIBERADO JÁ NA PRÉ-APROVAÇÃO (Aldo 17/09/2026) ────────
        // Antes isto só rodava quando o card chegava na etapa 49 — e quem movia
        // pra 49 era o Nei, na mão, no Evo. Ou seja: o CNPJ ficava invisível no
        // /registros até ele lembrar de arrastar o card. Agora o registro nasce
        // aqui, junto com a pré-aprovação: o Nei abre o /registros, lança o CNPJ
        // no form da AIVA e o clique move o card pra Cadastro Recebido sozinho
        // (POST /api/registros). O upsert é idempotente — o handler da etapa 49
        // continua rodando o dele sem duplicar, e os CNPJs adicionais entram na
        // conclusão da Fase 3, como sempre.
        try {
          const cnpjMatriz54 = extrairCnpjs(String(forms['dd2ab580'] ?? dadosCompletos.cnpj_matriz ?? ''))[0] ?? null
          if (cnpjMatriz54) {
            await supabaseAdmin.from('sdr_registros_cnpj').upsert(
              [{ lead_id: lead.id, loja: lead.nome, telefone: lead.telefone, cnpj: cnpjMatriz54, tipo: 'matriz', status: 'informada' }],
              { onConflict: 'lead_id,cnpj', ignoreDuplicates: true },
            )
            console.log(`[PRE_CADASTRO_54] ${lead.telefone}: matriz ${cnpjMatriz54} liberada pro pré-cadastro na Pré Aprovação`)
          } else {
            console.warn(`[PRE_CADASTRO_54] ${lead.telefone}: sem CNPJ matriz válido — registro não criado`)
          }
        } catch (err) {
          console.error(`[PRE_CADASTRO_54] Falha ao registrar CNPJ matriz de ${lead.telefone}:`, err)
        }
      }
      // FASE 3 completa (12 dados) → envia HubSpot.
      // GUARD DE TRANSIÇÃO REAL: lead.status é o valor sincronizado com o Evo NO
      // INÍCIO deste request (item 4b), antes da Claude rodar — nunca mutado depois.
      // Conclusão da Fase 3 — entra por DOIS gatilhos:
      //   (a) modelo marcou CADASTRO_RECEBIDO (comportamento original), OU
      //   (b) os 4 dados da Fase 3 estão completos nos dados acumulados, mesmo que o
      //       modelo tenha retornado INTERESSADO (bug Allshopp 2026-07-10 — ver acima).
      //       Restrito a INTERESSADO/CADASTRO_RECEBIDO pra não rodar em fases
      //       posteriores (EM_ANALISE_AIVA+ sempre têm os dados completos).
      // Idempotência: flag [CAD_ALERTADO] substitui o guard por status de 2026-07-09
      // (Imports Store: 9 alertas duplicados). O guard `lead.status !== CADASTRO_RECEBIDO`
      // era frágil: o sync 4b podia gravar CADASTRO_RECEBIDO ANTES desta volta rodar
      // e a transição (HubSpot + alerta ✅) se perdia pra sempre. A flag é gravada no
      // exato momento do ✅ e preservada pelo write geral (§12) — sem re-alerta E sem
      // transição perdida. Backfill 2026-07-10: leads já pós-cadastro receberam a flag.
      else if (
        (cadEntrouPeloModelo ||
          (fase3NosDados && ['INTERESSADO', 'CADASTRO_RECEBIDO'].includes(lead.status))) &&
        !cadJaAlertado
      ) {
        const opp = await getOpportunity(oppId)
        const forms = (opp.formsdata ?? {}) as Record<string, string | null>

        // Valida os 12 campos ANTES de disparar HubSpot — defesa contra erro
        // da VictorIA marcando CADASTRO_RECEBIDO prematuramente. Os 12 campos
        // obrigatórios são os do formulário Qualificação Varejo do Evo Talks.
        // Validação DUPLA (igual Fase 1): um campo só é "faltante" se estiver
        // vazio EM AMBOS — Evo Talks formsdata E Supabase dadosAcumulados.
        // O Supabase é a fonte da verdade (a VictorIA acumula os dados durante
        // a conversa); o Evo Talks pode não ter sincronizado todos ainda.
        // Bug raiz 2026-05-15 (teste Aldo): localização coletada pela VictorIA
        // (estava no Supabase) mas não sincronizada → HubSpot bloqueado à toa.
        const dadosMergedF3: Record<string, string | undefined> = {
          ...dadosAcumulados,
          ...(resposta.dados_coletados as Record<string, string | undefined> ?? {}),
        }
        if (!dadosMergedF3.telefone_socio?.toString().trim()) {
          dadosMergedF3.telefone_socio = lead.telefone
        }
        // 16/10/2026 (Aldo): email_socio, numero_lojas e cnpjs_adicionais SAÍRAM com o fim da
        // FASE 3 — quem pede esses dados agora é a AIVA, no formulário do varejo. Deixar os três
        // aqui seria pior do que inócuo: eles nunca mais seriam preenchidos, então TODO lead do
        // stage 49 cairia no ramo de bloqueio abaixo — status revertido pra INTERESSADO, HubSpot
        // e alerta de cadastro completo nunca disparando, e alerta falso de card travado no 3º
        // turno. Mesma lista de lib/cadastro-recebido.ts.
        const camposObrigatorios: Record<string, { fieldId: string; dadosKey: string }> = {
          nome_socio:              { fieldId: 'da6ddf70', dadosKey: 'nome_socio' },
          telefone:                { fieldId: 'db8569f0', dadosKey: 'telefone_socio' },
          nome_varejo:             { fieldId: 'dcacfa00', dadosKey: 'nome_varejo' },
          cnpj_matriz:             { fieldId: 'dd2ab580', dadosKey: 'cnpj_matriz' },
        }
        // Valor resolvido: Evo Talks formsdata OU Supabase (o que tiver preenchido)
        const valorF3 = (c: { fieldId: string; dadosKey: string }): string =>
          (forms[c.fieldId]?.toString().trim() || dadosMergedF3[c.dadosKey]?.toString().trim() || '')

        // 19/10/2026: aqui existiam dois auto-preenchimentos de `cnpjs_adicionais` (loja única e
        // resposta negativa do lead). Os dois liam `camposObrigatorios.numero_lojas` e
        // `.cnpjs_adicionais`, que SAÍRAM da lista em 16/10 com o fim da Fase 3 — o acesso devolvia
        // `undefined`, e `valorF3(undefined)` quebrava este bloco inteiro com TypeError, levando
        // junto o HubSpot, o complemento da planilha AIVA APROVAÇÃO e o marcador [CAD_ALERTADO].
        // Nada a reconstruir: os dois campos não são mais coletados nem cobrados.
        const faltantes = Object.entries(camposObrigatorios)
          .filter(([, c]) => !valorF3(c))
          .map(([label]) => label)

        if (faltantes.length > 0 && !cadEntrouPeloModelo) {
          // Entrou pela detecção por dados mas a validação completa (12 campos) ainda
          // acha buraco (ex.: 2+ lojas sem cnpjs_adicionais). Não é o modelo marcando
          // cedo — é só a Fase 3 ainda em andamento. Sai em silêncio, sem contador de
          // bloqueio (senão o 🚨 de "travado" dispararia falso a cada turno) e sem
          // mexer em status/observacoes. A VictorIA segue coletando normalmente.
          console.log(`[fase3-dados] opp #${oppId}: 4 campos base ok mas faltam ${faltantes.join(', ')} — aguardando coleta (sem bloqueio).`)
        } else if (faltantes.length > 0) {
          // Bloqueia HubSpot e reverte pra INTERESSADO pro lead continuar na Fase 3.
          // ALERTA HUMANO É CONDICIONAL: só avisa Aldo/Nei se TRAVAR DE VERDADE
          // (LIMITE_BLOQUEIO bloqueios consecutivos). O transitório (a VictorIA marca
          // completo cedo num turno e segue coletando no próximo) fica SILENCIOSO —
          // o write geral de observacoes zera o contador a cada turno de progresso,
          // então o contador só sobe em bloqueios seguidos sem coleta no meio.
          console.warn(`HubSpot bloqueado — opp #${oppId} incompleto: ${faltantes.join(', ')}`)

          // Contador: o valor anterior está no lead.observacoes em memória (início do
          // turno). Releio o obs ATUAL do banco (o write geral acima já gravou os DADOS
          // frescos, mas sem o contador) pra regravar preservando esses dados.
          const LIMITE_BLOQUEIO = 3
          const nBloq = parseInt((lead.observacoes ?? '').match(/\[CAD_BLOQUEIO:(\d+)\]/)?.[1] ?? '0', 10) + 1
          const { data: curObsRow } = await supabaseAdmin
            .from('sdr_leads').select('observacoes').eq('id', lead.id).maybeSingle()
          const obsCur = (curObsRow?.observacoes ?? '').replace(/\s*\[CAD_BLOQUEIO:\d+\]\s*/g, ' ').trim()
          const novaObs = `[CAD_BLOQUEIO:${nBloq}] ${obsCur}`.trim()

          await addOpportunityNote(oppId, `ℹ️ VictorIA marcou CADASTRO_RECEBIDO cedo, mas ainda faltam: ${faltantes.join(', ')} (bloqueio nº ${nBloq}). Etapa do Evo inalterada (segue em Cadastro Recebido); VictorIA continua coletando. Não enviado ao HubSpot ainda (sem regressão de etapa).`)

          await supabaseAdmin
            .from('sdr_leads')
            .update({ status: 'INTERESSADO', observacoes: novaObs })
            .eq('id', lead.id)

          // Só alerta no travamento real (exatamente no limite — uma vez, sem spam).
          if (nBloq === LIMITE_BLOQUEIO) {
            const msg =
              `🚨 *${lead.nome}* (${lead.telefone}) — parece TRAVADO: a VictorIA marcou cadastro completo ${nBloq}x seguidas mas seguem faltando: ${faltantes.join(', ')}.\n` +
              `O card segue em Cadastro Recebido no Evo (não regrediu) — só não foi pro HubSpot ainda. Pode precisar de um help manual.`
            if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, msg)
            if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, msg)
          } else {
            console.log(`HubSpot bloqueado (nº ${nBloq}/${LIMITE_BLOQUEIO} — transitório, sem alerta) — opp #${oppId}`)
          }

          // Sobrescreve a resposta pra quem ler depois saber que não foi transição real
          resposta.novo_status = 'INTERESSADO'
        } else {
          // Monta o pacote de dados a partir do valor resolvido (Evo Talks OU Supabase).
          // Os 5 campos que saíram da coleta em 16/09/2026 não são mais exigidos, mas
          // seguem no pacote quando EXISTEM (lead antigo, ou a cidade que o sistema
          // preenche sozinho pela Receita) — por isso são lidos direto, sem passar
          // por camposObrigatorios, que já não os contém.
          const valorLegado = (fieldId: string, dadosKey: string) => valorF3({ fieldId, dadosKey })
          const dados12 = {
            nome_socio:              valorF3(camposObrigatorios.nome_socio),
            // email_socio, numero_lojas e cnpjs_adicionais saíram de `camposObrigatorios` em 16/10
            // junto com a Fase 3, mas continuaram sendo lidos de lá até 19/10 — `undefined.fieldId`,
            // TypeError, e o pacote inteiro (HubSpot + planilha) morria aqui. São legados como os
            // outros cinco: entram quando EXISTEM (lead antigo), vazios quando não.
            email_socio:             valorLegado('dafa40f0', 'email_socio'),
            telefone:                valorF3(camposObrigatorios.telefone),
            nome_varejo:             valorF3(camposObrigatorios.nome_varejo),
            cnpj_matriz:             valorF3(camposObrigatorios.cnpj_matriz),
            faturamento_anual:       valorLegado('ddb960f0', 'faturamento_anual'),
            valor_boleto_mensal:     valorLegado('de2cbc30', 'valor_boleto_mensal'),
            regiao_varejo:           valorLegado('dede58f0', 'regiao_varejo'),
            numero_lojas:            valorLegado('df6f9c70', 'numero_lojas'),
            localizacao_lojas:       valorLegado('e0099280', 'localizacao_lojas'),
            possui_outra_financeira: valorLegado('e07d62f0', 'possui_outra_financeira'),
            cnpjs_adicionais:        valorLegado('e0f66380', 'cnpjs_adicionais'),
          }

          // Sincroniza o Evo Talks com os 12 campos antes de avançar — garante
          // que o formulário Qualificação Varejo fica completo (corrige campos
          // que a VictorIA coletou mas não chegaram a sincronizar).
          try {
            await updateOpportunityForms(oppId, {
              nome_socio: dados12.nome_socio,
              email_socio: dados12.email_socio,
              nome_varejo: dados12.nome_varejo,
              cnpj_matriz: dados12.cnpj_matriz,
              faturamento_anual: dados12.faturamento_anual,
              valor_boleto_mensal: dados12.valor_boleto_mensal,
              regiao_varejo: dados12.regiao_varejo,
              numero_lojas: dados12.numero_lojas,
              localizacao_lojas: dados12.localizacao_lojas,
              possui_outra_financeira: dados12.possui_outra_financeira,
              cnpjs_adicionais: dados12.cnpjs_adicionais,
            }, dados12.telefone)
          } catch (err) {
            console.error(`Erro ao sincronizar formulário Evo Talks — opp #${oppId}:`, err)
          }

          // TRAVA ATÔMICA da conclusão (bug SpeedCell 2026-07-28: dois turnos
          // seguidos completaram — o auto "não possui" da loja única fechou os
          // 12 no turno da cidade E o turno do "somente esse" fechou de novo,
          // duplicando HubSpot/planilha/alerta). A checagem antiga do
          // [CAD_ALERTADO] (leitura no início vs escrita no fim) não era
          // atômica. Agora a flag é gravada com condição NO BANCO: só UM turno
          // consegue — quem perder sai do bloco sem efeitos colaterais.
          const { data: obsRowCad } = await supabaseAdmin
            .from('sdr_leads').select('observacoes').eq('id', lead.id).maybeSingle()
          const obsCad = (obsRowCad?.observacoes ?? '').replace(/\s*\[CAD_ALERTADO\]\s*/g, ' ').trim()
          const { data: claim } = await supabaseAdmin
            .from('sdr_leads')
            .update({ status: 'CADASTRO_RECEBIDO', observacoes: `[CAD_ALERTADO] ${obsCad}`.trim() })
            .eq('id', lead.id)
            .not('observacoes', 'like', '%[CAD_ALERTADO]%')
            .select('id')
          if (!claim || claim.length === 0) {
            // Outro turno já reivindicou a conclusão — só garante o status e sai.
            console.log(`[cadastro-completo] opp #${oppId}: conclusão já reivindicada por turno anterior — sem re-disparo.`)
            resposta.novo_status = 'CADASTRO_RECEBIDO'
            return NextResponse.json({ ok: true, dedup: 'cadastro_ja_concluido' })
          }

          cadastroCompletoConfirmado = true
          resposta.novo_status = 'CADASTRO_RECEBIDO'

          // 19/10/2026 (Aldo): o envio pro HubSpot saiu daqui, junto com a planilha. Os dados
          // seguem indo pro formulário da oportunidade no Evo (`updateOpportunityForms` acima),
          // que é o que o Nei lê; o HubSpot não era consultado por ninguém no fluxo novo.
          await addOpportunityNote(oppId, `Cadastro completo coletado pela VictorIA.`)
          console.log(`CRM: Oportunidade #${oppId} → Cadastro Completo`)
        }
      } else if (resposta.novo_status === 'NAO_QUALIFICADO') {
        await addOpportunityNote(oppId, resposta.motivo_humano === 'ja_cliente_aiva_outro_canal'
          ? 'Lead não qualificado: disse que já trabalha com a AIVA por outro canal (não é cliente da Track) — encerrado sem proposta'
          : `Lead não qualificado: ${resposta.motivo_humano ?? 'sem perfil'}`)
        // CNPJ < 1 ano → card vai pra etapa 93 "Lojas menos de 01 Ano" (Aldo
        // 08/09/2026): o Nei enxerga no kanban quem volta a valer daqui a meses.
        if (resposta.motivo_humano === 'cnpj_menos_de_1_ano') {
          try {
            await changeOpportunityStage(oppId, STAGES.MENOS_1_ANO)
            console.log(`CRM: Oportunidade #${oppId} → Lojas menos de 01 Ano (stage ${STAGES.MENOS_1_ANO})`)
          } catch (err) {
            console.log(`CRM: Erro ao mover para Lojas menos de 01 Ano #${oppId}:`, err)
          }
        }
        // CNPJ com situação ≠ ATIVA na Receita → etapa 94 "CNPJ Irregular na Receita"
        // (Aldo 10/09/2026): o Nei enxerga quem pode voltar depois de regularizar.
        if (String(resposta.motivo_humano ?? '').startsWith('cnpj_irregular_receita')) {
          try {
            await changeOpportunityStage(oppId, STAGES.CNPJ_IRREGULAR)
            console.log(`CRM: Oportunidade #${oppId} → CNPJ Irregular na Receita (stage ${STAGES.CNPJ_IRREGULAR})`)
          } catch (err) {
            console.log(`CRM: Erro ao mover para CNPJ Irregular na Receita #${oppId}:`, err)
          }
        }
      } else if (resposta.novo_status === 'BOT_DETECTADO') {
        // Chatbot/atendimento automático detectado pela VictorIA em qualquer fase.
        // Move opp pro stage 69 (Bot Detectado) no pipeline AIVA, fora do funil ativo.
        try {
          await changeOpportunityStage(oppId, STAGES.BOT_DETECTADO)
          await addOpportunityNote(oppId, `Bot/atendimento automático detectado pela VictorIA. Sem acesso ao decisor humano.`)
          console.log(`CRM: Oportunidade #${oppId} → Bot Detectado (stage ${STAGES.BOT_DETECTADO})`)
        } catch (err) {
          console.log(`CRM: Erro ao mover para Bot Detectado #${oppId}:`, err)
        }
      } else if (resposta.novo_status === 'ODRES' || resposta.novo_status === 'UME') {
        // Lojista já usa Odres OU UME → transfere pro funil 19 (etapa "Parcelex" 84)
        // com a tag correspondente. A API do Evo não move opp entre funis: recria no
        // 19 e apaga a antiga (§evotalks).
        const tagId = resposta.novo_status === 'ODRES' ? TAG_IDS.ODRES : TAG_IDS.UME
        try {
          const novaOpp = await transferirParaFunil19({
            oldOppId: oppId,
            title: `${lead.nome} — AIVA`,
            number: lead.telefone,
            city: lead.cidade ?? undefined,
            tagId,
          })
          await supabaseAdmin.from('sdr_leads')
            .update({ evotalks_opportunity_id: String(novaOpp) })
            .eq('id', lead.id)
          console.log(`CRM: Lead ${resposta.novo_status} ${lead.telefone} transferido pro funil 19/84 (opp #${novaOpp}, tag ${tagId})`)
        } catch (err) {
          console.log(`CRM: Erro ao transferir lead ${resposta.novo_status} #${oppId}:`, err)
        }
      }
    }
  } catch (err) {
    console.error('Erro ao atualizar CRM:', err)
  }

  // 14. Alertas para humanos — só disparam na TRANSIÇÃO de status, não em cada msg.
  //
  // ─── SENHA DE VENDEDOR/GERENTE QUE NÃO VEIO — marcador pro /excecoes (21/09) ───
  // O acionamento só alerta na transição false→true; lead já na fila humana re-aciona
  // em silêncio. Foi assim que a L. A CELL ficou 3 semanas esperando o usuário da
  // gerente. O marcador (1× por lead) põe o caso na tela de exceções com a data.
  if ((resposta.motivo_humano ?? '').trim().startsWith('senha_usuario_nao_chegou') && !(lead.observacoes ?? '').includes('[SENHA_USUARIO_NAO_CHEGOU:')) {
    try {
      const { data: frescoU } = await supabaseAdmin.from('sdr_leads').select('observacoes').eq('id', lead.id).maybeSingle()
      const detalhe = String(resposta.motivo_humano).replace(/^senha_usuario_nao_chegou:?\s*/, '').replace(/[\[\]]/g, '').slice(0, 80)
      await supabaseAdmin.from('sdr_leads')
        .update({ observacoes: `${frescoU?.observacoes ?? lead.observacoes ?? ''} [SENHA_USUARIO_NAO_CHEGOU:${new Date().toISOString()}${detalhe ? `|${detalhe}` : ''}]`.trim() })
        .eq('id', lead.id)
      await registrarAvisos('senha_usuario', [{ leadId: lead.id, loja: lead.nome, telefone: lead.telefone, status: lead.status, detalhe: detalhe || null }])
    } catch (e) { console.error('[SENHA_USUARIO] marcador não gravado:', e) }
  }

  // ─── BIOMETRIA REPROVADA: AS FOTOS CHEGARAM — AVISA O NEI NO WHATSAPP (Aldo 19/10/2026) ───
  // Até aqui `biometria_docs_recebidos` só acendia a fila do painel (`acionar_humano`), e o
  // painel ninguém olha de hora em hora. As fotos ficam na Evo e precisam ir pra AIVA e ser
  // APAGADAS depois — quanto mais tempo paradas, pior (é RG/CNH e rosto). Por isso o aviso sai
  // pelo WhatsApp do Nei, UMA vez por lead: o marcador evita que cada mensagem seguinte do
  // lojista reavise (o motivo se repete enquanto a conversa continua).
  if (resposta.motivo_humano === 'biometria_docs_recebidos' && !(lead.observacoes ?? '').includes('[BIO_DOCS_AVISADO:')) {
    try {
      const { data: frescoB } = await supabaseAdmin.from('sdr_leads').select('observacoes').eq('id', lead.id).maybeSingle()
      await supabaseAdmin.from('sdr_leads')
        .update({ observacoes: `${frescoB?.observacoes ?? lead.observacoes ?? ''} [BIO_DOCS_AVISADO:${new Date().toISOString()}]`.trim() })
        .eq('id', lead.id)
      const avisoBio =
        `🪪 *BIOMETRIA — as fotos chegaram*\n\n` +
        `*${lead.nome}* (${lead.telefone}) mandou na conversa o documento com foto e a selfie do sócio.\n\n` +
        `Abrir o chat no Evo, baixar as duas, encaminhar pra AIVA refazer a verificação e avisar o lojista quando voltar.\n` +
        `⚠️ Depois de encaminhar, APAGAR as fotos do Evo — é RG/CNH e rosto.`
      if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, avisoBio)
      else console.error('[BIO_DOCS] NEI_WHATSAPP vazio — ninguém foi avisado das fotos')
    } catch (e) { console.error('[BIO_DOCS] aviso ao Nei falhou:', e) }
  }

  // ─── REENVIO DE SENHA — A VICTORIA RESOLVE, NÃO SÓ AVISA (Aldo/Mauricio 18/09) ───
  // De manhã o pedido do Aldo era: "a VictorIA podia checar se tem o botão Reenviar
  // senha no card e reenviar". Não dava — a API pública só escrevia remover/restaurar.
  // Pedimos o endpoint ao Mauricio e ele liberou no mesmo dia. Agora o motivo
  // `reenviar_senha_painel` (bloco [SENHA_ENVIADA] em lib/claude.ts) não vira fila
  // humana: o sistema chama o mesmo caminho do botão e só informa o time.
  // Travas: exige [SENHA_ENVIADA] (senão não há o que reenviar), 1 reenvio por lead
  // a cada 24h, e o telefone/nome são os do cadastro DA AIVA — não somos nós que
  // escolhemos pra onde a senha vai.
  let reenvioNota: string | null = null
  let bloqueadoPorAssunto = false
  const FASES_SENHA_SOCIO = ['CADASTRO_RECEBIDO', 'EM_ANALISE_AIVA', 'TREINAR', 'LOGIN', 'LOJA_FINALIZADA_E_VENDENDO']
  // ⚠️ O motivo vem do modelo: exige prefixo exato E fase pós-cadastro. A separação
  //    sócio × vendedor vivia só no prompt — se ela usasse esse motivo num pedido de
  //    senha de VENDEDOR, o sistema reenviaria a do SÓCIO e diria que reenviou a dele.
  if ((resposta.motivo_humano ?? '').trim().startsWith('reenviar_senha_painel') && FASES_SENHA_SOCIO.includes(lead.status)) {
    try {
      // ⚠️ TRAVA DE ASSUNTO (YourCase Avenida, 18/09 21h24): o lojista perguntou sobre
      // CAMPANHA DE BÔNUS, ela ofereceu confirmar com o time, ele respondeu "isso, pode
      // verificar" — e ela emitiu `reenviar_senha_painel`. O reenvio saiu de verdade,
      // num papo que não era de senha. O motivo vem do MODELO: ele pode trocar de
      // assunto, e aqui a consequência é uma ação real no sistema da AIVA.
      //
      // O gate olha a JANELA, não só a última mensagem dele — porque o turno em que o
      // motivo nasce costuma ser "procurei e não achei", que não tem a palavra senha.
      // O que separa o incidente do caso legítimo é a última fala DELA: no incidente
      // era bônus; no fluxo real ela acabou de falar do 4020-2024. (revisor 19/09)
      const ASSUNTO_SENHA = /senha|acesso|login|logar|credencia|4020|n[ãa]o receb|n[ãa]o cheg|n[ãa]o (achei|veio|apareceu|tem nada)|reenvi|de novo|sem acesso|n[ãa]o consigo (entrar|logar|acessar)/i
      const { data: ultimasMsgs } = await supabaseAdmin
        .from('sdr_mensagens').select('direcao, conteudo').eq('lead_id', lead.id)
        .order('enviado_em', { ascending: false }).limit(4)
      const janela = [conteudo, conteudoEfetivo, ...(ultimasMsgs ?? []).map((m) => m.conteudo)].filter(Boolean).join(' ')
      const falaDeSenha = ASSUNTO_SENHA.test(janela)
      // Senha de VENDEDOR/GERENTE não se reenvia: o botão manda a do SÓCIO de novo e não
      // cria usuário nenhum (L. A CELL, 21/09: a gerente esperava o próprio login e o
      // time reenviou a senha do Clóvis). A separação vivia só no prompt — agora é código.
      const ehUsuarioEquipe = /vendedor|vendedora|gerente|funcion[áa]ri|colaborador|operador|meu usu[áa]rio|meu pr[óo]prio|acesso s[óo] pra mim|login separado/i.test(janela)
      if (falaDeSenha && ehUsuarioEquipe) {
        bloqueadoPorAssunto = true
        reenvioNota = 'NÃO reenviei: a conversa é sobre usuário de VENDEDOR/GERENTE — o reenvio manda a senha do sócio, não cria usuário'
        console.warn(`[REENVIO_SENHA] ${lead.telefone}: pedido é de usuário da equipe, não do sócio — bloqueado`)
        const alertaEquipe =
          `🔑 *SENHA DE VENDEDOR/GERENTE — NÃO É REENVIO* — ${lead.nome} (${lead.telefone})\n` +
          `A conversa é sobre o usuário de alguém da equipe, não a senha do sócio. Última mensagem: "${String(conteudoEfetivo ?? conteudo).slice(0, 120)}"\n` +
          'Reenviar a senha do sócio NÃO resolve. Quem cria o usuário é a AIVA — cobrar no Live Chat/Edu com nome, função e data do pedido.'
        for (const tel of [process.env.NEI_WHATSAPP, process.env.ALDO_WHATSAPP].filter(Boolean) as string[]) {
          try { await alertHuman(tel, alertaEquipe) } catch (e) { console.error('[REENVIO_SENHA] aviso falhou:', e) }
        }
      } else if (!falaDeSenha) {
        bloqueadoPorAssunto = true
        reenvioNota = 'NÃO reenviei: nem a conversa nem a mensagem dele falam de senha/acesso'
        console.warn(`[REENVIO_SENHA] ${lead.telefone}: motivo fora de contexto — "${String(conteudoEfetivo ?? conteudo).slice(0, 80)}"`)
        const alertaFalso =
          `🔑 *REENVIO DE SENHA — PEDIDO FORA DE CONTEXTO* — ${lead.nome} (${lead.telefone})
` +
          `A VictorIA pediu reenvio, mas a conversa era outra. Última mensagem dele: "${String(conteudoEfetivo ?? conteudo).slice(0, 120)}"
` +
          `NÃO reenviei nada. Confere a conversa: se ele pediu a senha mesmo, reenvia pelo card no painel da AIVA.`
        for (const tel of [process.env.NEI_WHATSAPP, process.env.ALDO_WHATSAPP].filter(Boolean) as string[]) {
          try { await alertHuman(tel, alertaFalso) } catch (e) { console.error('[REENVIO_SENHA] aviso falhou:', e) }
        }
      } else {
      const obsR = lead.observacoes ?? ''
      const ultimo = obsR.match(/\[SENHA_REENVIADA:([^\]]+)\]/)?.[1]
      const horas = ultimo && Number.isFinite(Date.parse(ultimo)) ? (Date.now() - Date.parse(ultimo)) / 3_600_000 : Infinity
      if (!obsR.includes('[SENHA_ENVIADA:')) {
        reenvioNota = 'não reenviei: o portal não registra senha enviada pra esta loja (não há o que reenviar)'
      } else if (horas < 24) {
        reenvioNota = `não repeti: já pedi o reenvio há ${Math.floor(horas)}h`
      } else {
        const { data: regsR } = await supabaseAdmin
          .from('sdr_registros_cnpj').select('rid').eq('lead_id', lead.id).not('rid', 'is', null)
        const rids = [...new Set((regsR ?? []).map((r) => String(r.rid)))]
        if (!rids.length) {
          reenvioNota = 'não reenviei: nenhum RID no registro desta loja'
        } else {
          const res = await reenviarSenhaApi(rids)
          const ok = res.filter((r) => r.success)
          if (ok.length) {
            const agoraR = new Date().toISOString()
            const { data: fresco } = await supabaseAdmin.from('sdr_leads').select('observacoes').eq('id', lead.id).maybeSingle()
            const limpo = (fresco?.observacoes ?? obsR).replace(/\s*\[SENHA_REENVIADA:[^\]]*\]/g, '').trim()
            await supabaseAdmin.from('sdr_leads')
              .update({ observacoes: `${limpo} [SENHA_REENVIADA:${agoraR}]`.trim(), acionar_humano: false }).eq('id', lead.id)
            resposta.acionar_humano = false   // resolvido: não vira fila humana
            // Pra ONDE a senha foi: a AIVA usa o telefone do CADASTRO dela, não este
            // WhatsApp. Quando os dois são diferentes, o lojista fica esperando no número
            // errado — foi o caso da YourCase (cadastro 5542999020383 × conversa
            // 554288258679). Aqui ele já é avisado disso na mesma mensagem. (Aldo 19/09)
            let cadastroAiva: { telefone: string; nome: string } | null = null
            try {
              const mapaTel = await telefonePorRetailer()
              cadastroAiva = ok.map((r) => mapaTel.get(String(r.retailer_id ?? ''))).find(Boolean) ?? null
            } catch (e) { console.error('[REENVIO_SENHA] telefone do cadastro não lido:', e) }
            const soDig = (t: string) => String(t ?? '').replace(/\D/g, '')
            const numeroDiferente = !!cadastroAiva && soDig(cadastroAiva.telefone) !== soDig(lead.telefone)
            const fmtFinal = (t: string) => `final ${soDig(t).slice(-4)}`
            const avisoLojista = numeroDiferente && cadastroAiva
              ? `Pedi o reenvio do seu acesso à AIVA 🙂 Só que ele vai pro número que está no CADASTRO da loja (${fmtFinal(cadastroAiva.telefone)}${cadastroAiva.nome ? `, em nome de ${cadastroAiva.nome.split(' ')[0]}` : ''}), que é diferente deste WhatsApp aqui.\n\nA senha chega pelo +55 21 4020-2024 (Comunicados Aiva Pay) nesse número do cadastro — é só clicar em "Sim, quero". Se você não tiver acesso a ele, dá pra atualizar o telefone do cadastro aqui: https://operadores.flexfone.com.br/atualizacao-cadastral`
              : 'Pedi o reenvio do seu acesso à AIVA 🙂 Quando sair, chega pelo WhatsApp do +55 21 4020-2024 ' +
                '(Comunicados Aiva Pay), no número que está no cadastro da loja — é só clicar em "Sim, quero" ' +
                'que o login e a senha vêm na sequência. Se não aparecer, me avisa aqui que eu chamo o time.'
            try {
              await sendText(lead.telefone, avisoLojista, lead.evotalks_chat_id)
              await saveMensagem(lead.id, 'out', avisoLojista)
            } catch (e) { console.error('[REENVIO_SENHA] aviso ao lojista falhou:', e) }
            reenvioNota = `reenvio pedido à AIVA (RID ${ok.map((r) => r.retailer_id ?? r.id).join(', ')})` + (numeroDiferente && cadastroAiva ? ` — ⚠️ foi pro telefone do cadastro (${cadastroAiva.telefone}${cadastroAiva.nome ? `, ${cadastroAiva.nome}` : ''}), diferente do WhatsApp da conversa (${lead.telefone}). O lojista já foi avisado disso.` : '')
          } else {
            reenvioNota = `a AIVA recusou: ${res[0]?.error ?? 'sem detalhe'}`
          }
        }
      }
      console.log(`[REENVIO_SENHA] ${lead.telefone}: ${reenvioNota}`)
      }
      const notaTime = bloqueadoPorAssunto ? null :
        `🔑 *REENVIO DE SENHA* — ${lead.nome} (${lead.telefone})
` +
        `${reenvioNota}

` +
        (resposta.acionar_humano
          ? 'A VictorIA não conseguiu resolver sozinha — esse ainda precisa de vocês.'
          : 'Resolvido pelo sistema (mesmo caminho do botão "Reenviar senha" do painel).\n⚠️ A AIVA envia pro telefone do CADASTRO DELA, que pode não ser este WhatsApp — se ele disser que não chegou, confira o número no card antes de repetir.')
      if (notaTime) {
        for (const tel of [process.env.NEI_WHATSAPP, process.env.ALDO_WHATSAPP].filter(Boolean) as string[]) {
          try { await alertHuman(tel, notaTime) } catch (e) { console.error('[REENVIO_SENHA] aviso ao time falhou:', e) }
        }
      }
    } catch (err) {
      console.error(`[REENVIO_SENHA] falhou para ${lead.telefone}:`, err)
      // deixa acionar_humano como veio: se o reenvio quebrou, o time precisa saber
    }
  }

  // ─── PAINEL FINANCEIRO POR TICKET (Mauricio 13/10/2026: "sempre por aqui agora") ───
  // A VictorIA pede o Gmail e devolve motivo "abrir_painel_financeiro: <email>". Aqui o sistema abre o ticket na API
  // pública da AIVA (um por loja criada do lead) e manda a confirmação com o número. lib/painel-financeiro.ts
  // (`npm run test:painel`). Travas (revisor 13/10): motivo vem do MODELO e vira ação real na AIVA — exige loja criada,
  // RID, assunto de painel na janela e o e-mail escrito pelo lojista; não repete ticket do mesmo e-mail; pedido que
  // não dá pra abrir NUNCA morre calado (a fala "vou abrir o pedido" já saiu).
  if (ehMotivoPainel(resposta.motivo_humano)) {
    const avisarTime = async (texto: string) => {
      for (const tel of [process.env.NEI_WHATSAPP, process.env.ALDO_WHATSAPP].filter(Boolean) as string[]) {
        try { await alertHuman(tel, texto) } catch (e) { console.error('[PAINEL_FIN] aviso ao time falhou:', e) }
      }
    }
    const leadIdP = lead.id, telP = lead.telefone
    const escalarParaTime = async (porque: string) => {
      resposta.acionar_humano = true
      await supabaseAdmin.from('sdr_leads').update({ acionar_humano: true }).eq('id', leadIdP)
      console.warn(`[PAINEL_FIN] ${telP}: ${porque}`)
    }
    try {
      const emailPainel = emailDoMotivo(resposta.motivo_humano)
      const { data: ultimasP } = await supabaseAdmin.from('sdr_mensagens').select('direcao, conteudo').eq('lead_id', lead.id).order('enviado_em', { ascending: false }).limit(4)
      const janelaP = [conteudo, conteudoEfetivo, ...(ultimasP ?? []).map((m) => m.conteudo)].filter(Boolean).join(' ').toLowerCase()
      let falasDele = [conteudo, conteudoEfetivo, ...(ultimasP ?? []).filter((m) => m.direcao === 'in').map((m) => m.conteudo)].filter(Boolean).join(' ').toLowerCase()
      // 19/10/2026 (POTER, RID 6178): o Paulo mandou o Gmail em 03/09 (pro formulário antigo) e a VictorIA o reaproveitou
      // em 19/10 — a trava só olhava as 4 últimas mensagens, recusou e o ticket prometido não saiu. O e-mail continua
      // tendo de ser do LOJISTA (mensagem `in`), só que de qualquer data.
      if (emailPainel && !falasDele.includes(emailPainel)) {
        const { data: antiga } = await supabaseAdmin.from('sdr_mensagens').select('id').eq('lead_id', lead.id).eq('direcao', 'in').ilike('conteudo', `%${emailPainel}%`).limit(1)
        if (antiga?.length) falasDele += ` ${emailPainel}`
      }
      const assuntoPainel = /painel|repasse|financeiro|receber|recebimento|gmail|e-?mail/.test(janelaP)
      const ticketsAntes = [...(lead.observacoes ?? '').matchAll(/\[PAINEL_FIN_TICKET:([^|\]]+)\|([^|\]]+)\|/g)]
      const jaAberto = emailPainel ? ticketsAntes.find((m) => m[2] === emailPainel) ?? null : null
      if (!['TREINAR', 'LOGIN', 'LOJA_FINALIZADA_E_VENDENDO'].includes(lead.status)) {
        await escalarParaTime(`motivo de painel com a loja ainda não criada (${lead.status})`)
      } else if (!emailPainel || !falasDele.includes(emailPainel)) {
        await escalarParaTime(`e-mail do motivo ilegível ou não escrito pelo lojista (${resposta.motivo_humano})`)
      } else if (!assuntoPainel) {
        await escalarParaTime('motivo de painel fora de contexto')
        await avisarTime(`💳 *PAINEL FINANCEIRO — pedido fora de contexto, NÃO abri ticket* — ${lead.nome} (${lead.telefone})\nMotivo: ${resposta.motivo_humano}\nConfere a conversa.`)
      } else if (jaAberto) {
        const aviso = mensagemLojista({ tipo: 'ja_existe', numero: Number(String(jaAberto[1]).match(/#(\d+)/)?.[1]) || null }, emailPainel)!
        try { await sendText(lead.telefone, aviso, lead.evotalks_chat_id); await saveMensagem(lead.id, 'out', aviso) } catch (e) { console.error('[PAINEL_FIN] aviso ao lojista falhou:', e) }
      } else {
        const { data: regsP } = await supabaseAdmin.from('sdr_registros_cnpj').select('rid').eq('lead_id', lead.id).not('rid', 'is', null)
        const ridsP = [...new Set((regsP ?? []).map((r) => String(r.rid)).filter(Boolean))]
        const resultados: Array<{ rid: string; r: ResultadoTicket }> = []
        for (const rid of ridsP) resultados.push({ rid, r: await abrirTicketPainel(rid, emailPainel, `${lead.nome} (${lead.telefone})`) })
        const ordem = ['criado', 'ja_existe', 'email_nao_google', 'nao_elegivel', 'falha']
        const melhor: ResultadoTicket = resultados.length
          ? resultados.map((x) => x.r).sort((a, b) => ordem.indexOf(a.tipo) - ordem.indexOf(b.tipo))[0]
          : { tipo: 'nao_elegivel', erro: 'nenhum RID no registro desta loja' }
        const aviso = mensagemLojista(melhor, emailPainel)
        if (aviso) {
          try { await sendText(lead.telefone, aviso, lead.evotalks_chat_id); await saveMensagem(lead.id, 'out', aviso) } catch (e) { console.error('[PAINEL_FIN] aviso ao lojista falhou:', e) }
        }
        const numeros = resultados.filter((x) => x.r.tipo === 'criado' || x.r.tipo === 'ja_existe').map((x) => `#${(x.r as { numero: number | null }).numero ?? '?'} (RID ${x.rid})`)
        const pendentes = resultados.filter((x) => x.r.tipo === 'nao_elegivel' || x.r.tipo === 'falha')
        const precisaTime = (!resultados.length) || (melhor.tipo !== 'email_nao_google' && pendentes.length > 0)
        if (numeros.length) {
          const { data: fresco } = await supabaseAdmin.from('sdr_leads').select('observacoes').eq('id', lead.id).maybeSingle()
          let obsP = `${(fresco?.observacoes ?? '').trim()} [PAINEL_FIN_TICKET:${numeros.join(',')}|${emailPainel}|${new Date().toISOString()}]`.trim()
          for (const x of resultados) if ((x.r.tipo === 'criado' || x.r.tipo === 'ja_existe') && x.r.numero && !lerTicketsDoLead(obsP).has(x.r.numero)) obsP = gravarTicketNoLead(obsP, { number: x.r.numero, type: 'Acesso ao Painel Financeiro', status: 'aberto', msgsAiva: 0 })
          await supabaseAdmin.from('sdr_leads').update({ observacoes: obsP }).eq('id', lead.id)
        }
        // ⚠️ não derruba escalada aberta (ex.: repasse atrasado): só põe na fila, nunca tira
        if (precisaTime) await escalarParaTime(`ticket não abriu: ${pendentes.map((x) => `RID ${x.rid} ${'erro' in x.r ? x.r.erro : x.r.tipo}`).join('; ') || 'sem RID'}`)
        // nota informativa só quando abriu; quando precisa do time, o alerta 🔔 de acionamento já sai (sem duplicar)
        if (melhor.tipo === 'criado') {
          await avisarTime(`💳 *PAINEL FINANCEIRO — ticket aberto na AIVA* — ${lead.nome} (${lead.telefone})\nE-mail: ${emailPainel}\n${resultados.map((x) => `• RID ${x.rid}: ${x.r.tipo}${'numero' in x.r && x.r.numero ? ` #${x.r.numero}` : ''}${'erro' in x.r ? ` — ${x.r.erro}` : ''}`).join('\n')}${pendentes.length ? '\n⚠️ Algum RID não abriu — está na fila de Atendimento.' : '\nResolvido pelo sistema (só informação).'}`)
        }
        console.log(`[PAINEL_FIN] ${lead.telefone}: ${melhor.tipo} ${numeros.join(',')}`)
      }
    } catch (err) {
      console.error(`[PAINEL_FIN] falhou para ${lead.telefone}:`, err)
      try { await escalarParaTime('erro no bloco do painel') } catch { /* segue */ }
    }
  }

  // ─── REPASSE E FILIAL POR TICKET (Mauricio 13/10/2026; Aldo: "sempre pelo ticket") ───
  // Motivos "abrir_ticket_repasse: vendas=…| obs=…" e "abrir_ticket_filial: cnpj=…| numero=…" (lib/tickets-aiva.ts).
  // Mesmas travas do painel financeiro: loja criada, RID, assunto na janela, dados escritos pelo lojista, sem repetir,
  // e pedido que não abre vai pra fila (a fala "vou abrir" já saiu).
  if (ehMotivoTicket(resposta.motivo_humano)) {
    const leadIdT = lead.id, telT = lead.telefone, nomeT = lead.nome, chatT = lead.evotalks_chat_id, obsAntesT = lead.observacoes ?? ''
    const avisarTimeT = async (texto: string) => {
      for (const tel of [process.env.NEI_WHATSAPP, process.env.ALDO_WHATSAPP].filter(Boolean) as string[]) {
        try { await alertHuman(tel, texto) } catch (e) { console.error('[TICKET_AIVA] aviso ao time falhou:', e) }
      }
    }
    const escalarT = async (porque: string) => {
      resposta.acionar_humano = true
      await supabaseAdmin.from('sdr_leads').update({ acionar_humano: true }).eq('id', leadIdT)
      console.warn(`[TICKET_AIVA] ${telT}: ${porque}`)
    }
    const falarComLojista = async (texto: string) => {
      try { await sendText(telT, texto, chatT); await saveMensagem(leadIdT, 'out', texto) } catch (e) { console.error('[TICKET_AIVA] aviso ao lojista falhou:', e) }
    }
    try {
      const ehRepasse = String(resposta.motivo_humano).trim().toLowerCase().startsWith('abrir_ticket_repasse')
      const { data: ultimasT } = await supabaseAdmin.from('sdr_mensagens').select('direcao, conteudo').eq('lead_id', leadIdT).order('enviado_em', { ascending: false }).limit(6)
      const janelaT = [conteudo, conteudoEfetivo, ...(ultimasT ?? []).map((m) => m.conteudo)].filter(Boolean).join(' ').toLowerCase()
      const falasDeleT = [conteudo, conteudoEfetivo, ...(ultimasT ?? []).filter((m) => m.direcao === 'in').map((m) => m.conteudo)].filter(Boolean).join(' ')
      const digitosDele = falasDeleT.replace(/\D/g, '')
      const assuntoOk = ehRepasse ? /repasse|pagamento|caiu|venda|valor|receb|contrato/.test(janelaT) : /filial|loja nova|outra loja|nova loja|cnpj|abri/.test(janelaT)
      // RID da loja PRINCIPAL (revisão final, item 2): mais antiga primeiro e nunca a linha do fluxo de loja nova;
      // sem a coluna `fluxo` (SQL de 19/11 não aplicado) lê como antes — aí nenhuma linha é do fluxo
      const selRegsT = (cols: string) => supabaseAdmin.from('sdr_registros_cnpj').select(cols).eq('lead_id', leadIdT).order('criado_em', { ascending: true })
      let leituraT = await selRegsT('cnpj, rid, tipo, fluxo, criado_em')
      if (colunaLojaNovaAusente(leituraT.error)) leituraT = await selRegsT('cnpj, rid, tipo, criado_em')
      if (leituraT.error) throw new Error(`sdr_registros_cnpj (ticket): ${leituraT.error.message}`)
      const regsT = (leituraT.data ?? []) as unknown as Array<{ cnpj: unknown; rid: unknown; tipo: unknown; fluxo?: unknown; criado_em?: unknown }>
      const ridMatriz = ridDaLojaPrincipal(regsT) ?? ''
      if (!['TREINAR', 'LOGIN', 'LOJA_FINALIZADA_E_VENDENDO'].includes(lead.status)) {
        await escalarT(`ticket pedido com a loja ainda não criada (${lead.status})`)
      } else if (!assuntoOk) {
        await escalarT('motivo de ticket fora de contexto')
        await avisarTimeT(`🎫 *TICKET AIVA — pedido fora de contexto, NÃO abri* — ${nomeT} (${telT})\nMotivo: ${resposta.motivo_humano}\nConfere a conversa.`)
      } else if (!ridMatriz) {
        await escalarT('sem RID no registro desta loja')
        await falarComLojista(ehRepasse ? mensagemRepasse({ tipo: 'nao_elegivel', erro: 'sem RID' }) : mensagemFilial({ tipo: 'nao_elegivel', erro: 'sem RID' }, ''))
      } else if (ehRepasse) {
        const ped = lerMotivoRepasse(resposta.motivo_humano)
        // só vale venda que o LOJISTA escreveu (o modelo não pode inventar número de contrato)
        const vendasDele = (ped?.vendas ?? []).filter((v) => {
          const d = v.numero.replace(/\D/g, '')
          return (d.length >= 3 && digitosDele.includes(d)) || falasDeleT.includes(v.numero)
        })
        if (!ped || (!vendasDele.length && !ped.observacoes)) {
          await escalarT(`motivo de repasse sem venda nem observação legível (${resposta.motivo_humano})`)
        } else {
          const chave = (vendasDele.map((v) => v.numero).sort().join(',') || ped.observacoes.slice(0, 40)).replace(/[|\]]/g, ' ')
          const marcaPrev = obsAntesT.split('[TICKET_REQ:repasse:').slice(1).filter((x) => x.startsWith(`${chave}|`)).pop()
          const nPrev = marcaPrev ? Number(marcaPrev.slice(chave.length + 1).match(/^#(\d+)/)?.[1]) || null : null
          const stPrev = nPrev ? lerTicketsDoLead(obsAntesT).get(nPrev)?.status : undefined
          // pedido igual só é "o mesmo" enquanto o ticket dele estiver aberto (resolvido/fechado → abre outro)
          if (marcaPrev && (!stPrev || ABERTOS.includes(stPrev))) {
            await falarComLojista(mensagemRepasse({ tipo: 'ja_existe', numero: nPrev }))
          } else {
            const a = await abrirTicketRepasse(ridMatriz, { vendas: vendasDele, observacoes: ped.observacoes })
            await falarComLojista(mensagemRepasse(a))
            if (a.tipo === 'criado' || a.tipo === 'ja_existe') {
              const { data: fr } = await supabaseAdmin.from('sdr_leads').select('observacoes').eq('id', leadIdT).maybeSingle()
              let obsT = `${(fr?.observacoes ?? '').trim()} [TICKET_REQ:repasse:${chave}|#${a.numero ?? '?'}|${new Date().toISOString()}]`.trim()
              if (a.numero && !lerTicketsDoLead(obsT).has(a.numero)) obsT = gravarTicketNoLead(obsT, { number: a.numero, type: 'Problemas com repasse', status: 'aberto', msgsAiva: 0 })
              await supabaseAdmin.from('sdr_leads').update({ observacoes: obsT }).eq('id', leadIdT)
              if (a.tipo === 'criado') await avisarTimeT(`🎫 *REPASSE — ticket aberto na AIVA* (nº ${a.numero}) — ${nomeT} (${telT})\nRID ${ridMatriz} · vendas: ${vendasDele.map((v) => `${v.numero}${v.valor ? ` (R$ ${v.valor})` : ''}`).join(', ') || '—'}\nObs: ${ped.observacoes || '—'}\nO sistema avisa o lojista quando a AIVA resolver.`)
            } else {
              await escalarT(`ticket de repasse não abriu: ${a.erro}`)
            }
          }
        }
      } else {
        const ped = lerMotivoFilial(resposta.motivo_humano)
        if (!ped || !digitosDele.includes(ped.cnpj) || !falasDeleT.includes(ped.numero)) {
          await escalarT(`motivo de filial ilegível ou com dado que o lojista não escreveu (${resposta.motivo_humano})`)
        } else {
          // filial da SEGUNDA empresa do lojista vai no RID da mesma raiz (19/11/2026); sem par, o de sempre
          const ridFilial = ridDaRaiz(ped.cnpj, (regsT ?? []).map((r) => ({ cnpj: String(r.cnpj ?? ''), rid: r.rid == null ? null : String(r.rid), tipo: String(r.tipo ?? '') }))) ?? ridMatriz
          const a = await abrirTicketFilial(ridFilial, ped)
          // raiz diferente = outra empresa: o texto pergunta se registra como loja nova e o marcador leva o turno seguinte pro fluxo
          let marcouLojaNova = false
          let confLN: Elegibilidade | null = null
          if (a.tipo === 'recusado' && /raiz/i.test(a.erro)) {
            try {
              const e = await conferirLojaNova(ped.cnpj)
              lead.observacoes = await gravarMarcadorLojaNova(leadIdT, lead.observacoes, ped.cnpj, e)
              marcouLojaNova = true
              confLN = e
              console.log(`[LOJA_NOVA_EMPRESA] ${telT}: ${ped.cnpj} (ticket de filial recusado por raiz) → ${e.ok ? 'elegível' : e.motivo}`)
            } catch (e) {
              console.error(`[LOJA_NOVA_EMPRESA] marcador depois da recusa por raiz falhou para ${telT}:`, e instanceof Error ? e.message : e)
            }
          }
          await falarComLojista(mensagemFilial(a, ped.cnpj, conferenciaParaFilial(confLN)))
          if (a.tipo === 'criado' || a.tipo === 'ja_existe') {
            if (a.numero) {
              const { data: fr } = await supabaseAdmin.from('sdr_leads').select('observacoes').eq('id', leadIdT).maybeSingle()
              if (!lerTicketsDoLead(fr?.observacoes).has(a.numero)) await supabaseAdmin.from('sdr_leads').update({ observacoes: gravarTicketNoLead(fr?.observacoes, { number: a.numero, type: 'Cadastro de filial', status: 'aberto', msgsAiva: 0 }) }).eq('id', leadIdT)
            }
            if (a.tipo === 'criado') await avisarTimeT(`🎫 *FILIAL — ticket aberto na AIVA* (nº ${a.numero}) — ${nomeT} (${telT})\nMatriz RID ${ridFilial} · filial ${fmtCnpj(ped.cnpj)}, nº ${ped.numero}${ped.complemento ? ` ${ped.complemento}` : ''}\nO sistema avisa o lojista quando a AIVA concluir.`)
          } else if (a.tipo === 'recusado' && /endere|cep/i.test(a.erro)) {
            await escalarT(`filial pediu endereço completo — ${a.erro}`)
            await avisarTimeT(`🏪 *FILIAL — a AIVA pediu o endereço completo, ticket NÃO abriu* — ${nomeT} (${telT})
Matriz RID ${ridFilial} · filial ${fmtCnpj(ped.cnpj)}, nº ${ped.numero}
A VictorIA pediu rua/bairro/cidade ao lojista; abrir o pedido pelo portal da AIVA com o endereço que ele mandar.`)
          } else if (marcouLojaNova) {
            // outra empresa: a VictorIA conduz o pedido de loja nova no turno seguinte (bloco do marcador) — sem fila humana
            console.log(`[TICKET_AIVA] ${telT}: filial ${ped.cnpj} recusada por raiz → fluxo de loja nova`)
          } else {
            await escalarT(`ticket de filial não abriu: ${a.erro}`)
          }
        }
      }
    } catch (err) {
      console.error(`[TICKET_AIVA] falhou para ${telT}:`, err)
      try { await escalarT('erro no bloco de ticket') } catch { /* segue */ }
    }
  }

  // ─── LOJA NOVA DE OUTRA EMPRESA — o pedido (19/11/2026, lib/loja-nova-calc.ts) ───
  // Motivo "loja_nova_empresa: cnpj=… | acao=confirmar|cancelar | socio=mesmo|<nome> | tel=…" (acionar_humano já foi
  // zerado lá em cima). Confirmar = marca a linha de sdr_registros_cnpj como fluxo de loja nova (fila de pré-cadastro);
  // cancelar = tira o marcador. O link de cadastro NÃO sai daqui (outra rotina manda depois).
  let escaladaDiretaLN = false // escalada do pedido já avisada direto ao time: o 🔔 genérico não repete
  if (ehMotivoLojaNova(resposta.motivo_humano)) {
    const leadIdN = lead.id, telN = lead.telefone, nomeN = lead.nome, statusN = lead.status
    const avisarTimeN = async (texto: string) => {
      for (const tel of [process.env.NEI_WHATSAPP, process.env.ALDO_WHATSAPP].filter(Boolean) as string[]) {
        try { await alertHuman(tel, texto) } catch (e) { console.error('[LOJA_NOVA_EMPRESA] aviso ao time falhou:', e) }
      }
    }
    const escalarN = async (porque: string) => {
      const motivoOriginal = resposta.motivo_humano
      resposta.acionar_humano = true
      // o porquê vai junto do motivo (painel/fila humana; as observações já foram gravadas acima)
      resposta.motivo_humano = `${resposta.motivo_humano} — ⚠️ ${porque}`
      await supabaseAdmin.from('sdr_leads').update({ acionar_humano: true }).eq('id', leadIdN)
      console.warn(`[LOJA_NOVA_EMPRESA] ${telN}: ${porque}`)
      // aviso DIRETO, uma vez (revisão final, item 6): o 🔔 genérico só sai na transição false→true e engoliria a
      // escalada de lead já marcado — e o lojista já ouviu "Registrei a loja nova". O genérico pula este turno.
      if (escaladaDiretaLN) return
      escaladaDiretaLN = true
      await avisarTimeN(avisoEscaladaLojaNova({ loja: nomeN, telefone: telN, status: statusN, motivo: motivoOriginal, porque, ultimaMensagem: conteudo }))
    }
    try {
      const { data: ultimasN } = await supabaseAdmin.from('sdr_mensagens').select('direcao, conteudo').eq('lead_id', leadIdN).order('enviado_em', { ascending: false }).limit(12)
      const falasDeleN = [conteudo, conteudoEfetivo, ...(ultimasN ?? []).filter((m) => m.direcao === 'in').map((m) => m.conteudo)].filter(Boolean).join(' ')
      const { data: frN } = await supabaseAdmin.from('sdr_leads').select('observacoes').eq('id', leadIdN).maybeSingle()
      const obsN = frN?.observacoes ?? lead.observacoes ?? ''
      const d = avaliarPedidoLojaNova({ motivo: resposta.motivo_humano, obs: obsN, falasDoLojista: falasDeleN, agora: Date.now() })
      if (d.tipo === 'escalar') {
        await escalarN(d.porque)
      } else if (d.tipo === 'ignorar') {
        console.log(`[LOJA_NOVA_EMPRESA] ${telN}: ${d.porque} — nada a fazer`)
      } else if (d.tipo === 'cancelar') {
        await supabaseAdmin.from('sdr_leads').update({ observacoes: semMarcadorLojaNova(obsN, d.pedido.cnpj) }).eq('id', leadIdN)
        lead.observacoes = semMarcadorLojaNova(lead.observacoes, d.pedido.cnpj)
        console.log(`[LOJA_NOVA_EMPRESA] ${telN}: ${d.pedido.cnpj} cancelado pelo lojista — marcador removido, registro mantido`)
      } else {
        const p = d.pedido
        const extra = { fluxo: FLUXO_LOJA_NOVA, socio_nome: p.socioNome, socio_telefone: p.socioTelefone }
        // coluna inexistente (SQL ainda não aplicado): 42703 do Postgres; o PostgREST costuma responder PGRST204 no payload
        const semColuna = (e: { code?: string } | null) => e?.code === '42703' || e?.code === 'PGRST204'
        let colunasFaltando = false
        // ⛔ nunca tipo 'matriz' aqui: é loja adicional do lojista (a linha costuma existir pela captura de LOJA NOVA)
        const up = await supabaseAdmin.from('sdr_registros_cnpj').update(extra).eq('lead_id', leadIdN).eq('cnpj', p.cnpj).select('id')
        if (semColuna(up.error)) colunasFaltando = true
        else if (up.error) throw new Error(`update sdr_registros_cnpj: ${up.error.message}`)
        if (colunasFaltando || !(up.data ?? []).length) {
          const linha = { lead_id: leadIdN, loja: nomeN, telefone: telN, cnpj: p.cnpj, tipo: 'adicional', status: 'informada' }
          let ins = colunasFaltando
            ? await supabaseAdmin.from('sdr_registros_cnpj').upsert([linha], { onConflict: 'lead_id,cnpj', ignoreDuplicates: true })
            : await supabaseAdmin.from('sdr_registros_cnpj').upsert([{ ...linha, ...extra }], { onConflict: 'lead_id,cnpj' })
          if (semColuna(ins.error)) {
            colunasFaltando = true
            ins = await supabaseAdmin.from('sdr_registros_cnpj').upsert([linha], { onConflict: 'lead_id,cnpj', ignoreDuplicates: true })
          }
          if (ins.error) throw new Error(`upsert sdr_registros_cnpj: ${ins.error.message}`)
        }
        // o marcador do fluxo sai (o bloco do prompt para de pedir confirmação) e fica o carimbo do pedido
        const obsPedido = `${semMarcadorLojaNova(obsN, p.cnpj)} ${marcadorPedido(p.cnpj, new Date().toISOString())}`.trim()
        await supabaseAdmin.from('sdr_leads').update({ observacoes: obsPedido }).eq('id', leadIdN)
        lead.observacoes = `${semMarcadorLojaNova(lead.observacoes, p.cnpj)} ${marcadorPedido(p.cnpj, new Date().toISOString())}`.trim()
        const razao = (await comTeto(consultarCNPJ(p.cnpj), 10_000, 'Receita').catch(() => null))?.razaoSocial ?? null
        await avisarTimeN(avisoLojaNovaFila({ loja: nomeN, telefone: telN, cnpj: p.cnpj, razao, socioNome: p.socioNome, socioTelefone: p.socioTelefone, colunasFaltando }))
        console.log(`[LOJA_NOVA_EMPRESA] ${telN}: ${p.cnpj} na fila de pré-cadastro${colunasFaltando ? ' (SEM as colunas novas — 42703)' : ''}`)
      }
    } catch (err) {
      console.error(`[LOJA_NOVA_EMPRESA] pedido falhou para ${telN}:`, err)
      try { await escalarN('erro no bloco de loja nova — a VictorIA pode já ter dito ao lojista que registrou a loja nova') } catch { /* segue */ }
    }
  }

  // GATE ANTI-REGRESSÃO (fonte da verdade = etapa REAL da opp no Evo):
  // O rebaixamento intencional (stage 49 "Cadastro Recebido" + Fase 3 incompleta →
  // status derivado INTERESSADO) fazia o alerta comparar contra um status "atrás" da
  // coluna real do Evo. Resultado: a VictorIA retornava PRE_APROVACAO no meio da Fase 3
  // e disparava um alerta FALSO "qualificado p/ pré-aprovação" (a opp já estava em
  // Cadastro Recebido). Aqui lemos a ETAPA REAL da opp e suprimimos o alerta se ela já
  // estiver MAIS AVANÇADA que o status alertado. Fail-open: se não ler o Evo, alerta.
  let ordemRealEvo = -1
  if (resposta.novo_status === 'PRE_APROVACAO' && oppId) {
    try {
      const oppAlerta = await getOpportunity(oppId)
      const rawStatus = STAGE_TO_STATUS[Number(oppAlerta.fkStage)]
      ordemRealEvo = rawStatus ? (ORDEM_STATUS_FUNIL[rawStatus] ?? -1) : -1
    } catch { /* fail-open */ }
  }
  const telAlerta = lead.telefone
  const regressaoFalsa = (alvo: 'PRE_APROVACAO' | 'CADASTRO_RECEBIDO') => {
    const suprime = ordemRealEvo > (ORDEM_STATUS_FUNIL[alvo] ?? -1)
    if (suprime) console.log(`[alerta-suprimido] ${telAlerta}: ${alvo}, mas Evo já está em ordem ${ordemRealEvo}. Regressão falsa — não alerta.`)
    return suprime
  }

  // Dados coletados frescos (acumulado + o que chegou nesta volta) — pros alertas
  // detalhados que o Nei usa pra acompanhar sem abrir o painel (pedido do Aldo 22/07).
  const dadosAlerta = { ...dadosAcumulados, ...((resposta.dados_coletados as Record<string, string>) ?? {}) }

  if (resposta.novo_status === 'PRE_APROVACAO' && lead.status !== 'PRE_APROVACAO' && !regressaoFalsa('PRE_APROVACAO')) {
    const detalhe = formatarDadosLead(dadosAlerta)
    const msg =
      `🟡 *${lead.nome}* (${lead.telefone} — ${lead.cidade ?? 'cidade n/d'}) qualificado p/ pré-aprovação.\n` +
      (detalhe ? `\n${detalhe}\n` : '') +
      `\n📝 *Pré-cadastro liberado:* o CNPJ já está no painel pra lançar no form da AIVA:\n` +
      `https://sdr-aiva.vercel.app/registros\n` +
      `➡️ Assim que você marcar como enviado lá, o card vai sozinho pra *Cadastro Recebido* — não precisa arrastar no Evo.`
    await alertHuman(process.env.NEI_WHATSAPP!, msg)
    await alertHuman(process.env.ALDO_WHATSAPP!, msg)
  } else if (cadastroCompletoConfirmado) {
    // Dispara SÓ quando o cadastro completou de verdade nesta volta (12 dados válidos
    // + HubSpot enviado). cadastroCompletoConfirmado só é setado dentro do bloco de
    // CRM (§13) que agora tem o guard `lead.status !== 'CADASTRO_RECEBIDO'` — ou seja,
    // só true numa transição REAL. Sem re-alerta a cada msg espontânea pós-cadastro
    // (bug corrigido 2026-07-09 — Imports Store: 9 alertas duplicados em 6 minutos).
    const detalhe = formatarDadosLead(dadosAlerta)
    // CNPJs pro formulário de pré-cadastro: o form é da AIVA e exige login,
    // então não dá pra enviar automático. Os links pré-preenchidos ficam no
    // PAINEL (/registros) — o alerta só aponta pra lá (decisão Aldo 2026-07-28,
    // substituindo o bloco de links no WhatsApp).
    const qtdCnpjsForm =
      extrairCnpjs(String(dadosAlerta.cnpj_matriz ?? '')).length +
      extrairCnpjs(String(dadosAlerta.cnpjs_adicionais ?? '')).filter(
        (c) => !extrairCnpjs(String(dadosAlerta.cnpj_matriz ?? '')).includes(c),
      ).length
    const linksForm = qtdCnpjsForm > 0
      ? `\n📝 *${qtdCnpjsForm} CNPJ(s) pra lançar no pré-cadastro* — links já preenchidos no painel:\nhttps://sdr-aiva.vercel.app/registros`
      : ''
    const msg =
      `✅ *${lead.nome}* (${lead.telefone} — ${lead.cidade ?? 'cidade n/d'}) completou o cadastro!\n` +
      (detalhe ? `\n${detalhe}\n` : '') +
      `\n📤 Dados enviados pro HubSpot.\n` +
      `➡️ *Não mova o card pra Em Análise.* Quando a AIVA aprovar o pré-cadastro, o espelho move sozinho em até 15 min.\n` +
      linksForm
    await alertHuman(process.env.NEI_WHATSAPP!, msg)
    await alertHuman(process.env.ALDO_WHATSAPP!, msg)

    // Registro na aba "Atendimentos" da planilha AIVA APROVAÇÃO: CNPJ matriz,
    // adicionais e data/hora em que os CNPJs foram liberados pro pré-cadastro.
    if (linksForm) {
      try {
        const cnpjMatriz = String(dadosAlerta.cnpj_matriz ?? '')
        const cnpjsAdd = String(dadosAlerta.cnpjs_adicionais ?? '')
        await registrarAtendimento({
          loja: lead.nome,
          telefone: lead.telefone,
          cnpj_matriz: cnpjMatriz || null,
          cnpjs_adicionais: cnpjsAdd || null,
          qtd: extrairCnpjs(cnpjMatriz).length + extrairCnpjs(cnpjsAdd).length,
          opportunity_id: lead.evotalks_opportunity_id ?? null,
        })
      } catch (err) {
        console.error(`[ATENDIMENTOS] Falha ao registrar ${lead.telefone}:`, err)
      }

    }

    // Espelho no painel (/registros, aba "CNPJs registrados na base"):
    // uma linha por CNPJ, com checkbox "enviado" pro Nei controlar por lá.
    //
    // FORA do `if (linksForm)` de propósito (corrigido 2026-08-24): o bloco
    // vivia dentro dele, e linksForm só é montado quando o pacote DAQUELE TURNO
    // traz o cnpj_matriz. Quando o turno de conclusão não trazia — o CNPJ já
    // estava em observacoes, mas não no pacote — o espelho era pulado sem
    // retentativa: 122 lojas com cadastro completo nunca chegaram ao painel
    // (caso Solicite Cred 558597418481, backfill em scripts/backfill-registros-cnpj.mjs).
    // Por isso a fonte agora é dadosAlerta COM FALLBACK pras observacoes, que é
    // onde o dado é durável.
    try {
      const dadosDurables = parseDadosAcumulados(lead.observacoes ?? null)
      const leadRef = { lead_id: lead.id, loja: lead.nome, telefone: lead.telefone }
      const matriz = extrairCnpjs(String(dadosAlerta.cnpj_matriz ?? dadosDurables.cnpj_matriz ?? ''))
      const adicionais = extrairCnpjs(String(dadosAlerta.cnpjs_adicionais ?? dadosDurables.cnpjs_adicionais ?? ''))
        .filter((c) => !matriz.includes(c))
      const linhas = [
        ...matriz.map((c) => ({ cnpj: c, tipo: 'matriz' })),
        ...adicionais.map((c) => ({ cnpj: c, tipo: 'adicional' })),
      ].map((r) => ({ ...r, ...leadRef }))
      if (linhas.length > 0) {
        await supabaseAdmin.from('sdr_registros_cnpj').upsert(linhas, { onConflict: 'lead_id,cnpj', ignoreDuplicates: true })
        console.log(`[REGISTROS] ${lead.telefone}: ${linhas.length} CNPJ(s) espelhado(s) no painel.`)
      } else {
        console.warn(`[REGISTROS] ${lead.telefone}: cadastro concluído mas nenhum CNPJ válido — nada a espelhar.`)
      }
    } catch (err) {
      console.error(`[REGISTROS] Falha ao espelhar CNPJs de ${lead.telefone}:`, err)
    }
  } else if (
    resposta.motivo_humano?.startsWith('dados_colaborador_coletados') &&
    !(lead.observacoes ?? '').includes('dados_colaborador_coletados')
  ) {
    // 📋 Campanha "está vendendo?" (14/07): VictorIA fechou a coleta de dados de
    // colaborador(es) — manda o resumo COMPLETO pro Nei/Aldo. Branch próprio,
    // ANTES do 🔔: não depende da transição do acionar_humano (que engoliria o
    // aviso se o lead já estivesse marcado). Dedupe: o motivo do turno anterior
    // fica nas observações — se já contém o marcador, não re-alerta.
    // Lançamento AUTOMÁTICO no Google Form "Colaborador AIVA" (2026-07-28):
    // o form aceita POST anônimo (testado), então cada colaborador com dados
    // completos é enviado direto — o Nei só confere. Idempotência por CPF via
    // [COLAB_FORM:cpf1,cpf2] em observacoes. Quem falhar/vier incompleto ganha
    // link pré-preenchido no alerta pro lançamento manual.
    let blocoForm = ''
    try {
      const nomeLojaForm = lead.nome
      const { validos, incompletos } = parseColaboradores(resposta.motivo_humano)
      const jaEnviados: string[] = ((lead.observacoes ?? '').match(/\[COLAB_FORM:([^\]]+)\]/)?.[1] ?? '')
        .split(',').map((c) => c.trim()).filter(Boolean)
      const pendentes = validos.filter((c) => !jaEnviados.includes(c.cpf))

      const lancados: string[] = []
      const falharam: Colaborador[] = []
      for (const colab of pendentes) {
        const ok = await enviarColaboradorAoForm(nomeLojaForm, colab)
        if (ok) {
          lancados.push(colab.cpf)
          // Espelha o lançamento na aba "Senhas" da planilha AIVA APROVAÇÃO
          // (Senha/Enviado ficam pro time preencher quando a AIVA liberar).
          await registrarSenhaColab({
            loja: nomeLojaForm,
            cnpj_loja: colab.cnpjLoja,
            nome: colab.nome,
            cpf: colab.cpf,
            email: colab.email,
            telefone: colab.telefone,
          })
        } else {
          falharam.push(colab)
        }
        // Espelho no painel (/registros, aba "Colaboradores das Lojas") —
        // registra TODO envio tentado, com form_ok dizendo se entrou.
        try {
          await supabaseAdmin.from('sdr_registros_colab').upsert(
            [{
              lead_id: lead.id,
              loja: nomeLojaForm,
              telefone_lead: lead.telefone,
              cnpj_loja: colab.cnpjLoja,
              nome: colab.nome,
              cpf: colab.cpf,
              email: colab.email,
              telefone: colab.telefone,
              form_ok: ok,
            }],
            { onConflict: 'lead_id,cpf' },
          )
        } catch (err) {
          console.error(`[REGISTROS] Falha ao espelhar colaborador ${colab.cpf}:`, err)
        }
        await new Promise((r) => setTimeout(r, 400))
      }

      if (lancados.length > 0) {
        const { data: obsRowColab } = await supabaseAdmin
          .from('sdr_leads').select('observacoes').eq('id', lead.id).maybeSingle()
        const obsColab = (obsRowColab?.observacoes ?? '')
        const todos = [...new Set([...jaEnviados, ...lancados])]
        const obsLimpa = obsColab.replace(/\s*\[COLAB_FORM:[^\]]*\]\s*/g, ' ').trim()
        await supabaseAdmin
          .from('sdr_leads')
          .update({ observacoes: `${obsLimpa} [COLAB_FORM:${todos.join(',')}]`.trim() })
          .eq('id', lead.id)
      }

      const partesForm: string[] = []
      // ⛔ REGRA 27/08 (aviso do Edu): o formulário de colaboradores foi
      // DESATIVADO — o guard em enviarColaboradorAoForm faz tudo cair em
      // "falharam". O alerta agora orienta o fluxo novo (Live Chat da
      // plataforma) em vez de mandar lançar num form morto.
      if (falharam.length > 0 || lancados.length > 0) {
        const nomes = [...lancados.map((n) => `• ${n}`), ...falharam.map((c) => `• ${c.nome} (CPF ${c.cpf})`)].join('\n')
        partesForm.push(
          `⚠️ FLUXO NOVO (27/08): o formulário de colaboradores foi DESATIVADO pela AIVA — nada foi lançado.\n` +
            `${nomes}\n` +
            `➡️ Orientar o SÓCIO a pedir esses usuários no formulário de Login de operadores da AIVA: https://forms.gle/izjwzRDXzYWDvtEt6`,
        )
      }
      if (incompletos > 0) {
        partesForm.push(`⚠️ ${incompletos} colaborador(es) com dados incompletos — o sócio pede no formulário de Login de operadores (https://forms.gle/izjwzRDXzYWDvtEt6).`)
      }
      if (validos.length === 0 && incompletos === 0) {
        // Parse não reconheceu NADA — nunca falhar em silêncio (bug Diana Upstore
        // 2026-07-29: formato fora do padrão passou batido sem aviso).
        partesForm.push(`⚠️ NÃO consegui interpretar os dados automaticamente — conferir a conversa e lançar manualmente no formulário.`)
      }
      if (partesForm.length > 0) blocoForm = `\n\n${partesForm.join('\n\n')}`
      console.log(`[COLAB_FORM] ${lead.telefone}: ${lancados.length} lançado(s), ${falharam.length} falha(s), ${incompletos} incompleto(s)`)
    } catch (err) {
      console.error(`[COLAB_FORM] Erro no lançamento pra ${lead.telefone}:`, err)
    }

    const msg =
      `📋 *${lead.nome}* (${lead.telefone}) mandou dados de colaborador(es) pra cadastrar na plataforma:\n\n` +
      `${resposta.motivo_humano}` +
      blocoForm +
      `\n\n(Dados completos também na conversa — painel ou Evo Talks.)`
    if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, msg)
    if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, msg)
  } else if (
    // LFV incluído em 27/08 (caso Gold Case): lojista despejou dados de vendedor
    // no chat com a loja já ativa e ninguém foi alertado — a rede só cobria
    // TREINAR/LOGIN. Hoje a rede não lança nada (form morto), só alerta o time
    // pra orientar o sócio a usar o Live Chat.
    ['TREINAR', 'LOGIN', 'LOJA_FINALIZADA_E_VENDENDO'].includes(lead.status) &&
    capturarColaborador(conteudoEfetivo, dadosAcumulados?.cpf_responsavel as string | undefined)
  ) {
    // ─── REDE DE SEGURANÇA — colaborador que a VictorIA não emitiu ───────────
    // Em 04-10/08/2026 sete colaboradores de 4 lojas mandaram nome+CPF+e-mail+
    // telefone e a VictorIA não retornou "dados_colaborador_coletados" — ficaram
    // sem acesso e ninguém viu. Ajustar o prompt melhorou, mas não garantiu
    // (o cenário da WL Elétron continuou falhando em teste). Aqui a captura é
    // determinística: regex + CPF válido, sem depender do julgamento do modelo.
    const capturado = capturarColaborador(conteudoEfetivo, dadosAcumulados?.cpf_responsavel as string | undefined)!
    try {
      const { data: jaTem } = await supabaseAdmin
        .from('sdr_registros_colab').select('id').eq('lead_id', lead.id).eq('cpf', capturado.cpf).maybeSingle()
      const jaNoMarcador = (lead.observacoes ?? '').includes(capturado.cpf)

      if (!jaTem && !jaNoMarcador) {
        const cnpj = String(dadosAcumulados?.cnpj_matriz ?? '').replace(/\D/g, '')
        const colab = {
          cnpjMatriz: cnpj, cnpjLoja: cnpj,
          nome: capturado.nome, cpf: capturado.cpf, email: capturado.email, telefone: capturado.telefone,
        }
        const formOk = cnpj.length === 14 ? await enviarColaboradorAoForm(lead.nome, colab) : false
        if (formOk) {
          await registrarSenhaColab({
            loja: lead.nome, cnpj_loja: cnpj, nome: colab.nome,
            cpf: colab.cpf, email: colab.email, telefone: colab.telefone,
          })
        }
        await supabaseAdmin.from('sdr_registros_colab').upsert([{
          lead_id: lead.id, loja: lead.nome, telefone_lead: lead.telefone, cnpj_loja: cnpj,
          nome: colab.nome, cpf: colab.cpf, email: colab.email, telefone: colab.telefone, form_ok: formOk,
        }], { onConflict: 'lead_id,cpf' })

        const { data: obsRow } = await supabaseAdmin.from('sdr_leads').select('observacoes').eq('id', lead.id).maybeSingle()
        const obsAtual = obsRow?.observacoes ?? ''
        const antigos = (obsAtual.match(/\[COLAB_FORM:([^\]]+)\]/)?.[1] ?? '').split(",").map((s: string) => s.trim()).filter(Boolean)
        const todos = [...new Set([...antigos, capturado.cpf])]
        await supabaseAdmin.from('sdr_leads')
          .update({ observacoes: `${obsAtual.replace(/\s*\[COLAB_FORM:[^\]]*\]\s*/g, ' ').trim()} [COLAB_FORM:${todos.join(',')}]`.trim() })
          .eq('id', lead.id)

        const aviso =
          `🛟 *COLABORADOR DETECTADO NA CONVERSA*\n\n` +
          `🏪 ${lead.nome}\n📞 ${lead.telefone}\n\n` +
          `👤 ${colab.nome}\n🆔 CPF: ${colab.cpf}\n📧 ${colab.email}\n📱 ${colab.telefone}\n\n` +
          `⚠️ FLUXO NOVO (27/08): o formulário de colaboradores foi DESATIVADO — nada foi lançado automaticamente. ` +
          `Orientar o SÓCIO a pedir esse usuário no formulário de Login de operadores da AIVA: https://forms.gle/izjwzRDXzYWDvtEt6`
        if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, aviso)
        if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, aviso)
        console.log(`[REDE_COLAB] ${lead.telefone}: ${colab.nome} (${colab.cpf}) capturado — form_ok=${formOk}`)
      }
    } catch (err) {
      console.error(`[REDE_COLAB] Falha ao capturar colaborador de ${lead.telefone}:`, err)
    }
  } else if (resposta.acionar_humano && !autoDetected && !lead.acionar_humano && !escaladaDiretaLN) {
    // Auto-detectado não alerta humanos (seria spam a cada msg do bot do outro lado).
    // O lead fica visível no filtro /?aguardando_humano=true do painel se quiserem revisar.
    //
    // `!lead.acionar_humano` = só alerta na TRANSIÇÃO false→true. Bug 2026-07-10
    // (Central da Informática): pós-pré-aprovação o modelo re-retorna acionar_humano=true
    // a cada msg trivial do lead ("Ok") e o 🔔 re-disparava com aviso confuso. O lead já
    // está no filtro "Aguardando humano" do painel; quando o Nei clica "Atendido"
    // (acionar_humano=false), um novo acionamento volta a alertar normalmente.
    const detalhe = formatarDadosLead(dadosAlerta)
    // Loja ATIVA = atendimento de CS → prefixo próprio + link do /atendimento
    // (04/09: a seção CS saiu do /desempenho e mora na aba Atendimento).
    const ehCs = lead.status === 'LOJA_FINALIZADA_E_VENDENDO'
    const msg =
      (ehCs ? `🟣 *CS — LOJA ATIVA* (tratar na aba Atendimento)\n` : '') +
      `🔔 *${lead.nome}* (${lead.telefone}${lead.cidade ? ` — ${lead.cidade}` : ''}) precisa de atendimento humano.\n` +
      `📌 Etapa: ${lead.status}\n` +
      `❓ Motivo: ${resposta.motivo_humano ?? 'não especificado'}\n` +
      `💬 Última mensagem do lojista: "${conteudo}"` +
      (detalhe ? `\n\n${detalhe}` : '') +
      (ehCs ? `\n\n👉 https://sdr-aiva.vercel.app/atendimento` : '')
    if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, msg)
    if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, msg)
  }

  // ─── LOJA NOVA NO MEIO DA CONVERSA (regra 01/09 — registro por loja) ────────
  // Lead pós-cadastro manda um CNPJ (DV válido) que a gente ainda não conhece →
  // é loja nova/filial: registra em sdr_registros_cnpj (status 'informada') e
  // alerta o Nei com o link do painel (pré-cadastro preenchido fica lá).
  // Captura DETERMINÍSTICA (mesmo padrão da rede de colaboradores): não depende
  // do modelo emitir nada — basta o CNPJ aparecer na mensagem do lojista.
  // A ativação é detectada depois pelo cruzamento semanal com o Data Studio
  // (scripts/detectar-lojas-ativas.mjs), que cria a conta MRR no funil 11.
  // ─── PAINEL DE REPASSES (regra 03/09 — ação aprovada pelo Aldo) ─────────────
  // Lojista sem acesso ao painel manda CNPJ matriz + GMAIL → o sistema lança no
  // form público "Painel de Repasse - Sócio", registra na aba Repasses da
  // planilha e na tabela sdr_repasses_solicitados. Captura determinística
  // (mesmo padrão das outras redes): dispara quando a mensagem traz um e-mail
  // E o contexto é repasses (campanha marcada ou papo recente sobre o painel).
  const STATUS_REPASSE = ['CADASTRO_RECEBIDO', 'EM_ANALISE_AIVA', 'TREINAR', 'LOGIN', 'LOJA_FINALIZADA_E_VENDENDO']
  // ⛔ DESLIGADO em 01/10/2026: a AIVA trocou o form "Painel de Repasse - Sócio" pelo
  // "Solicitação de acesso ao painel financeiro" (pede também nome, função, CPF do
  // sócio, nome da loja e telefone) e o Aldo decidiu que o PRÓPRIO lojista preenche
  // — a VictorIA só manda o link. O form antigo foi desativado; o contextoRep abaixo
  // continua calculado porque ele também suprime o falso "CNPJ novo" no papo de repasse.
  // (REPASSE_AUTO_ATIVO e calcularContextoRepasse moram no topo do arquivo — o pré-modelo da loja nova usa o mesmo critério.)
  let repasseCapturado = false
  // Contexto de repasse calculado FORA do gate de e-mail: também suprime a
  // captura de LOJA NOVA quando o lojista manda o CNPJ num turno e o Gmail no
  // seguinte (achado do revisor 03/09 — senão o CNPJ da matriz virava alerta
  // de "loja nova" no meio da coleta do painel).
  let contextoRep = false
  if (STATUS_REPASSE.includes(lead.status)) {
    try {
      const obsRep = lead.observacoes ?? ''
      contextoRep = await calcularContextoRepasse(lead.id, obsRep, conteudoEfetivo)
      const emailMatch = (conteudoEfetivo ?? '').match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i)
      if (emailMatch && REPASSE_AUTO_ATIVO) {
        const jaSolicitado = obsRep.includes('[REPASSE_SOLICITADO')
        if (contextoRep && !jaSolicitado) {
          const email = emailMatch[0]
          const cnpjMsg = extrairCnpjs(conteudoEfetivo).find((c) => cnpjDvValido(c))
          const matrizConhecida =
            String(dadosAcumulados?.cnpj_matriz ?? '').replace(/\D/g, '') ||
            (obsRep.match(/cnpj_matriz=(\d{14})/)?.[1] ?? '')
          const cnpjRep = cnpjMsg ?? (matrizConhecida.length === 14 ? matrizConhecida : '')
          if (cnpjRep) {
            repasseCapturado = true
            if (!ehGmail(email)) {
              // prompt manda a VictorIA pedir um GMAIL — aqui só logamos
              console.log(`[REPASSES] ${lead.telefone}: e-mail não-Gmail (${email}) — aguardando Gmail`)
            } else {
              const okForm = await solicitarPainelRepasses(cnpjRep, email)
              const okPlan = await registrarRepasse({
                loja: lead.nome, telefone: lead.telefone, cnpj: cnpjRep, gmail: email, form_ok: okForm,
              })
              await supabaseAdmin.from('sdr_repasses_solicitados').upsert(
                [{ lead_id: lead.id, loja: lead.nome, telefone: lead.telefone, cnpj: cnpjRep, gmail: email, form_ok: okForm, planilha_ok: okPlan }],
                { onConflict: 'telefone,cnpj' },
              )
              const { data: obsRow2 } = await supabaseAdmin.from('sdr_leads').select('observacoes').eq('id', lead.id).maybeSingle()
              await supabaseAdmin.from('sdr_leads')
                .update({ observacoes: `${obsRow2?.observacoes ?? ''} [REPASSE_SOLICITADO:${new Date().toISOString().slice(0, 10)} cnpj=${cnpjRep} form=${okForm ? 'ok' : 'FALHOU'}]`.trim() })
                .eq('id', lead.id)
              if (!okForm && process.env.NEI_WHATSAPP) {
                await alertHuman(process.env.NEI_WHATSAPP, `⚠️ *Painel de repasses:* envio automático FALHOU pra *${lead.nome}* (${lead.telefone}). Lançar manual (já preenchido):\n${linkRepassesPreenchido(cnpjRep, email)}`)
              }
              console.log(`[REPASSES] ${lead.telefone}: ${cnpjRep}/${email} → form=${okForm} planilha=${okPlan}`)
            }
          }
        }
      }
    } catch (err) {
      console.error(`[REPASSES] Falha na captura pra ${lead.telefone}:`, err)
    }
  }

  const STATUS_LOJA_NOVA = ['CADASTRO_RECEBIDO', 'EM_ANALISE_AIVA', 'TREINAR', 'LOGIN', 'LOJA_FINALIZADA_E_VENDENDO']
  // contextoRep suprime a captura de loja nova: CNPJ mandado durante a coleta
  // do painel de repasses NÃO é loja nova (revisor 03/09).
  if (!repasseCapturado && !contextoRep && STATUS_LOJA_NOVA.includes(lead.status)) {
    try {
      const todos14 = extrairCnpjs(conteudoEfetivo)
      const doTexto = todos14.filter((c) => cnpjDvValido(c))
      const dvRuim = todos14.filter((c) => !cnpjDvValido(c))
      if (todos14.length > 0) {
        // o marcador [LOJA_NOVA:…] gravado antes do modelo NÃO torna o CNPJ conhecido (senão a captura não registrava)
        const conhecidosObs = new Set(cnpjsDasObs(lead.observacoes))
        const { data: jaRegistrados } = await supabaseAdmin
          .from('sdr_registros_cnpj').select('cnpj').eq('lead_id', lead.id)
        const conhecidos = new Set([...conhecidosObs, ...(jaRegistrados ?? []).map((r) => r.cnpj)])
        const novos = doTexto.filter((c) => !conhecidos.has(c))
        const dvRuimNovos = dvRuim.filter((c) => !conhecidos.has(c))
        // 19/11/2026: raiz diferente de tudo que o lead tem = OUTRA EMPRESA (lead sem CNPJ conhecido: não classifica)
        const outraEmpresa = new Set(conhecidos.size ? novos.filter((c) => classificar(c, [...conhecidos]) === 'outra_empresa') : [])
        const obsElegDe = lead.observacoes // const fora da closure (TS perde o narrowing de `lead`)
        const elegDe = (c: string): Elegibilidade | null => {
          const doTurno = lojaNovaTurno.get(c)
          if (doTurno) return doTurno
          const m = lerMarcadorLojaNova(obsElegDe, c)
          if (!m) return null
          return m.sit === 'ok' ? { ok: true } : ({ ok: false, motivo: m.sit, detalhe: m.det } as Elegibilidade)
        }
        // texto do alerta e linhas da aba Filiais (revisão 1, item 1 — regra em lib/loja-nova-calc.ts)
        const planoAlerta = planoAlertaCnpjNovo({
          status: lead.status,
          novos: novos.map((c) => ({ cnpj: c, classe: outraEmpresa.has(c) ? 'outra_empresa' as const : 'filial' as const, conferido: elegDe(c) != null })),
          dvRuim: dvRuimNovos.length,
        })
        if (novos.length > 0 || dvRuimNovos.length > 0) {
          // captura em const antes do callback — TS perde o narrowing de `lead`
          // dentro de closures
          const { id: leadId, nome: leadNome, telefone: leadTel } = lead
          if (novos.length > 0) {
            await supabaseAdmin.from('sdr_registros_cnpj').upsert(
              novos.map((c) => ({
                lead_id: leadId, loja: leadNome, telefone: leadTel,
                // origem NÃO é preenchida aqui — essa coluna pertence ao checkbox
                // do painel ('abriu-form'/null). A procedência fica no status
                // 'informada' + alerta ao Nei.
                cnpj: c, tipo: 'adicional', status: 'informada',
              })),
              { onConflict: 'lead_id,cnpj', ignoreDuplicates: true },
            )
          }
          // Enriquece com a Receita (best-effort) — idade <1 ano e situação
          // irregular são exatamente o que a AIVA recusa; o alerta já avisa.
          const linhasAlerta: string[] = []
          for (const c of novos) {
            const info = await consultarCNPJ(c).catch(() => null)
            const avisos = [
              info?.idadeAnos != null && info.idadeAnos < 1 ? `⚠️ ${info.idadeAnos.toFixed(1)} ano(s) de abertura — regra de 1 ano pode barrar` : null,
              info?.situacao && info.situacao !== 'ATIVA' ? `⚠️ situação ${info.situacao} — CNPJ ≠ ATIVA não credencia (regra 10/09)` : null,
            ].filter(Boolean).join(' | ')
            const classeTxt = outraEmpresa.has(c) ? `\n  🔎 OUTRA EMPRESA (raiz diferente): ${resumoElegibilidade(elegDe(c))}` : ''
            linhasAlerta.push(`• ${c}${info?.razaoSocial ? ` — ${info.razaoSocial}` : ''}${avisos ? `\n  ${avisos}` : ''}${classeTxt}`)
          }
          for (const c of dvRuimNovos) {
            linhasAlerta.push(`• ${c} — ❌ dígito verificador NÃO fecha (digitação errada?) — NÃO registrado; pedir o número de novo`)
          }
          // ─── LINHA DA FILIAL NO MODELO DA AIVA (Aldo 18/09/2026) ───
          // Até hoje o Nei montava essa linha na mão: procurava o endereço, copiava
          // CPF e e-mail do sócio e digitava na aba Filiais. O endereço (que o modelo
          // exige e a gente NÃO coleta no chat) vem da Receita pelo CNPJ da filial.
          // Idempotente por [FILIAL_AIVA:cnpj] — CNPJ repetido não vira linha nova.
          const filiaisLancadas: string[] = []
          const filiaisPendentes: string[] = []
          // outra empresa EM ETAPA DO FLUXO não vira linha na aba Filiais; fora do fluxo (CADASTRO_RECEBIDO/EM_ANALISE_AIVA) vale a regra atual
          for (const c of planoAlerta.linhaFiliais) {
            const { data: frescoF } = await supabaseAdmin.from('sdr_leads').select('observacoes').eq('id', leadId).maybeSingle()
            const obsF = frescoF?.observacoes ?? lead.observacoes ?? ''
            if (obsF.includes(marcadorFilial(c))) continue
            const receitaF = await enderecoDaReceita(c)
            const { data: regsMatriz } = await supabaseAdmin
              .from('sdr_registros_cnpj').select('cnpj, rid, tipo').eq('lead_id', leadId).eq('tipo', 'matriz')
            const matrizF = regsMatriz?.[0]?.cnpj ?? String(dadosAcumulados?.cnpj_matriz ?? '')
            const linhaF = montarLinhaFilial({
              cnpjFilial: c,
              cnpjMatriz: matrizF,
              nomeLoja: leadNome,
              nomeOperador: String(dadosAcumulados?.nome_socio ?? ''),
              // ⚠️ O fluxo não coleta CPF em fase nenhuma — sai vazio de propósito
              // e a pendência vai no alerta. Inventar CPF aqui cadastraria loja errada.
              cpf: null,
              email: String(dadosAcumulados?.email_socio ?? ''),
              telefone: String(dadosAcumulados?.telefone_socio ?? '') || leadTel,
              idVarejo: regsMatriz?.[0]?.rid ?? null,
              receita: receitaF,
            })
            const pend = linhaF['Pendencias'] ? linhaF['Pendencias'].split('; ') : []
            const ok = await registrarFilialAiva(COLUNAS_FILIAL_AIVA.map((col) => linhaF[col] ?? ''))
            await supabaseAdmin.from('sdr_leads')
              .update({ observacoes: `${obsF} ${marcadorFilial(c)}`.trim() }).eq('id', leadId)
            if (ok) filiaisLancadas.push(`${c}${pend.length ? ` (falta: ${pend.join('; ')})` : ''}`)
            else filiaisPendentes.push(c)
            console.log(`[FILIAL_AIVA] ${leadTel}: ${c} → planilha=${ok} pendências=${pend.length}`)
          }

          // Rótulo neutro de propósito: CNPJ desconhecido também pode ser
          // CORREÇÃO/TROCA do cadastral, não só loja nova — quem decide é o Nei.
          // Exceção (19/11/2026): todos os novos de outra empresa, em etapa do fluxo e conferidos antes do modelo →
          // título com a classe; senão o texto de hoje (+ a linha 🔎 OUTRA EMPRESA por CNPJ).
          const soOutraEmpresa = planoAlerta.textoOutraEmpresa
          const aviso =
            (soOutraEmpresa
              ? `🏪 *CNPJ DE OUTRA EMPRESA NA CONVERSA — loja nova de cliente ativo*\n\n`
              : `🏪 *CNPJ NOVO NA CONVERSA — conferir: loja nova ou correção/troca?*\n\n`) +
            `${lead.nome} (${lead.telefone} — etapa ${lead.status}) mandou:\n` +
            linhasAlerta.join('\n') +
            (soOutraEmpresa
              ? `\n\n📝 Registrado no painel (status "informada"). Raiz diferente da loja dele = OUTRA EMPRESA: não é filial e não gerou linha na aba Filiais.` +
                `\nSe elegível, a VictorIA confirma com o lojista (e o sócio); com a confirmação o pedido entra na fila de pré-cadastro (/atendimento) e chega outro aviso. Se não elegível, ela explica ao lojista que não segue por aqui.` +
                `\n⛔ Não clique em 'Abrir form' deste CNPJ antes de chegar o aviso 'LOJA NOVA DE CLIENTE ATIVO — na fila de pré-cadastro'.` +
                `\nSe for TROCA do CNPJ cadastral: o lojista pede no form de alterações da empresa (https://forms.gle/GkmyfeDghnzxbxm89); desconsiderar o registro.`
              : '') +
            (novos.length > 0 && !soOutraEmpresa
              ?`\n\n📝 Registrado no painel (status "informada") — link do pré-cadastro preenchido em:\nhttps://sdr-aiva.vercel.app/registros` +
                `\n📮 Desde 13/10 a VictorIA pede o número do endereço e o sistema abre o ticket de filial na AIVA (o formulário foi desativado); a linha da planilha fica como registro.` +
                `\nSe for LOJA NOVA: só acompanhar — o ticket abre quando ele mandar o número do endereço; NÃO mandar a linha da planilha à AIVA (a conta MRR nasce sozinha quando ativar, no cruzamento de segunda).` +
                `\nSe for TROCA do CNPJ cadastral: o lojista pede no form de alterações da empresa (https://forms.gle/GkmyfeDghnzxbxm89); desconsiderar o registro.`
              : '') +
            (filiaisLancadas.length
              ? `\n\n📄 Linha(s) já criada(s) na aba *Filiais* da planilha (modelo da AIVA, endereço puxado da Receita):\n` +
                filiaisLancadas.map((l) => `• ${l}`).join('\n') +
                `\nO que falta vai escrito na coluna Pendencias da própria linha — o CPF do operador é o único campo que o fluxo não coleta.`
              : '') +
            (filiaisPendentes.length
              ? `\n\n⚠️ Não consegui escrever na aba Filiais (${filiaisPendentes.join(', ')}) — lançar na mão desta vez.`
              : '')
          if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, aviso)
          if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, aviso)
          console.log(`[LOJA_NOVA] ${lead.telefone}: ${novos.join(', ') || '(nenhum válido)'} registrado(s); DV inválido: ${dvRuimNovos.join(', ') || 'nenhum'}`)
        }
      }
    } catch (err) {
      console.error(`[LOJA_NOVA] Falha ao registrar CNPJ novo de ${lead.telefone}:`, err)
    }
  }

      respostaFinal = resposta

      // Checa se novas mensagens 'in' chegaram durante o processamento desta volta
      const { data: orfas } = await supabaseAdmin
        .from('sdr_mensagens')
        .select('id')
        .eq('lead_id', lead.id)
        .eq('direcao', 'in')
        .gt('enviado_em', loopStart)
        .limit(1)

      if (!orfas || orfas.length === 0) break
      console.log(`Lead ${lead.telefone}: reprocessando (iteração ${iteracao + 1}) — mensagem órfã detectada`)
    }

    return NextResponse.json({ ok: true, status: respostaFinal?.novo_status ?? 'unknown' })
  } finally {
    await releaseWebhookLock(lead.id)
  }
}
