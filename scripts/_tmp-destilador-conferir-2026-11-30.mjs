// TEMPORÁRIO (rodada do destilador 30/11) — só leitura: conversa dos candidatos livres + fila da curadoria.
import { createClient } from '@supabase/supabase-js'
import { writeFileSync } from 'node:fs'
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)

const leads = {
  Notecell: '14d0190a-e220-4a2b-9603-916764b40186',
  Biotech: '8b1836cd-2f4e-470b-a184-7b7ae863992f',
  SSFIX: 'cf140edf-9115-469c-a0de-e354377f1b76',
}
const out = { conversas: {}, curadoria: [] }
for (const [nome, id] of Object.entries(leads)) {
  const { data: lead } = await sb.from('sdr_leads').select('nome, status, status_alterado_em').eq('id', id).maybeSingle()
  const { data: msgs, error } = await sb
    .from('sdr_mensagens')
    .select('id, direcao, conteudo, enviado_em')
    .eq('lead_id', id)
    .order('enviado_em', { ascending: false })
    .limit(30)
  if (error) { console.error('ERRO supabase', error.message); process.exit(1) }
  out.conversas[nome] = {
    lead,
    msgs: (msgs ?? []).reverse().map((m) => ({ id: m.id, d: m.direcao, em: m.enviado_em, t: String(m.conteudo ?? '').slice(0, 700) })),
  }
}
const { data: cur, error: e2 } = await sb
  .from('sdr_curadoria')
  .select('mensagem_id, avaliacao, pergunta, resposta, correcao, atualizado_em')
  .order('atualizado_em', { ascending: false })
  .limit(40)
if (e2) { console.error('ERRO supabase', e2.message); process.exit(1) }
out.curadoria = (cur ?? []).map((c) => ({
  mensagem_id: c.mensagem_id, a: c.avaliacao, em: c.atualizado_em,
  p: String(c.pergunta ?? '').slice(0, 160), r: String(c.resposta ?? '').slice(0, 160), c: String(c.correcao ?? '').slice(0, 160),
}))
writeFileSync('scripts/out-_tmp-destilador-conferir.json', JSON.stringify(out, null, 1))
console.log('ok', Object.keys(out.conversas).length, 'conversas,', out.curadoria.length, 'curadorias')
