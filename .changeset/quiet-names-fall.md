---
'@papra/app': patch
---

Fixed sign-in with custom OAuth2/OIDC providers that don't return a `name` claim (e.g. Synology SSO Server), the preferred username or the email address is now used as the user name.
