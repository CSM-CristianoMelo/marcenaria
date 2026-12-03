-- Marcenaria: tabelas e regras do banco.
-- Fica no mesmo projeto Supabase do Caixa da Família, com tabelas próprias (marc_*) e lista de acesso própria.
-- Cole tudo no SQL Editor do Supabase e clique em "Run". Pode rodar mais de uma vez.

create table if not exists public.marc_projetos (
  id text primary key,
  cliente text,
  telefone text,
  titulo text,
  valor_centavos bigint,
  entrega date,
  status text,
  obs text,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now(),
  excluido boolean not null default false
);
create index if not exists marc_projetos_atualizado_idx on public.marc_projetos (atualizado_em);

create table if not exists public.marc_lancamentos (
  id text primary key,
  tipo text not null default 'saida',  -- 'entrada' ou 'saida'
  data date,
  valor_centavos bigint,
  descricao text,
  projeto_id text,                     -- vazio = custo/receita da oficina
  categoria text,
  metodo text,
  autor text,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now(),
  excluido boolean not null default false
);
create index if not exists marc_lancamentos_atualizado_idx on public.marc_lancamentos (atualizado_em);

create table if not exists public.marc_config (
  id text primary key,
  valor jsonb,
  atualizado_em timestamptz default now()
);

create table if not exists public.marc_equipe (
  email text primary key,
  admin boolean not null default false,
  adicionado_em timestamptz default now()
);

-- Quem é administrador do Caixa da Família começa como administrador da marcenaria.
do $$ begin
  if to_regclass('public.familia') is not null then
    insert into public.marc_equipe (email, admin) select email, true from public.familia where admin on conflict (email) do nothing;
  end if;
end $$;

-- O horário de alteração é sempre o do servidor (a sincronização depende disso).
create or replace function public.marc_marca_atualizacao() returns trigger
language plpgsql set search_path = public as $$
begin
  new.atualizado_em := clock_timestamp();
  return new;
end $$;

drop trigger if exists marc_projetos_atualizado on public.marc_projetos;
create trigger marc_projetos_atualizado before insert or update on public.marc_projetos
  for each row execute function public.marc_marca_atualizacao();
drop trigger if exists marc_lancamentos_atualizado on public.marc_lancamentos;
create trigger marc_lancamentos_atualizado before insert or update on public.marc_lancamentos
  for each row execute function public.marc_marca_atualizacao();
drop trigger if exists marc_config_atualizado on public.marc_config;
create trigger marc_config_atualizado before insert or update on public.marc_config
  for each row execute function public.marc_marca_atualizacao();

create or replace function public.eh_marcenaria() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.marc_equipe where email = lower(auth.jwt() ->> 'email'));
$$;
create or replace function public.eh_marc_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.marc_equipe where email = lower(auth.jwt() ->> 'email') and admin);
$$;
revoke execute on function public.eh_marcenaria(), public.eh_marc_admin() from public, anon;
grant execute on function public.eh_marcenaria(), public.eh_marc_admin() to authenticated;

-- Só e-mails da lista da marcenaria veem e gravam. A família do Caixa não vê nada daqui.
alter table public.marc_projetos enable row level security;
alter table public.marc_lancamentos enable row level security;
alter table public.marc_config enable row level security;
alter table public.marc_equipe enable row level security;

drop policy if exists marc_projetos_equipe on public.marc_projetos;
create policy marc_projetos_equipe on public.marc_projetos for all to authenticated using (public.eh_marcenaria()) with check (public.eh_marcenaria());
drop policy if exists marc_lancamentos_equipe on public.marc_lancamentos;
create policy marc_lancamentos_equipe on public.marc_lancamentos for all to authenticated using (public.eh_marcenaria()) with check (public.eh_marcenaria());
drop policy if exists marc_config_equipe on public.marc_config;
create policy marc_config_equipe on public.marc_config for all to authenticated using (public.eh_marcenaria()) with check (public.eh_marcenaria());

drop policy if exists marc_equipe_ver on public.marc_equipe;
create policy marc_equipe_ver on public.marc_equipe for select to authenticated using (public.eh_marcenaria());
drop policy if exists marc_equipe_incluir on public.marc_equipe;
create policy marc_equipe_incluir on public.marc_equipe for insert to authenticated with check (public.eh_marc_admin());
drop policy if exists marc_equipe_alterar on public.marc_equipe;
create policy marc_equipe_alterar on public.marc_equipe for update to authenticated using (public.eh_marc_admin()) with check (public.eh_marc_admin());
drop policy if exists marc_equipe_remover on public.marc_equipe;
create policy marc_equipe_remover on public.marc_equipe for delete to authenticated using (public.eh_marc_admin() and email <> lower(auth.jwt() ->> 'email'));

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.marc_projetos, public.marc_lancamentos, public.marc_config, public.marc_equipe to authenticated;
