-- CS2 UA — розіграш, у який заходять із доказом. Run in Supabase → SQL Editor.
-- Requires 0006, 0007 (бакет), 0024, 0035.
--
-- Досі «взяти участь» означало натиснути кнопку: безкоштовний розіграш писав
-- рядок прямо з браузера, платний — через /api/giveaways/enter. Обидва шляхи
-- перевіряють те, що база знає сама: баланс, кількість квитків, підписку.
--
-- Розіграш від партнера вимагає іншого: людина має зареєструватися в
-- букмекера за нашим посиланням і зробити там ставку. Нічого з цього база не
-- бачить і побачити не може — єдиний доказ, який існує, це айді акаунта й
-- скріншот ставки, і перевіряє їх людина.
--
-- Тому тут не нова валюта й не новий тип квитка, а нова умова входу:
-- `require_proof`. Поки вона стоїть, заявка без доказу неможлива взагалі —
-- політика RLS нижче закриває прямий шлях із браузера, і лишається рівно
-- один: /api/giveaways/proof, який приймає файл, кладе його в закритий бакет
-- і створює заявку НЕПІДТВЕРДЖЕНОЮ.
--
-- Непідтвердженою — це головне. На решті розіграшів `confirmed` стоїть із
-- народження, і кнопка в адмінці лише дискваліфікує порушника. Тут навпаки:
-- доки адмін не подивився на скрін, заявка в розіграші не бере участі
-- (`draw` бере тільки `confirmed = true`). Інакше весь сенс доказу зникає —
-- можна було б прикріпити будь-що.

-- ---------------------------------------------------------------------------
-- 1. Закритий бакет під скріни
-- ---------------------------------------------------------------------------
-- Не `media`: той публічний, і будь-хто з посиланням прочитав би чужий скрін
-- ставки — а на ньому видно і суму, і акаунт людини в букмекера. Аватар такою
-- ціною не був, цей файл — є.
--
-- Політик немає свідомо: без них до бакета має доступ тільки service role.
-- Завантажує його наш маршрут, показує — підписаним посиланням на годину:
-- адмінці в панелі, автору — його власний скрін.
insert into storage.buckets (id, name, public)
values ('proofs', 'proofs', false)
on conflict (id) do update set public = false;

-- ---------------------------------------------------------------------------
-- 2. Розіграш може вимагати доказ
-- ---------------------------------------------------------------------------
alter table public.giveaways
  add column if not exists require_proof boolean not null default false,
  add column if not exists proof_label   text;

comment on column public.giveaways.require_proof is
  'Заявка приймається тільки через /api/giveaways/proof: айді акаунта + скрін.';
comment on column public.giveaways.proof_label is
  'Як зветься той айді на формі ("BetKing ID"). Порожнє — просто "ID".';

-- ---------------------------------------------------------------------------
-- 3. Доказ живе на заявці
-- ---------------------------------------------------------------------------
-- `proof_path`, а не `proof_url`: бакет закритий, і постійного посилання на
-- цей файл не існує — є шлях, із якого на запит робиться підписане. Назва
-- колонки має казати, що в ній лежить, інакше перший же читач спробує
-- вставити її в <img src>.
alter table public.giveaway_entries
  add column if not exists proof_account text,
  add column if not exists proof_path    text,
  add column if not exists proof_at      timestamptz;

-- ---------------------------------------------------------------------------
-- 4. Прямий шлях із браузера закривається
-- ---------------------------------------------------------------------------
-- Без цього рядка політика з 0035 пускала б у розіграш із доказом будь-кого:
-- він безкоштовний (`entry_cost = 0`) і без телеграму, тобто рівно той
-- випадок, який вона дозволяє. Заявка без скріна при цьому створювалася б
-- підтвердженою — і потрапила б у розіграш.
drop policy if exists "users insert own entries" on public.giveaway_entries;
create policy "users insert own entries"
  on public.giveaway_entries for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1
        from public.giveaways g
        join public.profiles p on p.id = auth.uid()
       where g.slug = giveaway_slug
         and g.status <> 'finished'
         and g.drawn_at is null
         and p.points >= g.min_points
         and g.entry_cost = 0
         and g.require_telegram = false
         and g.require_proof = false
    )
  );

-- Знести власну заявку з доказом теж не можна: файл лишився б у бакеті без
-- рядка, який на нього показує, а повернутися можна і так — маршрут приймає
-- повторну подачу й замінює доказ.
drop policy if exists "users delete own entries" on public.giveaway_entries;
create policy "users delete own entries"
  on public.giveaway_entries for delete
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.giveaways g
       where g.slug = giveaway_slug
         and g.drawn_at is null
         and g.entry_cost = 0
         and g.require_proof = false
    )
  );

-- Перевірка:
--   select slug, require_proof, proof_label from public.giveaways;
--   select id, public from storage.buckets where id = 'proofs';
