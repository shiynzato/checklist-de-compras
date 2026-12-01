# Checklist de Compras

Checklist diário de estoque (Cozinha e Recepção / Frente de caixa) que vira
**pedido de compras** automaticamente. Funciona no navegador do celular e pode
ser instalado na tela inicial (PWA). Dados num **Postgres na nuvem** (um banco único).

## O que tem

- **Login por empresa**: cada empresa tem código, usuários e senhas próprios.
- **Plataforma (superadmin)**: cadastra empresas (já copia o modelo Caldin), ativa/desativa
  e redefine senha de administrador.
- **Administrador da empresa**: cadastra funcionários, setores e itens; vê os registros.
- **Checklist do dia**: cada item recebe **✓ Tem** ou **🛒 Comprar** (com quantidade e observação).
  Tarefas (ex.: abertura da loja) recebem só **✓ Feito**.
- **Checklist personalizado**: um item pode ser dado a *um* funcionário
  (ex.: "Macarrão sobá seco" só para o João confere).
- **Pedido de compras**: lista automática de tudo marcado como "Comprar" e ainda não comprado.
  Quem tem permissão dá baixa em **✔ Comprado**. Botão para copiar/compartilhar a lista (WhatsApp).
- **Log de usuários**: login, marcações, compras, cadastros, alterações de senha.
- **Modelo editável**: itens podem ser criados, editados, trocados de grupo ou dia da semana,
  e desativados. Os 191 itens dos seus dois checklists já vêm no modelo padrão (`server/template.js`).

## Como rodar no seu computador (teste)

Precisa de Node.js 20 ou mais novo.

Terminal 1 — banco local (PostgreSQL de verdade, sem instalar nada):

```powershell
npm install
npm run dev-db
```

Terminal 2 — o app:

```powershell
$env:DATABASE_URL = "postgres://postgres:postgres@127.0.0.1:5432/postgres"
$env:DB_POOL_MAX = "1"
$env:SUPERADMIN_USER = "admin"
$env:SUPERADMIN_PASSWORD = "troque-essa-senha"
npm run dev
```

Abra `http://localhost:3000`.

1. Entre com **Empresa vazia**, usuário `admin` e a senha que você definiu (tela da plataforma).
2. Em **Empresas → +** crie a empresa, por exemplo código `caldin`, com um administrador.
3. Saia, entre com o código `caldin` e o usuário administrador.
4. Em **Usuários** cadastre os funcionários (setor Cozinha ou Recepção).

Para ver no celular na mesma rede Wi-Fi, use `http://IP-DO-PC:3000` (libere a porta 3000 no firewall).

## Banco na nuvem (produção)

Qualquer Postgres serve. Opções com plano gratuito: **Neon**, **Supabase** ou **Render Postgres**.

1. Crie um banco e copie a *connection string* (`postgres://usuario:senha@host/banco`).
2. Hospede o app (Render, Railway ou Fly.io) como **Web Service** com `npm start`.
3. Configure as variáveis de ambiente do serviço:
   - `DATABASE_URL` = a connection string do item 1
   - `SUPERADMIN_USER` e `SUPERADMIN_PASSWORD` (só na primeira vez; crie o administrador da plataforma)
   - `NODE_ENV=production` (opcional)
4. Abra a URL pública no celular → menu do navegador → **Adicionar à tela de início**.

As tabelas são criadas automaticamente na primeira execução. O app precisa de HTTPS
para o modo "instalado" funcionar bem; os provedores acima já dão HTTPS.

## Testes

```powershell
npm test
```

Roda 12 cenários de ponta a ponta (permissões, isolamento entre empresas, pedido de compras,
baixa, logs, senhas) contra um PostgreSQL real.

## Estrutura

```
server/
  index.js       inicialização e administrador da plataforma
  app.js         API (rotas, permissões, logs)
  db.js          conexão e tabelas (Postgres)
  auth.js        senhas (scrypt) e sessões
  constants.js   setores e dias da semana
  template.js    modelo padrão com os itens dos checklists
public/          telas (HTML/CSS/JS), manifest e service worker (PWA)
scripts/dev-db.js  banco local para testes
tests/api.test.js  testes de ponta a ponta
```

## Próximos passos sugeridos

- Reabrir/limitar sessões e bloquear tentativas repetidas de senha (hoje não há limite de tentativas).
- Backup do banco pelo próprio provedor (Neon/Supabase/Render já fazem; confira o plano).
- Mais setores: hoje são fixos em `server/constants.js` (tornar configuráveis dá para fazer depois).
