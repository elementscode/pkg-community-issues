import { Request, Response } from "@elements/app";
import { authorize, issuesOptions } from "../../configure";
import { IssueVisibility, CommunityIssuesAction } from "../../models";

/** The links of the new issue page. The app's page passes them to `<NewIssue>`. */
export interface NewIssueLinks {
  /** The issues page, for the link back and for Cancel. */
  issues: string;

  /**
   * The page of the issue with a number, with no query. The browser opens
   * it once the issue is submitted, with `?key=<key>` after it for an
   * issue that has a tracking key.
   */
  issue: (number: number) => string;
}

/**
 * What the new issue page shows. title is the page's title, for the app's
 * <title>.
 */
export interface NewIssueData {
  title: string;

  /** Whether someone is signed in. With nobody signed in the form asks for a name and an email address. */
  signedIn: boolean;

  /** The visibility the form starts with: the defaultVisibility option. */
  visibility: IssueVisibility;
}

/**
 * Loads the new issue page. The app's
 * authorize hook decides whether a visitor who is not signed in may submit:
 * it is given the Create action with a null userId. It has a route's
 * signature, so an app's route passes its own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): NewIssueData {
  const about = authorize(CommunityIssuesAction.Create);
  const options = issuesOptions();

  return {
    title: "New issue",
    signedIn: about.userId !== null,
    visibility: options.defaultVisibility,
  };
}
