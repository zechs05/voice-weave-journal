# Cloud PDF generation

The `generate-book-pdf` Edge Function loads the authenticated user's journal entries and photo paths, renders the book HTML, asks Browserless Chrome to compile an A5 PDF, stores the PDF in the private `generated-books` bucket, and returns a seven-day signed download URL.

## Required configuration

Create a Browserless account and obtain an API token. The function uses the Browserless PDF REST endpoint, which accepts raw HTML and returns PDF bytes.

Set the function secrets in the Supabase project:

```sh
supabase secrets set BROWSERLESS_URL=https://production-sfo.browserless.io/pdf BROWSERLESS_TOKEN=YOUR_BROWSERLESS_TOKEN
```

Use the region URL assigned to your Browserless account if it differs.

## Deploy

From the repository root:

```sh
supabase db push
supabase functions deploy generate-book-pdf
```

Supabase supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. The function validates the caller's access token, checks for an active Premium subscription, and scopes journal entry queries to the authenticated user.

The PDF is saved in the private `generated-books` bucket. The returned signed URL expires after seven days.
