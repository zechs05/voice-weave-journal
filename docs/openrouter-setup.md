# OpenRouter AI provider setup

The app uses one administrator-managed OpenRouter key for shared AI requests.

## Required Supabase Edge Function secret

Generate a random encryption secret once, for example:

```sh
openssl rand -hex 32
```

Set the result as the Supabase Edge Function secret named `AI_SETTINGS_ENCRYPTION_KEY`. Keep it private and do not rotate it after saving an API key unless you first re-encrypt the stored key.

The Edge Functions also require the standard Supabase environment values, including `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.

## Deploy

1. Apply the migration `20261223170000_create_ai_provider_settings.sql`.
2. Deploy the `ai-settings`, `transcribe-audio`, and `enhance-text` Edge Functions.
3. Confirm the administrator account has the `admin` role in `user_roles`.
4. Open Settings and use the AI Provider section to enter the OpenRouter key.
5. Select the text model and save. The endpoint validates the key before storing the encrypted value.

The API key is encrypted with AES-GCM before storage. The browser never receives the key or ciphertext. Only authenticated administrators can read or update provider settings. Regular users call the transcription and text functions using their own authenticated session.

## Default models

- Transcription: `qwen/qwen-audio-3.1-asr-flash`
- Journal text: `qwen/qwen4-35b-a3b`

The text model can also be changed to `deepseek/deepseek-v4.1-flash` in Settings.
