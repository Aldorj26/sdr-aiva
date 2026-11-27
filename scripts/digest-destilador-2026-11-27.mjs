/** Digest de auditoria da rodada 8 do destilador (27/11, agendada) — Aldo + Nei. */
import { readFileSync } from 'node:fs'

const env = Object.fromEntries(
  readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])
)

const BASE = env.EVO_TALKS_BASE_URL
const API_KEY = env.EVO_TALKS_QUEUE_API_KEY
const QUEUE_ID = Number(env.EVO_TALKS_QUEUE_ID)

const MSG =
  `🧠 *VictorIA: rodada de aprendizado (27/11)*\n` +
  `Primeira rodada desde 09/10 (ficou 7 semanas sem rodar). Li as 19 mensagens manuais do Nei que tinham texto (as outras 348 da janela são registro de template) e 85 leads que avançaram de etapa desde 13/11. Nenhuma mensagem foi disparada pra lojista.\n\n` +
  `✅ *APRENDEU 1 JOGADA QUE DEU CERTO*\n` +
  `• _Fantasia Conserta Smart (Nathalia)_, 18/11: o nome da loja dizia "Assistência Técnica". Em vez de desqualificar, ela perguntou se a loja também vende celular. Resposta: "vendo também, lacrado e vitrine", e foi pra pré-aprovação. Tirei a palavra "novos" do exemplo, porque a regra não diz que o aparelho precisa ser novo.\n\n` +
  `✅ *Correções do Nei: nenhuma gravada.* Nenhum texto manual da janela refaz uma resposta dela de forma que dê pra ensinar.\n\n` +
  `🔧 *Prompt: nada mudou nesta rodada.*\n\n` +
  `🚨 *PENDENTE DE DECISÃO*\n` +
  `1) _HC Tech (Henrique)_, 28/10: ele respondeu "Sim" ao convite pra assistir a turma ao vivo. Ela perguntou o CNPJ, ele disse "Sim"; perguntou o telefone, "Sim"; e ela mandou pra pré-aprovação *sem CNPJ*. Ele reclamou ("não vou fazer cadastro"). O card segue em Pré-aprovação desde 28/10. Sugestão: tirar o card de lá e criar regra "Sim/Ok não é dado". Regra de coleta eu não aplico sozinha.\n` +
  `2) _SSFIX (Sávio)_, hoje: depois de pré-aprovado disse que é assistência técnica que também vende. Ela respondeu que "qualifica tranquilo". Assistência que também vende celular entra mesmo? Se sim, vale deixar escrito no prompt (hoje só diz "não atende assistência técnica").\n` +
  `3) _Chagascell (Willian)_, 29/10: ele mandou o link da biometria e ela mandou refazer o formulário das 7 etapas; o Nei conferiu à noite que o cadastro estava ok. Erro dela, mas a correção do Nei traz link e telefone do Meet, então não gravei.\n` +
  `4) _Zion Tech_ e _Top Case_: lojista quis cadastrar outro CNPJ e ela respondeu "primeiro finaliza essa, depois você me passa o outro". Funcionou, mas é regra de CNPJ, que mudou em 22/11 (loja nova). Confirmem se essa é a orientação.\n` +
  `5) _MS CELL_, 25/11: o lojista mandou um print e perguntou "esse número da imagem não é de vocês?". Ela respondeu que ia verificar com o time e "enquanto isso, não passe senha nem dado bancário pra esse contato". Não acusou de golpe, mas prometeu retorno. Alguém conferiu o número e respondeu a ele? Tema golpe fica com vocês.

` +
  `⚠️ *OPERACIONAL*\n` +
  `• Ela respondeu duas vezes a mesma frase a dois "Ok" seguidos (SSFIX, hoje). Já tinha aparecido em 22/09.\n` +
  `• Negrito com asterisco duplo ainda sai (KCelular, leitura do cartão CNPJ).\n\n` +
  `✔️ *Sem ação:* "não trabalho com crediário" (Casa das Capas, ALFA CELL, Help Case) já tem exemplo na fila; resposta sobre PayJoy (Damix, Pix Cell) é a frase do próprio prompt.\n\n` +
  `🔒 *13 jogadas boas ficaram de fora automaticamente* por fixar número, link ou telefone: 12% / 2 dias úteis / 6x-9x-12x / 2 minutos (Rota do Smart, FC Assistência, Mega Cell, Eb Presentes, Conserta Smart Viçosa), faixa de R$ 700 a 2.000 (Unicel), links e telefone (Marcelo Celulares, Upgrade Celular, Tech Master, Líder Eletrônicos, Val Cell), golpe (MS CELL) e pendência de cadastro (Tokcell).\n\n` +
  `⏳ *Continuam esperando resposta desde outubro:* biometria negada (doc + selfie é o caminho oficial?), erro "não foi possível carregar os dados do CNPJ", My Tech, prazos do Nei.\n\n` +
  `_Pra reverter: apague na /curadoria ou me chame aqui._`

async function post(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ queueId: QUEUE_ID, apiKey: API_KEY, ...body }),
  })
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}: ${await res.text()}`)
  return res.json()
}

for (const [quem, numero] of [['Aldo', env.ALDO_WHATSAPP], ['Nei', env.NEI_WHATSAPP]]) {
  try {
    const chats = await post('/int/getClientOpenChats', { number: numero }).catch(() => null)
    const chatId = chats?.chats?.[0]?.chatId ?? null
    const r = chatId ? await post('/int/sendMessageToChat', { chatId, text: MSG }) : await post('/int/openChat', { number: numero, message: MSG })
    console.log(`digest enviado pro ${quem} ✓ chat=${chatId ?? r?.chatId ?? '?'} via ${chatId ? 'sendMessageToChat' : 'openChat'}`)
  } catch (err) {
    console.error(`falha ao enviar pro ${quem}:`, err.message)
  }
}
