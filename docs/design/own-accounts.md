# Own accounts (`AUTH_MODE=local`)

Studio can keep its own accounts, with an e-mail address and a password, so an installation needs
nothing but PostgreSQL and object storage. Company sign-in with OpenID Connect stays an option.

**Status:** complete, and the default when `AUTH_MODE` is not set. An installation from before that,
which has `AUTH_ISSUER`, keeps its separate service until a mode is chosen.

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
| Leave an address   | 1 hour     | `/change-email`   | Sent to the current address. Sends the next link to the new one                  |
| Take a new address | 24 hours   | `/change-email`   | Sent to the new address. Changes it, and ends every other link                   |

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

## Company sign-in next to own accounts

When `OIDC_ISSUER` and `OIDC_CLIENT_ID` are set too, the sign-in page also has "Sign in with a
company account". It is the same sign-in as in `oidc` mode
([standalone-oidc.md](standalone-oidc.md)), and people with either kind work in the same teams. With
an `OIDC_*` setting but not both of these, Studio refuses to start.

- **The same address in both ways is two people.** Studio never joins them, whoever comes first. A
  password never opens a company account, and an account in Studio is never found by the company's
  claims.
- **What kind a person has follows the person, not the mode.** Someone without a row in `local_user`
  has a company account. Name, address and password are then changed at the company, and Studio
  answers 403 (`company_account`) to an attempt.
- **Deleting a company account asks for no password**, because Studio has none. An own account
  always needs its password, also when company sign-in is set up.
- **An invitation is for an address.** When two people have it, both confirmed, the first to accept
  it gets it. It stays for the other one when one of them is deleted.
- **The company must have confirmed the address** before it opens an invitation.
  `OIDC_REQUIRE_EMAIL_VERIFIED=false` refuses to start here.
- **Turning company sign-in off, or changing `OIDC_ISSUER`, ends company sessions at once.** A
  session of a company account counts only while its issuer is the one set up.
- **Sessions follow the rules below for everyone.** `OIDC_SESSION_IDLE_HOURS` and
  `OIDC_SESSION_MAX_DAYS` refuse to start here rather than being ignored.
- **`SIGN_UP` is about own accounts only.** Anyone the company lets in gets a person in Studio, with
  no access until someone gives it. `OIDC_JIT=off` and `OIDC_ALLOWED_EMAIL_DOMAINS` narrow that.
- Signing in ends the session the browser had. Signing out ends Studio's session, not the company's.
- A link on another site does not start a company sign-in for someone who is signed in already.
- Without a mail server, `account:link --for company-invitation` prints the page of an invitation
  and makes no account.
- Disabling an own account does not stop the same human at the company from coming in as a new
  person with no access: close both.
- `bootstrap:owner --sub` makes someone with a company account owner; `--email` is an own account.

## The account page

- **Name.** Shown everywhere at once, also in the member lists of brands.
- **Password.** Needs the current one. Every other session and every waiting link ends; the session
  that made the change goes on. The person gets an e-mail about it.
- **E-mail address.** The current address confirms first, then the new one. An open session is
  therefore not enough to take an account over, and nobody gets an address that is not theirs. Until
  both have confirmed, the person signs in with the current address, and the page shows what is
  waiting and can cancel it. Asking again replaces the change that waits.
- **An address that has an account already is not revealed.** The person who asks sees the same
  either way. The owner of that address gets an e-mail that explains it, without a link.
- **The address that was left gets an e-mail** when the change is done. It does not say the new one.
- **Someone who has lost the current mailbox cannot change the address themselves.**
- **Sessions.** The page lists where the person is signed in: browser, start and last use. They can
  end one, or all but the one they are using. What a browser calls itself is kept with the session
  and deleted with it. Network addresses are not kept.
- **Download.** A JSON file with what Studio knows about the person, once an hour. It has no
  password, no session token and no key.
- **Deletion.** Needs the password. The person, their sessions, links, sign-in identities and roles
  are deleted, and so is every invitation sent to their address. Invitations that are over go when
  the person leaves an address. The address is taken off versions, keys and invitations they made.
  Those belong to the organisation and stay.
- **The only owner of an organisation cannot delete their account.** A disabled owner does not
  count. Two owners who delete at the same moment wait for each other, and the second is stopped.
- **Nobody is given a role while they are being deleted.** Accepting an invitation, making an
  organisation, roles from claims and the operator's commands hold the person first
  (`server/lib/hold-person.ts`).
- **The activity log keeps its entries**, as the privacy policy says, until they expire with the
  rest. Other entries may hold the address. The entry about the deletion itself holds neither name
  nor address. Proof of font licences is kept too (`server/lib/forget-person.ts` says why).
- Ten wrong passwords in 15 minutes stop both the change and the deletion, for that person.

With a company account, in either mode, the page has the sessions, the download and the deletion.
Name, address and password belong to the identity provider. Deletion asks for no password, because
Studio has none, and the company account stays: signing in again makes a new person, with nothing
but the roles the provider's claims give (`OIDC_ROLE_MAP`).

## Moving from a separate service

`move:accounts` (`server/lib/own-accounts/move-accounts.ts`) reads the database of a Better Auth
service and writes people, passwords, organisations, roles and open invitations into Studio. How to
run it is in the README.

- **Ids are kept.** Everything in Studio points at a person or a team by id, so nothing else has to
  change. An invitation that was sent still opens: its link holds its old id.
- **Passwords move as they are.** It is the same library with the same hash. A hash of another kind
  would never match, so it is left behind and the person is listed as having none.
- **The old database is read in one transaction that cannot write**, so a change in the middle does
  not give half a picture.
- **All or nothing.** The dry run does the real work and takes it back, so it finds what the real
  run would.
- **The service decides once.** For a team that moves, its roles replace Studio's copy. A team that
  has moved is Studio's own, and a later run does not touch it.
- **Two people with one address stop the move.** Studio never joins people by address.
- A banned person is disabled. An address that was not confirmed stays so.
- Each team gets one line in its activity log. The output has ids and counts only.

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
