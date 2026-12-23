create table if not exists public.ai_provider_settings (
  id integer primary key default 1 check (id = 1),
  api_key_ciphertext text,
  api_key_iv text,
  transcription_model text not null default 'qwen/qwen-audio-3.1-asr-flash',
  text_model text not null default 'qwen/qwen4-35b-a3b',
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

alter table public.ai_provider_settings enable row level security;
revoke all on public.ai_provider_settings from anon, authenticated;
