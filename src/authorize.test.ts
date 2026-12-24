import { AuthError, ForbiddenError, NotFoundError, test, assert, equal, throws, db } from "@elements/app";
import { comment as commentRoute, status as statusRoute, submit as submitRoute } from "./api";
import { commentOn, listComments, removeComment } from "./comments";
import { IssuesHooks, IssuesRequest, configure } from "./configure";
import { trackingKey } from "./key";
import { IssueSource, IssueStatus, CommunityIssuesAction, IssueVisibility } from "./models";
import issueLoad from "./pages/issue";
import issuesLoad from "./pages/issues";
import labelsLoad from "./pages/labels";
import myIssuesLoad from "./pages/my-issues";
import newIssueLoad from "./pages/new-issue";
import * as rpc from "./rpc";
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
import { ADA, ADA_VIEWER, BEN, BEN_VIEWER, NO_ID, PEOPLE, RESPONSE, SAM, STAFF, allowOnly, issue, label, request, response, setUp } from "./test-data";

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

    // Ada is signed in, so no function here asks for it. The tests of the
    // JSON routes cover a caller with no user.
    [CommunityIssuesAction.SubmitForOthers]: {},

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

    // A function that was given a number or an id asks again with no row,
    // to answer as it does for a number no issue has.
    assert(asked.length >= called, "every function asked the hook");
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
    assert(throws(() => postComment(made.own.number, "Hello.")) instanceof AuthError);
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

    const own = {
      number: made.own.number,
      submitterUserId: ADA,
      source: IssueSource.Web,
      visibility: IssueVisibility.Public,
    };

    const bens = { ...own, number: made.bens.number, submitterUserId: BEN };

    told.length = 0;
    issuesLoad(request(), RESPONSE);

    equal(told[0], [CommunityIssuesAction.Read, { source: IssueSource.Web, probe: false, userId: ADA }]);

    told.length = 0;
    issueLoad(request({ number: String(made.own.number) }), RESPONSE);

    equal(told[0], [
      CommunityIssuesAction.Read,
      { source: IssueSource.Web, probe: false, issueNumber: own.number, issue: own, userId: ADA },
    ]);

    told.length = 0;
    postComment(made.bens.number, "Hello.");

    // Read is asked first, because the answer is the issue page's view.
    equal(told.slice(0, 2).map(([action]) => action), [CommunityIssuesAction.Read, CommunityIssuesAction.Comment]);
    equal(told[1], [
      CommunityIssuesAction.Comment,
      { source: IssueSource.Web, probe: false, issueNumber: bens.number, issue: bens, userId: ADA },
    ]);

    told.length = 0;
    commentRoute(req, response());

    equal(told[0][0], CommunityIssuesAction.Comment);
    equal(told[0][1].source, IssueSource.Api);
    equal(told[0][1].issueNumber, made.own.number);
    equal(told[0][1].issue, own);
    equal(told[0][1].userId, ADA);
    equal(told.map(([, about]) => about.probe), [false, true]);
    equal(told[1][0], CommunityIssuesAction.Triage);
    assert(told[0][1].request === req, "the hook is given the request");
  });

  test("the hook is told the stored issue and the stored comment of every rpc function, and of no issue for a number none has", () => {
    const told: Array<[CommunityIssuesAction, IssuesRequest]> = [];

    setUp(SAM, {
      authorize: (action, about) => {
        if (!about.probe) {
          told.push([action, about]);
        }

        return true;
      },
    });

    const made = rows();

    const bens = {
      number: made.bens.number,
      submitterUserId: BEN,
      source: IssueSource.Web,
      visibility: IssueVisibility.Public,
    };

    const params = { number: String(bens.number) };

    /* Checks what the hook was told by the call before, and forgets it. */
    const toldOf = (name: string, comment?: { id: string; authorUserId: string }) => {
      assert(told.length > 0, `${name} asks the hook`);

      for (const [, about] of told) {
        equal([about.issueNumber, about.issue, about.comment], [bens.number, bens, comment], name);
      }

      told.length = 0;
    };

    told.length = 0;

    issueLoad(request(params), RESPONSE);
    toldOf("issue load");

    statusRoute(request(params), response());
    toldOf("GET /issues/:number");

    commentRoute(request(params, {}, { body: "From the API." }), response());
    toldOf("POST /issues/:number/comments");

    postComment(bens.number, "Hello.");
    toldOf("postComment");

    changeStatus(bens.number, IssueStatus.InProgress);
    toldOf("changeStatus");

    saveIssueLabels(bens.number, [made.bug.id]);
    toldOf("saveIssueLabels");

    assignIssue(bens.number, SAM);
    toldOf("assignIssue");

    saveIssue(bens.number, "Cannot sign in", "Edited.");
    toldOf("saveIssue");

    removeIssueByNumber(bens.number, "Spam");
    toldOf("removeIssueByNumber");

    restoreIssueByNumber(bens.number);
    toldOf("restoreIssueByNumber");

    const comment = { id: made.bensComment.id, authorUserId: BEN };
    const removed = { id: made.removed.id, authorUserId: BEN };

    saveComment(comment.id, "Edited by staff.");
    toldOf("saveComment", comment);

    removeCommentById(comment.id, "Spam");
    toldOf("removeCommentById", comment);

    restoreCommentById(removed.id);
    toldOf("restoreCommentById", removed);

    // A change of visibility is asked about what the row held before it.
    told.length = 0;
    changeVisibility(bens.number, IssueVisibility.Private);

    equal(told.map(([action, about]) => [action, about.issue]), [
      [CommunityIssuesAction.Read, bens],
      [CommunityIssuesAction.Triage, bens],
    ]);

    // A number and an id nothing has: the hook is told of no issue and no
    // comment, whatever was sent.
    told.length = 0;

    assert(throws(() => saveIssueLabels(bens.number + 1000, [])) instanceof NotFoundError);
    assert(throws(() => saveComment(NO_ID, "x")) instanceof NotFoundError);
    assert(throws(() => saveComment("not-an-id", "x")) instanceof NotFoundError);
    assert(throws(() => issueLoad(request({ number: "abc" }), RESPONSE)) instanceof NotFoundError);

    for (const [, about] of told) {
      equal([about.issueNumber, about.issue, about.comment], [undefined, undefined, undefined]);
    }

    // Read and the action for each of the two rpc calls with a number and
    // an id a row could have. Text that is not an id and text that is not
    // a number are refused before the hook is asked.
    equal(told.length, 4);
  });

  test("a hook that allows a change and not Read refuses the rpc function before it writes or answers with the issue", () => {
    const made = (() => {
      setUp(SAM);

      return rows();
    })();

    setUp(SAM, { authorize: (action) => action !== CommunityIssuesAction.Read });

    const before = counts();
    const number = made.bens.number;

    const calls: Record<string, () => unknown> = {
      postComment: () => postComment(number, "Hello."),
      saveComment: () => saveComment(made.bensComment.id, "Changed."),
      removeCommentById: () => removeCommentById(made.bensComment.id, "Spam"),
      restoreCommentById: () => restoreCommentById(made.removed.id),
      changeStatus: () => changeStatus(number, IssueStatus.InProgress),
      saveIssue: () => saveIssue(number, "Changed", "Changed."),
      saveIssueLabels: () => saveIssueLabels(number, [made.bug.id]),
      assignIssue: () => assignIssue(number, SAM),
      changeVisibility: () => changeVisibility(number, IssueVisibility.Private),
      removeIssueByNumber: () => removeIssueByNumber(number, "Spam"),
      restoreIssueByNumber: () => restoreIssueByNumber(number),
    };

    for (const [name, call] of Object.entries(calls)) {
      assert(throws(call) instanceof ForbiddenError, `${name} is refused`);
      equal(counts(), before, `${name} wrote nothing`);
    }
  });

  test("a person who is not staff is sent no assignee id and no removal reason of an issue", () => {
    setUp(SAM);

    const made = rows();

    assignIssue(made.own.number, SAM);

    equal(issueLoad(request({ number: String(made.own.number) }), RESPONSE).view.assigneeUserId, SAM);

    setUp(ADA);

    const view = issueLoad(request({ number: String(made.own.number) }), RESPONSE).view;

    equal([view.assigneeUserId, view.assignee?.name, view.removedReason], ["", "Sam Reyes", ""]);
  });

  test("a hook that allows a customer their own issues and comments refuses another customer's through every rpc function and JSON route, and no row changes", () => {
    // Ada is a customer. The hook allows her an issue she submitted and a
    // comment she wrote, from what the rows hold, and allows nobody Triage.
    setUp(ADA, {
      authorize: (action, about) => {
        if (action === CommunityIssuesAction.Triage || about.userId === null) {
          return false;
        }

        if (about.comment !== undefined) {
          return about.comment.authorUserId === about.userId;
        }

        return about.issue === undefined || about.issue.submitterUserId === about.userId;
      },
    });

    const made = rows();
    const bens = made.bens.number;
    const params = { number: String(bens) };

    const stored = () => db.query`
      select
        i.number,
        i.title,
        i.body,
        i.status,
        i.visibility,
        i.assigneeUserId,
        i.removedAt,
        i.updatedAt,
        i.lastActivityAt,
        (
          select jsonb_agg(jsonb_build_array(c.id, c.body, c.removedAt, c.updatedAt) order by c.id)
          from communityIssues.comments c
          where c.issueId = i.id
        ) as comments,
        (select count(*) from communityIssues.events e where e.issueId = i.id)::int as events,
        (select count(*) from communityIssues.issueLabels il where il.issueId = i.id)::int as labels
      from communityIssues.issues i
      where i.number = ${bens}
    `.firstOrThrow();

    const before = stored();
    const tables = counts();

    const anothers: Record<string, () => unknown> = {
      "issue load": () => issueLoad(request(params), RESPONSE),
      "GET /issues/:number": () => statusRoute(request(params), response()),
      "POST /issues/:number/comments": () => commentRoute(request(params, {}, { body: "From the API." }), response()),
      postComment: () => postComment(bens, "Me too."),
      saveComment: () => saveComment(made.bensComment.id, "Changed by Ada."),
      removeCommentById: () => removeCommentById(made.bensComment.id),
      restoreCommentById: () => restoreCommentById(made.removed.id),
      "changeStatus closes": () => changeStatus(bens, IssueStatus.Closed),
      "changeStatus to in progress": () => changeStatus(bens, IssueStatus.InProgress),
      saveIssue: () => saveIssue(bens, "Mine now", "Changed by Ada."),
      saveIssueLabels: () => saveIssueLabels(bens, [made.bug.id]),
      assignIssue: () => assignIssue(bens, ADA),
      changeVisibility: () => changeVisibility(bens, IssueVisibility.Private),
      removeIssueByNumber: () => removeIssueByNumber(bens, "Spam"),
      restoreIssueByNumber: () => restoreIssueByNumber(bens),
    };

    // The hook keeps Ben's issue from Ada, so each function answers her as
    // it does for a number no issue has and an id no comment has: not found
    // where the hook allows her the action with no row, and refused where
    // it refuses her the action whatever the row.
    const missing: Record<string, () => unknown> = {
      "issue load": () => issueLoad(request({ number: "999999" }), RESPONSE),
      "GET /issues/:number": () => statusRoute(request({ number: "999999" }), response()),
      "POST /issues/:number/comments": () => commentRoute(request({ number: "999999" }, {}, { body: "From the API." }), response()),
      postComment: () => postComment(999999, "Me too."),
      saveComment: () => saveComment(NO_ID, "Changed by Ada."),
      removeCommentById: () => removeCommentById(NO_ID),
      restoreCommentById: () => restoreCommentById(NO_ID),
      "changeStatus closes": () => changeStatus(999999, IssueStatus.Closed),
      "changeStatus to in progress": () => changeStatus(999999, IssueStatus.InProgress),
      saveIssue: () => saveIssue(999999, "Mine now", "Changed by Ada."),
      saveIssueLabels: () => saveIssueLabels(999999, [made.bug.id]),
      assignIssue: () => assignIssue(999999, ADA),
      changeVisibility: () => changeVisibility(999999, IssueVisibility.Private),
      removeIssueByNumber: () => removeIssueByNumber(999999, "Spam"),
      restoreIssueByNumber: () => restoreIssueByNumber(999999),
    };

    const notFound = [
      "issue load",
      "GET /issues/:number",
      "POST /issues/:number/comments",
      "postComment",
      "saveComment",
      "removeCommentById",
    ];

    for (const [name, call] of Object.entries(anothers)) {
      const err = throws(call);
      const none = throws(missing[name]);

      if (notFound.includes(name)) {
        assert(err instanceof NotFoundError, `${name} is not found, got ${err}`);
      } else {
        assert(err instanceof ForbiddenError, `${name} is refused`);
        equal(err.message, new ForbiddenError().message, `${name} is refused with the error and no words of its own`);
      }

      equal([err.constructor, err.message], [none.constructor, none.message], `${name} answers as for a missing row`);
      equal(stored(), before, `${name} changed nothing of Ben's issue`);
    }

    equal(counts(), tables);

    // The same functions on her own issue and her own comment.
    const own = made.own.number;
    const ownParams = { number: String(own) };

    equal(issueLoad(request(ownParams), RESPONSE).view.number, own);
    equal(statusRoute(request(ownParams), response()).number, own);
    equal(commentRoute(request(ownParams, {}, { body: "From the API." }), response()).number, own);
    equal(postComment(own, "One more thing.").commentCount, 3);
    equal(saveComment(made.ownComment.id, "More detail, edited.").timeline.map((item) => item.body).includes("More detail, edited."), true);
    equal(saveIssue(own, "Export drops a row", "Edited.").title, "Export drops a row");
    equal(changeStatus(own, IssueStatus.Closed).status, IssueStatus.Closed);
    equal(changeStatus(own, IssueStatus.Open).status, IssueStatus.Open);
    equal(removeCommentById(made.ownComment.id).commentCount, 2);
    equal(stored(), before);
  });

  test("the hook of the README's setup lets a customer comment on their own issue, a visitor by their tracking link, and staff triage", () => {
    let current: string | null = ADA;

    /* What auth.requireRoles(["staff"]) does in the README's hook: it
       throws AuthError with nobody signed in, and ForbiddenError unless the
       signed-in user is staff. Sam is. */
    const requireStaff = () => {
      if (current === null) {
        throw new AuthError();
      }

      if (current !== SAM) {
        throw new ForbiddenError();
      }
    };

    const hooks: IssuesHooks = {
      authorize: (action, about) => {
        switch (action) {
          case CommunityIssuesAction.Read:
          case CommunityIssuesAction.Create:
            return true;

          case CommunityIssuesAction.Comment:
            if (about.keyIssueId !== undefined) {
              return true;
            }

            if (about.userId !== null && about.issue?.submitterUserId === about.userId) {
              return true;
            }

            requireStaff();

            return true;

          case CommunityIssuesAction.Triage:
            requireStaff();

            return true;

          default:
            return false;
        }
      },
      currentUserId: () => current,
    };

    const keyed = { trackingSecret: "a secret only the app knows" };

    // The example's function on its own, asked what the package would not
    // ask it. A visitor's issue has no submitter id and nobody has a user
    // id, and the example does not take the two for the same person.
    const example = hooks.authorize!;

    const guestsIssue = { number: 1, submitterUserId: null, source: IssueSource.Web, visibility: IssueVisibility.Public };
    const adasIssue = { ...guestsIssue, submitterUserId: ADA };
    const told = (userId: string | null, about: Partial<IssuesRequest> = {}): IssuesRequest => {
      return { source: IssueSource.Web, probe: false, userId, ...about };
    };

    current = null;

    for (const action of [CommunityIssuesAction.Comment, CommunityIssuesAction.Triage]) {
      assert(throws(() => example(action, told(null, { issue: guestsIssue }))) instanceof AuthError, "the example refuses nobody");
      assert(throws(() => example(action, told(null))) instanceof AuthError, "the example refuses nobody with no issue");
    }

    equal(example(CommunityIssuesAction.SubmitForOthers, told(null)), false);
    equal(example(CommunityIssuesAction.Comment, told(null, { issue: guestsIssue, keyIssueId: NO_ID })), true);

    current = BEN;

    assert(throws(() => example(CommunityIssuesAction.Comment, told(BEN, { issue: adasIssue }))) instanceof ForbiddenError);
    assert(throws(() => example(CommunityIssuesAction.Comment, told(BEN, { issue: guestsIssue }))) instanceof ForbiddenError);
    assert(throws(() => example(CommunityIssuesAction.Triage, told(BEN, { issue: adasIssue }))) instanceof ForbiddenError);
    equal(example(CommunityIssuesAction.SubmitForOthers, told(BEN)), false);

    current = SAM;

    equal([CommunityIssuesAction.Comment, CommunityIssuesAction.Triage].map((action) => example(action, told(SAM, { issue: adasIssue }))), [true, true]);
    equal(example(CommunityIssuesAction.SubmitForOthers, told(SAM)), false);

    current = ADA;

    equal(example(CommunityIssuesAction.Comment, told(ADA, { issue: adasIssue })), true);

    setUp(ADA, hooks, keyed);

    const made = rows();
    const guest = issue("Order 1042", { submitterUserId: null, submitterName: "Lee Wong", submitterEmail: "lee@example.com" });
    const before = counts();

    // Ada, a customer: reads Ben's public issue and changes nothing of it.
    equal(issueLoad(request({ number: String(made.bens.number) }), RESPONSE).view.canComment, false);

    const refused: Record<string, () => unknown> = {
      postComment: () => postComment(made.bens.number, "Me too."),
      saveComment: () => saveComment(made.bensComment.id, "Changed."),
      removeCommentById: () => removeCommentById(made.bensComment.id),
      changeStatus: () => changeStatus(made.bens.number, IssueStatus.Closed),
      saveIssue: () => saveIssue(made.bens.number, "Changed", "Changed."),
      "changeStatus to in progress on her own": () => changeStatus(made.own.number, IssueStatus.InProgress),
      saveIssueLabels: () => saveIssueLabels(made.own.number, [made.bug.id]),
      saveLabelRow: () => saveLabelRow({ name: "billing" }),
      "labels load": () => labelsLoad(request(), RESPONSE),
    };

    for (const [name, call] of Object.entries(refused)) {
      assert(throws(call) instanceof ForbiddenError, `${name} is refused to a customer`);
    }

    equal(counts(), before);
    equal(postComment(made.own.number, "One more thing.").commentCount, 2);
    equal(saveIssue(made.own.number, "Export drops a row", "Edited.").title, "Export drops a row");
    equal(changeStatus(made.own.number, IssueStatus.Closed).status, IssueStatus.Closed);

    // A visitor: submits, reads, comments only with the key of their issue,
    // and files nothing through the JSON route.
    current = null;

    equal(createIssue({ title: "From a visitor", body: "", name: "Lee Wong", email: "lee@example.com" }).created, true);
    assert(throws(() => postComment(made.bens.number, "Hello.")) instanceof AuthError);
    assert(throws(() => postComment(guest.number, "Hello.", "not-the-key")) instanceof AuthError);
    assert(throws(() => saveIssueLabels(made.bens.number, [])) instanceof AuthError);
    assert(throws(() => submitRoute(request({}, {}, { title: "x", email: "lee@example.com" }), response())) instanceof ForbiddenError);
    equal(postComment(guest.number, "It is order 1042.", trackingKey(guest)).commentCount, 1);

    // Sam, staff: comments on and triages any issue.
    current = SAM;

    equal(postComment(made.bens.number, "On it.").canTriage, true);
    equal(changeStatus(made.bens.number, IssueStatus.InProgress).status, IssueStatus.InProgress);
  });

  test("with a hook that looks at the action alone, a customer changes no comment of another customer", () => {
    setUp(ADA);

    const made = rows();
    const before = listComments(made.bens.number, STAFF);

    const anothers: Record<string, () => unknown> = {
      saveComment: () => saveComment(made.bensComment.id, "Changed by Ada."),
      removeCommentById: () => removeCommentById(made.bensComment.id),
      restoreCommentById: () => restoreCommentById(made.removed.id),
    };

    for (const [name, call] of Object.entries(anothers)) {
      assert(throws(call) instanceof ForbiddenError, `${name} is refused`);
      equal(listComments(made.bens.number, STAFF), before, `${name} changed no comment`);
    }

    equal(saveComment(made.ownComment.id, "Edited.").number, made.own.number);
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

  test("with nobody signed in and a hook that answers true, everything that is not public refuses and writes nothing", () => {
    configure({}, { authorize: () => true, currentUserId: () => ADA });

    const made = rows();

    setUp(null, { authorize: () => true });

    const before = counts();
    const params = { number: String(made.bens.number) };

    // Every function a visitor is refused. An rpc function is listed under
    // its own name, so the check below finds one that was added and is in
    // neither list.
    const refused: Record<string, () => unknown> = {
      "labels load": () => labelsLoad(request(), RESPONSE),
      "POST /issues/:number/comments": () => commentRoute(request(params, {}, { body: "From the API.", email: "ben@example.com" }), response()),
      postComment: () => postComment(made.bens.number, "Me too."),
      saveComment: () => saveComment(made.bensComment.id, "Changed."),
      removeCommentById: () => removeCommentById(made.bensComment.id),
      restoreCommentById: () => restoreCommentById(made.removed.id),
      changeStatus: () => changeStatus(made.bens.number, IssueStatus.Closed),
      saveIssue: () => saveIssue(made.bens.number, "Changed", "Changed."),
      saveIssueLabels: () => saveIssueLabels(made.bens.number, [made.bug.id]),
      assignIssue: () => assignIssue(made.bens.number, SAM),
      changeVisibility: () => changeVisibility(made.bens.number, IssueVisibility.Private),
      removeIssueByNumber: () => removeIssueByNumber(made.bens.number, "Spam"),
      restoreIssueByNumber: () => restoreIssueByNumber(made.bens.number),
      saveLabelRow: () => saveLabelRow({ name: "billing" }),
      deleteLabelRow: () => deleteLabelRow(made.bug.id),
    };

    for (const [name, call] of Object.entries(refused)) {
      const err = throws(call);

      // The error of a missing sign-in, 401, so an app sends the visitor
      // to sign in. 403 is for a signed-in person who may not.
      assert(err instanceof AuthError, `${name} is refused`);
      equal([err.message, (err as AuthError).statusCode], [new AuthError().message, 401], `${name} is refused with the error and no words of its own`);
      equal(counts(), before, `${name} wrote nothing`);
    }

    // The rpc functions a visitor may call: the new issue form.
    const open = ["createIssue"];

    for (const [name, exported] of Object.entries(rpc as Record<string, unknown>)) {
      if (typeof exported === "function" && !name.endsWith("Async")) {
        assert(name in refused || open.includes(name), `${name} is an rpc function this test does not name`);
      }
    }

    // What is public still answers a visitor: reading public issues, and
    // submitting one from the form with a name and an email address.
    equal(issuesLoad(request(), RESPONSE).rows.length, 2);
    equal(issueLoad(request(params), RESPONSE).view.number, made.bens.number);
    equal(myIssuesLoad(request(), RESPONSE).open.rows, []);
    equal(newIssueLoad(request(), RESPONSE).signedIn, false);
    equal(statusRoute(request(params), response()).number, made.bens.number);
    equal(createIssue({ title: "From a visitor", body: "", name: "Lee Wong", email: "lee@example.com" }).created, true);
  });

  test("createIssue files the form as the current user, or as the name and email a visitor typed", () => {
    setUp(ADA);

    const mine = createIssue({ title: "Mine", body: "Details.", name: "Ignored", email: "ignored@example.com" });
    const data = issueLoad(request({ number: String(mine.number) }), RESPONSE);

    equal([mine.created, mine.key], [true, ""]);
    equal(data.view.submitter.name, "Ada Park");

    setUp(null);

    const visitor = createIssue({ title: "From a visitor", body: "", name: "Lee Wong", email: "lee@example.com" });

    equal(issueLoad(request({ number: String(visitor.number) }), RESPONSE).view.submitter.name, "Lee Wong");
    assert(throws(() => createIssue({ title: "No email", body: "" })).message.includes("email"), "a visitor needs an email");
  });
});
