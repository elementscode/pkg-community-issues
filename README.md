# @elements/community-issues

A help desk and issue tracker for an app: support tickets, bug reports and requests. A
person, another system or an agent submits an issue. The issue's page shows
the issue's status as four steps, and a timeline of every comment and every
change with who made it and when. The package has five pages, three JSON
routes and the bodies of two emails. It has no users table: the app's hooks
say who is signed in and who is staff.

## Integration

### Install

```bash Terminal
elements install @elements/community-issues
```

### Config Keys

No key must be set. The three keys have working defaults and are listed
under Configuration.

### Setup

```ts setup/packages.ts
import * as communityIssues from "@elements/community-issues";
import { CommunityIssuesAction } from "@elements/community-issues/models";

communityIssues.configure({}, {
  authorize: (action) => action !== CommunityIssuesAction.Triage,
});
```

The `authorize` hook returns `true` to allow an action. This one lets every
visitor read, submit and comment, and lets nobody triage. A visitor who is
not signed in submits with a name and an email address.

### Routes

These three pages work by themselves: the issues page, the page of one issue
and the new issue page. They are a public tracker. A private support desk is
the same three pages with `communityIssues: { defaultVisibility: "private" }`
in `config.jsoc` and `config.communityIssues as IssuesOptions` as the first
argument of `configure`, and each submitter then reads only their own issues.
`IssuesOptions` is a type of `@elements/community-issues`, and the cast is
required because `config.jsoc` types the key as a string. A submitter with
no account reads a private issue only by its tracking key, which the package
makes when the `trackingSecret` key under Configuration is set.

```ts index.ts
import issues from "#app/pages/issues";
import newIssue from "#app/pages/new-issue";
import issue from "#app/pages/issue";

app.route("/issues", issues);
app.route("/issues/new", newIssue);
app.route("/issues/:number", issue);
```

```ts app/pages/issues/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/community-issues/pages/issues";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({ data: load(req, res) });
}
```

The `index.ts` of each other page is the same file with `issues` in the
second import replaced by the page's folder: `new-issue` or `issue`.

```ehtml app/pages/issues/template.ehtml
import "#app/shared/styles/page.css";
import type { IssuesData } from "@elements/community-issues/pages/issues";
import { Issues } from "@elements/community-issues/pages/issues/template";

<html lang="en" (data: IssuesData)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <Issues
      {data}
      links={{
        issue: (number) => `/issues/${number}`,
        newIssue: "/issues/new",
        myIssues: null,
        labels: null,
        signIn: null,
      }}
    />
  </body>
</html>
```

```ehtml app/pages/new-issue/template.ehtml
import "#app/shared/styles/page.css";
import type { NewIssueData } from "@elements/community-issues/pages/new-issue";
import { NewIssue } from "@elements/community-issues/pages/new-issue/template";

<html lang="en" (data: NewIssueData)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <NewIssue
      {data}
      links={{
        issues: "/issues",
        issue: (number) => `/issues/${number}`,
      }}
    />
  </body>
</html>
```

```ehtml app/pages/issue/template.ehtml
import "#app/shared/styles/page.css";
import type { IssueData } from "@elements/community-issues/pages/issue";
import { Issue } from "@elements/community-issues/pages/issue/template";

<html lang="en" (data: IssueData)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <Issue
      {data}
      links={{
        issues: "/issues",
        labels: null,
        signIn: null,
      }}
    />
  </body>
</html>
```

The other two pages are written the same way and are routed before
`/issues/:number`:

- `app.route("/issues/mine", myIssues)` with `<MyIssues>`, whose links are
  `issues`, `issue`, `newIssue` and `signIn`. Its path replaces
  `myIssues: null`.
- `app.route("/issues/labels", labels)` with `<Labels>`, whose one link is
  `issues`. Its path replaces both `labels: null`.

The path of the app's sign-in page replaces `signIn: null`.

### Menu

| Path | Label | Icon |
|---|---|---|
| `/issues` | Issues | `inbox` |

### Hooks

`authorize` is the one hook the package needs. With `@elements/auth`
installed, three hooks say who is signed in, what each person is called and
who is staff. Staff are the people the hook allows `Triage`:

```ts setup/packages.ts
import * as auth from "@elements/auth";
import * as communityIssues from "@elements/community-issues";
import { CommunityIssuesAction } from "@elements/community-issues/models";

communityIssues.configure({}, {
  authorize: (action) => {
    if (action === CommunityIssuesAction.Triage) {
      auth.requireRoles(["staff"]);
    }

    return true;
  },
  currentUserId: () => auth.currentUser()?.id ?? null,
  user: (userId) => {
    const user = auth.findUser(userId);

    return user ? { name: user.name || user.email } : null;
  },
});
```

The services scaffold shows this package in a full app:
`apps/services/setup/packages.ts` and
`apps/services/app/pages/support/issues/template.ehtml`.

## Exports

Each function is exported from `@elements/community-issues`. A function that
takes an issue's number also takes a `Viewer`, and throws a `NotFoundError`
for an issue the viewer cannot read. The functions do not call `authorize`.

```ts
interface Viewer {
  userId: string | null;   // null is nobody signed in
  staff: boolean;          // staff read every issue
  keyIssueId?: string;     // the one issue read by its tracking key
}

interface NewIssue {
  title: string;
  body?: string;
  submitterUserId?: string | null;   // a UUID. Without one, submitterEmail is required
  submitterName?: string | null;
  submitterEmail?: string | null;
  visibility?: IssueVisibility;      // left out, the defaultVisibility option
  source?: IssueSource;              // left out, web
  clientKey?: string | null;         // a key the caller chose, for submitIssue
  labelIds?: string[];
}
```

An `Issue` and a `Comment` have the columns of their table under Tables,
without `search`.

| Function | What it does |
|---|---|
| `openIssue(input: NewIssue): Issue` | Submits an issue and calls `onOpened`. It emails nobody: the app sends the email in `onOpened`. |
| `submitIssue(input: NewIssue): SubmittedIssue` | Submits an issue and returns `{ number, key, status, created }`. `key` is the tracking key, or `""`. With a `clientKey`, a second call with the same key returns the first issue with `created: false`. |
| `issueStatus(number, viewer): IssueStatusReport` | The issue's status, when it was opened, when it last changed and its count of comments. |
| `findIssue(number, viewer): IssueWithLabels` | The issue with its labels and its count of comments. |
| `listIssues(filter: IssueFilter, viewer): IssueWithLabels[]` | The issues the viewer can read, the last active first. Each member of the filter is optional: `open` (`true` is open, in progress and waiting on customer), `status`, `labelId`, `assigneeUserId`, `submitterUserId`, `text`, `limit` and `offset`. |
| `countIssues(filter, viewer): IssueCounts` | How many issues pass the filter, as `{ open, closed }`. |
| `commentOn(number, body, viewer, by?: CommentBy): Comment` | Adds a comment and calls `onCommented`. With no user in the viewer, `by` gives `{ name?, email?, source? }`, and `email` is required. |
| `setStatus(number, status, viewer, closeReason?): Issue` | Changes the status, records the event, and calls `onStatusChanged` and, for a close, `onClosed`. |
| `closeIssue(number, reason: CloseReason, viewer): Issue` | `setStatus` to `closed` with a reason. |
| `reopenIssue(number, viewer): Issue` | `setStatus` to `open`. |
| `setLabels(number, labelIds: string[], viewer): Label[]` | Gives the issue exactly these labels and records each one added and removed. |
| `assign(number, assigneeUserId: string \| null, viewer): Issue` | Assigns the issue, or unassigns it with `null`, and records the event. It calls no hook, so the assignee is told nothing. |
| `setVisibility(number, visibility, viewer): Issue` | Makes the issue public or private. |
| `editIssue(number, { title, body }, viewer): Issue` | Changes the title and the body and sets `editedAt`. |
| `removeIssue(number, reason, viewer): Issue`, `restoreIssue(number, viewer): Issue` | Removes the issue, and puts a removed issue back. |
| `listComments(number, viewer): Comment[]` | The comments, the oldest first. A removed comment has an empty `body`. |
| `editComment(commentId, body, viewer): Comment` | Changes a comment. Only its author and staff can. |
| `removeComment(commentId, reason, viewer): Comment`, `restoreComment(commentId, viewer): Comment` | Removes a comment, which its author and staff can, and puts it back, which staff can. |
| `listEvents(number, viewer): IssueEvent[]` | The events, the oldest first. |
| `listLabels(): LabelWithCount[]` | Every label with its count of issues. |
| `saveLabel(input: NewLabel): Label`, `deleteLabel(labelId): void` | Adds a label from `{ name, color?, description?, id? }` or, with an `id`, changes it. Deletes a label from every issue. |
| `referenceFor(number, viewer): Reference \| null` | `{ token: "#128", number, title, state, variant }` for a mention of the issue on another page, and `null` for an issue the viewer cannot read. The app adds the address. |
| `noteMention(number, mention: Mention): boolean` | Records "mentioned this in" on the issue's timeline from `{ title, url, byUserId }`, once for each `url`. The `url` starts with `/` or `https://`. |
| `issueReceivedData(issue, url): IssueReceivedData` | The data of `<IssueReceivedBody>`. `url` is the full address of the issue's page. |
| `issueStatusChangedData(issue, from: IssueStatus, url): IssueStatusChangedData` | The data of `<IssueStatusChangedBody>`. |
| `trackingKey(issue): string`, `trackingQuery(issue): string` | The tracking key, and `?key=<key>`. Each is `""` for an issue with no key. |
| `isTrackingKey(issue, key): boolean` | Whether `key` is the issue's tracking key, compared in constant time. |

`./models` also exports `statusName`, `statusTone`, `closeReasonName`,
`sourceName`, `statusSteps`, `isOpen`, `ago` and `issueNumbersIn`.

`./templates/*` exports `body` (`<Body markdown>`, the Markdown renderer),
`status-steps` (`<StatusSteps steps>`, with `statusSteps(status, closeReason)`)
and `issue-list` (`<IssueList rows issue>`, where `issue` is a function from
an issue's number to the address of its page).

## Hooks

Each hook may return a promise, and the package awaits it. Each `on` hook is
called inside the package's `db.tx()`, so a throw in the hook undoes the
package's write.

| Hook | Type | What it does |
|---|---|---|
| `authorize` | `(action: CommunityIssuesAction, about: IssuesRequest) => boolean \| Promise<boolean>` | Returns `true` to allow the action. Any other answer, and no hook, is a `ForbiddenError`. An error the hook throws, such as `AuthError`, is thrown on unchanged. |
| `currentUserId` | `() => string \| null \| Promise<string \| null>` | The id of the current user, a UUID. Null, or no hook, is nobody signed in. |
| `user` | `(userId: string) => Person \| null \| Promise<Person \| null>` | The `Person` a user is shown as: `{ name: string; avatarUrl?: string \| null; badge?: string \| null }`. Null, or no hook, shows "Member". |
| `assignees` | `() => Assignee[] \| Promise<Assignee[]>` | The `{ id: string; name: string }` of each user an issue can be assigned to. With no hook the issue page has no assignee control. |
| `onOpened` | `(issue: Issue) => unknown` | An issue was submitted. The package emails nobody: the app sends the email to the submitter in this hook, as shown below. |
| `onCommented` | `(issue: Issue, comment: Comment) => unknown` | A comment was added. The package has no email body for a comment, so a comment by staff emails the submitter only when the app writes that email and sends it in this hook. |
| `onStatusChanged` | `(issue: Issue, from: IssueStatus, byUserId: string \| null) => unknown` | The status changed from `from`. The app sends the status email to the submitter in this hook. |
| `onClosed` | `(issue: Issue, byUserId: string \| null) => unknown` | The issue was closed. It is called after `onStatusChanged`. |
| `trackingUrl` | `(issue: Issue) => string \| Promise<string>` | The full address of the issue's page, which `POST /issues` answers with as `trackingUrl`. With no hook the answer has no address. |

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

`onOpened` sends the email that says an issue was received, and it needs no
email package. The app builds the address of the issue's page from
`getAppUrl()`, its own route and `trackingQuery(issue)`, and calls `email()`
of `@elements/app` with its own `@email` template, which holds the package's
`<IssueReceivedBody>`.

```ehtml app/emails/issue-received/index.ehtml
import type { IssueReceivedData } from "@elements/community-issues/models";
import { IssueReceivedBody } from "@elements/community-issues/emails/issue-received/template";

/** @email */
<html lang="en" (data: IssueReceivedData)>
  <body>
    <IssueReceivedBody {data} />
  </body>
</html>
```

```ts setup/packages.ts
import { email, getAppUrl } from "@elements/app";
import IssueReceivedEmail from "#app/emails/issue-received";

communityIssues.configure({}, {
  onOpened: (issue) => {
    const url = `${getAppUrl()}/issues/${issue.number}${communityIssues.trackingQuery(issue)}`;
    const data = communityIssues.issueReceivedData(issue, url);

    if (data.to !== null) {
      email({ to: data.to, subject: data.subject, body: new IssueReceivedEmail({ data }) });
    }
  },
});
```

`data.to` is the address a submitter with no account gave. It is `null` for
a signed-in submitter, whose address the app reads from its own users with
`data.submitterUserId`. `onStatusChanged` sends the same way, with
`<IssueStatusChangedBody>`, `IssueStatusChangedData` and
`issueStatusChangedData(issue, from, url)`.

In development the `config.jsoc` of a new app sets `email.live` to `false`,
so Elements sends no email and writes each email, with its link, to the
app's log, which `elements logs` prints. `email()` sends when it is called,
before the issue is committed. The services scaffold schedules a job in the
hook, and the job sends after the commit:
`apps/services/app/jobs/send-support-email.ts`.

A real app sends it with `@elements/email`, which adds a layout, a record of
each message and a suppression list.

## Pages

Each template takes `data`, which the page's `load(req, res)` returns, and
`links`. A links member typed `| null` accepts `null` for a page the app does
not have, and the template then draws no link to that page.

| Folder | Tag | Data type | What `load` checks and reads |
|---|---|---|---|
| `issues` | `<Issues>` | `IssuesData` | `Read`. The query's `state` (`open` or `closed`), `label` (a label id), `assignee` and `author` (a user id or `me`), `q` and `page`. |
| `issue` | `<Issue>` | `IssueData` | `Read`. `req.params.number` and `req.query.key`, the tracking key. Throws `NotFoundError` for an issue the viewer cannot read. |
| `new-issue` | `<NewIssue>` | `NewIssueData` | `Create`. With nobody signed in the form asks for a name and an email address. |
| `my-issues` | `<MyIssues>` | `MyIssuesData` | `Read`. The current user's issues. The query's `page` for the open list and `closedPage` for the resolved and closed list. |
| `labels` | `<Labels>` | `LabelsData` | `Triage`. |

| Links type | Member | The address of |
|---|---|---|
| `IssuesLinks` | `issue: (number: number) => string` | The page of the issue with a number. |
| | `newIssue: string` | The new issue page. |
| | `myIssues: string \| null` | The My issues page. A signed-in person is shown the link. |
| | `labels: string \| null` | The labels page. Only staff are shown the link. |
| | `signIn: string \| null` | The app's sign-in page. A visitor who is not signed in and may not submit is shown a button to it. With `null` the page draws no button. |
| `IssueLinks` | `issues: string` | The issues page, for the link back. |
| | `labels: string \| null` | The labels page. Only staff are shown the link. |
| | `signIn: string \| null` | The app's sign-in page. With `null` a signed-out visitor reads "Sign in" as text. |
| `NewIssueLinks` | `issues: string` | The issues page, for the link back and Cancel. |
| | `issue: (number: number) => string` | The page of the issue with a number, with no query. The browser opens it after a submit. |
| `MyIssuesLinks` | `issues: string` | The issues page, for the link back. |
| | `issue: (number: number) => string` | The page of the issue with a number. |
| | `newIssue: string` | The new issue page. |
| | `signIn: string \| null` | The app's sign-in page. |
| `LabelsLinks` | `issues: string` | The issues page, with no query. Each label's count links to it with `?label=<id>`. |

An app can route one page at two paths with two sets of links, as a staff
page and as a customer page. The services scaffold does.

## Configuration

`configure(opts?: IssuesOptions, hooks?: IssuesHooks): void`

| Option | Type | Default | What it sets |
|---|---|---|---|
| `pageSize` | `number` | `25` | How many issues a list page shows. |
| `defaultVisibility` | `IssueVisibility` | `IssueVisibility.Public` | The visibility of an issue whose submitter did not choose one. A private issue is read by its submitter and by staff. For anyone else it is not found. |
| `trackingSecret` | `string` | `""` | The secret that signs tracking keys. Set it to `env("ISSUES_SECRET", "development-secret")` and give production a long random string. Empty means no keys. |

With `trackingSecret` set, an issue whose submitter has no account has a
tracking key: the HMAC-SHA256 of the issue's id, in base64url. The new issue
page opens the issue's page with `?key=<key>` after a submit, and the app
writes `trackingQuery(issue)` in the link of each email. A visitor who opens
the issue's page with the key reads the issue and comments on it as its
submitter. The `authorize` hook is called for that comment with
`about.keyIssueId` set and a `null` `about.userId`.

## Emails

Each body is a template with no `<html>`, exported from
`@elements/community-issues/emails/<folder>/template`. The app sends each
from its hook, as Hooks shows.

| Folder | Tag | Data function | The hook an app sends it from |
|---|---|---|---|
| `issue-received` | `<IssueReceivedBody>` | `issueReceivedData(issue, url)` | `onOpened` |
| `issue-status-changed` | `<IssueStatusChangedBody>` | `issueStatusChangedData(issue, from, url)` | `onStatusChanged` |

```ts
interface IssueReceivedData {
  to: string | null;               // the address the submitter gave
  submitterUserId: string | null;
  name: string | null;             // the name the submitter gave
  subject: string;
  number: number;
  title: string;
  url: string;                     // the full address of the issue's page
}
```

`IssueStatusChangedData` has the same members and `status`, `statusName`,
`fromStatusName` and `closeReasonName`, which is `null` for an issue that is
not closed. The link in a body has the class `button`.

## API

The app mounts the router at the path it chooses, and the three routes are
relative to that path:

```ts index.ts
import { router as issuesRouter } from "@elements/community-issues/router";

app.route("/api/*", issuesRouter);
```

Each route calls `authorize` with `source: IssueSource.Api` and the request,
so the app decides how a caller proves who it is.

| Route | Action | Body | Answer |
|---|---|---|---|
| `POST /issues` | `Create` | `{ title, body?, name?, email?, visibility?, source?, key? }` | 201, or 200 when `key` was sent before: `{ number, key, status, created, trackingUrl? }` |
| `GET /issues/:number` | `Read` | none | 200: `{ number, title, status, statusName, closeReason, createdAt, lastActivityAt, commentCount }` |
| `POST /issues/:number/comments` | `Comment` | `{ body, name?, email?, source? }` | 201: `{ id, number, createdAt }` |

`email` is required when `currentUserId` returns `null`. `source` is `api`,
`email` or `agent`. A caller that gets no answer sends the same request with
the same `key`, and the second request returns the first issue. `key` in the
answer is the issue's tracking key. A failed request is answered 403 when
`authorize` refuses, 404 for an issue the caller cannot read and 422 for a
body that is not valid.

## Permissions

| `CommunityIssuesAction` | Guards |
|---|---|
| `Read` | The `issues`, `issue` and `my-issues` pages. `GET /issues/:number`. |
| `Create` | The `new-issue` page. `createIssue`. `POST /issues`. |
| `Comment` | `postComment`. `saveComment` and `removeCommentById` on a comment of one's own. `changeStatus` to close or reopen an issue of one's own. `saveIssue` on an issue of one's own. `POST /issues/:number/comments`. |
| `Triage` | The `labels` page. `changeStatus` to any status on any issue. `saveIssueLabels`, `assignIssue`, `changeVisibility`, `saveIssue`, `removeIssueByNumber`, `restoreIssueByNumber`, `removeCommentById` and `restoreCommentById` on anyone's issue or comment. `saveLabelRow`, `deleteLabelRow`. Reading private and removed issues. |

The package has no rate limit. A hook that counts the actions of a user or
of an IP address returns `false` when there are too many, and skips a call
with `probe: true`.

A removed comment keeps its row, and its page shows "This comment was
removed." in its place. Only staff read a removed issue.

## Tables

Schema `communityIssues`. Every table has `createdAt` and `updatedAt`. A
column that ends in `UserId` is the id of one of the app's users, a `uuid`
with no foreign key.

| Table | Columns | Keys and references |
|---|---|---|
| `issues` | `id`, `number`, `title`, `body`, `status`, `closeReason`, `closedAt`, `closedByUserId`, `visibility`, `source`, `submitterUserId`, `submitterName`, `submitterEmail`, `assigneeUserId`, `clientKey`, `editedAt`, `removedAt`, `removedByUserId`, `removedReason`, `lastActivityAt`, `search` | `number` is an identity column and is unique. `clientKey` is unique where it is not null. A check requires `submitterUserId` or `submitterEmail`. A check holds that `closedAt` and `closeReason` are set exactly when `status` is `closed`. `search` is a generated `tsvector` of the title and the body. |
| `comments` | `id`, `issueId`, `authorUserId`, `authorName`, `authorEmail`, `body`, `source`, `editedAt`, `removedAt`, `removedByUserId`, `removedReason` | `issueId` references `issues` with `on delete cascade`. A check requires `authorUserId` or `authorEmail`. |
| `events` | `id`, `issueId`, `kind`, `actorUserId`, `fromStatus`, `toStatus`, `closeReason`, `labelId`, `assigneeUserId`, `mentionTitle`, `mentionUrl` | `issueId` references `issues` and `labelId` references `labels`, both with `on delete cascade`. Checks hold that each kind fills its own columns and leaves the others null. One `mentionedIn` event for each `(issueId, mentionUrl)`. |
| `labels` | `id`, `name`, `color`, `description` | `lower(name)` is unique. |
| `issueLabels` | `issueId`, `labelId` | Primary key `(issueId, labelId)`. Both reference their table with `on delete cascade`. |

`body` is Markdown, stored as typed and rendered when a page shows it.

## Enums

Each is a Postgres enum type in the schema and a TypeScript enum exported
from `.` and `./models`, with the Postgres labels as its values.

| Postgres type | TypeScript enum | Values |
|---|---|---|
| `issueStatus` | `IssueStatus` | `open`, `inProgress`, `waitingOnCustomer`, `resolved`, `closed` |
| `closeReason` | `CloseReason` | `completed`, `notPlanned`, `duplicate` |
| `issueVisibility` | `IssueVisibility` | `public`, `private` |
| `issueSource` | `IssueSource` | `web`, `api`, `email`, `agent` |
| `labelColor` | `LabelColor` | `neutral`, `info`, `success`, `warning`, `danger`, `accent` |
| `eventKind` | `EventKind` | `statusChanged`, `labelAdded`, `labelRemoved`, `assigned`, `unassigned`, `mentionedIn` |

An issue is `open` when it is submitted, and staff change its status. A close
takes a reason. The lists count `open`, `inProgress` and `waitingOnCustomer`
as open. A comment by the submitter on an issue that is `waitingOnCustomer`
sets it to `open`. A label color is the name of an `@elements/ui` badge
variant.

## Tests

`elements test` runs the package's tests.
