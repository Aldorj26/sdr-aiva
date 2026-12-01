/**
 * template-utilidade-calc.ts — os textos das rotinas no formato dos templates de UTILIDADE
 * (Aldo 18/11/2026: "tudo que dá pra usar os templates de utilidade, usar — menor custo possível").
 * Parte PURA (`npm run test:utilidade`); o envio e o liga/desliga ficam em lib/template-utilidade.ts.
 *
 * Substituem o coringa 48 ("Olá {{1}}, {{2}}", cobrado como MARKETING) nas rotinas de loja já
 * cadastrada ou em cadastro. Dois corpos fixos, aprovados na Meta como utilidade (IDs do Evo, fila 10):
 *   87 PENDÊNCIA — "Olá {{1}}, aqui é a VictorIA da Track. A loja {{2}} tem uma pendência registrada:
 *                   {{3}} Prazo: {{4}} Dúvidas, responda esta mensagem."
 *   86 ETAPA     — "Olá {{1}}, aqui é a VictorIA da Track. A loja {{2}} teve uma etapa concluída:
 *                   {{3}} Situação: {{4}} Dúvidas, responda esta mensagem."
 *
 * ⚠️ REGRAS DOS TEXTOS (pra não perder a categoria de utilidade):
 *  - {{3}} é FATO do cadastro/da conta, sem adjetivo e sem emoji; {{4}} é prazo/situação + a ação.
 *  - Nada de argumento de venda, prêmio, comissão ou promoção — isso é marketing e arrisca a Meta
 *    reclassificar o template (aí os três ficam caros, inclusive a régua de alerta).
 *  - Uma linha por campo: a Meta recusa \n, tab e 4+ espaços em variável.
 *
 * ⚠️ DECISÃO DO ALDO (18/11/2026, depois do alerta de risco): "não quero que saia mais nada pelo coringa 48".
 * Por isso também passam por aqui a retomada de interessado (prospect — a "pendência" é o cadastro/conversa
 * em aberto), a campanha de boas-vindas (fala de prêmio em R$ — é a única exceção à regra de não levar
 * promoção) e os envios de texto livre do painel. O risco assumido é a Meta reclassificar o template por
 * conteúdo de venda; se acontecer, o custo sobe nos três de uma vez. Quem volta atrás é o Aldo.
 */

export type Pendencia = { tipo: 'pendencia'; pendencia: string; prazo: string }
export type Etapa = { tipo: 'etapa'; etapa: string; situacao: string }
export type MsgUtilidade = Pendencia | Etapa

const pend = (pendencia: string, prazo: string): Pendencia => ({ tipo: 'pendencia', pendencia, prazo })
const etapa = (e: string, situacao: string): Etapa => ({ tipo: 'etapa', etapa: e, situacao })

/** A Meta recusa variável com quebra de linha, tab ou 4+ espaços seguidos. */
export function limpar(v: string, max = 900): string {
  const t = (v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim()
  return t.length > max ? t.slice(0, max).trim() : t
}

/** Nome da loja pro {{2}}: `nome_varejo` do cadastro, senão o nome do lead (que é o da loja). */
export function lojaDe(nomeLead: string | null | undefined, observacoes: string | null | undefined): string {
  const varejo = (observacoes ?? '').match(/nome_varejo=([^|\]]+)/)?.[1]?.trim()
  return [varejo, nomeLead].map((n) => limpar(n ?? '', 60)).find((n) => n && !nomeGenerico(n)) || LOJA_SEM_NOME
}

/**
 * Nome que NÃO é nome de loja: a base do disparo tem ~24 mil leads chamados "Loja" (lista sem o nome do
 * varejo) e o modelo saía "A loja Loja tem uma pendência…" — 175 mensagens pra 138 leads entre 17/11 e
 * 01/12/2026 (caso Top Case Acessórios, aviso de biometria aprovada "Olá lojista… A loja Loja").
 */
export const nomeGenerico = (n: string | null | undefined) => /^(?:a\s+)?(?:loja|lojista|cliente|varejo)(?:\s+\d+)?$/i.test(limpar(n ?? ''))
/** {{2}} quando não se sabe o nome: "A loja deste número tem uma pendência registrada". */
export const LOJA_SEM_NOME = 'deste número'

/**
 * {{2}} com o CNPJ junto, pro lead que tem MAIS DE UM CNPJ (Top Case, 01/12/2026): um CNPJ teve a
 * biometria aprovada (aviso "etapa concluída") e o outro seguia pendente (3 lembretes), tudo como
 * "a loja Top Case" — o lojista leu como cobrança de algo já feito. Com o CNPJ ele sabe de qual
 * cadastro é. Cabe nos 60 caracteres do {{2}}: o nome é cortado, o CNPJ nunca.
 */
export function lojaComCnpj(loja: string, cnpj: string | null | undefined): string {
  const d = String(cnpj ?? '').replace(/\D/g, '')
  if (d.length !== 14) return limpar(loja, 60) || LOJA_SEM_NOME
  const sufixo = ` (CNPJ ${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)})`
  return `${limpar(loja, 60 - sufixo.length) || LOJA_SEM_NOME}${sufixo}`
}

/** Variáveis na ordem do template e o texto como o lojista lê (pra gravar em sdr_mensagens). */
export function montar(nome: string, loja: string, m: MsgUtilidade): { vars: string[]; texto: string } {
  const n = limpar(nome, 40) || 'lojista'
  const l = limpar(loja, 60) || LOJA_SEM_NOME
  if (m.tipo === 'pendencia') {
    const a = limpar(m.pendencia), b = limpar(m.prazo)
    return { vars: [n, l, a, b], texto: `Olá ${n}, aqui é a VictorIA da Track.\n\nA loja ${l} tem uma pendência registrada: ${a}\n\nPrazo: ${b}\n\nDúvidas, responda esta mensagem.` }
  }
  const a = limpar(m.etapa), b = limpar(m.situacao)
  return { vars: [n, l, a, b], texto: `Olá ${n}, aqui é a VictorIA da Track.\n\nA loja ${l} teve uma etapa concluída: ${a}\n\nSituação: ${b}\n\nDúvidas, responda esta mensagem.` }
}

// ─── cobrança do formulário do varejo (4 toques: D+1, D+3, D+7, D+14) ────────────────────
export const FORMULARIO: Pendencia[] = [
  pend('falta preencher o formulário do varejo da AIVA. O cadastro já foi aprovado e é esse formulário que libera a plataforma.', 'assim que puder. Conseguiu abrir o link que a AIVA te enviou? Se precisar, eu te mando de novo.'),
  pend('o formulário do varejo da AIVA ainda não foi preenchido.', 'assim que puder. Travou em algum campo ou ficou alguma dúvida? Me conta que eu te ajudo a concluir.'),
  pend('o formulário do varejo da AIVA segue pendente. Sem ele a loja não é liberada.', 'assim que puder. Quer que eu reenvie o link? Se travou em alguma tela, me manda um print.'),
  pend('último lembrete do formulário do varejo da AIVA. O cadastro fica em aberto até ele ser preenchido.', 'sem data definida. Se ainda tiver interesse, me responde que eu te ajudo a concluir.'),
]

// ─── cadastro recebido com dado faltando ─────────────────────────────────────────────────
/** `pedido` = o que falta, já no formato "o seu melhor e-mail", "o CNPJ da loja"… */
export const cadastroIncompleto = (pedido: string): Pendencia =>
  pend(`falta informar ${pedido} pra concluir o cadastro na AIVA. A loja já passou na análise.`, 'assim que puder. É só me responder por aqui com essa informação.')

// ─── biometria (reconhecimento facial) ───────────────────────────────────────────────────
export function biometria(toque: number, url: string, negada = false): Pendencia {
  const u = url.trim()
  if (negada) {
    const onde = `assim que puder. Refaça em lugar bem iluminado, sem boné nem óculos e com o documento original em mãos: ${u}`
    return toque <= 1
      ? pend('o reconhecimento facial não foi aprovado pela AIVA e precisa ser refeito. Isso acontece quando a foto do documento ou do rosto não fica legível.', onde)
      : pend('o reconhecimento facial segue reprovado e precisa ser refeito pra loja ser liberada.', onde)
  }
  if (toque <= 1) return pend('falta o reconhecimento facial, último passo do cadastro na AIVA.', `assim que puder. É pelo celular, só apontar a câmera pro rosto: ${u}`)
  if (toque === 2) return pend('o reconhecimento facial do cadastro na AIVA ainda não foi feito.', `assim que puder. Leva menos de 2 minutos pelo celular: ${u}`)
  return pend('último lembrete do reconhecimento facial. Sem ele a loja não é liberada pela AIVA.', `sem data definida. O link é este: ${u}`)
}

// ─── acesso liberado e nunca usado ───────────────────────────────────────────────────────
export function acessoPendente(toque: number): Pendencia {
  return toque <= 1
    ? pend('o acesso da loja na AIVA ainda não foi usado.', 'assim que puder. O login e a senha vêm pelo WhatsApp do número +55 21 4020-2024 e o acesso é em https://vendas.flexfone.com.br/login. Se não achou a mensagem, me responde aqui.')
    : pend('o acesso da loja na AIVA segue sem uso.', 'assim que puder. Se a senha não chegou ou ficou em outro número, me avisa aqui que eu te ajudo.')
}

// ─── treinamento ─────────────────────────────────────────────────────────────────────────
/** `proximas` = rótulos das próximas turmas ("quinta 17/09, 9h30"), até 2. */
export function treinamentoGenerico(proximas: string[]): Pendencia {
  const quando = proximas.length ? `as próximas turmas são ${proximas.join(' e ')}, online` : 'tem turma toda semana, online'
  return pend('falta participar do treinamento da AIVA.', `${quando}. Me avisa que eu te mando o link do dia.`)
}
export const treinamentoLembrete = (rotuloTurma: string, link: string): Pendencia =>
  pend('treinamento da AIVA agendado (online, 1 hora).', `${rotuloTurma}. É só entrar por este link na hora: ${link}`)
export function treinamentoPosTurma(rotuloTurma: string, proxima: string | null): Pendencia {
  return pend(
    `confirmar se você participou do treinamento da AIVA de ${rotuloTurma}.`,
    proxima ? `a próxima turma é ${proxima}. Se não deu pra participar, me avisa que eu te mando o link.` : 'assim que puder. É só me responder por aqui.',
  )
}

// ─── ticket resolvido pela AIVA ──────────────────────────────────────────────────────────
export function ticketResolvido(tipoTicket: string, numero: number | string, linkPainel: string, videoPainel: string): Etapa {
  const tipo = tipoTicket.toLowerCase()
  if (/painel/.test(tipo)) return etapa(`pedido de acesso ao painel financeiro da AIVA resolvido (ticket nº ${numero}).`, `acesso liberado. Use este link com o e-mail que você informou: ${linkPainel} Se aparecer pedido de acesso, confere o e-mail (inclusive spam e promoções). Vídeo de como usar o painel: ${videoPainel}`)
  if (/repasse/.test(tipo)) return etapa(`chamado sobre o seu repasse resolvido pela AIVA (ticket nº ${numero}).`, 'resolvido. Se ainda ficou alguma dúvida sobre esse valor, me chama aqui.')
  if (/filial/.test(tipo)) return etapa(`cadastro da sua filial concluído pela AIVA (ticket nº ${numero}).`, 'concluído. Qualquer dúvida pra começar a operar nela, me chama aqui.')
  return etapa(`chamado na AIVA resolvido (ticket nº ${numero}).`, 'resolvido. Se ainda precisar de algo, me chama aqui.')
}

// ─── avisos de mudança de etapa (uma vez por loja) ───────────────────────────────────────
export const AVISO_ETAPA_UTIL: Record<number, Etapa> = {
  97: etapa('biometria aprovada pela AIVA.', 'do seu lado está tudo certo. Agora a AIVA cria a sua loja no sistema; depois eu te mando o material do treinamento, e o acesso chega pelo WhatsApp do número +55 21 4020-2024. Não precisa fazer mais nada por enquanto.'),
  99: etapa('primeiro acesso à plataforma da AIVA realizado.', 'loja pronta pra consultar. A consulta de CPF sai em uns 2 minutos e pode ser feita pra qualquer cliente que pedir preço. Qualquer dúvida no sistema, me chama aqui.'),
  71: etapa('acesso à AIVA liberado.', 'o login e a senha vêm pelo WhatsApp do número +55 21 4020-2024 e o acesso é em https://vendas.flexfone.com.br/login. Se não chegou ou travou em algum passo, me chama aqui.'),
}
export const PRE_APROVADA_UTIL: Etapa = etapa('pré-aprovação da loja na AIVA.', 'você não precisa fazer nada agora. O link do cadastro da AIVA chega aqui por mensagem, e é nele que você preenche os dados da loja.')

// ─── biometria aprovada em lead com MAIS DE UM CNPJ (Aldo 01/12/2026, caso Top Case) ─────
// O aviso da etapa 97 dizia "do seu lado está tudo certo" com um CNPJ aprovado e o outro pendente,
// e quando o último era aprovado não saía nada (regra de um aviso por loja). Três textos aprovados:
//   1) um aprovado e outro(s) pendente(s)  2) todos aprovados  3) fechamento, quando o último é aprovado.
// O fechamento só sai pra quem recebeu o texto 1 — marcador [BIO2CNPJ_PENDENTE:cnpj,cnpj] nas observações.
const so14 = (c: unknown) => String(c ?? '').replace(/\D/g, '')
export const fmtCnpj = (c: string) => { const d = so14(c); return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` }

/**
 * Situação da biometria de cada CNPJ do lead no portal. Aprovado = `biometry_status=aprovado` em qualquer
 * etapa; pendente = parado em `stage=biometria` sem aprovação. CNPJ fora do portal ou em outra etapa não
 * entra em nenhuma das duas listas (não dá pra afirmar nada sobre ele).
 */
export function classificarCnpjs(cnpjsLead: string[], onbs: Array<{ cnpj?: string | null; stage?: string | null; biometry_status?: string | null }>): { aprovados: string[]; pendentes: string[] } {
  const aprovados: string[] = [], pendentes: string[] = []
  for (const c of [...new Set(cnpjsLead.map(so14).filter((x) => x.length === 14))]) {
    const meus = onbs.filter((o) => so14(o.cnpj) === c)
    if (meus.some((o) => (o.biometry_status ?? '').toLowerCase() === 'aprovado')) aprovados.push(c)
    else if (meus.some((o) => (o.stage ?? '').toLowerCase() === 'biometria')) pendentes.push(c)
  }
  return { aprovados, pendentes }
}

/**
 * Aviso da etapa 97 pro lead com mais de um CNPJ. `null` = não dá pra afirmar qual foi aprovado
 * (quem chama cai no texto de sempre). `pendentes` devolvido = gravar o marcador do fechamento.
 */
export function biometriaAprovadaVarios(loja: string, aprovados: string[], pendentes: string[]): { loja: string; util: Etapa; pendentes: string[] } | null {
  if (!aprovados.length) return null
  if (pendentes.length) {
    const lista = pendentes.map(fmtCnpj)
    const falta = lista.length === 1
      ? `O CNPJ ${lista[0]} ainda tem o reconhecimento facial pendente, e o link dele segue em outra mensagem.`
      : `Os CNPJs ${lista.slice(0, -1).join(', ')} e ${lista[lista.length - 1]} ainda têm o reconhecimento facial pendente, e o link de cada um segue em outra mensagem.`
    const quando = aprovados.length + pendentes.length === 2 ? 'os dois' : 'todos'
    return {
      loja: lojaComCnpj(loja, aprovados[0]), pendentes,
      util: etapa('biometria aprovada pela AIVA neste CNPJ.', `este cadastro está certo do seu lado. ${falta} A AIVA cria a loja no sistema depois que ${quando} estiverem aprovados.`),
    }
  }
  if (aprovados.length >= 2) return { loja, pendentes: [], util: etapa(`biometria aprovada pela AIVA nos ${aprovados.length} CNPJs da loja.`, AVISO_ETAPA_UTIL[97].situacao) }
  // um aprovado e os demais em outra etapa (ou fora do portal): só diz de qual CNPJ é
  return { loja: lojaComCnpj(loja, aprovados[0]), pendentes: [], util: AVISO_ETAPA_UTIL[97] }
}

/** Fechamento: o último CNPJ pendente foi aprovado. `total` = quantos CNPJs do lead estão aprovados. */
export function biometriaFechamento(loja: string, cnpj: string, total: number): { loja: string; util: Etapa } {
  return {
    loja: lojaComCnpj(loja, cnpj),
    util: etapa('biometria aprovada pela AIVA também neste CNPJ.', `agora os ${total} CNPJs estão aprovados e do seu lado está tudo certo. A AIVA cria a loja no sistema e o acesso chega pelo WhatsApp do número +55 21 4020-2024.`),
  }
}

const RE_PARCIAL = /\s*\[BIO2CNPJ_PENDENTE:([^\]]*)\]/g
/** CNPJs que estavam pendentes quando o texto 1 saiu (vazio = lead não espera fechamento). */
export function lerParcial(obs: string | null | undefined): string[] {
  const m = [...(obs ?? '').matchAll(RE_PARCIAL)][0]
  return m ? m[1].split(',').map(so14).filter((c) => c.length === 14) : []
}
/** Grava (ou troca) o marcador; lista vazia = tira o marcador (fechamento enviado). */
export function gravarParcial(obs: string | null | undefined, pendentes: string[]): string {
  const base = (obs ?? '').replace(RE_PARCIAL, '').trim()
  return pendentes.length ? `${base} [BIO2CNPJ_PENDENTE:${pendentes.map(so14).join(',')}]`.trim() : base
}

// ─── avisos internos (Aldo e Nei) ────────────────────────────────────────────────────────
/** Alerta do sistema pro time: o teaser de uma linha vira a "pendência". */
export const LOJA_INTERNA = 'Track (aviso interno)'
export const alertaInterno = (teaser: string): Pendencia => pend(teaser, 'verificar hoje.')

// ─── texto livre (painel, rotinas de rodada manual) ──────────────────────────────────────
const semEmoji = (s: string) => s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '').replace(/ {2,}/g, ' ').trim()
/** Primeira letra maiúscula: os miolos antigos continuavam a frase "Olá Fulano, …". */
const frase = (s: string) => { const t = semEmoji(s); return t ? t[0].toUpperCase() + t.slice(1) : t }

/** Qualquer miolo antigo de uma linha, sem tradução própria: vira o complemento do aviso. */
export const generico = (miolo: string): Pendencia => pend('há um aviso do nosso time sobre a AIVA pra sua loja.', `assim que puder. ${frase(miolo)}`)
/**
 * Tira a saudação do começo do texto digitado ("tudo bem?", "Oi", "Bom dia"): o modelo já abre com
 * "Olá Fulano, aqui é a VictorIA da Track". Os atalhos do painel foram escritos pro coringa antigo
 * ("Olá {nome}, tudo bem? …") e começam assim. Se sobrar vazio, devolve o texto como veio.
 */
export function semSaudacao(texto: string): string {
  const t = (texto ?? '').replace(/^\s*(?:(?:oi+|ol[áa]|bom dia|boa tarde|boa noite|tudo bem|tudo bom|td bem|como vai)\b[\s,!?.;:-]*)+/i, '').trim()
  return t || (texto ?? '').trim()
}

/**
 * Painel → "Enviar info": o operador digitou a resposta. Sai pelo 86 (etapa concluída), não pelo 87: com o
 * 87 o texto dele entrava depois de "Prazo: assim que puder." e a mensagem ficava truncada (MJ Celulares,
 * 18/11/2026: "Prazo: assim que puder. Tudo bem? Gostaria de saber se…"). No 86 ele entra depois de "Situação:".
 */
export const painelInfo = (texto: string): Etapa => etapa('retorno do nosso time sobre o seu atendimento.', frase(semSaudacao(texto)))
/** Painel → "Follow-up agora": miolo curto gerado pela IA, terminando em pergunta. */
export const painelFollowup = (miolo: string): Pendencia => pend('o atendimento da loja com a Track ficou em aberto.', `assim que puder. ${frase(miolo)}`)

// ─── retomada de interessado (prospect; toques 1 e 2, e o 3 com a oferta da turma ao vivo) ──
export function retomada(toque: number, temDados: boolean): Pendencia {
  if (toque >= 3) {
    return temDados
      ? pend('o cadastro da loja na AIVA segue em aberto.', 'antes de encerrar por aqui. A AIVA faz turmas ao vivo segunda, quarta e sexta às 9h30 mostrando a ferramenta numa loja de verdade. Quer o link da próxima, sem compromisso?')
      : pend('a conversa sobre a AIVA pra sua loja segue em aberto.', 'antes de encerrar por aqui. Em vez de eu explicar, dá pra ver a AIVA funcionando ao vivo: tem turma segunda, quarta e sexta às 9h30. Quer o link da próxima, sem compromisso?')
  }
  if (temDados) {
    return toque <= 1
      ? pend('o cadastro da loja na AIVA foi iniciado e parou no meio. Os dados já informados estão guardados.', 'sem data definida. Dá pra retomar de onde paramos, sem começar do zero. Quer seguir?')
      : pend('o cadastro da loja na AIVA segue incompleto. Falta pouco pra concluir.', 'último contato sobre isso. Se ainda fizer sentido, me responde que eu sigo de onde paramos.')
  }
  return toque <= 1
    ? pend('a conversa sobre a AIVA pra sua loja ficou sem conclusão.', 'sem data definida. Se ainda fizer sentido, eu te explico em 2 minutos como funciona e o que precisa pra ativar. Quer que eu siga?')
    : pend('a conversa sobre a AIVA pra sua loja segue em aberto.', 'último contato sobre isso. Se quiser saber como fica pra sua loja, é só me responder. Se não for o momento, não te incomodo mais.')
}

// ─── campanha de boas-vindas (o texto antigo, com o placar, vira a "situação") ───────────
/** `tipo` = boas_vindas | meio_sN | fim_sN. ⚠️ Única rotina que fala de prêmio em R$ (decisão do Aldo). */
export function campanha(tipo: string, textoAntigo: string): Etapa {
  const n = tipo.match(/_s(\d)/)?.[1]
  const rotulo = tipo === 'boas_vindas'
    ? 'entrada da loja na campanha de boas-vindas da AIVA.'
    : tipo.startsWith('meio') ? `placar parcial da semana ${n ?? ''} da campanha de boas-vindas da AIVA.`.replace('  ', ' ')
    : tipo === 'fim_s4' ? 'encerramento da campanha de boas-vindas da AIVA.'
    : `fechamento da semana ${n ?? ''} da campanha de boas-vindas da AIVA.`.replace('  ', ' ')
  return etapa(rotulo, frase(textoAntigo))
}

// ─── disparo inicial (D+0), link de cadastro e treinamento (Aldo 17/11/2026, 2ª ordem) ────
// "Nenhum disparado pelo marketing": os templates 41 (D+0), 34 (link de cadastro), 69 (treinamento) e os da
// régua D+3/D+7/D+14 foram reclassificados pela Meta como MARKETING em ~10/11. Passam a sair pelos de utilidade.

/** D+0: primeiro contato com a loja. Não há nome de pessoa ainda — a saudação é "pessoal". */
export const NOME_D0 = 'pessoal'
// Sai pelo 86 (etapa concluída), não pelo 87: "tem uma pendência registrada" soava estranho pra quem nunca
// falou com a gente (Aldo, 17/11). A etapa descrita é verdadeira — a loja entrou na nossa lista de convite.
// ⛔ Não escrever "pré-aprovada"/"aprovada": isso é etapa real do funil e seria promessa falsa no 1º contato.
export const disparoInicial = (): Etapa => etapa(
  'seleção para o convite da parceria AIVA de financiamento de celulares.',
  'aguardando o retorno da loja. Aprovação do cliente em 2 minutos, recebimento em 2 dias úteis e risco de inadimplência por conta da AIVA. Quer que eu te explique como funciona?',
)

/** Loja aprovada: link do cadastro (CAF). */
export const linkCadastro = (url: string): Etapa => etapa('aprovação da loja pela AIVA.', `falta preencher o cadastro da AIVA neste link: ${url} Assim que finalizar, me avisa por aqui.`)

/** Loja liberada pro treinamento. `turmas` = "quinta 19/11, 9h30 https://meet…" (até 3). */
export function treinamentoLiberado(turmas: string[], materiais: string, semLoja: boolean, formVendedores: string): Etapa {
  const agenda = turmas.length ? `turmas ao vivo de 1 hora (horário de Brasília): ${turmas.join(' | ')}.` : 'turmas ao vivo de 1 hora durante a semana; me responde aqui que eu te passo a data e o link da próxima.'
  const acesso = semLoja
    ? 'O login do sócio chega pelo WhatsApp do número +55 21 4020-2024 assim que a AIVA concluir a criação da loja.'
    : `O login do sócio chega pelo WhatsApp do número +55 21 4020-2024 depois do treinamento. Logins dos vendedores: você cria no site do Flexfone, aba Colaboradores; se não achar a aba, pede em ${formVendedores}`
  return etapa('loja liberada pra etapa de treinamento da AIVA.', `${agenda} Materiais (documentos e vídeos): ${materiais} ${acesso}`)
}

/**
 * Nome de loja a partir da razão social do portal ("TOP CASE ACESSORIOS CELULARES LTDA" → "Top Case
 * Acessorios Celulares"), pro lead que só tem o nome genérico. Vários cadastros: fica o primeiro.
 */
export function nomeLojaDoPortal(razoes: Array<string | null | undefined>): string | null {
  const r = razoes.map((x) => limpar(x ?? '')).find((x) => x && !nomeGenerico(x))
  if (!r) return null
  const semTipo = r.replace(/[\s,.-]+(?:LTDA|EIRELI|ME|EPP|MEI|S\/?A)\.?$/i, '').trim() || r
  const t = semTipo.toLowerCase().replace(/(^|[\s.\-/&])([a-zà-ú])/g, (_, a: string, b: string) => a + b.toUpperCase()).replace(/\b(De|Da|Do|Das|Dos|E)\b/g, (p) => p.toLowerCase())
  return limpar(t, 60) || null
}
