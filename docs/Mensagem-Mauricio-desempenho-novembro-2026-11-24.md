# Mensagem para o Maurício (AIVA) — números de desempenho de novembro (24/11/2026)

> Substitui `docs/Mensagem-Mauricio-login-portal-2026-11-13.md` (aquela pedia religar o login; o Maurício confirmou
> em 15/11 que o bloqueio é definitivo). Base: sonda de 24/11 na API pública (`/api/public/partner/onboardings`,
> 500 registros): só campos de cadastro, nenhum número de desempenho; não há endpoint de desempenho.
> Última coleta boa: 27/10, dados de 26/10, 371 lojas. Ainda não enviada — o Aldo decide e envia.

---

Maurício, tudo bem?

Entendido que o login do portal não volta e que daqui pra frente é só a API de parceiros. Do nosso lado já
adaptamos o que dava: o acompanhamento de cadastro, biometria, treinamento e primeiro acesso está rodando pela
API, sem depender do login.

O que ficou sem fonte foram os **números de desempenho das lojas**. A última foto que temos é de 26/10. Desde
então estamos sem consultas, aprovados, vendas e valor vendido por loja, e com isso pararam aqui:

- o nosso painel de desempenho (parou em outubro, e outubro ficou incompleto, sem os dias 27 a 31);
- as dicas semanais de desempenho que a gente mandava pras lojas;
- o aviso de loja perto do limite de originação.

Queria te pedir duas coisas:

**1. Uma planilha agora, pra fechar outubro e novembro.**
Uma exportação das lojas da Track com os números de outubro (mês fechado) e de novembro (até a data), uma linha
por loja e por mês. As colunas que a gente usava:

- CNPJ e retailer_id (RID)
- nome do varejo e status (ativo/inativo)
- consultas, aprovados, vendas e valor vendido
- inadimplência AIVA e inadimplência Odres
- % de foto fora da loja

Pode ser Excel ou CSV, do jeito que sair mais fácil aí. Com isso eu atualizo o painel no mesmo dia.

**2. Esses mesmos números na API de parceiros.**
Um endpoint (ou campos a mais no de onboardings) com o desempenho por loja e por mês, filtrado pelo nosso
parceiro, com a mesma `x-api-key`. É o que a tela de Performance do portal mostrava. Com isso a coleta diária
volta sozinha e eu paro de te pedir planilha.

Se der pra incluir junto a agenda das próximas turmas de treinamento (data, horário e link), ajuda também: hoje a
assistente informa a regra fixa de segunda, quarta e sexta às 9h30, porque a API só traz a turma que cada loja já fez.

Se a 2 for demorar, me diz um prazo e a gente combina a planilha uma vez por semana até lá.

Abraço,
Aldo
