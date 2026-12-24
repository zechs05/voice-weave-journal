# Supabase production deployment

## Scope

This deployment is independent of Lovable. GitHub Actions uses the Supabase CLI to apply the repository migration chain and deploy the Edge Functions from `main`.

The workflow has two modes:

- Preview mode lists remote migration history and prints the pending migration plan. It does not change the database or deploy functions.
- Deployment mode repeats the preview, requires the exact text `DEPLOY`, then applies migrations and deploys Edge Functions.

Both modes use a protected GitHub environment named `production`. Configure required reviewers on that environment. The reviewer approval occurs before production secrets are made available.

## Required GitHub configuration

Add these secrets to the GitHub `production` environment:

- `SUPABASE_ACCESS_TOKEN`: Supabase personal access token with access to the project.
- `SUPABASE_DB_PASSWORD`: database password for the linked Supabase project.
- `SUPABASE_PROJECT_REF`: must equal `hxspzfdfyiuouneslkyq`.

Do not commit credentials, paste them into issues, or send them in chat.

## Required Supabase Function secrets

Before deploying, verify the production Supabase project already has the secrets required by the functions. Supabase supplies its standard project URL and API keys to Edge Functions. Application-specific secrets referenced by the repository include:

- `APP_URL`: required by checkout and customer portal functions. It must be the canonical HTTPS production URL.
- `STRIPE_SECRET_KEY`: required by subscription and checkout functions.
- `LOVABLE_API_KEY`: required by coaching, reflection and mood-update AI functions.
- `OPENAI_API_KEY`: required by profile analysis and text translation functions.
- `ELEVENLABS_API_KEY`: required by transcription and voice generation.
- `CARTESIA_API_KEY`: required by the alternate voice-generation provider.
- `AI_SETTINGS_ENCRYPTION_KEY`: required by the shared OpenRouter settings helper to decrypt stored provider settings.

Check the current source before adding or rotating any secret. Keep existing production values. The workflow does not create, print, or overwrite Supabase Function secrets.

## Deployment procedure

1. Confirm the production Supabase project ref is `hxspzfdfyiuouneslkyq`.
2. Confirm a current recoverable database backup exists using the Supabase dashboard or your established backup process.
3. Compare the remote migration history with the repository. Resolve any migration-history drift before deployment. Do not mark migrations as applied merely to make the lists match.
4. Verify the required Function secrets, especially the HTTPS `APP_URL`.
5. Open GitHub Actions and run **Supabase Production Deployment** from the `main` branch.
6. For the first run, leave `apply_changes` set to false. Approve the protected environment and inspect the migration list and dry-run output.
7. Confirm the preview contains only the expected pending migrations. If anything is unexpected, stop and investigate.
8. Start a second workflow run. Set `apply_changes` to true and enter `DEPLOY` in `confirm_production`. Approve the protected environment.
9. Verify the workflow result, then perform the application smoke tests below.

The workflow refuses to target a different Supabase project. It applies migrations before deploying functions so the database schema is ready before new function code is activated. It deploys every function directory except the shared-code directory, and it does not use the destructive `--prune` option.

## Post-deployment smoke tests

- Sign in and sign out.
- Create and read a text journal entry.
- Verify the Free text-entry limit and usage summary.
- Verify the audio reservation, transcription and save flow.
- Verify the weekly audio limit.
- Verify coaching generation and the monthly Free limit.
- Verify the account time zone and local daily, weekly and monthly boundaries.
- Verify Premium subscription status, checkout and customer portal.
- Verify existing journal entries, profiles and subscriptions are intact.
- Review Supabase Function logs for errors without exposing user data or secrets.

## Failure and recovery

- If the migration preview shows unexpected migrations or migration-history drift, stop before the apply run. Reconcile the history and inspect the SQL first.
- If a migration fails, stop the workflow. Do not manually delete migration records or rerun modified SQL against production. Inspect the database state and prepare a reviewed forward-fix or a documented restore plan.
- If a Function deployment fails after migrations succeed, leave the database migrations in place and redeploy the affected function after correcting the cause. Do not roll back schema changes automatically.
- For data corruption or loss, use the verified backup and Supabase recovery procedure. SQL migrations are not automatically reversible.

## Security controls

- The workflow is triggered only by a manual dispatch from `main`.
- The exact project ref is checked before any production command.
- Production secrets are scoped to the protected `production` environment.
- The environment should require an independent reviewer.
- Concurrency prevents overlapping production deployments.
- The workflow does not dump production data into GitHub artifacts or logs.
