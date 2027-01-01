# Elencos da temporada 2026/27

O catálogo inicial inclui 852 jogadores de 32 clubes da Alemanha, Espanha, França, Inglaterra, Itália, Portugal e Turquia. A data de corte das avaliações é **19 de novembro de 2026**. Cada jogador tem uma data de avaliação própria em `valueDate`. O valor em euros é uma estimativa de mercado. A negociação no campeonato pode terminar em outro preço.

## Fonte e adaptações

Para 28 clubes, os dados vêm de [Transfermarkt Player Market Values, Top 5 Leagues, novembro de 2026](https://huggingface.co/datasets/minmaxxxer/transfermarkt-player-market-values-2026-11), por minmaxxxer, com valores do Transfermarkt. O autor publicou a base sob [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). A [edição no Kaggle](https://www.kaggle.com/datasets/minmaxer/transfermarkt-player-market-values-2026-11) também está disponível.

Os elencos 2026/27 de [Sporting CP](https://www.transfermarkt.com/sporting-cp/kader/verein/336/saison_id/2026/plus/1), [Benfica](https://www.transfermarkt.com/benfica-lissabon/kader/verein/294/saison_id/2026/plus/1), [FC Porto](https://www.transfermarkt.com/fc-porto/kader/verein/720/saison_id/2026/plus/1) e [Galatasaray](https://www.transfermarkt.com/galatasaray/kader/verein/141/saison_id/2026/plus/1) complementam a edição com 115 atletas. O arquivo `data/supplement.csv` inclui a URL de cada ficha no Transfermarkt, a última avaliação até a data de corte e o maior valor até aquela data. Os direitos desse complemento e das fotos são independentes da licença do CSV das cinco ligas.

O jogo seleciona 32 clubes, adapta nomes de exibição e agrupa posições em GOL, DEF, MEI e ATA. A escala de força é própria do jogo. Usa 80% do valor atual, 20% do pico histórico e fatores de posição para equilibrar a diferença de preços entre setores. Os jogadores sem valor ou camisa ficam fora do catálogo. O importador registra em `ignored` os nomes descartados nos arquivos de entrada.

## Medidas e movimento no campo 3D

Nesta edição, os 852 atletas têm altura e pé preferido. O importador lê `height_cm` e `foot` do CSV e completa dados ausentes com `data/physical.json`, pelo identificador do atleta. A altura de [Claudio Pugliese](https://www.sofascore.com/football/player/claudio-pugliese/2220248) e o pé de [Mahdi Nicoll-Jazuli](https://www.fotmob.com/en-GB/players/1720243/mahdi-nicoll-jazuli) vêm de fichas suplementares. Também usamos as fichas de [Modou Kéba Cissé](https://www.sofascore.com/fr/football/player/modou-keba-cisse/1944705), [Ertugrul Yigit](https://www.vfb.de/de/vfb/profis/kader/2627/ertugrul-yigit/spielerprofil/), [Anis Soubeir](https://www.sofascore.com/football/player/anis-soubeir/2676521) e [Ada Yüzgeç](https://www.sofascore.com/tr/football/player/ada-yuzgec/2128081).

Há 313 pesos cadastrados. A fonte indicada como `FIFA 2026` corresponde a 185 registros da [compilação de jogadores da Copa de 2026](https://github.com/stiles/world-cup/blob/main/data/processed/2026/players.csv). Outros 88 registros trazem o endereço individual do [Wikidata](https://www.wikidata.org/) e 39 vêm do [TheSportsDB](https://www.thesportsdb.com/API.php). O VfB Stuttgart informa o peso de Yigit. São pesos de cadastro que podem variar conforme a temporada. Para atualizar, revise os dados suplementares e suas fontes. Um peso válido na coluna opcional `weight_kg` do CSV tem prioridade.

A altura modifica a escala do corpo, o alcance e o ritmo da passada. O peso ajusta as proporções de tronco e membros. Os 539 jogadores sem peso conhecido mantêm proporções neutras para sua altura e a ficha omite esse campo. O pé preferido orienta os chutes preparados. As medidas afetam a apresentação da partida e preservam o resultado da simulação.

## Cores e cabelo no campo

As fotos locais em `public/players` servem de referência visual para as cores e o corte em `data/appearance.json`. Os dois modos de renderização consultam os mesmos dados pelo identificador do jogador, inclusive após trocar de clube ou de posição. Os modelos têm feições genéricas. As cores são aproximadas e variam sob a iluminação do estádio. O jogo não processa as imagens durante a simulação.

Para revisar um retrato novo, use o aviso de `node scripts/sync.mjs`. Confira a cor da pele nas partes iluminadas sem reflexos fortes e o tom predominante do cabelo. Preencha `skin` e `hair` com cores hexadecimais de seis dígitos, `cut` com um dos cortes de `lib/player-look.ts` e, se necessário, `roots` com a cor da raiz. Copie a identificação curta `photo` informada pelo script para o registro correspondente. Ela contém os primeiros 12 caracteres hexadecimais do SHA-256 do PNG para sinalizar trocas futuras. Rode os testes para conferir se cada jogador está associado à foto atual.

## Fotos e escudos

O cache de desenvolvimento em `public/players` e `public/clubs` permite gerar imagens de compartilhamento sem buscar arquivos durante a partida. A lista de origens por arquivo está em `data/media.json`. Os escudos e retratos vêm da [API TheSportsDB](https://www.thesportsdb.com/API.php) e do [365Scores](https://www.365scores.com/). Há também retratos do [Transfermarkt](https://www.transfermarkt.com/) e do [SSC Napoli](https://sscnapoli.it/en/stagione/rosa/claudio-pugliese). O campo `cutout` permite exibir a foto sobre um fundo colorido quando o PNG tem transparência.

A licença do conjunto de dados cobre os dados tabulares. Fotos, escudos e marcas têm direitos próprios. Antes de publicar, confira os direitos de uso com cada fornecedor ou substitua os arquivos por materiais autorizados. Consulte os [termos do TheSportsDB](https://www.thesportsdb.com/docs_terms_of_use.php) para o cache de desenvolvimento e os [termos do 365Scores](https://365scores.info/pages/terms).

## Elenco de referência

A página de referência da API-Football pode exibir atletas que não entraram na edição jogável. Para exibir um retrato local, o sistema busca no catálogo do clube um nome completo único ou uma abreviação com número e posição correspondentes. Nomes alternativos verificados ficam em `lib/roster-links.ts`. Os identificadores numéricos da API-Football e do Transfermarkt são independentes.

Os retratos de reserva em `public/roster-photos` pertencem apenas ao elenco de referência. O arquivo `548685.png` vem do [TheSportsDB, Alexis Ciria](https://r2.thesportsdb.com/images/media/player/cutout/hqgol61788531504.png/small). O arquivo `568002.png` vem do [365Scores, Orian Goren](https://imagecache.365scores.com/image/upload/f_png,w_150,h_150,c_limit,q_auto:eco,dpr_2,d_Athletes:default.png/Athletes/225040). Para os atletas sem correspondência, a interface pode exibir o escudo do clube. Novas fotos de referência não alteram o mercado do campeonato.

A interface também possui links de reserva para 17 atletas das categorias de base de Real Madrid e Barcelona. Os endereços em `lib/roster-links.ts` apontam para o [365Scores](https://www.365scores.com/), o [TheSportsDB](https://www.thesportsdb.com/) e a [UEFA](https://www.uefa.com/uefachampionsleague/). Para exibir cada retrato, a interface confere clube, nome e identificador da API-Football. Essas imagens dependem da conexão com a internet e da disponibilidade de cada fonte.

## Atualizar elencos

Use uma cópia separada do projeto e do banco para uma temporada nova. Campeonatos em curso dependem dos identificadores, preços e notas da edição anterior. Trocar o catálogo enquanto eles estão em uso pode remover referências das escalações. Guarde a edição antiga junto com o banco antigo.

Para reconstruir a edição inicial, execute na raiz do projeto com Node.js 22 ou superior.

```sh
node scripts/sync.mjs
```

Para adotar uma edição mais recente, obtenha um CSV UTF-8 autorizado com as mesmas colunas da base e os 32 clubes. O complemento local só é incluído ao usar a edição de referência. Coloque o retrato de cada atleta novo em `public/players/ID.png` usando o identificador numérico do Transfermarkt e registre a origem em `data/media.json`. Informe o arquivo, a data de coleta e o crédito da fonte.

```sh
node scripts/sync.mjs elenco.csv AAAA-MM-DD "Autor e URL da fonte"
```

O script valida posições, quantidade mínima por setor, atletas duplicados, números repetidos, valores e arquivos de imagem antes da gravação. Ele atualiza `data/clubs.json` e `data/sync.json`. Confira os registros descartados em `ignored`, execute os testes do projeto e gere uma nova compilação. O comando sem parâmetros sempre busca a edição de referência. Não há atualização automática durante o jogo.
