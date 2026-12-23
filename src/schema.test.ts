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

test("schema", () => {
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
        k.kind::communityIssues.eventKind,
        ${SAM}
      from communityIssues.issues i
      cross join (values ('assigned'), ('unassigned')) as k (kind)
      where i.id = ${filed.id}
    `;

    const kinds = listEvents(filed.number, STAFF).map((event) => event.kind);

    equal([...new Set(kinds)].sort(), [...EVENT_KINDS].sort());
    equal(Object.values(EventKind), EVENT_KINDS);
  });

  test("a value outside an enum is refused by the database", () => {
    setUp();

    const filed = issue();
    const bug = label();

    refused(() => db.query`
      update communityIssues.issues
      set status = 'stuck'
      where id = ${filed.id}
    `, "issuestatus");

    refused(() => db.query`
      update communityIssues.issues
      set visibility = 'secret'
      where id = ${filed.id}
    `, "issuevisibility");

    refused(() => db.query`
      update communityIssues.issues
      set source = 'fax'
      where id = ${filed.id}
    `, "issuesource");

    refused(() => db.query`
      update communityIssues.issues
      set
        status = 'closed',
        closedAt = now(),
        closeReason = 'bored'
      where id = ${filed.id}
    `, "closereason");

    refused(() => db.query`
      update communityIssues.labels
      set color = 'pink'
      where id = ${bug.id}
    `, "labelcolor");

    refused(() => db.query`
      insert into communityIssues.events (
        issueId,
        kind
      ) values (
        ${filed.id},
        'renamed'
      )
    `, "eventkind");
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
