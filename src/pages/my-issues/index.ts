import { Request, Response } from "@elements/app";
import { allowed, authorize, issuesOptions } from "../../configure";
import { listIssues } from "../../issues";
import { CommunityIssuesAction } from "../../models";
import { IssueRowView, issueRows } from "../../view";

/**
 * What the My issues page shows. title is the page's title, for the app's
 * <title>. path is the issues path from the app's config.
 */
export interface MyIssuesData {
  title: string;
  path: string;

  /** Where a signed-out visitor signs in, or "" when the app set none. */
  signInPath: string;
  signedIn: boolean;

  /** The issues the current user submitted that are not resolved or closed, the last updated first. */
  open: IssueRowView[];

  /** The ones that are resolved or closed. */
  closed: IssueRowView[];
  canCreate: boolean;
}

/**
 * Loads the My issues page: every issue the current user submitted, public
 * and private, with its status and when it last changed. An app routes it
 * at `<path>/mine`. With nobody signed in both lists are empty and the page
 * asks the visitor to sign in. It has a route's signature, so an app's
 * route passes its own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): MyIssuesData {
  const about = authorize(CommunityIssuesAction.Read);
  const options = issuesOptions();
  const viewer = { userId: about.userId, staff: false };

  const mine = (open: boolean): IssueRowView[] => {
    if (about.userId === null) {
      return [];
    }

    return issueRows(listIssues({ submitterUserId: about.userId, open, limit: 200 }, viewer));
  };

  return {
    title: "My issues",
    path: options.path,
    signInPath: options.signInPath,
    signedIn: about.userId !== null,
    open: mine(true),
    closed: mine(false),
    canCreate: allowed(CommunityIssuesAction.Create, about),
  };
}
