/**
 * aviso-flexfone-academy-2026-11-24.mjs — pede o cadastro na nova plataforma de treinamento da AIVA
 * (Flexfone Academy) às 2 lojas da Track que a Karol (UME) listou em 24/11 18h01 pra turma de 25/11.
 * Pedido e texto aprovados pelo Aldo em 24/11/2026 ("mandar somente para esses dois", modelo 87).
 *
 * Sai pelo modelo de UTILIDADE 87 (pendência) — nada pelo coringa 48 (ordem do Aldo, 17/11).
 * Grava em sdr_mensagens com o rótulo 'aiva_aviso_academy' pra VictorIA ter o contexto na resposta.
 *
 * Uso: node --env-file=.env.local scripts/aviso-flexfone-academy-2026-11-24.mjs [--enviar]
 */
import { createClient } from '@supabase/supabase-js'

const ENVIAR = process.argv.includes('--enviar')
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
const BASE = process.env.EVO_TALKS_BASE_URL
const TEMPLATE = Number(process.env.AIVA_TPL_PENDENCIA_ID) || 87
const ROTULO = 'aiva_aviso_academy'

const LINK = 'https://flexfone-academy.lovable.app/'
// {{3}} e {{4}} do 87: uma linha cada, sem \n (a Meta recusa quebra em variável).
const PENDENCIA = 'falta o cadastro na nova plataforma de treinamento da AIVA. A sua loja está na turma que será liberada amanhã.'
const PRAZO = `hoje, se possível. O cadastro é por este link: ${LINK} Assim que se cadastrar, me avisa por aqui.`

const ALVOS = [
  { cnpj: '41040967000184', leadId: '6050b030-4c8c-4696-bb9d-519eef1914e2' }, // H D Distribuidora Pecas Atacado
  { cnpj: '63630920000103', leadId: '3591f74f-7a03-4b18-addd-d15ac533ccf3' }, // Choque Celulares
]

const lista = []
for (const a of ALVOS) {
  const { data: lead, error } = await sb.from('sdr_leads').select('id,nome,telefone,status,observacoes').eq('id', a.leadId).maybeSingle()
  if (error || !lead) { console.log(`  SEM LEAD ${a.cnpj}: ${error?.message ?? 'não encontrado'}`); continue }
  const obs = lead.observacoes ?? ''
  if (!obs.replace(/\D/g, '').includes(a.cnpj)) { console.log(`  CNPJ ${a.cnpj} não confere com o lead ${lead.nome} — pulado`); continue }
  const { count } = await sb.from('sdr_mensagens').select('id', { count: 'exact', head: true }).eq('lead_id', lead.id).eq('template_hsm', ROTULO)
  if (count) { console.log(`  JÁ ENVIADO pra ${lead.nome} — pulado`); continue }
  const socio = obs.match(/nome_socio=([^|\]]+)/)?.[1]?.trim().split(/\s+/)[0]
  const nome = socio ? socio[0].toUpperCase() + socio.slice(1).toLowerCase() : 'lojista'
  const loja = (obs.match(/nome_varejo=([^|\]]+)/)?.[1]?.trim() || lead.nome || 'sua loja').slice(0, 60)
  const texto = `Olá ${nome}, aqui é a VictorIA da Track.\n\nA loja ${loja} tem uma pendência registrada: ${PENDENCIA}\n\nPrazo: ${PRAZO}\n\nDúvidas, responda esta mensagem.`
  lista.push({ lead, nome, loja, texto })
}

for (const x of lista) console.log(`\n- ${x.lead.telefone} · ${x.lead.nome} (${x.lead.status})\n${x.texto}`)
if (!ENVIAR) { console.log(`\nENSAIO: ${lista.length} lojas. Rode com --enviar.`); process.exit(0) }

let ok = 0
for (const x of lista) {
  const r = await fetch(`${BASE}/int/sendWaTemplate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      queueId: Number(process.env.EVO_TALKS_QUEUE_ID ?? 10),
      apiKey: process.env.EVO_TALKS_QUEUE_API_KEY ?? process.env.EVO_TALKS_API_KEY,
      number: x.lead.telefone, templateId: TEMPLATE, data: [x.nome, x.loja, PENDENCIA, PRAZO], openNewChat: true,
    }),
  })
  const body = await r.text()
  if (!r.ok) { console.log(`  FALHOU ${x.lead.telefone}: ${r.status} ${body.slice(0, 160)}`); continue }
  const { error } = await sb.from('sdr_mensagens').insert({ lead_id: x.lead.id, direcao: 'out', conteudo: x.texto, template_hsm: ROTULO })
  ok++; console.log(`  OK ${x.lead.telefone} ${body.slice(0, 120)}${error ? ` (histórico NÃO gravado: ${error.message})` : ''}`)
}
console.log(`\nENVIADOS: ${ok}/${lista.length}`)
