/**
 * corrigir-pre-aprovacao-sem-cnpj-2026-11-30.mjs — tira da Pré-aprovação (54) dois cards que
 * entraram sem CNPJ válido (varredura do caso HC Tech, aprovado pelo Aldo em 30/11/2026):
 *   - HC Tech (#19409): cnpj_matriz="Sim" → volta pra Interessado (47) e apaga o "Sim" do CNPJ/telefone.
 *   - Breno iPhone (#6043): mandou CPF, não tem CNPJ → etapa 94 (NAO_QUALIFICADO).
 * Move em silêncio: grava [MOVE_SILENCIOSO:<etapa>:<ISO>] antes (padrão de voltar-70-para-50).
 * Uso: node --env-file=.env.local scripts/corrigir-pre-aprovacao-sem-cnpj-2026-11-30.mjs [--aplicar]
 */
import { createClient } from '@supabase/supabase-js'
const APLICAR = process.argv.includes('--aplicar')
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
const BASE = process.env.EVO_TALKS_BASE_URL
const Q = { queueId: Number(process.env.EVO_TALKS_QUEUE_ID ?? 10), apiKey: process.env.EVO_TALKS_QUEUE_API_KEY }
const evo = async (p, b) => { const r = await fetch(`${BASE}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...Q, ...b }) }); const t = await r.text(); if (!r.ok) throw new Error(`${p} ${r.status} ${t.slice(0, 100)}`); try { return JSON.parse(t) } catch { return t } }
const espera = (ms) => new Promise((r) => setTimeout(r, ms))

const ALVOS = [
  { opp: 19409, destino: 47, status: 'INTERESSADO', limpar: ['cnpj_matriz', 'telefone_socio'] },
  { opp: 6043, destino: 94, status: 'NAO_QUALIFICADO', limpar: [] },
]

for (const a of ALVOS) {
  const { data: l } = await sb.from('sdr_leads').select('id,nome,status,observacoes').eq('evotalks_opportunity_id', String(a.opp)).maybeSingle()
  if (!l) { console.log(`#${a.opp}: lead não encontrado — pulei`); continue }
  const card = await evo('/int/getOpportunity', { id: a.opp })
  console.log(`- ${l.nome} · status ${l.status} · card na ${card.fkStage} → destino ${a.destino} (${a.status})`)
  if (l.status !== 'PRE_APROVACAO' || Number(card.fkStage) !== 54) { console.log('   não está mais na Pré-aprovação — pulei'); continue }
  let obs = l.observacoes ?? ''
  for (const campo of a.limpar) {
    // só apaga valor que não é número (o "Sim"); nunca um dado real
    obs = obs.replace(new RegExp(`(\\[DADOS_COLETADOS:[^\\]]*?)${campo}=[^|\\]\\d]*(\\||(?=\\]))`), '$1')
  }
  obs = obs.replace(/\|\]/g, ']')
  const antes = new Date().toISOString()
  const nova = `${obs.trim()} [MOVE_SILENCIOSO:${a.destino}:${antes}] [PRE_SEM_CNPJ_CORRIGIDO:${antes}]`
  console.log(`   observacoes → ${nova}`)
  if (!APLICAR) continue
  await sb.from('sdr_leads').update({ observacoes: nova }).eq('id', l.id)
  await evo('/int/changeOpportunityStage', { id: a.opp, destStageId: a.destino })
  await espera(10000)
  const { data: d } = await sb.from('sdr_leads').select('status,observacoes').eq('id', l.id).single()
  const { count: msgs } = await sb.from('sdr_mensagens').select('id', { count: 'exact', head: true }).eq('lead_id', l.id).eq('direcao', 'out').gte('enviado_em', antes)
  const card2 = await evo('/int/getOpportunity', { id: a.opp })
  const ok = Number(card2.fkStage) === a.destino && d.status === a.status && !msgs && !d.observacoes.includes('[MOVE_SILENCIOSO:')
  console.log(`   card ${card2.fkStage} · status ${d.status} · mensagens saídas: ${msgs} · ${ok ? 'OK' : 'CONFERIR'}`)
}
