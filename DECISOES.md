# Decisões

Cada decisão com data, quem decidiu e o motivo.

## 26/10/2026

- **Fase 1 com escopo completo, sem cortes.** JP. Motivo: o produto precisa estar completo para a piloto e para as próximas clientes da rede dela.
- **Integração real com a Meta adiada.** JP. Motivo: a conta da nexo na Meta está travada (pagamento, perfil, verificação) e a nexo não tem CNPJ. O robô fala com uma interface de canal; o adaptador da Cloud API entra depois.
- **Piloto: estúdio de cílios, só a dona com login, usando o número atual dela.** JP. Motivo: todas as clientes dela já estão nesse número.
- **Prisma com Postgres próprio (sem Supabase).** JP. Motivo: stack conhecida e sem depender de um fornecedor.
- **Monólito modular em NestJS + pacote `core` puro.** Proposto e aprovado. Motivo: microsserviços não se pagam com 1 cliente; regras puras são testáveis sem banco nem Meta.
- **Fila no Postgres (pg-boss), sem Redis na Fase 1.** Motivo: um serviço a menos para pagar e cuidar.
- **SSE na Fase 1 para tempo real; WebSocket na Fase 4.** Motivo: a agenda só recebe atualização.
- **Sessão guardada no servidor em vez de JWT.** Motivo: trocar a senha derruba todas as sessões (SEGURANCA.md).
- **Arquitetura de segurança aprovada.** JP. Ver SEGURANCA.md, seção 3.

## E1 (esqueleto)

- **NestJS 12 e TypeScript 6.0.** O NestJS 12 é só ESM, então a API usa `"type": "module"`. O TypeScript 7 (compilador novo) ainda não é aceito pelo typescript-eslint; ficamos no 6.0.
- **Vitest em todo o monorepo**, com SWC na API para os decorators do NestJS.
- **Prisma entra na E2**, junto com o modelo de dados. Na E1, o `/health` usa o driver `pg` direto.
- **Prisma 7.10 (estável), não o 8 (release candidate).** Será instalado na E2.
- **Fontes servidas pelo próprio painel (@fontsource)**, sem chamar o Google Fonts. Motivo: menos dado de visitante saindo para terceiros e CSP mais simples.
- **`multer` forçado para 2.5.0** (via `overrides`). Motivo: a versão que vem com o NestJS 12.2 tem uma vulnerabilidade alta (GHSA-q7qp-rjg7-q26m).
- **Logo:** os 4 SVGs oficiais ficam em `apps/web/src/assets/brand`, sem alteração. No painel, o logo vai inline (`components/Brand.tsx`, mesmo desenho) para o "nexo" usar a Sora carregada pela página. O ícone do app é o símbolo oficial.

## E2 (banco multi-negócio)

- **RLS por transação:** `withTenant` abre uma transação e define `app.tenant_id` com `set_config(..., true)`, que vale só dentro dela. Escolhido em vez de extensão automática do Prisma Client para deixar explícito, no código, onde o negócio entra.
- **Dois papéis no Postgres:** o dono das tabelas (só migrações) e `nexo_app` (aplicação), criado pela migração sem login, sem superusuário e sem `BYPASSRLS`. A senha do `nexo_app` nunca fica em migração: localmente vem do `.env` via `db:setup-local`; em produção, do cofre do provedor.
- **RLS forçado (`FORCE ROW LEVEL SECURITY`)** em todas as tabelas de negócio, para valer até para o dono das tabelas.
- **`users` sem RLS por negócio:** o login acontece antes de saber o negócio. Só o módulo de autenticação lê essa tabela.
- **Horário duplo barrado pelo banco** com restrição de exclusão (`btree_gist`) sobre profissional + faixa de horário, só para status ativos (marcado e confirmado). Cancelado, realizado e faltou não bloqueiam.
- **Auditoria só de inclusão:** `nexo_app` não tem `UPDATE`, `DELETE` nem `TRUNCATE` em `audit_logs`.
- **Modelos de etapas por nicho em `@nexo/core`.** Cílios, salão, barbearia e estúdio usam: Novo contato, Pediu informação, Agendou, Atendido, Voltou, Não seguiu. Os outros nichos usam o funil padrão.
- **Seed** com "Estúdio Exemplo (demo)" e "Barbearia Teste (demo)", telefones com DDD 00 (inexistente) para nunca coincidir com número real.

## E3 (disponibilidade e agendamento)

- **Regras de horário livre em `@nexo/core`, sem banco:** um horário só aparece se couber inteiro numa janela de trabalho, não cruzar horário marcado, folga ou bloqueio, e respeitar a antecedência mínima.
- **Padrões a confirmar com a piloto:** horários oferecidos de 30 em 30 minutos e antecedência mínima de 60 minutos. Os dois são parâmetros e vão para a configuração do negócio no onboarding (E9).
- **Fuso sem biblioteca externa:** conversão com a base de fusos do próprio Node (`Intl`), testada com São Paulo, Manaus, Noronha e um fuso com horário de verão.
- **Marcar e remarcar recalculam os horários livres dentro da mesma transação.** Se dois pedidos chegam juntos, o banco barra o segundo (restrição da E2) e o serviço responde "esse horário não está mais livre".
- **Remarcar volta o status para "marcado"**, porque a confirmação era do horário antigo. Prefere a mesma profissional; se ela não estiver livre, passa para outra que faça o serviço.
- **Mudanças de status permitidas:** marcado → confirmado, realizado, faltou ou cancelado; confirmado → realizado, faltou ou cancelado; realizado ↔ faltou (correção do dono); cancelado não muda mais.
- **Cada ação grava um evento** (`appointment.created`, `rescheduled`, `confirmed`, `done`, `no_show`, `cancelled`) com quem fez.
- **Chave estrangeira não passa pelo RLS.** Por isso o agendamento confere, pelo RLS, que a cliente é do mesmo negócio antes de gravar. A correção definitiva veio logo depois (ver abaixo).
- **Sem rotas HTTP ainda.** As rotas da agenda entram com o login (E8), para não existir rota sem autenticação.

## Ligações presas ao negócio (entre E3 e E4)

- **Chaves estrangeiras compostas `(tenant_id, id)`** em todas as relações entre tabelas de negócio, com `ON DELETE RESTRICT`. Motivo: a checagem de chave estrangeira do Postgres ignora o RLS. Com a chave composta, o banco recusa qualquer registro que aponte para outro negócio.
- **Teste de catálogo** em `tenant-isolation.test.ts`: falha se alguma chave estrangeira entre tabelas com `tenant_id` não incluir o `tenant_id` dos dois lados.
- **Criação aninhada no Prisma** (ex.: etapas dentro do funil) herda o `tenant_id` do pai e não aceita o campo repetido.
- A checagem da cliente no agendamento (E3) continua, para devolver uma mensagem clara em vez de erro do banco.

## E4 (robô)

- **Máquina de estados pura em `@nexo/core/bot`.** Recebe estado salvo, mensagem, contexto e "portas" (funções de agenda) e devolve novo estado, respostas e ações. Testada sem banco e sem Meta.
- **Passos:** menu, serviço, profissional (só se houver mais de uma), dia, horário, confirmação, meus horários, remarcar, cancelar, dúvidas, falar com a equipe, "parar".
- **Comandos que valem em qualquer ponto:** "parar"/"sair" (desliga mensagens), "oi"/"menu" (volta ao menu), "cancelar" (abre meus horários), "atendente" (passa para a equipe). Sem acento e sem maiúscula.
- **Quem pediu para parar não recebe nada** até escrever "oi" de novo. O "parar" vem antes de tudo, até do aviso de privacidade.
- **Aviso de privacidade na primeira mensagem**, com texto provisório. O texto final depende do advogado (PENDENCIAS.md).
- **Limites da Cloud API aplicados no código:** até 3 opções com título de até 20 caracteres viram botões; o resto vira lista de até 10 linhas (título de até 24, descrição de até 72), com "Ver mais" para paginar.
- **Texto livre sem IA:** "Não entendi" e a pergunta de novo. Toque em opção de outra tela também conta como não entendido.
- **Mensagens padrão editáveis** (`Tenant.botMessages`), no tom da marca, sempre com próximo passo.
- **IDs vindos do WhatsApp não são confiáveis:** a cliente só remarca e cancela os próprios horários (`bot-ports.ts`).
- **Simulador vai para a E5**, junto com o canal simulado, para exercitar o fluxo completo (contato, conversa, mensagens).

## E5 (canal)

- **Só a API oficial (WhatsApp Cloud API, Graph v25.0).** `MessagingChannel` esconde o canal: o mesmo fluxo roda com a Meta, com o simulador do terminal e nos testes.
- **Webhook responde rápido e enfileira.** Confere a assinatura `X-Hub-Signature-256` no corpo bruto (comparação em tempo constante), valida o formato com limites de tamanho, acha o negócio pelo número (`channel_routes`) e coloca na fila. O robô roda no worker.
- **Formato estranho com assinatura válida recebe 200** e é ignorado, para a Meta não reenviar sem fim. Assinatura inválida recebe 401. Sem `WHATSAPP_APP_SECRET` configurado, o webhook recusa tudo (503).
- **`channel_routes` fora do RLS**, porque o negócio só é conhecido depois de achar a rota. Em troca, a aplicação só lê essa tabela; quem cria rota é a migração ou o script de implantação.
- **Fila no próprio Postgres (pg-boss), sem Redis.** A estrutura é criada por `npm run queue:setup` com o papel dono; a aplicação sobe sem permissão de criar ou migrar nada. Mensagens da mesma pessoa saem da fila uma de cada vez, na ordem.
- **Situação de entrega nunca volta atrás** (enviada → entregue → lida; falhou). Avisos da Meta chegam fora de ordem.
- **Sem token da Meta, as respostas ficam só no histórico** (situação `not_sent`). Assim dá para testar tudo antes de a conta da Meta ser liberada.

## E6 (CRM básico)

- **Uma mensagem, um ciclo** (`ConversationService.handleInbound`): cliente e conversa no CRM, histórico, robô, etapas automáticas, respostas gravadas, envio e aviso ao painel.
- **Cada mensagem é respondida uma vez só.** A mensagem recebida é única por wamid; ela só vira `processed` quando as respostas foram gravadas. Se o processo cair no meio, a fila tenta de novo e continua dali.
- **Gravar antes de enviar.** As respostas são gravadas como `pending` e só depois saem pelo canal. Falha de envio fica marcada (`failed`) sem perder o resto.
- **Etapas automáticas por regras** (`@nexo/core/crm/classification.ts`): primeiro contato → "Novo contato"; dúvida frequente → "Pediu informação"; marcou → "Agendou"; realizado → "Atendido"; segundo realizado → "Voltou". O cartão só anda para frente e "Não seguiu" fica com a dona. Cada etapa tem uma chave fixa (`Stage.key`), então a dona pode renomear sem quebrar as regras.
- **Tempo real só depois do commit**, com avisos sem dado pessoal (tipo + id).
- **Simulador no terminal** (`npm run simulator -w @nexo/api`): conversa com o robô usando o banco local e telefone fictício.
- **Intervalo entre horários e antecedência mínima por negócio** (`Tenant.slotStepMinutes`, `Tenant.minNoticeMinutes`), padrão 30 e 60 minutos até a piloto responder (PENDENCIAS.md).

## E7 (passar para a equipe, "parar", consentimento)

- **"Falar com a equipe" pausa o robô naquela conversa** (`Conversation.botPausedAt`), cria um "A fazer" ("Responder ... no WhatsApp"), grava o evento e avisa o painel. Enquanto pausada, as mensagens da cliente entram no histórico e o robô fica quieto. A dona devolve para o robô pelo painel.
- **Fora do horário**, o robô avisa que a dona responde quando voltar (horário calculado pelas janelas de atendimento ativas).
- **Aviso para a dona pelo WhatsApp fica para depois da E0** (precisa de mensagem de modelo aprovada). Por ora, o aviso é no painel (`OwnerNotifier`).
- **"Parar" grava a recusa** (`Contact.optedOutAt` + `Consent` OPT_OUT); "oi" depois disso grava OPT_IN. O aviso de privacidade mostrado também fica em `Consent`, e só aparece uma vez por cliente.

## E8 (painel do dono)

- **Sessão no servidor, não JWT.** Cookie `nexo_sessao` HttpOnly, SameSite=Strict (Secure em produção) com token aleatório; no banco fica só o hash. Cai com 12 horas sem uso, 7 dias no máximo, no logout ou quando a senha muda.
- **Senha com Argon2id** (19 MiB, 2 passadas). Erro de login sempre genérico; 5 erros seguidos bloqueiam a conta por 15 minutos; 10 tentativas por IP a cada 15 minutos.
- **CSRF:** toda rota que muda dados exige o cabeçalho `x-csrf-token` igual ao da sessão.
- **2FA obrigatório para admin nexo** (código de app autenticador, segredo criptografado com AES-256-GCM). Admin nexo não abre o painel de um negócio; a entrada com motivo fica para a E9.
- **Painel e API na mesma origem** (`/api`): no localhost via proxy do Vite, em produção via proxy do provedor. É o que faz o cookie Strict funcionar.
- **O negócio vem só da sessão.** Nenhuma rota do painel aceita `tenantId`; os testes tentam mandar e confirmam que é ignorado.
- **Tempo real por Server-Sent Events** (`/panel/events`) com avisos sem dado pessoal; entre processos, pelo LISTEN/NOTIFY do Postgres. Por isso o painel atualiza quando a mensagem chega pelo simulador ou pelo worker.
- **Telas:** Hoje (clientes esperando resposta, horários com Realizado/Faltou, A fazer), Agenda (dia, semana, lista; marcar horário), Clientes (busca, nova cliente), Ficha (etapa por toque, horários, conversa, responder, devolver ao robô, anotações), Etapas (mover por toque, sem arrastar).
- **A dona responder pela ficha assume a conversa** (pausa o robô). No WhatsApp, mensagem livre só até 24 horas depois da última mensagem da cliente; depois disso a tela explica que precisa de mensagem de modelo.
- **PWA:** instalável, abre rápido; o service worker guarda só os arquivos do app, nunca respostas da API.
- **Medido no navegador a 360 px:** marcar horário pelo painel levou menos de 1 segundo; sem rolagem lateral.

## E9 (assistente de configuração, admin nexo, troca de senha)

- **Assistente em 5 passos** (Negócio → Serviços → Horários → Dúvidas → Pronto), cada passo salva ao avançar. O painel mostra "Falta configurar o negócio" no topo até concluir. Pode voltar depois pela tela Conta.
- **Horários com uma pausa por dia** (ex.: almoço): no banco viram duas janelas. "Usar o horário de segunda nos outros dias" para preencher rápido.
- **Serviço que sai da lista é desativado, não apagado**, porque horários antigos apontam para ele.
- **Cronômetro do onboarding:** começa quando o negócio é criado (`onboardingStartedAt`) e para quando a dona conclui o assistente (`onboardingCompletedAt`). O admin vê os minutos na lista.
- **Admin nexo cria o negócio** (nome, tipo, dona e e-mail). O tipo escolhe o modelo de etapas. A senha provisória aparece uma vez só na tela; no primeiro acesso o painel obriga a trocar (`User.mustChangePassword`).
- **Lista de negócios do admin sem abrir o RLS:** tabela `tenant_directory` só com nome, tipo e datas, preenchida por gatilho a partir de `tenants`. A aplicação só tem `SELECT` nela (teste confere colunas e permissões).
- **Entrada controlada do admin num negócio:** motivo (mín. 10 caracteres) + código do app autenticador, vale 1 hora, guardada na sessão (`Session.actingTenantId`). Fica registrada na auditoria (início e fim). Durante a entrada, uma faixa escura avisa e tem "Sair do negócio". O admin não troca a senha da dona.
- **Troca de senha** pela tela Conta: pede a atual, encerra as outras sessões e emite um cookie novo.
- **Primeiro admin** pelo terminal: `npm run admin:create -w @nexo/api -- email "Nome"`. Mostra senha provisória e o segredo do 2FA uma vez.
- **Medido no navegador a 360 px:** admin cria negócio, entra com motivo e sai; a dona troca a senha provisória e conclui o assistente; o serviço cadastrado aparece no "Marcar horário". Sem rolagem lateral. O tempo real da piloto vai ser medido com ela (o cronômetro já registra).

## Visual do painel (27/10/2026)

- **Cabeçalho escuro (Tinta) com o nome do negócio** e botões de Conta e Sair; navegação de baixo branca com ícones (lucide-react) e a seção atual destacada em Lilás e Roxo.
- **Hoje começa com um resumo** (horários, esperando você, a fazer); "esperando você" fica em Roxo quando há alguém.
- **Cartões com sombra leve e cantos de 16 px**, horário em bloco Lilás, ações lado a lado. Estados vazios com ícone e próximo passo.
- **Login com o logo oficial** sobre fundo Tinta e o formulário num cartão. "feito pela nexo" com o símbolo no rodapé.
- **Sombras e cantos viram tokens** (`--sombra-1`, `--sombra-2`, `--raio`), feitos só com a Tinta. Nenhuma cor nova.
- Acessibilidade mantida: toque de 44 px ou mais, foco visível, contraste 4,5:1, nada só por cor, respeita "reduzir movimento".

## E10 (lembretes 24 h e 1 h antes)

- **Os lembretes nascem junto com o horário**, na mesma transação: marcar cria os dois (24 h e 1 h antes), remarcar reagenda, cancelar/realizado/faltou cancela os pendentes. Marcado em cima da hora: só os que ainda cabem.
- **24 h:** botões Confirmar, Remarcar e Cancelar. **1 h:** Confirmar e Cancelar. Os botões funcionam em qualquer ponto da conversa e só mexem em horário ativo da própria cliente. Cancelar pede confirmação.
- **Confirmar muda o horário para "Confirmado"** (o painel mostra). Confirmado ainda recebe o de 1 h.
- **Envio no worker, a cada minuto**, negócio por negócio (lista de negócios pela `tenant_directory`, o resto com RLS). Cada lembrete é reservado antes de sair, então dois processos não mandam o mesmo. Na dúvida, não manda: lembrete repetido incomoda mais.
- **Não manda atrasado** (mais de 30 minutos depois da hora) nem para quem pediu "parar".
- **WhatsApp real:** fora da janela de 24 h só vale mensagem de modelo aprovada pela Meta. Até a E0, o lembrete nesse caso não sai: fica marcado como falha com o motivo `template_required` no histórico de eventos. Quando os modelos forem aprovados, o envio usa o modelo no lugar do texto livre.
- **Se a dona assumiu a conversa** (robô pausado), o lembrete sai mesmo assim; a resposta da cliente cai para a dona.
- **Simulador:** `/lembrete` adianta o relógio até o próximo lembrete da cliente do terminal.
- Textos do lembrete são editáveis pela dona como as outras mensagens (`reminder24h`, `reminder1h`, `reminderConfirmed`, `reminderGone`).

## E11, parte 1: Resultados (M9 mínimo) e modo escuro

- **Tela Resultados** (quinta aba): horários marcados pelo robô e pelo painel, realizados, faltas, cancelados, taxa de faltas, novos contatos, pedidos para falar com a dona, pedidos de "parar", confirmações pelo lembrete, clientes em cada etapa e (com mais de uma profissional) atendimentos por profissional. Períodos de 7, 30 ou 90 dias, contando hoje, no fuso do negócio. São as medidas do portão da piloto.
- **Calculado na hora, sem tabela de relatório**: contagens agrupadas nas tabelas do próprio negócio (RLS). Para o volume de um estúdio, é rápido; se crescer, vira visão materializada.
- **Taxa de faltas = faltaram ÷ (realizados + faltaram)**, só com atendimentos que já passaram. Sem base, a tela explica que aparece depois dos primeiros atendimentos.
- **"Marcados" conta pela data em que a cliente marcou**; realizados, faltas e cancelados contam pela data do horário.
- **Modo escuro** (pedido do JP em 27/10/2026): em Conta, "Claro", "Escuro" ou "Igual ao celular". Padrão: claro. A escolha fica só no aparelho (`localStorage`), porque é preferência visual.
- **Cores do tema escuro saem da marca**: fundo Tinta; superfícies são Tinta misturada com um pouco de Lavanda (`color-mix`), como as sombras são derivadas da Tinta. Roxo em texto vira Lavanda; a seleção (abas de período, etapa atual) fica em Lavanda com texto Tinta. Contraste conferido: menor caso 5,2:1 (Lavanda sobre superfície).
- **As telas usam papéis de cor** (`--cor-fundo`, `--cor-superficie`, `--cor-texto`…), que no tema claro apontam para as cores da marca de sempre. O visual claro não mudou.
- **Logo no escuro:** o "feito pela nexo" usa a versão oficial para fundo escuro. Cabeçalho e login já usavam essa versão.
- **Fundo animado no login** (pedido do JP em 27/10/2026): componente "Data Rain" do 21st.dev, só na tela de login. Entrou **sem Tailwind e sem shadcn**: o componente só usa as próprias classes (`dr-*`), que ficaram em `App.css`; trazer Tailwind para um componente mudaria o build inteiro e conviveria mal com os tokens da marca. Ficou em `components/DataRain.tsx`, como os outros componentes do projeto (o `components/ui.tsx` já existe, então uma pasta `ui/` daria conflito de nome no import). Cores trocadas pelas da marca (Lavanda, Azul Elo, Lilás sobre Tinta). Com "reduzir movimento", desenha um quadro parado; com a aba escondida, para de animar. Nos testes (jsdom), o canvas não liga.

## E11, parte 2: imagem de produção e custos

- **Um processo só em produção** (API + worker + painel), numa imagem Docker. O painel é servido pela própria API na raiz e a API fica em `/api` (`WEB_DIST_DIR`). Mesma origem: sem CORS e com o cookie `SameSite=Strict` funcionando. No desenvolvimento nada muda (o Vite continua mandando `/api` para a API).
- **Duas políticas de CSP:** a API continua com `default-src 'none'`; o painel só aceita arquivos da própria origem, sem script inline (só atributo `style` liberado, para a largura das barras). Teste automatizado confere as duas.
- **Arquivos com hash ficam em cache por 1 ano; `index.html` e `sw.js` sempre revalidam**, para versão nova chegar na hora.
- **A imagem roda como `node`, não root**, e traz o CLI do Prisma para migrar com o mesmo build. A CI constrói a imagem a cada PR (não publica).
- **Hospedagem ainda não escolhida.** Três opções com preço oficial em `CUSTOS.md`; recomendação: Railway no piloto. Decisão do Coca (teto de gasto).
- **Tela de planos só visual** (pedido do JP em 27/10/2026): inspirada no bloco "Pricing" do 21st.dev, refeita no CSS do projeto, sem as dependências do original (Tailwind, shadcn, Next, framer-motion, confetti, number-flow); a animação de entrada é CSS e some com "reduzir movimento". Preço aparece como "R$ —" e "a definir", os recursos que ainda não existem têm "em breve" e os botões ficam desligados: nada ali é oferta (princípio 7). O que falta para funcionar está na PENDENCIAS.md.
- **Login em vidro** (pedido do JP em 27/10/2026): o formulário do modelo "login-form" do 21st.dev (cartão translúcido, etiqueta que sobe, ícones, seta no botão) sobre o mesmo fundo Data Rain; o fundo "Smokey" do modelo ficou de fora. Ficaram de fora também "Esqueci a senha", "Entrar com Google" e "Criar conta", porque não existem no sistema (princípio 7); a dona entra com a conta criada pela nexo. Lógica de login, 2FA e mensagens de erro iguais.

## E12: criar conta, esqueci a senha e página de entrada (27/10/2026)

- **Pedido do JP:** "Esqueci a senha" e "Criar conta" com o sistema de verdade por trás, mais uma validação. A validação entendida foi a **confirmação de e-mail** no cadastro: a conta nasce sem confirmação e só entra depois do link.
- **Criar conta cria o negócio e o login da dona** (mesmo caminho do admin: etapas do nicho e uma profissional com o nome dela) e cai no assistente de configuração, que já mede o tempo de onboarding. Fuso padrão `America/Sao_Paulo`.
- **Cadastro desligado por padrão** (`SIGNUP_ENABLED`). Na piloto, quem cria a conta é a nexo; abrir o cadastro para qualquer pessoa é decisão dos sócios e depende dos itens abertos no `SEGURANCA.md` (termos, provedor de e-mail, anti-robô). Com ele desligado, a rota não existe e o link "Criar conta" some.
- **Logins criados pela nexo já nascem confirmados** (coluna com valor padrão); os que existiam foram marcados como confirmados na migração, sem apagar nada.
- **E-mail atrás de uma interface (`Mailer`).** No desenvolvimento o link aparece no log da API (e numa caixa de saída em memória, usada nos testes). Em produção fica desligado até escolher o provedor: as telas avisam e "Esqueci a senha" some. Provedor: [A DEFINIR] (ver PENDENCIAS.md).
- **Nova senha não entra direto no painel**: derruba as sessões de todos os aparelhos e pede para entrar com a senha nova. Também destrava a conta bloqueada e conta como e-mail confirmado (a pessoa provou que recebe nele).
- **Termos:** a caixa "Aceito os termos de uso e a política de privacidade" grava a data do aceite, mas avisa que os textos ainda estão sendo preparados. Texto final com advogado antes de abrir o cadastro.
- **Página de entrada** (escolha do JP no cartão): o modelo "SaaS template" do 21st.dev refeito no CSS do projeto, sem Tailwind, shadcn nem a fonte Poppins (fica Sora/Inter da marca) e sem imagens externas (a CSP só aceita a própria origem). Mantém a estrutura do modelo: barra fixa translúcida com menu no celular, selo no topo, título em degradê, botão claro em degradê e prévia do painel com brilho atrás. O brilho virou degradê CSS e a prévia é uma captura do painel com dados fictícios, legendada "Painel com dados de exemplo". O selo diz "Em fase de testes" e o texto só fala do que já existe (princípio 7). Os links do menu rolam a página sem mexer no endereço, porque o `#` é a rota do painel.
- **Rotas sem login:** `#/` página de entrada, `#/entrar`, `#/criar-conta`, `#/esqueci-senha`, `#/nova-senha?token=`, `#/confirmar-email?token=`. Os dois links de e-mail abrem mesmo com alguém logado no aparelho. Uma rota do painel sem sessão (ex.: sessão vencida em `#/agenda`) mostra o login, como antes.

## Painel no computador e planos Grátis / CRM / Completo (27/10/2026)

- **Pedido do Jandoza:** trazer o visual de dois modelos do 21st.dev ("app-1" e "dashboard with collapsible sidebar") mantendo a identidade da nexo. Entraram **refeitos no CSS do projeto**, como os anteriores: os originais pedem Tailwind, shadcn e recharts, usam fotos do Unsplash e números inventados ("+12% from last month"). Fotos externas e a tag `<style>` que o gráfico do shadcn injeta seriam barradas pela CSP; afrouxar a CSP por causa de visual não vale. Números inventados ferem o princípio 7.
- **Menu lateral recolhível a partir de 1024 px** (`components/Sidebar.tsx`). No celular continua a barra de baixo; as duas nunca aparecem juntas. Recolhido, mostra só os ícones, e o nome de cada item continua lido pelo leitor de tela. A escolha fica só no aparelho (`localStorage`), como o tema.
- **Hoje virou painel do dia:** quatro cartões (horários, esperando você, a fazer, realizados), gráfico dos últimos 30 dias e, no computador, duas colunas: o que pede ação à esquerda, "A fazer" e "O que aconteceu" à direita.
- **Gráfico em SVG próprio** (`components/TrendChart.tsx`), sem biblioteca. Marcados (área cheia) e realizados (linha tracejada) se separam pela forma, não só pela cor. Os números ficam escritos na legenda do dia e numa tabela para leitor de tela. Também aparece em Resultados ("Dia a dia").
- **Série por dia sai do relatório** (`daily` em `/panel/report`): um ponto por dia do período, com zero nos dias vazios, no fuso do negócio. "Marcados" conta pela data em que a cliente marcou; "realizados", pela data do horário, igual aos totais.
- **"O que aconteceu"** (`activity` em `/panel/today`): os 8 últimos eventos de uma lista fechada (cliente nova, horário marcado, remarcado, confirmado, cancelado, realizado, faltou, pediu você, pediu para parar). Só sai tipo, quem fez, data e a cliente; o payload do evento não vai para a tela. A cliente é lida do payload só se for um ID válido e buscada com RLS: cliente de outro negócio vira "Uma cliente". Teste automatizado confere as três coisas.
- **Planos (tela ainda só visual):** Grátis (CRM básico, limite de clientes a definir), CRM (sem limite, resultados, retornos) e Completo (CRM + agenda + robô no WhatsApp). Preços e limites: [A DEFINIR com o Coca]. Hoje todo negócio tem tudo liberado: a trava por plano no servidor é o próximo passo (ver PENDENCIAS.md).

## E13: baixar e excluir os dados de uma cliente (29/10/2026)

- **Onde fica:** no fim da ficha da cliente, seção "Dados da cliente", com "Baixar dados" e "Excluir dados". É a dona quem atende o pedido da cliente; a nexo não mexe nisso sem ela.
- **Baixar dados gera um arquivo `.json`** com tudo o que o negócio guarda sobre a cliente (cadastro, conversas completas, horários com serviço e profissional, etapa, "a fazer", registros de aviso e de "parar" e a lista de acontecimentos). Formato aberto, que dá para ler num editor de texto; um PDF bonito pode vir depois, se a piloto pedir.
- **Excluir anonimiza em vez de apagar a linha.** A cliente perde nome, telefone, etiquetas e anotações, e as conversas, mensagens e "a fazer" dela são apagados de verdade. A linha fica, marcada com `erased_at`, porque os horários passados e as etapas apontam para ela: assim os relatórios (faltas, realizados, novos contatos) continuam certos, como pede o item 9 da seção 3 do `SEGURANCA.md`. Os eventos já guardam só IDs e tipos, então não precisam de limpeza.
- **Horários futuros são cancelados** e voltam a ficar livres, com os lembretes cancelados juntos. Os passados ficam, sem a anotação.
- **Se a cliente mandar mensagem de novo depois**, ela entra como cliente nova: o telefone antigo não existe mais no sistema. Isso inclui o pedido de "parar", que se perde junto. Ver PENDENCIAS.md: [CONFIRMAR COM ADVOGADO/CONTADOR] se dá para guardar só o telefone em lista de bloqueio.
- **Duas confirmações:** na tela, um segundo passo explica o que some e diz que não dá para desfazer; na API, o corpo precisa de `confirm: true`. As duas ações (baixar e excluir) entram na auditoria só com o ID da cliente e as contagens.
- **Backups:** quando a hospedagem existir, a exclusão chega aos backups só quando eles vencerem. Prazo [CONFIRMAR COM ADVOGADO/CONTADOR] (já está na lista para o advogado, item 6).

## E14: folgas e bloqueios (29/10/2026)

- **Onde fica:** botão "Folgas" na Agenda (e em Conta). Uma tela com "Marcar folga ou bloqueio" e a lista dos próximos, cada um com "Remover".
- **Dia todo ou algumas horas.** Dia todo pode ser um período (férias); com horas, é um dia só, para a tela continuar simples. Guardado em UTC a partir do fuso do negócio.
- **Sem profissional = o negócio inteiro fecha.** O seletor "Quem" só aparece quando houver mais de uma profissional.
- **Horários já marcados no período não mudam sozinhos.** Cancelar a cliente sem avisar seria pior: a tela lista quem está marcado, com link para a ficha, para a dona remarcar ou cancelar.
- **Remover apaga de verdade** o bloqueio: não é dado pessoal e não entra em relatório. O motivo é opcional, curto (80 caracteres) e só a dona vê; a tela sugere exemplos que não são de saúde.
- **Limites:** no máximo um ano por bloqueio; período que já passou é recusado.

## E15: mensagens do robô editáveis pela dona (29/10/2026)

- **Onde fica:** Conta → Mensagens do robô. As 41 mensagens aparecem em cinco grupos, na ordem da conversa (primeira mensagem e menu, marcar, remarcar e cancelar, dúvidas/você/"parar", lembretes), cada uma com um nome que a dona entende ("Botão: confirmar", "Horário marcado").
- **Guarda só o que mudou.** Texto vazio ou igual ao padrão volta ao padrão, e o padrão pode melhorar sem apagar o que a dona escreveu. "Voltar ao texto padrão" em cada uma.
- **Regras no `@nexo/core` (`checkMessageOverrides`), com teste:** botão ou item de lista do WhatsApp tem no máximo 20 caracteres; mensagem no máximo 1.024; só as variáveis que o texto padrão usa (`{servico}`, `{data}`, `{hora}`, `{dona}`, `{negocio}`), para nenhuma ficar sem valor; o aviso da primeira conversa precisa continuar dizendo como "parar" (LGPD e regras do WhatsApp). O erro volta com a mensagem certa, que fica marcada na tela.
- **Lembretes:** a tela avisa que, com o WhatsApp oficial, lembrete fora da conversa usa modelo aprovado pela Meta e mudar o texto pede nova aprovação.
- **Textos de cuidado** (antes do horário, saúde) continuam sendo da dona (CLAUDE.md, seção 2): a tela não sugere nenhum.

## E16: regras de etapa criadas pela dona (29/10/2026)

- **Onde fica:** Etapas → Regras automáticas. Uma linha por acontecimento: "Se a cliente **faltou**, colocar em [etapa]". As opções são "Padrão (Agendou)", cada etapa do funil e "Não mudar a etapa".
- **Acontecimentos (lista fechada):** primeira mensagem, viu as dúvidas, marcou, confirmou, foi atendida, foi atendida de novo (2ª vez ou mais), faltou, cancelou, pediu você, pediu para parar. Texto livre ou condição montada pela dona ficam para depois (mais telas, mais erro).
- **Regra da dona vale antes da padrão e pode mover para qualquer etapa**, inclusive para trás ou para "Não seguiu", porque foi escolha explícita dela. A padrão continua só andando para frente. "Não mudar a etapa" desliga a padrão daquele acontecimento. Sem regra própria para "atendida de novo", vale a de "foi atendida".
- **Guardadas como JSON no funil (`pipelines.rules`)**, validadas ao ler e ao salvar (Zod), em vez de tabela nova: são no máximo 10 linhas, sempre lidas junto com o funil, e o RLS da tabela de funis já cobre. Regra que aponta para etapa que não existe mais é ignorada e vale a padrão.
- **Lógica no `@nexo/core` (`classify` com `rules`)**, com teste; a API só lê e grava.

## E17: clientes frequentes, sumidas e faltosas (29/10/2026)

- **Onde fica:** na tela Clientes, botões "Todas · Frequentes · Sumidas · Faltosas". Cada visão diz a regra em uma frase e cada cliente mostra o número que a colocou ali ("5 vezes em 6 meses", "Última vez há 62 dias", "Faltou 2 vezes").
- **Regras fixas na Fase 1 (`SEGMENT_RULES` na API):** frequente = 3+ atendimentos realizados em 180 dias; sumida = já foi atendida, o último atendimento foi há mais de 45 dias e não tem horário marcado; faltosa = 2+ faltas em 180 dias. Os 45 dias pensam na manutenção de cílios (2 a 4 semanas, ver CLAUDE.md, seção 2): passou disso, vale chamar. Ajustar com a piloto; deixar a dona mudar fica para a Fase 2, junto com os retornos (M5).
- **Calculado na hora** (agrupando os horários com RLS), sem tabela nova nem tarefa agendada. Com poucos milhares de horários por negócio, é rápido; se crescer, vira visão materializada.
- **Ordem:** quem mais se encaixa primeiro (mais atendimentos, mais tempo sumida, mais faltas). Busca por nome funciona dentro da visão.
- Cliente excluída (E13) não aparece em nenhuma visão.

## E18: gatilho de fechamento (29/10/2026)

- **Regra:** quando a dona marca "realizado" e a cliente não tem nenhum horário marcado para frente, nasce um "a fazer" **"Oferecer o próximo horário"** para hoje, ligado à cliente. Aparece no Hoje com o nome dela e some quando a dona marca como feito.
- **Não repete:** se já existe um aberto para a mesma cliente, não cria outro; se ela já marcou o próximo, não cria.
- **Por que "a fazer" e não mensagem automática:** mandar mensagem sozinho para oferecer horário, fora da conversa, é marketing e no WhatsApp oficial exige modelo aprovado e cuidado com opt-in. Na Fase 1 a dona decide quando e como chamar (princípio 6, humano no controle). Mensagem automática de retorno entra com o M5 (Fase 2).
- **Sempre ligado na Fase 1.** Ligar e desligar, e o prazo (ex.: oferecer manutenção em 3 semanas), ficam para quando a piloto disser o que faz sentido.

## E19: várias profissionais e acesso da equipe (29/10/2026)

- **Onde:** Conta → Equipe. A primeira profissional é a agenda da dona (criada no assistente) e não pode ser desativada por aqui. Uma profissional nova começa com os serviços e horários da dona; depois a dona ajusta nome, serviços, horários e se ela está atendendo.
- **Robô:** com mais de uma profissional ativa, o passo "profissional" da máquina de estados (que já existia) entra sozinho e só oferece os horários livres de cada uma.
- **Acesso:** a dona cria o acesso pelo e-mail da profissional; o sistema gera uma senha provisória mostrada uma única vez, e a troca é obrigatória no primeiro acesso. Não mandamos e-mail com senha (o provedor de e-mail ainda não existe, e senha por e-mail é pior). A dona repassa por um canal dela.
- **O que a profissional vê:** só Hoje e Agenda, filtrados para os horários dela, e pode marcar realizado ou faltou só nos horários dela. Não vê clientes, conversas, "a fazer", etapas, resultados nem configurações. A ficha da cliente fica fechada para ela na Fase 1; abrir a ficha das clientes que ela atende fica para quando a piloto tiver equipe e pedir (seção A3 do SEGURANCA.md permite).
- **Tirar o acesso:** apaga o login e derruba as sessões na hora; a agenda e o histórico dela continuam.
- **Suposição:** a piloto hoje trabalha sozinha (CLAUDE.md, seção 2). A tela existe para as amigas donas de estabelecimento com equipe, sem atrapalhar quem é sozinha.

## E20: avisos para a dona e prazo do próximo horário (29/10/2026)

- **O que vira aviso:** só o que a cliente fez sozinha pelo WhatsApp (marcou, remarcou, cancelou) e o pedido de falar com a dona. O que a dona fez no painel não avisa, porque ela já sabe.
- **Onde aparece:** (1) no topo do painel aberto, com botão "Ver"; (2) notificação do aparelho, se a dona ligar em Conta → Avisos neste aparelho e o painel estiver em segundo plano; (3) e-mail, desligado por padrão.
- **Sem dado da cliente fora do painel:** notificação e e-mail dizem só "uma cliente", o serviço, o dia e a hora. Notificação aparece na tela bloqueada e e-mail sai do sistema; quem é a cliente fica no painel, atrás do login (coletar e espalhar o mínimo).
- **E-mail é melhor esforço:** sai depois do commit, não segura a resposta para a cliente e falha só vai para o log. Em produção fica desligado até o provedor de e-mail ser escolhido; a tela avisa isso.
- **Fato:** notificação com o painel totalmente fechado precisa de Web Push (service worker + chaves VAPID). Fica para depois; hoje a notificação só aparece com o painel aberto em alguma aba.
- **Aviso pelo WhatsApp da dona:** entra com a Cloud API (mensagem de modelo aprovada), como já estava previsto.
- **Prazo do "oferecer o próximo horário":** configurável em Conta → Avisos (padrão: no mesmo dia; desligável). A piloto pediu 10 dias (29/10/2026). O "a fazer" só aparece em Hoje no dia do prazo e fecha sozinho se a cliente marcar antes.
- **Uma conexão de tempo real só:** as telas dividem a mesma conexão com o servidor em vez de abrir uma cada.

## Etapas em quadro (29/10/2026)

- **Pedido do JP:** a tela de Etapas não agradava visualmente. Escolheu "quadro em colunas, mais limpo" entre duas opções.
- **Como ficou:** todas as etapas numa linha, com a mesma altura. No computador dividem a largura; no celular deslizam para o lado, com atalhos por etapa no topo. "Não seguiu" fica no fim, separada e tracejada, como saída do funil.
- **Cartão:** nome, há quanto tempo está na etapa e o próximo horário (se tiver). Um botão leva para a próxima etapa com um toque; o "⋯" abre as outras etapas. No computador também dá para arrastar. O seletor de formulário saiu.
- **Coluna vazia:** diz quem vai aparecer ali, pela chave fixa da etapa (o nome a dona pode trocar).
- Só tela e leitura: a API do quadro passou a mandar `key`, `kind`, `since` e `nextAt`. Nada mudou em regra nem no banco.

## Lembretes por mensagem de modelo e trava por plano (06/11/2026)

- **Mensagem de modelo:** fora da janela de 24 h o lembrete sai pelos modelos `lembrete_horario_24h` e `lembrete_horario_1h`, com o texto padrão do robô e as variáveis numeradas. Os botões são de resposta rápida e voltam pelo webhook com o mesmo retorno do lembrete normal, então o robô não muda.
- **Ligado por configuração** (`WHATSAPP_REMINDER_TEMPLATES`), desligado por padrão: modelo não aprovado faria a Meta recusar o envio. Vale para todos os negócios do servidor; na Fase 1 há um número só. Com vários números, vira opção por negócio.
- **O texto editado pela dona** vale só dentro da janela de 24 h; o modelo é o texto aprovado na Meta.
- **Planos:** Grátis (clientes, ficha, etapas, "a fazer"), CRM (+ resultados) e Completo (+ agenda, folgas, robô e lembretes). A divisão é a do Jandoza (27/10/2026); o que entra em cada um pode mudar com o Coca, num lugar só (`packages/core/src/plans/features.ts`).
- **Quem trava é o servidor:** rotas marcadas com `@RequiresFeature` dão 403 com aviso claro. Sem o robô no plano, a mensagem da cliente fica registrada e o robô não responde (como uma conversa passada para a dona). Sem lembretes, o lembrete é cancelado. A tela só esconde o que o plano não tem.
- **Negócios que já existiam** viraram Completo (o antigo BASIC), então nada muda para eles. Recurso liberado à parte (feature flag) soma ao plano.
- **Quem troca o plano:** o admin nexo, na lista de negócios. Vai para a auditoria do negócio. Cobrança e troca pela própria dona ficam para quando houver provedor de pagamento.

## Três CRMs sob medida e o layout novo, fase 1 (06/11/2026)

- **Ideia do JP:** a nexo vende três CRMs por assinatura, feitos sob medida. O básico é este sistema, no layout de um CRM de referência que o JP mandou (46 telas). O mais caro segue o mesmo molde com mais módulos. O do meio ainda não está definido. Plano em fases no documento "Plano: três CRMs da nexo no layout novo" e em ROADMAP.md.
- **Um código só.** O sob medida é configuração (plano, recursos, etapas, textos e, no plano caro, a marca), não uma cópia do código por cliente. A trava por plano (`packages/core/src/plans/features.ts`) é o ponto de partida.
- **Cópia:** copiamos layout, organização das telas e fluxos. Nome, logo, textos, ícones próprios e a persona da assistente deles não entram. Os textos do tour são nossos.
- **Fase 1 (molde):** em cima do PR #30. Barra de cima com a bússola (tour da tela), o sino e a conta. O sino mostra a mesma lista de "O que aconteceu" do Hoje (`/panel/today`), com um ponto quando chega aviso novo com o painel aberto; não guarda nada novo no servidor. Fica escondido para a profissional da equipe, como os avisos.
- **Tour guiado** (`lib/tours.ts`, `components/Tour.tsx`): passos por tela (Hoje, Agenda, Clientes, Etapas, Resultados); telas sem tour próprio usam o geral. Abre sozinho uma vez por aparelho (guardado no `localStorage`, como o tema) e nunca durante a entrada do admin nexo. Passo cujo alvo não está na tela aparece no meio. É diálogo: Esc fecha, o foco fica dentro e volta para onde estava. No celular, o cartão fica preso embaixo.
- **Nex, guia de uso:** nome e foto escolhidos pelo JP em 06/11/2026 ("por enquanto"). A foto veio numa tira com 7 variações e fundo xadrez desenhado; usamos a primeira, sem o fundo, em círculo Lilás (`assets/nex.webp`; original em `nexo/CRM/assistente/` na pasta do projeto). Nesta fase o Nex não usa IA: os atalhos abrem a tela e o tour dela. A pergunta livre com Gemini é a fase 5, só sobre como usar o sistema e sem dado de cliente. Isso abre uma exceção ao "IA só em plano pago" (princípio 5): o guia de uso não toca em dado do negócio.

## Layout novo, fase 2: CRM em quadro e metas (06/11/2026)

- **Nome:** a tela continua "Etapas" no menu (glossário da seção 5); "CRM" é palavra técnica para a dona.
- **Valor no quadro:** o preço do serviço do próximo horário de cada cliente (`valueCents` e `nextService` em `/panel/pipeline`). A coluna soma os seus, e o topo mostra o "previsto nos próximos horários" das etapas em andamento ("Não seguiu" fora). Serviço sem preço não soma. Não criamos campo de valor por cliente: no salão, o valor vem do serviço.
- **Quadro ou Lista:** a lista tem uma linha por cliente com a etapa num seletor. A escolha fica no aparelho. A busca por nome ou telefone filtra os cartões nos dois modos.
- **Nova cliente pelo quadro:** cliente cadastrada pela tela passa a entrar no quadro, na primeira etapa (`ensureDeal` em `createContact`). Antes só entrava quando acontecia algo com ela.
- **Metas do mês** (Resultados): atendimentos realizados e faturamento, guardados em `tenants.goals` (migração `20261106200000_metas`, só soma coluna). Faturamento = preço do serviço dos realizados no mês, no fuso do negócio. Só a dona vê e muda; segue a trava do plano de Resultados.

## Layout novo, fase 3: Conversas (06/11/2026)

- **Tela Conversas** (menu Atendimento): lista à esquerda e conversa aberta à direita no computador; no celular, uma coisa de cada vez, com "Voltar". Responder usa a mesma rota da ficha (pausa o robô; 24 h do WhatsApp continuam valendo) e "Devolver para o robô" também.
- **Abas próprias** em vez de copiar as do sistema de referência: Abertas, Esperando você (robô pausado, a cliente pediu a dona ou a dona assumiu), Novas (clientes que chegaram nos últimos 7 dias) e Arquivadas. "Minhas" não faz sentido com uma pessoa só no atendimento.
- **Arquivar** (`conversations.archived_at`, migração `20261106210000_conversas_arquivadas`): só tira da lista, não apaga. Mensagem nova da cliente tira do arquivo sozinha.
- **Rotas:** `GET /panel/conversations?tab=&q=`, `GET /panel/conversations/:id` (últimas 100 mensagens) e `POST /panel/conversations/:id/archive`. Só a dona; sem trava de plano, como a ficha. Cliente com dados excluídos (LGPD) não aparece.
- O aviso "Uma cliente quer falar com você" agora leva para Conversas.
- Com a Meta travada, a tela funciona com o simulador; com clientes reais, depois que a conta da Meta liberar.

## Layout novo, fase 4: Suporte e painel da nexo (06/11/2026)

- **Lado do negócio** (menu Conta → Suporte; no celular, pela tela Conta): abrir chamado com assunto (lista fechada), resumo e o que aconteceu; lista com a situação escrita (Com a nexo, Respondido, Resolvido); conversa do chamado; "Marcar como resolvido". Escrever de novo reabre. Só a dona (e o admin numa entrada registrada); a profissional da equipe não vê.
- **Aviso:** resposta da nexo acende o ponto do sino e aparece no topo dele ("A nexo respondeu seu chamado"), com aviso em tempo real (`support.updated`). O aviso não leva o texto, só o id.
- **Painel da nexo** (admin, com 2FA): Negócios | Suporte. Filtros Esperando a nexo, Esperando a dona, Resolvidos e Todos, com o nome do negócio pelo diretório. Responder, resolver e reabrir.
- **Banco** (`support_tickets` e `support_messages`, migração `20261106220000_suporte`): `tenant_id` e RLS forçado como o resto. A política aceita o negócio da sessão ou `app.support_admin = on`, que só o `SupportService` liga, dentro da transação do painel da nexo. Assim o admin lê os chamados sem abrir nenhuma outra tabela do negócio. Sem DELETE para a aplicação (histórico do atendimento).
- **Privacidade:** o formulário pede para não colocar dado de cliente. O chamado é conversa entre o negócio e a nexo, não dado do cliente final.
- **Em aberto:** e-mail para a nexo quando chega chamado novo depende do provedor de e-mail de produção (PENDENCIAS.md, item do provedor).

## Layout novo, fase 5: Nex com pergunta livre (06/11/2026)

- **O que faz:** a dona escreve a dúvida no Nex ("como fecho um dia de folga?") e recebe o caminho na tela. Só sobre como usar o painel; fora disso, o Nex manda abrir um chamado. Os atalhos e os tours continuam.
- **Provedor:** Gemini pela API REST (`generateContent`), atrás de `AiProvider` (`apps/api/src/assistant/ai-provider.ts`). Trocar de modelo ou de provedor não mexe no resto. Modelo padrão `gemini-3.1-flash-lite` (o mais barato da camada gratuita, segundo artigo de terceiros; confirmar no AI Studio) e configurável em `GEMINI_MODEL`.
- **Sem chave, sem IA:** sem `GEMINI_API_KEY` a caixa de pergunta nem aparece e a rota responde 503. Nada muda para quem não liga.
- **Privacidade (fato, termos do Gemini de 28/04/2026):** na camada gratuita o Google pode usar o que é enviado para melhorar produtos e pessoas podem ler; os termos pedem para não mandar dado pessoal ou sensível, exigem 18 anos e não permitem a camada gratuita para quem atende usuários no Espaço Econômico Europeu, Suíça ou Reino Unido. Por isso:
  - vai só a pergunta da dona e um manual fixo das telas (`manual.ts`), nunca dado do negócio ou das clientes;
  - antes de sair, o servidor troca e-mails e sequências de 8 dígitos ou mais (telefone, CPF) por `[e-mail]` e `[número]`;
  - a tela avisa para não escrever nome, telefone ou dado de cliente e que a pergunta vai para o Google;
  - o histórico mandado junto é só a conversa daquela janela (até 4 falas), que some ao recarregar. Nada do texto é guardado no banco.
- **Limite e custo:** `NEX_DAILY_LIMIT` respostas por negócio por dia (padrão 30). Cada chamada fica em `ai_usage` (migração `20261106230000_nex_uso`): negócio, provedor, modelo, tokens e resultado (`ok`, `limit`, `provider_limit`, `error`), sem o texto. RLS por negócio. Serve para medir o custo quando passar para a camada paga.
- **Exceção ao princípio 5** ("IA só em plano pago"), já anotada na fase 1: o guia de uso não toca em dado do negócio e custa zero na camada gratuita. Se o Google mudar a camada gratuita, o Nex volta a só atalhos tirando a chave.
- **Em aberto:** criar a chave da nexo no AI Studio (conta de quem?) e decidir se, com clientes pagantes, passamos para a camada paga (os dados deixam de ser usados para treino). Anotado em PENDENCIAS.md.

## Layout novo, fase 6: Configurações (06/11/2026)

- **Uma tela Configurações** (rota `/conta`, ícone do alto e item do menu lateral) junta a conta da dona e as configurações do negócio, em três grupos: Você (Meu perfil e segurança), Negócio (Dados do negócio, Equipe, Mensagens do robô, Avisos, Folgas e bloqueios) e nexo (Plano e assinatura, Suporte). No computador, o menu fica ao lado de todas essas telas; no celular, aparece em lista na tela Configurações e cada tela mantém o "Voltar". As telas de cada item não mudaram.
- **"Mensagens do robô"** continua com esse nome em vez de "modelos de mensagem" do sistema de referência: é o que a dona entende, e "modelo" já tem outro sentido (o modelo aprovado na Meta).
- **Meu perfil:** a dona troca o nome que aparece no painel (`POST /auth/profile`, 2 a 80 letras, vai para a auditoria). O e-mail é o login e não muda pela tela: troca de e-mail precisa de confirmação no endereço novo, e fica pelo Suporte até ter pedido real.
- **Segurança:** trocar a senha (já existia; derruba os outros aparelhos), ver quantos outros aparelhos estão com o painel aberto e "Sair dos outros aparelhos" (`POST /auth/sessions/revoke-others`, mantém a sessão atual, vai para a auditoria). Durante a entrada controlada do admin nexo essas rotas dão 403: a nexo não mexe na conta da dona.
- **Duas etapas (2FA):** já é obrigatória para o admin nexo desde a fase 1 (código do aplicativo autenticador no login). Para a dona fica para depois: precisa de tela de ativação com QR code e de um jeito de recuperar o acesso se ela perder o celular. A tela só mostra "ligada" para quem já tem.

## Cores das etapas (09/11/2026)

- **Pedido do JP:** o quadro de Etapas estava apagado, principalmente no modo escuro (todas as etapas em tons de roxo). O de referência usa uma cor bem diferente por etapa.
- **Exceção ao guia de marca (só nas etapas):** além de Azul Elo e Roxo Nexo, entram âmbar, verde e ciano como cores de situação, no ponto, na linha do título, no contador e num fundo bem leve no topo da coluna. Cada cor tem versão mais clara no modo escuro. O nome da etapa vem sempre junto (nada só por cor). Botões, destaques e o resto do painel seguem a paleta. A confirmar com os sócios; voltar atrás é trocar cinco variáveis em `.board` (App.css).

## Dois planos, página inicial e demonstração (09/11/2026)

- **Dois planos** (JP, 09/11/2026): Básico (este painel) e Premium (em construção). O plano do meio saiu. Nome definitivo do Premium e preços: **[A DEFINIR]** com o Coca. A página mostra "Valor em breve" até lá.
- **Página inicial:** nova seção Planos com os dois cartões. O Básico lista o que já existe; o Premium lista só o que está planejado, com o aviso "Em construção". Botões "Ver a demonstração" no topo e "Demo" no menu e no cartão do Básico. A imagem do painel foi trocada pela tela nova (dados fictícios da demo).
- **Demonstração sem servidor** (`#/demo`, `apps/web/src/lib/demo`): o painel inteiro roda no navegador com um estúdio e clientes fictícios, todos marcados "(demo)" e com telefones de DDD 00. A função `api()` responde na memória quando a demo está ligada (sessionStorage, só naquela aba). Tudo pode ser mexido e nada é salvo: recarregar recomeça. Cada visitante tem a própria cópia, então ninguém vê o que o outro fez, e não há custo de servidor.
- **Nada sai da demo:** sem tempo real, sem WhatsApp, sem e-mail; o Nex fica só com os atalhos (nada vai para o Google); chamados de suporte ficam na memória; criar acesso da equipe, trocar senha e excluir dados de cliente dão aviso.
- **Faixa fixa** "Demonstração com dados fictícios" com "Ver o tour", "Criar conta" e sair (princípio 7: demo identificado como demo). O **tour geral da demo** passa por Hoje, Agenda, Conversas, Clientes, Etapas e Resultados e abre sozinho ao entrar.
- **Manutenção:** a demo imita as respostas da API. Quando uma rota mudar de formato, ajustar `lib/demo/server.ts`; o teste `Demo.test.tsx` e a varredura das telas pegam o grosso.

## Premium, fase P1: planos, papéis e segurança (09/11/2026)

- **Escopo do Premium (JP, 09/11/2026):** tudo o que o sistema de referência tem, menos o Meu Dia (e o que vive nele: Cockpit, Finanças, Biblioteca, Workspace). Igual em funções, telas e fluxos; nomes, textos, ícones, logo e cores são da nexo. Plano em 8 fases (P1 a P8) no documento "Plano Premium do nexo CRM".
- **Planos no banco:** entra `PREMIUM`. `COMPLETE` passa a ser o Básico. `FREE` e `CRM` ficam sem uso até sair (não há negócio neles). O Premium libera o recurso `team_roles`; os próximos recursos do Premium entram na mesma lista.
- **Papéis:** dono (`OWNER`), gestor (`MANAGER`), consultor (`CONSULTANT`) e profissional (`STAFF`, a de antes). Gestor e consultor só no Premium; se o negócio voltar para o Básico, eles param de entrar e nada é apagado. O acesso continua ligado a uma pessoa da Equipe.
- **Acessos por papel** (Configurações → Acessos, só o dono): três áreas que o dono liga e desliga por papel: Resultados e metas, Configurações do negócio e Dados pessoais das clientes (baixar e apagar). Padrão: gestor com tudo; consultor só com Resultados; profissional sem nenhuma (vê só a própria agenda). O dia a dia (Hoje, Agenda, Conversas, Clientes, Etapas, Suporte, Nex) é de gestor e consultor sempre. Equipe, Acessos e Plano são só do dono. As áreas do sistema de referência (Financeiro, RH) não existem aqui; trocamos pelas que existem no nosso painel.
- **Onde trava:** no servidor, no `TenantGuard` (`@RequiresAccess(área)` e `@OwnerOnly()`), consultando o plano e as regras do negócio a cada pedido. A tela só esconde.
- **Verificação em duas etapas para o painel:** qualquer pessoa do negócio liga em Meu perfil e segurança (chave para digitar no app autenticador ou link que abre o app no celular; confirma com um código). Com 2FA ligado, o login pede o código. No Premium, o dono pode **exigir** de dono e gestores: quem não ligou só vê a tela de ligar até ligar. Para exigir, o dono precisa ter o próprio ligado (senão se trancaria para fora). Enquanto o negócio exige, dono e gestor não conseguem desligar. Precisa da `FIELD_ENCRYPTION_KEY` no servidor; sem ela, a tela avisa que não está disponível.
- **Ficou para depois:** QR code na tela de ligar (hoje é a chave ou o link do app) e recuperação se a pessoa perder o celular (hoje: chamado no Suporte; falta a ferramenta do admin para desligar o 2FA de alguém, com auditoria).

## Premium, fase P2: CRM completo (09/11/2026)

- **Recurso novo `crm_plus`** no plano Premium. O quadro do Básico continua igual; no Premium a tela Etapas ganha funis, campanhas, campos próprios, valor, responsável, previsão, exportar e Minhas tarefas. Trava no servidor (`PlanGuard`) em todas as rotas `/panel/crm/*`.
- **Vários funis:** o funil principal é o de antes e é o único que o robô e as regras automáticas mexem. Funil novo nasce com o modelo padrão (Novo contato, Qualificado, Orçamento, Negociação, Fechado, Perdido) e chances 10/30/50/70/100/0. O dono renomeia, reordena, acrescenta e tira etapas; etapa que já teve atendimento não sai (mover antes), e funil que já teve atendimento não é apagado (fica guardado). O principal nunca sai.
- **Uma cliente, um atendimento em aberto por funil.** Atendimento criado pelo CRM num funil extra não cria cartão no principal; se a cliente escrever pelo WhatsApp depois, o robô abre o do principal, como sempre.
- **Valor:** o que a equipe escrever no atendimento; sem valor escrito, vale o preço do serviço do próximo horário (como no Básico).
- **Previsão:** soma em aberto e previsão pesada pela chance da etapa (0 a 100, o dono muda em Editar funil), por mês da previsão de fechamento. Etapas de saída (Fechou, Não seguiu) não entram. Conta em `@nexo/core` (`forecast`), testada.
- **Responsável:** um login da equipe. Sem chave estrangeira no banco (o login pode sair); o servidor confere que é do mesmo negócio, e quando o dono tira o acesso de alguém, os atendimentos e tarefas dessa pessoa ficam sem responsável.
- **Campanhas:** nome, por onde, datas, verba e funil (existente, nenhum, ou um funil novo criado na hora, como o assistente do sistema de referência). Mostram quantos atendimentos e quantos fecharam. Arquivar em vez de apagar.
- **Campos próprios:** texto, número, data ou lista de opções (até 20). O tipo não muda depois de criado. Tirar o campo some da tela; o que já foi preenchido fica guardado no atendimento.
- **Minhas tarefas:** ligar, retorno, reunião ou a fazer, com data e responsável; agrupadas em Atrasadas, Hoje, Próximas e Sem data; Minhas ou Da equipe; Abertas ou Feitas (dá para reabrir). O dono também vê as sem responsável (as que o sistema cria sozinho).
- **Quem pode o quê:** dono, gestor e consultor usam o quadro, criam e editam atendimentos e tarefas. Mexer em funis, campanhas e campos é da área Configurações. Exportar (planilha com telefone) é da área Dados pessoais e fica na auditoria (`crm.exported`). A planilha usa `;` e protege contra fórmula (célula que começa com `=`, `+`, `-`, `@`).
- **Ficou para depois:** importar planilha de leads, formulário de captura da campanha e primeira mensagem automática da campanha (o assistente do sistema de referência cria os três; aqui cria só o funil). Dependem do canal real do WhatsApp e de página pública; vão para a P8 ou depois.

## Premium, fase P3: Contatos e Carteira de clientes (09/11/2026)

- **Recurso novo `contacts_plus`** no Premium: importar e exportar clientes e a tela **Carteira**.
- **Importar:** planilha CSV (`;` ou `,`, com ou sem cabeçalho; acha as colunas Nome, Telefone e Etiquetas pelo nome). Primeiro a **conferência**, que não salva nada: cada linha aparece como Nova, Já cadastrada, Repetida (mesmo telefone mais acima na planilha) ou Não entra (sem nome ou telefone inválido). Só depois a pessoa confirma. O servidor confere a planilha de novo ao salvar (não confia no que a tela mandou). Duplicado é pelo telefone, já normalizado com 55. Novas entram com origem "Planilha", no funil principal, primeira etapa. Já cadastradas não mudam, a não ser somar as etiquetas novas (se a pessoa deixar marcado). Até cerca de 1.500 por vez (limite de tamanho do pedido); maior que isso, dividir.
- **Exportar clientes:** planilha com nome, telefone, etiquetas, origem, etapa, atendimentos realizados, último atendimento, se não quer mensagens e desde quando. Clientes excluídas a pedido não saem. Fica na auditoria (`contacts.exported`).
- **Quem pode:** importar e exportar são da área Dados pessoais (dono e gestor por padrão). A Carteira todo mundo do dia a dia vê; as regras dela são da área Configurações.
- **Carteira:** só quem já foi atendida (pelo menos um "realizado"). Situação: **Em dia** (tem horário marcado ou voltou dentro do costume), **Atenção** (passou do intervalo médio dela vezes 1,25, ou de 30 dias para quem veio uma vez só), **Em risco** (mais de 45 dias, a "sumida" da piloto) e **Perdida** (mais de 90 dias). Os três números o negócio muda. Mostra também quantas vezes veio, quanto já gastou (preço dos serviços realizados) e de quanto em quanto tempo costuma voltar. Conta em `@nexo/core` (`portfolioStatus`), testada.
- **Nome:** "Carteira" para não confundir com "Clientes", que continua sendo a lista de todo mundo que falou com o negócio.

## Premium, fase P4: Painéis e painel geral no Hoje (09/11/2026)

- **Recurso novo `dashboards`** no Premium: tela **Painéis** (em Gestão) e o **Painel geral** no topo do Hoje. Os dois seguem a área Resultados dos Acessos.
- **Período:** semana (segunda a domingo), mês ou trimestre do calendário, no fuso do negócio, até hoje; cada número vem com a variação em relação ao período anterior do mesmo tipo. Filtros por funil e por responsável.
- **Indicadores:** novos contatos, atendimentos novos, fechados (e valor), conversão (fechados sobre fechados + não seguiram), realizados, faturamento (preço dos serviços realizados), ticket médio e faltas. "Fechado" é o atendimento que foi para uma etapa de tipo Fechou no período; "não seguiu", para uma etapa de saída. Realizados, faturamento e faltas vêm da agenda e não mudam com o filtro de responsável (a agenda é por profissional, não por responsável do atendimento).
- **Metas por período:** novos contatos, fechados, realizados e faturamento, separadas para semana, mês e trimestre. A meta do mês é a mesma da tela Resultados do Básico (mudar uma muda a outra).
- **Funil de conversão:** dos atendimentos que entraram no funil escolhido no período, quantos chegaram a cada etapa (pela etapa atual e pelo histórico de mudanças). Etapas de saída ficam fora. Conta em `@nexo/core` (`conversionFunnel`), testada.
- **Por responsável** e **previsão mensal** (a mesma conta da P2, somando os funis).
- **Modo TV:** tela cheia escura com os números grandes, metas e funil; atualiza sozinho a cada minuto; sai no botão ou no Esc.
- **Painel geral no Hoje:** receita do mês, previsão de receita (todos os funis), chamados de suporte abertos, quantos estão em cada etapa do funil principal e a previsão dos próximos meses.
- **Celular:** com mais de 6 seções (Premium), a barra de baixo rola para o lado em vez de espremer os nomes.

## Premium, fase P5: Chat interno da equipe (10/11/2026)

- **Recurso novo `team_chat`** no Premium: tela **Chat** (grupo Equipe). Toda a equipe usa, inclusive a profissional (STAFF). A nexo, numa entrada de suporte, **não entra**: é conversa interna do negócio (o servidor barra e o menu esconde).
- **Canais:** de toda a equipe. O **Geral** nasce sozinho na primeira vez (chave fixa, então não duplica) e não pode ser arquivado. Qualquer pessoa cria canal (nome de 2 a 40 letras, sem repetir); arquivar é de quem criou, da dona ou do gestor. Arquivar só tira da lista: as mensagens ficam.
- **Conversas diretas:** entre duas pessoas; só elas veem (quem participa fica em `chat_reads`; para a terceira pessoa a conversa "não existe", resposta 404). A mesma dupla sempre cai na mesma conversa.
- **Mensagens:** texto de até 2.000 letras, de 50 em 50 ("Ver mensagens anteriores"). Enter envia, Shift+Enter quebra linha. Só quem escreveu apaga; o texto sai e fica "Mensagem apagada" (o banco não deixa apagar a linha: `REVOKE DELETE`).
- **Não lidas:** contador por canal e conversa (mensagens de outras pessoas depois da última leitura). Abrir a conversa marca como lida.
- **Tempo real:** aviso novo `chat.updated` (só o id da conversa, sem texto) pelo mesmo canal SSE do painel; lista e conversa aberta atualizam sozinhas.
- **Isolamento:** tabelas `chat_channels`, `chat_messages` e `chat_reads` com `tenant_id`, RLS forçado e chaves compostas. Teste automatizado garante que um negócio não vê nem escreve no chat do outro.
- **Fora desta fase:** anexos, reações, menções e busca no chat. Ficam para quando houver pedido real.

## Premium, fase P6: Wiki do negócio (10/11/2026)

- **Recurso novo `wiki`** no Premium: tela **Wiki** (grupo Equipe). Toda a equipe lê, inclusive a profissional; **só a dona e o gestor escrevem** (artigos, categorias e anexos). A nexo, numa entrada de suporte, não entra.
- **Artigos:** título (até 120 letras), texto (até 50 mil letras), categoria opcional e "fixar no topo". Lista mostra fixados primeiro e depois os mais recentes, com quem atualizou por último. **Arquivar** tira da Wiki, mas o artigo fica no banco (`REVOKE DELETE`).
- **Texto:** formato simples escrito pela barra do editor (título de seção, subtítulo, negrito, itálico, listas, destaque, link) com "Ver como fica". A conta fica em `@nexo/core` (`parseDoc`, testada) e a tela desenha cada bloco com elementos próprios: **HTML do texto nunca vira HTML** e link só abre http(s), mailto ou telas do painel. Para isso o painel passa a usar o `@nexo/core` (já era construído antes em todo lugar).
- **Categorias:** criar, renomear e tirar. Tirar a categoria não apaga artigo: eles ficam sem categoria.
- **Busca:** por título e texto (sem diferenciar maiúscula); quem tem o termo no título vem antes; mostra um trecho do texto em volta do termo.
- **Anexos:** imagem (PNG, JPG, WEBP, GIF), PDF, texto (TXT, CSV) e Office (DOCX, XLSX, PPTX), **até 5 MB cada**. O tipo é conferido pelo conteúdo, não só pelo nome (`checkWikiFile`); SVG e HTML ficam fora porque podem levar script. Imagem abre na página e pode entrar no texto; o resto sempre baixa (`attachment`, `nosniff`). Guardados no próprio Postgres (sem serviço de arquivos novo, custo zero na Fase 1). Limite provisório de **100 MB de anexos por negócio** até o Coca definir limites por plano. Remover anexo só marca como removido (o arquivo fica no banco; política de limpeza **[A DEFINIR]**).
- **Upload:** corpo cru (`application/octet-stream`) só na rota de anexo, com limite de tamanho no próprio leitor do corpo; as outras rotas continuam só com JSON.
- **Isolamento:** `wiki_categories`, `wiki_articles` e `wiki_attachments` com `tenant_id`, RLS forçado e chaves compostas; teste automatizado de vazamento entre negócios (artigo, anexo, categoria e envio).
- **Fora desta fase:** histórico de versões, comentários e editor visual (sem marcação). Ficam para quando houver pedido real.

## Premium, fase P7: Quadro branco (10/11/2026)

- **Recurso novo `whiteboard`** no Premium: tela **Quadro branco** (grupo Equipe). Toda a equipe abre e desenha, inclusive a profissional. Arquivar é de quem criou, da dona ou do gestor; arquivado sai da lista e fica no banco. A nexo, numa entrada de suporte, não entra.
- **Biblioteca pronta x quadro nosso (fato):** no plano a sugestão era usar uma biblioteca de código aberto. Testamos a mais conhecida (Excalidraw 0.18.1, licença MIT): ela traz **9 alertas de segurança altos** em dependências (mermaid, lodash-es, nanoid), e o CI falha em alerta alto (`npm audit --audit-level=high`). Ela também carrega 14 MB de fontes de fora do nosso domínio, o que a política de segurança do painel (CSP) bloqueia. **Decisão:** quadro próprio em SVG, sem dependência nova, nas cores da marca. Se o JP preferir a biblioteca, dá para trocar quando ela corrigir as dependências.
- **Ferramentas:** selecionar e mover, arrastar o quadro (mão), retângulo, círculo, seta, linha, texto (3 tamanhos), lápis e imagem. Cores da paleta da nexo (7), três espessuras e "preencher" nas formas. Desfazer e refazer (Ctrl+Z, Ctrl+Shift+Z), apagar (Delete), atalhos por letra, zoom (botões e Ctrl+roda) e "mostrar o quadro inteiro". Funciona com dedo no celular (arrastar o fundo move o quadro).
- **Salvar:** sozinho, logo depois de cada mudança ("Salvando…" e "Salvo"). Cada salvamento sobe a **versão**; se outra pessoa salvou antes, o servidor recusa (409) e a tela avisa, em vez de apagar o trabalho da outra pessoa. Quem está só olhando recebe a versão nova sozinho (aviso `board.updated`, só com o id).
- **Conferência no servidor:** `checkBoard` (`@nexo/core`, testada) aceita só os tipos conhecidos, cores da paleta, tamanhos da lista e números dentro de limites; descarta qualquer campo a mais. Limites: 2.000 itens e 50 mil pontos de lápis por quadro, 2.000 letras por texto. O desenho vai como corpo cru (até 3 MB) só na rota de salvar.
- **Imagens:** PNG, JPG, WEBP ou GIF até 5 MB, conferidas pelo conteúdo (sem SVG). Ficam no Postgres (`board_files`) e só podem ser usadas no quadro onde foram enviadas.
- **Isolamento:** `boards` e `board_files` com `tenant_id`, RLS forçado e chaves compostas; teste automatizado de vazamento entre negócios.
- **Fora desta fase:** edição ao mesmo tempo com cursor das outras pessoas, modelos prontos de quadro, exportar como imagem e mapa mental automático.

## Premium, fase P8: Marca, domínio próprio, modelos de mensagem e demo do Premium (10/11/2026)

- **Marca:** logo (PNG, JPG ou WEBP, até 1 MB, conferida pelo conteúdo do arquivo), cor dos botões e destaques e fonte do painel (Padrão, Clássica ou Do aparelho). A cor só é aceita com contraste de pelo menos 4,5:1 com o texto branco (regra de acessibilidade da seção 11), conferido na tela e no servidor. O "feito pela nexo" continua no rodapé.
- **Domínio próprio:** a dona cadastra o endereço e prova que é dela com um registro TXT (`_nexo-verificacao.<domínio>`). Só domínio verificado mostra a marca na tela de entrada, por uma função do banco que devolve apenas o negócio daquele domínio. **Fato:** ligar o endereço no ar depende da hospedagem (certificado e apontamento), que ainda é **[A DEFINIR]**; a tela diz isso sem prometer prazo.
- **Modelos de mensagem:** WhatsApp e e-mail, com campos `{nome}`, `{primeiro_nome}`, `{negocio}`, `{servico}`, `{data}` e `{hora}`. Campo desconhecido trava o salvar. Os de WhatsApp aparecem em "Usar modelo" na resposta das Conversas e da ficha, já preenchidos com a cliente e o próximo horário; o que não se sabe vira `___`. O painel não manda e-mail para clientes, então o de e-mail é copiado com os espaços `___` para completar (sem dados de exemplo no texto copiado).
- **Quem mexe:** dono e quem tem a área Configurações; o resto só lê os modelos.
- **Demo do Premium:** botão "Demo do Premium" na página inicial (`#/demo-premium`). O mesmo negócio fictício da demo do Básico, com tudo do Premium ligado e dados marcados "(demo)": CRM, painéis, carteira, chat, Wiki, quadro, marca e modelos. Nada sai do navegador; enviar arquivo e ligar domínio avisam que não funcionam na demo.
- **Correção:** na demo, tocar numa cliente ou conversa não abria a ficha (a rota só aceitava ids do servidor). Agora aceita também os ids da demo.
- **Página inicial:** o Premium passou de "Em construção" para "Em teste", com a lista do que ele tem. Preço continua **[A DEFINIR com o Coca]**.

## Visual de vidro em todo o painel (11/11/2026)

- **O quê:** o painel inteiro ganhou o visual do "adjustable glass dashboard" do 21st.dev, pedido do JP: fundo colorido com a paleta, barra de cima e menu lateral flutuantes em vidro, uma moldura de vidro grande em volta do conteúdo, cartões translúcidos sem borda dura, abas e campos em vidro, barra de baixo do celular como doca flutuante, janelas (avisos, Nex, tour, painel lateral) em vidro e entrada suave das telas. **Nenhuma função mudou**, só o visual.
- **Primeira versão, no mesmo dia:** começou só com cartões translúcidos e cobertura de 86%. O JP viu no localhost e achou igual ao de antes, então virou o redesenho completo.
- **Origem e licença (fato):** o componente enviado é um painel financeiro com Tailwind, shadcn e GSAP, e o texto não declara licença. **Nenhum código foi copiado.** É CSS e TS próprios (`styles/glass.css`, `lib/glass.ts`, `components/GlassAdjust.tsx`, `components/GlassControls.tsx`), sem dependência nova. A animação de entrada é CSS, sem GSAP.
- **Marca:** fontes Sora e Inter (o modelo usa Segoe UI); só cores da paleta; roxo continua só em destaque (menu ativo, botões, cartão "Esperando você"). Fundo é degradê da paleta, sem foto de banco de imagem.
- **Ajuste:** botão "Ajustar vidro" na barra de cima (a partir de 640 px), como no modelo, e o mesmo ajuste em Conta → Aparência (no celular fica só lá). Liga e desliga, modelos Transparente, Fosco e Sólido, e ajuste à mão (Desfoque, Cobertura, Cor do fundo, Brilho da borda). Fica só no aparelho. **Padrão: ligado, Fosco.**
- **Legibilidade:** a cobertura da moldura não desce de 25% e os cartões somam cobertura por cima, para o texto manter contraste. Sem suporte a desfoque, quase sólido. Com "reduzir transparência" ou "reduzir movimento" no aparelho, volta a sólido ou sem animação.
- **Símbolo da nexo no fundo (pedido do JP):** o SVG oficial do símbolo, grande e parado atrás do vidro. No claro, a versão para fundo claro (traço Tinta, nó Roxo) a 75%; no escuro, a versão para fundo escuro a 32%. Mais fraco que isso, o vidro branco o reduzia a uma mancha (JP, 11/11/2026). Nada no desenho muda; o desfoque é o do vidro que passa por cima.
- **Tela larga:** o conteúdo ocupa até 1600 px e fica centralizado ao lado do menu (antes ficava em 1200 px colado à esquerda, sobrando uma faixa vazia).
- **Técnica:** a janela de ajuste vai direto no `<body>`, porque dentro da barra (que tem desfoque) ficaria presa atrás do conteúdo. A chave do aparelho mudou para `nexo-vidro-v2`.

## Botões de gota e animação ao trocar de página (11/11/2026)

- **O quê:** pedido do JP a partir do "liquid glass navbar" (Waterline). Em todo grupo de opções do painel (barra de baixo do celular, menu lateral e abas como Mês/Dia/Semana/Lista, 7/30/90 dias, Quadro/Lista), o destaque da opção ativa virou uma gota que escorre até a opção nova: a ponta da frente vai na hora, a de trás vem atrasada, a gota se estica, afina e volta. Ao tocar em botões, abas e itens do menu sai uma onda do ponto do toque. O ícone da opção nova faz uma animação curta (salto, giro, aceno ou pulo, em rodízio). As telas continuam as mesmas: a gota se prende sozinha aos grupos.
- **Origem e licença (fato):** o componente (guglielmogiannattasio.it) não declara licença. **Nenhum código foi copiado.** Implementação própria em `lib/liquid.ts` (mola em JS) e `styles/liquid.css`, **sem WebGL e sem som**. O passo "imagens do Unsplash" do prompt não entrou (regra da marca: sem banco de imagem).
- **Cores:** água azul do original trocada pela paleta: gota Branco com brilho Lavanda nas abas e na barra de baixo; gota Roxo Nexo no menu lateral (a seção ativa já era roxa); no escuro, gota roxa com texto Papel. Onda em Lavanda (Branco sobre botões roxos).
- **Acessibilidade:** a gota e a onda são só enfeite (`aria-hidden`); a opção ativa continua marcada com `aria-current` / `aria-pressed`. Com "reduzir movimento", a gota só muda de lugar, sem esticar, sem onda e sem animar ícone. Os botões só de ícone ficaram sem onda, para não cortar o número do sino.
- **Troca de tela (ajustes de 11/11/2026):** a entrada em cascata com desfoque ficou pesada ("não tá clean", JP), e o fade que começava apagado parecia carregamento. Agora só a troca de aba anima: a tela nova já nasce a 75% e assenta em 0,16 s, no tempo da gota. A gota ficou mais firme (chega em cerca de 0,25 s) e o "Carregando…" só aparece se a espera passar de 0,35 s.
- **Correção junto:** os números roxos de Resultados ("Pelo robô") estavam perdendo o fundo roxo com o vidro; voltaram.

## Página de entrada em camadas (11/11/2026)

- **O quê:** pedido do JP a partir do "parallax scrolling" da Osmo (21st.dev). O topo da página de entrada virou camadas que rolam em velocidades diferentes: manchas da paleta ao fundo, o símbolo oficial da nexo, o texto (que sobe mais devagar e some) e, na frente, o print do painel de exemplo num cartão de vidro. As seções (Como funciona, Planos, Para quem é) ganharam cartões de vidro e aparecem subindo ao entrar na tela. No menu de cima, a gota do painel marca a seção que está na tela, e os botões soltam a mesma onda do painel.
- **Origem e licença (fato):** o recurso é da Osmo e não traz licença de uso no prompt. **Nenhum código foi copiado.** Feito em `screens/Landing.tsx` e `styles/landing.css`, **sem GSAP e sem Lenis** (zero dependência nova). A rolagem continua a do navegador: o Lenis troca a rolagem por uma própria, o que atrapalha teclado, leitor de tela e os links das seções.
- **Fora:** as 3 imagens das camadas (do CDN da Osmo), as fotos do Unsplash pedidas no prompt (regra da marca: sem banco de imagem), o ícone e os créditos da Osmo, a estrutura shadcn/Tailwind.
- **Acessibilidade:** camadas são enfeite (`aria-hidden`). Com "reduzir movimento", nada se mexe e os links rolam sem animação. A seção ativa do menu leva `aria-current`. Onde o navegador não liga animação à rolagem, as seções só aparecem paradas.
- **Pendente:** PENDENCIAS.md já pergunta se a regra de não fazer peça nova de marca antes de 3 conversas reais vale para esta página. O JP pediu esta mudança em 11/11/2026.

## Página de entrada mais completa e três planos (11/11/2026)

- **O quê:** pedido do JP ("ainda tá muito simples") com o modelo de preços do 21st.dev. Entraram: uma conversa de exemplo no celular (o mesmo fluxo do robô, com dados fictícios e rótulo "exemplo fictício"), destaques em blocos, perguntas frequentes e uma chamada final. Planos viraram três cartões: Básico, Premium (destaque "Mais completo", que sobe) e **Personalizado**, sem preço e com "Fale conosco". No computador, os cartões dos lados entram girados para o do meio, com uma mola em CSS.
- **Fora do modelo (fato):** sem shadcn, Tailwind, framer-motion, canvas-confetti e NumberFlow (zero dependência nova). Sem a chave mensal/anual e sem "economize 20%", porque não há preço nem desconto definidos; o confete era o efeito dessa chave. Preços continuam "Valor em breve" ([A DEFINIR] com o Coca). Nenhum número, depoimento ou métrica inventada.
- **"Fale conosco":** vai para o link em `VITE_NEXO_CONTATO` (WhatsApp ou e-mail da nexo). Vazio, o botão fica apagado com "Contato em breve" (PENDENCIAS.md).
- **Personalizado:** só promete o que é conversa e ajuste combinado ("Tudo do Premium", ajustes com a nexo, ajuda para configurar e ensinar a equipe), nada que o sistema não faça.

## Página de entrada no estilo de tela cheia (11/11/2026)

- **O quê:** pedido do JP a partir de um modelo de site do Modulify ("Black Plus"), visto só pela prévia. A página foi refeita usando a largura toda: abertura em Tinta com título gigante e um celular desenhado em CSS (moldura, ilha, barra de status) que sobe e passa por trás do título conforme a rolagem; "Como funciona" em 5 passos com faixas alternadas, texto grande de um lado e a tela de exemplo em tamanho de leitura do outro (refeito em 11/11/2026: o mosaico de cartões deixava as telas minúsculas em tela larga, escolha do JP); celular no centro com a conversa do robô e as funções chegando dos lados; título fixo à esquerda com fatos do produto rolando à direita (o do meio aceso); virada do fundo para Papel nos planos, "para quem é", perguntas e chamada final.
- **Do modelo, só a estrutura (fato):** nenhum código, texto, imagem ou nome dele. A foto da mão segurando o celular e a faixa de logos de "empresas que confiam" ficaram de fora. Celular e telas são desenho próprio, com dados fictícios marcados.
- **Fatos no lugar de números de resultado:** 24 h atendendo, 2 lembretes por horário (24 h e 1 h antes, em `packages/core/src/bot/reminders.ts`), 0 horário marcado duas vezes (trava no banco) e 1 toque para assumir. Nenhum número de cliente, nota ou depoimento.
- **Técnica:** sem dependência nova. A abertura usa `position: sticky` e `--lp-p` (quanto rolou); por isso `.lp` usa `overflow-x: clip` (com `hidden`, o sticky não funciona). Com "reduzir movimento", tudo aparece parado. No celular (até 767 px), a abertura vira coluna simples.

## Acabamento da parte clara da página de entrada (11/11/2026)

Pedido do JP: a parte clara estava "sem sal", títulos com pouco espaço e planos para repensar.

- **Parte clara:** a virada do escuro para o claro passa por Roxo, Lavanda e Lilás; o fundo ganhou manchas suaves e anéis finos da paleta. "Para quem é" virou uma caixa Lilás com os tipos de negócio em cartões com ícone. Perguntas frequentes ficaram com o título fixo de um lado e as respostas do outro.
- **Títulos:** todo título de seção tem rótulo, respiro embaixo e entrelinha maior.
- **Planos:** três cartões retos, da mesma altura, ocupando a largura toda. O nome do plano é o destaque; "Valor em breve" virou etiqueta pequena (preço continua [A DEFINIR] com o Coca). Premium segue escuro e um pouco mais alto.
- **Fale conosco:** continua sem destino (ver PENDENCIAS). Não foi apontado para a demo, para o botão não prometer um contato que não acontece.
- **Passo a passo:** as cenas pequenas ocupam o quadro inteiro.

## Símbolo da nexo revelado em vidro na chamada final (12/11/2026)

Pedido do JP: usar o efeito "liquid glass logo reveal" com a logo da nexo na página de entrada.

- **Onde:** no lado livre da chamada final ("Veja como fica o seu dia com a nexo"), só a partir de 900 px. No celular a chamada fica como estava.
- **Código:** `apps/web/src/components/GlassIconReveal.tsx`. O shader e a linha do tempo são de zanwei/glass-icon-reveal, **licença MIT** (conferida no repositório em 12/11/2026); o crédito está no topo do arquivo. Não entrou a marca do 21st.dev, nem Tailwind, shadcn ou dependência nova.
- **Marca:** usa o SVG oficial do símbolo (fundo escuro), com as cores dele, e termina no símbolo nítido. O vidro distorce a imagem só durante a animação; a dispersão em arco-íris foi reduzida para não sair da paleta.
- **Comportamento:** toca uma vez quando entra na tela (um clique repete). Com "reduzir movimento" mostra o símbolo parado; sem WebGL2 mostra só o símbolo.
- **Exceção de tipos:** o arquivo usa `@ts-nocheck` porque é código de terceiros cheio de conta em vetores e o projeto liga `noUncheckedIndexedAccess`; as props continuam tipadas para quem usa.

## Dica fluida nos botões (11/11/2026)

- **O quê:** um balão de dica só para o painel inteiro. Ao passar de um botão para o outro, ele desliza numa mola, ajusta a largura ao texto novo e troca o texto rolando na direção do movimento (com um leve desfoque). Pedido do JP a partir do "fluid tooltip playground".
- **Origem e licença (fato):** o playground (`ppoinot/fluid-tooltip-playground`) não declara licença e credita a ideia a um post do Anthony Lorenzo no X. Por isso **nenhum código foi copiado**: `lib/fluidTooltip.ts` é implementação própria do mesmo efeito.
- **Onde aparece:** sozinho em todo botão só de ícone com `aria-label` (`icon-button`, ferramentas e cores do quadro, fechar do tour, botão do Nex, concluir tarefa); no menu lateral (recolhido: nome e explicação da seção; aberto: só a explicação); nos campos dos modelos de mensagem. Qualquer elemento novo entra com `data-tip`, `data-tip-sub` (atalho ou detalhe) e `data-tip-side`. Os `title` nativos que davam dica dupla saíram.
- **Cores:** claro = pílula Tinta, texto Papel, detalhe Lavanda; escuro = pílula Papel, texto Tinta, detalhe Grafite. Fonte Inter.
- **Acessibilidade:** abre com o mouse (350 ms na primeira vez, na hora depois) e com o foco do teclado; Esc fecha; quando o texto é diferente do nome do botão, vira `aria-describedby`. Não abre no toque. Com "reduzir movimento", aparece e some sem deslizar.

## Funil de Etapas de volta em colunas (04/12/2026)

- **O que aconteceu (fato):** um possível cliente abriu a demo e viu a tela Etapas como lista, sem colunas. Causa: o Quadro branco do Premium (P7, 10/11/2026) criou um estilo `.board` com `display: grid`, o mesmo nome do quadro de Etapas, e empilhou as colunas uma embaixo da outra em todo o painel. O Quadro branco passou a usar `.wboard`; um teste lê o `App.css` e falha se outra regra `.board` voltar a usar grid.
- **Saída do funil ao arrastar (referência de comportamento: funil de vendas do Kommo, sem copiar visual):** ao começar a arrastar um cartão no computador, aparece embaixo da tela "Solte aqui: Não seguiu". Soltar ali move a cliente para a etapa de saída. Fica no corpo da página porque o vidro do painel prende o `position: fixed`. Fonte: https://support.kommo.com/docs/move-leads-through-pipeline-stages.md
- **Conversas sem conversa aberta:** "Escolha uma conversa à esquerda" foi lido como uma ação ("colocar a conversa à esquerda"). Agora explica o que a área mostra e o que dá para fazer.
- **Fora deste PR, aguardando o JP:** régua de relacionamento automática e disparo de e-mail com acompanhamento de abertura.

## Funil de vendas, protótipo da demo (08/12/2026)

- **Pedido do JP:** um protótipo de funil de vendas no estilo de um CRM de mercado (print de referência), mais bonito que as Etapas, para mostrar ao Pedro e ao Coca e ao possível cliente. "É um teste, só quero mostrar como seria."
- **Onde fica:** só na demonstração. Menu "Funil de vendas" (some fora da demo) e link direto `#/demo-funil`, que entra na demo sem o tour geral. Tela em `screens/SalesFunnel.tsx`, estilo em `styles/funnel.css`.
- **Dados:** 18 contatos de exemplo, inventados, no próprio arquivo; nada vai para o servidor e recarregar recomeça. A tela diz "Prévia com dados de exemplo" além da faixa da demo. Os nomes ficam sem "(demo)" para o cartão parecer o real; a marcação de demo vem da faixa e do selo.
- **Cartão:** avatar com iniciais nas cores da marca (Roxo, Azul Elo, Lavanda, Lilás; sem foto de banco de imagem), selo do canal (WhatsApp, Instagram, ligação, site), nome, há quanto tempo, o que a pessoa quer, valor, etiqueta, última mensagem e a tarefa (hoje, atrasada, sem tarefa). Na primeira coluna aparece a mensagem em balão. Topo: total de contatos e valor; cada coluna mostra contagem e soma.
- **Cores de situação:** verde (WhatsApp e tarefa de hoje), vermelho (tarefa atrasada) e âmbar (sem tarefa), na mesma exceção das cores das etapas. Texto sempre junto.
- **Mexer:** arrastar entre colunas no computador; tocar no cartão abre o painel do contato, com a etapa num seletor (vale no celular). Responder, criar tarefa e mandar proposta não funcionam no protótipo, e o painel diz isso.
- **Se aprovarem:** ligar nos dados reais (atendimentos do CRM Premium já têm valor, responsável e tarefa) e decidir se substitui o quadro de Etapas ou fica como visão de vendas.
