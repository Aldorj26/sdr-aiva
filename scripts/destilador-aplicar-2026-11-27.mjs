// Rodada do destilador 2026-11-27 (agendada, sexta) — grava na curadoria o que passou na triagem.
// Primeira rodada desde 09/10 (7 semanas sem rodar). Fonte A: 367 manuais do Nei na janela,
// 19 com texto; nenhuma é correção de resposta da VictorIA que dê pra gravar (ver log).
// Fonte B: 85 avanços de 13/11 a 27/11 (sem LOJA_FINALIZADA_E_VENDENDO, movida em massa pelo
// espelho em 25/11), 23 jogadas, 13 parqueadas no passe automático, 9 livres descartadas na
// conferência manual (tema repetido, frase-modelo do prompt, regra de CNPJ) e 1 gravada.
import { createClient } from '@supabase/supabase-js'
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
const agora = new Date().toISOString()

const entradas = [
  // ── BOA — Fantasia Conserta Smart (Nathalia), 18/11 ─────────────────────────────
  // O nome da loja dizia "Assistência Técnica Especializada". Em vez de desqualificar
  // (prompt: "NÃO atende assistência técnica"), ela perguntou se a loja também vende
  // celular. "Eu vendo celular também, lacrado e vitrine" → pré-aprovação no minuto
  // seguinte. ⚠️ Tirei "novos" do texto ("aparelhos novos", "celulares novos"): o prompt
  // não diz que a AIVA exige aparelho novo, e exemplo vira regra.
  {
    mensagem_id: 'ecc6531c-3206-477f-ac9a-42f4912b964d',
    lead_id: 'fdc85319-5e5e-45c9-bbf0-2a600e9e7416',
    avaliacao: 'boa',
    pergunta: 'Fantasia Conserta Smart Ns Assistência Tecmica Especializada [nome da loja indica assistência técnica]',
    resposta:
      'Entendi, Nathalia! Só que a AIVA funciona especificamente pra *varejo de celular* (lojas que vendem aparelhos). Pra assistência técnica a gente ainda não tem solução. Vocês vendem celulares também, ou só fazem consertos?',
    correcao: null,
  },
]

for (const e of entradas) {
  const { data: m } = await sb.from('sdr_mensagens').select('id, direcao, conteudo').eq('id', e.mensagem_id).maybeSingle()
  if (!m || m.direcao !== 'out' || /manual via painel/i.test(m.conteudo)) {
    console.error('ABORTADO: mensagem original não confere', e.mensagem_id, '— nada gravado.')
    process.exit(1)
  }
  if (!m.conteudo.startsWith(e.resposta.slice(0, 60))) {
    console.error('ABORTADO: texto gravado não bate com o começo da mensagem original', e.mensagem_id)
    process.exit(1)
  }
}
for (const e of entradas) {
  const { error } = await sb.from('sdr_curadoria').upsert({ ...e, atualizado_em: agora }, { onConflict: 'mensagem_id' })
  console.log(error ? `ERRO ${e.mensagem_id}: ${error.message}` : `ok ${e.avaliacao} ${e.mensagem_id}`)
}
const { count: r } = await sb.from('sdr_curadoria').select('*', { count: 'exact', head: true }).eq('avaliacao', 'ruim').not('correcao', 'is', null)
const { count: b } = await sb.from('sdr_curadoria').select('*', { count: 'exact', head: true }).eq('avaliacao', 'boa').not('pergunta', 'is', null)
console.log(`fila agora: ruins com correção=${r} | boas com par=${b}`)
