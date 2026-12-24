import { AuthError, NotFoundError, test, assert, equal, throws } from "@elements/app";
import { comment as commentRoute, status as statusRoute } from "./api";
import { commentOn, editComment, listComments, removeComment, restoreComment } from "./comments";
import {
  assign,
  closeIssue,
  countIssues,
  editIssue,
  findIssue,
  issueStatus,
  listEvents,
  listIssues,
  referenceFor,
  removeIssue,
  reopenIssue,
  restoreIssue,
  setLabels,
  setStatus,
  setVisibility,
} from "./issues";
import { CloseReason, IssueStatus, IssueVisibility, Viewer } from "./models";
import issueLoad from "./pages/issue";
import { Issue } from "./pages/issue/template";
import issuesLoad from "./pages/issues";
import { Issues } from "./pages/issues/template";
import myIssuesLoad from "./pages/my-issues";
import {
  assignIssue,
  changeStatus,
  changeVisibility,
  postComment,
  removeCommentById,
  removeIssueByNumber,
  restoreCommentById,
  restoreIssueByNumber,
  saveComment,
  saveIssue,
  saveIssueLabels,
} from "./rpc";
import { ADA, ADA_VIEWER, BEN, BEN_VIEWER, ISSUE_LINKS, ISSUES_LINKS, NOBODY, RESPONSE, SAM, STAFF, allowOnly, label, privateIssue, request, response, setUp } from "./test-data";
import { CommunityIssuesAction } from "./models";

const SECRET = "Refund for order 1042";

/* Ada's private issue with a comment of hers and a label, and what must
   never reach another customer: its title, its body and its comment. */
function secret() {
  const filed = privateIssue(SECRET);
  const added = commentOn(filed.number, "The receipt number is 77812.", ADA_VIEWER);
  const bug = label("billing");

  setLabels(filed.number, [bug.id], STAFF);

  return { filed, added, bug };
}

function leaks(value: unknown): boolean {
  const text = typeof value === "string" ? value : JSON.stringify(value);

  return text.includes("1042") || text.includes("4242") || text.includes("77812");
}

test("private issues", () => {
  test("its submitter and staff read a private issue through every function", () => {
    setUp();

    const { filed } = secret();

    for (const viewer of [ADA_VIEWER, STAFF]) {
      equal(findIssue(filed.number, viewer).title, SECRET);
      equal(listIssues({}, viewer).map((one) => one.number), [filed.number]);
      equal(countIssues({}, viewer), { open: 1, closed: 0 });
      equal(issueStatus(filed.number, viewer).title, SECRET);
      equal(referenceFor(filed.number, viewer)?.title, SECRET);
      equal(listComments(filed.number, viewer).length, 1);
      equal(listEvents(filed.number, viewer).length, 1);
    }
  });

  test("every exported function answers another customer and a visitor as if the issue did not exist", () => {
    setUp();

    const { filed, added, bug } = secret();
    const number = filed.number;

    for (const viewer of [BEN_VIEWER, NOBODY, { userId: "not-an-id", staff: false } as Viewer]) {
      const calls: Record<string, () => unknown> = {
        findIssue: () => findIssue(number, viewer),
        issueStatus: () => issueStatus(number, viewer),
        listComments: () => listComments(number, viewer),
        listEvents: () => listEvents(number, viewer),
        commentOn: () => commentOn(number, "Let me in.", viewer, { email: "ben@example.com" }),
        editComment: () => editComment(added.id, "Changed.", viewer),
        removeComment: () => removeComment(added.id, null, viewer),
        restoreComment: () => restoreComment(added.id, viewer),
        setStatus: () => setStatus(number, IssueStatus.Resolved, viewer),
        closeIssue: () => closeIssue(number, CloseReason.Completed, viewer),
        reopenIssue: () => reopenIssue(number, viewer),
        setLabels: () => setLabels(number, [], viewer),
        assign: () => assign(number, BEN, viewer),
        setVisibility: () => setVisibility(number, IssueVisibility.Public, viewer),
        editIssue: () => editIssue(number, { title: "Mine now", body: "" }, viewer),
        removeIssue: () => removeIssue(number, null, viewer),
        restoreIssue: () => restoreIssue(number, viewer),
      };

      for (const [name, call] of Object.entries(calls)) {
        const err = throws(call);

        assert(err instanceof NotFoundError, `${name} is not found for ${viewer.userId}`);
        assert(!leaks(err.message), `${name} says nothing of the issue`);
      }

      equal(referenceFor(number, viewer), null);
      equal(listIssues({}, viewer), []);
      equal(listIssues({ text: "refund" }, viewer), []);
      equal(listIssues({ submitterUserId: ADA }, viewer), []);
      equal(listIssues({ labelId: bug.id }, viewer), []);
      equal(countIssues({}, viewer), { open: 0, closed: 0 });
      equal(countIssues({ text: "refund" }, viewer), { open: 0, closed: 0 });
    }

    const kept = findIssue(number, STAFF);

    equal([kept.title, kept.status, kept.visibility, kept.assigneeUserId], [SECRET, IssueStatus.Open, IssueVisibility.Private, null]);
    equal(kept.labels.length, 1);
    equal(listComments(number, STAFF).map((one) => one.body), ["The receipt number is 77812."]);
  });

  test("the pages answer another customer as if the issue did not exist", () => {
    setUp(BEN);

    const { filed } = secret();

    assert(throws(() => issueLoad(request({ number: String(filed.number) }), RESPONSE)) instanceof NotFoundError);

    const list = issuesLoad(request(), RESPONSE);
    const searched = issuesLoad(request({}, { q: "refund", author: ADA }), RESPONSE);
    const mine = myIssuesLoad(request(), RESPONSE);

    equal([list.rows, list.counts], [[], { open: 0, closed: 0 }]);
    equal([searched.rows, searched.counts], [[], { open: 0, closed: 0 }]);
    equal([mine.open.rows, mine.closed.rows], [[], []]);
    equal([mine.open.total, mine.closed.total], [0, 0]);
    assert(!leaks([list, searched, mine]), "no page's data has the issue");
    assert(!leaks(new Issues({ data: list, links: ISSUES_LINKS }).toHtml()), "the list does not show the issue");

    setUp(null);

    assert(throws(() => issueLoad(request({ number: String(filed.number) }), RESPONSE)) instanceof NotFoundError);
    equal(issuesLoad(request(), RESPONSE).rows, []);
  });

  test("the pages show a private issue to its submitter and to staff, marked private", () => {
    setUp(ADA);

    const { filed } = secret();
    const own = issueLoad(request({ number: String(filed.number) }), RESPONSE);

    equal([own.view.title, own.view.visibility], [SECRET, IssueVisibility.Private]);
    assert(new Issue({ data: own, links: ISSUE_LINKS }).toHtml().includes("Private"), "the page marks the issue private");
    equal(issuesLoad(request(), RESPONSE).rows.map((row) => row.isPrivate), [true]);
    equal(myIssuesLoad(request(), RESPONSE).open.rows.map((row) => row.number), [filed.number]);

    setUp(SAM);

    equal(issueLoad(request({ number: String(filed.number) }), RESPONSE).view.title, SECRET);
    equal(issuesLoad(request(), RESPONSE).rows.map((row) => row.number), [filed.number]);
  });

  test("the rpc functions answer another customer as if the issue did not exist", () => {
    setUp(BEN);

    const { filed, added, bug } = secret();
    const number = filed.number;

    const calls: Record<string, () => unknown> = {
      postComment: () => postComment(number, "Let me in."),
      saveComment: () => saveComment(added.id, "Changed."),
      removeCommentById: () => removeCommentById(added.id),
    };

    for (const [name, call] of Object.entries(calls)) {
      assert(throws(call) instanceof NotFoundError, `${name} is not found`);
    }

    // The functions below need Triage. A hook that allows a customer every
    // action still does not make the issue theirs to read unless it allows
    // Triage, which is what makes a person staff. With Triage refused they
    // are refused, and nothing says whether the issue exists.
    const triage: Record<string, () => unknown> = {
      changeStatus: () => changeStatus(number, IssueStatus.Closed),
      saveIssue: () => saveIssue(number, "Mine now", ""),
      saveIssueLabels: () => saveIssueLabels(number, [bug.id]),
      assignIssue: () => assignIssue(number, BEN),
      changeVisibility: () => changeVisibility(number, IssueVisibility.Public),
      removeIssueByNumber: () => removeIssueByNumber(number),
      restoreIssueByNumber: () => restoreIssueByNumber(number),
      restoreCommentById: () => restoreCommentById(added.id),
    };

    for (const [name, call] of Object.entries(triage)) {
      const err = throws(call);

      equal(err.message, "refused Triage", name);
      assert(!leaks(err.message), `${name} says nothing of the issue`);
    }

    const missing: Record<string, () => unknown> = {
      changeStatus: () => changeStatus(number + 1000, IssueStatus.Closed),
      saveIssue: () => saveIssue(number + 1000, "Mine now", ""),
    };

    for (const [name, call] of Object.entries(missing)) {
      equal(throws(call).message, "refused Triage", `${name} answers a missing issue the same way`);
    }

    equal(findIssue(number, STAFF).visibility, IssueVisibility.Private);
    equal(listComments(number, STAFF).map((one) => one.body), ["The receipt number is 77812."]);
  });

  test("the JSON routes answer another caller as if the issue did not exist, and staff and the submitter are answered", () => {
    setUp(BEN);

    const { filed } = secret();
    const params = { number: String(filed.number) };

    assert(throws(() => statusRoute(request(params), response())) instanceof NotFoundError);
    assert(throws(() => commentRoute(request(params, {}, { body: "Let me in." }), response())) instanceof NotFoundError);

    setUp(null);

    assert(throws(() => statusRoute(request(params), response())) instanceof NotFoundError);

    const refused = throws(() => {
      return commentRoute(request(params, {}, { body: "Let me in.", email: "x@example.com" }), response());
    });

    assert(refused instanceof AuthError && !leaks(refused.message), "a caller with no user is told to sign in, with no word of the issue");
    equal(listComments(filed.number, STAFF).length, 1);

    setUp(ADA);

    equal(statusRoute(request(params), response()).title, SECRET);

    // A hook that allows Triage with no user makes nobody staff: the
    // package refuses Triage for nobody before it asks.
    allowOnly([CommunityIssuesAction.Read, CommunityIssuesAction.Comment, CommunityIssuesAction.Triage], null);

    assert(throws(() => statusRoute(request(params), response())) instanceof NotFoundError);
  });
});
