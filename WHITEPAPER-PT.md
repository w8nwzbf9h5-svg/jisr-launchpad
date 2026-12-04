# Landing Pad: White Paper

Versão 0.1 · 22 de novembro de 2026 · Fase de rede de testes

Landing Pad é uma plataforma de lançamento de meme coins em que cada moeda tem um preço mínimo coberto por dinheiro guardado num contrato do qual ninguém pode sacar. Este documento explica como funciona, do que protege, do que não protege e o que está construído hoje.

## 1. O problema

A maioria dos lançamentos de meme coins termina do mesmo jeito. Os primeiros compradores e o criador têm moedas que quase não lhes custaram nada e vendem para quem chega depois. Numa curva de vinculação clássica, o dinheiro do pool é só uma fração do valor de mercado, então o preço não tem nada por baixo quando as vendas começam. As defesas habituais (bloqueios, liberação gradual, taxas de venda) dependem de alguém cumprir uma promessa ou de uma regra que pode ser alterada.

Landing Pad elimina as moedas baratas do início e coloca dinheiro real debaixo de cada moeda.

## 2. Como funciona uma moeda

Todas as moedas lançadas na Landing Pad têm as mesmas condições. O criador escolhe apenas o nome, o símbolo, a imagem, a descrição e os links.

| Condição | Valor |
|---|---|
| Oferta total | 1,000,000,000 moedas, criadas uma única vez |
| Venda | As primeiras 800,000,000 moedas a um único preço fixo |
| Preço de venda (reserva em dólares) | $0.0001 por moeda, uma capitalização de $100,000 |
| Acima do piso | As últimas 200,000,000 moedas, com preço numa curva crescente |
| Taxa de negociação | 1.25% de cada compra e de cada venda |
| Limite por carteira | 2.5% da oferta (25,000,000 moedas) por carteira |
| Moedas dadas ao criador | Nenhuma |

### 2.1 Um preço para todos

As primeiras 800 milhões de moedas são vendidas pelo mesmo preço para todo mundo, inclusive o criador. Não há rodada inicial barata, então ninguém tem moedas que custaram menos do que as suas.

### 2.2 O piso coberto

Cada moeda que sai do mercado deposita um preço de piso na **reserva do piso** dessa moeda. Por isso a reserva sempre tem o suficiente para recomprar todas as moedas em circulação pelo preço de piso. Qualquer titular pode vender ao mercado a qualquer momento e receber o preço de piso, menos a taxa de 1.25%.

Exemplo com reserva em dólares:

| Etapa | Valor |
|---|---|
| Você paga | $1,000.00 |
| Taxa da compra (1.25%) | $12.50 |
| Moedas que você recebe | 9,875,000 |
| Você vende todas pelo preço de piso | $987.50 antes da taxa |
| Taxa da venda (1.25%) | $12.34 |
| Você recebe | $975.16 |

Comprar e depois vender pelo preço de piso custa 2.48% em taxas. Isso é o máximo que um comprador ao preço de piso pode perder pelo mecanismo em si. Os riscos da seção 6 são à parte.

### 2.3 Graduação e piso crescente

Quando todas as 800 milhões de moedas da venda forem vendidas, a moeda está **graduada**. A partir daí, os 0.45% de cada negociação que ficam na reserva a tornam maior do que o necessário, e o preço de piso é elevado para acompanhar:

> preço de piso = reserva do piso ÷ o maior entre (moedas em circulação, 800,000,000)

O preço de piso nunca é reduzido. Na graduação a reserva tem cerca de $80,365 para uma moeda de $100,000, então o piso começa cerca de 0.46% acima do preço de venda e sobe com o volume negociado.

### 2.4 Acima do piso

As últimas 200 milhões de moedas custam o preço de piso mais um prêmio que cresce à medida que se esgotam. O prêmio fica numa **reserva de prêmios** separada e é devolvido quando as moedas são vendidas ao longo da mesma linha.

| Moedas da curva vendidas | Preço da próxima moeda | Valor de mercado a esse preço |
|---|---|---|
| 0 | $0.0001 | $100,000 |
| 100,000,000 | cerca de $0.0004 | cerca de $400,000 |
| 150,000,000 | cerca de $0.0016 | cerca de $1,600,000 |
| 190,000,000 (fim da curva) | cerca de $0.04 | cerca de $40,000,000 |

O piso cobre apenas o preço de piso. Quem paga um prêmio acima do piso pode perder esse prêmio se outros venderem antes.

### 2.5 Para onde vão os 1.25%

| Parte | Vai para | Finalidade |
|---|---|---|
| 0.30% | O criador da moeda | Pago apenas quando as pessoas negociam a moeda |
| 0.45% | A reserva do piso da moeda | Eleva o piso para todos os titulares após a graduação |
| 0.50% | A carteira da plataforma | Mantém a plataforma |

### 2.6 O limite por carteira

Nenhuma carteira pode ter mais de 2.5% da oferta de uma moeda. Isso vale para todas as carteiras, inclusive a do criador. O limite restringe quanto um endereço pode vender de uma vez. Não impede que uma pessoa use várias carteiras: uma blockchain não sabe que dois endereços pertencem à mesma pessoa.

### 2.7 Nas redes de teste: três planos

O plano 1 é a moeda descrita acima. Duas mudanças funcionam apenas nas redes de teste (Sepolia e Solana devnet), com dinheiro de teste sem valor, para que qualquer pessoa possa experimentá-las e votar. Nenhuma funciona numa rede real.

**Plano 2: proteção opcional.** Antes de uma compra acima da venda, o comprador pode reservar em seu nome 0%, 30%, 50% ou 70% do valor. Essa parte não compra moedas nem mexe no preço. Na venda, ela volta sem taxa, na proporção das moedas vendidas, e uma carteira que vendeu tudo pode reaver o restante. Uma compra protegida não tem limite por carteira; as demais compras mantêm o limite de 2,5%. A proteção reduz a perda de quem vende por último. Não a elimina.

**Plano 3: uma curva em duas fases.** Na primeira fase, os primeiros 100 milhões de moedas da curva sobem depressa, até um valor de mercado perto de 100 milhões de dólares. Na segunda, os últimos 100 milhões são negociados como um pool de produto constante que começa com cerca de 10 milhões de dólares de profundidade, por isso o preço anda devagar, até cerca de 112 mil milhões de dólares quando 197 milhões de moedas da curva estão vendidas.

| Valor de mercado | Moedas da curva vendidas | Dinheiro pago, aprox. |
|---|---|---|
| 100 milhões $ | 100 milhões | 0,4 milhão $ |
| 1 mil milhões $ | 168 milhões | 22 milhões $ |
| 10 mil milhões $ | 190 milhões | 90 milhões $ |
| 100 mil milhões $ | 196,8 milhões | 307 milhões $ |

Na segunda fase, mover o preço 1% exige cerca de 50 000 $ de compras a 100 milhões e cerca de 160 000 $ a mil milhões, e as vendas fazem-no descer com a mesma suavidade. Abaixo de 100 milhões a curva sobe mais depressa do que no plano 1. Em todos os planos, quem paga acima do piso e vende depois dos outros pode perder o que pagou acima do piso; o piso cobre apenas o preço do piso.

## 3. Quem controla o quê

| Item | Quem pode mover seus fundos ou alterá-lo |
|---|---|
| As reservas de uma moeda | Ninguém. O dinheiro sai apenas para um vendedor conforme a fórmula, para o criador como taxa de 0.30% ou para a carteira da plataforma como taxa de 0.50% |
| Uma moeda | Apenas seus titulares. Sem novas emissões, sem pausa, sem lista negra, sem taxa acima de 2% |
| A carteira da plataforma | A equipe da plataforma. Recebe a taxa de 0.50% |
| O dono da fábrica | Pode mudar a carteira da plataforma e definir a taxa de negociação e sua divisão, nunca acima de 2% no total, incluindo promoções de até 90 dias. Nada mais: sem pausa, sem congelamento, sem acesso às reservas. Correções de segurança saem como uma nova versão |

Os contratos da moeda e do mercado não têm dono, nem atualização, nem pausa, nem função de saque. O criador não tem direitos especiais depois do lançamento. Os testes fixam a lista completa das funções que podem alterar o estado, de modo que adicionar uma função administrativa faz a compilação falhar.

O custo desse desenho: se um erro for encontrado depois do lançamento, ninguém pode pausar nem corrigir um mercado em funcionamento.

**Regras contra ataques sanduíche.** Um sanduíche é um bot que compra logo antes de um trader e vende logo depois, ficando com a diferença. As versões de teste mais recentes recusam a forma rápida. Nas redes EVM uma carteira não pode vender nem enviar uma moeda no mesmo bloco em que a comprou (fábrica `0x457E3C01DDD350600015CA1c8481631dFDffe4Ac` na Sepolia). Na Solana uma moeda tem de ser mantida por 10 slots, cerca de 4 segundos, antes de ser vendida ou enviada; o transfer hook do Token-2022 verifica isso em cada transferência entre carteiras. Um teste de ataque com 718 transações na Solana devnet não quebrou nenhuma das duas regras. Um sanduíche mais lento, que espera o prazo passar, ainda pode lucrar com um trader que aceita uma derrapagem de preço larga. Eliminá-lo por completo exige liquidação em lotes, que é o que o PoEF faz (secção 7).

## 4. Para criadores

- Lançar custa uma transação de rede. Não há taxa de listagem.
- O criador não recebe moedas. Para ter a moeda, ele compra pelo preço de venda como todo mundo, dentro do mesmo limite de 2.5%; com compras protegidas (plano 2) a carteira do criador para em 5%.
- O criador ganha 0.30% de cada negociação da sua moeda, pago automaticamente na sua carteira à medida que a moeda é negociada.
- Regras de lançamento para a carteira do próprio criador, impostas pelos contratos: não vende nada nos 30 dias após o lançamento; depois disso, 3% das moedas que comprou são liberadas a cada dia (99% no dia 63, todas no dia 64); e não pode mover moedas para outra carteira antes do dia 64. As regras valem para uma carteira. Um criador que compra por outras carteiras não é impedido por elas; o relatório dos primeiros 100 compradores, na página de cada moeda, mostra as carteiras ligadas ao criador.

## 5. Redes e moedas de reserva

- **Redes.** Os contratos funcionam em qualquer rede EVM: Ethereum, BNB Chain, Base, Arbitrum, Optimism, Polygon, Avalanche, Robinhood Chain e outras. Uma moeda vive na rede em que foi lançada.
- **Moeda de reserva.** Cada implantação da plataforma precifica e cobre suas moedas em um único token: uma stablecoin em dólar (USDT ou USDC) ou outro token padrão, como uma ação tokenizada. Com uma ação tokenizada, o piso é um número de ações, então seu valor em dólares acompanha a ação.
- **Pagar com a moeda própria da rede.** Onde houver um roteador de troca conectado, os compradores podem pagar e receber em ETH ou BNB. O pagamento é convertido na entrada e na saída; a reserva guarda apenas o token de reserva.
- **Receber em outra rede.** Numa plataforma lastreada em USDC, quem vende pode vender na rede da moeda e receber os dólares em outra rede. A transferência passa pela ponte de USDC da própria Circle (CCTP), e a plataforma não guarda nada no caminho. A Circle cobra a própria taxa sobre o valor. Não está disponível numa plataforma lastreada em USDT ou em ação tokenizada, nem na BNB Chain e na Robinhood Chain, que a ponte da Circle não atende.

## 6. Riscos

Leia esta seção antes de usar a plataforma com qualquer coisa de valor.

- **Sem auditoria.** Os contratos passaram nos próprios testes, incluindo negociação aleatória e simulações de ataque. Não foram revisados por um auditor de segurança independente. Um erro pode causar perda de fundos. Uma revisão interna feita por IA, com os métodos e as ferramentas livres das empresas de auditoria (Slither, fuzzing com estado, cargo-audit, listas OWASP e Solana), não encontrou nenhum problema crítico, alto ou médio em aberto; não é uma auditoria externa (SECURITY-REVIEW.md, 3 de dezembro de 2026).
- **Sem resgate.** Ninguém pode pausar ou consertar um mercado em funcionamento. Isso protege a reserva das pessoas e remove a rede de segurança contra erros.
- **Taxas.** Comprar e vender pelo preço de piso custa 2.48% no total.
- **Risco do prêmio.** O piso protege o preço de piso. O dinheiro pago acima do piso não está protegido.
- **Risco do token de reserva.** Uma stablecoin pode perder a paridade e seu emissor pode congelar um endereço. Uma ação tokenizada acompanha sua ação e pode restringir quem pode tê-la. Os contratos não conseguem defender contra nada disso.
- **Risco de troca.** Pagar com a moeda própria da rede depende do roteador e da sua liquidez, e pode custar mais do que pagar com o token de reserva.
- **Risco da ponte.** Uma venda paga em outra rede depende de a ponte da Circle entregar os dólares lá. Se a Circle atrasar ou parar, a entrega espera. Os contratos não conseguem acelerá-la nem desfazer a venda.
- **Carteiras vinculadas.** O limite de 2.5% é por endereço.
- **Moedas enviadas ao mercado por transferência simples**, em vez de uma venda, são perdidas por quem enviou.
- **O piso é um mecanismo.** É o valor que o contrato pagará, no token de reserva, por uma moeda. Não é promessa de lucro e não é seguro.

## 7. PoEF: Prova de Justiça Económica

O PoEF é o protocolo de investigação da Landing Pad para mercados que podem ser verificados. Tem duas partes: um mercado por lotes cujas regras de liquidação estão escritas no contrato, e um conjunto de verificações que qualquer pessoa pode correr sobre cada lote liquidado. As moedas da Landing Pad ainda não negociam através do PoEF; ele funciona nos seus próprios mercados de teste, e a integração na Landing Pad está em desenvolvimento.

**Um preço por lote.** As ordens são recolhidas durante uma janela fixa (cinco minutos no mercado de teste da Sepolia), com o seu dinheiro ou moedas em depósito. Quando a janela fecha, qualquer pessoa pode submeter a liquidação; o contrato recalcula-a a partir das ordens e rejeita o que for diferente. Todas as ordens do lote são executadas a um único preço de compensação, aquele a que mais moedas mudam de mãos. Se um lado tem mais do que o outro a esse preço, o lado curto é repartido em proporção ao tamanho. Chegar primeiro não dá melhor preço, e um bot não tem à frente de quem se pôr. O contrato do mercado não tem dono, nem via de atualização, nem função de administração, e guarda o hash do texto das suas regras, para as comparar com as publicadas.

**Oito motores.** Cada lote liquidado é verificado por oito motores. Cada um diz o que verificou e o que não cobre.

| Motor | O que verifica |
|---|---|
| Fair Genesis | O contrato é a versão publicada, com os parâmetros publicados e sem dono, e começou vazio |
| Fair Inclusion | Cada ordem aceite pelo contrato está no lote, e nenhuma chegou fora da janela |
| Fair Execution | O preço e cada execução são o que as regras públicas dão para as ordens aceites |
| Fair Exit | Quando não há o suficiente para todos os vendedores, cada um recebe a mesma parte, e ninguém vende abaixo do seu limite |
| Solvency | O que o mercado detém cobre tudo o que deve às ordens não reclamadas, mais as taxas |
| Anti-Extraction | Dentro de um lote, chegar primeiro não ganha nada: um preço, e as mesmas execuções em qualquer ordem de chegada |
| Economic Integrity | Cada unidade que entra é igual a cada unidade que sai, até à última |
| Accountability | Um lote deixado expirar é provado pelo próprio estado do mercado e pago pela caução do operador |

No mercado de teste da Sepolia, o lote 8 passou em sete motores; Accountability não se aplicava, porque um lote liquidado não tem nada a compensar. Fair Genesis e Solvency também correm nos mercados das moedas da Landing Pad: oferta fixa, contratos de moeda e de mercado que são cópias dos modelos publicados, cada moeda fora do mercado comprada a ele, e o criador dentro de 5%.

**Registos que qualquer pessoa pode recalcular.** Um lote liquidado torna-se um registo: as ordens, o preço, cada execução e os resultados dos motores, com uma repetição independente. Quando o lote é final, o registo é guardado com o hash SHA-256 do seu texto, e a lista de hashes é publicada no repositório público a cada seis horas. O navegador de um visitante pode obter um registo, calcular o hash e comparar; mudar uma única unidade faz a verificação falhar.

**Onde funciona.**

- Ethereum Sepolia: mercado por lotes `0xC3fDE2dE316849cD1Acf5F07bbCC978f5589Cd8b`, hash das regras `0x40dd5e91…2c4477`.
- Solana devnet: programa por lotes `FLRUDiWr8DfhZEz9cfpSdqzupFRpV8EquxRQZq6TKwxB`, mercado `BKd5Fm52SezRKEPBeJVsRnDAXfx5VuNPW96uLhGRhaSt`, negociado a partir da página do PoEF com a Phantom. Uma cópia em JavaScript das regras de liquidação dá as mesmas execuções que o motor de referência em 400 de 400 casos de teste.
- Outros mercados: qualquer pessoa pode implementar na Sepolia a versão publicada do mercado por lotes (`poef-market-0.2.json`: código de criação, ABI e construtor) com os seus próprios tokens e parâmetros, e registá-la em `landingpad.fun/poef-api/v1/registrations`. Qualquer outro código é recusado. Os seus lotes são lidos, repetidos e registados da mesma forma. O registo não é um aval.
- Para programadores: um cliente só de leitura, `poef.js`, e uma descrição OpenAPI em `landingpad.fun/poef-api/v1/openapi.json`.

**Limites.** O PoEF cobre as ordens que chegaram ao contrato. Uma ordem travada antes de chegar não deixa rasto. Anti-Extraction fala de um lote, não de estratégias ao longo de vários. Os contratos não estão auditados e nenhum registo é marcado VERIFIED; esse estado exige uma auditoria e uma rede real. As regras de liquidação são públicas nos contratos. O estudo de investigação, o laboratório de simulação e o código do serviço são proprietários; copiá-los ou reutilizá-los sem autorização escrita não é permitido.

## 8. Situação

| Parte | Situação |
|---|---|
| Contratos EVM | Construídos e testados (95 testes de contratos) |
| Aplicação web e página de implantação | Construídas e testadas (26 testes no navegador), no ar |
| Implantação de teste | No ar na rede de testes Sepolia, com dinheiro de teste sem valor |
| Auditoria de segurança independente | Não realizada |
| Implantação em redes reais | Não realizada. Em breve, depois da revisão de segurança interna |
| Solana | Programa e página construídos e testados juntos. No ar na Solana devnet, uma rede de testes com dinheiro de teste, e implantado de forma que nunca pode ser alterado. Não está na rede real |
| Vender em uma rede e receber em outra (ponte) | Construído e testado com substitutos dos contratos da Circle. Ainda não executado na ponte real da Circle |
| Regras contra ataques sanduíche | Ativas nas redes de teste: regra do mesmo bloco na Sepolia, espera de 10 slots na Solana devnet |
| Mercados por lotes PoEF | Ativos na Sepolia e na Solana devnet com tokens de teste. Oito motores, registos guardados, hashes publicados. Sem auditoria |
| Negociação de moedas da Landing Pad pelo PoEF | Em desenvolvimento |

Implantação de teste na Sepolia:

- Fábrica da plataforma: `0xB9d7b3021fe6B6ba389aFbdB01533b5c08B79AD6` (plan 2), `0xd0fb3Fc72Bb98FeE8C1c52c94DdF0DEF6bd52f19` (plan 3), `0x457E3C01DDD350600015CA1c8481631dFDffe4Ac` (a mais recente, com a regra do mesmo bloco)
- Solana devnet: `GA9iZ7pTKbZCb15WzjpmoBu45zGEPUxRWFJD3zAKSk5W` (plan 2), `DLADaheHNKzh8fnXX7893u8r6c3qAcByLqVEahbBJ4JZ` (plan 3), `9Ns5zaDEQDESF2r1ZkxGTxUkicviLHaQvToqnXQYzzww` (a mais recente: Token-2022 com a espera de 10 slots)
- Site: https://landingpad.fun/
- Código: https://github.com/w8nwzbf9h5-svg/jisr-launchpad

## 9. Aviso

Este documento descreve um software. Não é uma oferta de nenhuma moeda nem aconselhamento financeiro. As moedas lançadas na Landing Pad são criadas por seus criadores, não pela plataforma. Quem usa a plataforma é responsável pelas próprias decisões.

Esta é uma tradução. A versão em inglês é a referência; se houver diferença, vale o texto em inglês.
