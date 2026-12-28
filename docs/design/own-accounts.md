# Own accounts (`AUTH_MODE=local`)

Studio can keep its own accounts, with an e-mail address and a password, so an installation needs
nothing but PostgreSQL and object storage. Company sign-in with OpenID Connect stays an option.

**Status:** being built. Signing in and out works. The mode is off unless it is chosen, and it is
not ready for a real installation.

## How it works

1. The Better Auth library runs inside Studio. It checks the password and says who the person is.
2. Studio opens its own session, the same kind as in `oidc` mode. The database holds only a hash of
   the session token, and the person is read again on every request, so a disabled person is out at
   once.
3. From there everything is the same as in `oidc` mode: teams, roles and access checks.

The library has no session store. It would keep its tokens in plain text, so its own session is
discarded as it is made (`server/lib/own-accounts/library.ts`).

## Data

| Table           | What                                                                           |
| --------------- | ------------------------------------------------------------------------------ |
| `app_user`      | Every person, whatever way they sign in                                        |
| `local_user`    | The people with an own account. Same id as `app_user`, and one row per address |
| `local_account` | The password, as a salted scrypt hash                                          |

`local_user` is separate because the library finds people by e-mail address, and `app_user` may hold
the same address twice: Studio never joins two sign-ins because their addresses match.

## Rules

- A wrong password and an unknown address get the same answer.
- An address must be confirmed before its owner can sign in. `OIDC_REQUIRE_EMAIL_VERIFIED` does not
  change that here.
- 10 tries per address and 60 per network address in 15 minutes, whether the account exists or not.
  A successful sign-in clears the count for the address.
- An IPv6 visitor is counted by network (/64), because one connection has all the addresses in it.
- A session ends after 8 hours without a request, and 7 days after sign-in.
- The session cookie has another name than in `oidc` mode, so nobody stays signed in when the mode
  changes.
- Request bodies never go to error monitoring, and a failed query is logged without its values.

## Still to come

1. E-mails: confirm an address, choose a new password, sign in with a link.
2. The first owner, sign-up and invitations.
3. The account page: name, password, e-mail, sessions, deletion.
4. Company sign-in next to own accounts.
