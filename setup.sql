-- Nistru360: настройка базы данных Supabase.
-- Вставьте ВЕСЬ этот текст в Supabase → SQL Editor → New query → Run.

create table if not exists public.news (
  id uuid primary key default gen_random_uuid(),
  date date not null default current_date,
  category text not null default 'Новости',
  emoji text not null default '',
  title text not null,
  text text not null,
  source text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  role text not null default 'user' check (role in ('user','admin')),
  created_at timestamptz not null default now()
);

-- при регистрации автоматически создаётся профиль с ролью "user"
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email);
  return new;
end; $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- проверка "это админ?"
create or replace function public.is_admin() returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- правила доступа
alter table public.news enable row level security;
alter table public.profiles enable row level security;

drop policy if exists "news: читают все" on public.news;
drop policy if exists "news: добавляют админы" on public.news;
drop policy if exists "news: правят админы" on public.news;
drop policy if exists "news: удаляют админы" on public.news;
drop policy if exists "profiles: свой профиль" on public.profiles;

create policy "news: читают все" on public.news for select using (true);
create policy "news: добавляют админы" on public.news for insert with check (public.is_admin());
create policy "news: правят админы" on public.news for update using (public.is_admin()) with check (public.is_admin());
create policy "news: удаляют админы" on public.news for delete using (public.is_admin());
create policy "profiles: свой профиль" on public.profiles for select using (auth.uid() = id);

-- текущие новости сайта (выполняйте один раз)
insert into public.news (date, category, emoji, title, text, source) values
($n$2026-12-21$n$, $n$Общество$n$, $n$☀️$n$, $n$21 декабря: день зимнего солнцестояния$n$, $n$Сегодня самый короткий день и самая длинная ночь в году в Северном полушарии.

Со следующего дня светлое время начнёт понемногу прибавляться, а ночи станут короче.$n$, $n$$n$),
($n$2026-12-21$n$, $n$Происшествия$n$, $n$🚔$n$, $n$За выходные в Молдове выявили более 3 720 нарушений ПДД$n$, $n$Полиция зафиксировала свыше 3 720 нарушений правил дорожного движения. Вот главное:

- 26 водителей отстранили от управления за пьяную езду
- 1 423 водителя превысили скорость
- 811 проигнорировали знаки приоритета или запрещающий сигнал светофора
- 672 остановились или припарковались в неположенном месте
- 67 не уступили дорогу пешеходам
- 451 оштрафован за непристёгнутый ремень или телефон за рулём
- 141 пешехода наказали за неправильный переход дороги$n$, $n$$n$),
($n$2026-12-21$n$, $n$Общество$n$, $n$🎆$n$, $n$Введут систему отслеживания пиротехники$n$, $n$Правительство одобрило создание системы, которая покажет, откуда взято каждое пиротехническое изделие, где оно хранится и как попадает в продажу.

Благодаря этому контролирующие органы смогут быстрее находить продукцию, не отвечающую требованиям качества, и снимать её с продажи до того, как она приведёт к травмам, пожарам или ущербу.$n$, $n$$n$),
($n$2026-12-21$n$, $n$Политика$n$, $n$🇪🇺$n$, $n$ЕС подвёл итоги года для Молдовы: названо не менее десяти достижений$n$, $n$Евросоюз опубликовал итоги сотрудничества с Молдовой за 2026 год и выделил не менее десяти значимых результатов. Среди них:

- отмена дополнительной платы за роуминг в странах ЕС
- более дешёвые банковские переводы в евро
- инвестиции в инфраструктуру
- рост экспорта молдавских товаров на европейский рынок
- открытие всех шести переговорных кластеров по вступлению в ЕС$n$, $n$$n$);
