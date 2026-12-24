import { ForbiddenError, NotFoundError, ValidationError, test, assert, equal, throws, db } from "@elements/app";
import { commentOn, editComment, listComments, removeComment, restoreComment } from "./comments";
import { findIssue, listEvents, listIssues, setStatus } from "./issues";
import { Comment, Issue, IssueSource, IssueStatus, IssueVisibility, Viewer } from "./models";
import { ADA, ADA_VIEWER, BEN, BEN_VIEWER, NOBODY, NO_ID, SAM, STAFF, issue, setUp } from "./test-data";

test("comments", () => {
  test("commentOn adds the viewer's comment, moves lastActivityAt and calls onCommented", () => {
    const heard: string[] = [];

    setUp(ADA, {
      onCommented: (on: Issue, comment: Comment) => {
        heard.push(`${on.number} ${comment.body}`);
      },
    });

    const older = issue("Older");

    issue("Newer");

    const added = commentOn(older.number, "  Same here.  ", BEN_VIEWER);

    equal(added.body, "Same here.");
    equal(added.authorUserId, BEN);
    equal(added.source, IssueSource.Web);
    equal([added.editedAt, added.removedAt], [null, null]);
    equal(heard.length, 1);
    equal(heard[0], `${older.number} Same here.`);
    equal(listIssues({}, STAFF).map((one) => one.title), ["Older", "Newer"]);
    equal(listComments(older.number, NOBODY).map((comment) => comment.body), ["Same here."]);
  });

  test("commentOn takes a name and an email address when nobody is signed in", () => {
    setUp();

    const filed = issue();

    const added = commentOn(filed.number, "Sent from the help inbox.", NOBODY, {
      name: "Lee Wong",
      email: "Lee@Example.com",
      source: IssueSource.Email,
    });

    equal([added.authorUserId, added.authorName, added.authorEmail], [null, "Lee Wong", "lee@example.com"]);
    equal(added.source, IssueSource.Email);

    const signedIn = commentOn(filed.number, "Mine.", ADA_VIEWER, { name: "Someone Else", email: "x@example.com" });

    equal([signedIn.authorUserId, signedIn.authorName, signedIn.authorEmail], [ADA, null, null]);
  });

  test("commentOn refuses an empty comment, a comment from nobody and an issue that does not exist", () => {
    setUp();

    const filed = issue();

    assert(throws(() => commentOn(filed.number, "   ", ADA_VIEWER)) instanceof ValidationError);
    assert(throws(() => commentOn(filed.number, "x".repeat(50001), ADA_VIEWER)) instanceof ValidationError);
    assert(throws(() => commentOn(filed.number, "Hello", NOBODY)) instanceof ValidationError);
    assert(throws(() => commentOn(filed.number, "Hello", NOBODY, { email: "nope" })) instanceof ValidationError);
    assert(throws(() => commentOn(filed.number, "Hello", ADA_VIEWER, { source: "fax" as IssueSource })) instanceof ValidationError);
    assert(throws(() => commentOn(filed.number + 100, "Hello", ADA_VIEWER)) instanceof NotFoundError);
    equal(listComments(filed.number, STAFF), []);
  });

  test("a throw in onCommented leaves no comment", () => {
    setUp(ADA, {
      onCommented: async () => {
        throw new Error("mail is down");
      },
    });

    const filed = issue();

    equal(throws(() => commentOn(filed.number, "Hello", ADA_VIEWER)).message, "mail is down");
    equal(listComments(filed.number, STAFF), []);
  });

  test("the submitter's comment on an issue that waits on the customer opens it again", () => {
    setUp();

    const filed = issue();

    setStatus(filed.number, IssueStatus.WaitingOnCustomer, STAFF);
    commentOn(filed.number, "I have the same question.", BEN_VIEWER);

    equal(findIssue(filed.number, STAFF).status, IssueStatus.WaitingOnCustomer);

    commentOn(filed.number, "It is Firefox 140.", ADA_VIEWER);

    equal(findIssue(filed.number, STAFF).status, IssueStatus.Open);

    const last = listEvents(filed.number, STAFF).pop()!;

    equal([last.fromStatus, last.toStatus, last.actorUserId], ["waitingOnCustomer", "open", ADA]);

    const byEmail = issue("By email", { submitterUserId: null, submitterEmail: "lee@example.com" });

    setStatus(byEmail.number, IssueStatus.WaitingOnCustomer, STAFF);
    commentOn(byEmail.number, "Not me.", NOBODY, { email: "other@example.com" });

    equal(findIssue(byEmail.number, STAFF).status, IssueStatus.WaitingOnCustomer);

    // The submitter's address in `by` does not make the caller the
    // submitter. The holder of the issue's tracking key is.
    commentOn(byEmail.number, "Here it is.", NOBODY, { email: "lee@example.com" });

    equal(findIssue(byEmail.number, STAFF).status, IssueStatus.WaitingOnCustomer);

    commentOn(byEmail.number, "Here it is.", { userId: null, staff: false, keyIssueId: byEmail.id });

    equal(findIssue(byEmail.number, STAFF).status, IssueStatus.Open);
  });

  test("editComment lets the author and staff change the text and sets editedAt", () => {
    setUp();

    const filed = issue();
    const added = commentOn(filed.number, "Same here.", BEN_VIEWER);
    const edited = editComment(added.id, " Same here, on Safari. ", BEN_VIEWER);

    equal(edited.body, "Same here, on Safari.");
    assert(edited.editedAt !== null, "an edited comment has editedAt");
    equal(editComment(added.id, "Edited by staff.", STAFF).body, "Edited by staff.");

    assert(throws(() => editComment(added.id, "Not mine.", ADA_VIEWER)) instanceof ForbiddenError);
    assert(throws(() => editComment(added.id, "Not mine.", NOBODY)) instanceof ForbiddenError);
    assert(throws(() => editComment(added.id, "  ", BEN_VIEWER)) instanceof ValidationError);
    assert(throws(() => editComment(NO_ID, "x", STAFF)) instanceof NotFoundError);
    assert(throws(() => editComment("abc", "x", STAFF)) instanceof NotFoundError);
    equal(listComments(filed.number, STAFF)[0].body, "Edited by staff.");
  });

  test("a removed comment keeps its place, sends no text, and can be put back by staff", () => {
    setUp();

    const filed = issue();
    const first = commentOn(filed.number, "First.", BEN_VIEWER);
    const spam = commentOn(filed.number, "Buy cheap watches.", BEN_VIEWER);
    const third = commentOn(filed.number, "Third.", ADA_VIEWER);

    assert(throws(() => removeComment(spam.id, null, ADA_VIEWER)) instanceof ForbiddenError);
    assert(throws(() => removeComment(spam.id, null, NOBODY)) instanceof ForbiddenError);

    const removed = removeComment(spam.id, " Spam ", STAFF);

    equal(removed.body, "");
    equal([removed.removedByUserId, removed.removedReason], [SAM, "Spam"]);
    assert(removed.removedAt !== null, "a removed comment has removedAt");

    const listed = listComments(filed.number, NOBODY);

    equal(listed.map((comment) => comment.id), [first.id, spam.id, third.id]);
    equal(listed.map((comment) => comment.body), ["First.", "", "Third."]);
    equal(listComments(filed.number, STAFF)[1].body, "");
    equal(findIssue(filed.number, STAFF).commentCount, 2);

    const stored = db.query<{ body: string }>`
      select c.body
      from communityIssues.comments c
      where c.id = ${spam.id}
    `.firstOrThrow();

    equal(stored.body, "Buy cheap watches.");

    assert(throws(() => editComment(spam.id, "Edited.", BEN_VIEWER)) instanceof ValidationError);
    assert(throws(() => restoreComment(spam.id, BEN_VIEWER)) instanceof ForbiddenError);

    const restored = restoreComment(spam.id, STAFF);

    equal(restored.body, "Buy cheap watches.");
    equal([restored.removedAt, restored.removedByUserId, restored.removedReason], [null, null, null]);
    equal(findIssue(filed.number, STAFF).commentCount, 3);
  });

  test("an author removes their own comment", () => {
    setUp();

    const filed = issue();
    const added = commentOn(filed.number, "Never mind.", BEN_VIEWER);
    const removed = removeComment(added.id, null, BEN_VIEWER);

    equal([removed.removedByUserId, removed.removedReason, removed.body], [BEN, null, ""]);
  });

  test("a comment a trusted caller adds for an address shows that address and its source, and gives the caller none of the submitter's rights", () => {
    setUp(null);

    const byEmail = issue("By email", {
      visibility: IssueVisibility.Private,
      submitterUserId: null,
      submitterName: "Lee Wong",
      submitterEmail: "lee@example.com",
    });

    setStatus(byEmail.number, IssueStatus.WaitingOnCustomer, STAFF);

    // The app's own code, which reads every issue, files a reply it
    // received for the submitter's address.
    const trusted: Viewer = { userId: null, staff: true };
    const added = commentOn(byEmail.number, "Here it is.", trusted, { name: "Lee Wong", email: "Lee@Example.com", source: IssueSource.Email });
    const stored = findIssue(byEmail.number, STAFF);

    equal([added.authorUserId, added.authorName, added.authorEmail, added.source], [null, "Lee Wong", "lee@example.com", IssueSource.Email]);
    equal([stored.status, stored.submitterEmail], [IssueStatus.WaitingOnCustomer, "lee@example.com"]);

    // The same address from a caller who is not trusted reads nothing of
    // the private issue and writes nothing to it.
    assert(throws(() => commentOn(byEmail.number, "Let me in.", NOBODY, { email: "lee@example.com" })) instanceof NotFoundError);
    assert(throws(() => editComment(added.id, "Changed.", NOBODY)) instanceof NotFoundError);
    assert(throws(() => setStatus(byEmail.number, IssueStatus.Closed, NOBODY)) instanceof NotFoundError);
    equal(listComments(byEmail.number, STAFF).map((one) => one.body), ["Here it is."]);
  });

  test("the author of a comment staff removed does not replace who removed it or why", () => {
    setUp();

    const filed = issue();
    const added = commentOn(filed.number, "Buy my thing.", BEN_VIEWER);
    const removed = removeComment(added.id, "Spam", STAFF);
    const again = removeComment(added.id, "I removed it myself", BEN_VIEWER);
    const [stored] = listComments(filed.number, STAFF);

    equal([again.removedByUserId, again.removedReason], [SAM, "Spam"]);
    equal([stored.removedAt, stored.removedByUserId, stored.removedReason, stored.updatedAt], [removed.removedAt, SAM, "Spam", removed.updatedAt]);

    // Staff write the reason again, and a reason has a maximum.
    equal(removeComment(added.id, "Advertising", STAFF).removedReason, "Advertising");
    assert(throws(() => removeComment(added.id, "x".repeat(501), STAFF)) instanceof ValidationError);
    equal(listComments(filed.number, STAFF)[0].removedReason, "Advertising");
  });
});
