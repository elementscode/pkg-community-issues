![The issues page: open issues with their number, labels, author and comment count, with filters by label, assignee and submitter.](.github/community-issues.png)

# @elements/community-issues

A help desk and issue tracker for an app: support tickets, bug reports and
requests. A person, another system or an agent submits an issue. The issue's
page shows its status as four steps and a timeline of every comment and
change. The package has five pages, three JSON routes and the bodies of two
emails. The app's hooks say who is signed in and who is staff, so the
tracker uses the app's own users.

Install [Elements](https://elements.dev), then add this package to your app:

```bash Terminal
elements install @elements/community-issues
```

Or tell your agent to add `@elements/community-issues` to your app.

## Integration

### Install

```bash Terminal
elements install @elements/community-issues
```

### Config Keys

No key must be set. The three keys are under Configuration.

### Setup

`authorize` is the one required hook. This call needs `@elements/auth`.
Everybody reads the public issues and submits one, a visitor with a name and
an email address. A person comments on the issues they submitted, a visitor
through the tracking link of theirs, and a person with the `staff` role
comments on every issue and triages.

```ts setup/packages.ts
import * as auth from "@elements/auth";
import * as communityIssues from "@elements/community-issues";
import { CommunityIssuesAction } from "@elements/community-issues/models";

communityIssues.configure({}, {
  authorize: (action, about) => {
    switch (action) {
      case CommunityIssuesAction.Read:
      case CommunityIssuesAction.Create:
        return true;

      case CommunityIssuesAction.Comment:
        if (about.keyIssueId !== undefined) {
          return true;
        }

        if (about.userId !== null && about.issue?.submitterUserId === about.userId) {
          return true;
        }

        auth.requireRoles(["staff"]);

        return true;

      case CommunityIssuesAction.Triage:
        auth.requireRoles(["staff"]);

        return true;

      default:
        return false;
    }
  },
  currentUserId: () => auth.currentUser()?.id ?? null,
  user: (userId) => {
    const user = auth.findUser(userId);

    return user ? { name: user.name || user.email } : null;
  },
});
```

### Routes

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

```ehtml app/pages/issues/template.ehtml
import "./style.css";
import type { IssuesData } from "@elements/community-issues/pages/issues";
import { Issues } from "@elements/community-issues/pages/issues/template";

<html lang="en" (data: IssuesData)>
  <head><title>{data.title}</title></head>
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

```css app/pages/issues/style.css
@import "#app/shared/styles/page.css";
```

Each other page is the same three files with its own folder, tag, data type
and `links`, all listed under Pages. `null` is passed for a page the app
does not have. The two optional pages are
`app.route("/issues/mine", myIssues)` and
`app.route("/issues/labels", labels)`, routed before `/issues/:number`.

### Menu

| Path | Label | Icon |
|---|---|---|
| `/issues` | Issues | `inbox` |

### Hooks

The optional hooks are `assignees`, `onOpened`, `onCommented`,
`onStatusChanged`, `onClosed` and `trackingUrl`: see Hooks. The package
emails nobody. The app sends each email in `onOpened` and `onStatusChanged`.

`elements scaffold show services` describes an app with
`@elements/community-issues`.

## Exports

Each function is exported from `@elements/community-issues`. A function that
takes an issue's number also takes a `Viewer`, and throws a `NotFoundError`
for an issue the viewer cannot read.

`Viewer` is `{ userId: string | null, staff: boolean, keyIssueId?: string }`.
Staff read every issue, and `keyIssueId` is the one issue read by its
tracking key.

`NewIssue` is `{ title, body?, submitterUserId?, submitterName?,
submitterEmail?, visibility?, source?, clientKey?, labelIds? }`.
`submitterEmail` is required without a `submitterUserId`. `visibility`
defaults to the `defaultVisibility` option and `source` to `web`. The
maximum of `title` is 300 characters, of `submitterName` 100, of
`clientKey` 200 and of `body` 100,000. `title` and `submitterName` are stored
as one line. The maximum of `submitterEmail` is 254 characters, and it is one
address: `name@example.com`, with no comma, semicolon, bracket or space.

An `Issue` and a `Comment` have the columns of their table under Tables,
without `search`.

| Function | Result | Access |
|---|---|---|
| `openIssue(input: NewIssue): Issue` | Submits an issue and calls `onOpened`. | the caller authorizes |
| `submitIssue(input: NewIssue): SubmittedIssue` | Submits an issue and returns `{ number, key, status, created }`. `key` is the tracking key, or `""`. A second call with the same `clientKey` returns the first issue with `created: false` to the caller that filed it (the same `submitterUserId`, or with none the same `source` and `submitterEmail`), and throws `ClientKeyTakenError` for any other. | the caller authorizes |
| `issueStatus(number, viewer): IssueStatusReport` | What `GET /issues/:number` answers. | the caller authorizes |
| `findIssue(number, viewer): IssueWithLabels` | The issue with its labels and its count of comments. | the caller authorizes |
| `listIssues(filter: IssueFilter, viewer): IssueWithLabels[]` | The issues the viewer can read, the last active first. Each member of the filter is optional: `open` (`true` is open, in progress and waiting on customer), `status`, `labelId`, `assigneeUserId`, `submitterUserId`, `text` (its first 200 characters are searched), `limit` and `offset`. | the caller authorizes |
| `countIssues(filter, viewer): IssueCounts` | `{ open, closed }` for the filter. | the caller authorizes |
| `commentOn(number, body, viewer, by?: CommentBy): Comment` | Adds a comment and calls `onCommented`. With no user in the viewer, the author is the issue's submitter when the viewer has `keyIssueId`, and otherwise `by` gives `{ name?, email?, source? }` and `email` is required. | the caller authorizes |
| `setStatus(number, status, viewer, closeReason?): Issue` | Changes the status, records the event, and calls `onStatusChanged` and, for a close, `onClosed`. | the caller authorizes |
| `closeIssue(number, reason: CloseReason, viewer): Issue`, `reopenIssue(number, viewer): Issue` | `setStatus` to `closed` with a reason, and to `open`. | the caller authorizes |
| `setLabels(number, labelIds: string[], viewer): Label[]` | Gives the issue exactly these labels and records each one added and removed. | the caller authorizes |
| `assign(number, assigneeUserId: string \| null, viewer): Issue` | Assigns the issue, or unassigns it with `null`, and records the event. It calls no hook. | the caller authorizes |
| `setVisibility(number, visibility, viewer): Issue` | Makes the issue public or private. | the caller authorizes |
| `editIssue(number, { title, body }, viewer): Issue` | Changes the title and the body and sets `editedAt`. | the caller authorizes |
| `removeIssue(number, reason, viewer): Issue`, `restoreIssue(number, viewer): Issue` | Removes the issue, and puts it back. | the caller authorizes |
| `listComments(number, viewer): Comment[]` | The comments, the oldest first. A removed comment has an empty `body`. | the caller authorizes |
| `editComment(commentId, body, viewer): Comment` | Changes a comment. Only its author and staff can. | the caller authorizes |
| `removeComment(commentId, reason, viewer): Comment`, `restoreComment(commentId, viewer): Comment` | Removes a comment, which its author and staff can, and puts it back, which staff can. The maximum of `reason` is 500 characters, and only staff change the reason of a removed comment. | the caller authorizes |
| `listEvents(number, viewer): IssueEvent[]` | The events, the oldest first. | the caller authorizes |
| `listLabels(): LabelWithCount[]` | Every label with its count of issues. | the caller authorizes |
| `saveLabel(input: NewLabel): Label`, `deleteLabel(labelId): void` | Adds a label from `{ name, color?, description?, id? }` or, with an `id`, changes it. Deletes a label from every issue. | the caller authorizes |
| `referenceFor(number, viewer): Reference \| null` | `{ token: "#128", number, title, state, variant }` for a mention of the issue on another page, and `null` for an issue the viewer cannot read. The app adds the address. | the caller authorizes |
| `noteMention(number, mention: Mention): boolean` | Records "mentioned this in" on the issue's timeline from `{ title, url, byUserId }`, once for each `url`. The `url` starts with `/` or `https://`. | the caller authorizes |
| `trackingKey(issue): string`, `trackingQuery(issue): string` | The tracking key, and `?key=<key>`. Each is `""` for an issue with no key. | reads no stored data |
| `isTrackingKey(issue, key): boolean` | Whether `key` is the issue's tracking key. | reads no stored data |

`./models` also exports `statusName`, `statusTone`, `closeReasonName`,
`sourceName`, `statusSteps`, `isOpen`, `ago` and `issueNumbersIn`.

`./templates/*` exports `body` (`<Body markdown>`), `status-steps`
(`<StatusSteps steps>`, with `statusSteps(status, closeReason)`) and
`issue-list` (`<IssueList rows issue>`, where `issue` is a function from an
issue's number to the address of its page).

## Hooks

Each hook may return a promise, and the package awaits it. Each `on` hook is
called inside the package's `db.tx()`, so a throw in the hook undoes the
package's write.

| Hook | Type | Meaning |
|---|---|---|
| `authorize` | `(action: CommunityIssuesAction, about: IssuesRequest) => boolean \| Promise<boolean>` | Only `true` allows the action. Any other answer, and no hook, is a `ForbiddenError`. An error the hook throws, such as `AuthError`, is thrown on unchanged. `about` is `{ userId, source, issueNumber?, issue?, comment?, request?, keyIssueId?, probe }`. |
| `currentUserId` | `() => string \| null \| Promise<string \| null>` | The id of the current user, a UUID. Null, or no hook, is nobody signed in. |
| `user` | `(userId: string) => Person \| null \| Promise<Person \| null>` | How a user is shown: `{ name, avatarUrl?, badge? }`. Null, or no hook, shows "Member". |
| `assignees` | `() => Assignee[] \| Promise<Assignee[]>` | The `{ id, name }` of each user an issue can be assigned to. With no hook the issue page has no assignee control. |
| `onOpened` | `(issue: Issue) => unknown` | An issue was submitted. |
| `onCommented` | `(issue: Issue, comment: Comment) => unknown` | A comment was added. The package has no email body for a comment. |
| `onStatusChanged` | `(issue: Issue, from: IssueStatus, byUserId: string \| null) => unknown` | The status changed from `from`. |
| `onClosed` | `(issue: Issue, byUserId: string \| null) => unknown` | The issue was closed. Called after `onStatusChanged`. |
| `trackingUrl` | `(issue: Issue) => string \| Promise<string>` | The full address of the issue's page, which `POST /issues` answers with as `trackingUrl`. |

`about.userId` is the current user. For a page, an `@rpc` function and a JSON
route that reads or changes one issue, `about.issue` is
`{ number, submitterUserId, source, visibility }` of the stored issue, read
by its number, and `about.issueNumber` is that number. For `saveComment`,
`removeCommentById` and `restoreCommentById`, `about.comment` is
`{ id, authorUserId }` of the stored comment, read by its id, and
`about.issue` is the comment's issue. Each is left out when no issue or
comment is stored under the number or id that was sent. `about.source` is
`web` for a page and `api` for a JSON route, which also sets `request`.
`probe` is `true` when the package only asks, to decide which buttons to
show: a hook that counts actions for a rate limit skips these calls.

`onOpened` sends the email that says an issue was received, with `email()`
of `@elements/app` and the app's own `@email` template, which holds
`<IssueReceivedBody>`. `email()` sends when it is called, before the issue
is committed. An app that must send after the commit schedules a job in the
hook.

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
`data.submitterUserId`. `onStatusChanged` sends the same way with the second
row under Emails.

## Pages

Each import path starts with `@elements/community-issues/pages/`. The folder
exports `load` (default), the data type and the links type, and `/template`
exports the tag. The links type is the data type's name with `Links` in
place of `Data`.

| Folder | Tag | Data type | Action | Reads |
|---|---|---|---|---|
| `issues` | `<Issues>` | `IssuesData` | `Read` | The query's `state` (`open` or `closed`), `label` (a label id), `assignee` and `author` (a user id or `me`), `q` and `page`. |
| `issue` | `<Issue>` | `IssueData` | `Read` | `params.number` and `query.key`, the tracking key. Throws `NotFoundError` for an issue the viewer cannot read. |
| `new-issue` | `<NewIssue>` | `NewIssueData` | `Create` | Nothing. |
| `my-issues` | `<MyIssues>` | `MyIssuesData` | `Read` | The current user's issues. The query's `page` and `closedPage`. |
| `labels` | `<Labels>` | `LabelsData` | `Triage` | Nothing. |

| Tag | Required links | Accepts `null` |
|---|---|---|
| `<Issues>` | `issue`, `newIssue` | `myIssues`, `labels`, `signIn` |
| `<Issue>` | `issues` | `labels`, `signIn` |
| `<NewIssue>` | `issues`, `issue` | |
| `<MyIssues>` | `issues`, `issue`, `newIssue` | `signIn` |
| `<Labels>` | `issues` | |

`issue` is `(number: number) => string` and every other link is a `string`,
with no query. A link that is `null` is not drawn. Only staff are shown the
`labels` link.

## Configuration

`configure(opts?: IssuesOptions, hooks?: IssuesHooks): void`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `pageSize` | `number` | `25` | How many issues a list page shows. |
| `defaultVisibility` | `IssueVisibility` | `IssueVisibility.Public` | The visibility of an issue whose submitter did not choose one. A private issue is read by its submitter and by staff. For anyone else it is not found. |
| `trackingSecret` | `string` | `""` | The secret that signs tracking keys. Empty means no keys. |

The app's section is `communityIssues` in `config.jsoc`, passed as
`config.communityIssues as IssuesOptions`. The cast is required because
`config.jsoc` types `defaultVisibility` as a string. A private support desk
is the same pages with `defaultVisibility: "private"`.

```jsoc config.jsoc
communityIssues: {
  trackingSecret: env!("ISSUES_SECRET"),
},
```

```text config/env/development.env
ISSUES_SECRET=development-only-issue-tracking-secret
```

A deploy must set `ISSUES_SECRET`, to a long random value, or the build
fails.

With `trackingSecret` set, an issue whose submitter has no account has a
tracking key. A visitor who opens the issue's page with `?key=<key>` reads
the issue and comments on it as its submitter, and `authorize` is called
with `about.keyIssueId` set and a `null` `about.userId`. The new issue page
opens that address after a submit.

## Emails

Each body is a template with no `<html>`, exported from
`@elements/community-issues/emails/<folder>/template`. `url` is the full
address of the issue's page and `from` is an `IssueStatus`.

| Folder | Tag | Data function | Sent from |
|---|---|---|---|
| `issue-received` | `<IssueReceivedBody>` | `issueReceivedData(issue, url)` | `onOpened` |
| `issue-status-changed` | `<IssueStatusChangedBody>` | `issueStatusChangedData(issue, from, url)` | `onStatusChanged` |

`IssueReceivedData` has `to`, `submitterUserId`, `name`, `subject`, `number`,
`title` and `url`. `IssueStatusChangedData` adds `status`, `statusName`,
`fromStatusName` and `closeReasonName`, which is `null` for an issue that is
not closed. For a submitter with no account, `to` is the address they typed,
`name` is `null`, `title` is `""` and `subject` has the issue's number alone.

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
| `POST /issues` | `Create`. For a caller with no user, the hook must also return `true` for `SubmitForOthers`. | `{ title, body?, name?, email?, visibility?, source?, key? }` | 201, or 200 when `key` was sent before: `{ number, key, status, created, trackingUrl? }` |
| `GET /issues/:number` | `Read`. `?key=` is the issue's tracking key. | none | 200: `{ number, title, status, statusName, closeReason, createdAt, lastActivityAt, commentCount }` |
| `POST /issues/:number/comments` | `Comment`. The author is the user `currentUserId` returns, or with no user and the issue's tracking key as `key`, the issue's submitter. | `{ body, source?, key? }` | 201: `{ id, number, createdAt }` |

A hook returns `true` for `SubmitForOthers` only after it has identified the
caller from `about.request`, such as by a token in a header: the issue is
stored under the `email` of the body.

`email` is required when `currentUserId` returns `null`. `source` is `api`,
`email` or `agent`. `key` in the body is the `clientKey` of `submitIssue`,
and `key` in the answer is the issue's tracking key. A `key` sent again
answers with the first issue for the caller that filed it: the same user,
or with no user a request with the same `source` and the same `email` as
the one that filed it. A failed request is answered 401 for a caller with
no user on a route that needs one, 403 when `authorize` refuses, 404 for an
issue the caller cannot read, 409 for a `key` another caller's issue has
and 422 for a body that is not valid.

## Permissions

| `CommunityIssuesAction` | Guards |
|---|---|
| `Read` | The `issues`, `issue` and `my-issues` pages. `GET /issues/:number`. |
| `Create` | The `new-issue` page. `createIssue`. `POST /issues`. |
| `Comment` | `postComment`. `saveComment` and `removeCommentById` on a comment of one's own. `changeStatus` to close or reopen an issue of one's own. `saveIssue` on an issue of one's own. `POST /issues/:number/comments`. |
| `Triage` | The `labels` page. `changeStatus` to any status on any issue. `saveIssueLabels`, `assignIssue`, `changeVisibility`, `saveIssue`, `removeIssueByNumber`, `restoreIssueByNumber`, `removeCommentById` and `restoreCommentById` on anyone's issue or comment. `saveLabelRow`, `deleteLabelRow`. Reading private and removed issues. |
| `SubmitForOthers` | `POST /issues` for a caller with no signed-in user. |

With nobody signed in, the package asks the hook for `Read`, `Create` and
`SubmitForOthers`, and for `Comment` when the request has the issue's
tracking key. It refuses every other action with `AuthError` and does
not ask the hook, so a visitor never triages, edits or removes.

A removed comment keeps its row, and its page shows "This comment was
removed." Staff read a removed issue.

## Tables

Schema `communityIssues`. Every table has `createdAt` and `updatedAt`. A
column that ends in `UserId` is the id of one of the app's users, a `uuid`
with no foreign key. `body` is Markdown, and `<Body>` draws an image in it
as a link.

| Table | Columns | Keys and references |
|---|---|---|
| `issues` | `id`, `number`, `title`, `body`, `status`, `closeReason`, `closedAt`, `closedByUserId`, `visibility`, `source`, `submitterUserId`, `submitterName`, `submitterEmail`, `assigneeUserId`, `clientKey`, `editedAt`, `removedAt`, `removedByUserId`, `removedReason`, `lastActivityAt`, `search` | `number` is an identity column and is unique. `clientKey` is unique where it is not null. A check requires `submitterUserId` or `submitterEmail`. `closedAt` and `closeReason` are set exactly when `status` is `closed`. |
| `comments` | `id`, `issueId`, `authorUserId`, `authorName`, `authorEmail`, `body`, `source`, `editedAt`, `removedAt`, `removedByUserId`, `removedReason` | `issueId` references `issues` with `on delete cascade`. A check requires `authorUserId` or `authorEmail`. |
| `events` | `id`, `issueId`, `kind`, `actorUserId`, `fromStatus`, `toStatus`, `closeReason`, `labelId`, `assigneeUserId`, `mentionTitle`, `mentionUrl` | `issueId` and `labelId` reference their tables with `on delete cascade`. Each kind fills its own columns and leaves the others null. |
| `labels` | `id`, `name`, `color`, `description` | `lower(name)` is unique. |
| `issueLabels` | `issueId`, `labelId` | Primary key `(issueId, labelId)`. Both reference their table with `on delete cascade`. |

## Values

| Column | TypeScript enum | Values |
|---|---|---|
| `issues.status`, `events.fromStatus`, `events.toStatus` | `IssueStatus` | `open`, `inProgress`, `waitingOnCustomer`, `resolved`, `closed` |
| `issues.closeReason`, `events.closeReason` | `CloseReason` | `completed`, `notPlanned`, `duplicate` |
| `issues.visibility` | `IssueVisibility` | `public`, `private` |
| `issues.source`, `comments.source` | `IssueSource` | `web`, `api`, `email`, `agent` |
| `labels.color` | `LabelColor` | `neutral`, `info`, `success`, `warning`, `danger`, `accent` |
| `events.kind` | `EventKind` | `statusChanged`, `labelAdded`, `labelRemoved`, `assigned`, `unassigned`, `mentionedIn` |

A close takes a reason. A comment by the submitter on an issue that is
`waitingOnCustomer` sets it to `open`. A label color is the name of an
`@elements/ui` badge variant.

## Tests

`elements test` runs the package's tests.
