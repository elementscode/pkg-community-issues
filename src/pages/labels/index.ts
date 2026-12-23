import { Request, Response } from "@elements/app";
import { authorize, issuesOptions } from "../../configure";
import { listLabels } from "../../labels";
import { CommunityIssuesAction, LabelWithCount } from "../../models";

/**
 * What the labels page shows. title is the page's title, for the app's
 * <title>. path is the issues path from the app's config.
 */
export interface LabelsData {
  title: string;
  path: string;

  /** Every label in name order, with the number of issues that have it. */
  labels: LabelWithCount[];
}

/**
 * Loads the labels page, where staff add, change and delete labels. An app
 * routes it at `<path>/labels`. It needs the Triage action. It has a
 * route's signature, so an app's route passes its own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): LabelsData {
  authorize(CommunityIssuesAction.Triage);

  return {
    title: "Labels",
    path: issuesOptions().path,
    labels: listLabels(),
  };
}
