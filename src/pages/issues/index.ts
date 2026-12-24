import { Request, Response } from "@elements/app";
import { isId } from "../../checks";
import { allowed, authorize, issuesOptions, viewerOf } from "../../configure";
import { countIssues, listIssues } from "../../issues";
import { listLabels } from "../../labels";
import { Assignee, IssueCounts, IssueFilter, CommunityIssuesAction } from "../../models";
import { IssueRowView, LabelView, assigneesFor, issueRows } from "../../view";

/** The filters of the issues page, as its address holds them. Empty is no filter. */
export interface IssuesFilter {
  /** "open" or "closed". */
  state: string;

  /** A label's id. */
  label: string;

  /** A user's id, or "me". */
  assignee: string;

  /** A user's id, or "me". */
  author: string;

  /** Words to find in titles and bodies. */
  q: string;
}

/** The links of the issues page. The app's page passes them to `<Issues>`. */
export interface IssuesLinks {
  /** The page of the issue with a number. Each row's title links to it. */
  issue: (number: number) => string;

  /** The new issue page. A person who may submit is shown the link. */
  newIssue: string;

  /**
   * The My issues page. A signed-in person is shown the link. null when
   * the app has no My issues page, and the page then draws no link to it.
   */
  myIssues: string | null;

  /**
   * The labels page. Only staff are shown the link. null when the app has
   * no labels page, and the page then draws no link to it.
   */
  labels: string | null;

  /**
   * The app's sign-in page. A visitor who is not signed in and may not
   * submit is shown a button to it. null when the app has no sign-in page,
   * and the page then draws no button.
   */
  signIn: string | null;
}

/**
 * What the issues page shows. title is the page's title, for the app's
 * <title>.
 */
export interface IssuesData {
  title: string;
  filter: IssuesFilter;

  /** How many issues pass the filters, open and closed, for the two tabs. */
  counts: IssueCounts;
  rows: IssueRowView[];
  labels: LabelView[];

  /** The users an issue can be assigned to. Empty unless the viewer is staff. */
  assignees: Assignee[];
  page: number;
  pageCount: number;
  signedIn: boolean;
  canCreate: boolean;
  canTriage: boolean;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/* A user filter from the address: "me" is the current user, and anything
   that is not an id is no filter. Nobody signed in has no "me", so the
   filter matches no user. */
function userFilter(value: string, userId: string | null): string | undefined {
  if (value === "me") {
    return userId ?? "00000000-0000-4000-8000-000000000000";
  }

  return isId(value) ? value : undefined;
}

/**
 * Loads the issues page: the issues the viewer can read, the last active
 * first, filtered by the address's `state`, `label`, `assignee`, `author`
 * and `q`, a page of them at `page`. It has a
 * route's signature, so an app's route passes its own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): IssuesData {
  const about = authorize(CommunityIssuesAction.Read);
  const viewer = viewerOf(about);
  const options = issuesOptions();
  const query = req.query ?? {};

  const asked: IssuesFilter = {
    state: text(query.state) === "closed" ? "closed" : "open",
    label: isId(text(query.label)) ? text(query.label) : "",
    assignee: text(query.assignee),
    author: text(query.author),
    q: text(query.q),
  };

  const filter: IssueFilter = {
    labelId: asked.label === "" ? undefined : asked.label,
    assigneeUserId: userFilter(asked.assignee, viewer.userId),
    submitterUserId: userFilter(asked.author, viewer.userId),
    text: asked.q,
  };

  if (filter.assigneeUserId === undefined) {
    asked.assignee = "";
  }

  if (filter.submitterUserId === undefined) {
    asked.author = "";
  }

  const counts = countIssues(filter, viewer);
  const total = asked.state === "open" ? counts.open : counts.closed;
  const pageCount = Math.max(1, Math.ceil(total / options.pageSize));
  const page = Math.min(Math.max(1, Math.floor(Number(text(query.page)) || 1)), pageCount);

  const issues = listIssues({
    ...filter,
    open: asked.state === "open",
    limit: options.pageSize,
    offset: (page - 1) * options.pageSize,
  }, viewer);

  return {
    title: "Issues",
    filter: asked,
    counts,
    rows: issueRows(issues),
    labels: listLabels().map((label) => ({ id: label.id, name: label.name, color: label.color })),
    assignees: assigneesFor(viewer),
    page,
    pageCount,
    signedIn: viewer.userId !== null,
    canCreate: allowed(CommunityIssuesAction.Create, about),
    canTriage: viewer.staff,
  };
}
