# ARENA MASTER FC

Jogo de gestão de clubes europeus para celular e computador, feito com Next.js, React, TypeScript e MongoDB. Cada participante escolhe um clube, monta o time e negocia jogadores. O organizador escolhe entre fase de grupos com mata-mata e pontos corridos.

## Experimentar no computador

Use Node.js 22 ou 24 e npm. Na pasta do `package.json`, execute os comandos abaixo e abra o endereço exibido pelo terminal.

```sh
npm ci
npm run dev -- --hostname 127.0.0.1
```

Sem SMTP, a demonstração local de desenvolvimento abre com oito clubes, duas rodadas concluídas e € 150 milhões por clube. Em **Perfil → Trocar perfil de demonstração**, alterne entre participantes para negociar. O perfil Marco administra a liga. Para ver os jogos imediatamente, toque no relógio do mercado e em **Iniciar jogos → Confirmar início dos jogos**.

Use um banco exclusivo de testes em `MONGODB_DB`. A demonstração grava apenas nas coleções `demo_leagues` e `demo_creators`. Se não houver `MONGODB_URI` e o MongoDB local estiver indisponível, a demonstração pode salvar em `.arena/demo.json`. Para testar a versão compilada em localhost, use `DEMO_MODE=true` e deixe a configuração SMTP vazia.

## Configurar contas e campeonatos

Crie `.env.local` a partir de [.env.example](.env.example) e reinicie o servidor após as alterações. Mantenha os segredos fora do repositório e do navegador.

| Variável | Uso |
| --- | --- |
| `APP_URL` | Origem exata do site, incluindo a porta em desenvolvimento. Em produção, use a URL pública com HTTPS, sem caminho. |
| `MONGODB_URI`, `MONGODB_DB` | Conexão e nome do banco. Por padrão, o servidor procura o MongoDB local e usa `arena_futebol`. |
| `SMTP_HOST`, `SMTP_PORT` | Servidor de envio. A porta 465 usa TLS direto. As portas 587 e 2525 usam STARTTLS. |
| `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Usuário, senha e endereço de remetente autorizado pelo provedor. O remetente também aceita o formato `Nome <endereço>`. |
| `OTP_SECRET` | Segredo aleatório opcional para proteger códigos no banco. Na ausência dele, o servidor deriva uma chave do segredo SMTP. |
| `ADMIN_EMAILS` | E-mails dos administradores, separados por vírgulas. Defina pelo menos um para criar a primeira liga. |
| `CRON_SECRET` | Segredo longo, aleatório e exclusivo do agendador. |
| `DEMO_MODE` | Use `false` em produção. A configuração do SMTP desativa os perfis de demonstração. |

**Mailtrap Sandbox funciona apenas em localhost.** Com `sandbox.smtp.mailtrap.io`, consulte o código na caixa de testes do Mailtrap. As mensagens ficam nessa caixa, inclusive as destinadas a outros endereços. Use um banco separado e identidades fictícias. Para receber códigos nas caixas reais, configure o serviço de envio do seu provedor.

1. Digite seu e-mail e toque em **Receber código**. Se estiver vendo uma liga como visitante, toque em **Entrar com e-mail** primeiro. No primeiro acesso, você pode informar seu nome ou apelido. O código de seis dígitos vale por 10 minutos, admite até cinco tentativas e pode ser usado uma vez. Após 60 segundos, você pode pedir outro.
2. Como administrador, abra **Perfil → Autorizar criadores** para conceder ou revogar a permissão por e-mail. A revogação preserva a gestão das ligas já criadas.
3. Em **Criar campeonato**, escolha o orçamento, a duração da janela e o clube. Compartilhe o convite e inicie a disputa quando houver de 2 a 32 participantes. Cada conta escolhe um clube disponível.
4. Em **Clubes**, confira elencos e saldos. O convite abre a liga para acompanhamento. Os nomes de exibição, as escalações, os caixas e as negociações são públicos.

### Participantes e donos

Em **Criar campeonato → Times participantes**, escolha os clubes individualmente, por país ou com **Selecionar todos**. Use **Limpar** para começar do zero. A busca aceita nome, sigla ou país. Toque em **Concluir seleção** para recolher a lista e depois escolha seu clube entre os selecionados. O formato de grupos exige pelo menos quatro opções e o de pontos corridos exige duas.

Em **Gerenciar liga → Editar campeonato**, os donos podem revisar a seleção até a primeira partida oficial, inclusive depois do sorteio. Os clubes ocupados ficam marcados até o treinador trocar de time ou sair. A seleção vale para convites, trocas e inclusão manual de participantes. Em novos campeonatos, todos os clubes da lista entram no sorteio. A IA assume os que restarem sem treinador, com o mesmo orçamento inicial. Ela escolhe escalação e estilo de jogo e avalia as ofertas ao fim do leilão pelo valor, pelo caixa e pelo efeito no elenco. Clubes fora da lista ficam de fora. Ligas antigas mantêm seus inscritos até a lista ser alterada.

Se os participantes mudarem depois do sorteio, o calendário será sorteado novamente sem mudar os saldos, as transferências e o prazo do mercado. Times com treinador, propostas pendentes, negócios fechados, desafios em andamento, amistosos premiados ou alterações no caixa ou elenco ficam protegidos. Os novos times entram com a IA.

O criador é o dono principal. Em **Liga → Gerenciar liga → Participantes e donos**, ele pode adicionar uma conta já cadastrada pelo e-mail, escolher um clube ou promover alguém que já participa. Os outros donos podem editar o campeonato, controlar o mercado e iniciar jogos, mesmo sem clube. Somente o dono principal gerencia os acessos. **Transferir posse** continua disponível para ele e para o administrador do site. A transferência exige um participante, retira a função do dono principal anterior e mantém os demais donos.

Remover só a função de dono preserva o clube da pessoa. Remover um participante também revoga a função de dono e bloqueia a volta pelo link até que o dono principal o adicione novamente. Antes do sorteio o clube é liberado. Depois dele, o clube mantém o caixa, o elenco e os resultados. Nos campeonatos com preenchimento automático, a IA assume sua gestão. As propostas pendentes desse clube expiram. Para assumir um clube vago, o novo treinador deve ser adicionado pelo dono principal. O campeonato encerrado não aceita alterações de participantes ou donos.

## Escalar e negociar

Em **Meu elenco**, toque em um titular e escolha um reserva ou **Trocar posições**. Selecione uma das dez formações e um dos cinco estilos de jogo. Confirme em **Salvar escalação**. Só goleiros podem ocupar o gol. Jogar fora do setor de origem reduz a nota em 6 pontos nas trocas com o meio-campo e em 13 entre defesa e ataque. O botão de câmera gera um PNG de 1080 × 1350 para compartilhar.

Todos começam com a mesma quantia, entre € 1 mi e € 1.000 mi. Os campos de dinheiro usam **milhões de euros**. Digitar `12,5` equivale a € 12,5 mi. O servidor registra euros inteiros e aceita até seis casas decimais nos campos em milhões.

- Em **Mercado → Propostas**, os cartões mostram os jogadores, o valor de cada atleta e quanto dinheiro vai para cada clube. As propostas que precisam de resposta aparecem primeiro. Em **Transferências**, confira os negócios fechados. Cada lado pode incluir até três jogadores, com ou sem dinheiro.
- Toda proposta abre uma contagem de **2 minutos** por padrão. Ao criar o campeonato, você pode escolher de 1 a 15 minutos. Uma cobertura ou contraproposta inicia uma nova contagem completa. Na virada do relógio, o servidor encerra os lances e libera o aceite manual. Não é preciso recarregar a página.
- **Proposta recebida** mantém o aviso em destaque até a negociação ser resolvida. Toque em **Responder** para ver o que cada clube oferece, negociar, recusar ou aceitar depois do prazo de cobertura. O número em **Mercado** conta as propostas que aguardam resposta, mesmo depois de abrir o sino.
- Quando superam sua oferta, o jogo mostra um aviso e registra o lance no **sino** da liga. Abra o sino para ver os jogadores, o novo clube e o valor. Se ainda houver tempo, toque em **Cobrir oferta**. Os avisos ficam salvos mesmo com o jogo fechado e a leitura é individual.
- No fim da janela, o servidor recusa novas propostas que não teriam tempo para ser aceitas. Ofertas já liberadas continuam disponíveis até o fechamento do mercado.
- Um terceiro clube pode tocar em **Cobrir oferta** e disputar o mesmo grupo de atletas. O valor líquido para o vendedor soma o dinheiro e a avaliação dos jogadores recebidos, descontando o dinheiro que ele paga. O lance precisa superar o atual. Por exemplo, € 40 milhões mais um jogador de € 20 milhões valem € 60 milhões. Para cobrir, ofereça mais de € 60 milhões.
- Quem cobre a oferta pode combinar dinheiro com jogadores. A sugestão inicial é acrescentar € 1 mi se houver saldo. Qualquer valor superior ao lance atual é válido. Se dois clubes cobrirem a mesma oferta ao mesmo tempo, o primeiro lance válido registrado assume a liderança. O outro precisa conferir a nova oferta antes de tentar novamente.
- A proposta anterior fica marcada como **Superada** e permanece encerrada mesmo que o novo líder desista. Quem enviou uma proposta pendente pode retirá-la. Quem recebeu pode aceitar, recusar ou negociar. A venda só ocorre com o aceite. O servidor confere os saldos e os elencos antes de registrar a transferência em uma única operação no MongoDB.
- Quando dois clubes fecham uma compra, venda ou troca, cada outro time com treinador recebe uma notificação no **sino** daquela liga. Ela mostra o que cada clube recebeu e fica salva até mesmo se o treinador estava desconectado. Abrir o sino marca apenas os avisos daquele clube como lidos. Quem negocia pode consultar o acordo em **Mercado → Transferências**.

### Ofertas no celular

Entre com seu e-mail e toque em **Ativar** em **Ofertas no celular**. A opção aparece no início, no sino e no perfil. Permita as notificações em cada aparelho. No iPhone ou iPad com iOS/iPadOS 16.4 ou mais recente, primeiro abra o site no Safari, use **Compartilhar → Adicionar à Tela de Início** e entre pelo ícone do ARENA.

Cada nova proposta, contraproposta ou lance gera um aviso para o participante do clube destinatário, inclusive com o jogo fechado. Toque para abrir a proposta. Os ajustes do aparelho, a rede e o serviço de notificações podem afetar a entrega. Para parar os avisos neste aparelho, toque em **Desativar** ou encerre a sessão. O modo demonstração não envia notificações.

Na publicação, instale as dependências do arquivo de lock com `npm ci`, gere o build e reinicie a aplicação. Use a origem HTTPS pública em `APP_URL`. O servidor deve servir `/sw.js` na raiz sem redirecionamento, expor `/manifest.webmanifest` e permitir conexões HTTPS de saída para os serviços push dos navegadores. As chaves VAPID são geradas no primeiro uso e persistidas em `push_config` no MongoDB, compartilhadas entre instâncias. Proteja essa coleção e `push_devices` nos backups e preserve-as nos próximos deploys. Nunca publique a chave privada ou os dados das inscrições.

## Jogar ou simular

- Em **Início → Jogar**, escolha **Contra IA** ou **Desafiar**. Selecione o adversário e confirme. O convite para outro treinador da mesma liga expira em cinco minutos e conta como recusado se não houver resposta.
- **Amistosos** têm dois tempos de cinco minutos reais, com dez segundos de intervalo. Cada treinador tem três pausas de até 45 segundos. A pausa congela o relógio dos dois lados. Toque no titular e depois no reserva para trocar e voltar ao jogo. Se voltar sem trocar, a pausa também conta.
- O amistoso movimenta o caixa sem mudar a classificação. Contra outro treinador, a vitória rende € 5 mi e o empate rende € 2 mi a cada lado. Contra a IA, a vitória rende € 2 mi e o empate € 1 mi. Para receber, é preciso controlar o time durante o jogo. A derrota não paga prêmio.
- **Simular** mantém a duração de cinco minutos. Para testar uma escalação antes de salvá-la, abra **Meu elenco → Jogar treino com esta escalação**. Esse treino é local e não altera o caixa nem a classificação.
- **Partida oficial** começa em simulação automática. Enquanto a bola estiver rolando, abra a partida do seu clube e toque em **Jogar ao vivo**. Na primeira entrada o jogo recomeça no meio-campo com o tempo, os gols e os lances já publicados. O tempo restante passa a correr no ritmo de dois tempos de cinco minutos reais. O resultado depende do jogo em campo. Se o outro participante entrar, cada um controla seu clube. O visitante vê o campo invertido para também atacar para a direita.
- **Sair ou perder a conexão** entrega o time à IA. É possível retornar até o apito final. A partida oficial continua enquanto você consulta a ajuda. Nos amistosos, use o aviso de partida em andamento para retornar.
- **Acompanhar** mostra o mesmo campo 3D de quem está jogando, inclusive em tela cheia. A simulação automática e o replay em 3D continuam disponíveis. O replay reconstrói os principais lances a partir dos eventos registrados.

| Ação | Celular | Teclado |
| --- | --- | --- |
| Mover e mirar | Arraste o joystick esquerdo | WASD ou setas |
| Correr | Segure Correr | Segure Shift |
| Passar / trocar o marcador | Passe / Trocar | J |
| Finalizar / desarmar | Chute / Desarme | K |
| Lançar / cruzar | Segure Lançar e solte | L |
| Cabecear no ataque ou na defesa | Toque em Cabecear durante o lançamento | K |
| Dar carrinho | Mire e toque em Carrinho | L |
| Ver os controles | Botão no canto superior esquerdo | Esc |

**Câmera** começa em **TV 3D**. Toque no botão da câmera para alternar entre a visão de TV e **Perto** sem sair da partida. Em **Pausa → Como jogar**, escolha **Leve** se preferir economizar bateria. O navegador guarda sua escolha. Quando o WebGL 2 não está disponível, o jogo usa o campo em 2,5D automaticamente, sem reiniciar a partida.

A seta verde marca o jogador controlado. Aponte antes de passar. Segure o chute e solte para definir a força. A barra sob o nome indica o fôlego. Use o minimapa para encontrar colegas fora da câmera.

**Bola aérea.** Aponte o lançamento para um colega ou solte sem mirar perto da linha de fundo para cruzar. O círculo marca a disputa. Toque em Cabecear antes de a bola chegar. O salto é sincronizado com a descida. Na área, mire no canto com o joystick ou as setas. Longe do gol, o jogador tenta passar de cabeça ou afastar. Distância, estatura, fôlego e habilidade influenciam a disputa.

**Carrinho.** Sem a bola, mire no caminho do passe ou na bola exposta. Sem direção, o defensor tenta acompanhar a trajetória da bola. O pé precisa alcançar a bola baixa. O jogador desliza, desvia a bola e leva cerca de um segundo para se levantar. Para tentar recuperar de pé, use Desarme.

### Referências de controles mobile

[FC Mobile](https://fcm-labo.com/fc-mobile/beginner-guide/best-control-settings/) oferece ajustes para o joystick e o tamanho dos botões. O [manual do eFootball](https://www.konami.com/efootball/en-us/page/mobile_controller) separa as ações com e sem posse, incluindo troca de marcador. No [Dream League Soccer](https://nextgendls.com/tips-tricks.html), três botões à direita acumulam ações de ataque e defesa. O ARENA usa quatro botões com o nome da ação disponível e mantém a corrida no mesmo lugar. Em retrato os comandos ocupam uma faixa própria. Em paisagem ficam nos cantos do campo.

### Sincronização das partidas

O servidor calcula o jogo em passos de 50 ms com os titulares e o esquema congelados no início da rodada. O navegador envia direções e ações a `POST /api/play` nas partidas oficiais e `POST /api/duel` nos amistosos e interpola o movimento localmente. O MongoDB salva o estado e valida alterações simultâneas dos dois lados. O placar, os pênaltis, a classificação e os prêmios são confirmados no servidor. Uma conexão sem comandos por um segundo devolve o controle à IA. Entre atualizações, o navegador mantém o movimento por até meio segundo. A câmera suaviza mudanças de jogador e o 3D ajusta a resolução à velocidade do aparelho. O relógio oficial e o placar continuam no servidor.

## Acompanhar os jogos

Toque em **Tela cheia** no campo para assistir só ao vídeo do jogo ao vivo, treino ou replay. Toque no vídeo para revelar os controles e sair. Também é possível voltar com Esc ou o botão Voltar do celular. Quando o navegador não oferece tela cheia nativa, o campo ocupa a área disponível da página.

### Mercado e início das rodadas

A janela dura de 1 a 168 horas. Ao fim do prazo, o mercado fecha e as partidas começam automaticamente. Em **Liga → Gerenciar liga**, todos os donos do campeonato podem usar os controles manuais.

- **Fechar mercado** expira propostas pendentes, bloqueia as escalações e suspende o relógio até a próxima decisão do organizador. Nenhum jogo começa nessa pausa.
- **Abrir mercado** inicia uma nova janela completa. Propostas expiradas continuam no histórico.
- **Iniciar jogos** funciona tanto com o mercado aberto quanto em pausa. O organizador confirma a ação e os jogos começam simultaneamente. Se o mercado estiver aberto, as propostas pendentes expiram.

São duas rodadas consecutivas ou uma partida na final. Cada simulação dura cinco minutos. Quando alguém assume o controle, a rodada espera a partida jogada terminar. O mercado fica bloqueado durante os jogos e reabre automaticamente após a segunda rodada, salvo no fim do torneio.

### Formatos e prêmios

Escolha um formato ao criar o campeonato ou em **Gerenciar liga → Editar campeonato** antes da primeira partida. Alterar o formato depois do sorteio gera novos confrontos e preserva os clubes, saldos e prazos. Mudar apenas os valores mantém o calendário. Campeonatos antigos sem formato continuam com a fase de liga e o mata-mata anteriores.

Em **pontos corridos**, de 2 a 32 clubes jogam entre si em turno e returno. Ao fim do último jogo, vence o primeiro colocado. A vitória rende € 5 mi por padrão e o empate rende € 2 mi para cada time. O organizador pode ajustar os dois valores antes da estreia. A derrota e a folga não pagam prêmio.

Na **fase de grupos**, de 4 a 32 clubes são sorteados em grupos equilibrados de até quatro. Cada grupo joga em turno e returno. Somente o primeiro e o segundo de cada grupo avançam. Os demais recebem o prêmio da posição e ficam fora do mata-mata. O 1º, 2º, 3º e 4º de cada grupo recebem, respectivamente, € 25 mi, € 20 mi, € 15 mi e € 10 mi. Os confrontos usam a posição de cada clube no grupo e o desempenho por partida para comparar grupos de tamanhos diferentes. O melhor classificado faz a volta em casa. Com um grupo, os classificados disputam a final. Com dois, começam nas semifinais. Com três grupos, os dois melhores líderes passam direto às semifinais e os outros quatro classificados disputam as quartas. Com quatro grupos, os oito classificados disputam as quartas. Com cinco, seis ou sete grupos, os melhores classificados recebem as vagas diretas para completar as quartas. Com 32 clubes, os 16 primeiros e segundos colocados dos oito grupos disputam as oitavas. Mata-matas já sorteados antes da mudança preservam seus participantes e pagamentos.

A classificação para cada fase rende um prêmio cumulativo a todos na chave, inclusive aos que avançam direto. As quartas rendem € 25 mi, as semifinais € 40 mi e a final € 50 mi. O mata-mata tem ida e volta e a final é única, em campo neutro. Ao fim da final, o vice recebe mais € 65 mi e o campeão mais € 100 mi. Cada empate no agregado é decidido nos pênaltis.

O servidor grava os créditos e o encerramento da rodada na mesma atualização do campeonato. Em **Liga → Classificação → Premiações**, selecione um clube para ver o total recebido e o histórico dos pagamentos.

A simulação considera titulares, setores, formação, estilos e mando de campo fora da final. Em **Elenco**, use **Testar tática** antes de salvar. O amistoso usa a escalação em edição e começa pelos melhores lances. É um treino local sem pontos ou mudanças na liga. Um novo treino pode terminar com outro placar.

**Ao vivo**, o relógio acompanha o modo de cada partida. No replay, no treino e ao vivo, o botão de câmera alterna entre TV 3D, Perto, Gol e Tática. Arraste o campo para girar e inclinar a câmera, mesmo com o jogo pausado. A seta circular restaura o enquadramento. Com o campo em foco, as teclas de direção giram a câmera, + e − ajustam a distância e Home restaura a visão. O estádio usa Three.js e WebGL 2. Se o navegador não conseguir abrir o 3D, a interface avisa e mantém um campo 2D disponível, com opção de tentar novamente. Toque no alto-falante para ativar os sons do estádio. Em Estatísticas, as barras comparam a pressão ofensiva estimada em intervalos de cinco minutos de jogo. O destaque parcial considera os lances já exibidos, incluindo gols, assistências, defesas e desarmes.

Em **Liga → Resultados → Ver lances**, o replay completo dura dois minutos a 1×. Toque no campo para pausar e arraste a barra para buscar um lance. Use **Melhores lances** para uma seleção curta. O controle de velocidade alterna entre 1×, 2×, 4× e 0,5×. Ao fim, toque no minuto de um gol para rever a jogada.

Os lances oficiais vêm do servidor. A posição de cada atleta e a trajetória da bola são uma reconstrução gráfica dessas jogadas e da tática registrada. Os trechos entre eventos são ilustrativos, inclusive em partidas antigas que só têm registro dos gols. Rever ou avançar preserva o resultado.

## Publicar e operar

Configure HTTPS, MongoDB e SMTP de envio real. Execute em um servidor Node.js que suporte conexões persistentes.

```sh
npm ci
npm run build
npm start
```

- Agende `GET /api/cron` a cada minuto com o cabeçalho `Authorization: Bearer <CRON_SECRET>`. Sem agendador, o servidor aplica os prazos vencidos na próxima consulta.
- A rota `/api/live` transmite eventos por SSE. Desative o cache e o armazenamento em buffer do proxy nessa rota. Permita conexões longas para que os lances cheguem assim que ocorrerem.
- Use `npm run typecheck` e `npm test` para verificar o projeto. Para incluir os testes de integração, aponte `ARENA_TEST_MONGODB_URI` para uma instância de testes que permita criar e remover bancos temporários. Os testes de envio usam SMTP fictício local.

## Elencos, avaliações e imagens

O catálogo da temporada 2026/27 tem 852 jogadores de 32 clubes, com avaliações até **19/11/2026**. A ficha exibe a data da avaliação de cada atleta. O cálculo da nota combina 80% do valor da edição e 20% do pico histórico, com ajustes por posição.

Em **Clubes → Elencos reais**, a consulta opcional usa `API_FOOTBALL_KEY` no servidor e guarda o resultado por clube por 24 horas. Sem chave, aparece a base local. Essa consulta mantém os preços, os saldos e as transferências do campeonato. Atualize o catálogo jogável entre temporadas, em uma cópia separada do projeto e do banco.

Consulte [API.md](API.md) para a integração, [DADOS.md](DADOS.md) para as fontes, a atualização do catálogo e os direitos das fotos e escudos, e [ARTE.md](ARTE.md) para as imagens de fundo. O jogo é independente da UEFA e da EA Sports.
