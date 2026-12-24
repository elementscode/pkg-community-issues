import { ForbiddenError, NotFoundError, test, assert, equal, throws, db } from "@elements/app";
import { comment as commentRoute, status as statusRoute } from "./api";
import { commentOn } from "./comments";
import { IssuesHooks } from "./configure";
import { CommunityIssuesAction, IssueStatus, IssueVisibility } from "./models";
import issueLoad from "./pages/issue";
import issuesLoad from "./pages/issues";
import * as rpc from "./rpc";
import { ADA, ADA_VIEWER, BEN, NO_ID, RESPONSE, SAM, allowOnly, issue, label, privateIssue, request, response, setUp } from "./test-data";

/* What one call names: an issue by its number, a comment and a label by
   their ids. They are those of rows that exist, or ones no row has. */
interface Ids {
  number: number;
  commentId: string;
  labelId: string;
}

type Call = (ids: Ids) => unknown;

const WRONG_KEY = "not-the-key-of-any-issue";

const OPTIONS = { trackingSecret: "a secret for the tests of exists.test.ts" };

/*
 * Every function a browser or another system can reach that takes the
 * number of an issue or the id of a comment or a label: the issue page, the
 * two JSON routes with a number, and each `@rpc` function. A function has a
 * line for each way it is called. An `@rpc` function that takes no number
 * and no id is null. The first test fails for a function of src/rpc.ts
 * with no line here.
 */
const PAGES_AND_ROUTES: Record<string, Call> = {
  "issue load": (ids) => issueLoad(request({ number: String(ids.number) }), RESPONSE),
  "issue load with a key": (ids) => issueLoad(request({ number: String(ids.number) }, { key: WRONG_KEY }), RESPONSE),
  "GET /issues/:number": (ids) => statusRoute(request({ number: String(ids.number) }), response()),
  "GET /issues/:number with a key": (ids) => {
    return statusRoute(request({ number: String(ids.number) }, { key: WRONG_KEY }), response());
  },
  "POST /issues/:number/comments": (ids) => {
    return commentRoute(request({ number: String(ids.number) }, {}, { body: "From the API." }), response());
  },
  "POST /issues/:number/comments with no text": (ids) => {
    return commentRoute(request({ number: String(ids.number) }, {}, { body: "" }), response());
  },
  "POST /issues/:number/comments with a key": (ids) => {
    return commentRoute(request({ number: String(ids.number) }, {}, { body: "Mine.", key: WRONG_KEY }), response());
  },
};

const RPCS: Record<string, Record<string, Call> | null> = {
  createIssue: null,
  postComment: {
    postComment: (ids) => rpc.postComment(ids.number, "Me too."),
    "postComment with no text": (ids) => rpc.postComment(ids.number, ""),
    "postComment with a key": (ids) => rpc.postComment(ids.number, "Mine.", WRONG_KEY),
  },
  saveComment: {
    saveComment: (ids) => rpc.saveComment(ids.commentId, "Changed."),
    "saveComment with no text": (ids) => rpc.saveComment(ids.commentId, ""),
  },
  removeCommentById: {
    removeCommentById: (ids) => rpc.removeCommentById(ids.commentId),
  },
  restoreCommentById: {
    restoreCommentById: (ids) => rpc.restoreCommentById(ids.commentId),
  },
  changeStatus: {
    "changeStatus closes": (ids) => rpc.changeStatus(ids.number, IssueStatus.Closed),
    "changeStatus opens": (ids) => rpc.changeStatus(ids.number, IssueStatus.Open),
    "changeStatus to in progress": (ids) => rpc.changeStatus(ids.number, IssueStatus.InProgress),
  },
  saveIssueLabels: {
    saveIssueLabels: (ids) => rpc.saveIssueLabels(ids.number, []),
  },
  assignIssue: {
    assignIssue: (ids) => rpc.assignIssue(ids.number, ADA),
  },
  changeVisibility: {
    changeVisibility: (ids) => rpc.changeVisibility(ids.number, IssueVisibility.Public),
  },
  saveIssue: {
    saveIssue: (ids) => rpc.saveIssue(ids.number, "Mine now", "Changed."),
    "saveIssue with no title": (ids) => rpc.saveIssue(ids.number, "", ""),
  },
  removeIssueByNumber: {
    removeIssueByNumber: (ids) => rpc.removeIssueByNumber(ids.number, "Spam"),
  },
  restoreIssueByNumber: {
    restoreIssueByNumber: (ids) => rpc.restoreIssueByNumber(ids.number),
  },
  saveLabelRow: {
    saveLabelRow: (ids) => rpc.saveLabelRow({ id: ids.labelId, name: "renamed" }),
  },
  deleteLabelRow: {
    deleteLabelRow: (ids) => rpc.deleteLabelRow(ids.labelId),
  },
};

/* Every line of the two tables, by its name. */
function entryPoints(): Record<string, Call> {
  const calls: Record<string, Call> = { ...PAGES_AND_ROUTES };

  for (const lines of Object.values(RPCS)) {
    Object.assign(calls, lines ?? {});
  }

  return calls;
}

/* Every line of the rpc table, by its name. */
function rpcCalls(): Record<string, Call> {
  const calls: Record<string, Call> = {};

  for (const lines of Object.values(RPCS)) {
    Object.assign(calls, lines ?? {});
  }

  return calls;
}

/*
 * Values that are not the number of an issue or the id of a comment or a
 * label, each made from the one a row has. Postgres would read several of
 * them as the row's own number or id. A route's `:number` is always text,
 * so the lines of the pages and the routes are called with the texts only.
 */
function notTheIds(existing: Ids): Record<string, Ids> {
  const { number, commentId, labelId } = existing;

  const forms: Record<string, { number: unknown; commentId: unknown; labelId: unknown }> = {
    "a list holding it": { number: [number], commentId: [commentId], labelId: [labelId] },
    "an object whose toString returns it": {
      number: { toString: () => String(number) },
      commentId: { toString: () => commentId },
      labelId: { toString: () => labelId },
    },
    "a number where an id is": { number: number + 0.5, commentId: 7, labelId: 7 },
    "it with spaces around it": { number: ` ${number} `, commentId: ` ${commentId} `, labelId: ` ${labelId} ` },
    "it in other letters": {
      number: `0x${number.toString(16)}`,
      commentId: commentId.toUpperCase(),
      labelId: labelId.toUpperCase(),
    },
    "it in braces, and the number with a fraction": { number: `${number}.0`, commentId: `{${commentId}}`, labelId: `{${labelId}}` },
    "it without dashes, and the number after zeros": {
      number: `00${number}`,
      commentId: commentId.replace(/-/g, ""),
      labelId: labelId.replace(/-/g, ""),
    },
  };

  return forms as unknown as Record<string, Ids>;
}

/* Ada's private issue with a comment of hers, a label, and the ids of rows
   that do not exist. */
function rows(visibility: IssueVisibility = IssueVisibility.Private) {
  const filed = visibility === IssueVisibility.Private ? privateIssue() : issue();
  const added = commentOn(filed.number, "The receipt number is 77812.", ADA_VIEWER);
  const bug = label("billing");

  const existing: Ids = { number: filed.number, commentId: added.id, labelId: bug.id };
  const missing: Ids = { number: 999999, commentId: NO_ID, labelId: NO_ID };

  return { filed, existing, missing };
}

/* How many rows each table holds and when a row was last changed. */
function counts(): unknown {
  return db.query`
    select
      (select count(*) from communityIssues.issues)::int as issues,
      (select count(*) from communityIssues.comments)::int as comments,
      (select count(*) from communityIssues.events)::int as events,
      (select count(*) from communityIssues.labels)::int as labels,
      (select max(updatedAt) from communityIssues.issues) as issueChangedAt,
      (select max(updatedAt) from communityIssues.comments) as commentChangedAt,
      (select max(updatedAt) from communityIssues.labels) as labelChangedAt
  `.firstOrThrow();
}

/* What a caller is answered: the error's class, its status and its text. */
function answerOf(call: () => unknown): string {
  const err = throws(call) as { constructor: { name: string }; statusCode?: number; message?: string } | undefined;

  if (!err) {
    return "no error";
  }

  return `${err.constructor.name} ${err.statusCode} ${err.message}`;
}

/* A hook that lets a customer read, comment on and change their own issues
   and comments and no other customer's, and lets nobody triage. */
const OWN_ONLY: IssuesHooks = {
  authorize: (action, about) => {
    if (action === CommunityIssuesAction.Triage || about.userId === null) {
      return false;
    }

    if (about.comment !== undefined) {
      return about.comment.authorUserId === about.userId;
    }

    return about.issue === undefined || about.issue.submitterUserId === about.userId;
  },
};

test("one answer for an issue a person may not read and a number no issue has", () => {
  test("the table names every rpc function src/rpc.ts exports", () => {
    equal(Object.keys(RPCS).sort(), Object.keys(rpc).sort());
  });

  test("another customer and a visitor are answered the same for a private issue and for a missing one", () => {
    setUp(ADA, {}, OPTIONS);

    const made = rows();
    const before = counts();

    for (const userId of [BEN, null]) {
      setUp(userId, {}, OPTIONS);

      for (const [name, call] of Object.entries(entryPoints())) {
        const forExisting = answerOf(() => call(made.existing));

        assert(forExisting !== "no error", `${name} refuses, as ${userId}`);
        equal(forExisting, answerOf(() => call(made.missing)), `${name}, as ${userId}`);
      }
    }

    equal(counts(), before);
  });

  test("a customer the hook keeps another's issue from is answered the same for it and for a missing one", () => {
    setUp(ADA, {}, OPTIONS);

    const made = rows(IssueVisibility.Public);
    const before = counts();

    setUp(BEN, OWN_ONLY, OPTIONS);

    for (const [name, call] of Object.entries(entryPoints())) {
      const forExisting = answerOf(() => call(made.existing));

      assert(forExisting !== "no error", `${name} refuses`);
      equal(forExisting, answerOf(() => call(made.missing)), name);
    }

    equal(counts(), before);
  });

  test("a person the hook refuses every action is answered a ForbiddenError for every number and id", () => {
    setUp(ADA, {}, OPTIONS);

    const made = rows();
    const before = counts();

    allowOnly([], BEN, {});

    for (const [name, call] of Object.entries(entryPoints())) {
      const err = throws(() => call(made.existing));

      assert(err instanceof ForbiddenError, `${name} is refused, got ${err}`);
      equal(answerOf(() => call(made.existing)), answerOf(() => call(made.missing)), name);
    }

    equal(counts(), before);
  });

  test("staff are answered a NotFoundError for a number and an id no row has", () => {
    setUp(ADA, {}, OPTIONS);

    const made = rows();
    const before = counts();

    setUp(SAM, {}, OPTIONS);

    for (const [name, call] of Object.entries(entryPoints())) {
      // Deleting a label no row has deletes nothing and answers the labels
      // that are left, as deleting one a second time does.
      if (name === "deleteLabelRow") {
        equal(rpc.deleteLabelRow(made.missing.labelId).length, 1);

        continue;
      }

      const err = throws(() => call(made.missing));

      assert(err instanceof NotFoundError, `${name} of a missing row, got ${err}`);
    }

    equal(counts(), before);
  });

  test("a value that is not the number or the id is refused before the hook is asked, and nothing is written", () => {
    setUp(ADA, {}, OPTIONS);

    const made = rows(IssueVisibility.Public);
    const before = counts();
    let asked = 0;

    // Staff, and a hook that allows every action: only the check of the
    // value refuses.
    setUp(SAM, {
      authorize: () => {
        asked++;

        return true;
      },
    }, OPTIONS);

    for (const [what, ids] of Object.entries(notTheIds(made.existing))) {
      const calls = typeof ids.number === "string" ? entryPoints() : rpcCalls();

      for (const [name, call] of Object.entries(calls)) {
        assert(throws(() => call(ids)) !== undefined, `${name} refuses ${what}`);
        equal(asked, 0, `${name}, ${what}: the hook was not asked`);
      }
    }

    // The ids an rpc function takes after the number of its issue.
    const { number, labelId } = made.existing;

    for (const [what, ids] of Object.entries(notTheIds({ number, commentId: ADA, labelId }))) {
      assert(throws(() => rpc.saveIssueLabels(number, [ids.labelId])) !== undefined, `saveIssueLabels refuses ${what}`);
      assert(throws(() => rpc.assignIssue(number, ids.commentId)) !== undefined, `assignIssue refuses ${what}`);
      equal(asked, 0, `${what}: the hook was not asked`);
    }

    equal(counts(), before);

    // The same calls with the number and the ids themselves are taken.
    equal(rpc.saveIssueLabels(number, [labelId]).labels.map((each) => each.id), [labelId]);
    equal(rpc.assignIssue(number, SAM).number, number);
    assert(asked > 0, "the hook was asked");
  });

  test("a search for the words of a private issue answers another customer as a search that finds nothing", () => {
    setUp(ADA, {}, OPTIONS);
    rows();

    for (const userId of [BEN, null]) {
      setUp(userId, {}, OPTIONS);

      const forExisting = issuesLoad(request({}, { q: "Refund for order 1042" }), RESPONSE);
      const forMissing = issuesLoad(request({}, { q: "zzzz qqqq" }), RESPONSE);

      equal(forExisting.rows, forMissing.rows);
      equal(forExisting.counts, forMissing.counts);
      equal(forExisting.pageCount, forMissing.pageCount);
    }
  });
});
