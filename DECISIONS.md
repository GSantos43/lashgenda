# Decisões

- O Lash usa PostgreSQL hospedado no Supabase via Prisma. Em runtime, o Prisma conecta pelo Transaction Pooler; comandos de migração usam o Session Pooler, definido em `DIRECT_URL`.
