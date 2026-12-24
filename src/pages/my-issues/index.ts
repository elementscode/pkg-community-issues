import { Request, Response } from "@elements/app";
import { allowed, authorize, issuesOptions } from "../../configure";
import { countIssues, listIssues } from "../../issues";
import { CommunityIssuesAction, Viewer } from "../../models";
import { IssueRowView, issueRows } from "../../view";

/** One of the two lists of the My issues page: a page of its rows and how many it has in all. */
export interface MyIssuesList {
  rows: IssueRowView[];

  /** How many issues the list has on every page together. */
  total: number;
  page: number;
  pageCount: number;
}

/** The links of the My issues page. The app's page passes them to `<MyIssues>`. */
export interface MyIssuesLinks {
  /** The issues page, for the link back. */
  issues: string;

  /** The page of the issue with a number. Each row's title links to it. */
  issue: (number: number) => string;

  /** The new issue page. A person who may submit is shown the link. */
  newIssue: string;

  /**
   * The page where a visitor signs in. A signed-out visitor is shown the
   * link. null when the app has no sign-in page, and the page then shows
   * "Sign in" as text.
   */
  signIn: string | null;
}

/**
 * What the My issues page shows. title is the page's title, for the app's
 * <title>.
 */
export interface MyIssuesData {
  title: string;
  signedIn: boolean;

  /** The issues the current user submitted that are not resolved or closed, the last updated first. */
  open: MyIssuesList;

  /** The ones that are resolved or closed. */
  closed: MyIssuesList;
  canCreate: boolean;
}

/* One page of a person's own issues, open or not, with the page number
   held between 1 and the last page. */
function pageOf(userId: string, open: boolean, total: number, asked: unknown): MyIssuesList {
  const pageSize = issuesOptions().pageSize;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, Math.floor(Number(asked) || 1)), pageCount);
  const viewer: Viewer = { userId, staff: false };

  const issues = listIssues({
    submitterUserId: userId,
    open,
    limit: pageSize,
    offset: (page - 1) * pageSize,
  }, viewer);

  return { rows: issueRows(issues), total, page, pageCount };
}

/**
 * Loads the My issues page: the issues the current user submitted, public
 * and private, with the status of each and when it last changed. The open
 * list shows the page the address's `page` names, and the resolved and
 * closed list the page its `closedPage` names. With nobody signed in both lists are empty and the page
 * asks the visitor to sign in. It has a route's signature, so an app's
 * route passes its own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): MyIssuesData {
  const about = authorize(CommunityIssuesAction.Read);
  const query = req.query ?? {};

  let open: MyIssuesList = { rows: [], total: 0, page: 1, pageCount: 1 };
  let closed: MyIssuesList = { rows: [], total: 0, page: 1, pageCount: 1 };

  if (about.userId !== null) {
    const counts = countIssues({ submitterUserId: about.userId }, { userId: about.userId, staff: false });

    open = pageOf(about.userId, true, counts.open, query.page);
    closed = pageOf(about.userId, false, counts.closed, query.closedPage);
  }

  return {
    title: "My Issues",
    signedIn: about.userId !== null,
    open,
    closed,
    canCreate: allowed(CommunityIssuesAction.Create, about),
  };
}
