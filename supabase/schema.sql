-- Cliniva Multi-Tenant Healthcare Practice SaaS Schema
-- Run this script in your Supabase SQL Editor before signing up your first doctor.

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

-- 5. Appointments (Booked via Virtual Front-Desk Receptionist or Clinic Staff)
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  doctor_profile_id uuid references public.doctor_profiles(id) on delete set null,
  confirmation_code text not null unique,
  doctor_name text not null,
  visit_type text not null,
  appointment_date date not null,
  slot_time text not null,
  patient_full_name text not null,
  patient_phone text not null,
  status text not null default 'confirmed' check (status in ('confirmed', 'rescheduled', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists appointments_tenant_date_idx on public.appointments(tenant_id, appointment_date);

-- 6. Human Handoffs (Emergency Escalations & Unanswered Inquiry Follow-Ups)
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

-- 7. Doctor Articles (Compliant SEO Patient Education Articles)
create table if not exists public.doctor_articles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  doctor_profile_id uuid references public.doctor_profiles(id) on delete set null,
  doctor_name text not null,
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
  status text not null default 'draft' check (status in ('draft', 'published')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists doctor_articles_tenant_id_idx on public.doctor_articles(tenant_id);

-- Enable Row Level Security
alter table public.tenants enable row level security;
alter table public.tenant_entitlements enable row level security;
alter table public.doctor_profiles enable row level security;
alter table public.doctor_schedules enable row level security;
alter table public.appointments enable row level security;
alter table public.human_handoffs enable row level security;
alter table public.doctor_articles enable row level security;

-- RLS Policies: Tenants
create policy "Owners can manage their own tenants"
  on public.tenants
  for all
  using (auth.uid() = owner_user_id)
  with check (auth.uid() = owner_user_id);

create policy "Public can read tenant clinic info for doctor portfolios"
  on public.tenants
  for select
  using (true);

-- RLS Policies: Tenant Entitlements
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
create policy "Owners can manage their doctor profiles"
  on public.doctor_profiles
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Public can read doctor profiles by slug"
  on public.doctor_profiles
  for select
  using (true);

-- RLS Policies: Doctor Schedules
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

create policy "Public can read active doctor schedules"
  on public.doctor_schedules
  for select
  using (is_active = true);

-- RLS Policies: Appointments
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

create policy "Public visitors can check appointments for a clinic"
  on public.appointments
  for select
  using (true);

create policy "Public visitors can insert confirmed appointments"
  on public.appointments
  for insert
  with check (true);

create policy "Public visitors can reschedule appointments"
  on public.appointments
  for update
  using (true)
  with check (true);

-- RLS Policies: Human Handoffs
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
  with check (true);

-- RLS Policies: Doctor Articles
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
