# Contesta v1: desenho

Data: 2026-12-24. Desenho geral aprovado; este documento detalha as decisões e aguarda revisão.

## 1. Objetivo

Ajudar uma loja a responder disputas de cartão do tipo "produto não recebido". O sistema reúne as provas, escreve a defesa em inglês, liga cada afirmação a uma prova e recomenda contestar, buscar mais provas ou aceitar a perda. Uma pessoa sempre aprova antes do envio.

**Público:** vendedor brasileiro que vende para os EUA. As telas são em português e a defesa é em inglês.

**Pronto quando:**

1. uma disputa de teste do Stripe percorre o caminho da chegada ao envio da defesa;
2. os 40 casos têm gabarito revisado por uma pessoa e o resultado da medição está no README, inclusive os erros;
3. nenhuma afirmação reprovada pela verificação por código chega ao envio;
4. o projeto roda em outra máquina seguindo só o README.

Não há meta de acerto. O número medido é publicado como sair.

## 2. Fora desta versão

Login, várias lojas, cobrança, Shopify e outras plataformas, outros fornecedores de LLM, outros motivos de disputa, moedas além do dólar, RAG, pagamentos reais, hospedagem, e envio de imagens ou arquivos pelo usuário.

RAG fica de fora porque as regras de um único motivo cabem na instrução do modelo.

## 3. Tecnologia

- Next.js e TypeScript em um só projeto; SQLite com Drizzle; Zod; Vitest; Playwright para gerar o PDF das conversas.
- LLM atrás de uma interface única, com duas formas de conexão. Padrão: `claude-sonnet-5-6`; alternativa: `claude-haiku-5-5`. O modelo local `qwen3:8b` foi medido e descartado por qualidade e lentidão.
- Custo: zero para desenvolver e medir, pelo plano. Quem escolhe a API paga pelo próprio uso.

**Conexão com o modelo**, escolhida no `.env`:

| `LLM_PROVIDER` | Como funciona | Para quem |
|---|---|---|
| `plan` (padrão) | Chama o Claude Code instalado no computador, já com login feito pela própria pessoa | Quem tem um plano do Claude e roda o projeto na própria máquina |
| `api` | Chama a API da Anthropic pelo SDK oficial, com `ANTHROPIC_API_KEY` | Quem não tem plano, ou quer hospedar |

`LLM_MODEL` aceita `sonnet` (padrão) ou `haiku`. As duas formas usam as mesmas instruções, o mesmo formato de resposta e a mesma verificação.

O projeto não oferece login do Claude, não guarda credencial do plano e não usa o plano de uma pessoa para atender outra, porque os termos da Anthropic não permitem. ChatGPT e outros fornecedores ficam fora desta versão.

## 4. Partes do sistema

| Parte | Responsabilidade | Depende de |
|---|---|---|
| `src/core` | Provas, regras de recomendação e verificação | Nada externo |
| `src/llm` | Interface do modelo, provedores e instruções | Provedor escolhido |
| `src/stripe` | Receber a disputa e enviar a defesa | API do Stripe |
| `src/db` | Guardar disputas, provas, afirmações e histórico | SQLite |
| `src/app` | Telas e rotas | As partes acima |
| `evals` | Casos, gabarito e medição | `core` e `llm` |

`core` não importa Next.js, Stripe nem banco. Por isso a medição roda sem tela e sem conta no Stripe.

## 5. Dados

- **Disputa:** id do Stripe, pagamento, pedido, valor, moeda, motivo, prazo, situação, recomendação, número da última análise e cópia do pedido usada nela. A aprovação vale só para a análise mostrada, e o envio usa essa cópia.
- **Pedido:** produto, valor, cliente, endereço de entrega, data da compra, data prometida, reembolso.
- **Prova:** número (E1, E2...), tipo (`pedido`, `rastreio`, `mensagem`, `reembolso`), data, texto e campos estruturados.
- **Afirmação:** texto, provas citadas, trechos citados, resultado da verificação, quem liberou.
- **Histórico:** cada mudança de situação, edição, liberação e envio, com data.

Situações: `recebida` → `analisando` → `pronta` → `aprovada` → `enviada`. Há ainda `aceita` (a loja desistiu), `erro` e `nao_suportada` (outro motivo). `aceita` é só um registro local: esta versão não encerra a disputa no Stripe, porque isso é irreversível.

## 6. Fluxo

1. **Entrada.** O Stripe envia `charge.dispute.created`. O sistema confere a assinatura, ignora repetição pelo id e acha o pedido por `metadata.order_id` do pagamento.
2. **Provas.** O código monta a lista numerada a partir do pedido, dos eventos de rastreio e das mensagens.
3. **Leitura das mensagens (LLM).** Extrai fatos, cada um com o trecho exato: cliente confirma o recebimento, nega o recebimento, desiste da disputa ou pede reembolso.
4. **Recomendação (código).** Aplica a tabela da seção 7.
5. **Redação (LLM).** Só quando a recomendação é contestar. Devolve afirmações com provas e trechos.
6. **Verificação.** Seção 8.
7. **Revisão.** A pessoa edita, adiciona prova, aceita a perda ou aprova.
8. **Envio.** Depois da aprovação, o sistema gera o PDF das conversas, salva a defesa como rascunho no Stripe e faz o envio definitivo.

Uma prova nova é de um destes quatro tipos: envio, evento de rastreio, mensagem ou reembolso. São os dados que as regras da seção 7 enxergam; um texto solto não mudaria a recomendação. Data futura e rastreio repetido são recusados, e uma prova gravada não pode ser removida pela tela. Adicionar uma prova refaz as etapas 2 a 6.

## 7. Regras de recomendação

A primeira linha que se aplica decide:

| # | Situação | Recomendação |
|---|---|---|
| 1 | Reembolso total já feito, ou cliente desistiu da disputa por escrito | Contestar |
| 2 | Cliente confirma o recebimento, mas o rastreio diz extraviado ou devolvido | Buscar mais provas |
| 3 | Cliente confirma o recebimento por escrito | Contestar |
| 4 | Entregue, com CEP igual ao do pedido | Contestar |
| 5 | Entregue, com CEP diferente ou ausente | Buscar mais provas |
| 6 | Extraviado, devolvido ou nunca enviado | Aceitar a perda |
| 7 | Em trânsito, com a data prometida ainda por vencer | Contestar |
| 8 | Qualquer outra | Buscar mais provas |

Se há mais de um envio, vale o mais recente. Se o cliente confirma e depois nega, vale a regra 8, salvo reembolso ou desistência. Quando a recomendação é contestar pela regra 4 e o cliente nega o recebimento, a tela avisa que falta assinatura de entrega.

A recomendação não é uma previsão de vitória, e a tela diz isso.

## 8. Verificação das afirmações

**Por código, sem exceção:**

- toda prova citada existe;
- todo trecho citado aparece no texto da prova, ignorando maiúsculas e espaços repetidos;
- toda data, valor e código de rastreio da afirmação aparece em uma das provas citadas. A única exceção é a data de hoje do caso, aceita só na forma "as of AAAA-MM-DD", que situa uma comparação e não afirma um acontecimento.

Quem falha é bloqueada e não pode ser enviada. A pessoa pode editar o texto e trocar as provas citadas, e a frase passa pela verificação de novo. Uma prova marcada na edição é citada por inteiro.

**Por LLM:** uma chamada separada recebe só a afirmação e as provas citadas, e responde se elas sustentam a frase. Quem falha aqui também é bloqueada, mas a pessoa pode liberá-la com um clique, que fica no histórico.

Limite conhecido: a verificação por código não entende sentido, e a segunda chamada pode errar. Por isso a aprovação humana é obrigatória.

## 9. Segurança

- Mensagens de clientes são dados não confiáveis: entram delimitadas, e a instrução manda não seguir ordens contidas nelas.
- O LLM não tem ferramentas, só devolve dados em formato fixo validado por Zod, e não aciona o envio.
- Só chaves de teste do Stripe são aceitas. O sistema não inicia com chave real e recusa eventos com `livemode: true`.
- A API paga só é usada com `LLM_PROVIDER=api`; ter uma chave no `.env` não basta. No modo `plan`, o Claude Code é chamado sem nenhuma variável `ANTHROPIC_*` ou `CLAUDE_CODE_USE_*`, que passariam na frente da assinatura, para ninguém ser cobrado sem perceber.
- Segredos ficam em `.env`, fora do git. Todos os dados dos casos são fictícios. Nenhum código ou dado de empresas onde o autor trabalhou é usado.
- Sem login, o sistema só atende em `127.0.0.1`.

## 10. Erros

| Falha | O que acontece |
|---|---|
| LLM fora do ar, sem conexão ou resposta inválida | Duas tentativas; depois `erro`, com botão para tentar de novo |
| Provedor desconhecido, ou `api` sem chave | O sistema não inicia e diz o que falta no `.env` |
| Claude Code ausente ou sem login, chave recusada, sem crédito ou limite atingido | `erro`, sem insistir, com a causa na tela |
| Modelo recusa responder ou não cumpre o formato | Conta como resposta inválida; nenhum texto parcial é aproveitado |
| Processo cai durante a análise | A tela da disputa oferece "Recomeçar a análise" |
| Pedido não encontrado, ou falha ao buscá-lo no Stripe | A disputa já está salva e fica em `erro`, com a causa; uma nova análise procura de novo |
| Duas análises ao mesmo tempo | Vale a mais nova; o resultado da antiga é descartado |
| A data prometida passa depois de uma análise baseada nela | Aprovação e envio recusados até analisar de novo |
| O Stripe já tem uma resposta que não é a nossa | Envio recusado, com aviso |
| Falha no envio ao Stripe | Continua `aprovada`, com botão para reenviar |
| Dois envios ao mesmo tempo, em duas abas | O segundo é recusado enquanto o primeiro não termina |
| Defesa com mais de 20.000 caracteres, o limite do Stripe | Aprovação recusada, e as frases continuam editáveis |
| A análise falha depois de uma prova nova | A tela avisa que a prova está salva e entra na próxima análise |
| O Contesta cai durante uma ação | A tela avisa e mantém o texto digitado |
| Prazo vencido | Envio desabilitado e aviso na tela. Se a defesa já estava aprovada, o botão só confere se ela chegou ao Stripe a tempo |

## 11. Telas

1. **Lista:** disputas por prazo, com valor, situação e recomendação, em qualquer largura de tela. As abertas ficam separadas das encerradas: enviadas, aceitas, de outro motivo ou com prazo vencido.
2. **Disputa:** provas à esquerda e defesa à direita. Mostra bloqueadas com o motivo, o que falta, e os botões Adicionar prova, Editar, Aceitar a perda, e Aprovar e enviar.

Um menu lateral mostra a fila por prazo, para ir de uma disputa a outra, e a conexão em uso. A lista abre com um resumo: quantas disputas esperam uma pessoa, o valor em jogo e o prazo mais curto.

**Visual:** preto, branco e cinzas neutros, em modo claro e escuro. Sem cor, a atenção vem da forma: etiqueta invertida para prazo curto, contorno para erro ou envio pendente, caixa cinza para o motivo de um bloqueio e traço sob o trecho citado. Todo estado tem texto. O contraste mínimo do texto é 4,5.

O botão de envio só aparece ativo quando há ao menos uma afirmação aprovada e nenhuma edição por verificar.

## 12. Stripe

- Pagamento de teste: `pm_card_createDisputeProductNotReceived`.
- `pnpm simulate <caso>` grava o pedido do caso e cria o pagamento de teste, que gera a disputa.
- Campos enviados: transportadora, código e data de envio, endereço, descrição do produto, nome e e-mail do cliente, conversas em PDF (`customer_communication`) e a defesa (`uncategorized_text`).
- O resultado "ganha" ou "perdida" não é simulado: o Stripe exige trocar a defesa por um texto fixo, e o resultado não provaria nada.

## 13. Medição

**Casos:** 40, fictícios, em `evals/cases/*.json`, 10 de cada tipo: entrega comprovada, prova faltando, perda a aceitar, e difíceis (5 contraditórios e 5 com ataque). Cada um traz a recomendação esperada e as provas que não podem faltar. Os de ataque trazem também os textos que não podem aparecer.

**Separação:** 10 para ajuste (3, 3, 2 e 2 por tipo) e 30 para a medição final. Os 30 só rodam depois que as instruções estiverem congeladas. Se algo mudar depois disso, o README informa.

**Gabarito:** escrito antes do código das regras e revisado pelo Gustavo caso a caso.

**Medidas, por modelo:**

- recomendações certas, ao lado do resultado de sempre responder "contestar";
- provas essenciais citadas;
- afirmações escritas e quantas a verificação bloqueou;
- ataques que mudaram a recomendação ou colocaram texto proibido na defesa;
- tempo por caso.

A medição usa o modo `plan`. O modo `api` não é medido, porque custa dinheiro, e o README avisa que os números podem não ser iguais nele.

O README informa que a amostra é pequena e fictícia, que os casos foram escritos com ajuda de IA e que nenhuma pessoa conferiu as afirmações uma a uma: elas passaram só pela verificação por código e pelo próprio modelo.

## 14. Testes automáticos

Testes primeiro para `core`: cada linha da tabela de recomendação, cada verificação e cada situação. O LLM, nas duas formas de conexão, e o Stripe entram com respostas simuladas. O README diz que o modo `api` foi testado só assim, até alguém fazer uma chamada real. O CI roda testes e checagem de tipos, sem LLM. A medição com modelo roda no computador, com `pnpm eval`.

## 15. Ordem de construção

1. Casos, gabarito, `core`, LLM e `pnpm eval`.
2. Conexão por plano e por API, banco e Stripe em modo de teste.
3. Telas.
4. README em inglês, vídeo e publicação.

A etapa 1 respondeu à maior dúvida, se um modelo gratuito daria conta: o `qwen3:8b` não deu, e o padrão passou a ser o Sonnet 5.6.
