# Own accounts (`AUTH_MODE=local`)

Studio can keep its own accounts, with an e-mail address and a password, so an installation needs
nothing but PostgreSQL and object storage. Company sign-in with OpenID Connect stays an option.

**Status:** being built. The first owner, invitations, sign-up, signing in and out and links by
e-mail work. People cannot change or delete their account yet. The mode is off unless it is chosen,
and it is not ready for a real installation.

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
| `local_link`    | The one-time links that are waiting, as hashes                                 |

`local_user` is separate because the library finds people by e-mail address, and `app_user` may hold
the same address twice: Studio never joins two sign-ins because their addresses match.

## Making an account

| Who             | How                                                                                                                               |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| The first owner | The operator runs `bootstrap:owner --email`. It prints a link for choosing a password                                             |
| Someone invited | Creates it from the invitation, with the invited address, and chooses a password by e-mail                                        |
| Anyone          | Only with `SIGN_UP=open`. The account has no access until someone gives it, or creates an organisation where `ORG_CREATION=users` |

- **There is no first person who takes a new Studio.** Only someone who can run a command against
  the database makes an owner out of nothing.
- **The invitation is checked by the server.** It must be open, and it is good for its own address
  only. The page is a convenience.
- **Sign-up asks for a name and an address, not a password.** The password is chosen through a link
  in an e-mail, which confirms the address too. So nobody can prepare an account for someone else
  and know its password, and signing in never tells whether an address was free. If the hour has
  passed, the person asks for a new link.
- **An invitation does not confirm the address.** Its link is part of a page address, which can end
  up in an access log.
- **The answer to a sign-up is the same whether the address has an account or not**, and it is given
  before that is looked up. Only the e-mail tells: choose a password, or "you already have an
  account".
- **The invitation survives.** Its page follows along through sign-up, the e-mail and sign-in.
- **An invitation that cannot be mailed is saved**, and the page says that it was not sent. With no
  mail server at all, `account:link --for invitation` makes one link that takes the person from
  choosing a password to accepting. The link is not written to the log.
- Sign-up has no puzzle against robots. The limits below and the invitation do that work.

## Links by e-mail

| Link               | Lasts      | Opens             | What it does                                                                     |
| ------------------ | ---------- | ----------------- | -------------------------------------------------------------------------------- |
| Confirm an address | 24 hours   | `/verify`         | Marks the address as confirmed. Opens no session                                 |
| Choose a password  | 1 hour     | `/reset-password` | Sets the password, confirms the address, ends every session and every other link |
| Sign in            | 10 minutes | `/sign-in-link`   | Opens a session when the person presses the button                               |

- **Studio makes the links itself.** The library's confirmation link works until it expires, however
  often it is opened. Studio's are rows that are deleted when they are used, inside the transaction
  that uses them.
- **The token is in the fragment (`#token=…`).** A browser never sends that part to a server, so it
  stays out of access logs. The page takes it off the address and sends it with `POST`.
- **The person must press a button.** Opening the address does nothing, so a mail scanner that opens
  links, even one that runs scripts, neither uses a link up nor confirms an account that someone
  else made.
- **Asking for a link always gets the same answer**, before the account is looked up. An unknown
  address, a disabled person and a mail server that is down look like success.
- **A sign-in link does not confirm an address.** Someone else may have made the account and know
  its password. A person with an unconfirmed address gets the confirmation e-mail instead, which
  asks them to confirm only their own account.
- **A link never moves someone from one account to another.** A person who is signed in as someone
  else is asked to sign out first, and the link is kept.
- **A new password and a sign-in wait for each other** on the person's row, so a sign-in that was
  under way leaves no session behind.
- An expired link is kept for 7 days, so the page can say that it expired rather than that it is
  unknown. A link stops working when the person is disabled, for good, or when the address changes.
- A new password is written to the activity log of the person's organisations, without the password,
  and the person gets an e-mail about it.

Without a mail server (`SMTP_HOST` unset) no link is sent or logged. The pages say so, and the
operator can make a link: `pnpm account:link --email <address> --for password`. Sign-up is closed
too.

## Rules

- A wrong password and an unknown address get the same answer.
- An address must be confirmed before its owner can sign in. `OIDC_REQUIRE_EMAIL_VERIFIED` does not
  change that here.
- 10 tries per address and 60 per network address in 15 minutes, whether the account exists or not.
  A successful sign-in or a new password clears the count for the address.
- 5 e-mails of each kind, sign-up included, per address and 30 per network address in 15 minutes. A
  network address can use, or guess at, 60 links in 15 minutes.
- An IPv6 visitor is counted by network (/64), because one connection has all the addresses in it.
- A session ends after 8 hours without a request, and 7 days after sign-in.
- The session cookie has another name than in `oidc` mode, so nobody stays signed in when the mode
  changes.
- Request bodies never go to error monitoring, and a failed query is logged without its values. The
  browser takes link tokens and e-mail addresses out of page addresses before it reports an error.

## Still to come

1. The account page: name, password, e-mail, sessions, deletion.
2. Company sign-in next to own accounts.
