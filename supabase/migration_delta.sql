-- Cliniva Production Readiness Delta Migration
-- Safe to paste straight into your existing Supabase SQL Editor without dropping any tables.

-- 1. Tenants: add custom domain, Google review URL, AI Receptionist toggle, persistent Knowledge Base & Staff emails
alter table public.tenants add column if not exists google_review_url text;
alter table public.tenants add column if not exists custom_domain text;
alter table public.tenants add column if not exists ai_receptionist_enabled boolean not null default true;
alter table public.tenants add column if not exists knowledge_base jsonb not null default '{}'::jsonb;
alter table public.tenants add column if not exists knowledge_base_json jsonb not null default '{}'::jsonb;
alter table public.tenants add column if not exists staff_members jsonb not null default '[]'::jsonb;
alter table public.tenants add column if not exists staff_emails text[] not null default '{}'::text[];

-- 2. Doctor Profiles: ensure bio & public directory visibility columns exist
alter table public.doctor_profiles add column if not exists short_bio text not null default '';
alter table public.doctor_profiles add column if not exists include_in_directory boolean not null default true;

-- 3. Appointments: add token number, walk-in flag, receipt metadata & expand status constraint
alter table public.appointments add column if not exists token_number integer not null default 1;
alter table public.appointments add column if not exists is_walk_in boolean not null default false;
alter table public.appointments add column if not exists receipt_number text;
alter table public.appointments add column if not exists payment_amount numeric(10, 2);
alter table public.appointments add column if not exists payment_mode text;
alter table public.appointments add column if not exists paid_at timestamptz;

alter table public.appointments drop constraint if exists appointments_status_check;
alter table public.appointments
  add constraint appointments_status_check
  check (status in ('confirmed', 'checked_in', 'completed', 'rescheduled', 'cancelled'));

alter table public.appointments drop constraint if exists appointments_payment_mode_check;
alter table public.appointments
  add constraint appointments_payment_mode_check
  check (payment_mode is null or payment_mode in ('UPI', 'Cash', 'Card'));

create index if not exists appointments_doctor_date_slot_idx
  on public.appointments(doctor_profile_id, appointment_date, slot_time);

-- 4. Receipts table (permanent digital payment receipt ledger)
create table if not exists public.receipts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  appointment_id uuid unique references public.appointments(id) on delete set null,
  receipt_number text not null unique,
  doctor_name text not null,
  medical_registration_number text,
  patient_full_name text not null,
  patient_phone text not null,
  payment_amount numeric(10, 2) not null default 0,
  currency text not null default 'INR' check (currency in ('INR', 'USD')),
  payment_mode text not null check (payment_mode in ('UPI', 'Cash', 'Card')),
  google_review_url text,
  paid_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists receipts_tenant_id_idx on public.receipts(tenant_id);
alter table public.receipts enable row level security;

-- 5. Human Handoffs table (ensure exists)
create table if not exists public.human_handoffs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  urgency text not null default 'normal' check (urgency in ('emergency', 'high', 'normal')),
  reason text not null,
  summary text not null,
  patient_name text,
  patient_phone text,
  status text not null default 'open' check (status in ('open', 'resolved')),
  created_at timestamptz not null default now()
);

create index if not exists human_handoffs_tenant_id_idx on public.human_handoffs(tenant_id);
alter table public.human_handoffs enable row level security;

-- 6. Doctor Articles: 3-stage editorial lifecycle, SEO Assistant fields & social repurposing JSON
create table if not exists public.doctor_articles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  doctor_profile_id uuid references public.doctor_profiles(id) on delete set null,
  doctor_name text not null,
  doctor_slug text,
  specialty text,
  slug text not null,
  title text not null,
  meta_description text not null,
  region_compliance_profile text not null default 'IN_NMC' check (region_compliance_profile in ('IN_NMC', 'US_HIPAA_FTC', 'GLOBAL')),
  country text not null default 'India',
  city text not null,
  word_count integer not null default 0,
  reading_time_minutes integer not null default 4,
  transcript text,
  intro text not null,
  sections jsonb not null default '[]'::jsonb,
  when_to_see_doctor jsonb not null default '{}'::jsonb,
  faqs jsonb not null default '[]'::jsonb,
  disclaimer text not null,
  status text not null default 'draft',
  author_source text not null default 'doctor',
  seo_assistant_notes text,
  social_repurpose_json jsonb not null default '{}'::jsonb,
  doctor_approved_at timestamptz,
  doctor_approved_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.doctor_articles add column if not exists doctor_slug text;
alter table public.doctor_articles add column if not exists specialty text;
alter table public.doctor_articles add column if not exists author_source text not null default 'doctor';
alter table public.doctor_articles add column if not exists seo_assistant_notes text;
alter table public.doctor_articles add column if not exists social_repurpose_json jsonb not null default '{}'::jsonb;
alter table public.doctor_articles add column if not exists doctor_approved_at timestamptz;
alter table public.doctor_articles add column if not exists doctor_approved_by text;

alter table public.doctor_articles drop constraint if exists doctor_articles_status_check;
alter table public.doctor_articles
  add constraint doctor_articles_status_check
  check (status in ('draft', 'awaiting_doctor_approval', 'published'));

alter table public.doctor_articles drop constraint if exists doctor_articles_author_source_check;
alter table public.doctor_articles
  add constraint doctor_articles_author_source_check
  check (author_source in ('doctor', 'seo_assistant'));

create index if not exists doctor_articles_tenant_id_idx on public.doctor_articles(tenant_id);
create index if not exists doctor_articles_status_idx on public.doctor_articles(status);
alter table public.doctor_articles enable row level security;

-- 7. Tightened RLS Policies for Appointments, Receipts, Human Handoffs & Doctor Articles
drop policy if exists "Owners can manage their clinic appointments" on public.appointments;
drop policy if exists "Public visitors can check appointments for a clinic" on public.appointments;
drop policy if exists "Public visitors can insert confirmed appointments" on public.appointments;
drop policy if exists "Public visitors can reschedule appointments" on public.appointments;
drop policy if exists "Public visitors can insert new bookings" on public.appointments;

create policy "Owners can manage their clinic appointments"
  on public.appointments
  for all
  using (
    exists (
      select 1 from public.tenants t
      where t.id = appointments.tenant_id
        and t.owner_user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.tenants t
      where t.id = appointments.tenant_id
        and t.owner_user_id = auth.uid()
    )
  );

create policy "Public visitors can insert new bookings"
  on public.appointments
  for insert
  with check (
    status = 'confirmed'
    and is_walk_in = false
    and receipt_number is null
    and payment_amount is null
    and exists (
      select 1 from public.tenants t
      where t.id = appointments.tenant_id
    )
  );

drop policy if exists "Owners can manage their clinic receipts" on public.receipts;
create policy "Owners can manage their clinic receipts"
  on public.receipts
  for all
  using (
    exists (
      select 1 from public.tenants t
      where t.id = receipts.tenant_id
        and t.owner_user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.tenants t
      where t.id = receipts.tenant_id
        and t.owner_user_id = auth.uid()
    )
  );

drop policy if exists "Owners can manage their clinic human handoffs" on public.human_handoffs;
drop policy if exists "Public visitors can submit handoff tickets" on public.human_handoffs;

create policy "Owners can manage their clinic human handoffs"
  on public.human_handoffs
  for all
  using (
    exists (
      select 1 from public.tenants t
      where t.id = human_handoffs.tenant_id
        and t.owner_user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.tenants t
      where t.id = human_handoffs.tenant_id
        and t.owner_user_id = auth.uid()
    )
  );

create policy "Public visitors can submit handoff tickets"
  on public.human_handoffs
  for insert
  with check (
    status = 'open'
    and exists (
      select 1 from public.tenants t
      where t.id = human_handoffs.tenant_id
    )
  );

drop policy if exists "Owners can manage their clinic articles" on public.doctor_articles;
drop policy if exists "Public can read published doctor articles" on public.doctor_articles;

create policy "Owners can manage their clinic articles"
  on public.doctor_articles
  for all
  using (
    exists (
      select 1 from public.tenants t
      where t.id = doctor_articles.tenant_id
        and t.owner_user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.tenants t
      where t.id = doctor_articles.tenant_id
        and t.owner_user_id = auth.uid()
    )
  );

create policy "Public can read published doctor articles"
  on public.doctor_articles
  for select
  using (status = 'published');

-- 8. Safe Public Slot Check, Verified Reschedule & Live Queue RPCs
create or replace function public.get_taken_appointment_slots(
  p_tenant_id uuid,
  p_doctor_profile_id uuid default null,
  p_appointment_date date default null
)
returns table (
  doctor_id uuid,
  appointment_date date,
  slot_time text,
  token_number integer,
  is_walk_in boolean,
  status text
)
language sql
security definer
set search_path = public
as $$
  select
    a.doctor_profile_id as doctor_id,
    a.appointment_date,
    a.slot_time,
    a.token_number,
    a.is_walk_in,
    a.status
  from public.appointments a
  where a.tenant_id = p_tenant_id
    and a.status <> 'cancelled'
    and (p_doctor_profile_id is null or a.doctor_profile_id = p_doctor_profile_id)
    and (p_appointment_date is null or a.appointment_date = p_appointment_date);
$$;

grant execute on function public.get_taken_appointment_slots(uuid, uuid, date) to anon, authenticated;

create or replace function public.reschedule_public_appointment(
  p_tenant_id uuid,
  p_confirmation_code text,
  p_patient_phone text,
  p_new_date date,
  p_new_slot_time text
)
returns table (
  id uuid,
  confirmation_code text,
  token_number integer,
  doctor_name text,
  visit_type text,
  appointment_date date,
  slot_time text,
  status text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean_code text := upper(trim(coalesce(p_confirmation_code, '')));
  v_clean_phone text := right(regexp_replace(coalesce(p_patient_phone, ''), '\D', '', 'g'), 10);
  v_appt public.appointments%rowtype;
  v_conflict boolean;
  v_next_token integer;
begin
  if length(v_clean_code) < 4 or length(v_clean_phone) <> 10 then
    raise exception 'Both a valid confirmation code and 10-digit patient phone number are required to reschedule.';
  end if;

  select *
  into v_appt
  from public.appointments a
  where a.tenant_id = p_tenant_id
    and upper(a.confirmation_code) = v_clean_code
    and right(regexp_replace(a.patient_phone, '\D', '', 'g'), 10) = v_clean_phone
    and a.status not in ('cancelled', 'completed')
  limit 1;

  if not found then
    raise exception 'No active appointment matches that confirmation code and 10-digit phone number.';
  end if;

  select exists (
    select 1
    from public.appointments a
    where a.tenant_id = p_tenant_id
      and a.id <> v_appt.id
      and a.appointment_date = p_new_date
      and a.slot_time = p_new_slot_time
      and a.is_walk_in = false
      and a.status <> 'cancelled'
      and (v_appt.doctor_profile_id is null or a.doctor_profile_id = v_appt.doctor_profile_id)
  ) into v_conflict;

  if v_conflict then
    raise exception 'The requested slot % on % is already booked.', p_new_slot_time, p_new_date;
  end if;

  if v_appt.appointment_date <> p_new_date then
    select coalesce(max(a.token_number), 0) + 1
    into v_next_token
    from public.appointments a
    where a.tenant_id = p_tenant_id
      and a.appointment_date = p_new_date
      and a.status <> 'cancelled';
  else
    v_next_token := v_appt.token_number;
  end if;

  update public.appointments
  set
    appointment_date = p_new_date,
    slot_time = p_new_slot_time,
    token_number = v_next_token,
    status = 'rescheduled',
    updated_at = now()
  where public.appointments.id = v_appt.id
  returning
    public.appointments.id,
    public.appointments.confirmation_code,
    public.appointments.token_number,
    public.appointments.doctor_name,
    public.appointments.visit_type,
    public.appointments.appointment_date,
    public.appointments.slot_time,
    public.appointments.status
  into id, confirmation_code, token_number, doctor_name, visit_type, appointment_date, slot_time, status;

  return next;
end;
$$;

grant execute on function public.reschedule_public_appointment(uuid, text, text, date, text) to anon, authenticated;

create or replace function public.get_public_live_queue(
  p_public_slug text,
  p_queue_date date default current_date
)
returns table (
  clinic_name text,
  city text,
  doctor_name text,
  qualifications text,
  specialty text,
  token_number integer,
  patient_initials text,
  slot_time text,
  visit_type text,
  status text,
  is_walk_in boolean
)
language sql
security definer
set search_path = public
as $$
  with matched as (
    select
      t.id as tenant_id,
      t.clinic_name,
      t.city,
      dp.id as doctor_profile_id,
      dp.full_name as doctor_name,
      dp.qualifications,
      dp.specialty
    from public.doctor_profiles dp
    join public.tenants t on t.id = dp.tenant_id
    where dp.public_slug = p_public_slug
    limit 1
  )
  select
    m.clinic_name,
    m.city,
    m.doctor_name,
    m.qualifications,
    m.specialty,
    a.token_number,
    case
      when position(' ' in trim(a.patient_full_name)) > 0 then
        upper(left(split_part(trim(a.patient_full_name), ' ', 1), 1)) || '. ' ||
        upper(left(split_part(trim(a.patient_full_name), ' ', 2), 1)) || '.'
      else
        upper(left(trim(a.patient_full_name), 1)) || '.'
    end as patient_initials,
    a.slot_time,
    a.visit_type,
    a.status,
    a.is_walk_in
  from matched m
  left join public.appointments a
    on a.tenant_id = m.tenant_id
   and a.appointment_date = p_queue_date
   and a.status <> 'cancelled'
  order by a.token_number asc nulls last;
$$;

grant execute on function public.get_public_live_queue(text, date) to anon, authenticated;
