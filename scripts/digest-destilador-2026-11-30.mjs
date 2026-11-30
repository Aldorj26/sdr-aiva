/** Digest de auditoria da rodada 9 do destilador (30/11, agendada) — Aldo + Nei. Nada vai pra lojista. */
import { readFileSync, statSync } from 'node:fs'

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
  `🧠 *VictorIA: rodada de aprendizado (30/11)*\n` +
  `Janela curta, de 27/11 à tarde até hoje. O Nei mandou 6 mensagens manuais, todas de template (sem texto pra aprender). 16 leads avançaram de etapa e 5 respostas dela foram candidatas a exemplo. Nenhuma mensagem foi disparada pra lojista.\n\n` +
  `✅ *Nada gravado na curadoria e o prompt não mudou.* Motivo de cada candidata:\n` +
  `• _Notecell_ e _Biotech_: o lead avançou pelo fluxo (link enviado pelo time, primeiro acesso), não pela resposta dela.\n` +
  `• _SSFIX_: é a mesma resposta que já ficou esperando decisão em 27/11.\n` +
  `• _Isatec_ e _Zion Tech_: a resposta fixa prazo e taxa (2 dias, 12%, 15%), então não entra sozinha.\n\n` +
  `🚨 *PENDENTE DE DECISÃO*\n` +
  `1) *Celular usado entra?* _Notecell (Junior)_, hoje: ele disse "vendemos usados" e ela respondeu "a AIVA funciona pra isso também, sem problema". O prompt não fala de aparelho usado. E na _SSFIX_ (27/11) ela disse que o que qualifica é a venda de "celular novo". As duas respostas não combinam. A Notecell já foi pra pré-aprovação e recebeu o link do cadastro hoje às 10h46. Me digam qual vale que eu deixo escrito.\n` +
  `2) *"Vocês são agiotas?"* _Isatec (Aldair)_: ela respondeu que a AIVA é "fintech regulamentada, correspondente bancário autorizado pelo Banco Central". O prompt diz outra coisa: a AIVA é correspondente de instituições que são autorizadas pelo Banco Central. A resposta funcionou (ele seguiu pro cadastro), mas afirma mais do que a regra. Querem um texto padrão pra essa pergunta?\n` +
  `3) _Zion Tech (Alex)_: perguntou se pode embutir os 12% no preço e ela respondeu "até 15% acima do valor à vista". Bate com a regra do prompt; ficou de fora só por fixar número.\n\n` +
  `⏳ *Continuam esperando resposta:* SSFIX (assistência que também vende entra?), Chagascell, Zion Tech/Top Case (segundo CNPJ), MS CELL (alguém conferiu o número do print?). Desde outubro: biometria negada (doc + selfie é o caminho oficial?), erro "não foi possível carregar os dados do CNPJ", My Tech, prazos do Nei.\n\n` +
  `_Nada a reverter nesta rodada. Próxima: sexta, 04/12._`

async function post(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ queueId: QUEUE_ID, apiKey: API_KEY, ...body }),
  })
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}: ${await res.text()}`)
  return res.json()
}

// Hora da coleta (vira o ISO da linha RODADA: — a próxima janela começa daqui).
console.log('coleta_em', statSync('scripts/out-destilador.json').mtime.toISOString())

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
