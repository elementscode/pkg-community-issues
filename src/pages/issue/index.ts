import { Request, Response } from "@elements/app";
import { checkedNumber } from "../../checks";
import { viewerOf } from "../../configure";
import { aboutIssue, authorizeIssue } from "../../issues";
import { listLabels } from "../../labels";
import { Assignee, CommunityIssuesAction } from "../../models";
import { IssueView, LabelView, assigneesFor, issueView } from "../../view";

/** The links of the page of one issue. The app's page passes them to `<Issue>`. */
export interface IssueLinks {
  /** The issues page, for the link back. */
  issues: string;

  /**
   * The labels page. Only staff are shown the link. null when the app has
   * no labels page, and the page then draws no link to it.
   */
  labels: string | null;

  /**
   * The page where a visitor signs in. A signed-out visitor who cannot
   * comment is shown the link. null when the app has no sign-in page, and
   * the page then shows "Sign in" as text.
   */
  signIn: string | null;
}

/**
 * What the page of one issue shows. title is the page's title, for the
 * app's <title>.
 */
export interface IssueData {
  title: string;
  signedIn: boolean;

  /**
   * The issue's tracking key from the page's address, when it is the right
   * key, or "". The comment form sends it with a comment.
   */
  key: string;

  /** The issue, its status steps, its timeline and what the viewer may do. */
  view: IssueView;

  /** Every label, for staff to choose from. Empty unless the viewer is staff. */
  labels: LabelView[];

  /** The users the issue can be assigned to. Empty unless the viewer is staff. */
  assignees: Assignee[];
}

/**
 * Loads the page of the issue whose number is `req.params.number`, so an
 * app's route for it has a `:number` parameter. It throws a NotFoundError when no issue
 * has the number, and when the issue is private or removed and the viewer
 * is neither its submitter nor staff. A viewer whose address has the
 * issue's tracking key in `req.query.key` reads the issue as its submitter
 * does. It has a route's signature, so an app's route passes its own req
 * and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): IssueData {
  // A person who may not read the issue is answered as for a number no
  // issue has. The hook is told when the address has the issue's key.
  // The route's text is made a number once, before the hook is asked.
  const number = checkedNumber(req.params?.number);
  const about = authorizeIssue([CommunityIssuesAction.Read], aboutIssue(number, req.query?.key));
  const keyIssueId = about.keyIssueId;
  const viewer = viewerOf(about);
  const view = issueView(number, about);

  return {
    title: `${view.title} · Issue #${view.number}`,
    signedIn: viewer.userId !== null,
    key: keyIssueId === undefined ? "" : String(req.query.key),
    view,
    labels: viewer.staff
      ? listLabels().map((label) => ({ id: label.id, name: label.name, color: label.color }))
      : [],
    assignees: assigneesFor(viewer),
  };
}
