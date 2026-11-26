-- Cliniva Multi-Tenant Healthcare Practice SaaS Schema (Production-Ready)
-- Run this script in your Supabase SQL Editor for a fresh project.
-- If you already have tables created, run `supabase/migration_delta.sql` instead.

create extension if not exists "pgcrypto";

-- 1. Tenants (Clinics)
create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  clinic_name text not null,
  city text not null,
  clinic_address text not null,
  country text not null default 'IN' check (country in ('IN', 'International')),
  google_review_url text,
  custom_domain text,
  ai_receptionist_enabled boolean not null default true,
  knowledge_base jsonb not null default '{}'::jsonb,
  knowledge_base_json jsonb not null default '{}'::jsonb,
  staff_members jsonb not null default '[]'::jsonb,
  staff_emails text[] not null default '{}'::text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tenants_owner_user_id_idx on public.tenants(owner_user_id);

-- 2. Tenant Entitlements (Active Subscription Plan & Quotas)
create table if not exists public.tenant_entitlements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null unique references public.tenants(id) on delete cascade,
  plan_tier text not null default 'starter' check (plan_tier in ('starter', 'growth', 'pro', 'elite')),
  max_doctors integer not null default 1,
  articles_limit integer not null default 2,
  status text not null default 'active' check (status in ('active', 'trialing', 'past_due', 'canceled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Doctor Profiles (Public Portfolio & Clinical Credentials)
create table if not exists public.doctor_profiles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  full_name text not null,
  public_slug text not null unique,
  qualifications text not null,
  specialty text not null,
  medical_registration_number text not null,
  city text not null,
  clinic_address text not null,
  consultation_fee numeric(10, 2) not null default 0,
  currency text not null default 'INR' check (currency in ('INR', 'USD')),
  short_bio text not null default '',
  include_in_directory boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists doctor_profiles_tenant_id_idx on public.doctor_profiles(tenant_id);
create index if not exists doctor_profiles_public_slug_idx on public.doctor_profiles(public_slug);

-- 4. Doctor Schedules (Weekly Timings & Slot Duration)
create table if not exists public.doctor_schedules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  doctor_profile_id uuid not null references public.doctor_profiles(id) on delete cascade,
  day_of_week text not null check (day_of_week in ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday')),
  start_time text not null,
  end_time text not null,
  slot_duration_minutes integer not null default 15 check (slot_duration_minutes in (10, 15, 20, 30)),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists doctor_schedules_doctor_profile_id_idx on public.doctor_schedules(doctor_profile_id);

-- 5. Appointments (Direct Slot Bookings, Walk-Ins, Virtual Receptionist & Receipt Summary)
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  doctor_profile_id uuid references public.doctor_profiles(id) on delete set null,
  confirmation_code text not null unique,
  token_number integer not null default 1,
  doctor_name text not null,
  visit_type text not null,
  appointment_date date not null,
  slot_time text not null,
  patient_full_name text not null,
  patient_phone text not null,
  status text not null default 'confirmed' check (status in ('confirmed', 'checked_in', 'completed', 'rescheduled', 'cancelled')),
  is_walk_in boolean not null default false,
  receipt_number text,
  payment_amount numeric(10, 2),
  payment_mode text check (payment_mode in ('UPI', 'Cash', 'Card')),
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists appointments_tenant_date_idx on public.appointments(tenant_id, appointment_date);
create index if not exists appointments_doctor_date_slot_idx on public.appointments(doctor_profile_id, appointment_date, slot_time);

-- 6. Digital Payment Receipts (Permanent Billing Ledger)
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

-- 7. Human Handoffs (Emergency Escalations & Unanswered Inquiry Follow-Ups)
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

-- 8. Doctor Articles (Compliant SEO Patient Education Articles, 3-Stage Editorial Lifecycle & Social Repurposing)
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
  status text not null default 'draft' check (status in ('draft', 'awaiting_doctor_approval', 'published')),
  author_source text not null default 'doctor' check (author_source in ('doctor', 'seo_assistant')),
  seo_assistant_notes text,
  social_repurpose_json jsonb not null default '{}'::jsonb,
  doctor_approved_at timestamptz,
  doctor_approved_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists doctor_articles_tenant_id_idx on public.doctor_articles(tenant_id);
create index if not exists doctor_articles_status_idx on public.doctor_articles(status);

-- Enable Row Level Security on every table
alter table public.tenants enable row level security;
alter table public.tenant_entitlements enable row level security;
alter table public.doctor_profiles enable row level security;
alter table public.doctor_schedules enable row level security;
alter table public.appointments enable row level security;
alter table public.receipts enable row level security;
alter table public.human_handoffs enable row level security;
alter table public.doctor_articles enable row level security;

-- RLS Policies: Tenants
drop policy if exists "Owners can manage their own tenants" on public.tenants;
create policy "Owners can manage their own tenants"
  on public.tenants
  for all
  using (auth.uid() = owner_user_id)
  with check (auth.uid() = owner_user_id);

drop policy if exists "Public can read tenant clinic info for doctor portfolios" on public.tenants;
create policy "Public can read tenant clinic info for doctor portfolios"
  on public.tenants
  for select
  using (true);

-- RLS Policies: Tenant Entitlements
drop policy if exists "Owners can manage their tenant entitlements" on public.tenant_entitlements;
create policy "Owners can manage their tenant entitlements"
  on public.tenant_entitlements
  for all
  using (
    exists (
      select 1 from public.tenants t
      where t.id = tenant_entitlements.tenant_id
        and t.owner_user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.tenants t
      where t.id = tenant_entitlements.tenant_id
        and t.owner_user_id = auth.uid()
    )
  );

-- RLS Policies: Doctor Profiles
drop policy if exists "Owners can manage their doctor profiles" on public.doctor_profiles;
create policy "Owners can manage their doctor profiles"
  on public.doctor_profiles
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Public can read doctor profiles by slug" on public.doctor_profiles;
create policy "Public can read doctor profiles by slug"
  on public.doctor_profiles
  for select
  using (true);

-- RLS Policies: Doctor Schedules
drop policy if exists "Owners can manage their doctor schedules" on public.doctor_schedules;
create policy "Owners can manage their doctor schedules"
  on public.doctor_schedules
  for all
  using (
    exists (
      select 1 from public.tenants t
      where t.id = doctor_schedules.tenant_id
        and t.owner_user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.tenants t
      where t.id = doctor_schedules.tenant_id
        and t.owner_user_id = auth.uid()
    )
  );

drop policy if exists "Public can read active doctor schedules" on public.doctor_schedules;
create policy "Public can read active doctor schedules"
  on public.doctor_schedules
  for select
  using (is_active = true);

-- RLS Policies: Appointments (Tightened — Zero Public PII Exposure)
-- Full patient names, phones, status progression, and receipts are strictly owner-only.
-- Public visitors can ONLY insert new confirmed bookings; slot checks & reschedules use safe RPCs below.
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

-- RLS Policies: Receipts (Strictly Clinic Owner Only)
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

-- RLS Policies: Human Handoffs (Public can insert open tickets; only Owner can read/resolve)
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

-- RLS Policies: Doctor Articles (Drafts & Awaiting Approval are Owner-Only; Public reads only Published)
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

-- =====================================================================
-- Safe Public Booking, Live Queue & Reschedule RPC Functions
-- =====================================================================

-- RPC 1: Publicly check taken appointment slots without exposing any patient PII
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

-- RPC 2: Safe public appointment reschedule verified by BOTH confirmation code + 10-digit patient phone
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

-- RPC 3: Public Waiting-Room TV live token queue (returns masked initials only, zero full patient PII)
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
