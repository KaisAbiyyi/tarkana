# Auth email setup (signup confirmation and password recovery)

The web app handles two link forms: token-hash links (`/auth/confirm?token_hash=...`) and the
default PKCE `{{ .ConfirmationURL }}` links, which come back to `/auth/confirm?code=...`.
Use the token-hash templates below. PKCE links only work in the browser that made the request,
and a mail scanner that opens one uses it up. Token-hash links are used only when the player
presses the button on the page.

## Supabase dashboard checklist

Replace `https://<production-domain>` with the real web origin.

1. **Authentication > URL Configuration**
   - Site URL: `https://<production-domain>` (no trailing slash; the templates build links from it).
   - Redirect URLs: `https://<production-domain>/auth/confirm**` and
     `https://<production-domain>/auth/callback**`. Add the same two for each preview or local
     origin that needs sign-in.
2. **Authentication > Sign In / Providers > Email**
   - Confirm email: on.
   - Minimum password length: 8.
   - Keep the minimum interval between emails at 60 seconds. The app relies on it to tell a
     resend apart from a new signup (anything over 30 seconds works).
3. **Authentication > Emails > Confirm signup**: subject `Confirm your Tarkana email`, body = the
   whole of `supabase/templates/confirm-signup.html`. That file is the source of truth; its link is:

   ```html
   <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&redirect_to={{ .RedirectTo }}">Confirm your email</a>
   ```

4. **Authentication > Emails > Reset password**: subject `Reset your Tarkana password`, body = the
   whole of `supabase/templates/reset-password.html` (source of truth). Its link is:

   ```html
   <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery">Reset your password</a>
   ```

5. Configure custom SMTP, then test with approved test identities: signup, confirmation,
   recovery, a reused link and an expired link.

The templates are shared with every client of the project, so emails for accounts created in the
Android app also link to the web confirmation page.

## Template notes

- Edit the files in `supabase/templates/` and paste them into the dashboard again. Do not edit the
  dashboard copy on its own. `supabase/config.toml` points local Supabase at the same files.
- The logo is `static/email/logo.png`, loaded from `{{ .SiteURL }}/email/logo.png`. Deploy the web
  app before installing the templates, or the logo shows its alt text.
- Both templates say the link expires in 1 hour. Change the text if the OTP expiry changes.

## Behaviour notes

- Allowed `type` values: `email`, `signup`, `recovery`.
- Setting a new password is possible for 15 minutes after a verified recovery link, in the same
  browser.
- A password reset signs out every other session of the account, including the Android app, which
  then has to sign in with the new password. An access token already issued stays valid until it
  expires wherever it is checked without asking Auth. If signing out fails, the player is told that
  other devices may still be signed in.
- A warning `Signup email was rate limited` can mean the project-wide email quota is used up: the
  player sees the usual message but receives nothing.
- Email requests are rate limited per IP and per address
  (`src/lib/server/auth/email-request-limit.ts`). Supabase's own limits also apply.

## Local test with real emails

With a local Supabase that has `enable_confirmations = true`, the two templates above and
`http://127.0.0.1:4173/**` as an allowed redirect URL, set `MAILPIT_URL` to its mail catcher and
run `npm run test:e2e -- src/routes/auth`.
