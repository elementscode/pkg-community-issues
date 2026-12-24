import { test, assert, equal, throws, db } from "@elements/app";
import { commentOn } from "./comments";
import { closeIssue, findIssue, listEvents, noteMention, openIssue, setLabels, setStatus } from "./issues";
import { listLabels, saveLabel } from "./labels";
import {
  CLOSE_REASONS,
  CloseReason,
  EVENT_KINDS,
  EventKind,
  ISSUE_SOURCES,
  ISSUE_STATUSES,
  ISSUE_VISIBILITIES,
  IssueSource,
  IssueStatus,
  IssueVisibility,
  LABEL_COLORS,
  LabelColor,
} from "./models";
import { ADA, ADA_VIEWER, SAM, STAFF, issue, label, setUp } from "./test-data";

/* Each test writes rows with SQL the functions would refuse, so what is
   checked is the database's own constraint. */

/* Checks that a write is refused by the constraint, the index or the type
   named. Postgres reports the name in lowercase, with or without
   underscores between its words. */
function refused(write: () => unknown, named: string): void {
  const err = throws(write);
  const said = String(err.message).toLowerCase().replace(/_/g, "");

  const name = named.toLowerCase();

  // A constraint's name ends at its closing quote, so issuesClosed does not
  // pass for issuesClosedBy. A type's name ends the message or is followed
  // by a colon.
  assert(
    said.includes(`${name}"`) || said.includes(`${name}:`) || said.endsWith(name),
    `expected ${named}, got ${err.message}`,
  );
}

/*
 * Each column that holds one of a list of values: the column, its check
 * constraint under the name Postgres stores, which is the migration's name
 * in snake_case, and the TypeScript enum that is the list.
 */
const VALUE_COLUMNS = [
  {
    column: "communityIssues.issues.status",
    constraint: "issues_status_check",
    values: Object.values(IssueStatus) as string[],
  },
  {
    column: "communityIssues.issues.closeReason",
    constraint: "issues_close_reason_check",
    values: Object.values(CloseReason) as string[],
  },
  {
    column: "communityIssues.issues.visibility",
    constraint: "issues_visibility_check",
    values: Object.values(IssueVisibility) as string[],
  },
  {
    column: "communityIssues.issues.source",
    constraint: "issues_source_check",
    values: Object.values(IssueSource) as string[],
  },
  {
    column: "communityIssues.labels.color",
    constraint: "labels_color_check",
    values: Object.values(LabelColor) as string[],
  },
  {
    column: "communityIssues.comments.source",
    constraint: "comments_source_check",
    values: Object.values(IssueSource) as string[],
  },
  {
    column: "communityIssues.events.kind",
    constraint: "events_kind_check",
    values: Object.values(EventKind) as string[],
  },
  {
    column: "communityIssues.events.fromStatus",
    constraint: "events_from_status_check",
    values: Object.values(IssueStatus) as string[],
  },
  {
    column: "communityIssues.events.toStatus",
    constraint: "events_to_status_check",
    values: Object.values(IssueStatus) as string[],
  },
  {
    column: "communityIssues.events.closeReason",
    constraint: "events_close_reason_check",
    values: Object.values(CloseReason) as string[],
  },
];

/*
 * The values each check constraint of the package's tables allows, by the
 * constraint's stored name, in the order the migration lists them. The
 * tables are named in the query, because Elements converts a name written
 * in the SQL and passes a ${} value as it is.
 */
function allowedValues(): Record<string, string[]> {
  const rows = db.query<{ name: string; definition: string }>`
    select
      held.conname as name,
      pg_get_constraintdef(held.oid) as definition
    from pg_constraint as held
    where
      held.contype = 'c'
      and held.conrelid in (
        'communityIssues.issues'::regclass,
        'communityIssues.labels'::regclass,
        'communityIssues.comments'::regclass,
        'communityIssues.events'::regclass
      )
  `.all();

  const allowed: Record<string, string[]> = {};

  for (const row of rows) {
    allowed[row.name] = [...row.definition.matchAll(/'((?:[^']|'')*)'::text/g)].map((found) => found[1]);
  }

  return allowed;
}

test("schema", () => {
  test("each check constraint allows exactly the values of its TypeScript enum", () => {
    const constraints = allowedValues();

    for (const each of VALUE_COLUMNS) {
      const allowed = constraints[each.constraint] ?? [];
      const where = `${each.column} (${each.constraint})`;

      for (const value of each.values) {
        equal(allowed.includes(value), true, `${where} does not allow "${value}", a value of the enum`);
      }

      for (const value of allowed) {
        equal(each.values.includes(value), true, `${where} allows "${value}", which the enum does not have`);
      }

      equal(allowed, each.values, `${where} lists its values in another order than the enum`);
    }
  });

  test("every status is stored and read back as its enum member", () => {
    setUp();

    for (const status of ISSUE_STATUSES) {
      const filed = issue(`Issue ${status}`);

      setStatus(filed.number, status, STAFF);

      equal(findIssue(filed.number, STAFF).status, status);
    }

    equal(Object.values(IssueStatus), ISSUE_STATUSES);
  });

  test("every close reason is stored and read back as its enum member", () => {
    setUp();

    for (const reason of CLOSE_REASONS) {
      const filed = issue(`Issue ${reason}`);

      closeIssue(filed.number, reason, STAFF);

      equal(findIssue(filed.number, STAFF).closeReason, reason);
      equal(listEvents(filed.number, STAFF)[0].closeReason, reason);
    }

    equal(Object.values(CloseReason), CLOSE_REASONS);
  });

  test("every visibility and every source is stored and read back as its enum member", () => {
    setUp();

    for (const visibility of ISSUE_VISIBILITIES) {
      equal(issue(`Issue ${visibility}`, { visibility }).visibility, visibility);
    }

    for (const source of ISSUE_SOURCES) {
      const filed = issue(`Issue ${source}`, { source });

      equal(filed.source, source);
      equal(commentOn(filed.number, "Hello.", ADA_VIEWER, { source }).source, source);
    }

    equal(Object.values(IssueVisibility), ISSUE_VISIBILITIES);
    equal(Object.values(IssueSource), ISSUE_SOURCES);
  });

  test("every label color is stored and read back as its enum member", () => {
    setUp();

    for (const color of LABEL_COLORS) {
      equal(saveLabel({ name: `label ${color}`, color }).color, color);
    }

    equal(listLabels().map((one) => one.color).sort(), [...LABEL_COLORS].sort());
    equal(Object.values(LabelColor), LABEL_COLORS);
  });

  test("every event kind is stored and read back as its enum member", () => {
    setUp();

    const filed = issue();
    const bug = label();

    setStatus(filed.number, IssueStatus.InProgress, STAFF);
    setLabels(filed.number, [bug.id], STAFF);
    setLabels(filed.number, [], STAFF);
    noteMention(filed.number, { title: "A thread", url: "/t/1", byUserId: null });

    db.query`
      insert into communityIssues.events (
        issueId,
        kind,
        assigneeUserId
      )
      select
        i.id,
        k.kind,
        ${SAM}
      from communityIssues.issues i
      cross join (values ('assigned'), ('unassigned')) as k (kind)
      where i.id = ${filed.id}
    `;

    const kinds = listEvents(filed.number, STAFF).map((event) => event.kind);

    equal([...new Set(kinds)].sort(), [...EVENT_KINDS].sort());
    equal(Object.values(EventKind), EVENT_KINDS);
  });

  test("a value outside the list is refused by the database", () => {
    setUp();

    const filed = issue();
    const bug = label();

    refused(() => db.query`
      update communityIssues.issues
      set status = 'stuck'
      where id = ${filed.id}
    `, "issuesStatusCheck");

    refused(() => db.query`
      update communityIssues.issues
      set visibility = 'secret'
      where id = ${filed.id}
    `, "issuesVisibilityCheck");

    refused(() => db.query`
      update communityIssues.issues
      set source = 'fax'
      where id = ${filed.id}
    `, "issuesSourceCheck");

    refused(() => db.query`
      update communityIssues.issues
      set
        status = 'closed',
        closedAt = now(),
        closeReason = 'bored'
      where id = ${filed.id}
    `, "issuesCloseReasonCheck");

    refused(() => db.query`
      update communityIssues.labels
      set color = 'pink'
      where id = ${bug.id}
    `, "labelsColorCheck");

    refused(() => db.query`
      insert into communityIssues.comments (
        issueId,
        authorEmail,
        body,
        source
      ) values (
        ${filed.id},
        'ada@example.com',
        'Hello.',
        'fax'
      )
    `, "commentsSourceCheck");

    refused(() => db.query`
      insert into communityIssues.events (
        issueId,
        kind
      ) values (
        ${filed.id},
        'renamed'
      )
    `, "eventsKindCheck");

    refused(() => db.query`
      insert into communityIssues.events (
        issueId,
        kind,
        fromStatus,
        toStatus
      ) values (
        ${filed.id},
        'statusChanged',
        'stuck',
        'open'
      )
    `, "eventsFromStatusCheck");

    refused(() => db.query`
      insert into communityIssues.events (
        issueId,
        kind,
        fromStatus,
        toStatus
      ) values (
        ${filed.id},
        'statusChanged',
        'open',
        'stuck'
      )
    `, "eventsToStatusCheck");

    refused(() => db.query`
      insert into communityIssues.events (
        issueId,
        kind,
        fromStatus,
        toStatus,
        closeReason
      ) values (
        ${filed.id},
        'statusChanged',
        'open',
        'closed',
        'bored'
      )
    `, "eventsCloseReasonCheck");
  });

  test("the checks of an issue refuse what they should", () => {
    setUp();

    const filed = issue();

    refused(() => db.query`
      update communityIssues.issues
      set title = '  '
      where id = ${filed.id}
    `, "issuestitlegiven");

    refused(() => db.query`
      update communityIssues.issues
      set title = repeat('x', 301)
      where id = ${filed.id}
    `, "issuestitlelength");

    refused(() => db.query`
      update communityIssues.issues
      set body = repeat('x', 100001)
      where id = ${filed.id}
    `, "issuesbodylength");

    refused(() => db.query`
      update communityIssues.issues
      set submitterUserId = null
      where id = ${filed.id}
    `, "issuessubmitter");

    refused(() => db.query`
      update communityIssues.issues
      set submitterName = ' '
      where id = ${filed.id}
    `, "issuessubmitternamegiven");

    refused(() => db.query`
      update communityIssues.issues
      set submitterEmail = 'lee'
      where id = ${filed.id}
    `, "issuessubmitteremailgiven");

    refused(() => db.query`
      update communityIssues.issues
      set clientKey = ''
      where id = ${filed.id}
    `, "issuesclientkeygiven");

    refused(() => db.query`
      update communityIssues.issues
      set
        status = 'closed',
        closeReason = 'completed'
      where id = ${filed.id}
    `, "issuesclosed");

    refused(() => db.query`
      update communityIssues.issues
      set
        status = 'closed',
        closedAt = now()
      where id = ${filed.id}
    `, "issuesclosereason");

    refused(() => db.query`
      update communityIssues.issues
      set closeReason = 'completed'
      where id = ${filed.id}
    `, "issuesclosereason");

    refused(() => db.query`
      update communityIssues.issues
      set closedByUserId = ${SAM}
      where id = ${filed.id}
    `, "issuesclosedby");

    refused(() => db.query`
      update communityIssues.issues
      set removedByUserId = ${SAM}
      where id = ${filed.id}
    `, "issuesremovedby");

    refused(() => db.query`
      update communityIssues.issues
      set removedReason = 'Spam'
      where id = ${filed.id}
    `, "issuesremovedreason");

    refused(() => db.query`
      update communityIssues.issues
      set
        removedAt = now(),
        removedReason = ' '
      where id = ${filed.id}
    `, "issuesremovedreasongiven");
  });

  test("an issue's number is the database's own and is unique, and a client key is used once", () => {
    setUp();

    const first = issue("First", { clientKey: "key-1" });
    const second = issue("Second");

    refused(() => db.query`
      update communityIssues.issues
      set number = ${first.number}
      where id = ${second.id}
    `, "number");

    refused(() => db.query`
      update communityIssues.issues
      set clientKey = 'key-1'
      where id = ${second.id}
    `, "issuesclientkey");

    refused(() => openIssue({ title: "Third", submitterUserId: ADA, clientKey: "key-1" }), "issuesclientkey");
  });

  test("the checks of a label refuse what they should, and a name is used once whatever its capitals", () => {
    setUp();

    const bug = label("bug");

    label("billing");

    refused(() => db.query`
      update communityIssues.labels
      set name = ' bug'
      where id = ${bug.id}
    `, "labelsnamegiven");

    refused(() => db.query`
      update communityIssues.labels
      set name = repeat('x', 51)
      where id = ${bug.id}
    `, "labelsnamelength");

    refused(() => db.query`
      update communityIssues.labels
      set description = ''
      where id = ${bug.id}
    `, "labelsdescriptiongiven");

    refused(() => db.query`
      update communityIssues.labels
      set name = 'BILLING'
      where id = ${bug.id}
    `, "labelsname");
  });

  test("an issue has a label once, and only a label and an issue that exist", () => {
    setUp();

    const filed = issue();
    const bug = label();

    setLabels(filed.number, [bug.id], STAFF);

    refused(() => db.query`
      insert into communityIssues.issueLabels (
        issueId,
        labelId
      ) values (
        ${filed.id},
        ${bug.id}
      )
    `, "issuelabelspkey");

    refused(() => db.query`
      insert into communityIssues.issueLabels (
        issueId,
        labelId
      ) values (
        ${filed.id},
        ${SAM}
      )
    `, "labelidfkey");

    refused(() => db.query`
      insert into communityIssues.issueLabels (
        issueId,
        labelId
      ) values (
        ${SAM},
        ${bug.id}
      )
    `, "issueidfkey");
  });

  test("the checks of a comment refuse what they should", () => {
    setUp();

    const filed = issue();
    const added = commentOn(filed.number, "Hello.", ADA_VIEWER);

    refused(() => db.query`
      update communityIssues.comments
      set body = ' '
      where id = ${added.id}
    `, "commentsbodygiven");

    refused(() => db.query`
      update communityIssues.comments
      set body = repeat('x', 50001)
      where id = ${added.id}
    `, "commentsbodylength");

    refused(() => db.query`
      update communityIssues.comments
      set authorUserId = null
      where id = ${added.id}
    `, "commentsauthor");

    refused(() => db.query`
      update communityIssues.comments
      set authorName = ''
      where id = ${added.id}
    `, "commentsauthornamegiven");

    refused(() => db.query`
      update communityIssues.comments
      set authorEmail = 'lee'
      where id = ${added.id}
    `, "commentsauthoremailgiven");

    refused(() => db.query`
      update communityIssues.comments
      set removedByUserId = ${SAM}
      where id = ${added.id}
    `, "commentsremovedby");

    refused(() => db.query`
      update communityIssues.comments
      set removedReason = 'Spam'
      where id = ${added.id}
    `, "commentsremovedreason");

    refused(() => db.query`
      update communityIssues.comments
      set
        removedAt = now(),
        removedReason = ''
      where id = ${added.id}
    `, "commentsremovedreasongiven");

    refused(() => db.query`
      insert into communityIssues.comments (
        issueId,
        authorUserId,
        body
      ) values (
        ${SAM},
        ${ADA},
        'Hello.'
      )
    `, "issueidfkey");
  });

  test("each kind of event takes its own columns and no others", () => {
    setUp();

    const filed = issue();
    const bug = label();

    refused(() => db.query`
      insert into communityIssues.events (
        issueId,
        kind
      ) values (
        ${filed.id},
        'statusChanged'
      )
    `, "eventsstatus");

    refused(() => db.query`
      insert into communityIssues.events (
        issueId,
        kind,
        labelId,
        fromStatus,
        toStatus
      ) values (
        ${filed.id},
        'labelAdded',
        ${bug.id},
        'open',
        'resolved'
      )
    `, "eventsstatus");

    refused(() => db.query`
      insert into communityIssues.events (
        issueId,
        kind,
        fromStatus,
        toStatus
      ) values (
        ${filed.id},
        'statusChanged',
        'open',
        'open'
      )
    `, "eventsstatusdiffers");

    refused(() => db.query`
      insert into communityIssues.events (
        issueId,
        kind,
        fromStatus,
        toStatus
      ) values (
        ${filed.id},
        'statusChanged',
        'open',
        'closed'
      )
    `, "eventsclosereason");

    refused(() => db.query`
      insert into communityIssues.events (
        issueId,
        kind,
        fromStatus,
        toStatus,
        closeReason
      ) values (
        ${filed.id},
        'statusChanged',
        'open',
        'resolved',
        'completed'
      )
    `, "eventsclosereason");

    refused(() => db.query`
      insert into communityIssues.events (
        issueId,
        kind
      ) values (
        ${filed.id},
        'labelAdded'
      )
    `, "eventslabel");

    refused(() => db.query`
      insert into communityIssues.events (
        issueId,
        kind,
        labelId,
        assigneeUserId
      ) values (
        ${filed.id},
        'assigned',
        ${bug.id},
        ${SAM}
      )
    `, "eventslabel");

    refused(() => db.query`
      insert into communityIssues.events (
        issueId,
        kind
      ) values (
        ${filed.id},
        'assigned'
      )
    `, "eventsassignee");

    refused(() => db.query`
      insert into communityIssues.events (
        issueId,
        kind,
        mentionUrl
      ) values (
        ${filed.id},
        'mentionedIn',
        '/t/1'
      )
    `, "eventsmention");

    refused(() => db.query`
      insert into communityIssues.events (
        issueId,
        kind,
        mentionUrl,
        mentionTitle
      ) values (
        ${filed.id},
        'mentionedIn',
        ' ',
        'A thread'
      )
    `, "eventsmentiongiven");

    refused(() => db.query`
      insert into communityIssues.events (
        issueId,
        kind,
        labelId
      ) values (
        ${filed.id},
        'labelAdded',
        ${SAM}
      )
    `, "labelidfkey");

    noteMention(filed.number, { title: "A thread", url: "/t/1", byUserId: null });

    refused(() => db.query`
      insert into communityIssues.events (
        issueId,
        kind,
        mentionUrl,
        mentionTitle
      ) values (
        ${filed.id},
        'mentionedIn',
        '/t/1',
        'A thread'
      )
    `, "eventsmentiononce");
  });

  test("deleting an issue deletes its comments, its events and its labels, and leaves the label", () => {
    setUp();

    const filed = issue();
    const bug = label();

    commentOn(filed.number, "Hello.", ADA_VIEWER);
    setLabels(filed.number, [bug.id], STAFF);

    db.query`
      delete from communityIssues.issues
      where id = ${filed.id}
    `;

    const left = db.query<{ comments: number; events: number; issueLabels: number; labels: number }>`
      select
        (select count(*) from communityIssues.comments)::int as comments,
        (select count(*) from communityIssues.events)::int as events,
        (select count(*) from communityIssues.issueLabels)::int as issueLabels,
        (select count(*) from communityIssues.labels)::int as labels
    `.firstOrThrow();

    equal(left, { comments: 0, events: 0, issueLabels: 0, labels: 1 });
  });
});
