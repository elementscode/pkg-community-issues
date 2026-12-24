import { AuthError, ForbiddenError, NotFoundError, test, assert, equal, throws } from "@elements/app";
import { createHmac } from "#crypto";
import { commentOn, listComments } from "./comments";
import {
  findIssue,
  issueStatus,
  referenceFor,
  removeIssue,
  restoreIssue,
  setStatus,
  submitIssue,
} from "./issues";
import { isTrackingKey, trackingKey, trackingQuery } from "./key";
import { CommunityIssuesAction, IssueStatus, IssueVisibility } from "./models";
import issueLoad from "./pages/issue";
import { Issue } from "./pages/issue/template";
import issuesLoad from "./pages/issues";
import {
  changeStatus,
  changeVisibility,
  postComment,
  removeCommentById,
  removeIssueByNumber,
  saveComment,
  saveIssue,
  saveIssueLabels,
} from "./rpc";
import { ADA, ISSUE_LINKS, RESPONSE, STAFF, issue, request, setUp } from "./test-data";

/*
 * These tests are in a file of their own, under one top-level test. The
 * top-level tests of one file run at the same time, and every test here
 * starts with setUp(), which sets the one configuration the package holds.
 * Beside the "private issues" test they once shared a file with, a setUp()
 * there replaced the trackingSecret set here before a key was read, so a
 * right key was answered "No issue has that number."
 */

const SECRET = "Refund for order 1042";

const KEYED = { trackingSecret: "a secret only the app knows" };

function leaks(value: unknown): boolean {
  const text = typeof value === "string" ? value : JSON.stringify(value);

  return text.includes("1042") || text.includes("4242") || text.includes("77812");
}

/* Lee's private issue. Lee has no account: a name and an email address. */
function guestIssue(title: string = SECRET) {
  return issue(title, {
    visibility: IssueVisibility.Private,
    body: "My card ends in 4242.",
    submitterUserId: null,
    submitterName: "Lee Wong",
    submitterEmail: "lee@example.com",
  });
}

test("tracking keys", () => {
  test("a submitter with no account reads their private issue with its key and comments on it", () => {
    setUp(null, {}, KEYED);

    const filed = guestIssue();
    const key = trackingKey(filed);
    const data = issueLoad(request({ number: String(filed.number) }, { key }), RESPONSE);

    equal([data.view.title, data.view.visibility], [SECRET, IssueVisibility.Private]);
    equal([data.key, data.signedIn], [key, false]);
    equal([data.view.canComment, data.view.canEdit, data.view.canClose, data.view.canTriage], [true, false, false, false]);

    const page = new Issue({ data, links: ISSUE_LINKS }).toHtml();

    assert(page.includes("Add a comment"), "the page has the comment form");
    assert(!page.includes("Close issue"), "the page offers no close");

    setStatus(filed.number, IssueStatus.WaitingOnCustomer, STAFF);

    const view = postComment(filed.number, "The receipt number is 77812.", key);
    const [added] = listComments(filed.number, STAFF);

    equal([view.status, view.canComment, view.commentCount], [IssueStatus.Open, true, 1]);
    equal([added.authorUserId, added.authorName, added.authorEmail], [null, "Lee Wong", "lee@example.com"]);
    equal(added.body, "The receipt number is 77812.");
  });

  test("a wrong key, the key of another issue and a key with no secret set are all not found", () => {
    setUp(null, {}, KEYED);

    const filed = guestIssue();
    const other = guestIssue("Refund for order 1043");
    const key = trackingKey(filed);
    const params = { number: String(filed.number) };

    const keys: Record<string, string> = {
      "no key": "",
      "a wrong key": `${key.slice(0, -1)}${key.endsWith("A") ? "B" : "A"}`,
      "a shorter key": key.slice(0, 10),
      "the key of another issue": trackingKey(other),
    };

    for (const [name, wrong] of Object.entries(keys)) {
      const err = throws(() => issueLoad(request(params, { key: wrong }), RESPONSE));

      assert(err instanceof NotFoundError, `${name} is not found`);
      assert(!leaks(err.message), `${name} says nothing of the issue`);
      assert(!leaks(throws(() => postComment(filed.number, "Let me in.", wrong)).message), `${name} adds no comment`);
    }

    // The right key of one issue reads no other private issue and adds
    // nothing to a list.
    assert(throws(() => issueLoad(request({ number: String(other.number) }, { key }), RESPONSE)) instanceof NotFoundError);
    equal(issuesLoad(request({}, { key }), RESPONSE).rows, []);

    removeIssue(filed.number, null, STAFF);

    assert(throws(() => issueLoad(request(params, { key }), RESPONSE)) instanceof NotFoundError);

    restoreIssue(filed.number, STAFF);
    setUp(null);

    assert(throws(() => issueLoad(request(params, { key }), RESPONSE)) instanceof NotFoundError);
    assert(throws(() => postComment(filed.number, "Let me in.", key)) instanceof Error);
    equal(listComments(filed.number, STAFF), []);
    equal(listComments(other.number, STAFF), []);
  });

  test("a key holder changes no status and edits nothing", () => {
    setUp(null, {}, KEYED);

    const filed = guestIssue();
    const added = commentOn(filed.number, "We are looking.", STAFF);
    const number = filed.number;

    const calls: Record<string, () => unknown> = {
      changeStatus: () => changeStatus(number, IssueStatus.Closed),
      saveIssue: () => saveIssue(number, "Mine now", ""),
      saveIssueLabels: () => saveIssueLabels(number, []),
      changeVisibility: () => changeVisibility(number, IssueVisibility.Public),
      removeIssueByNumber: () => removeIssueByNumber(number),
    };

    // Nobody is signed in, so the package refuses each before it asks the
    // hook, which here would allow everything but Triage.
    calls.saveComment = () => saveComment(added.id, "Changed.");
    calls.removeCommentById = () => removeCommentById(added.id);

    for (const [name, call] of Object.entries(calls)) {
      const err = throws(call);

      assert(err instanceof AuthError, `${name} is refused as a caller who is not signed in`);
      equal(err.message, new AuthError().message, name);
    }

    const kept = findIssue(number, STAFF);

    equal([kept.title, kept.status, kept.visibility, kept.removedAt], [SECRET, IssueStatus.Open, IssueVisibility.Private, null]);
    equal(listComments(number, STAFF).map((one) => one.body), ["We are looking."]);
  });

  test("the hook is told of the key, and a hook that refuses Comment hides the form and refuses the comment", () => {
    const told: Array<string | undefined> = [];

    setUp(null, {
      authorize: (action, about) => {
        if (action === CommunityIssuesAction.Comment) {
          told.push(about.keyIssueId);
        }

        return action === CommunityIssuesAction.Read;
      },
    }, KEYED);

    const filed = guestIssue();
    const key = trackingKey(filed);
    const data = issueLoad(request({ number: String(filed.number) }, { key }), RESPONSE);

    equal([data.view.title, data.view.canComment], [SECRET, false]);
    assert(throws(() => postComment(filed.number, "Let me in.", key)) instanceof ForbiddenError);
    equal(told, [filed.id, filed.id]);
    equal(listComments(filed.number, STAFF), []);
  });

  test("a submitter with no account gets a key, and no status report or reference has one", () => {
    setUp(null, {}, KEYED);

    const guest = submitIssue({ title: "Order 1042 arrived damaged", submitterEmail: "lee@example.com" });
    const filed = findIssue(guest.number, STAFF);
    const key = trackingKey(filed);

    assert(/^[A-Za-z0-9_-]{43}$/.test(key), "the key is an HMAC-SHA256 in base64url");
    equal(guest.key, key);
    equal(trackingQuery(filed), `?key=${key}`);
    equal([isTrackingKey(filed, key), isTrackingKey(filed, `${key}x`)], [true, false]);
    assert(!JSON.stringify(issueStatus(guest.number, STAFF)).includes(key), "the status report has no key");
    assert(!JSON.stringify(referenceFor(guest.number, STAFF)).includes(key), "the reference has no key");

    const signedIn = submitIssue({ title: "Export to CSV drops the last row", submitterUserId: ADA });
    const own = findIssue(signedIn.number, STAFF);

    equal([signedIn.key, trackingKey(own), trackingQuery(own)], ["", "", ""]);

    setUp(null);

    equal([trackingKey(filed), trackingQuery(filed)], ["", ""]);
  });

  test("with no trackingSecret, or one of only spaces, a key signed with that secret opens nothing", () => {
    setUp(null, {}, KEYED);

    const filed = guestIssue();
    const real = trackingKey(filed);
    const params = { number: String(filed.number) };

    for (const trackingSecret of ["", "   ", undefined]) {
      const forged = createHmac("sha256", trackingSecret ?? "").update(filed.id).digest("base64url");
      const name = `trackingSecret ${JSON.stringify(trackingSecret)}`;

      setUp(null, {}, { trackingSecret });

      equal([trackingKey(filed), trackingQuery(filed)], ["", ""], `${name} makes no key`);

      for (const key of [forged, real, ""]) {
        equal(isTrackingKey(filed, key), false, name);
        assert(throws(() => issueLoad(request(params, { key }), RESPONSE)) instanceof NotFoundError, name);
        assert(throws(() => postComment(filed.number, "Let me in.", key)) instanceof Error, name);
      }

      equal(listComments(filed.number, STAFF), []);

      // The forged key opens nothing once the app has a secret, and the
      // issue's own key still opens it.
      setUp(null, {}, KEYED);

      equal([isTrackingKey(filed, forged), isTrackingKey(filed, real)], [false, true]);
      assert(throws(() => issueLoad(request(params, { key: forged }), RESPONSE)) instanceof NotFoundError, name);
      equal(issueLoad(request(params, { key: real }), RESPONSE).view.title, SECRET);
    }
  });
});
