import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  montar, limpar, lojaDe, FORMULARIO, cadastroIncompleto, biometria, acessoPendente, treinamentoGenerico, treinamentoLembrete,
  treinamentoPosTurma, ticketResolvido, AVISO_ETAPA_UTIL, PRE_APROVADA_UTIL, alertaInterno, LOJA_INTERNA, type MsgUtilidade,
  retomada, campanha, generico, painelInfo, painelFollowup, disparoInicial, linkCadastro, treinamentoLiberado, NOME_D0, semSaudacao,
} from './template-utilidade-calc.ts'

const URL = 'https://liveness.exemplo/abc'
const TODAS: Array<[string, MsgUtilidade]> = [
  ...FORMULARIO.map((m, i): [string, MsgUtilidade] => [`formulario ${i + 1}`, m]),
  ['cadastro', cadastroIncompleto('o seu melhor e-mail')],
  ...[1, 2, 3].map((t): [string, MsgUtilidade] => [`biometria ${t}`, biometria(t, URL)]),
  ...[1, 2].map((t): [string, MsgUtilidade] => [`biometria negada ${t}`, biometria(t, URL, true)]),
  ...[1, 2].map((t): [string, MsgUtilidade] => [`acesso ${t}`, acessoPendente(t)]),
  ['treino generico', treinamentoGenerico(['quinta 19/11, 9h30', 'sexta 20/11, 9h30'])],
  ['treino generico sem agenda', treinamentoGenerico([])],
  ['treino lembrete', treinamentoLembrete('quinta 19/11, 9h30', 'https://meet.google.com/vou-gpmy-rtp')],
  ['treino pos', treinamentoPosTurma('quarta 18/11, 9h30', 'sexta 20/11, 9h30')],
  ['treino pos sem proxima', treinamentoPosTurma('quarta 18/11, 9h30', null)],
  ...['Acesso ao Painel Financeiro', 'Problemas com repasse', 'Cadastro de filial', 'Outro'].map((t): [string, MsgUtilidade] => [`ticket ${t}`, ticketResolvido(t, 1040, 'https://painel', 'https://video')]),
  ...[97, 99, 71].map((e): [string, MsgUtilidade] => [`etapa ${e}`, AVISO_ETAPA_UTIL[e]]),
  ['pre-aprovada', PRE_APROVADA_UTIL],
  ...[1, 2, 3].flatMap((tq): Array<[string, MsgUtilidade]> => [[`retomada ${tq} com dados`, retomada(tq, true)], [`retomada ${tq} sem dados`, retomada(tq, false)]]),
  ['painel info', painelInfo('o reenvio da senha já foi pedido pra AIVA 😊')],
  ['painel follow-up', painelFollowup('ainda dá pra continuar de onde paramos. consegue retornar pra finalizarmos?')],
  ['generico', generico('vi que a loja já consultou na AIVA 👏 me conta como foi?')],
]

test('todo campo cabe numa variavel da Meta: uma linha, sem tab, sem 4 espacos, tamanho razoavel', () => {
  for (const [nome, m] of TODAS) {
    const { vars, texto } = montar('Carlos', 'Cell Center', m)
    assert.equal(vars.length, 4, nome)
    for (const v of vars) {
      assert.ok(v.length > 0, `${nome}: campo vazio`)
      assert.ok(!/[\r\n\t]/.test(v) && !/ {4,}/.test(v), `${nome}: campo invalido`)
    }
    assert.ok(texto.length <= 1000, `${nome}: corpo passa de 1000 caracteres (${texto.length})`)
  }
})

test('texto de utilidade nao leva argumento de venda nem emoji (risco de a Meta reclassificar)', () => {
  for (const [nome, m] of TODAS) {
    const campos = m.tipo === 'pendencia' ? [m.pendencia, m.prazo] : [m.etapa, m.situacao]
    for (const c of campos) {
      assert.ok(!/R\$|Black November|comiss|pr[êe]mio|promocional|concorrente|parcelad|credi[áa]rio/i.test(c), `${nome}: argumento de venda`)
      assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(c), `${nome}: emoji`)
    }
  }
})

test('cada rotina cai no template certo: pendencia (87) ou etapa concluida (86)', () => {
  assert.ok(FORMULARIO.every((m) => m.tipo === 'pendencia') && FORMULARIO.length === 4)
  assert.equal(biometria(1, URL).tipo, 'pendencia')
  assert.equal(acessoPendente(1).tipo, 'pendencia')
  assert.equal(treinamentoLembrete('x', 'y').tipo, 'pendencia')
  assert.equal(ticketResolvido('repasse', 1, 'a', 'b').tipo, 'etapa')
  assert.equal(AVISO_ETAPA_UTIL[97].tipo, 'etapa')
  assert.equal(PRE_APROVADA_UTIL.tipo, 'etapa')
})

test('o que nao pode sumir na conversao: link da biometria, link do treino, numero do ticket, login', () => {
  for (const t of [1, 2, 3]) assert.ok(biometria(t, URL).prazo.includes(URL))
  for (const t of [1, 2]) assert.ok(biometria(t, URL, true).prazo.includes(URL))
  assert.ok(treinamentoLembrete('quinta 19/11, 9h30', 'https://meet.google.com/x').prazo.includes('https://meet.google.com/x'))
  assert.ok(treinamentoLembrete('quinta 19/11, 9h30', 'https://meet.google.com/x').prazo.startsWith('quinta 19/11, 9h30'))
  assert.ok(ticketResolvido('Acesso ao Painel Financeiro', 1040, 'https://painel', 'https://video').situacao.includes('https://painel'))
  assert.ok(ticketResolvido('repasse', 1040, 'a', 'b').etapa.includes('ticket nº 1040'))
  assert.ok(acessoPendente(1).prazo.includes('https://vendas.flexfone.com.br/login') && acessoPendente(1).prazo.includes('+55 21 4020-2024'))
  assert.ok(AVISO_ETAPA_UTIL[71].situacao.includes('https://vendas.flexfone.com.br/login'))
  assert.ok(cadastroIncompleto('o CNPJ da loja').pendencia.includes('o CNPJ da loja'))
  assert.ok(treinamentoPosTurma('quarta 18/11, 9h30', 'sexta 20/11, 9h30').prazo.includes('sexta 20/11, 9h30'))
})

test('corpo montado espelha o template aprovado', () => {
  assert.equal(
    montar('Carlos', 'Cell Center', acessoPendente(2)).texto,
    'Olá Carlos, aqui é a VictorIA da Track.\n\nA loja Cell Center tem uma pendência registrada: o acesso da loja na AIVA segue sem uso.\n\nPrazo: assim que puder. Se a senha não chegou ou ficou em outro número, me avisa aqui que eu te ajudo.\n\nDúvidas, responda esta mensagem.',
  )
  assert.equal(
    montar('Carlos', 'Cell Center', AVISO_ETAPA_UTIL[97]).texto.split('\n\n')[1],
    'A loja Cell Center teve uma etapa concluída: biometria aprovada pela AIVA.',
  )
})

test('nome e loja: limpos, com reserva quando faltam', () => {
  assert.equal(lojaDe('Loja do Lead', '[DADOS_COLETADOS:nome_socio=Carlos|nome_varejo=Cell Center|cnpj_matriz=1]'), 'Cell Center')
  assert.equal(lojaDe('Loja do Lead', null), 'Loja do Lead')
  assert.equal(lojaDe(null, null), 'deste número')
  assert.equal(lojaDe('x'.repeat(80), null).length, 60)
  assert.equal(limpar('  a\n b\t  c  '), 'a b c')
  assert.deepEqual(montar('', '', acessoPendente(1)).vars.slice(0, 2), ['lojista', 'deste número'])
})

test('aviso interno: o teaser de uma linha vira a pendencia', () => {
  const m = montar('Aldo', LOJA_INTERNA, alertaInterno('⚠️ entrega AIVA baixa (saíram 120 de 500): 22% — disparo SEGUE; se for apagão, /pausar'))
  assert.equal(m.vars[1], 'Track (aviso interno)')
  assert.ok(m.vars[2].includes('/pausar'))
  assert.equal(m.vars[3], 'verificar hoje.')
})

// 18/11/2026 — Aldo: "não quero que saia mais nada pelo coringa 48".
test('retomada de interessado: 6 variantes, todas pendencia, com a pergunta no fim', () => {
  const todas = [1, 2, 3].flatMap((tq) => [retomada(tq, true), retomada(tq, false)])
  assert.equal(new Set(todas.map((m) => m.pendencia + m.prazo)).size, 6)
  assert.ok(todas.every((m) => m.tipo === 'pendencia'))
  assert.match(retomada(1, true).prazo, /de onde paramos/)
  assert.match(retomada(2, false).prazo, /não te incomodo mais/)
  assert.match(retomada(3, true).prazo, /turmas ao vivo/)
})

test('texto livre: tira emoji, comeca com maiuscula e preserva o conteudo', () => {
  assert.equal(painelInfo('o reenvio da senha já foi pedido 😊').situacao, 'O reenvio da senha já foi pedido')
  assert.equal(painelInfo('x').tipo, 'etapa')
  // caso real (MJ Celulares, 18/11): o atalho começa com "tudo bem?" e o modelo já tem a saudação
  assert.equal(
    montar('Mauricio', 'MJ celulares e acessórios', painelInfo('tudo bem?\n\nGostaria de saber se você ainda tem interesse de seguir com o cadastramento da Aiva?')).texto,
    'Olá Mauricio, aqui é a VictorIA da Track.\n\nA loja MJ celulares e acessórios teve uma etapa concluída: retorno do nosso time sobre o seu atendimento.\n\nSituação: Gostaria de saber se você ainda tem interesse de seguir com o cadastramento da Aiva?\n\nDúvidas, responda esta mensagem.',
  )
  assert.equal(semSaudacao('Oi, bom dia! Tudo bem? Segue o link'), 'Segue o link')
  assert.equal(semSaudacao('Tudo certo com o cadastro'), 'Tudo certo com o cadastro') // frase de verdade, não saudação
  assert.equal(semSaudacao('tudo bem?'), 'tudo bem?') // só saudação: não deixa a mensagem vazia
  assert.equal(semSaudacao('Olavo pediu o link'), 'Olavo pediu o link') // não corta palavra que só começa parecido
  assert.equal(painelFollowup('consegue retornar pra finalizarmos?').prazo, 'assim que puder. Consegue retornar pra finalizarmos?')
  assert.equal(generico('vi que a loja já consultou 👏 me conta como foi?').prazo, 'assim que puder. Vi que a loja já consultou me conta como foi?')
})

test('campanha de boas-vindas: sai pelo 86, com o rotulo do momento e o placar antigo como situacao', () => {
  // unica rotina que leva premio em R$ num template de utilidade — decisao do Aldo, risco avisado
  assert.equal(campanha('boas_vindas', 'sua loja entrou na campanha 🎁 vale R$ 80').etapa, 'entrada da loja na campanha de boas-vindas da AIVA.')
  assert.equal(campanha('meio_s2', 'x').etapa, 'placar parcial da semana 2 da campanha de boas-vindas da AIVA.')
  assert.equal(campanha('fim_s1', 'x').etapa, 'fechamento da semana 1 da campanha de boas-vindas da AIVA.')
  assert.equal(campanha('fim_s4', 'x').etapa, 'encerramento da campanha de boas-vindas da AIVA.')
  const m = campanha('meio_s1', 'passando o placar 📊 Semana 1: 6 de 30 consultas. Faltam 24 pra ganhar mais R$ 80.')
  assert.equal(m.tipo, 'etapa')
  assert.equal(m.situacao, 'Passando o placar Semana 1: 6 de 30 consultas. Faltam 24 pra ganhar mais R$ 80.')
  assert.equal(montar('Carlos', 'Cell Center', m).vars.length, 4)
})

// 17/11/2026 (2ª ordem do Aldo): D+0, link de cadastro e treinamento também saem por utilidade.
test('disparo inicial (D+0): etapa concluida (86), sem nome de pessoa, sem prometer aprovacao', () => {
  const m = disparoInicial()
  assert.equal(m.tipo, 'etapa')
  assert.match(m.situacao, /Quer que eu te explique como funciona\?$/)
  assert.ok(!/aprovad[ao]\b/i.test(m.etapa), 'nao pode dizer que a loja foi aprovada no 1o contato')
  const { vars, texto } = montar(NOME_D0, 'Cell Center', m)
  assert.equal(vars[0], 'pessoal')
  assert.ok(texto.startsWith('Olá pessoal, aqui é a VictorIA da Track.\n\nA loja Cell Center teve uma etapa concluída: seleção para o convite da parceria AIVA'))
  assert.ok(texto.endsWith('Quer que eu te explique como funciona?\n\nDúvidas, responda esta mensagem.'))
  assert.ok(texto.length <= 1000)
})

test('link de cadastro: etapa concluida, com o link dentro', () => {
  const m = linkCadastro('https://retail-onboarding-hub.vercel.app/')
  assert.equal(m.tipo, 'etapa')
  assert.equal(m.etapa, 'aprovação da loja pela AIVA.')
  assert.ok(m.situacao.includes('https://retail-onboarding-hub.vercel.app/'))
})

test('treinamento liberado: turmas, materiais e acesso cabem num corpo so', () => {
  const turmas = ['quarta 18/11, 9h30 https://meet.google.com/vou-gpmy-rtp', 'sexta 20/11, 9h30 https://meet.google.com/vou-gpmy-rtp', 'segunda 23/11, 9h30 https://meet.google.com/vou-gpmy-rtp']
  const DRIVE = 'https://drive.google.com/drive/folders/1t0WpRYg7b5TIb7Hbbkjg9oyMI1bGXe-w', FORM = 'https://forms.gle/izjwzRDXzYWDvtEt6'
  const com = treinamentoLiberado(turmas, DRIVE, false, FORM)
  assert.equal(com.tipo, 'etapa')
  for (const x of [...turmas, DRIVE, FORM, '+55 21 4020-2024']) assert.ok(com.situacao.includes(x), x)
  const corpo = montar('Carlos Eduardo', 'Cell Center Assistência e Acessórios', com).texto
  assert.ok(corpo.length <= 1000, `corpo com ${corpo.length} caracteres`)
  // loja ainda nao criada pela AIVA: sem formulario de vendedores
  const sem = treinamentoLiberado(turmas, DRIVE, true, FORM)
  assert.ok(!sem.situacao.includes(FORM) && sem.situacao.includes('assim que a AIVA concluir a criação da loja'))
  // sem agenda: nao inventa data
  assert.match(treinamentoLiberado([], DRIVE, false, FORM).situacao, /me responde aqui que eu te passo a data e o link/)
})

test('lead com mais de um CNPJ: o {{2}} leva o CNPJ e cabe em 60 caracteres (Top Case, 01/12/2026)', async () => {
  const { lojaComCnpj } = await import('./template-utilidade-calc.ts')
  assert.equal(lojaComCnpj('Top Case', '45734137000108'), 'Top Case (CNPJ 45.734.137/0001-08)')
  const longo = lojaComCnpj('Assistência Técnica e Comércio de Celulares do Centro Ltda', '45.734.137/0001-08')
  assert.ok(longo.length <= 60 && longo.endsWith('(CNPJ 45.734.137/0001-08)'))
  assert.equal(montar('Robson', longo, biometria(3, URL)).vars[1], longo, 'montar não pode cortar o CNPJ')
  assert.equal(lojaComCnpj('Top Case', '123'), 'Top Case', 'CNPJ inválido não entra')
})

test('biometria aprovada em lead com mais de um CNPJ: três textos (Aldo 01/12/2026)', async () => {
  const { classificarCnpjs, biometriaAprovadaVarios, biometriaFechamento, lerParcial, gravarParcial } = await import('./template-utilidade-calc.ts')
  const A = '39748060000122', B = '45734137000108'
  const portal = [
    { cnpj: '39.748.060/0001-22', stage: 'biometria', biometry_status: 'aprovado' },
    { cnpj: '45.734.137/0001-08', stage: 'biometria', biometry_status: 'pendente' },
    { cnpj: '11.111.111/0001-11', stage: 'formulario', biometry_status: null },
  ]
  // classificação: aprovado, pendente, e o que está em outra etapa ou fora do portal não entra
  assert.deepEqual(classificarCnpjs([A, B, '11111111000111', '22222222000122'], portal), { aprovados: [A], pendentes: [B] })

  // texto 1: um aprovado, outro pendente — diz os dois CNPJs e NÃO diz "tudo certo" pro lead inteiro
  const t1 = biometriaAprovadaVarios('Top Case', [A], [B])!
  const m1 = montar('Robson', t1.loja, t1.util)
  assert.match(m1.texto, /A loja Top Case \(CNPJ 39\.748\.060\/0001-22\) teve uma etapa concluída: biometria aprovada pela AIVA neste CNPJ\./)
  assert.match(m1.texto, /O CNPJ 45\.734\.137\/0001-08 ainda tem o reconhecimento facial pendente/)
  assert.match(m1.texto, /depois que os dois estiverem aprovados/)
  assert.doesNotMatch(m1.texto, /Não precisa fazer mais nada/)
  assert.deepEqual(t1.pendentes, [B])
  // dois pendentes: plural e "todos"
  assert.match(biometriaAprovadaVarios('X', [A], [B, '11111111000111'])!.util.situacao, /Os CNPJs 45\.734\.137\/0001-08 e 11\.111\.111\/0001-11 ainda têm.*depois que todos estiverem/)

  // texto 2: todos aprovados — sem CNPJ no nome, situação de sempre
  const t2 = biometriaAprovadaVarios('Top Case', [A, B], [])!
  assert.equal(t2.loja, 'Top Case')
  assert.equal(t2.util.etapa, 'biometria aprovada pela AIVA nos 2 CNPJs da loja.')
  assert.equal(t2.util.situacao, AVISO_ETAPA_UTIL[97].situacao)
  assert.deepEqual(t2.pendentes, [])

  // um aprovado e o outro em outra etapa: texto de sempre, só com o CNPJ no nome; nenhum aprovado: null
  assert.equal(biometriaAprovadaVarios('Top Case', [A], [])!.util, AVISO_ETAPA_UTIL[97])
  assert.equal(biometriaAprovadaVarios('Top Case', [], [B]), null)

  // texto 3: fechamento
  const t3 = biometriaFechamento('Top Case', B, 2)
  const m3 = montar('Robson', t3.loja, t3.util)
  assert.match(m3.texto, /A loja Top Case \(CNPJ 45\.734\.137\/0001-08\) teve uma etapa concluída: biometria aprovada pela AIVA também neste CNPJ\./)
  assert.match(m3.texto, /agora os 2 CNPJs estão aprovados/)
  for (const m of [m1, m3]) for (const v of m.vars) assert.ok(!/[\n\t]/.test(v) && v.length <= 900)

  // marcador do fechamento: grava, lê, troca e tira sem mexer no resto das observações
  const obs = gravarParcial('[INBOUND] [CAF_OK:x]', [B])
  assert.equal(obs, '[INBOUND] [CAF_OK:x] [BIO2CNPJ_PENDENTE:45734137000108]')
  assert.deepEqual(lerParcial(obs), [B])
  assert.deepEqual(lerParcial('[INBOUND]'), [])
  assert.equal(gravarParcial(obs, []), '[INBOUND] [CAF_OK:x]')
})

test('nome genérico de lead ("Loja", "Lojista") não vira nome de loja no {{2}} (01/12/2026)', async () => {
  const { nomeGenerico, LOJA_SEM_NOME } = await import('./template-utilidade-calc.ts')
  for (const n of ['Loja', 'loja', ' LOJA ', 'Lojista', 'loja 2', 'A loja']) assert.ok(nomeGenerico(n), n)
  for (const n of ['Loja Android Cell', 'Top Case', 'Lojão do Celular', 'MD']) assert.ok(!nomeGenerico(n), n)
  assert.equal(lojaDe('Loja', null), LOJA_SEM_NOME)
  assert.equal(lojaDe('Loja', '[DADOS_COLETADOS:nome_varejo=Infinty Tech|x=1]'), 'Infinty Tech')
  assert.equal(lojaDe('Top Case', '[DADOS_COLETADOS:nome_varejo=loja 2]'), 'Top Case', 'nome_varejo genérico cai pro nome do lead')
  assert.match(montar('', lojaDe('Loja', null), biometria(1, URL)).texto, /A loja deste número tem uma pendência registrada/)
})

test('nome da loja a partir da razão social do portal', async () => {
  const { nomeLojaDoPortal } = await import('./template-utilidade-calc.ts')
  assert.equal(nomeLojaDoPortal(['TOP CASE ACESSORIOS CELULARES LTDA']), 'Top Case Acessorios Celulares')
  assert.equal(nomeLojaDoPortal([null, 'R. J COMERCIO DE ACESSORIOS CELULARES LTDA']), 'R. J Comercio de Acessorios Celulares')
  assert.equal(nomeLojaDoPortal([null, '']), null)
})
