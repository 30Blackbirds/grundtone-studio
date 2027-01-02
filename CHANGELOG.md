# Grundtone Studio — changelog

The studio app deploys continuously from `main`, so each entry below corresponds to a notable
user-facing change rather than a single release tag. The companion SDK
([`@grundtone/saas-client`](./packages/saas-client/CHANGELOG.md)) versions independently via semver.

## Unreleased

### Before you upgrade

- **Three roles instead of five.** Starting this version changes everyone's role: owner and manager
  become owner, admin becomes editor, member and billing become viewer, and an admin of a single
  brand becomes its owner. A manager whose role came from company sign-in becomes editor, because a
  sign-in never makes an owner. Editors can edit every brand in the team, which an admin could not.
  Run `roles:preview` first to see who it is, and which teams would be left without an owner; it
  changes nothing.
- **`OIDC_ROLE_MAP` takes `editor` and `viewer`.** Studio refuses to start with an older name, and
  says what to write instead.
- **The API uses the new names** wherever it takes or gives a role, and refuses the old ones.
- **Accounts in Studio are the default** when `AUTH_MODE` is not set. Nothing changes where
  `AUTH_ISSUER` is set, except a line in the log that asks you to choose.

### Added

- **Access to chosen clients.** A person can be viewer or editor for one or more clients, and gets
  the brands of those clients, also new ones. They see nothing else of the team. Needs accounts in
  Studio or company sign-in, and `AUTHORIZER=local`.
- **A page with the people of a team**: what each one can reach, search, invitations that wait, and
  a page for each person with their roles and the live keys they made.
- **Invite to chosen clients or brands,** and say no to an invitation. An owner sees that in the
  activity.
- **A team can be renamed** in its settings, by an owner. The address stays.
- **Signing in opens the team you used last,** with accounts in Studio and company sign-in.
- **Your teams on the account page,** with your role in each, and a way to leave.
- **`move:accounts`** moves people, passwords, teams and roles from a separate Better Auth service
  into Studio. See "Moving accounts into Studio" in the README.
- **TTF and OTF fonts.** They are packed as WOFF2 in the browser before they are sent. The API still
  takes WOFF2 only. Check that the font's licence allows it to be converted.

### Security

- **Removing someone from a team, or leaving it, also ends their access to its clients and single
  brands.** They kept it before.
- **The list of brands shows only those a person can open.**
- **Someone with access to only some brands is not told who else is in the team**, in versions or
  keys either, and renaming a brand takes a role in the team.
- **An invitation to a brand is used once**, ends with the role in the team, and never lowers a
  role.

### Fixed

- **A brand's own fonts show in Safari.** It sends no `Origin` for fonts, and Studio refused them
  with `403`. A font is now also delivered when the browser says that it fetches a font. A key's
  domains still apply when Safari says which page it is on. Programs that are not browsers are
  refused as before.

### Changed

- **The JavaScript client is MIT,** so it can be built into any app. Studio itself is still
  AGPL-3.0-only.
- **A test key for an app now gets the draft.** It got the published theme before, so an app that
  has one shows the draft from this version on; give it a live key if that is not what you want. The
  answer has `Cache-Control: no-store`, so a saved change shows at the next load. With no draft it
  gets what is published. Live keys and server keys are as before.
- **A new key needs a name**, 1 to 60 characters: `POST /api/projects/{id}/api-keys` takes `name`
  and answers `400` without it. For keys made with a provisioning key it is optional. Older keys
  show how they start until they get a name.
- **The code next to a key starts with a stylesheet link,** which works without JavaScript, and has
  the key in it. Code that needs `@grundtone/saas-client` is gone from there, and the guide says
  that the package cannot be installed yet.
- **The list of keys says "about"** for a time that can be up to an hour too old, and stopping a key
  says that browsers can show the theme until their own copy is too old.
- **An app can read why a theme file was refused,** such as a stopped key. The browser hid the
  answer before, because errors under `/k/` and `/client/` did not allow other sites to read them.
- **An error for a theme file is a short JSON answer for browsers too,** under `/k/` and `/client/`.
  A browser got the app's whole error page before. Status codes and messages are the same.

- **The JavaScript client, version 1.1.0,** loads the brand's fonts, shows its logo and follows the
  visitor's light or dark setting while the page is open. `/client/v1.js` is this version from the
  next deploy, and the older ones are still served. It asks the Studio it came from, no longer a
  fixed address, so a copy of the file on another server needs `data-cdn-base`. See
  [its changelog](./packages/saas-client/CHANGELOG.md).

### Added

- **[Examples](./examples) for Vue, Nuxt, React, Next.js, Svelte and Angular,** each the smallest
  app that gets its look from a brand. They are built and opened in a browser when the client
  changes, and the guide shows the same code. The guide has Angular too.
- **The CDN on the dashboard:** its address, the share of calls it answered itself, and when a
  person last cleared it. An owner can clear the files of the team, at most once a minute
  (`POST /api/orgs/{id}/cdn/clear`); it is written in the activity log. Works with Bunny.net, the
  one CDN Studio can clear. Without one, the page says who delivers the files.
- **A dashboard for each team,** for everyone in it but billing: calls for files and calls to the
  API for each day, data delivered, refused calls, what apps fetch, each app against its limit, and
  what the team uses. Choose 7, 30 or 90 days, a client or a brand, and get the days as CSV. An app
  that met its limit is named with the day. Behind a CDN whose calls are not counted, the page says
  so.
- **Calls are counted for each key:** calls, refusals and bytes for each day (UTC) and kind of file
  (theme, image, font), and calls to the API with a server key. Only sums are kept, never an
  address, a browser or a visitor, and they are deleted after 13 months. Counting happens after the
  answer is sent and is written once a minute, so it cannot delay or stop a delivery. Adds the
  tables `call_count` and `cdn_log_read`.
- **How close each key comes to its limit is kept too:** the most calls in a minute and how many
  were turned away, for each day. `GET /api/orgs/{id}/usage` answers with the numbers of a team, a
  client or a brand for 7, 30 or 90 days. Adds the table `key_load`.
- **Calls that Bunny.net answers itself are counted too,** when `BUNNY_PULL_ZONE_ID` is set and
  logging is on for the pull zone. Studio reads the log once an hour and saves only sums. Without
  it, and with any other CDN, only the calls that reach Studio are counted.
- **Posts and banners in nine sizes** from one heading, line and button, in the look of the brand:
  five for social media and four banners. Three templates, four backgrounds and a picture of your
  own. A size where the text cannot be read is named and left out. Drawn in the browser and only
  downloaded, one by one or as a ZIP; nothing is sent or saved.
- **Every key for an app says what the app is made with:** any website, Vue and Nuxt, React and
  Next.js, or other JavaScript. "API keys" is now "Apps and keys", a list of every place the brand
  is used, and "Connect an app" ends with the steps for that kind with the new key in them. The kind
  can be changed later; the key stays the same. WordPress and phone apps come when their packages
  can be installed. `appKind` (`website`, `vue`, `react`, `javascript`) on the routes that make,
  change and list keys, `website` when none is sent, and `null` for a key that is not for an app.
  Adds the column `api_key.app_kind`; keys for apps from before are `website`.
- **Brands can be grouped by client.** Choose or make a client on "New brand", or "Change client" in
  the menu of a brand. The brands page then shows each client with its brands, and with two or more
  clients a filter that is kept in the address. Moving a brand changes no key, address or version. A
  team without clients sees the list as before. Editors in the team make and move, managers rename,
  and an owner deletes a client that has no brands. `client` on `POST /api/projects`,
  `PUT /api/projects/{id}/client`, and `PATCH` and `DELETE /api/orgs/{orgId}/clients/{clientId}`.
  `GET /api/brands` and `GET /api/projects` say which client a brand has. Adds the table `client`
  and the column `project.client_id`; brands from before have no client.
- **A brand can have a favicon, an app icon and a logo for dark pages** beside its logo, each shown
  where people will meet it and in the preview before it is saved. An icon is square; a PNG has at
  least 48 pixels on each side for a favicon and 512 for an app icon, and a picture that is refused
  is answered with its real size. They are published, compared and copied like the logo.
  `POST /api/projects/{id}/assets/icon` with `kind=favicon` or `appIcon`, and `kind=logoDark` on
  `assets/logo`.
- **Three more addresses that stay the same** beside `/k/{key}/logo.svg`: `logo-dark`, `favicon` and
  `app-icon`, as `.svg` or `.png`. A brand without one of them gives the picture that is used
  instead, in most cases the logo. A brand that is already live has them from its next publish.
- **A brand can be copied.** "Copy brand" in the same menu, for editors in the team. The new brand
  starts with what the editor shows (the draft, or what is live), as a draft with files of its own,
  so the two never change each other. Keys, people and versions are not copied. A brand with its own
  font files asks for the licence again, because each brand has its own proof. The limit and the
  rule for names are those of a new brand. `POST /api/projects/{id}/copy` with `name`.
- **A brand can be deleted.** "Delete brand" in the same menu, for admins of the brand, after typing
  its name. The keys stop at once and everything else goes with them: versions, draft, files, what
  the CDN keeps, invitations and access. What cannot be removed right away is tried again every 10
  minutes by the new job `brand:clean-up`. The name, the address and the place in the team's limits
  are free again. The activity and the confirmations of font licences stay for their set time.
  `DELETE /api/projects/{id}` with `name`. Adds the table `brand_cleanup`.
- **A brand can be renamed.** "Manage brand" at the top of a brand, for editors. Only the name
  changes: its address, keys and files stay, so links and apps keep working. A name another brand in
  the team has is refused. `PATCH /api/projects/{id}` with `name`; the activity keeps both names
  (`project.renamed`).
- **"Try in your app"** on a brand with a draft: choose or make a test key, copy one line of code,
  and see it on the screen when your app has asked, from which site, and whether that site is
  refused. The screen asks again every 3 seconds while it is in view.
- **A test key says when it was used and from where.**
  `GET /api/projects/{id}/api-keys/{keyId}/activity` answers `lastUsedAt`, `domain` and `refused` a
  few seconds after the call. Only test keys keep a domain, only the latest one, and never an
  address of a person. `refused` is a site that is not on the key's list. All other keys are as
  before: the time, at most once an hour.
- **Editors can make, see and stop test keys.** All other keys still need an admin of the brand. An
  API key can never handle keys.
- **A key can change.** `PATCH /api/projects/{id}/api-keys/{keyId}` takes `name` and
  `allowedOrigins`; the key itself stays the same. The activity says what changed
  (`api_key.updated`). In Studio it is "Edit" in the list of keys.
- **A draft can be deleted.** "Delete draft" asks first, and the editor then shows what is live.
  Apps do not notice. Files that only the draft used are removed. `DELETE /api/projects/{id}/config`
  answers `204`, `404` with `no_draft`, or `409` with `never_published`. Saving a theme that is the
  same as what is live leaves no draft; the answer then has `sameAsLive`.
- **The versions say who and why.** Each has its note or "No note", the name of the person or the
  start of the API key that published it, and whether hard-to-read text was accepted.
- **Leaving a brand with changes that are not saved asks first.** You can stay, leave, or save and
  continue. Closing the tab asks too.
- **A page to look before you publish.** "Review and publish" shows what is live next to the draft,
  in light and dark, with every change listed. You can write a note. If some text is hard to read,
  the page says which colours, the contrast, and a colour that works, and asks for a tick before it
  goes on. It never blocks. If somebody changed the draft in the meantime, it asks you to look
  again.
- **Publishing takes a note, and a yes to text that is hard to read.**
  `POST /api/projects/{id}/publish` takes `note`, at most 500 characters. If some text is hard to
  read, it answers `422` with `contrast_not_acknowledged` and the colours, unless
  `acceptPoorContrast` is sent; the version then stores what was accepted. **A script that publishes
  must send this field when its theme has such text.** With `revision` from `GET .../config`, a
  draft that was changed since then is not published (`409` `draft_changed`). The versions list
  returns the note and what was accepted. The command line has `publish --note` and
  `--accept-poor-contrast`.
- **A new brand starts with a whole theme.** "New brand" is a page of its own: a name and one to
  three colours, with the theme shown in light and dark while you choose. The brand and its first
  draft are stored in one step, and nothing is live until you publish. Studio makes the address from
  the name. Two brands in a team cannot have the same name. `POST /api/projects` takes `seeds`, no
  longer needs `slug`, and answers `409` with `name_taken` or `slug_taken`.
- **The first visit asks for the name of your team, and nothing else.** The team's page then shows
  the three steps to a live theme. The old four-step guide is gone. It published by itself and made
  a live key.
- **The limits on brands say the real number.** The texts name no plan and no price.
- **Choose one to three brand colours, and Studio makes the rest.** The Theme page starts with your
  brand colours. Every other colour says "Generated" or "Set by you", in light and dark apart, and
  one press puts a colour back. If text cannot be read on your main colour, the page says which
  colour is used instead; your own is kept. A colour that is hard to read gets a suggestion you can
  take with one press. An older brand keeps its colours until you choose "Make theme from brand
  colours": you see the old and the new next to each other first, and can keep the colours you set.
- **A theme can be saved as one to three brand colours.** `POST /api/projects/{id}/config` now takes
  `seeds` (a main colour, and if you like a second colour and a grey tone) and `overrides` (colours
  set by hand, in light and dark apart). The server makes all 42 colours for both modes from them.
  `GET` on the same address gives the finished tokens and what was chosen. Brands from before are
  not changed: they have no brand colours, all their colours count as set by hand, and their files
  stay the same. The command-line tool and the import work as before; a colour they change counts as
  set by hand. The upgrade adds one empty column, `config_version.theme_source`.
- **Going back gives exactly the files that were published.** `tokens.json` is now the same byte for
  byte. Until now its values were right but in another order.
- **A change and a stopped key take effect sooner.** Publishing, going back and stopping a key now
  clear the copy in Studio first and the CDN after, so an old file cannot come back. A stopped
  public key is refused at the next request that reaches Studio, and within a minute through a CDN.
  A CDN that does not answer never stops a publish; it is counted as
  `grundtone.studio.cdn.purge_failed` for the operator.
- **Two people can publish or go back at the same time.** The changes now wait for each other, so
  one no longer removes the logo and fonts of the other. A draft that names a file the brand does
  not have is refused before anything changes, and the draft is kept.
- **Going back to an older version brings back all of it.** Until now only colours, corners and
  spacing changed; the logo and the fonts stayed those of the newest version. If a file of the old
  version is gone, nothing changes and the page says so. Each logo and font now has a mark of its
  content in its name (`logo-<hash>.svg`), so an upload never replaces a file that a published
  version uses, and a new logo shows when versions are compared. `/k/{key}/logo.svg` and
  `/k/{key}/logo.png` still give the live logo. A logo or font that the live version does not use is
  no longer served.
- **Public pages, logo and fonts in the new look.** The guide, the changelog and the legal pages
  share one layout that is made for reading, and the link at the top leads to Studio for everybody.
  On a phone their tables become cards. Logo and fonts are chosen with the same fields as the rest
  of the editor. The licence of a font is confirmed on each visit before a file is taken, and a file
  that could not be stored is no longer called a wrong file. The emails are shorter, and the
  invitation to a brand says "brand".
- **Sign-in, account, invitations and the first steps in the new look.** Every page before sign-in
  shares one layout with a wall of brand colours, also on a phone. An invitation says which account
  you are signed in with, tells you when it is not the invited one, and lets you change account. The
  account page is one page with your name, email, password, signed-in devices, teams and data. The
  first steps are team, brand, colour and publish, and once there is a team the rest can wait.
  People who may not make a team are told what to do. Errors are shown in your language.
- **Versions, keys, activity, settings and people in the new look.** Versions can be compared two by
  two, and each says who published it and what changed. A new key is shown once, already placed in
  the code to copy, and closing it uncopied asks first. A domain that can never match is named
  before the key is made. The activity can be filtered on every action, shows the IP address on each
  row and says how long rows are kept. People with access to a brand are one list that says where
  the access comes from. On a phone the tables become cards. With accounts that Studio keeps itself,
  the team name is shown without a field, because it cannot be changed there yet.
- **Colours with plain names in the theme editor.** The five most used colours come first, and all
  42 are under them. Each has a picker and a code that follow each other. Text that is not a colour
  is shown with an error and never reaches the draft. Contrast is written in words next to the
  colour, and one notice sums up light and dark. A warning never stops you from saving. The editor
  has four parts: colours, logo, fonts, and corners and spacing, and it says whether there are
  unsaved changes. People who may only look see the values, and who can change them.
- **A large preview in the theme editor.** It shows the theme as a page, as a set of components and
  on a phone, in light or dark, with the name, logo and fonts of the brand. It follows changes
  before they are saved, stays in view while you edit, and says so when the theme or a font cannot
  be shown. Logo and fonts are now shown after a reload too: `GET /api/projects/{id}/assets/{file}`
  answers with the file in the draft, for people with access to the brand.
- **Audit log** — append-only `/orgs/[slug]/audit` page for managers and owners. Captures member
  invitations, role changes, project creations, API-key actions, publishes, and activations with
  before/after data. Cursor-paginated, filterable by action.
- **Own accounts, first part (not ready for use).** With `AUTH_MODE=local` people sign in and out
  with an e-mail address and a password that Studio keeps itself, with no other service. Accounts
  cannot be created yet. The mode is off unless chosen; `oidc` and `better-auth` are unchanged.
- **Own accounts, links by e-mail (not ready for use).** With `AUTH_MODE=local` people can confirm
  their address, choose a new password and sign in with a link. Each link works once. A new password
  ends every session. Without a mail server the operator makes the link with `account:link`. Adds
  the table `local_link`.
- **Own accounts, first owner and sign-up (being built).** With `AUTH_MODE=local` the operator makes
  the first owner with `bootstrap:owner`, and invited people create their own account and choose the
  password through a link in an e-mail. `SIGN_UP=open` lets anyone create one. The invitation is
  still waiting after the address is confirmed.
- **Own accounts, the account page (being built).** With `AUTH_MODE=local` people change their name,
  password and e-mail address, see where they are signed in and end sessions, download their data
  and delete their account. A new address is confirmed from the current one first. The only owner of
  an organisation cannot delete their account. With `AUTH_MODE=oidc` the page now has sessions, a
  complete download and deletion too. Migration `0023` adds columns to `app_session` and
  `local_link`.
- **Own accounts, with company sign-in next to them.** With `AUTH_MODE=local` and `OIDC_ISSUER` and
  `OIDC_CLIENT_ID` set, the sign-in page has both ways in. The same address in both is two separate
  people. A company account has no name, address or password to change in Studio.
- **A company sign-in that fails** now leads back to the sign-in page, which says why in plain words
  and offers another try. Before it was a bare error page. The button on the sign-in page with
  `AUTH_MODE=oidc` did nothing and is a link now.
- **Less data to Sentry.** When Sentry is on, the server no longer sends request and response
  bodies, local variables or the values in database queries, and the browser removes link tokens and
  e-mail addresses from page addresses.
- **Five-tier organization roles** — `billing → member → admin → manager → owner` following the
  Sentry model. Owner is granted automatically to whoever creates the org. Dedicated member-detail
  page at `/orgs/[slug]/members/[memberId]` with role radio list, hierarchical assignment guard, and
  a per-member view of direct project memberships.
- **Privacy, DPA, sub-processors, integration guide** — public pages at `/privacy`, `/dpa`,
  `/sub-processors`, and `/docs/install`. Install guide carries copy-pasteable snippets for script
  tag, Vue, Nuxt, React, and Svelte. New footer links to all four. SDK bundles now emit SHA-384
  Subresource Integrity (SRI) hashes alongside the `.js` files.
- **"What is an API key?" tooltip** on the project's API-key panel.
- Auth + multi-tenant dashboard (Better Auth, organizations, invites, roles)
- Token editor with live preview (colors, typography, radius)
- API-key management with hash-at-rest and one-time plaintext display
- Publish pipeline (immutable per-version blobs + active pointer)
- Version history with one-click rollback
- `@grundtone/saas-client` SDK distributed via CDN bundle
- Danish + English localization
- Skip-link a11y baseline
- This changelog

### Changed

- **New menu.** The side menu is now a bar at the top with Brands, People, Activity and Settings. On
  a phone it is a bar at the bottom, so a section is one tap away. Switch team, account and language
  are in the top bar.
- **Brands replaces the dashboard.** Every brand is a card in its own colour that says which version
  is live, if a draft waits, and how many colour pairs are hard to read. Below are the things that
  wait for you and the latest changes. The counts of organizations and tokens are gone.
- **A brand's page is painted in its colour.** The colour follows the editor while you change it.
- You only see brands you have access to, also in a team where you handle billing.
- **Each part of a brand has its own address:** Theme, Versions, API keys and People. You can
  bookmark it, share it and use the back button. The old address of a brand still works.
- Studio opens on the team you visited last.
- Every page in Studio has its own title, and projects are called brands in the menu.
- **New look, first part.** Studio is now ink on paper, in light and dark, so the only strong colour
  on a page is the customer's. Buttons have a raised edge, corners are the same everywhere, and each
  project on the dashboard shows its main colour as a scale of tones. All text in Studio has a
  contrast of at least 4.5:1. The theme preview still shows the customer's own look.
- **Secret and provisioning keys work without a sign-in service.** With `AUTHORIZER=local` Studio
  checks `sk_…` and `prov_…` keys against its own database. Before, every such key was answered with
  401 unless a separate auth service was running. `AUTHORIZER=pdp` still uses the auth service.
- **An invitation whose e-mail cannot be sent is kept.** The page says that it is saved but not
  sent. Before, it was saved while the page showed an error.
- **Clearer limits for API keys.** The requests-per-minute limit shown on a secret key is now
  applied. Member lists, organisation actions and the account export are for people only. Deleting
  an organisation revokes its keys.
- **Member-management hierarchy** — actors can only assign or change roles strictly below their own
  rank. Owners are the only ones who can manage other owners.
- **One rule for both kinds of invitation.** With `AUTH_MODE=oidc`, project invitations now ask for
  an e-mail address the identity provider has confirmed, like organisation invitations do.
  `OIDC_REQUIRE_EMAIL_VERIFIED=false` turns it off for both.
- Migration `0003_sentry_style_org_roles.sql` renames existing org `admin` members to `manager` so
  their "admin on every project" semantics survive the five-tier rollout.

### Removed

- **The tab "Components" on a project.** The preview next to the token editor shows the theme on
  real components. The tab's search, its controls and the code to copy are gone with it.
- **The page `/sentry-example-page`.** The address now answers 404. The README says how to check
  your own Sentry.

### Fixed

- **Import and version history** — the token editor now shows the new values right after a DTCG
  import or a switch to an older version. Before, it kept the old values, and the next save wrote
  them back.
- **DTCG import into a published project** — the file is now merged with the published version when
  there is no draft. Before, anything the file did not contain, such as logo and fonts, was missing
  from the new draft.
- Import and switching version ask you to save or discard unsaved changes first.
