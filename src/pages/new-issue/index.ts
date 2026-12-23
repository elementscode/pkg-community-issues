import { Request, Response } from "@elements/app";
import { authorize, issuesOptions } from "../../configure";
import { IssueVisibility, CommunityIssuesAction } from "../../models";

/**
 * What the new issue page shows. title is the page's title, for the app's
 * <title>. path is the issues path from the app's config.
 */
export interface NewIssueData {
  title: string;
  path: string;

  /** Whether someone is signed in. With nobody signed in the form asks for a name and an email address. */
  signedIn: boolean;

  /** The visibility the form starts with: the defaultVisibility option. */
  visibility: IssueVisibility;
}

/**
 * Loads the new issue page. An app routes it at `<path>/new`. The app's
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
    path: options.path,
    signedIn: about.userId !== null,
    visibility: options.defaultVisibility,
  };
}
