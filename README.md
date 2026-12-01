# Plataforma de passeios (SaaS)

Orçamentos de passeios pelo site, envio pelo WhatsApp com código, confirmação pela empresa e agenda.
Primeira empresa: **Severino Tour** (Porto de Galinhas).

```
site/        -> telas (vai para a Vercel)
  index.html   site de cada empresa: index.html?e=severino
  painel.html  painel da empresa: confirmar código, agenda, passeios, dados
  admin.html   painel do administrador: orçamentos por empresa, empresas e logins
  assets/config.js  endereço da API  <- editar antes de publicar
servidor/    -> servidor de aplicação Node.js (roda no servidor da empresa, porta 444)
  server.js    API + entrega das fotos do FTP
  sql/schema_sqlserver.sql   cria as tabelas no SQL Server
  instalacao/  envio das fotos do Severino para o FTP
  .env.exemplo modelo de configuração (copiar para .env)
```

Assim o SQL Server **não fica exposto à internet**: só o servidor de aplicação (porta 444, HTTPS) recebe chamadas,
e apenas dos endereços listados em `CORS_ORIGENS`.

## 1. Banco de dados (uma vez)
Rode `servidor/sql/schema_sqlserver.sql` no banco `manager` (SSMS ou
`sqlcmd -S localhost -U realbras -d manager -i servidor/sql/schema_sqlserver.sql`).
Todas as tabelas da plataforma começam com **`guiat_`**; o script só cria e apaga tabelas com esse prefixo,
sem tocar nas tabelas do sistema. Ele **apaga e recria** as tabelas `guiat_*`: use só na instalação.

### Atualizações do banco (para quem já instalou)
Rode no `manager`, uma vez, os scripts `servidor/sql/atualizacao_*.sql` que ainda não rodou (eles não apagam dados).
- `atualizacao_002_nota_servico.sql`: nota de serviço.
- `atualizacao_003_categorias.sql`: categorias de serviço.
- `atualizacao_004_passeios_coletivos_severino.sql`: cadastra os passeios coletivos do Severino.
- `atualizacao_005_orcamento_sem_cadastro.sql`: permite enviar orçamento sem criar conta.

## 2. Servidor de aplicação (Windows, no servidor da empresa)
1. Instale o Node.js LTS (https://nodejs.org).
2. Copie a pasta `servidor` para o servidor (ex.: `C:\passeios\servidor`) e, dentro dela:
   ```
   npm install
   copy .env.exemplo config.env   (e preencha as senhas, domínio e certificado)
   npm run fotos-severino      (envia as fotos do Severino para GUIAT/severino)
   npm start                   (teste: abra https://api.seudominio.com.br:444/saude)
   ```
3. **HTTPS é obrigatório**: o site da Vercel usa https, e o navegador bloqueia chamadas para http.
   - Crie um subdomínio (ex.: `api.seudominio.com.br`) apontando para o IP público da empresa.
   - Gere o certificado com o **win-acme** (Let's Encrypt, gratuito) e exporte em `.pfx`.
     A validação usa a porta 80 aberta por alguns minutos (ou validação por DNS).
   - Informe o caminho do `.pfx` em `HTTPS_PFX` no `.env`.
4. Libere a porta **444/TCP** no firewall/roteador, apontando para este servidor.
   A porta 1433 do SQL Server pode (e deve) ficar fechada para a internet.
5. Para ligar sozinho com o Windows, instale como serviço com o NSSM (https://nssm.cc):
   ```
   nssm install PasseiosAPI "C:\Program Files\nodejs\node.exe" "C:\passeios\servidor\server.js"
   nssm set PasseiosAPI AppDirectory C:\passeios\servidor
   nssm start PasseiosAPI
   ```

## Ligar no dia a dia
Dê dois cliques em `servidor\iniciar.bat`: ele abre o servidor e o ngrok, cada um numa janela.
Para ligar sozinho quando o Windows iniciar, crie um atalho do `iniciar.bat` dentro da pasta
que abre com **Win + R → `shell:startup`**.

## 3. Site na Vercel
1. Edite `site/assets/config.js` com o endereço da API (`https://api.seudominio.com.br:444`).
2. Na Vercel: **Add New → Project → importe este repositório**.
   Em **Root Directory** escolha `site`, Framework **Other**, sem build. Clique em **Deploy**.
3. Coloque o endereço da Vercel (ex.: `https://seu-projeto.vercel.app`) em `CORS_ORIGENS` no `.env`
   e reinicie o serviço.

## Primeiro acesso (troca de senha obrigatória)
- Administrador: `admin.html`, login `admin`, senha `Admin@2026`
- Severino: `painel.html`, login `severino`, senha `Severino@2026`

## Como funciona
- **Cliente:** monta o orçamento, cria a conta (nome, WhatsApp e senha) e envia. O sistema gera o código
  (ex.: `SEV-7K3F9`) e abre o WhatsApp da empresa com a mensagem pronta. O histórico fica em "Meus orçamentos".
- **Empresa:** em "Confirmar código", digita o código. O orçamento aparece inteiro; ela informa as datas, os horários,
  a forma de pagamento, o desconto ou acréscimo e o sinal. Ao confirmar, os passeios entram na **Agenda**.
- **Administrador:** acompanha quantos orçamentos cada empresa recebeu (no mês, nos últimos 30 dias e no total),
  quantos foram confirmados e o valor fechado. Também cria empresas e logins e abre o painel de qualquer empresa.
  A contagem considera os envios pelo botão do site; mensagens digitadas direto no WhatsApp não entram.
- **Fotos:** ficam no FTP em `GUIAT/<empresa>/`. O servidor de aplicação busca as fotos no FTP e as entrega ao site,
  guardando uma cópia em cache.

## Segurança
- `.env`, certificados e cache não vão para o GitHub (`.gitignore`).
- As senhas do banco e do FTP foram compartilhadas em conversa: troque-as e atualize o `.env`.
- Logins usam tokens assinados (sem cookies), senhas com scrypt e limite de tentativas por IP.
