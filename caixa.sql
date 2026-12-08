-- Marcenaria: saldo do caixa da empresa (contas e histórico de saldos).
-- Cole tudo no SQL Editor do Supabase (projeto do Caixa da Família) e clique em "Run". Pode rodar mais de uma vez.

create table if not exists public.marc_contas (
  id text primary key,
  nome text not null default '',
  ordem integer not null default 0,
  ativo boolean not null default true,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create index if not exists marc_contas_atualizado_idx on public.marc_contas (atualizado_em);

create table if not exists public.marc_saldos (
  id text primary key,
  conta_id text not null,
  data date not null,
  valor_centavos bigint not null,
  autor text,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now(),
  excluido boolean not null default false
);
create index if not exists marc_saldos_atualizado_idx on public.marc_saldos (atualizado_em);

drop trigger if exists marc_contas_atualizado on public.marc_contas;
create trigger marc_contas_atualizado before insert or update on public.marc_contas
  for each row execute function public.marc_marca_atualizacao();
drop trigger if exists marc_saldos_atualizado on public.marc_saldos;
create trigger marc_saldos_atualizado before insert or update on public.marc_saldos
  for each row execute function public.marc_marca_atualizacao();

alter table public.marc_contas enable row level security;
alter table public.marc_saldos enable row level security;
drop policy if exists marc_contas_equipe on public.marc_contas;
create policy marc_contas_equipe on public.marc_contas for all to authenticated using (public.eh_marcenaria()) with check (public.eh_marcenaria());
drop policy if exists marc_saldos_equipe on public.marc_saldos;
create policy marc_saldos_equipe on public.marc_saldos for all to authenticated using (public.eh_marcenaria()) with check (public.eh_marcenaria());
grant select, insert, update, delete on public.marc_contas, public.marc_saldos to authenticated;
