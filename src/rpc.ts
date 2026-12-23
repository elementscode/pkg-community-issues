import { NotFoundError } from "@elements/app";
import { editComment, commentOn, issueOfComment, removeComment, restoreComment } from "./comments";
import { IssuesRequest, authorize, viewerOf } from "./configure";
import {
  assign,
  editIssue,
  findIssue,
  removeIssue,
  restoreIssue,
  setLabels,
  setStatus,
  setVisibility,
  submitIssue,
} from "./issues";
import { deleteLabel, listLabels, saveLabel } from "./labels";
import {
  CloseReason,
  IssueSource,
  IssueStatus,
  IssueVisibility,
  IssuesAction,
  LabelWithCount,
  NewLabel,
  SubmittedIssue,
  Viewer,
  isOpen,
} from "./models";
import { IssueView, issueView } from "./view";

/* The functions the pages call from the browser. Each one calls the app's
   authorize hook first with the action it performs, then acts as the
   current user. The functions that change one issue return the issue page's
   view again, so the page shows what was stored. */

/** What the new issue form sends. */
export interface IssueForm {
  title: string;
  body: string;
  visibility?: IssueVisibility;

  /** Asked for only when nobody is signed in. */
  name?: string;
  email?: string;
}

/* The action for a change that the submitter of an issue may make to their
   own issue and staff may make to any: Comment for the submitter, Triage
   for anyone else. The issue is read as staff only to compare its
   submitter and its status, and nothing of it is returned. */
function ownOrTriage(number: number | string, userId: string | null, reopening: boolean = false): IssuesAction {
  try {
    const issue = findIssue(number, { userId: null, staff: true });
    const own = userId !== null && userId === issue.submitterUserId;

    // A submitter opens their issue again only once it is resolved or
    // closed. Moving an issue staff are working on back to open is triage.
    if (own && !(reopening && isOpen(issue.status))) {
      return IssuesAction.Comment;
    }
  } catch (err) {
    if (!(err instanceof NotFoundError)) {
      throw err;
    }
  }

  return IssuesAction.Triage;
}

/* Authorizes an action on one issue and returns what the hook was told and
   the viewer. */
function allow(action: IssuesAction, issueNumber?: number): { about: IssuesRequest; viewer: Viewer } {
  const about = authorize(action, issueNumber === undefined ? {} : { issueNumber });

  return { about, viewer: viewerOf(about) };
}

/**
 * Submits the new issue form as the current user, or with nobody signed in
 * as the name and email address typed.
 *
 * @rpc
 */
export function createIssue(form: IssueForm): SubmittedIssue {
  const about = authorize(IssuesAction.Create);

  return submitIssue({
    title: form.title,
    body: form.body,
    visibility: form.visibility,
    source: IssueSource.Web,
    submitterUserId: about.userId,
    submitterName: about.userId === null ? form.name : null,
    submitterEmail: about.userId === null ? form.email : null,
  });
}

/**
 * Adds the current user's comment to an issue.
 *
 * @rpc
 */
export function postComment(number: number, body: string): IssueView {
  const { about, viewer } = allow(IssuesAction.Comment, number);

  commentOn(number, body, viewer);

  return issueView(number, about);
}

/**
 * Changes the text of a comment. A person changes their own comments, and
 * staff any comment.
 *
 * @rpc
 */
export function saveComment(commentId: string, body: string): IssueView {
  const { about, viewer } = allow(IssuesAction.Comment);
  const edited = editComment(commentId, body, viewer);

  return issueView(issueOfComment(edited.id, viewer).issue.number, about);
}

/**
 * Removes a comment. A person removes their own comments with the Comment
 * action, and staff remove any comment with Triage and may give a reason.
 *
 * @rpc
 */
export function removeCommentById(commentId: string, reason: string = ""): IssueView {
  const { about, viewer } = allow(IssuesAction.Comment);
  const { comment, issue } = issueOfComment(commentId, viewer);

  if (viewer.userId === null || viewer.userId !== comment.authorUserId) {
    authorize(IssuesAction.Triage, { issueNumber: issue.number });
  }

  removeComment(commentId, reason, viewer);

  return issueView(issue.number, about);
}

/**
 * Puts a removed comment back.
 *
 * @rpc
 */
export function restoreCommentById(commentId: string): IssueView {
  const { about, viewer } = allow(IssuesAction.Triage);
  const restored = restoreComment(commentId, viewer);

  return issueView(issueOfComment(restored.id, viewer).issue.number, about);
}

/**
 * Moves an issue to a status. Staff set any status. The submitter of an
 * issue may close it and open it again.
 *
 * @rpc
 */
export function changeStatus(number: number, status: IssueStatus, closeReason: CloseReason | null = null): IssueView {
  const first = authorize(IssuesAction.Read, { issueNumber: number });
  const simple = status === IssueStatus.Closed || status === IssueStatus.Open;
  const action = simple ? ownOrTriage(number, first.userId, status === IssueStatus.Open) : IssuesAction.Triage;
  const { about, viewer } = allow(action, number);

  setStatus(number, status, viewer, closeReason);

  return issueView(number, about);
}

/**
 * Gives an issue exactly the labels named.
 *
 * @rpc
 */
export function saveIssueLabels(number: number, labelIds: string[]): IssueView {
  const { about, viewer } = allow(IssuesAction.Triage, number);

  setLabels(number, labelIds, viewer);

  return issueView(number, about);
}

/**
 * Assigns an issue to a user, or to nobody with an empty id.
 *
 * @rpc
 */
export function assignIssue(number: number, assigneeUserId: string): IssueView {
  const { about, viewer } = allow(IssuesAction.Triage, number);

  assign(number, assigneeUserId === "" ? null : assigneeUserId, viewer);

  return issueView(number, about);
}

/**
 * Makes an issue public or private.
 *
 * @rpc
 */
export function changeVisibility(number: number, visibility: IssueVisibility): IssueView {
  const { about, viewer } = allow(IssuesAction.Triage, number);

  setVisibility(number, visibility, viewer);

  return issueView(number, about);
}

/**
 * Changes the title and the body of an issue. The submitter changes their
 * own issue, and staff any issue.
 *
 * @rpc
 */
export function saveIssue(number: number, title: string, body: string): IssueView {
  const first = authorize(IssuesAction.Read, { issueNumber: number });
  const { about, viewer } = allow(ownOrTriage(number, first.userId), number);

  editIssue(number, { title, body }, viewer);

  return issueView(number, about);
}

/**
 * Removes an issue, so only staff can read it.
 *
 * @rpc
 */
export function removeIssueByNumber(number: number, reason: string = ""): IssueView {
  const { about, viewer } = allow(IssuesAction.Triage, number);

  removeIssue(number, reason, viewer);

  return issueView(number, about);
}

/**
 * Puts a removed issue back.
 *
 * @rpc
 */
export function restoreIssueByNumber(number: number): IssueView {
  const { about, viewer } = allow(IssuesAction.Triage, number);

  restoreIssue(number, viewer);

  return issueView(number, about);
}

/**
 * Adds a label, or with an id changes it, and returns every label.
 *
 * @rpc
 */
export function saveLabelRow(input: NewLabel): LabelWithCount[] {
  authorize(IssuesAction.Triage);
  saveLabel(input);

  return listLabels();
}

/**
 * Deletes a label and returns the labels that are left.
 *
 * @rpc
 */
export function deleteLabelRow(labelId: string): LabelWithCount[] {
  authorize(IssuesAction.Triage);
  deleteLabel(labelId);

  return listLabels();
}
