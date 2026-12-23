# @elements/community-issues

An issue tracker for an app: bug reports, requests and customer support. A
person, another system or an agent submits an issue. The issue's page shows
where the issue stands as four steps, and a timeline of every comment and
every change with who made it and when. The package has five pages, three
JSON routes, the bodies of two emails and the functions an app calls from
its own code.

The package has no users table. The app passes a `user` hook that returns
a name for a user id, and an `authorize` hook that decides who may do what.

## Integration

Each example below is copied from a scaffold that builds with this
package, and says which one. Most are from the services scaffold, where a client
files a support request in a portal and staff answer it. Names that start
with `#app/` are that scaffold's own files.

### Install

```bash Terminal
elements install @elements/community-issues
```

The build applies the package's migration, which creates the
`communityIssues` schema.

### Config Keys

From the services scaffold:

```jsoc config.jsoc
communityIssues: {
  defaultVisibility: "private",
},
```

No key holds a path or an address. The app's `index.ts` routes each page,
each wrapper page passes the package's template the links it shows, and the
app builds the address in each email. The Routes section below has all
three.

One more key is for an app with submitters who have no account. The store
scaffold lets a shopper with no account file a request and follow it by a
link, so it sets the secret that signs the link's key:

```jsoc config.jsoc
trackingSecret: env("SUPPORT_SECRET", "store-development-support-secret"),
```

Development runs on the second argument. Production needs `SUPPORT_SECRET`
set to a long random string. With the key left out, no issue has a tracking
key.

### Setup

From the services scaffold:

```ts setup/packages.ts
import config from "#config";
import * as auth from "@elements/auth";
import * as communityIssues from "@elements/community-issues";
import type { IssuesOptions } from "@elements/community-issues";
import { authorizeCommunityIssues } from "#app/shared/guard";
import {
  onRequestOpened,
  onRequestStatusChanged,
  supportAssignees,
  supportPerson,
} from "#app/shared/support/requests";

// onCommented and onClosed are not passed: a reply is read on the request's
// page, and a close is a change of status, which onStatusChanged reports.
communityIssues.configure(config.communityIssues as IssuesOptions, {
  authorize: authorizeCommunityIssues,
  currentUserId: () => auth.currentUser()?.id ?? null,
  user: supportPerson,
  assignees: supportAssignees,
  onOpened: onRequestOpened,
  onStatusChanged: onRequestStatusChanged,
});
```

The options are cast to `IssuesOptions` because `config.jsoc` types
`defaultVisibility` as a string and the package types the option as the
`IssueVisibility` enum.

The `authorize` hook returns `true` to allow an action. The services scaffold
keeps one row of roles for each action. A signed-in client files, reads and
answers requests, and the package itself shows a private request only to
its submitter and to staff. Staff are the people the hook allows `Triage`:

```ts app/shared/guard.ts
import * as auth from "@elements/auth";
import { CommunityIssuesAction } from "@elements/community-issues/models";
import { SIGNED_IN, STAFF } from "./access";

const COMMUNITY_ISSUES: Record<CommunityIssuesAction, string[]> = {
  [CommunityIssuesAction.Read]: SIGNED_IN,
  [CommunityIssuesAction.Create]: SIGNED_IN,
  [CommunityIssuesAction.Comment]: SIGNED_IN,
  [CommunityIssuesAction.Triage]: STAFF,
};

/** @server */
export function authorizeCommunityIssues(action: CommunityIssuesAction): boolean {
  auth.requireRoles(COMMUNITY_ISSUES[action]);

  return true;
}
```

`STAFF` is `["staff"]` and `SIGNED_IN` is an empty list of roles, which any
signed-in user passes. Both are exported from the app's
`app/shared/access.ts`. `auth.requireRoles` is a function of
`@elements/auth`. It throws `AuthError` when nobody is signed in and
`ForbiddenError` when a role is missing.

### Routes

From the services scaffold. The app's `index.ts` decides every path. Staff
triage every request under `/b/support`. The fixed paths are routed before
the one that takes a number:

```ts index.ts
import supportIssues from "#app/pages/support/issues";
import supportIssue from "#app/pages/support/issue";
import supportNewIssue from "#app/pages/support/new-issue";
import supportMyIssues from "#app/pages/support/my-issues";
import supportLabels from "#app/pages/support/labels";

app.route("/b/support", supportIssues);
app.route("/b/support/new", supportNewIssue);
app.route("/b/support/mine", supportMyIssues);
app.route("/b/support/labels", supportLabels);
app.route("/b/support/:number", supportIssue);
```

Each route is a wrapper page of two files. The wrapper calls the package's
`load` and puts the package's template in the app's layout. The wrapper's
template passes `links`, the addresses the page links to, written with the
paths `index.ts` routes. `links` is required, and its type lists what the
page needs, so a wrapper that leaves a link out is a compile error:

```ts app/pages/support/issue/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/community-issues/pages/issue";
import { shellFor } from "#app/shared/shell";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({
    shell: shellFor(req),
    data: load(req, res),
  });
}
```

```ehtml app/pages/support/issue/template.ehtml
import "./style.css";
import favicon from "#app/shared/assets/favicons/favicon.svg";
import type { IssueData } from "@elements/community-issues/pages/issue";
import { Issue } from "@elements/community-issues/pages/issue/template";
import { Shell } from "#app/shared/site";
import { SiteLayout } from "#app/shared/templates/site-layout";

<html lang="en" class="page-support-issue" (
  shell: Shell = { sidebarOpen: true, userName: "" },
  data: IssueData,
)>
  <head>
    <title>{data.title}</title>
    <meta name="description" content="One support request: its status, its replies and its history.">
    <link rel="icon" type="image/svg+xml" href={favicon} />
  </head>
  <body>
    <SiteLayout {shell} active="issues">
      <Issue
        {data}
        links={{
          issues: "/b/support",
          labels: "/b/support/labels",
          signIn: "/account/sign-in",
        }}
      />
    </SiteLayout>
  </body>
</html>
```

The other wrappers have the same two files with the folder, tag, data type
and links type of their row in the Pages table. The issues page takes a
function for the page of one issue:

```ehtml app/pages/support/issues/template.ehtml
<Issues
  {data}
  links={{
    issue: (number: number) => `/b/support/${number}`,
    newIssue: "/b/support/new",
    myIssues: "/b/support/mine",
    labels: "/b/support/labels",
  }}
/>
```

The same pages can be routed a second time under another path, with other
links. The services scaffold shows a client their own requests in its portal
with three more routes, and each portal wrapper passes links that stay in
the portal:

```ts index.ts
import portalRequests from "#app/pages/portal/my-issues";
import portalRequest from "#app/pages/portal/issue";
import portalNewRequest from "#app/pages/portal/new-issue";

app.route("/portal/requests", portalRequests);
app.route("/portal/requests/new", portalNewRequest);
app.route("/portal/requests/:number", portalRequest);
```

```ehtml app/pages/portal/my-issues/template.ehtml
<MyIssues
  {data}
  links={{
    issues: "/portal",
    issue: (number: number) => `/portal/requests/${number}`,
    newIssue: "/portal/requests/new",
    signIn: "/account/sign-in",
  }}
/>
```

```ehtml app/pages/portal/issue/template.ehtml
<Issue
  {data}
  links={{
    issues: "/portal/requests",
    labels: "/b/support/labels",
    signIn: "/account/sign-in",
  }}
/>
```

The portal's page of one issue links back to `/portal/requests`, where the
portal routes the My issues page. Only staff are shown the link to the
labels page, so it names the staff address.

The JSON API is a router with relative routes. The app mounts it at the
path it wants. The SaaS scaffold mounts it under `/api`, so its routes are
`/api/issues`, `/api/issues/:number` and `/api/issues/:number/comments`:

```ts index.ts
import { router as issuesRouter } from "@elements/community-issues/router";

app.route("/api/*", issuesRouter);
```

The app builds each full address of an issue's page, because only the app
knows its own address and its route. `getAppUrl()` is the framework's
function for the app's address. `trackingQuery(issue)` returns `?key=<key>`
for an issue with a tracking key and `""` for an issue with none:

```ts app/shared/support/requests.ts
import { getAppUrl } from "@elements/app";
import * as communityIssues from "@elements/community-issues";
import type { Issue } from "@elements/community-issues/models";

/** @server */
export function requestUrl(issue: Issue): string {
  return `${getAppUrl()}/portal/requests/${issue.number}${communityIssues.trackingQuery(issue)}`;
}
```

The app gives that address to `issueReceivedData` and
`issueStatusChangedData` for the two emails, as the Hooks section shows. An
app whose JSON API answers a caller outside the app also passes the function
as the `trackingUrl` hook, and `POST /issues` then answers with it:

```ts setup/packages.ts
communityIssues.configure(config.communityIssues as IssuesOptions, {
  authorize: authorizeCommunityIssues,
  trackingUrl: requestUrl,
});
```

The package calls `authorize` for each API request with `source` set to
`IssueSource.Api` and the request. The SaaS scaffold's hook allows an API
request that carries the app's token, and reads its table for a page:

```ts app/shared/guard.ts
import type { Request } from "@elements/app";
import config from "#config";
import { CommunityIssuesAction, IssueSource } from "@elements/community-issues/models";

/** @server */
export function hasSupportApiToken(request: Request | undefined): boolean {
  const token = config.supportApiToken;
  const sent = String(request?.headers.authorization ?? "");

  return token !== "" && sent === `Bearer ${token}`;
}

/** @server */
export function authorizeCommunityIssues(
  action: CommunityIssuesAction,
  about: { source: IssueSource; request?: Request },
): boolean {
  if (about.source === IssueSource.Api) {
    return hasSupportApiToken(about.request);
  }

  return isOpenTo(COMMUNITY_ISSUES[action]);
}
```

`config.supportApiToken` is the app's own key,
`supportApiToken: env("SUPPORT_API_TOKEN", "")`. With it empty the API
refuses every request. `isOpenTo` and `COMMUNITY_ISSUES` are the SaaS scaffold's
table of who each action is open to, in the same file.

### Menu

From the services scaffold. The menu is the `AREAS` list of the app's
`app/shared/templates/site-layout/index.ehtml`, and the tracker's two
entries are its Support area:

```ts app/shared/templates/site-layout/index.ehtml
{ page: "issues", label: "Issues", href: "/b/support", icon: "inbox", audience: "staff" },
{ page: "labels", label: "Labels", href: "/b/support/labels", icon: "list", audience: "staff" },
```

`audience` is a field of the services scaffold's own menu: who sees the entry.
The page of one issue, the new issue page and the page of a person's own
issues have no entry: the issues page links to them.

### Hooks

**`@elements/auth`, through `currentUserId`, `user` and `assignees`.** The
package has no users table. From the services scaffold:

```ts app/shared/support/requests.ts
import * as auth from "@elements/auth";
import type { Assignee, Person } from "@elements/community-issues/models";
import { isStaff } from "#app/shared/routes";

const STAFF_BADGE = "Staff";

/** @server */
export function supportPerson(userId: string): Person | null {
  const user = auth.findUser(userId);

  if (!user) {
    return null;
  }

  return {
    name: user.name || user.email,
    badge: isStaff(user.roles) ? STAFF_BADGE : null,
  };
}

/** @server */
export function supportAssignees(): Assignee[] {
  return auth
    .listUsers()
    .filter((user) => isStaff(user.roles))
    .map((user) => ({ id: user.id, name: user.name || user.email }));
}
```

`isStaff` is the app's function that is true for a user with the `staff`
role.

**`@elements/email`, through `onOpened` and `onStatusChanged`.** The
package writes the body of each email and the app wraps the body in an
`@email` template of its own. Each hook runs inside the transaction that
writes the issue, so the store scaffold's hooks schedule a job, and the job
sends after the issue is committed. From the store scaffold:

```ts setup/packages.ts
onOpened: (issue) => {
  new SendRequestEmailJob({
    kind: "received",
    number: issue.number,
    from: null,
    key: `support-received:${issue.id}`,
  }).schedule();
},
onStatusChanged: (issue, from) => {
  new SendRequestEmailJob({
    kind: "statusChanged",
    number: issue.number,
    from,
    key: `support-status:${issue.id}:${issue.updatedAt.getTime()}`,
  }).schedule();
},
```

The two hooks are members of the store scaffold's `communityIssues.configure`
call. `SendRequestEmailJob` is the store scaffold's job. The data's `to` is the
address a submitter with no account gave. It is `null` for a signed-in
submitter, and the job then reads the address of `submitterUserId`:

```ts app/jobs/send-request-email.ts
import { Job } from "@elements/app";
import * as auth from "@elements/auth";
import * as communityIssues from "@elements/community-issues";
import type { IssueStatus } from "@elements/community-issues/models";
import * as email from "@elements/email";
import RequestReceivedEmail from "#app/emails/request-received";
import RequestStatusChangedEmail from "#app/emails/request-status-changed";
import { requestUrl } from "#app/shared/support/requests";

/** Which of the two support emails the job sends. */
export type RequestEmailKind = "received" | "statusChanged";

export interface SendRequestEmailFields {
  kind: RequestEmailKind;

  /** The number of the support request. */
  number: number;

  /** The status the request had, for the email about a change of status. */
  from: IssueStatus | null;

  /** The key that keeps a second run of the job from mailing twice. */
  key: string;
}

/* The address a support email goes to: the one a guest typed, or the
   address of the signed-in submitter. */
function addressOf(to: string | null, userId: string | null): string | null {
  if (to !== null) {
    return to;
  }

  return userId === null ? null : auth.findUser(userId)?.email ?? null;
}

export class SendRequestEmailJob extends Job<SendRequestEmailFields> {
  static maxAttempts = 5;
  static timeoutMs = 60_000;

  run() {
    const { kind, number, from, key } = this.fields;
    const issue = communityIssues.findIssue(number, { userId: null, staff: true });
    const layout = email.layoutData();

    if (kind === "received") {
      const data = communityIssues.issueReceivedData(issue, requestUrl(issue));
      const to = addressOf(data.to, data.submitterUserId);

      if (to !== null) {
        email.send({
          to,
          subject: data.subject,
          body: new RequestReceivedEmail({ layout, data }),
          kind: "transactional",
          userId: data.submitterUserId ?? undefined,
          idempotencyKey: key,
        });
      }

      return;
    }

    if (from === null) {
      return;
    }

    const data = communityIssues.issueStatusChangedData(issue, from, requestUrl(issue));
    const to = addressOf(data.to, data.submitterUserId);

    if (to !== null) {
      email.send({
        to,
        subject: data.subject,
        body: new RequestStatusChangedEmail({ layout, data }),
        kind: "transactional",
        userId: data.submitterUserId ?? undefined,
        idempotencyKey: key,
      });
    }
  }
}
```

`requestUrl` is the app's function from the Routes section. It builds the
full address of the request's page, and the address is the link in each
email's body. `RequestReceivedEmail` and `RequestStatusChangedEmail` are the app's
`@email` templates around the package's two bodies. The services scaffold's
template of the first:

```ehtml app/emails/issue-received/index.ehtml
import "./style.css";
import type { IssueReceivedData } from "@elements/community-issues/models";
import { IssueReceivedBody } from "@elements/community-issues/emails/issue-received/template";
import type { LayoutData } from "@elements/email/models";
import { Layout } from "@elements/email/emails/layout/template";

/**
 * The email a client gets when a support request is received: the issues
 * package's body inside the email package's layout. setup/packages.ts sends
 * it from the onOpened hook.
 *
 * @email
 */
<html lang="en" (
  layout: LayoutData,
  data: IssueReceivedData,
)>
  <head>
    <title>{data.subject}</title>
  </head>
  <body class="email issue-received">
    <Layout data={layout}>
      <IssueReceivedBody {data} />
    </Layout>
  </body>
</html>
```

The status email is the same with `IssueStatusChangedData` and
`<IssueStatusChangedBody>` from
`@elements/community-issues/emails/issue-status-changed/template`.

**`@elements/community-discuss`, through its `references` and
`onReferenced` hooks.** A post of the discussion board that says `#12`
shows issue 12 as a link with the issue's title and status, and the issue's
timeline says which thread mentioned it. Neither package imports the other.
From the SaaS scaffold:

```ts app/shared/community.ts
import * as auth from "@elements/auth";
import type { Reference, ReferenceSource } from "@elements/community-discuss/models";
import * as communityIssues from "@elements/community-issues";
import type { Viewer } from "@elements/community-issues/models";
import { isStaff } from "./routes";

/** @server */
export function issuesViewer(): Viewer {
  const user = auth.currentUser();

  return { userId: user?.id ?? null, staff: user ? isStaff(user.roles) : false };
}

/** @server */
export function issueReferences(text: string): Reference[] {
  const found: Reference[] = [];

  for (const match of text.matchAll(/#(\d+)/g)) {
    const reference = communityIssues.referenceFor(Number(match[1]), issuesViewer());

    if (reference !== null) {
      found.push({
        token: reference.token,
        url: `/b/support/${reference.number}`,
        title: reference.title,
        state: reference.state,
        variant: reference.variant,
      });
    }
  }

  return found;
}

/** @server */
export function noteIssueMention(reference: Reference, from: ReferenceSource): void {
  communityIssues.noteMention(Number(reference.token.slice(1)), from);
}
```

```ts setup/packages.ts
communityDiscuss.configure(config.communityDiscuss, {
  references: issueReferences,
  onReferenced: noteIssueMention,
});
```

`referenceFor` returns the issue's number, title and status and no address.
The app adds `url` with the path its `index.ts` routes the issue's page at.
The SaaS scaffold's call passes its other hooks too, which the README of
`@elements/community-discuss` shows. The loop is a `for`, not a `map`,
because `referenceFor` reads the database and the build waits for a call in
a loop.

## Tables

Schema `communityIssues`. A column that ends in `UserId` is the id of a row
in the app's users table. It is a plain `uuid` with no foreign key, because
the users belong to the app.

| Table | Columns | Keys and references |
|---|---|---|
| `issues` | `id`, `createdAt`, `updatedAt`, `number`, `title`, `body`, `status`, `closeReason`, `closedAt`, `closedByUserId`, `visibility`, `source`, `submitterUserId`, `submitterName`, `submitterEmail`, `assigneeUserId`, `clientKey`, `editedAt`, `removedAt`, `removedByUserId`, `removedReason`, `lastActivityAt`, `search` | Primary key `id`. `number` is an identity column and is unique. `clientKey` is unique where it is not null. A check requires `submitterUserId` or `submitterEmail`. A check holds that `closedAt` and `closeReason` are set exactly when `status` is `closed`. |
| `comments` | `id`, `createdAt`, `updatedAt`, `issueId`, `authorUserId`, `authorName`, `authorEmail`, `body`, `source`, `editedAt`, `removedAt`, `removedByUserId`, `removedReason` | `issueId` references `issues` with `on delete cascade`. A check requires `authorUserId` or `authorEmail`. |
| `events` | `id`, `createdAt`, `updatedAt`, `issueId`, `kind`, `actorUserId`, `fromStatus`, `toStatus`, `closeReason`, `labelId`, `assigneeUserId`, `mentionTitle`, `mentionUrl` | `issueId` references `issues` and `labelId` references `labels`, both with `on delete cascade`. Checks hold that each kind fills its own columns and leaves the others null. One `mentionedIn` event for each `(issueId, mentionUrl)`. |
| `labels` | `id`, `createdAt`, `updatedAt`, `name`, `color`, `description` | `lower(name)` is unique. |
| `issueLabels` | `issueId`, `labelId`, `createdAt`, `updatedAt` | Primary key `(issueId, labelId)`. Both reference their table with `on delete cascade`. |

`body` is Markdown, stored as typed. It is rendered when a page shows it
and is never stored as HTML.

Two columns hold a value the database works out. `search` is a generated
`tsvector` of the title and the body, with a GIN index, and `listIssues`
searches it with `websearch_to_tsquery`. `lastActivityAt` is stored because
the lists sort by it: the function that adds a comment or an event sets it
in the same transaction. No count is stored. The queries that read an issue
count its comments.

## Enums

Each is a Postgres enum type in the schema and a TypeScript enum exported
from `.` and `./models`. The TypeScript values are the Postgres labels.

| Postgres type | TypeScript enum | Values |
|---|---|---|
| `issueStatus` | `IssueStatus` | `open`, `inProgress`, `waitingOnCustomer`, `resolved`, `closed` |
| `closeReason` | `CloseReason` | `completed`, `notPlanned`, `duplicate` |
| `issueVisibility` | `IssueVisibility` | `public`, `private` |
| `issueSource` | `IssueSource` | `web`, `api`, `email`, `agent` |
| `labelColor` | `LabelColor` | `neutral`, `info`, `success`, `warning`, `danger`, `accent` |
| `eventKind` | `EventKind` | `statusChanged`, `labelAdded`, `labelRemoved`, `assigned`, `unassigned`, `mentionedIn` |

A label color is the name of an `@elements/ui` badge variant, so a label
takes its color from the app's theme.

`CommunityIssuesAction` is a TypeScript enum that is passed to the `authorize` hook
and is not stored.

## Status

An issue is `open` when it is submitted. Staff move it to `inProgress`,
`waitingOnCustomer`, `resolved` or `closed`. A close takes a reason. The
lists count `open`, `inProgress` and `waitingOnCustomer` under Open, and
`resolved` and `closed` under Closed.

Every change of status is a `statusChanged` event with the status before,
the status after, who changed it and when. The top of the issue page shows
four steps: Open, In progress, Resolved, Closed. The second step reads
"Waiting on customer" while the issue waits for the submitter. When the
submitter comments on an issue that waits on the customer, the issue goes
back to `open`.

## Privacy

An issue is `public` or `private`. The `defaultVisibility` option sets the
visibility of an issue whose submitter did not choose one. A support desk
that receives order numbers and addresses sets it to `"private"`.

A private issue is read by its submitter and by staff. Staff are the people
the `authorize` hook allows `CommunityIssuesAction.Triage`. For anyone else, every
page, every `@rpc` function, every JSON route and every exported function
that takes an issue's number throws the same `NotFoundError` as for a
number no issue has, the lists and the counts leave the issue out, and
`referenceFor` returns `null`.

A submitter who is a name and an email address has no user id and cannot
sign in. With the `trackingSecret` option set, that submitter's issue has a
tracking key: the HMAC-SHA256 of the issue's id with the secret, in
base64url. `submitIssue` returns the key, and `trackingKey(issue)` and
`trackingQuery(issue)` return it for the app's own code. The new issue form
opens the issue's page with `?key=<key>` in the address after a submit, and
the app writes the same query in the link of both emails. Whoever opens the
issue page with the key in its address reads the issue as its submitter does, private or not, and sees the comment
form. A comment sent from it has the name and the email address the issue
was submitted with, and it moves an issue that waits on the customer back
to `open`. The key holder sees no button to edit, close or triage, and the
functions behind those buttons refuse. The key opens no other issue. A
wrong key, a missing key and a removed issue get the same `NotFoundError`
as before.

The `authorize` hook is still called: `Read` for the page, and `Comment`
for the comment with `about.keyIssueId` set. An app that lets a submitter
with no account answer returns `true` for `Comment` when `about.userId` is
`null` and `about.keyIssueId` is set.

With `trackingSecret` empty there are no keys, and only staff read the
private issue of a submitter with no account. An issue submitted by a
signed-in user never has a key: its submitter signs in to read it.

## Configuration

`configure(opts?: IssuesOptions, hooks?: IssuesHooks): void` is called in
the app's `setup/packages.ts`. "Integration" above shows the call.

| Option | Type | Default | What it sets |
|---|---|---|---|
| `pageSize` | `number` | `25` | How many issues a list page shows. |
| `defaultVisibility` | `IssueVisibility` | `IssueVisibility.Public` | The visibility of an issue whose submitter did not choose one. |
| `trackingSecret` | `string` | `""` | The secret that signs tracking keys. With one set, an issue whose submitter has no account has a tracking key, and the issue page shows the issue to whoever opens it with `?key=<key>` in the address. Empty means no keys. See Privacy. |

No option holds a path or an address. The app's `index.ts` routes the
pages and mounts the router, and each wrapper page passes `links`.

## Hooks

| Hook | Type | What it does |
|---|---|---|
| `authorize` | `(action: CommunityIssuesAction, about: IssuesRequest) => boolean \| Promise<boolean>` | Returns `true` to allow the action. Any other answer refuses. With no hook, every page, `@rpc` function and JSON route throws `ForbiddenError`. |
| `currentUserId` | `() => string \| null \| Promise<string \| null>` | The id of the current user. Null, or no hook, is nobody signed in. |
| `user` | `(userId: string) => Person \| null \| Promise<Person \| null>` | The `{ name, avatarUrl?, badge? }` of a user. Null, or no hook, shows "Member". |
| `assignees` | `() => Assignee[] \| Promise<Assignee[]>` | The `{ id, name }` of each user an issue can be assigned to. With no hook the issue page has no assignee control. |
| `onOpened` | `(issue: Issue) => unknown` | Called when an issue is submitted. An app emails the submitter from it. See Emails. |
| `onCommented` | `(issue: Issue, comment: Comment) => unknown` | Called when a comment is added. |
| `onStatusChanged` | `(issue: Issue, from: IssueStatus, byUserId: string \| null) => unknown` | Called when the status changes, with the status the issue had. An app emails the submitter from it. See Emails. |
| `onClosed` | `(issue: Issue, byUserId: string \| null) => unknown` | Called when an issue is closed, after `onStatusChanged`. |
| `trackingUrl` | `(issue: Issue) => string \| Promise<string>` | The full address of the issue's page for its submitter, which the app builds from `getAppUrl()`, its own route and `trackingQuery(issue)`. `POST /issues` answers with it as `trackingUrl`. With no hook the answer has no address. |

A hook may be async, as a function that reads the app's database is. The
package awaits every hook before it uses the result, so an `authorize` hook
that rejects stops the call before anything is read or written. Each `on`
hook is called inside the package's `db.tx()`: the hook's writes commit
with the package's, and a throw in the hook undoes both.

## Permissions

The package decides, and the hook allows an action only by returning
`true`. A hook that returns `false`, returns nothing, or throws refuses the
action, and the package throws `ForbiddenError`. A hook that forgets a
`return` therefore opens no page. The hook may throw `AuthError` for a
person who is not signed in, and that error reaches the app's error handler
unchanged, so the app can send the person to sign in.

The package allows nothing on its own. A visitor who is not signed in reads
a public issue only when the hook returns `true` for `CommunityIssuesAction.Read`
with a null `userId`.

The hook's second argument says who is acting and on which issue:

```ts
interface IssuesRequest {
  userId: string | null;   // the current user, from currentUserId
  source: IssueSource;     // web for a page or its buttons, api for a JSON route
  issueNumber?: number;    // the issue acted on, when there is one
  request?: Request;       // the request of a JSON route
  keyIssueId?: string;     // the issue's id, when the person holds its tracking key
  probe: boolean;          // true when the package only asks, to decide which buttons to show
}
```

| Action | Guards |
|---|---|
| `Read` | The `issues`, `issue` and `my-issues` pages. `GET /issues/:number`. |
| `Create` | The `new-issue` page. `createIssue`. `POST /issues`. |
| `Comment` | `postComment`. `saveComment` and `removeCommentById` on a comment of one's own. `changeStatus` to close or reopen an issue of one's own. `saveIssue` on an issue of one's own. `POST /issues/:number/comments`. |
| `Triage` | The `labels` page. `changeStatus` to any status on any issue. `saveIssueLabels`, `assignIssue`, `changeVisibility`, `saveIssue`, `removeIssueByNumber`, `restoreIssueByNumber`, `removeCommentById` and `restoreCommentById` on anyone's issue or comment. `saveLabelRow`, `deleteLabelRow`. Reading private and removed issues. |

Rate limits and spam checks are the app's. The package has none. The
`authorize` hook is where they go: it is called before every action with
the user, the issue and, for a JSON route, the request, so it can count the
comments of a user or the submissions of an IP address and return `false`
when there are too many. A call with `probe: true` does nothing, so a hook
that counts skips it.

## Exports

Every function that takes an issue's number also takes a `Viewer`:

```ts
interface Viewer {
  userId: string | null;   // null is nobody signed in
  staff: boolean;          // staff read every issue
  keyIssueId?: string;     // the one issue read by its tracking key; the issue page sets it
}
```

The functions never work out who the current user is, and they do not call
`authorize`: the app's route has decided that the caller may act. They do
hold the visibility rule. A viewer who cannot read an issue gets a
`NotFoundError`.

| Function | What it does |
|---|---|
| `openIssue(input: NewIssue): Issue` | Submits an issue and calls `onOpened`. |
| `submitIssue(input: NewIssue): SubmittedIssue` | Submits an issue and returns `{ number, key, status, created }`. `key` is the issue's tracking key, or `""` when it has none. With a `clientKey`, a second call with the same key returns the first issue with `created: false`. |
| `issueStatus(number, viewer): IssueStatusReport` | Where an issue stands: its status, when it was opened, when it last changed and its count of comments. |
| `findIssue(number, viewer): IssueWithLabels` | The issue with its labels and its count of comments. |
| `listIssues(filter: IssueFilter, viewer): IssueWithLabels[]` | The issues the viewer can read, the last active first. The filter has `open`, `status`, `labelId`, `assigneeUserId`, `submitterUserId`, `text`, `limit` and `offset`. |
| `countIssues(filter, viewer): IssueCounts` | How many issues pass the filter, as `{ open, closed }`. |
| `commentOn(number, body, viewer, by?: CommentBy): Comment` | Adds a comment and calls `onCommented`. With no user in the viewer, `by` gives the name and email address. |
| `setStatus(number, status, viewer, closeReason?): Issue` | Changes the status, records the event, and calls `onStatusChanged` and, for a close, `onClosed`. |
| `closeIssue(number, reason: CloseReason, viewer): Issue` | `setStatus` to `closed` with a reason. |
| `reopenIssue(number, viewer): Issue` | `setStatus` to `open`. |
| `setLabels(number, labelIds: string[], viewer): Label[]` | Gives the issue exactly these labels and records each one added and removed. |
| `assign(number, assigneeUserId: string \| null, viewer): Issue` | Assigns the issue, or unassigns it with `null`, and records the events. |
| `setVisibility(number, visibility, viewer): Issue` | Makes the issue public or private. |
| `editIssue(number, { title, body }, viewer): Issue` | Changes the title and the body and sets `editedAt`. |
| `removeIssue(number, reason, viewer): Issue` | Removes the issue. See Moderation. |
| `restoreIssue(number, viewer): Issue` | Puts a removed issue back. |
| `listComments(number, viewer): Comment[]` | The comments, the oldest first. A removed comment has an empty `body`. |
| `editComment(commentId, body, viewer): Comment` | Changes a comment. Only its author and staff can. |
| `removeComment(commentId, reason, viewer): Comment` | Removes a comment. Only its author and staff can. |
| `restoreComment(commentId, viewer): Comment` | Puts a removed comment back. Only staff can. |
| `listEvents(number, viewer): IssueEvent[]` | The events, the oldest first. |
| `listLabels(): LabelWithCount[]` | Every label with its count of issues. |
| `saveLabel(input: NewLabel): Label` | Adds a label, or with an `id` changes it. |
| `deleteLabel(labelId): void` | Deletes a label. Every issue loses it. |
| `referenceFor(number, viewer): Reference \| null` | The issue as another page shows a mention of it. See References. |
| `noteMention(number, mention: Mention): boolean` | Records a mention on the issue's timeline. See References. |
| `issueReceivedData(issue: Issue, url: string): IssueReceivedData` | What the email to the submitter of a new issue says, for `<IssueReceivedBody>`. `url` is the full address of the issue's page, which the app builds. |
| `issueStatusChangedData(issue: Issue, from: IssueStatus, url: string): IssueStatusChangedData` | What the email about a change of status says, for `<IssueStatusChangedBody>`. `url` is the full address of the issue's page, which the app builds. |
| `trackingKey(issue): string` | The issue's tracking key, or `""` when it has none. See Privacy. |
| `trackingQuery(issue): string` | `?key=<key>` for an issue with a tracking key and `""` for an issue with none. The app writes it after its own address of the issue's page. |
| `isTrackingKey(issue, key): boolean` | Whether `key` is the issue's tracking key, compared in constant time. |

`./models` also exports the helpers the pages use: `statusName`,
`statusTone`, `closeReasonName`, `sourceName`, `statusSteps`, `isOpen`,
`ago` and `issueNumbersIn`.

## Pages

Each page is a folder under `src/pages/`: a `load(req, res)` function and
a template with two attributes, `data` and `links`. `data` is what `load`
returns. `links` holds the addresses the page links to, and the app's
wrapper page writes it. The app writes the route and the `<html>` page
around the template. The Route column is an example: the app's `index.ts`
decides each path.

| Folder | Tag | Data type | Links type | Example route | What `load` checks and reads |
|---|---|---|---|---|---|
| `issues` | `<Issues>` | `IssuesData` | `IssuesLinks` | `/issues` | `Read`. The query's `state` (`open` or `closed`), `label` (a label id), `assignee` and `author` (a user id or `me`), `q` and `page`. |
| `issue` | `<Issue>` | `IssueData` | `IssueLinks` | `/issues/:number` | `Read`. `req.params.number` and `req.query.key`. With the issue's tracking key in `key`, the viewer reads the issue as its submitter does and `data.key` holds the key. Throws `NotFoundError` for an issue the viewer cannot read. |
| `new-issue` | `<NewIssue>` | `NewIssueData` | `NewIssueLinks` | `/issues/new` | `Create`. With nobody signed in the form asks for a name and an email address. |
| `my-issues` | `<MyIssues>` | `MyIssuesData` | `MyIssuesLinks` | `/issues/mine` | `Read`. The current user's issues, private ones too, with status and last update. The query's `page` for the open list and `closedPage` for the resolved and closed list. |
| `labels` | `<Labels>` | `LabelsData` | `LabelsLinks` | `/issues/labels` | `Triage`. |

The route of the `issue` page has a `:number` parameter. An app that routes
the pages under one path routes the fixed paths before the one with
`:number`. The routes, the menu entries and a wrapper page are under
"Integration".

Each page's `index.ts` exports its links type and its data type. Every
member of a links type is required.

| Links type | Member | The address of |
|---|---|---|
| `IssuesLinks` | `issue: (number: number) => string` | The page of the issue with a number. Each row's title links to it. |
| | `newIssue: string` | The new issue page. |
| | `myIssues: string` | The My issues page. |
| | `labels: string` | The labels page. Only staff are shown the link. |
| `IssueLinks` | `issues: string` | The issues page, for the link back. |
| | `labels: string` | The labels page. Only staff are shown the link. |
| | `signIn: string` | The app's sign-in page. A signed-out visitor is shown the link. |
| `NewIssueLinks` | `issues: string` | The issues page, for the link back and Cancel. |
| | `issue: (number: number) => string` | The page of the issue with a number, with no query. The browser opens it after a submit, with `?key=<key>` after it for an issue with a tracking key. |
| `MyIssuesLinks` | `issues: string` | The issues page, for the link back. |
| | `issue: (number: number) => string` | The page of the issue with a number. |
| | `newIssue: string` | The new issue page. |
| | `signIn: string` | The app's sign-in page. |
| `LabelsLinks` | `issues: string` | The issues page, with no query. Each label's count links to it with `?label=<id>` after it. |

The same page can be routed at two paths with two sets of links, as a staff
page and as a customer page. "Integration" shows both.

Each list page reads one page of issues from the database, `pageSize` at
most, the last active first. The filters and the page number are in the
page's address. Each filter, tab and page link is a query such as
`?state=closed&page=2`, which the browser opens on the path it is on, so
those links need no path. The filter form of the `issues` page is a GET
form with no path, so the browser requests the filtered list without
running any script.

The pages are laid out in one column 820px wide. Each page's heading is an
`@elements/ui` `PageHeader`. The filters of the `issues` page are a
`ToolbarForm`, the `labels` page is a `FormSection` and a `TableFrame`, the
`new-issue` form is a `FormSection`, and the details of the `issue` page
are a `DetailList`. The lists of issues are rows of a title over one line
of facts, and the comments are cards, so neither is a table in a
`TableFrame`.

## Templates

`./templates/*` exports three parts an app can use in a page of its own:
`body` (`<Body markdown>`, the safe Markdown renderer), `status-steps`
(`<StatusSteps steps>`, with `statusSteps(status, closeReason)` from
`./models`) and `issue-list` (`<IssueList rows issue>`, where `issue` is
the app's function from an issue's number to the address of its page).

## Emails

The package writes the body of each email and the app sends it. A body is a
template with no `<html>`, exported from
`@elements/community-issues/emails/<folder>/template`. It takes one
attribute, `data`, which a function of the package returns. The package
sends no email and builds no HTML string.

| Folder | Tag | Data type | Data function | The hook an app sends it from |
|---|---|---|---|---|
| `issue-received` | `<IssueReceivedBody>` | `IssueReceivedData` | `issueReceivedData(issue, url)` | `onOpened` |
| `issue-status-changed` | `<IssueStatusChangedBody>` | `IssueStatusChangedData` | `issueStatusChangedData(issue, from, url)` | `onStatusChanged` |

Both data types have `to`, `submitterUserId`, `name`, `subject`, `number`,
`title` and `url`. `url` is the full address of the issue's page, and it is
the one link in the body. The app builds it and passes it to the data
function: `getAppUrl()`, the path the app routes the issue's page at, the
number, and `trackingQuery(issue)`, which is `?key=<key>` for a submitter
with no account when the `trackingSecret` option is set.
`to` is the address the
submitter gave. It is `null` when the submitter is a signed-in user, and
the app then reads the address of `submitterUserId` from its own users.
`IssueStatusChangedData` also has `status`, `statusName`, `fromStatusName`
and `closeReasonName`.

The link in a body has the class `button`, which the app's email stylesheet
styles. The app writes an `@email` template around the body and sends it
from the hook. Each hook is called inside the package's `db.tx()`, so an
app that must send only after the issue is committed schedules a job in the
hook. "Integration" shows the template, the two hooks and the job.

A signed-in submitter and staff open a private issue's page from the link.
A submitter with no account opens it too when the `trackingSecret` option
is set, because the link carries the issue's tracking key. See Privacy.

## API

Another system or an agent submits an issue, reads its status and comments
on it through three JSON routes. The app mounts the package's router in its
`index.ts` at the path it wants, as "Integration" shows. The routes below
are relative to that path.

Each route calls the `authorize` hook first with `source: "api"` and the
request, so the app decides how a caller proves who it is, for example
with a key in the `Authorization` header. The package stores no keys. The
caller is the user the `currentUserId` hook returns, and is staff when the
hook allows `Triage` for the request.

### `POST /issues`

Needs `Create`.

```ts
interface SubmitBody {
  title: string;
  body?: string;                    // Markdown
  name?: string;                    // the person the issue is for
  email?: string;                   // required when currentUserId returns null
  visibility?: "public" | "private";
  source?: "api" | "email" | "agent";   // "api" when left out
  key?: string;                     // sending the same key again returns the first issue
}
```

It answers 201, or 200 when the key was used before:

```json
{
  "number": 128,
  "key": "",
  "status": "open",
  "created": true,
  "trackingUrl": "https://example.com/issues/128"
}
```

`key` in the answer is the issue's tracking key. It is `""` when the app
set no `trackingSecret` and when the caller is a signed-in user. It is not
the `key` the request sent.

`trackingUrl` is the full address of the issue's page for its submitter. It
is in the answer only when the app passes the `trackingUrl` hook, which
builds the address from the app's own route. The package knows no path, so
with no hook the answer has the number and the key and no address.

```bash Terminal
curl -X POST https://example.com/api/issues \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $SUPPORT_KEY" \
  -d '{
    "title": "Order 1042 arrived damaged",
    "body": "The box was crushed and the lid is cracked.",
    "name": "Lee Wong",
    "email": "lee@example.com",
    "source": "agent",
    "key": "order-1042-damaged"
  }'
```

An agent that gets no answer sends the same request again with the same
`key`. The second request files nothing and returns the first issue.

### `GET /issues/:number`

Needs `Read`. It answers 200:

```json
{
  "number": 128,
  "title": "Order 1042 arrived damaged",
  "status": "inProgress",
  "statusName": "In progress",
  "closeReason": null,
  "createdAt": "2026-12-23T17:02:11.000Z",
  "lastActivityAt": "2026-12-23T18:40:03.000Z",
  "commentCount": 2
}
```

`issueStatus(number, viewer)` returns the same object to the app's own
code.

### `POST /issues/:number/comments`

Needs `Comment`.

```ts
interface CommentBody {
  body: string;                     // Markdown
  name?: string;
  email?: string;                   // required when currentUserId returns null
  source?: "api" | "email" | "agent";
}
```

It answers 201 with
`{ "id": "...", "number": 128, "createdAt": "2026-12-23T18:40:03.000Z" }`.

The routes return dates, and a JSON caller receives each one as an ISO 8601
string, as above. A caller whose `Accept` header names `application/ejson`
receives Elements JSON, which keeps each one a `Date`.

A route that fails throws, and the app's error handler answers: 403 when
`authorize` refuses, 404 for an issue the caller cannot read, 422 for a
body that is not valid.

## Moderation

Staff are the people the `authorize` hook allows `CommunityIssuesAction.Triage`.

- **Remove a comment.** The Remove button on a comment, or
  `removeComment(commentId, reason, viewer)`. The row stays, with
  `removedAt`, `removedByUserId` and `removedReason`. The issue shows "This
  comment was removed." where the comment was, so the comments around it
  keep their place. The text of a removed comment is not sent to any
  browser. Staff see the reason. An author can remove a comment of their
  own.
- **Put a comment back.** The Put back button, or `restoreComment`.
- **Remove an issue.** The Remove issue button, or `removeIssue(number,
  reason, viewer)`. Only staff can read a removed issue. It leaves the
  lists and the counts, and its page is not found for everyone else, its
  submitter too.
- **Put an issue back.** The Put issue back button, or `restoreIssue`.
- **Make an issue private.** The Visibility control on the issue page, or
  `setVisibility`. A public issue whose text has a customer's address or
  order number is made private this way.
- **Edit.** Staff can change the title, the body and any comment. The
  issue or the comment then shows "edited".
- **Stop a person from posting.** Refuse them in the `authorize` hook. The
  package keeps no list of blocked users.

Text that people type is Markdown and is rendered by `<MessageResponse>`
from `@elements/ui`. HTML in the text shows as text, and a link or an image
opens only an `http`, `https` or `mailto` address or a path of the app.

## References

`@elements/community-discuss` shows `#128` in a thread as a link with the
issue's title and status, and the issue's timeline shows "mentioned this
in" with a link to the thread. Neither package imports the other. The app
connects the two with the board's `references` and `onReferenced` hooks,
which "Integration" shows.

`referenceFor` returns `{ token: "#128", number, title, state, variant }`,
and `null` for a private issue the viewer cannot read, so the title of a
private issue is never shown in a thread to someone who could not open the
issue. It returns no address: the app adds the address of the issue's page
from its own route before it passes the reference on. `noteMention` takes `{ title, url, byUserId }` and records one event
for each `url`, however many times the thread is saved. The `url` must
start with `/` or with `https://`.

## Tests

`elements test` runs the tests. They cover every exported function, every
database constraint, each page's `load` and template, the three JSON
routes, the data and the body of each email, hostile text in every field a person types, the `authorize` hook
for each action, an async hook that rejects, and a private issue read by
another customer through every page, `@rpc` function, JSON route and
exported function.
