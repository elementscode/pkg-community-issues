import { AuthError, ForbiddenError, test, assert, equal, throws, db } from "@elements/app";
import { comment as commentRoute, status as statusRoute, submit as submitRoute } from "./api";
import { commentOn, removeComment } from "./comments";
import { IssuesRequest, configure } from "./configure";
import { IssueSource, IssueStatus, CommunityIssuesAction, IssueVisibility } from "./models";
import issueLoad from "./pages/issue";
import issuesLoad from "./pages/issues";
import labelsLoad from "./pages/labels";
import myIssuesLoad from "./pages/my-issues";
import newIssueLoad from "./pages/new-issue";
import {
  assignIssue,
  changeStatus,
  changeVisibility,
  createIssue,
  deleteLabelRow,
  postComment,
  removeCommentById,
  removeIssueByNumber,
  restoreCommentById,
  restoreIssueByNumber,
  saveComment,
  saveIssue,
  saveIssueLabels,
  saveLabelRow,
} from "./rpc";
import { ADA, ADA_VIEWER, BEN, BEN_VIEWER, PEOPLE, RESPONSE, SAM, STAFF, allowOnly, issue, label, request, response, setUp } from "./test-data";

const ACTIONS = [CommunityIssuesAction.Read, CommunityIssuesAction.Create, CommunityIssuesAction.Comment, CommunityIssuesAction.Triage];

type Calls = Record<string, () => unknown>;

/* The rows the guarded functions act on. They are written with the
   functions that check no access, so they exist whatever the hook refuses.
   Ada is the current user: `own` is her issue with her comment on it, and
   `bens` is Ben's issue with his comment. */
function rows() {
  const own = issue("Export to CSV drops the last row");
  const bens = issue("Cannot sign in", { submitterUserId: BEN });
  const ownComment = commentOn(own.number, "More detail.", ADA_VIEWER);
  const bensComment = commentOn(bens.number, "Still broken.", BEN_VIEWER);
  const removed = commentOn(bens.number, "Spam.", BEN_VIEWER);
  const bug = label("bug");

  removeComment(removed.id, null, STAFF);

  return { own, bens, ownComment, bensComment, removed, bug };
}

type Rows = ReturnType<typeof rows>;

/* How many rows each table holds and when a row was last changed, so a
   refused write that still wrote is seen. */
function counts(): unknown {
  return db.query`
    select
      (select count(*) from communityIssues.issues)::int as issues,
      (select count(*) from communityIssues.comments)::int as comments,
      (select count(*) from communityIssues.events)::int as events,
      (select count(*) from communityIssues.labels)::int as labels,
      (select count(*) from communityIssues.issueLabels)::int as issueLabels,
      (select max(updatedAt) from communityIssues.issues) as issueChangedAt,
      (select max(lastActivityAt) from communityIssues.issues) as lastActivityAt,
      (select max(updatedAt) from communityIssues.comments) as commentChangedAt,
      (select max(updatedAt) from communityIssues.labels) as labelChangedAt
  `.firstOrThrow();
}

/* Every function a browser or another system can reach, under the action
   that guards it. Ada is the current user. */
function guarded(made: Rows): Record<CommunityIssuesAction, Calls> {
  const number = (of: { number: number }) => ({ number: String(of.number) });

  return {
    [CommunityIssuesAction.Read]: {
      "issues load": () => issuesLoad(request(), RESPONSE),
      "issue load": () => issueLoad(request(number(made.own)), RESPONSE),
      "my-issues load": () => myIssuesLoad(request(), RESPONSE),
      "GET /issues/:number": () => statusRoute(request(number(made.own)), response()),
      "changeStatus reads first": () => changeStatus(made.own.number, IssueStatus.Closed),
      "saveIssue reads first": () => saveIssue(made.own.number, "Export drops a row", "Edited."),
    },

    [CommunityIssuesAction.Create]: {
      "new-issue load": () => newIssueLoad(request(), RESPONSE),
      createIssue: () => createIssue({ title: "A new issue", body: "Details." }),
      "POST /issues": () => submitRoute(request({}, {}, { title: "From the API", email: "lee@example.com" }), response()),
    },

    [CommunityIssuesAction.Comment]: {
      postComment: () => postComment(made.bens.number, "Me too."),
      "saveComment on one's own": () => saveComment(made.ownComment.id, "Edited."),
      "removeCommentById on one's own": () => removeCommentById(made.ownComment.id),
      "changeStatus closes one's own": () => changeStatus(made.own.number, IssueStatus.Closed),
      "saveIssue on one's own": () => saveIssue(made.own.number, "Export drops a row", "Edited."),
      "POST /issues/:number/comments": () => commentRoute(request(number(made.own), {}, { body: "From the API." }), response()),
    },

    [CommunityIssuesAction.Triage]: {
      "labels load": () => labelsLoad(request(), RESPONSE),
      "changeStatus to in progress": () => changeStatus(made.own.number, IssueStatus.InProgress),
      "changeStatus closes another's": () => changeStatus(made.bens.number, IssueStatus.Closed),
      "saveIssue on another's": () => saveIssue(made.bens.number, "Changed", "Changed."),
      saveIssueLabels: () => saveIssueLabels(made.own.number, [made.bug.id]),
      assignIssue: () => assignIssue(made.own.number, SAM),
      changeVisibility: () => changeVisibility(made.own.number, IssueVisibility.Private),
      removeIssueByNumber: () => removeIssueByNumber(made.bens.number, "Spam"),
      restoreIssueByNumber: () => restoreIssueByNumber(made.bens.number),
      "removeCommentById on another's": () => removeCommentById(made.bensComment.id, "Spam"),
      restoreCommentById: () => restoreCommentById(made.removed.id),
      saveLabelRow: () => saveLabelRow({ name: "billing" }),
      deleteLabelRow: () => deleteLabelRow(made.bug.id),
    },
  };
}

test("authorize", () => {
  test("with no authorize hook every page, rpc function and JSON route refuses and nothing is written", () => {
    configure({}, { currentUserId: () => ADA });

    const made = rows();
    const before = counts();

    for (const calls of Object.values(guarded(made))) {
      for (const [name, call] of Object.entries(calls)) {
        const err = throws(call);

        assert(err instanceof ForbiddenError, `${name} refuses with no hook`);
        assert(String(err.message).includes("pass an authorize function"), `${name} says what to pass`);
      }
    }

    equal(counts(), before);
  });

  for (const action of ACTIONS) {
    test(`a hook that refuses ${CommunityIssuesAction[action]} refuses exactly the functions of ${CommunityIssuesAction[action]}`, () => {
      allowOnly(ACTIONS.filter((one) => one !== action));

      const made = rows();
      const before = counts();
      const all = guarded(made);

      for (const [name, call] of Object.entries(all[action])) {
        const err = throws(call);

        assert(err instanceof ForbiddenError, `${name} is refused`);
        equal(err.message, `refused ${CommunityIssuesAction[action]}`);
      }

      equal(counts(), before);

      // One function of each other action goes through.
      if (action !== CommunityIssuesAction.Read) {
        equal(issuesLoad(request(), RESPONSE).rows.length, 2);
      }

      if (action !== CommunityIssuesAction.Create) {
        equal(createIssue({ title: "Allowed", body: "" }).created, true);
      }

      if (action !== CommunityIssuesAction.Comment && action !== CommunityIssuesAction.Read) {
        equal(postComment(made.bens.number, "Allowed.").commentCount, 2);
      }

      if (action !== CommunityIssuesAction.Triage) {
        equal(saveLabelRow({ name: "allowed" }).length, 2);
      }
    });
  }

  test("an async authorize hook that rejects refuses every function before anything is read or written", () => {
    const asked: CommunityIssuesAction[] = [];

    setUp(ADA, {
      authorize: async (action) => {
        asked.push(action);

        await new Promise((done) => setTimeout(done, 5));

        throw new ForbiddenError("the roles say no");
      },
    });

    const made = rows();
    const before = counts();
    let called = 0;

    for (const calls of Object.values(guarded(made))) {
      for (const [name, call] of Object.entries(calls)) {
        const err = throws(call);

        assert(err instanceof ForbiddenError, `${name} waits for the hook and is refused`);
        equal(err.message, "the roles say no");
        called++;
      }
    }

    equal(asked.length, called);
    equal(counts(), before);
  });

  test("a hook that returns nothing, or any value but true, is refused and nothing is written", () => {
    const answers: unknown[] = [undefined, null, false, 1, "yes", {}];

    setUp();

    const made = rows();
    const before = counts();

    for (const answer of answers) {
      setUp(ADA, { authorize: (() => answer) as unknown as () => boolean });

      for (const calls of Object.values(guarded(made))) {
        for (const [name, call] of Object.entries(calls)) {
          const err = throws(call);

          assert(err instanceof ForbiddenError, `${name} is refused when the hook returns ${String(answer)}`);
        }
      }

      equal(counts(), before);
    }
  });

  test("an async hook that returns false is refused and nothing is written", () => {
    setUp(ADA, {
      authorize: async () => {
        await new Promise((done) => setTimeout(done, 5));

        return false;
      },
    });

    const made = rows();
    const before = counts();

    for (const calls of Object.values(guarded(made))) {
      for (const [name, call] of Object.entries(calls)) {
        assert(throws(call) instanceof ForbiddenError, `${name} waits for the hook and is refused`);
      }
    }

    equal(counts(), before);
  });

  test("a hook that returns true for Read alone lets a visitor read and shows no control", () => {
    setUp(null, { authorize: (action) => action === CommunityIssuesAction.Read });

    const made = rows();
    const data = issueLoad(request({ number: String(made.own.number) }), RESPONSE);

    equal(issuesLoad(request(), RESPONSE).canCreate, false);
    equal([data.view.canComment, data.view.canTriage, data.view.canEdit, data.view.canClose], [false, false, false, false]);
    assert(throws(() => postComment(made.own.number, "Hello.")) instanceof ForbiddenError);
  });

  test("an AuthError the hook throws passes through a page's load, and is a no where the package only asks", () => {
    setUp(null, {
      authorize: (action) => {
        if (action === CommunityIssuesAction.Read) {
          return true;
        }

        throw new AuthError("Sign in first.");
      },
    });

    const made = rows();
    const err = throws(() => newIssueLoad(request(), RESPONSE));

    assert(err instanceof AuthError, "the page's load throws the hook's error");
    equal(err.message, "Sign in first.");
    equal(issueLoad(request({ number: String(made.own.number) }), RESPONSE).view.canComment, false);
  });

  test("an async authorize hook that returns true lets the functions through", () => {
    setUp(SAM, {
      authorize: async () => {
        await new Promise((done) => setTimeout(done, 1));

        return true;
      },
      currentUserId: async () => SAM,
      user: async (id) => PEOPLE[id] ?? null,
      assignees: async () => [{ id: SAM, name: "Sam Reyes" }],
    });

    const made = rows();

    equal(issuesLoad(request(), RESPONSE).rows.length, 2);
    equal(issuesLoad(request(), RESPONSE).rows[0].submitterName, "Ben Ortiz");
    equal(issueLoad(request({ number: String(made.own.number) }), RESPONSE).assignees.length, 1);
    equal(changeStatus(made.own.number, IssueStatus.InProgress).statusName, "In progress");
    equal(postComment(made.own.number, "On it.").timeline.pop()?.person.name, "Sam Reyes");
  });

  test("the hook is told who is acting, on which issue, how the action arrived and the request of a JSON route", () => {
    const told: Array<[CommunityIssuesAction, IssuesRequest]> = [];

    setUp(ADA, {
      authorize: (action, about) => {
        told.push([action, about]);

        return true;
      },
    });

    const made = rows();
    const req = request({ number: String(made.own.number) }, {}, { body: "From the API." });

    told.length = 0;
    issuesLoad(request(), RESPONSE);

    equal(told[0], [CommunityIssuesAction.Read, { source: IssueSource.Web, probe: false, userId: ADA }]);

    told.length = 0;
    issueLoad(request({ number: String(made.own.number) }), RESPONSE);

    equal(told[0], [CommunityIssuesAction.Read, { source: IssueSource.Web, probe: false, issueNumber: made.own.number, userId: ADA }]);

    told.length = 0;
    postComment(made.own.number, "Hello.");

    equal(told[0], [CommunityIssuesAction.Comment, { source: IssueSource.Web, probe: false, issueNumber: made.own.number, userId: ADA }]);

    told.length = 0;
    commentRoute(req, response());

    equal(told[0][0], CommunityIssuesAction.Comment);
    equal(told[0][1].source, IssueSource.Api);
    equal(told[0][1].issueNumber, made.own.number);
    equal(told[0][1].userId, ADA);
    equal(told.map(([, about]) => about.probe), [false, true]);
    equal(told[1][0], CommunityIssuesAction.Triage);
    assert(told[0][1].request === req, "the hook is given the request");
  });

  test("a hook can refuse by rate: the fourth comment of a user is refused and not stored", () => {
    const posted = new Map<string, number>();

    setUp(ADA, {
      authorize: (action, about) => {
        // A probe only asks whether to show a button, so it is not counted.
        if (action !== CommunityIssuesAction.Comment || about.userId === null || about.probe) {
          return true;
        }

        const count = (posted.get(about.userId) ?? 0) + 1;

        if (count > 3) {
          throw new ForbiddenError("Slow down.");
        }

        posted.set(about.userId, count);

        return true;
      },
    });

    const filed = issue();

    postComment(filed.number, "One.");
    postComment(filed.number, "Two.");
    postComment(filed.number, "Three.");

    const err = throws(() => postComment(filed.number, "Four."));

    assert(err instanceof ForbiddenError, "the fourth is refused");

    const stored = db.query<{ n: number }>`
      select count(*)::int as n
      from communityIssues.comments
    `.firstOrThrow();

    equal(stored.n, 3);
  });

  test("the submitter may close and reopen their own issue but not move it while staff work on it", () => {
    setUp(ADA);

    const made = rows();

    equal(changeStatus(made.own.number, IssueStatus.Closed).statusName, "Closed");
    equal(changeStatus(made.own.number, IssueStatus.Open).statusName, "Open");
    assert(throws(() => changeStatus(made.own.number, IssueStatus.Resolved)) instanceof ForbiddenError);
    assert(throws(() => changeStatus(made.bens.number, IssueStatus.Closed)) instanceof ForbiddenError);

    setUp(SAM);
    changeStatus(made.own.number, IssueStatus.InProgress);
    setUp(ADA);

    assert(throws(() => changeStatus(made.own.number, IssueStatus.Open)) instanceof ForbiddenError);
    equal(changeStatus(made.own.number, IssueStatus.Closed).statusName, "Closed");
  });

  test("createIssue files the form as the current user, or as the name and email a visitor typed", () => {
    setUp(ADA);

    const mine = createIssue({ title: "Mine", body: "Details.", name: "Ignored", email: "ignored@example.com" });
    const data = issueLoad(request({ number: String(mine.number) }), RESPONSE);

    equal([mine.created, mine.url], [true, `/support/${mine.number}`]);
    equal(data.view.submitter.name, "Ada Park");

    setUp(null);

    const visitor = createIssue({ title: "From a visitor", body: "", name: "Lee Wong", email: "lee@example.com" });

    equal(issueLoad(request({ number: String(visitor.number) }), RESPONSE).view.submitter.name, "Lee Wong");
    assert(throws(() => createIssue({ title: "No email", body: "" })).message.includes("email"), "a visitor needs an email");
  });
});
