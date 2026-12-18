---
'@papra/app': minor
---

Custom OIDC providers can now end sessions together with Papra: with `endSessionOnSignOut`, signing out of Papra also signs out at the provider (RP-initiated logout), and with `backchannelLogout`, signing out at the provider ends the Papra sessions (back-channel logout).
