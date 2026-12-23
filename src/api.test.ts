import { NotFoundError, ValidationError, test, assert, equal, throws } from "@elements/app";
import { comment, status, submit } from "./api";
import { listComments } from "./comments";
import { countIssues, findIssue, setStatus } from "./issues";
import { trackingQuery } from "./key";
import { Issue, IssueSource, IssueStatus, IssueVisibility } from "./models";
import { ADA, STAFF, issue, request, response, setUp } from "./test-data";

test("JSON routes", () => {
  test("POST /issues files an issue for a name and an email and answers 201 with the number and no address", () => {
    setUp(null, {}, { defaultVisibility: IssueVisibility.Private });

    const res = response();

    const answered = submit(request({}, {}, {
      title: "Order 1042 arrived damaged",
      body: "The box was **crushed**.",
      name: "Lee Wong",
      email: "Lee@Example.com",
      source: "agent",
      key: "order-1042-damaged",
    }), res);

    equal(res.statusCode, 201);
    equal(answered, {
      number: answered.number,
      key: "",
      status: IssueStatus.Open,
      created: true,
    });

    const filed = findIssue(answered.number, STAFF);

    equal([filed.title, filed.body], ["Order 1042 arrived damaged", "The box was **crushed**."]);
    equal([filed.submitterUserId, filed.submitterName, filed.submitterEmail], [null, "Lee Wong", "lee@example.com"]);
    equal([filed.source, filed.visibility, filed.clientKey], [IssueSource.Agent, IssueVisibility.Private, "order-1042-damaged"]);
  });

  test("POST /issues answers with the address the app's trackingUrl hook builds, for a new issue and a key sent again", () => {
    const secret = "a secret only the test knows";

    setUp(null, {
      trackingUrl: async (filed: Issue) => `https://app.example/help/${filed.number}${trackingQuery(filed)}`,
    }, { trackingSecret: secret });

    const body = { title: "Order 1042 arrived damaged", email: "lee@example.com", key: "order-1042-damaged" };
    const first = submit(request({}, {}, body), response());
    const again = submit(request({}, {}, body), response());

    assert(first.key !== "", "an issue of a submitter with no account has a key");
    equal(first.trackingUrl, `https://app.example/help/${first.number}?key=${first.key}`);
    equal(again, { ...first, created: false });

    setUp(ADA, { trackingUrl: (filed: Issue) => `https://app.example/help/${filed.number}${trackingQuery(filed)}` });

    const own = submit(request({}, {}, { title: "From my account" }), response());

    equal([own.key, own.trackingUrl], ["", `https://app.example/help/${own.number}`]);
  });

  test("POST /issues with a key that was used answers 200 with the first issue and files nothing", () => {
    setUp(null);

    const body = { title: "Order 1042 arrived damaged", email: "lee@example.com", key: "order-1042-damaged" };
    const first = submit(request({}, {}, body), response());
    const res = response();
    const again = submit(request({}, {}, { ...body, title: "Sent again" }), res);

    equal(res.statusCode, 200);
    equal(again, { ...first, created: false });
    equal(countIssues({}, STAFF), { open: 1, closed: 0 });
  });

  test("POST /issues files the issue for the current user when the app's hook names one", () => {
    setUp(ADA);

    const answered = submit(request({}, {}, { title: "From my account", visibility: "private", source: "web" }), response());
    const filed = findIssue(answered.number, STAFF);

    equal([filed.submitterUserId, filed.visibility, filed.source], [ADA, IssueVisibility.Private, IssueSource.Api]);
  });

  test("POST /issues refuses a body with no title, no submitter or no JSON object", () => {
    setUp(null);

    assert(throws(() => submit(request({}, {}, { email: "lee@example.com" }), response())) instanceof ValidationError);
    assert(throws(() => submit(request({}, {}, { title: "No one" }), response())) instanceof ValidationError);
    assert(throws(() => submit(request({}, {}, undefined), response())) instanceof ValidationError);
    assert(throws(() => submit(request({}, {}, "title=x"), response())) instanceof ValidationError);
    assert(throws(() => submit(request({}, {}, { title: "x", email: "lee@example.com", visibility: "secret" }), response())) instanceof ValidationError);
    equal(countIssues({}, STAFF), { open: 0, closed: 0 });
  });

  test("GET /issues/:number answers where the issue stands", () => {
    setUp(null);

    const filed = issue();

    setStatus(filed.number, IssueStatus.InProgress, STAFF);

    const answered = status(request({ number: String(filed.number) }), response());

    equal(answered.number, filed.number);
    equal(answered.title, filed.title);
    equal([answered.status, answered.statusName, answered.closeReason], [IssueStatus.InProgress, "In progress", null]);
    equal(answered.commentCount, 0);

    // The handler answers dates. The route sends each one to a JSON caller
    // as an ISO 8601 instant.
    assert(answered.createdAt instanceof Date, "createdAt is a date");
    assert(answered.lastActivityAt instanceof Date, "lastActivityAt is a date");
    assert(answered.lastActivityAt >= answered.createdAt, "the last activity is not before the issue");
    equal(Object.keys(answered).sort(), [
      "closeReason",
      "commentCount",
      "createdAt",
      "lastActivityAt",
      "number",
      "status",
      "statusName",
      "title",
    ]);

    for (const number of ["999999", "abc", ""]) {
      assert(throws(() => status(request({ number }), response())) instanceof NotFoundError, `${number} is not found`);
    }
  });

  test("POST /issues/:number/comments adds a comment and answers 201", () => {
    setUp(null);

    const filed = issue("By email", { submitterUserId: null, submitterEmail: "lee@example.com" });
    const res = response();

    setStatus(filed.number, IssueStatus.WaitingOnCustomer, STAFF);

    const answered = comment(request({ number: String(filed.number) }, {}, {
      body: "The order number is 1042.",
      name: "Lee Wong",
      email: "lee@example.com",
      source: "email",
    }), res);

    equal(res.statusCode, 201);
    equal(answered.number, filed.number);

    const stored = listComments(filed.number, STAFF);

    equal(stored.map((one) => [one.id, one.body, one.authorName, one.authorEmail, one.source]), [
      [answered.id, "The order number is 1042.", "Lee Wong", "lee@example.com", IssueSource.Email],
    ]);
    equal(findIssue(filed.number, STAFF).status, IssueStatus.Open);

    const params = { number: String(filed.number) };

    assert(throws(() => comment(request(params, {}, { body: " ", email: "lee@example.com" }), response())) instanceof ValidationError);
    assert(throws(() => comment(request(params, {}, { body: "No one." }), response())) instanceof ValidationError);
    assert(throws(() => comment(request({ number: "999999" }, {}, { body: "x", email: "a@example.com" }), response())) instanceof NotFoundError);
    equal(listComments(filed.number, STAFF).length, 1);
  });
});
