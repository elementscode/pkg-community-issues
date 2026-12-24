import { AuthError, ForbiddenError, NotFoundError, ValidationError, test, assert, equal, throws } from "@elements/app";
import { comment, status, submit } from "./api";
import { commentOn, listComments } from "./comments";
import { IssuesHooks, configure } from "./configure";
import { countIssues, findIssue, listEvents, setStatus, submitIssue } from "./issues";
import { trackingKey, trackingQuery } from "./key";
import { ClientKeyTakenError, CommunityIssuesAction, Issue, IssueSource, IssueStatus, IssueVisibility } from "./models";
import { ADA, BEN, NOBODY, STAFF, issue, request, response, setUp } from "./test-data";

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

  test("POST /issues with a key another submitter used answers 409 with no number and no tracking key", () => {
    setUp(null, {}, { trackingSecret: "a secret only the app knows" });

    const lees = submit(request({}, {}, { title: "Order 1042 arrived damaged", email: "lee@example.com", key: "order-1042-damaged" }), response());

    setUp(ADA, {}, { trackingSecret: "a secret only the app knows" });

    const adas = submit(request({}, {}, { title: "Export drops a row", key: "export-row" }), response());

    assert(lees.key !== "", "Lee's issue has a tracking key");

    // An issue of Lee's that this route did not file: a server function
    // filed it with the source of a page.
    submitIssue({ title: "Refund for order 1042", submitterEmail: "lee@example.com", clientKey: "filed-another-way" });

    const others: Record<string, [string | null, Record<string, string>]> = {
      "Lee's address with the key of an issue the route did not file": [null, { title: "x", email: "lee@example.com", key: "filed-another-way" }],
      "Lee's address and key from a caller of another source": [null, { title: "x", email: "lee@example.com", key: "order-1042-damaged", source: "agent" }],
      "another address with Lee's key": [null, { title: "x", email: "mallory@example.com", key: "order-1042-damaged" }],
      "no address with Lee's key": [null, { title: "x", key: "order-1042-damaged" }],
      "a user with Lee's key": [BEN, { title: "x", email: "lee@example.com", key: "order-1042-damaged" }],
      "another user with Ada's key": [BEN, { title: "x", key: "export-row" }],
      "nobody with Ada's key": [null, { title: "x", email: "lee@example.com", key: "export-row" }],
    };

    for (const [name, [userId, body]] of Object.entries(others)) {
      setUp(userId, {}, { trackingSecret: "a secret only the app knows" });

      const err = throws(() => submit(request({}, {}, body), response()));

      assert(err instanceof ClientKeyTakenError, `${name} is refused`);
      equal([(err as ClientKeyTakenError).statusCode, err.message], [409, ""], name);
      assert(!JSON.stringify(err).includes(lees.key), `${name} is told no tracking key`);
    }

    equal(countIssues({}, STAFF), { open: 3, closed: 0 });

    // A caller that repeats its own request is answered with its issue: the
    // same user, or with no user the same source and the same address.
    setUp(ADA, {}, { trackingSecret: "a secret only the app knows" });

    equal(submit(request({}, {}, { title: "Sent again", key: "export-row" }), response()).number, adas.number);

    setUp(null, {}, { trackingSecret: "a secret only the app knows" });

    equal(submit(request({}, {}, { title: "Sent again", email: "Lee@Example.com", key: "order-1042-damaged" }), response()), { ...lees, created: false });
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

  test("POST /issues/:number/comments adds the current user's comment and answers 201", () => {
    setUp(ADA);

    const filed = issue("Export to CSV drops the last row");
    const res = response();

    setStatus(filed.number, IssueStatus.WaitingOnCustomer, STAFF);

    const answered = comment(request({ number: String(filed.number) }, {}, {
      body: "The order number is 1042.",
      source: "email",
    }), res);

    equal(res.statusCode, 201);
    equal(answered.number, filed.number);

    const stored = listComments(filed.number, STAFF);

    equal(stored.map((one) => [one.id, one.body, one.authorUserId, one.authorEmail, one.source]), [
      [answered.id, "The order number is 1042.", ADA, null, IssueSource.Email],
    ]);
    equal(findIssue(filed.number, STAFF).status, IssueStatus.Open);

    const params = { number: String(filed.number) };

    assert(throws(() => comment(request(params, {}, { body: " " }), response())) instanceof ValidationError);
    assert(throws(() => comment(request({ number: "999999" }, {}, { body: "x" }), response())) instanceof NotFoundError);
    equal(listComments(filed.number, STAFF).length, 1);
  });

  test("the submitter is the issue's user or the holder of its tracking key, never an email address that was sent", () => {
    setUp(null, {}, { trackingSecret: "a secret only the app knows" });

    const filed = issue("By email", { submitterUserId: null, submitterName: "Lee Wong", submitterEmail: "lee@example.com" });
    const params = { number: String(filed.number) };
    const key = trackingKey(filed);

    setStatus(filed.number, IssueStatus.WaitingOnCustomer, STAFF);

    // A server function's caller that names the submitter's address adds a
    // comment under it, and the issue still waits on the customer.
    commentOn(filed.number, "I am Lee, honest.", NOBODY, { name: "Lee Wong", email: "lee@example.com" });

    equal(findIssue(filed.number, STAFF).status, IssueStatus.WaitingOnCustomer);

    // The route with no user: no key and a wrong key are refused, and the
    // address in the body opens nothing.
    for (const wrong of [undefined, "", `${key.slice(0, -1)}${key.endsWith("A") ? "B" : "A"}`]) {
      const err = throws(() => comment(request(params, {}, { body: "Open it.", email: "lee@example.com", key: wrong }), response()));

      assert(err instanceof AuthError, `the key ${wrong} is refused as a caller who is not signed in`);
      equal(err.message, new AuthError().message);
    }

    equal(listComments(filed.number, STAFF).length, 1);
    equal(findIssue(filed.number, STAFF).status, IssueStatus.WaitingOnCustomer);

    // With the issue's key the comment is the submitter's, under the name
    // and the address the issue holds, whatever the body says.
    const res = response();
    const answered = comment(request(params, {}, { body: "The order number is 1042.", name: "Mallory", email: "mallory@example.com", key }), res);
    const stored = listComments(filed.number, STAFF).pop();

    equal([res.statusCode, answered.number], [201, filed.number]);
    equal([stored?.id, stored?.authorUserId, stored?.authorName, stored?.authorEmail], [answered.id, null, "Lee Wong", "lee@example.com"]);
    equal(findIssue(filed.number, STAFF).status, IssueStatus.Open);

    // The key reads the status of the one private issue it is for.
    const secret = issue("Refund for order 1042", {
      visibility: IssueVisibility.Private,
      submitterUserId: null,
      submitterEmail: "lee@example.com",
    });

    const secretParams = { number: String(secret.number) };

    assert(throws(() => status(request(secretParams), response())) instanceof NotFoundError);
    assert(throws(() => status(request(secretParams, { key }), response())) instanceof NotFoundError);
    equal(status(request(secretParams, { key: trackingKey(secret) }), response()).title, "Refund for order 1042");
  });

  // The hook of an app that opens its pages to everyone and names no
  // caller of the JSON routes: it answers by the action alone, and allows
  // reading, submitting and commenting.
  const pagesOnly = (action: CommunityIssuesAction) => {
    return action === CommunityIssuesAction.Read
      || action === CommunityIssuesAction.Create
      || action === CommunityIssuesAction.Comment;
  };

  test("POST /issues/:number/comments with no user is refused whatever the hook allows, and the issue is unchanged", () => {
    setUp(null);

    const filed = issue("By email", { submitterUserId: null, submitterEmail: "lee@example.com" });
    const params = { number: String(filed.number) };
    const sent = { body: "Open it again.", name: "Lee Wong", email: "lee@example.com" };

    setStatus(filed.number, IssueStatus.WaitingOnCustomer, STAFF);

    const before = [findIssue(filed.number, STAFF), listComments(filed.number, STAFF), listEvents(filed.number, STAFF)];

    const refusing: Record<string, IssuesHooks> = {
      "a hook that allows the pages": { authorize: pagesOnly },
      "a hook that returns nothing": { authorize: (() => undefined) as unknown as IssuesHooks["authorize"] },
      "a hook that answers true": { authorize: () => true },
      "a hook that allows SubmitForOthers": {
        authorize: (action) => pagesOnly(action) || action === CommunityIssuesAction.SubmitForOthers,
      },
    };

    for (const [name, hooks] of Object.entries(refusing)) {
      setUp(null, hooks);

      const err = throws(() => comment(request(params, {}, sent), response()));

      // Nobody is signed in: the error of a missing sign-in, 401, whatever
      // the hook would answer.
      assert(err instanceof AuthError, `${name} refuses`);
      equal([err.message, (err as AuthError).statusCode], [new AuthError().message, 401], `${name} refuses with the error and no words of its own`);
      equal([findIssue(filed.number, STAFF), listComments(filed.number, STAFF), listEvents(filed.number, STAFF)], before, name);
    }

    configure({}, { currentUserId: () => null });

    assert(throws(() => comment(request(params, {}, sent), response())) instanceof ForbiddenError, "no hook refuses");
    equal([findIssue(filed.number, STAFF), listComments(filed.number, STAFF), listEvents(filed.number, STAFF)], before);

    // A signed-in user comments as themselves. Ada did not submit the
    // issue, so it still waits on the customer.
    setUp(ADA, { authorize: pagesOnly });

    equal(comment(request(params, {}, { body: "From Ada.", email: "lee@example.com" }), response()).number, filed.number);
    equal(listComments(filed.number, STAFF).map((one) => [one.authorUserId, one.authorEmail]), [[ADA, null]]);
    equal(findIssue(filed.number, STAFF).status, IssueStatus.WaitingOnCustomer);
  });

  test("POST /issues with no user is refused unless the hook allows SubmitForOthers, and no issue is filed", () => {
    const sent = { title: "Order 1042 arrived damaged", name: "Lee Wong", email: "lee@example.com" };

    const refusing: Record<string, IssuesHooks> = {
      "a hook that allows the pages": { authorize: pagesOnly },
      "a hook that returns nothing": { authorize: (() => undefined) as unknown as IssuesHooks["authorize"] },
    };

    for (const [name, hooks] of Object.entries(refusing)) {
      setUp(null, hooks);

      const err = throws(() => submit(request({}, {}, sent), response()));

      assert(err instanceof ForbiddenError, `${name} refuses`);
      equal(err.message, new ForbiddenError().message, `${name} refuses with the error and no words of its own`);
      equal(countIssues({}, STAFF), { open: 0, closed: 0 }, name);
    }

    configure({}, { currentUserId: () => null });

    assert(throws(() => submit(request({}, {}, sent), response())) instanceof ForbiddenError, "no hook refuses");
    equal(countIssues({}, STAFF), { open: 0, closed: 0 });

    setUp(ADA, { authorize: pagesOnly });

    equal(findIssue(submit(request({}, {}, { title: "From my account" }), response()).number, STAFF).submitterUserId, ADA);

    setUp(null, { authorize: (action) => pagesOnly(action) || action === CommunityIssuesAction.SubmitForOthers });

    const res = response();
    const answered = submit(request({}, {}, sent), res);

    equal([res.statusCode, answered.created], [201, true]);
    equal(findIssue(answered.number, STAFF).submitterEmail, "lee@example.com");
  });
});
