# Minhas Finanças

App de finanças pessoais em português, com contas individuais, lançamentos e metas separados por usuário. O site pode ser público; os dados financeiros ficam no Supabase e são isolados por políticas de segurança no banco.

## Preparar o Supabase

1. Crie um projeto no [Supabase](https://supabase.com/).
2. No SQL Editor do projeto, execute [`supabase/schema.sql`](supabase/schema.sql).
3. Em **Project Settings → API**, copie a Project URL e a chave `anon`/publishable. Nunca coloque a `service_role` key no site.
4. Em **Authentication → URL Configuration**, adicione a URL do GitHub Pages como Site URL e Redirect URL. Confirmação de e-mail pode ser ativada nas configurações de autenticação.
5. Cada pessoa cria uma conta com seu próprio e-mail e senha. Os lançamentos e metas de cada conta são privados entre usuários; cada usuário pode escolher a cor azul ou rosa no app.

## Publicar no GitHub Pages

1. Nas configurações do repositório, adicione os Actions secrets `SUPABASE_URL` e `SUPABASE_ANON_KEY` com os valores do passo anterior.
2. Em **Settings → Pages**, selecione **GitHub Actions** como origem.
3. Em **Actions**, execute o workflow **Publish to GitHub Pages**. Ele só deve ser executado depois que os dois secrets estiverem configurados.
4. O GitHub Pages publica o site para quem tiver o endereço. O login protege os dados no Supabase, mas não torna a página em si privada.

Se usar um repositório privado, a disponibilidade do GitHub Pages depende do plano GitHub da conta. O endereço do site continua público; a visibilidade do repositório controla apenas quem pode ler o código-fonte.

## Testar localmente

Copie `config.example.js` para `config.js`, preencha os valores públicos do projeto Supabase e abra o site por um servidor local. `config.js` é ignorado pelo Git.
