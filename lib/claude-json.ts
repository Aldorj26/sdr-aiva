/**
 * lib/claude-json.ts — parse tolerante da resposta JSON da VictorIA.
 *
 * POR QUE EXISTE: a VictorIA responde em JSON (`{"mensagem": "...", ...}`) e a
 * mensagem pro lojista quase sempre tem parágrafo. Quando o modelo escreve uma
 * quebra de linha **crua** dentro da string, em vez de `\n` escapado, o
 * `JSON.parse` estoura com *"Bad control character in string literal in JSON"* —
 * e o turno inteiro é perdido: o lojista recebe "estou com um volume alto de
 * atendimentos" (mentira: o problema é formatação), o Nei e o Aldo levam um
 * alerta 🚨, e o webhook entra em retry.
 *
 * Não é caso raro. Em 22/09/2026 eram **43 dos 166** erros registrados da
 * VictorIA — a causa número 1, acontecendo todo dia útil (4 a 6 por dia).
 * O caso que motivou a correção: MY CASE (5592982741062), 22/09 15:44 — a loja
 * respondeu com uma saudação automática cheia de quebras de linha e a resposta
 * da VictorIA veio com newline cru na posição 81.
 *
 * O CONSERTO É SEGURO porque só mexe no que já é inválido: caractere de controle
 * (< 0x20) **dentro de uma string literal** não tem nenhum significado válido em
 * JSON — a especificação exige que ele venha escapado. Então trocar o byte cru
 * pelo escape correto não muda nenhum JSON que já fosse válido: a primeira
 * tentativa é sempre o `JSON.parse` puro, e isto aqui só roda quando ele falha.
 *
 * ⚠️ NÃO tenta consertar outros defeitos (vírgula sobrando, aspas não fechadas,
 * JSON truncado por limite de tokens). Esses são erro de conteúdo, não de
 * transporte, e mascarar isso esconderia um problema real do prompt.
 */

/**
 * Escapa caracteres de controle CRUS que estejam dentro de string literal.
 * Fora de string eles são irrelevantes (espaço em branco entre tokens).
 */
export function escaparControlesEmStrings(bruto: string): string {
  let saida = ''
  let dentroDeString = false
  let escapando = false

  for (const ch of bruto) {
    if (escapando) { saida += ch; escapando = false; continue }
    if (ch === '\\') { saida += ch; escapando = dentroDeString; continue }
    if (ch === '"') { dentroDeString = !dentroDeString; saida += ch; continue }
    const code = ch.codePointAt(0) ?? 0
    if (dentroDeString && code < 0x20) {
      saida += ch === '\n' ? '\\n'
        : ch === '\r' ? '\\r'
        : ch === '\t' ? '\\t'
        : ch === '\b' ? '\\b'
        : ch === '\f' ? '\\f'
        : `\\u${code.toString(16).padStart(4, '0')}`
      continue
    }
    saida += ch
  }
  return saida
}

export type ResultadoParse<T> = { valor: T; consertado: boolean }

/**
 * `JSON.parse` com uma segunda chance: se falhar, escapa os controles crus e
 * tenta de novo. Se ainda falhar, relança o erro ORIGINAL — o diagnóstico tem
 * que apontar pro defeito de verdade, não pro texto já mexido.
 */
export function parseRespostaJson<T>(bruto: string): ResultadoParse<T> {
  try {
    return { valor: JSON.parse(bruto) as T, consertado: false }
  } catch (erroOriginal) {
    const consertado = escaparControlesEmStrings(bruto)
    if (consertado !== bruto) {
      try {
        return { valor: JSON.parse(consertado) as T, consertado: true }
      } catch {
        // o escape não resolveu: o defeito é outro (truncado, aspas abertas…)
      }
    }
    throw erroOriginal
  }
}

/**
 * Recorta o objeto JSON da resposta do modelo (do primeiro "{" ao último "}").
 * Devolve null quando não há objeto — é o caso do texto puro (03/12/2026).
 */
export function extrairObjetoJson(texto: string): string | null {
  return texto.match(/\{[\s\S]*\}/)?.[0] ?? null
}

/**
 * Turnos pra pedir ao modelo, NA MESMA HORA, que reenvie no formato a resposta que
 * ele escreveu em texto puro. Desde 30/11/2026 (Sonnet 4.6, sem prefill) isso
 * acontecia ~10x/dia: a resposta estava pronta e boa, mas sem JSON o turno caía e o
 * lojista recebia "volume alto de atendimentos" (35 erros em 20 lojas até 03/12).
 * Termina em turno `user` porque o 4.6 recusa conversa terminada em `assistant`.
 * Resposta vazia → sem turnos (a API recusa conteúdo vazio; quem chama trata como erro).
 */
export function turnosDeCorrecao(textoPuro: string): { role: 'assistant' | 'user'; content: string }[] {
  if (!textoPuro.trim()) return []
  return [
    { role: 'assistant', content: textoPuro },
    {
      role: 'user',
      content:
        '[INSTRUÇÃO DO SISTEMA — FORMATO] A sua resposta acima veio em texto puro e por isso NÃO foi enviada ao lojista. Reenvie AGORA a mesma resposta como o objeto JSON descrito no system: o texto acima vai no campo "mensagem" e os demais campos são preenchidos conforme as regras. O primeiro caractere é "{" e o último é "}". Nada antes, nada depois.',
    },
  ]
}
