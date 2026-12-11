# SpeedEnglish

Jogo web para praticar inglês. Aparece uma palavra em português e você precisa digitar a tradução em inglês antes do tempo acabar. Se o tempo acabar, perde uma vida.

## Modos

- **Treinar sozinho**: acerte o máximo de palavras até perder as vidas. O recorde fica salvo.
- **Online**: crie uma sala, passe o código ou o link e jogue com até 4 pessoas, cada uma no seu aparelho. Todo mundo vê o que o jogador da vez está digitando.
- **Mesmo aparelho**: de 2 a 4 pessoas revezando no mesmo computador ou celular.
- **Meu glossário**: as palavras que você errar ficam salvas no navegador, com tradução, explicação em português, pronúncia e definição de dicionário. Dá para treinar só essas palavras.

Categorias: adjetivos, verbos, objetos, animais, comida, corpo, lugares, cores e natureza.

## Como funciona

Site estático (HTML, CSS e JavaScript), publicado pelo GitHub Pages.

- `words.js`: lista de palavras e explicações
- `app.js`: lógica do jogo, glossário e modo online
- O modo online usa [PeerJS](https://peerjs.com/): os aparelhos se conectam direto, e quem cria a sala comanda a partida.
- As definições do glossário vêm do [Free Dictionary API](https://dictionaryapi.dev/).
