import { Request, Response } from "@elements/app";
import { authorize, issuesOptions, viewerOf } from "../../configure";
import { issueIdForKey } from "../../issues";
import { listLabels } from "../../labels";
import { Assignee, CommunityIssuesAction } from "../../models";
import { IssueView, LabelView, assigneesFor, issueView } from "../../view";

/**
 * What the page of one issue shows. title is the page's title, for the
 * app's <title>. path is the issues path from the app's config, and the
 * links in the page start with it.
 */
export interface IssueData {
  title: string;
  path: string;

  /** Where a signed-out visitor signs in, or "" when the app set none. */
  signInPath: string;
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
 * Loads the page of the issue whose number is `req.params.number`. An app
 * routes it at `<path>/:number`. It throws a NotFoundError when no issue
 * has the number, and when the issue is private or removed and the viewer
 * is neither its submitter nor staff. A viewer whose address has the
 * issue's tracking key in `req.query.key` reads the issue as its submitter
 * does. It has a route's signature, so an app's route passes its own req
 * and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): IssueData {
  const number = Number(req.params?.number);
  const read = authorize(CommunityIssuesAction.Read, Number.isInteger(number) ? { issueNumber: number } : {});
  const keyIssueId = issueIdForKey(req.params?.number, req.query?.key);
  const about = keyIssueId === undefined ? read : { ...read, keyIssueId };
  const viewer = viewerOf(about);
  const options = issuesOptions();
  const view = issueView(req.params?.number, about);

  return {
    title: `${view.title} · Issue #${view.number}`,
    path: options.path,
    signInPath: options.signInPath,
    signedIn: viewer.userId !== null,
    key: keyIssueId === undefined ? "" : String(req.query.key),
    view,
    labels: viewer.staff
      ? listLabels().map((label) => ({ id: label.id, name: label.name, color: label.color }))
      : [],
    assignees: assigneesFor(viewer),
  };
}
