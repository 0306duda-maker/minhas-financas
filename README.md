# Minhas Finanças

App de finanças em português com uma área Pessoal isolada por conta e uma área Casal compartilhada por convite. O site pode ser público; os dados financeiros ficam no Supabase e são isolados por políticas de segurança no banco.

## Preparar o Supabase

1. Crie um projeto no [Supabase](https://supabase.com/).
2. No SQL Editor do projeto, execute [`supabase/schema.sql`](supabase/schema.sql).
3. Em **Project Settings → API**, copie a Project URL e a chave `anon`/publishable. Nunca coloque a `service_role` key no site.
4. Em **Authentication → URL Configuration**, adicione a URL do GitHub Pages como Site URL e Redirect URL. Confirmação de e-mail pode ser ativada nas configurações de autenticação.
5. Para usar o login com Google, em **Authentication → Providers** ative o Google e configure o Client ID/Client Secret. Também adicione o endereço do GitHub Pages em **URL Configuration**.
6. Cada pessoa entra com seu próprio e-mail/senha ou conta Google. O app oferece “Pessoal” para dados privados e “Casal” para dados compartilhados pelo código criado em **Configurar casal**.

## Publicar no GitHub Pages

1. Nas configurações do repositório, adicione os Actions secrets `SUPABASE_URL` e `SUPABASE_ANON_KEY` com os valores do passo anterior.
2. Em **Settings → Pages**, selecione **GitHub Actions** como origem.
3. Em **Actions**, execute o workflow **Publish to GitHub Pages**. Ele só deve ser executado depois que os dois secrets estiverem configurados.
4. O GitHub Pages publica o site para quem tiver o endereço. O login protege os dados no Supabase, mas não torna a página em si privada.

Se usar um repositório privado, a disponibilidade do GitHub Pages depende do plano GitHub da conta. O endereço do site continua público; a visibilidade do repositório controla apenas quem pode ler o código-fonte.

## Testar localmente

Copie `config.example.js` para `config.js`, preencha os valores públicos do projeto Supabase e abra o site por um servidor local. `config.js` é ignorado pelo Git.
