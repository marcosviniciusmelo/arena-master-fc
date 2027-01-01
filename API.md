# Elencos reais no ARENA MASTER FC

Sem configuração adicional, a consulta usa os 32 elencos e as imagens do catálogo local. Ela não exige cadastro nem acessa a API externa.

Abra **Clubes → Elencos reais** e busque pelo nome ou sigla, filtre pelo país e escolha o escudo de um clube. A fonte e a data aparecem ao lado do nome. A lista da liga continua disponível em **Clubes da liga**.

Para consultar o [elenco atual de cada clube na API-Football](https://www.api-football.com/news/post/football-players-squads), configure o MongoDB, defina `API_FOOTBALL_KEY` em `.env.local` ou nos segredos do servidor e reinicie a aplicação. Use a chave direta da API-Sports, sem o prefixo `NEXT_PUBLIC_`. A chave não é enviada ao navegador. Confira a cota, os custos e as permissões de uso de dados e imagens do seu plano antes de ativar.

## Funcionamento

`GET /api/football?clubId=real-madrid` aceita somente identificadores de clubes do catálogo. O servidor usa o [endpoint de elencos da API-Football](https://www.api-football.com/documentation_v3#operation/get-players-squads). A resposta contém o escudo, os atletas, a origem e o horário da consulta em milissegundos. Os IDs dos jogadores pertencem à fonte exibida. Eles não identificam automaticamente os mesmos atletas na outra fonte.

O servidor grava a consulta na coleção `football_squads` por 24 horas e só tenta renová-la quando alguém voltar a consultar o clube. Requisições simultâneas compartilham o resultado no mesmo processo. O MongoDB impede que dois servidores atualizem o mesmo clube ao mesmo tempo. Cada atualização usa a cota do provedor. Considere os [limites da API-Sports](https://www.api-football.com/news/post/how-to-optimize-api-sports-calls-and-quota-usage).

Em caso de falha, a tela usa a última consulta salva ou o catálogo local e indica a indisponibilidade. O servidor espera 15 minutos antes de tentar o mesmo clube novamente. Erros de cota suspendem as consultas externas de todos os clubes por pelo menos uma hora. Sem conexão com o MongoDB, o aplicativo usa o catálogo local e não chama a API.

A consulta é informativa. Transferências, saldos, escalações e valores do jogo ficam separados dos elencos reais.

A lista recebida da API não inclui avaliação de mercado. Valores em euros com o rótulo **No jogo** são os do catálogo e aparecem quando existe correspondência com um jogador da edição atual. Abra a ficha do atleta da liga para consultar a data da avaliação.

A interface procura uma correspondência única no clube. Para nomes abreviados, confere a camisa e a posição. Apelidos verificados têm também uma associação explícita por nome, clube e identificador de origem. O jogo dá preferência aos retratos locais identificados e busca a imagem da API quando necessário. Em caso de falha nas fontes disponíveis, mantém o nome e o escudo. A disponibilidade das fotos de jogadores fora do catálogo depende dos serviços externos.

O pacote de distribuição contém apenas o modelo de configuração. Para mudar a chave, atualize `API_FOOTBALL_KEY` no servidor e reinicie o Next.js. Não publique a chave em scripts de navegador ou em repositórios de código.

## Teste sem consumir cota

Execute `node --import tsx --test tests/football.test.ts` na raiz do projeto. Os testes simulam o provedor e o cache.
