-- Run once in Supabase SQL Editor. No data is made public.
begin;

create table public.account_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{"athletes":[],"results":[],"sessionNotes":[],"bilanNotes":[]}'::jsonb,
  revision bigint not null default 0,
  recent_mutations uuid[] not null default '{}',
  updated_at timestamptz not null default now()
);

alter table public.account_data enable row level security;
revoke all on public.account_data from public, anon, authenticated;
grant select, insert, update on public.account_data to authenticated;
create policy "Read own account" on public.account_data for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Create own account" on public.account_data for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Update own account" on public.account_data for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create function public.validate_account_data() returns trigger
language plpgsql set search_path = '' as $$
declare
  collection text;
  identity_key text;
begin
  if jsonb_typeof(new.data) is distinct from 'object' then
    raise exception 'Invalid account document';
  end if;
  foreach collection in array array['athletes','results','sessionNotes','bilanNotes'] loop
    if jsonb_typeof(new.data -> collection) is distinct from 'array' then
      raise exception 'Invalid collection: %', collection;
    end if;
    identity_key := case when collection = 'bilanNotes' then 'athleteId' else 'id' end;
    if exists (
      select 1 from jsonb_array_elements(new.data -> collection) e
      where jsonb_typeof(e) is distinct from 'object'
        or jsonb_typeof(e -> identity_key) is distinct from 'string'
        or coalesce(e ->> identity_key, '') = ''
    ) or exists (
      select 1 from jsonb_array_elements(new.data -> collection) e
      group by e ->> identity_key having count(*) > 1
    ) then
      raise exception 'Invalid or duplicate identifiers in %', collection;
    end if;
    if collection <> 'athletes' and exists (
      select 1 from jsonb_array_elements(new.data -> collection) e
      where not exists (
        select 1 from jsonb_array_elements(new.data -> 'athletes') a
        where a ->> 'id' = e ->> 'athleteId'
      )
    ) then
      raise exception 'Missing athlete in %', collection;
    end if;
  end loop;
  new.revision := case when tg_op = 'UPDATE' then old.revision + 1 else 1 end;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.validate_account_data() from public, anon, authenticated;
create trigger validate_account_data before insert or update on public.account_data
  for each row execute function public.validate_account_data();

-- Apply record/field changes under a row lock. Concurrent browsers cannot erase
-- one another's additions by uploading an old copy of the complete account.
-- Mutation IDs make a retry safe even when the previous HTTP response was lost.
create function public.apply_account_changes(p_changes jsonb, p_mutation_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  account public.account_data;
  change jsonb;
  collection text;
  identity_key text;
  entry_id text;
  previous jsonb;
  replacement jsonb;
  next_list jsonb;
  child text;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if p_mutation_id is null or jsonb_typeof(p_changes) is distinct from 'array'
    or jsonb_array_length(p_changes) = 0 then raise exception 'Invalid mutation'; end if;

  insert into public.account_data (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  select * into strict account from public.account_data where user_id = auth.uid() for update;
  if p_mutation_id = any(account.recent_mutations) then
    return jsonb_build_object('data', account.data, 'revision', account.revision);
  end if;

  for change in select value from jsonb_array_elements(p_changes) loop
    collection := change ->> 'collection';
    entry_id := change ->> 'id';
    if collection is null or collection not in ('athletes','results','sessionNotes','bilanNotes')
      or coalesce(entry_id, '') = ''
      or coalesce(change ->> 'kind', '') not in ('insert','patch','remove') then
      raise exception 'Invalid change';
    end if;
    identity_key := case when collection = 'bilanNotes' then 'athleteId' else 'id' end;
    select e into previous from jsonb_array_elements(account.data -> collection) e
      where e ->> identity_key = entry_id;

    if change ->> 'kind' = 'patch' and previous is null then
      raise exception 'Dossier supprimé dans un autre navigateur. Exporte tes modifications avant de recharger.';
    end if;
    if change ->> 'kind' <> 'remove'
      and jsonb_typeof(change -> 'value') is distinct from 'object' then
      raise exception 'Invalid change value';
    end if;
    if change ->> 'kind' = 'insert' and previous is not null then continue; end if;

    replacement := coalesce(previous, '{}'::jsonb) || coalesce(change -> 'value', '{}'::jsonb)
      || jsonb_build_object(identity_key, entry_id);
    select coalesce(jsonb_agg(
      case when e ->> identity_key = entry_id then replacement else e end order by position
    ), '[]'::jsonb) into next_list
    from jsonb_array_elements(account.data -> collection) with ordinality as items(e, position)
    where change ->> 'kind' <> 'remove' or e ->> identity_key <> entry_id;
    if previous is null and change ->> 'kind' = 'insert' then
      next_list := next_list || jsonb_build_array(replacement);
    end if;
    account.data := jsonb_set(account.data, array[collection], next_list);

    if collection = 'athletes' and change ->> 'kind' = 'remove' then
      foreach child in array array['results','sessionNotes','bilanNotes'] loop
        select coalesce(jsonb_agg(e order by position), '[]'::jsonb) into next_list
        from jsonb_array_elements(account.data -> child) with ordinality as items(e, position)
        where e ->> 'athleteId' <> entry_id;
        account.data := jsonb_set(account.data, array[child], next_list);
      end loop;
    end if;
  end loop;

  account.recent_mutations := array_append(account.recent_mutations, p_mutation_id);
  update public.account_data set data = account.data,
    recent_mutations = account.recent_mutations[greatest(1, cardinality(account.recent_mutations) - 999):]
    where user_id = auth.uid() returning * into account;
  return jsonb_build_object('data', account.data, 'revision', account.revision);
end;
$$;
revoke all on function public.apply_account_changes(jsonb, uuid) from public, anon;
grant execute on function public.apply_account_changes(jsonb, uuid) to authenticated;

commit;
