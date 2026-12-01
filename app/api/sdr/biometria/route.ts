/**
 * biometria/route.ts (AIVA) — passo 4 da Fase 1 (Aldo 16/09/2026)
 *
 * O lojista terminou o formulário do varejo e o portal da AIVA está em
 * `biometria` (falta o reconhecimento facial). O link (onboardings.liveness_url)
 * fica no banco do portal e o Nei mandava na mão. Agora o cron manda pelo HSM 48
 * coringa na hora em que vê a loja nessa etapa, reforça em D+2 e D+5 e, se ainda
 * assim não concluir, avisa o time uma vez. Quem conclui some da fila sozinho
 * (portal → cadastro_finalizado → espelho move o card pra Treinar).
 *
 * Também grava o envio em liveness_sends no portal (mesma tabela que o painel do
 * parceiro usa) e deixa o link em [BIOMETRIA_LINK:url] nas observações — a
 * VictorIA usa na conversa (bloco FASE 4 em lib/claude.ts).
 *
 * Não envia: acionar_humano, [PAUSA_ATE], [BIOMETRIA_OPTOUT], importados do
 * portal sem WhatsApp, loja sem liveness_url (aparece em `sem_link`), nem quem
 * DISSE que já fez ([BIOMETRIA_FEITA_LOJISTA], gravado pelo webhook) — esse vira
 * aviso "conferir com a AIVA" no painel, uma vez (Aldo 26/10/2026).
 *
 * Regras puras e textos: lib/biometria-calc.ts (`npm run test:biometria`).
 * Params: ?dry=true · ?max=N (padrão 40)
 * Schedule (vercel.json): `0 12-21 * * 1-5` UTC = de hora em hora, 9h–18h BRT, seg–sex.
 */
import { NextRequest, NextResponse } from 'next/server'
import { alertHuman } from '@/lib/evotalks'
import { supabaseAdmin } from '@/lib/supabase'
import { enviarCoringa } from '@/lib/template-utilidade'
import { biometria as biometriaUtil, lojaDe, lojaComCnpj, classificarCnpjs, biometriaFechamento, lerParcial, gravarParcial } from '@/lib/template-utilidade-calc'
import { nomeSaudacao } from '@/lib/text'
import { loginPortal, partnerIdTrack, listarBiometriaPendenteApi, listarOnboardingsApi, registrarLivenessSend } from '@/lib/portal-aiva'
import { decidir, decidirNegada, lerMarcadores, remontarObs, miolo, mioloNegada, MAX_TOQUES } from '@/lib/biometria-calc'
import { flag } from '@/lib/req-flags'
import { registrarAvisos } from '@/lib/avisos-painel'
import { RODAPE_PAINEL } from '@/lib/avisos-painel-calc'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

const TEMPLATE_ID = Number(process.env.AIVA_REATIVACAO_TEMPLATE_ID ?? 0)
const TETO_TEMPO_MS = 240_000
const JANELA_CONVERSA_MS = 48 * 60 * 60 * 1000
const soDigitos = (c: unknown) => String(c ?? '').replace(/\D/g, '')

async function executar(req: NextRequest) {
  const auth = req.headers.get('authorization') ?? ''
  if (auth !== `Bearer ${process.env.WEBHOOK_SECRET}` && auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  if (!TEMPLATE_ID) return NextResponse.json({ ok: false, erro: 'AIVA_REATIVACAO_TEMPLATE_ID não configurado' }, { status: 500 })
  const url = new URL(req.url)
  const dry = flag(url.searchParams, 'dry')
  const max = Math.min(Number(url.searchParams.get('max')) || 40, 100)
  const agora = Date.now()

  // 1) portal: quem está na biometria (com o link)
  // A LISTA vem da API pública (sem senha) desde 18/09: o cron não morre mais
  // quando o login do portal falha — antes era 502 e ninguém recebia o link.
  let pendentesPortal
  try {
    pendentesPortal = await listarBiometriaPendenteApi()
  } catch (e) {
    return NextResponse.json({ ok: false, erro: `portal (API): ${String(e).slice(0, 160)}` }, { status: 502 })
  }
  // O login continua necessário só pra REGISTRAR o envio em liveness_sends (o
  // painel do Nei lê de lá). Se falhar, a gente manda o link assim mesmo e só
  // perde o registro do lado da AIVA — melhor que não mandar nada.
  let sessao = null, partnerId = null
  try {
    sessao = await loginPortal()
    partnerId = await partnerIdTrack(sessao)
  } catch (e) {
    console.warn('[biometria] login do portal falhou — envios seguem, sem registrar liveness_sends:', String(e).slice(0, 120))
  }
  const porCnpj = new Map(pendentesPortal.map((o) => [soDigitos(o.cnpj), o]))

  // 2) nossos leads em Em Análise com um desses CNPJs
  const { data: regs } = await supabaseAdmin.from('sdr_registros_cnpj').select('lead_id, cnpj').in('cnpj', [...porCnpj.keys()])
  const leadIds = [...new Set((regs ?? []).map((r) => r.lead_id).filter(Boolean))]
  const { data: leads, error } = leadIds.length
    ? await supabaseAdmin.from('sdr_leads').select('id, nome, telefone, observacoes').in('id', leadIds)
        .eq('produto', 'AIVA').eq('status', 'EM_ANALISE_AIVA').eq('acionar_humano', false).not('nome', 'ilike', '%teste%')
    : { data: [], error: null }
  if (error) return NextResponse.json({ ok: false, erro: error.message }, { status: 500 })
  // importados em EM_ANALISE_AIVA entram desde 02/10/2026 (não operam — ver cobranca-formulario)
  const elegiveis = (leads ?? []).filter((l) => !l.telefone.startsWith('000'))
  // Lead com mais de um CNPJ: o lembrete diz de QUAL cadastro é (Top Case, 01/12/2026 — um CNPJ
  // aprovado, o outro pendente, e as duas mensagens falavam só "a loja Top Case").
  const cnpjsPorLead = new Map<string, Set<string>>()
  if (elegiveis.length) {
    const { data: todos } = await supabaseAdmin.from('sdr_registros_cnpj').select('lead_id, cnpj').in('lead_id', elegiveis.map((l) => l.id))
    for (const r of todos ?? []) {
      const c = soDigitos(r.cnpj)
      if (c.length !== 14) continue
      if (!cnpjsPorLead.has(r.lead_id)) cnpjsPorLead.set(r.lead_id, new Set())
      cnpjsPorLead.get(r.lead_id)!.add(c)
    }
  }
  const lojaDoEnvio = (l: (typeof elegiveis)[number], cnpj: string) => {
    const loja = lojaDe(l.nome, l.observacoes)
    return (cnpjsPorLead.get(l.id)?.size ?? 0) > 1 ? lojaComCnpj(loja, cnpj) : loja
  }
  const onbDe = (leadId: string) => {
    for (const r of regs ?? []) if (r.lead_id === leadId) { const o = porCnpj.get(soDigitos(r.cnpj)); if (o) return o }
    return null
  }

  // 3) conversa viva (48h)
  const recentes = new Set<string>()
  if (elegiveis.length) {
    const { data } = await supabaseAdmin.from('sdr_mensagens').select('lead_id').in('lead_id', elegiveis.map((l) => l.id)).eq('direcao', 'in').gte('enviado_em', new Date(agora - JANELA_CONVERSA_MS).toISOString())
    for (const m of data ?? []) recentes.add(m.lead_id)
  }

  // 4) decisão
  const enviar: Array<{ lead: (typeof elegiveis)[number]; toque: number; onb: NonNullable<ReturnType<typeof onbDe>>; negada?: boolean }> = []
  let negadas = 0
  const esgotar: typeof elegiveis = []
  const conferir: typeof elegiveis = []
  const semLink: string[] = []
  const nada: Record<string, number> = {}
  // Quem já levou toque HOJE (meia-noite de Brasília). O vigia roda às 17h, depois
  // das rodadas do dia, e sem este número lia dia trabalhado como "ação zero".
  const meiaNoiteBrt = Date.parse(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(agora))}T03:00:00Z`)
  let tocadosHoje = 0
  for (const l of elegiveis) {
    const onb = onbDe(l.id)
    if (!onb) continue
    if (!onb.liveness_url) { semLink.push(l.nome); continue }
    const marc = lerMarcadores(l.observacoes, agora)
    if (marc.ultimoMs != null && marc.ultimoMs >= meiaNoiteBrt) tocadosHoje++
    // Selfie REPROVADA pela AIVA: trilha própria (aviso + 1 reforço), nunca o lembrete genérico
    // de "falta fazer" nem o esgotamento — ele FEZ, a AIVA é que não aprovou.
    if (onb.negada) {
      negadas++
      if (marc.negadaUltimoMs != null && marc.negadaUltimoMs >= meiaNoiteBrt) tocadosHoje++
      const dn = decidirNegada(marc, recentes.has(l.id), agora)
      if (dn.acao === 'enviar') enviar.push({ lead: l, toque: dn.toque, onb, negada: true })
      else if (dn.acao === 'nada') nada[dn.motivo] = (nada[dn.motivo] ?? 0) + 1
      continue
    }
    const d = decidir(marc, recentes.has(l.id), agora)
    if (d.acao === 'enviar') enviar.push({ lead: l, toque: d.toque, onb })
    else if (d.acao === 'esgotou') esgotar.push(l)
    else if (d.acao === 'conferir') conferir.push(l)
    else nada[d.motivo] = (nada[d.motivo] ?? 0) + 1
  }
  // negada primeiro (notícia que o lojista não tem como saber), depois o 1º envio de quem acabou de fechar o formulário
  enviar.sort((a, b) => Number(!!b.negada) - Number(!!a.negada) || a.toque - b.toque)
  const fila = enviar.slice(0, max)

  // 4b) fechamento do lead com mais de um CNPJ (Aldo 01/12/2026): quem recebeu "um CNPJ aprovado, outro
  //     pendente" ([BIO2CNPJ_PENDENTE:…], gravado no aviso da etapa 97) recebe UM aviso quando o último
  //     pendente é aprovado — antes ficava sem retorno, e a última mensagem era o lembrete (Top Case).
  const fechar: Array<{ id: string; nome: string; telefone: string; observacoes: string | null; cnpj: string; total: number }> = []
  let fecharErro: string | null = null
  const { data: esperando } = await supabaseAdmin.from('sdr_leads').select('id, nome, telefone, status, observacoes')
    .like('observacoes', '%[BIO2CNPJ_PENDENTE:%').eq('produto', 'AIVA').not('status', 'in', '(OPT_OUT,DESCARTADO,NAO_QUALIFICADO,BOT_DETECTADO)')
  if (esperando?.length) {
    try {
      const onbs = await listarOnboardingsApi()
      const { data: rs } = await supabaseAdmin.from('sdr_registros_cnpj').select('lead_id, cnpj').in('lead_id', esperando.map((l) => l.id))
      for (const l of esperando) {
        const eram = lerParcial(l.observacoes)
        const sit = classificarCnpjs([...(rs ?? []).filter((r) => r.lead_id === l.id).map((r) => String(r.cnpj ?? '')), ...eram], onbs)
        if (eram.length && eram.every((c) => sit.aprovados.includes(c)) && !sit.pendentes.length && !l.telefone.startsWith('000')) {
          fechar.push({ id: l.id, nome: l.nome, telefone: l.telefone, observacoes: l.observacoes, cnpj: eram[eram.length - 1], total: sit.aprovados.length })
        }
      }
    } catch (e) {
      fecharErro = String(e).slice(0, 160)
      console.warn('[biometria] fechamento: não consegui ler o portal, fica pra próxima rodada:', fecharErro)
    }
  }
  const resumo = { na_biometria_portal: pendentesPortal.length, leads_em_analise: elegiveis.length - negadas, negadas, enviar: enviar.length, esgotar: esgotar.length, conferir: conferir.length, sem_link: semLink.length, tocados_hoje: tocadosHoje, nada, fechamento: { esperando: esperando?.length ?? 0, enviar: fechar.map((f) => lojaComCnpj(f.nome, f.cnpj)), erro: fecharErro } }

  if (dry) {
    return NextResponse.json({
      ok: true, dry: true, ...resumo,
      exemplo: fila[0] ? `Oi ${nomeSaudacao(fila[0].lead.nome, fila[0].lead.observacoes)}, tudo bem?\n${fila[0].negada ? mioloNegada(fila[0].toque, fila[0].onb.liveness_url!) : miolo(fila[0].toque, fila[0].onb.liveness_url!)} É só responder essa mensagem. 😊` : null,
      destinatarios: fila.map((f) => ({ loja: lojaDoEnvio(f.lead, f.onb.cnpj), telefone: f.lead.telefone, toque: f.toque, negada: !!f.negada, portal: f.onb.legal_name })),
      sem_link_nomes: semLink,
    })
  }

  const inicio = Date.now()
  let enviados = 0
  const falhas: string[] = []
  const avisos: string[] = []
  for (const { lead, toque, onb, negada } of fila) {
    if (Date.now() - inicio > TETO_TEMPO_MS) break
    const nome = nomeSaudacao(lead.nome, lead.observacoes)
    const link = onb.liveness_url!.trim()
    const texto = negada ? mioloNegada(toque, link) : miolo(toque, link)
    try {
      const env = await enviarCoringa(lead.telefone, { nome, loja: lojaDoEnvio(lead, onb.cnpj), coringaId: TEMPLATE_ID, miolo: texto, conteudoAntigo: `Oi ${nome}, tudo bem?\n${texto} É só responder essa mensagem. 😊`, util: biometriaUtil(toque, link, negada) })
      await supabaseAdmin.from('sdr_mensagens').insert({
        lead_id: lead.id, direcao: 'out',
        conteudo: env.conteudo,
        template_hsm: 'aiva_reativacao_48h',
      })
      const { data: fresco } = await supabaseAdmin.from('sdr_leads').select('observacoes').eq('id', lead.id).maybeSingle()
      await supabaseAdmin.from('sdr_leads')
        .update({ observacoes: remontarObs(fresco?.observacoes ?? lead.observacoes, negada ? { link, negada: toque } : { inicio: true, link, toque, esgotado: toque >= MAX_TOQUES }), data_ultimo_contato: new Date().toISOString() })
        .eq('id', lead.id)
      enviados++
      try { if (sessao && partnerId) await registrarLivenessSend(sessao, partnerId, { onboardingId: onb.id, url: link, telefone: lead.telefone, nome }) }
      catch (e) { avisos.push(`liveness_sends não gravado p/ ${lead.nome}: ${String(e).slice(0, 80)}`) }
      console.log(`[biometria] ✅ ${lead.nome} (${lead.telefone}) — ${negada ? 'NEGADA, aviso' : 'toque'} ${toque}${negada ? '' : `/${MAX_TOQUES}`}`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      falhas.push(`${lead.telefone} (${lead.nome}): ${msg}`)
      console.error(`[biometria] ❌ ${lead.nome}:`, msg)
    }
    await new Promise((r) => setTimeout(r, 1200))
  }

  let fechados = 0
  for (const f of fechar) {
    if (Date.now() - inicio > TETO_TEMPO_MS) break
    const nome = nomeSaudacao(f.nome, f.observacoes)
    const t = biometriaFechamento(lojaDe(f.nome, f.observacoes), f.cnpj, f.total)
    try {
      const env = await enviarCoringa(f.telefone, { nome, loja: t.loja, coringaId: TEMPLATE_ID, miolo: `a ${t.util.etapa} ${t.util.situacao}`, conteudoAntigo: `Olá ${nome}, a ${t.util.etapa} ${t.util.situacao}`, util: t.util })
      await supabaseAdmin.from('sdr_mensagens').insert({ lead_id: f.id, direcao: 'out', conteudo: env.conteudo, template_hsm: 'aiva_biometria_aprovada' })
      const { data: fresco } = await supabaseAdmin.from('sdr_leads').select('observacoes').eq('id', f.id).maybeSingle()
      await supabaseAdmin.from('sdr_leads').update({ observacoes: gravarParcial(fresco?.observacoes ?? f.observacoes, []), data_ultimo_contato: new Date().toISOString() }).eq('id', f.id)
      fechados++
      console.log(`[biometria] ✅ fechamento ${f.nome} (${f.telefone}) — ${f.total} CNPJs aprovados`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      falhas.push(`${f.telefone} (${f.nome}) fechamento: ${msg}`)
      console.error(`[biometria] ❌ fechamento ${f.nome}:`, msg)
    }
    await new Promise((r) => setTimeout(r, 1200))
  }

  if (esgotar.length) {
    const aviso =
      `🪪 *BIOMETRIA DA AIVA — ${esgotar.length} loja(s) sem concluir após ${MAX_TOQUES} envios do link (D0/D+2/D+5)*\n\n` +
      esgotar.map((l) => `• ${l.nome} (${l.telefone})`).slice(0, 30).join('\n') +
      '\n\nParei de mandar o link pra essas. Vale um contato direto — pode ser dificuldade com a câmera ou o documento.' + RODAPE_PAINEL
    await registrarAvisos('biometria', esgotar.map((l) => ({ leadId: l.id, loja: l.nome, telefone: l.telefone })))
    try {
      if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, aviso)
      if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, aviso)
    } catch (e) { console.error('[biometria] aviso de esgotados falhou:', e) }
    for (const l of esgotar) {
      const { data: fresco } = await supabaseAdmin.from('sdr_leads').select('observacoes').eq('id', l.id).maybeSingle()
      await supabaseAdmin.from('sdr_leads').update({ observacoes: remontarObs(fresco?.observacoes ?? l.observacoes, { esgotado: true, esgotadoAvisado: true }) }).eq('id', l.id)
    }
  }

  // Lojista disse que já fez e o portal segue pendente: o time confere com a AIVA (o lembrete
  // automático parou no `decidir`). Aviso único por loja — [BIOMETRIA_FEITA_AVISADO].
  if (conferir.length && !dry) {
    const aviso =
      `🪪 *BIOMETRIA DA AIVA — ${conferir.length} loja(s) dizem que JÁ FIZERAM e o portal segue pendente*\n\n` +
      conferir.map((l) => `• ${l.nome} (${l.telefone})`).slice(0, 30).join('\n') +
      '\n\nParei de mandar o link pra essas. Vale conferir com a AIVA se a selfie chegou e está na análise.' + RODAPE_PAINEL
    await registrarAvisos('biometria_conferir', conferir.map((l) => ({ leadId: l.id, loja: l.nome, telefone: l.telefone })))
    try {
      if (process.env.NEI_WHATSAPP) await alertHuman(process.env.NEI_WHATSAPP, aviso)
      if (process.env.ALDO_WHATSAPP) await alertHuman(process.env.ALDO_WHATSAPP, aviso)
    } catch (e) { console.error('[biometria] aviso de conferir falhou:', e) }
    for (const l of conferir) {
      const { data: fresco } = await supabaseAdmin.from('sdr_leads').select('observacoes').eq('id', l.id).maybeSingle()
      await supabaseAdmin.from('sdr_leads').update({ observacoes: remontarObs(fresco?.observacoes ?? l.observacoes, { feitaAvisado: true }) }).eq('id', l.id)
    }
  }

  // 5) quem saiu da biometria no portal (concluiu, ou voltou) perde o [BIOMETRIA_LINK]:
  //    senão a FASE 4 seguiria dizendo "formulário concluído" e mandando um link velho
  //    — inclusive pra uma loja nova do mesmo lead (revisor 16/09).
  let limpos = 0
  const { data: comLink } = await supabaseAdmin.from('sdr_leads').select('id, observacoes').like('observacoes', '%[BIOMETRIA_LINK:%')
  for (const l of comLink ?? []) {
    const { data: rs } = await supabaseAdmin.from('sdr_registros_cnpj').select('cnpj').eq('lead_id', l.id)
    const aindaNaBiometria = (rs ?? []).some((r) => porCnpj.has(soDigitos(r.cnpj)))
    if (aindaNaBiometria) continue
    // [BIOMETRIA_FEITA_*] sai junto: o aviso "conferir" do painel fecha por esse marcador, e uma loja
    // nova do mesmo lead começa sem o "já fez" da anterior.
    await supabaseAdmin.from('sdr_leads').update({ observacoes: (l.observacoes ?? '').replace(/\s*\[BIOMETRIA_LINK:[^\]]*\]/g, '').replace(/\s*\[BIOMETRIA_FEITA_(?:LOJISTA:[^\]]*|AVISADO)\]/g, '').trim() }).eq('id', l.id)
    limpos++
  }

  console.log(`[biometria] portal=${pendentesPortal.length} elegiveis=${elegiveis.length} enviados=${enviados} esgotados=${esgotar.length} falhas=${falhas.length} links_limpos=${limpos}`)
  return NextResponse.json({ ok: true, ...resumo, enviados, fechados, sobraram: enviar.length - enviados, falhas, avisos, links_limpos: limpos })
}

export const GET = executar
export const POST = executar
