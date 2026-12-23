import { Request, Response } from "@elements/app";
import { authorize } from "../../configure";
import { listLabels } from "../../labels";
import { CommunityIssuesAction, LabelWithCount } from "../../models";

/** The links of the labels page. The app's page passes them to `<Labels>`. */
export interface LabelsLinks {
  /**
   * The issues page, with no query. The page links back to it, and links
   * each label's count to it with `?label=<id>` after it, which the issues
   * page reads as its label filter.
   */
  issues: string;
}

/**
 * What the labels page shows. title is the page's title, for the app's
 * <title>.
 */
export interface LabelsData {
  title: string;

  /** Every label in name order, with the number of issues that have it. */
  labels: LabelWithCount[];
}

/**
 * Loads the labels page, where staff add, change and delete labels. It
 * needs the Triage action. It has a
 * route's signature, so an app's route passes its own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): LabelsData {
  authorize(CommunityIssuesAction.Triage);

  return {
    title: "Labels",
    labels: listLabels(),
  };
}
