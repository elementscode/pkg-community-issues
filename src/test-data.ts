import { ForbiddenError, Request, Response } from "@elements/app";
import { IssuesHooks, IssuesOptions, configure } from "./configure";
import { openIssue } from "./issues";
import { saveLabel } from "./labels";
import { Issue, IssueVisibility, CommunityIssuesAction, Label, LabelColor, NewIssue, Person, Viewer } from "./models";
import type { IssueLinks } from "./pages/issue";
import type { IssuesLinks } from "./pages/issues";
import type { LabelsLinks } from "./pages/labels";
import type { MyIssuesLinks } from "./pages/my-issues";
import type { NewIssueLinks } from "./pages/new-issue";

/* Invented people for the tests. The ids are fixed so a test can name
   them. Ada and Ben are customers, and Sam is staff. */
export const ADA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

export const BEN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

export const SAM = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

export const NO_ID = "00000000-0000-4000-8000-000000000000";

export const PEOPLE: Record<string, Person> = {
  [ADA]: { name: "Ada Park" },
  [BEN]: { name: "Ben Ortiz", avatarUrl: "/avatars/ben.png" },
  [SAM]: { name: "Sam Reyes", badge: "Staff" },
};

export const ADA_VIEWER: Viewer = { userId: ADA, staff: false };

export const BEN_VIEWER: Viewer = { userId: BEN, staff: false };

export const STAFF: Viewer = { userId: SAM, staff: true };

export const NOBODY: Viewer = { userId: null, staff: false };

/* The links a test passes to each page. No address here is one the package
   could have written itself, so a test that finds any other address in a
   page has found a link the package built. */
export const ISSUES_LINKS: IssuesLinks = {
  issue: (number: number) => `/desk/i-${number}`,
  newIssue: "/desk/file",
  myIssues: "/desk/own",
  labels: "/desk/tags",
  signIn: "/desk/enter",
};

export const ISSUE_LINKS: IssueLinks = {
  issues: "/desk/all",
  labels: "/desk/tags",
  signIn: "/enter",
};

export const MY_ISSUES_LINKS: MyIssuesLinks = {
  issues: "/desk/all",
  issue: (number: number) => `/desk/i-${number}`,
  newIssue: "/desk/file",
  signIn: "/enter",
};

export const NEW_ISSUE_LINKS: NewIssueLinks = {
  issues: "/desk/all",
  issue: (number: number) => `/desk/i-${number}`,
};

export const LABELS_LINKS: LabelsLinks = {
  issues: "/desk/all",
};

/** A response that keeps the status a handler set. */
export interface FakeResponse {
  statusCode: number;
  status(code: number): FakeResponse;
}

export function response(): Response & FakeResponse {
  const res: FakeResponse = {
    statusCode: 200,
    status(code: number) {
      res.statusCode = code;

      return res;
    },
  };

  return res as unknown as Response & FakeResponse;
}

/* A response nothing reads. */
export const RESPONSE = response();

/** A request with route params, a query and a JSON body, as a load function or a JSON route reads it. */
export function request(
  params: Record<string, string> = {},
  query: Record<string, string> = {},
  body: unknown = undefined,
): Request {
  return { params, query, headers: {}, body: () => body, bodyAsync: async () => body } as unknown as Request;
}

/**
 * Configures the package as an app would, with `userId` signed in. Sam is
 * allowed every action, and everyone else every action but Triage. `fns`
 * replaces hooks.
 */
export function setUp(userId: string | null = ADA, fns: IssuesHooks = {}, opts: IssuesOptions = {}): void {
  configure(opts, {
    authorize: (action) => {
      if (action === CommunityIssuesAction.Triage && userId !== SAM) {
        throw new ForbiddenError("refused Triage");
      }

      return true;
    },
    currentUserId: () => userId,
    user: (id) => PEOPLE[id] ?? null,
    assignees: () => [{ id: SAM, name: "Sam Reyes" }],
    ...fns,
  });
}

/** Configures the package with a hook that allows only the actions named. */
export function allowOnly(actions: CommunityIssuesAction[], userId: string | null = ADA, fns: IssuesHooks = {}): void {
  setUp(userId, {
    authorize: (action) => {
      if (!actions.includes(action)) {
        throw new ForbiddenError(`refused ${CommunityIssuesAction[action]}`);
      }

      return true;
    },
    ...fns,
  });
}

/** A public issue Ada submitted. */
export function issue(title: string = "Export to CSV drops the last row", input: Partial<NewIssue> = {}): Issue {
  return openIssue({
    title,
    body: "The file has 99 rows and the table has 100.",
    submitterUserId: ADA,
    visibility: IssueVisibility.Public,
    ...input,
  });
}

/** A private issue Ada submitted. */
export function privateIssue(title: string = "Refund for order 1042"): Issue {
  return issue(title, { visibility: IssueVisibility.Private, body: "My card ends in 4242." });
}

/** A label. */
export function label(name: string = "bug", color: LabelColor = LabelColor.Danger): Label {
  return saveLabel({ name, color });
}
