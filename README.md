This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

## Banco de dados (Supabase)

O projeto usa PostgreSQL no Supabase através do Prisma. Copie `.env.example` para
`.env` e preencha as duas URLs privadas obtidas em **Supabase Dashboard → Connect**:

- `DATABASE_URL`: **Transaction pooler** (porta `6543`), com `pgbouncer=true`.
- `DIRECT_URL`: **Session pooler** (porta `5432`), usada pelo Prisma nas migrações.

Para aplicar migrações já versionadas em produção:

```bash
npx prisma migrate deploy
```

Para desenvolvimento, depois de configurar o banco:

```bash
npx prisma migrate dev
```

## Notificações do PWA

As notificações reais de aparelho são enviadas para quem as ativar no painel
administrativo. Gere as chaves uma única vez e adicione estes valores ao `.env`
local e ao provedor de hospedagem:

```bash
npx web-push generate-vapid-keys
```

```env
NEXT_PUBLIC_VAPID_PUBLIC_KEY="<publicKey gerada>"
VAPID_PUBLIC_KEY="<publicKey gerada>"
VAPID_PRIVATE_KEY="<privateKey gerada>"
VAPID_SUBJECT="mailto:contato@seudominio.com"
```

No Safari de iPhone/iPad (iOS/iPadOS 16.4+), a profissional deve abrir o site,
usar **Compartilhar → Adicionar à Tela de Início**, abrir o ícone instalado e só
então tocar no sino riscado do painel para permitir as notificações. Em abas
comuns do Safari no iPhone/iPad, a Apple não permite o pedido de permissão.

### Resumo matinal automático (8h BRT)

O arquivo `vercel.json` agenda uma execução diária às `11:00 UTC` (`08:00` no
horário de Brasília) chamando `/api/cron/morning-summary` para enviar o resumo
de atendimentos do dia por Web Push. Defina a variável abaixo na Vercel para a
autenticação automática do cron:

```env
CRON_SECRET="<string-aleatoria-segura>"
```

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
