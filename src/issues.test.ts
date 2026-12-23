import { NotFoundError, ValidationError, test, assert, equal, throws } from "@elements/app";
import { commentOn } from "./comments";
import {
  assign,
  closeIssue,
  countIssues,
  editIssue,
  findIssue,
  issueStatus,
  listEvents,
  listIssues,
  noteMention,
  openIssue,
  referenceFor,
  removeIssue,
  reopenIssue,
  restoreIssue,
  setLabels,
  setStatus,
  setVisibility,
  submitIssue,
} from "./issues";
import {
  CloseReason,
  EventKind,
  Issue,
  IssueSource,
  IssueStatus,
  IssueVisibility,
  ago,
  issueNumbersIn,
  statusSteps,
} from "./models";
import { ADA, ADA_VIEWER, BEN, BEN_VIEWER, NOBODY, NO_ID, SAM, STAFF, issue, label, privateIssue, setUp } from "./test-data";

test("issues", () => {
  test("openIssue stores the issue open, with the submitter, the source and the default visibility", () => {
    setUp(ADA, {}, { defaultVisibility: IssueVisibility.Private });

    const filed = openIssue({ title: "  Printer is offline  ", body: " It blinks red. ", submitterUserId: ADA });

    equal(filed.title, "Printer is offline");
    equal(filed.body, "It blinks red.");
    equal(filed.status, IssueStatus.Open);
    equal(filed.visibility, IssueVisibility.Private);
    equal(filed.source, IssueSource.Web);
    equal(filed.submitterUserId, ADA);
    equal(filed.closeReason, null);
    equal(filed.closedAt, null);
    assert(filed.number > 0, "the issue has a number");

    const second = openIssue({ title: "Another", submitterUserId: ADA, visibility: IssueVisibility.Public });

    assert(second.number > filed.number, "a later issue has a higher number");
    equal(second.visibility, IssueVisibility.Public);
    equal(second.body, "");
  });

  test("openIssue takes a name and an email address in place of a user", () => {
    setUp();

    const filed = openIssue({
      title: "Invoice has the wrong address",
      submitterName: " Lee Wong ",
      submitterEmail: " Lee@Example.com ",
      source: IssueSource.Email,
    });

    equal(filed.submitterUserId, null);
    equal(filed.submitterName, "Lee Wong");
    equal(filed.submitterEmail, "lee@example.com");
    equal(filed.source, IssueSource.Email);
  });

  test("openIssue refuses an issue with no title, no submitter, a bad email or a bad enum value", () => {
    setUp();

    assert(throws(() => openIssue({ title: "   ", submitterUserId: ADA })) instanceof ValidationError);
    assert(throws(() => openIssue({ title: "x".repeat(301), submitterUserId: ADA })) instanceof ValidationError);
    assert(throws(() => openIssue({ title: "No one" })) instanceof ValidationError);
    assert(throws(() => openIssue({ title: "Name only", submitterName: "Lee" })) instanceof ValidationError);
    assert(throws(() => openIssue({ title: "Bad email", submitterEmail: "lee" })) instanceof ValidationError);
    assert(throws(() => openIssue({ title: "Bad user", submitterUserId: "ada" })) instanceof ValidationError);

    assert(throws(() => openIssue({
      title: "Bad visibility",
      submitterUserId: ADA,
      visibility: "secret" as IssueVisibility,
    })) instanceof ValidationError);

    assert(throws(() => openIssue({
      title: "Bad source",
      submitterUserId: ADA,
      source: "fax" as IssueSource,
    })) instanceof ValidationError);

    equal(countIssues({}, STAFF), { open: 0, closed: 0 });
  });

  test("openIssue calls onOpened in its transaction, and a throw in the hook leaves no issue", () => {
    const opened: Issue[] = [];

    setUp(ADA, { onOpened: (filed) => { opened.push(filed); } });

    const filed = issue();

    equal(opened.map((one) => one.number), [filed.number]);

    setUp(ADA, {
      onOpened: async () => {
        throw new Error("mail is down");
      },
    });

    equal(throws(() => issue("Second")).message, "mail is down");
    equal(countIssues({}, STAFF), { open: 1, closed: 0 });
  });

  test("submitIssue returns the number and the tracking URL, and files one issue for one key", () => {
    setUp(ADA, {}, { siteUrl: "https://example.com/" });

    const first = submitIssue({
      title: "Order 1042 arrived damaged",
      submitterEmail: "lee@example.com",
      source: IssueSource.Agent,
      clientKey: "order-1042-damaged",
    });

    equal(first.created, true);
    equal(first.status, IssueStatus.Open);
    equal(first.url, `https://example.com/support/${first.number}`);

    const again = submitIssue({
      title: "Order 1042 arrived damaged, sent again",
      submitterEmail: "lee@example.com",
      source: IssueSource.Agent,
      clientKey: "order-1042-damaged",
    });

    equal(again, { ...first, created: false });
    equal(countIssues({}, STAFF), { open: 1, closed: 0 });
    equal(findIssue(first.number, STAFF).title, "Order 1042 arrived damaged");

    const other = submitIssue({ title: "Another order", submitterEmail: "lee@example.com", clientKey: "order-1043" });
    const keyless = submitIssue({ title: "No key", submitterEmail: "lee@example.com" });
    const keylessAgain = submitIssue({ title: "No key", submitterEmail: "lee@example.com" });

    equal([other.created, keyless.created, keylessAgain.created], [true, true, true]);
    equal(countIssues({}, STAFF).open, 4);
  });

  test("findIssue returns the issue with its labels and its count of comments that are not removed", () => {
    setUp();

    const filed = issue();
    const bug = label("bug");
    const billing = label("billing");

    setLabels(filed.number, [bug.id, billing.id], STAFF);
    commentOn(filed.number, "Same here.", BEN_VIEWER);

    const found = findIssue(String(filed.number), NOBODY);

    equal(found.number, filed.number);
    equal(found.labels.map((one) => one.name), ["billing", "bug"]);
    equal(found.commentCount, 1);

    for (const bad of [0, -1, 1.5, "abc", "", filed.number + 100]) {
      assert(throws(() => findIssue(bad, STAFF)) instanceof NotFoundError, `${bad} names no issue`);
    }
  });

  test("listIssues filters by open, status, label, assignee, submitter and words, the last active first", () => {
    setUp();

    const csv = issue("Export to CSV drops the last row");
    const login = issue("Cannot sign in after a password reset", { submitterUserId: BEN });
    const invoice = issue("Invoice total is rounded twice", { body: "The export shows 10.01." });
    const bug = label("bug");

    setLabels(login.number, [bug.id], STAFF);
    assign(invoice.number, SAM, STAFF);
    setStatus(invoice.number, IssueStatus.InProgress, STAFF);
    closeIssue(csv.number, CloseReason.Completed, STAFF);
    commentOn(login.number, "Still happening.", BEN_VIEWER);

    const numbers = (filter: Parameters<typeof listIssues>[0]) => listIssues(filter, STAFF).map((one) => one.number);

    equal(numbers({}), [login.number, csv.number, invoice.number]);
    equal(numbers({ open: true }), [login.number, invoice.number]);
    equal(numbers({ open: false }), [csv.number]);
    equal(numbers({ status: IssueStatus.InProgress }), [invoice.number]);
    equal(numbers({ labelId: bug.id }), [login.number]);
    equal(numbers({ assigneeUserId: SAM }), [invoice.number]);
    equal(numbers({ submitterUserId: BEN }), [login.number]);
    equal(numbers({ text: "export" }), [csv.number, invoice.number]);
    equal(numbers({ text: "password reset" }), [login.number]);
    equal(numbers({ text: "export", open: true }), [invoice.number]);
    equal(numbers({ text: "nothing-has-this-word" }), []);
    equal(numbers({ limit: 1 }), [login.number]);
    equal(numbers({ limit: 1, offset: 1 }), [csv.number]);
    equal(numbers({ labelId: NO_ID }), []);

    equal(countIssues({}, STAFF), { open: 2, closed: 1 });
    equal(countIssues({ text: "export" }, STAFF), { open: 1, closed: 1 });
    equal(countIssues({ submitterUserId: BEN, open: false }, STAFF), { open: 1, closed: 0 });

    assert(throws(() => listIssues({ labelId: "bug" }, STAFF)) instanceof ValidationError);
    assert(throws(() => listIssues({ status: "stuck" as IssueStatus }, STAFF)) instanceof ValidationError);
  });

  test("setStatus changes the status, records one event with who and when, and calls the hooks", () => {
    const changes: string[] = [];
    const closes: string[] = [];

    setUp(ADA, {
      onStatusChanged: (changed, from, byUserId) => {
        changes.push(`${from} to ${changed.status} by ${byUserId}`);
      },
      onClosed: (closed, byUserId) => {
        closes.push(`${closed.number} ${closed.closeReason} by ${byUserId}`);
      },
    });

    const filed = issue();

    equal(setStatus(filed.number, IssueStatus.InProgress, STAFF).status, IssueStatus.InProgress);
    equal(setStatus(filed.number, IssueStatus.InProgress, STAFF).status, IssueStatus.InProgress);
    equal(setStatus(filed.number, IssueStatus.WaitingOnCustomer, STAFF).status, IssueStatus.WaitingOnCustomer);
    equal(setStatus(filed.number, IssueStatus.Resolved, STAFF).closedAt, null);

    const closed = closeIssue(filed.number, CloseReason.Duplicate, ADA_VIEWER);

    equal(closed.status, IssueStatus.Closed);
    equal(closed.closeReason, CloseReason.Duplicate);
    equal(closed.closedByUserId, ADA);
    assert(closed.closedAt !== null, "a closed issue has closedAt");

    const reopened = reopenIssue(filed.number, ADA_VIEWER);

    equal(reopened.status, IssueStatus.Open);
    equal([reopened.closeReason, reopened.closedAt, reopened.closedByUserId], [null, null, null]);

    equal(setStatus(filed.number, IssueStatus.Closed, STAFF).closeReason, CloseReason.Completed);

    equal(changes, [
      `open to inProgress by ${SAM}`,
      `inProgress to waitingOnCustomer by ${SAM}`,
      `waitingOnCustomer to resolved by ${SAM}`,
      `resolved to closed by ${ADA}`,
      `closed to open by ${ADA}`,
      `open to closed by ${SAM}`,
    ]);

    equal(closes, [`${filed.number} duplicate by ${ADA}`, `${filed.number} completed by ${SAM}`]);

    const events = listEvents(filed.number, STAFF);

    equal(events.map((event) => event.kind), Array(6).fill(EventKind.StatusChanged));
    equal(events.map((event) => `${event.fromStatus}>${event.toStatus}`), [
      "open>inProgress",
      "inProgress>waitingOnCustomer",
      "waitingOnCustomer>resolved",
      "resolved>closed",
      "closed>open",
      "open>closed",
    ]);
    equal(events.map((event) => event.closeReason), [null, null, null, "duplicate", null, "completed"]);
    equal(events.map((event) => event.actorUserId), [SAM, SAM, SAM, ADA, ADA, SAM]);
    assert(events.every((event) => event.createdAt instanceof Date), "every event has when");

    assert(throws(() => setStatus(filed.number, "stuck" as IssueStatus, STAFF)) instanceof ValidationError);
    assert(throws(() => closeIssue(filed.number, "bored" as CloseReason, STAFF)) instanceof ValidationError);
  });

  test("a throw in onStatusChanged leaves the status and the timeline as they were", () => {
    setUp(ADA, {
      onStatusChanged: async () => {
        throw new Error("mail is down");
      },
    });

    const filed = issue();

    equal(throws(() => setStatus(filed.number, IssueStatus.Resolved, STAFF)).message, "mail is down");
    equal(findIssue(filed.number, STAFF).status, IssueStatus.Open);
    equal(listEvents(filed.number, STAFF), []);
  });

  test("setLabels gives the issue exactly the labels named and records each one added and removed", () => {
    setUp();

    const filed = issue();
    const bug = label("bug");
    const billing = label("billing");
    const urgent = label("urgent");

    equal(setLabels(filed.number, [bug.id, billing.id, bug.id], STAFF).map((one) => one.name), ["billing", "bug"]);
    equal(setLabels(filed.number, [billing.id, urgent.id], STAFF).map((one) => one.name), ["billing", "urgent"]);
    equal(setLabels(filed.number, [billing.id, urgent.id], STAFF).length, 2);

    const events = listEvents(filed.number, STAFF).map((event) => `${event.kind} ${event.labelName}`).sort();

    equal(events, ["labelAdded billing", "labelAdded bug", "labelAdded urgent", "labelRemoved bug"]);

    assert(throws(() => setLabels(filed.number, [NO_ID], STAFF)) instanceof ValidationError);
    assert(throws(() => setLabels(filed.number, ["bug"], STAFF)) instanceof ValidationError);
    equal(findIssue(filed.number, STAFF).labels.length, 2);
  });

  test("assign records who the issue was given to and who it was taken from", () => {
    setUp();

    const filed = issue();

    equal(assign(filed.number, SAM, STAFF).assigneeUserId, SAM);
    equal(assign(filed.number, SAM, STAFF).assigneeUserId, SAM);
    equal(assign(filed.number, BEN, STAFF).assigneeUserId, BEN);
    equal(assign(filed.number, null, STAFF).assigneeUserId, null);

    equal(listEvents(filed.number, STAFF).map((event) => `${event.kind} ${event.assigneeUserId}`), [
      `assigned ${SAM}`,
      `unassigned ${SAM}`,
      `assigned ${BEN}`,
      `unassigned ${BEN}`,
    ]);

    assert(throws(() => assign(filed.number, "sam", STAFF)) instanceof ValidationError);
  });

  test("an event moves the issue's lastActivityAt, which the lists sort by", () => {
    setUp();

    const older = issue("Older");
    const newer = issue("Newer");

    equal(listIssues({}, STAFF).map((one) => one.title), ["Newer", "Older"]);

    assign(older.number, SAM, STAFF);

    equal(listIssues({}, STAFF).map((one) => one.title), ["Older", "Newer"]);
    assert(findIssue(older.number, STAFF).lastActivityAt >= findIssue(newer.number, STAFF).lastActivityAt);
  });

  test("editIssue changes the title and the body and sets editedAt", () => {
    setUp();

    const filed = issue();

    equal(filed.editedAt, null);

    const edited = editIssue(filed.number, { title: " Export drops a row ", body: "Now with steps." }, ADA_VIEWER);

    equal([edited.title, edited.body], ["Export drops a row", "Now with steps."]);
    assert(edited.editedAt !== null, "an edited issue has editedAt");
    equal(listIssues({ text: "steps" }, STAFF).length, 1);
    assert(throws(() => editIssue(filed.number, { title: "", body: "x" }, ADA_VIEWER)) instanceof ValidationError);
  });

  test("a removed issue is read by staff only, with who removed it and why, and can be put back", () => {
    setUp();

    const filed = issue();
    const removed = removeIssue(filed.number, " Spam ", STAFF);

    equal([removed.removedByUserId, removed.removedReason], [SAM, "Spam"]);
    assert(removed.removedAt !== null, "a removed issue has removedAt");

    assert(throws(() => findIssue(filed.number, ADA_VIEWER)) instanceof NotFoundError);
    assert(throws(() => findIssue(filed.number, NOBODY)) instanceof NotFoundError);
    equal(listIssues({}, ADA_VIEWER), []);
    equal(countIssues({}, ADA_VIEWER), { open: 0, closed: 0 });
    equal(referenceFor(filed.number, ADA_VIEWER), null);
    equal(findIssue(filed.number, STAFF).number, filed.number);

    const restored = restoreIssue(filed.number, STAFF);

    equal([restored.removedAt, restored.removedByUserId, restored.removedReason], [null, null, null]);
    equal(findIssue(filed.number, ADA_VIEWER).number, filed.number);
  });

  test("setVisibility makes an issue private or public", () => {
    setUp();

    const filed = issue();

    equal(setVisibility(filed.number, IssueVisibility.Private, STAFF).visibility, IssueVisibility.Private);
    assert(throws(() => findIssue(filed.number, BEN_VIEWER)) instanceof NotFoundError);
    equal(setVisibility(filed.number, IssueVisibility.Public, STAFF).visibility, IssueVisibility.Public);
    assert(throws(() => setVisibility(filed.number, "secret" as IssueVisibility, STAFF)) instanceof ValidationError);
  });

  test("issueStatus says where an issue stands", () => {
    setUp(ADA, {}, { siteUrl: "https://example.com" });

    const filed = issue();

    setStatus(filed.number, IssueStatus.WaitingOnCustomer, STAFF);
    commentOn(filed.number, "Which browser?", STAFF);

    const report = issueStatus(filed.number, ADA_VIEWER);

    equal(report.number, filed.number);
    equal(report.title, filed.title);
    equal(report.status, IssueStatus.WaitingOnCustomer);
    equal(report.statusName, "Waiting on customer");
    equal(report.closeReason, null);
    equal(report.url, `https://example.com/support/${filed.number}`);
    equal(report.commentCount, 1);
    assert(report.lastActivityAt >= report.createdAt, "the last activity is not before the issue");
  });

  test("referenceFor gives the title, the status and the address of an issue the viewer can read", () => {
    setUp();

    const filed = issue();
    const secret = privateIssue();

    setStatus(filed.number, IssueStatus.Resolved, STAFF);

    equal(referenceFor(filed.number, NOBODY), {
      token: `#${filed.number}`,
      url: `/support/${filed.number}`,
      title: filed.title,
      state: "Resolved",
      variant: "accent",
    });

    equal(referenceFor(secret.number, BEN_VIEWER), null);
    equal(referenceFor(secret.number, NOBODY), null);
    equal(referenceFor(secret.number, ADA_VIEWER)?.title, secret.title);
    equal(referenceFor(secret.number, STAFF)?.title, secret.title);
    equal(referenceFor(filed.number + 100, STAFF), null);
    equal(referenceFor("abc", STAFF), null);
  });

  test("noteMention adds one mentionedIn event for each address", () => {
    setUp();

    const filed = issue();
    const thread = { title: "CSV export tips", url: "/discussions/t/abc", byUserId: BEN };

    equal(noteMention(filed.number, thread), true);
    equal(noteMention(filed.number, thread), false);
    equal(noteMention(filed.number, { ...thread, title: "CSV export tips, edited" }), false);
    equal(noteMention(filed.number, { title: "Another thread", url: "/discussions/t/def", byUserId: null }), true);
    equal(noteMention(filed.number + 100, thread), false);

    const events = listEvents(filed.number, STAFF);

    equal(events.map((event) => [event.kind, event.mentionTitle, event.mentionUrl, event.actorUserId]), [
      [EventKind.MentionedIn, "CSV export tips", "/discussions/t/abc", BEN],
      [EventKind.MentionedIn, "Another thread", "/discussions/t/def", null],
    ]);

    assert(throws(() => noteMention(filed.number, { title: "", url: "/x", byUserId: null })) instanceof ValidationError);
    assert(throws(() => noteMention(filed.number, { title: "x", url: " ", byUserId: null })) instanceof ValidationError);
  });
});

test("models", () => {
  test("statusSteps marks the steps behind, at and ahead of a status", () => {
    const states = (status: IssueStatus, reason: CloseReason | null = null) => {
      return statusSteps(status, reason).map((step) => `${step.label}:${step.state}`);
    };

    equal(states(IssueStatus.Open), ["Open:current", "In progress:todo", "Resolved:todo", "Closed:todo"]);
    equal(states(IssueStatus.InProgress), ["Open:done", "In progress:current", "Resolved:todo", "Closed:todo"]);
    equal(states(IssueStatus.WaitingOnCustomer)[1], "Waiting on customer:current");
    equal(states(IssueStatus.Resolved), ["Open:done", "In progress:done", "Resolved:current", "Closed:todo"]);
    equal(states(IssueStatus.Closed, CloseReason.Completed)[3], "Closed:current");
    equal(states(IssueStatus.Closed, CloseReason.NotPlanned)[3], "Closed: not planned:current");
    equal(statusSteps(IssueStatus.WaitingOnCustomer, null)[1].tone, "warning");
  });

  test("ago says how long ago an instant was", () => {
    const now = new Date("2026-12-23T12:00:00Z");
    const before = (seconds: number) => ago(new Date(now.getTime() - seconds * 1000), now);

    equal(before(5), "just now");
    equal(before(5 * 60), "5m ago");
    equal(before(3 * 3600), "3h ago");
    equal(before(4 * 86400), "4d ago");
    equal(before(19 * 86400), "Dec 4");
    equal(ago(new Date("2025-03-09T12:00:00Z"), now), "Mar 9, 2025");
  });

  test("issueNumbersIn finds each #number once and skips what is not a mention", () => {
    equal(issueNumbersIn("See #12 and #7, then #12 again."), [12, 7]);
    equal(issueNumbersIn("#3 at the start (#4)"), [3, 4]);
    equal(issueNumbersIn("color #fff, anchor page#5, entity &#39; and # 6"), []);
  });
});
