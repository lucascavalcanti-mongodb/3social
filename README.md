# Re-Social

## Arquivos
- `index.html`: entrada principal, redireciona para o login
- `cadastro_social.html`: página responsiva de cadastro com foto opcional
- `login_resocial.html`: página de login
- `inicio_resocial.html`: página inicial com abas Match Atual, Conexões e Meu Perfil
- `server.js`: API Express
- `user_profile.model.js`: schema completo do perfil do usuário
- `auth.model.js`: schema de login/autenticação
- `match.model.js`: schema de matches atuais
- `conversation.model.js`: schema de conversas
- `message.model.js`: schema de mensagens do chat
- `package.json`: dependências e scripts

## Pré-requisitos
Instale antes de rodar:
- Node.js 18+
- npm
- MongoDB local ou Docker
- opcional: `mongosh`
- Python 3 para servir os arquivos HTML localmente

## Como rodar do zero
Use 3 terminais separados.

### Terminal 1 — MongoDB
#### Opção A: Docker
```bash
docker run -d \
  --name resocial-mongo \
  -p 27017:27017 \
  -e MONGO_INITDB_DATABASE=social_app \
  mongo:7
```

#### Opção B: MongoDB local
macOS com Homebrew:
```bash
brew services start mongodb-community
```

Linux com systemd:
```bash
sudo systemctl start mongod
```

Teste:
```bash
mongosh
```

### Terminal 2 — API Node
Entre na pasta do projeto e instale as dependências:
```bash
cd ~/re-social
npm install
```

Defina a variável de ambiente:
```bash
export MONGODB_URI="mongodb://127.0.0.1:27017/social_app"
```

Suba a API:
```bash
npm start
```

Saída esperada:
```bash
API online em http://localhost:3000
```

Teste no navegador:
- `http://localhost:3000/api/health`

Resposta esperada:
```json
{"ok":true}
```

### Terminal 3 — Front-end estático
Sirva os arquivos HTML localmente:
```bash
cd ~/re-social
python3 -m http.server 5500
```

Saída esperada:
```bash
Serving HTTP on 0.0.0.0 port 5500
```

Abra no navegador:
- `http://localhost:5500/`
- `http://localhost:5500/index.html`
- `http://localhost:5500/login_resocial.html`

## Ordem correta de teste
1. Confirmar que o MongoDB subiu
2. Confirmar que `http://localhost:3000/api/health` responde
3. Confirmar que `http://localhost:5500/` abre

Se `localhost:5500` der `ERR_CONNECTION_REFUSED`, o servidor do front-end não está rodando.

## Fluxo do app
1. Abra `http://localhost:5500/`
2. A página principal redireciona para o login
3. No fim da tela de login há um botão `Cadastro`
4. Após cadastro bem-sucedido, a pessoa é redirecionada para `login_resocial.html`
5. Após login bem-sucedido, a pessoa é redirecionada para `inicio_resocial.html`

## Como os schemas funcionam no MongoDB
Você não precisa cadastrar os schemas manualmente no MongoDB.

Os arquivos:
- `auth.model.js`
- `user_profile.model.js`
- `match.model.js`
- `conversation.model.js`
- `message.model.js`

são registrados automaticamente pelo Mongoose quando o `server.js` sobe.

As coleções do MongoDB são criadas na primeira gravação.

Exemplo:
- ao fazer um cadastro, surgem coleções como `auths` e `userprofiles`
- ao criar matches e conversas, surgem `matches`, `conversations` e `messages`

## Como verificar as coleções
Abra o shell do MongoDB:
```bash
mongosh
```

No shell:
```javascript
use social_app
show collections
```

Para ver os dados:
```javascript
db.userprofiles.find().pretty()
db.auths.find().pretty()
```

## Regras implementadas
- foto opcional no cadastro e persistida no MongoDB como `dataUrl` quando enviada
- senha obrigatória com mínimo de 8 caracteres no cadastro
- login com schema separado de perfil para evitar buscar o documento inteiro no momento da autenticação
- aba Match Atual tem botão `Combinar` que busca perfis para os slots livres com base em cidade, idade, orientação sexual e profissão/interesses
- cada perfil em Match Atual tem botões `Aceitar` e `Recusar`
- ao clicar na foto do perfil em um slot, abre uma janela flutuante com o perfil completo, botões `Aceitar`, `Recusar`, `Voltar` e um `X` para fechar
- ao recusar, o slot entra em cooldown de 24h com contador regressivo visível
- ao aceitar, o chat abre na aba Conexões e, ao sair do chat, o mesmo slot entra em cooldown de 24h
- a busca usa índice de texto em cidade + profissão/interesses e índice composto em cidade + orientação sexual + data de nascimento
- aba Match Atual renderiza até 3 cards; se houver menos matches, exibe estados vazios
- aba Conexões abre o chat dentro da própria aba
- aba Meu Perfil exibe todos os dados do cadastro

## Endpoints
- `GET /api/users/check-username?username=teste123`
- `POST /api/users/register`
- `POST /api/auth/login`
- `GET /api/dashboard/:userId`
- `POST /api/matches/combine/:userId`
- `POST /api/matches/:matchId/accept`
- `POST /api/matches/:matchId/reject`
- `POST /api/matches/:matchId/cooldown`
- `GET /api/conversations/:conversationId?userId=:userId`
- `POST /api/conversations/:conversationId/messages`

## Troubleshooting
### `localhost:5500` não abre
Isso normalmente significa que o front-end não foi servido localmente.

Rode:
```bash
cd ~/re-social
python3 -m http.server 5500
```

### `localhost:3000/api/health` não abre
Isso normalmente significa que a API Node não subiu ou falhou ao conectar no MongoDB.

Rode:
```bash
cd ~/re-social
npm install
export MONGODB_URI="mongodb://127.0.0.1:27017/social_app"
npm start
```

### Porta ocupada
Verifique:
```bash
lsof -i :5500
lsof -i :3000
```

Se quiser trocar a porta do front:
```bash
python3 -m http.server 8080
```

E então abra:
- `http://localhost:8080/`

## Observação de produção
Para MVP, a foto foi persistida em MongoDB como `dataUrl`. Em produção, o ideal é salvar a mídia em object storage e guardar no MongoDB apenas a URL e metadados.
# 3social
# 3social
# 3social
