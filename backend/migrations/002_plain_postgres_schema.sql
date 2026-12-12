-- Plain PostgreSQL schema based on the app-owned Supabase migrations.
-- Supabase Auth, Storage, RLS policies, realtime, seed data, and vector search
-- are intentionally excluded. User IDs remain UUIDs without auth.users FKs.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  display_name text,
  company_name text,
  avatar_url text,
  phone_number text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL,
  sector text NOT NULL,
  type text NOT NULL DEFAULT 'scratch',
  template_id text,
  outline jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  contents jsonb NOT NULL DEFAULT '{}'::jsonb,
  custom_titles jsonb NOT NULL DEFAULT '{}'::jsonb,
  document_type text NOT NULL DEFAULT 'feasibility',
  language text NOT NULL DEFAULT 'en',
  service_description text DEFAULT '',
  phase1_answers jsonb DEFAULT '{}'::jsonb,
  deleted_at timestamptz
);

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS contents jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS custom_titles jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS document_type text NOT NULL DEFAULT 'feasibility',
  ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS service_description text DEFAULT '',
  ADD COLUMN IF NOT EXISTS phase1_answers jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE TABLE IF NOT EXISTS public.marketplace_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text NOT NULL,
  sector text NOT NULL,
  category text NOT NULL DEFAULT 'Service',
  document_type text NOT NULL DEFAULT 'feasibility',
  contents jsonb NOT NULL DEFAULT '{}'::jsonb,
  custom_titles jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_premium boolean NOT NULL DEFAULT false,
  price_cents integer DEFAULT 0,
  cover_image_url text,
  owner_name text NOT NULL DEFAULT 'ZEBRA',
  owner_type text NOT NULL DEFAULT 'community',
  is_verified boolean NOT NULL DEFAULT false,
  rating numeric(2,1) NOT NULL DEFAULT 0,
  rating_count integer NOT NULL DEFAULT 0,
  summary text,
  full_document text,
  submitted_by_user_id uuid,
  submission_file_path text,
  submission_file_name text,
  review_status text NOT NULL DEFAULT 'approved',
  review_ready_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by_user_id uuid,
  review_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  type text NOT NULL DEFAULT 'info',
  title text NOT NULL,
  message text,
  is_read boolean NOT NULL DEFAULT false,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.knowledge_sectors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  description text,
  color text DEFAULT '#3B82F6',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.knowledge_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  source text,
  sector text,
  language text NOT NULL DEFAULT 'en',
  description text,
  total_chunks integer NOT NULL DEFAULT 0,
  sector_id uuid REFERENCES public.knowledge_sectors(id) ON DELETE SET NULL,
  file_path text,
  file_type text,
  file_size_bytes integer,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'processed', 'failed')),
  error_message text,
  processed_at timestamptz,
  raw_text text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.knowledge_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.knowledge_documents(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL,
  content text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  embedding real[],
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT knowledge_chunks_embedding_dimensions
    CHECK (embedding IS NULL OR cardinality(embedding) = 1024)
);

CREATE TABLE IF NOT EXISTS public.health_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pillar text NOT NULL,
  question_en text NOT NULL,
  question_am text,
  input_type text NOT NULL DEFAULT 'text',
  options jsonb,
  order_index integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.health_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  business_name text NOT NULL,
  sector text NOT NULL,
  language text NOT NULL DEFAULT 'en',
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  overall_score integer,
  rating text,
  pillar_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
  gaps jsonb NOT NULL DEFAULT '[]'::jsonb,
  solutions jsonb NOT NULL DEFAULT '[]'::jsonb,
  summary text,
  status text NOT NULL DEFAULT 'completed',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.chat_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  title text NOT NULL DEFAULT 'New chat',
  language text NOT NULL DEFAULT 'en',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.chat_conversations
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL
    REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.consultant_appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  conversation_id uuid REFERENCES public.chat_conversations(id) ON DELETE SET NULL,
  full_name text NOT NULL,
  email text NOT NULL,
  phone text,
  topic text NOT NULL,
  description text,
  preferred_date date,
  preferred_time text,
  language text NOT NULL DEFAULT 'en',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'cancelled', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('admin', 'moderator', 'user', 'expert')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

CREATE TABLE IF NOT EXISTS public.appointment_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL
    REFERENCES public.consultant_appointments(id) ON DELETE CASCADE,
  changed_by uuid,
  old_status text,
  new_status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.visitor_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text,
  email text,
  rating integer NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.blog_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  slug text NOT NULL UNIQUE,
  excerpt text,
  content text NOT NULL DEFAULT '',
  cover_image_url text,
  published boolean NOT NULL DEFAULT false,
  author_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  sector text,
  currency text NOT NULL DEFAULT 'ETB',
  total_amount numeric(14,2) NOT NULL DEFAULT 0,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.template_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  template_id uuid NOT NULL
    REFERENCES public.marketplace_templates(id) ON DELETE CASCADE,
  amount_etb numeric(10,2) NOT NULL DEFAULT 0,
  payment_method text NOT NULL,
  transaction_ref text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  admin_note text,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.experts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE,
  name text NOT NULL,
  title text NOT NULL,
  industry text NOT NULL,
  bio text NOT NULL DEFAULT '',
  tags text[] NOT NULL DEFAULT '{}',
  price_etb numeric NOT NULL DEFAULT 500,
  years_experience integer NOT NULL DEFAULT 0,
  rating numeric NOT NULL DEFAULT 5,
  appointments integer NOT NULL DEFAULT 0,
  approval_rate integer NOT NULL DEFAULT 95,
  offering text NOT NULL DEFAULT '',
  deliverable text NOT NULL DEFAULT '',
  verified boolean NOT NULL DEFAULT false,
  online boolean NOT NULL DEFAULT false,
  accent text NOT NULL DEFAULT 'from-orange-500/30 to-orange-500/5',
  initials text NOT NULL DEFAULT 'EX',
  applicant_email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.experts
  ADD COLUMN IF NOT EXISTS applicant_email text;

CREATE TABLE IF NOT EXISTS public.expert_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  expert_id uuid NOT NULL REFERENCES public.experts(id) ON DELETE CASCADE,
  expert_user_id uuid,
  full_name text NOT NULL,
  email text NOT NULL,
  phone text,
  topic text NOT NULL,
  description text,
  preferred_date date,
  preferred_time text,
  amount_etb numeric NOT NULL DEFAULT 0,
  payment_method text NOT NULL DEFAULT 'telebirr',
  transaction_ref text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending',
  admin_note text,
  language text NOT NULL DEFAULT 'en',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.business_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  document_type text NOT NULL DEFAULT 'business_proposition',
  title text NOT NULL,
  content jsonb NOT NULL DEFAULT '{}',
  phase1_answers jsonb DEFAULT '{}',
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS projects_user_updated_idx
  ON public.projects (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS projects_deleted_by_user_idx
  ON public.projects (user_id, deleted_at DESC)
  WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS knowledge_chunks_document_id_idx
  ON public.knowledge_chunks (document_id);
CREATE INDEX IF NOT EXISTS knowledge_chunks_sector_idx
  ON public.knowledge_chunks USING GIN ((metadata -> 'sector'));
CREATE INDEX IF NOT EXISTS health_assessments_user_id_idx
  ON public.health_assessments (user_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_conversation
  ON public.chat_messages (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_appointment_audit_log_appt
  ON public.appointment_audit_log (appointment_id, created_at DESC);
CREATE INDEX IF NOT EXISTS knowledge_documents_sector_id_idx
  ON public.knowledge_documents (sector_id);
CREATE INDEX IF NOT EXISTS knowledge_documents_status_idx
  ON public.knowledge_documents (status);
CREATE INDEX IF NOT EXISTS idx_marketplace_templates_review_status_ready_at
  ON public.marketplace_templates (review_status, review_ready_at);
CREATE INDEX IF NOT EXISTS idx_marketplace_templates_submitted_by_user_id
  ON public.marketplace_templates (submitted_by_user_id);
