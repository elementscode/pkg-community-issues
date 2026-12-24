import { NotFoundError, ValidationError } from "@elements/app";
import { checkedId, checkedNumber, sentId } from "./checks";
import { aboutComment, editComment, commentOn, issueOfComment, removeComment, restoreComment } from "./comments";
import { IssuesRequest, authorize, viewerOf } from "./configure";
import {
  aboutIssue,
  assign,
  authorizeIssue,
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
  CommunityIssuesAction,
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

/* What an id no comment has answers. A comment of an issue the person may
   not read answers with the same text. */
const NO_COMMENT = "No comment has that id.";

/* What an id no label has answers. */
const NO_LABEL = "No label has that id.";

/* Each function checks the number or the id it was sent once, on its first
   line, before the hook is asked: a number with checkedNumber and an id
   with sentId or checkedId. The checked value is the one the hook is asked
   about and the one written. A value that is not the number or the id is
   answered as one no row has, and is never converted. */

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
function ownOrTriage(number: number | string, userId: string | null, reopening: boolean = false): CommunityIssuesAction {
  try {
    const issue = findIssue(number, { userId: null, staff: true });
    const own = userId !== null && userId === issue.submitterUserId;

    // A submitter opens their issue again only once it is resolved or
    // closed. Moving an issue staff are working on back to open is triage.
    if (own && !(reopening && isOpen(issue.status))) {
      return CommunityIssuesAction.Comment;
    }
  } catch (err) {
    if (!(err instanceof NotFoundError)) {
      throw err;
    }
  }

  return CommunityIssuesAction.Triage;
}

/* Authorizes an action and returns what the hook was told and the viewer.
   `stored` is the stored issue, and for a comment the stored comment, that
   the action is on: aboutIssue reads it by the issue's number and
   aboutComment by the comment's id, so the hook is told what the rows hold
   and nothing the browser sent. Each function that uses it answers with
   the issue page's view, so Read is asked first: a person the hook lets
   change an issue and not read it is refused before anything is written.
   A person who may not read the issue is answered as for a number no issue
   has, or with `missing` as for an id no comment has. */
function allow(
  action: CommunityIssuesAction,
  stored: Partial<IssuesRequest>,
  missing?: string,
): { about: IssuesRequest; viewer: Viewer } {
  const about = authorizeIssue([CommunityIssuesAction.Read, action], stored, missing);

  return { about, viewer: viewerOf(about) };
}

/* Authorizes Read for a change that the submitter of an issue may make
   with Comment and staff with Triage, and returns the stored issue and the
   current user, so the caller picks which of the two it is. For a number
   no issue has, and an issue the person may not read, the change is
   nobody's own, so the hook is asked about Triage with no row. */
function readToChange(number: number): { stored: Partial<IssuesRequest>; userId: string | null } {
  const stored = aboutIssue(number);

  const first = authorizeIssue([CommunityIssuesAction.Read], stored, undefined, [
    CommunityIssuesAction.Read,
    CommunityIssuesAction.Triage,
  ]);

  return { stored, userId: first.userId };
}

/* Authorizes the action of a change to an issue readToChange let the
   person read, and returns what the hook was told and the viewer. */
function allowChange(
  action: CommunityIssuesAction,
  stored: Partial<IssuesRequest>,
): { about: IssuesRequest; viewer: Viewer } {
  const about = authorize(action, stored);

  return { about, viewer: viewerOf(about) };
}

/**
 * Submits the new issue form as the current user, or with nobody signed in
 * as the name and email address typed.
 *
 * @rpc
 */
export function createIssue(form: IssueForm): SubmittedIssue {
  const about = authorize(CommunityIssuesAction.Create);

  return submitIssue({
    title: form?.title,
    body: form?.body,
    visibility: form?.visibility,
    source: IssueSource.Web,
    submitterUserId: about.userId,
    submitterName: about.userId === null ? form?.name : null,
    submitterEmail: about.userId === null ? form?.email : null,
  });
}

/**
 * Adds the current user's comment to an issue. With the issue's tracking
 * key and nobody signed in, the comment is the submitter's: its author is
 * the name and the email address the issue was submitted with.
 *
 * @rpc
 */
export function postComment(number: number, body: string, key: string = ""): IssueView {
  number = checkedNumber(number);

  // The hook is told the stored issue and, when `key` is that issue's
  // tracking key, the issue's id. Read is asked first: the answer is the
  // issue page's view. A key that is not the issue's changes nothing.
  const about = authorizeIssue(
    [CommunityIssuesAction.Read, CommunityIssuesAction.Comment],
    aboutIssue(number, key),
  );

  commentOn(number, body, viewerOf(about));

  return issueView(number, about);
}

/**
 * Changes the text of a comment. A person changes their own comments, and
 * staff any comment.
 *
 * @rpc
 */
export function saveComment(commentId: string, body: string): IssueView {
  commentId = sentId(commentId, NO_COMMENT);

  const { about, viewer } = allow(CommunityIssuesAction.Comment, aboutComment(commentId), NO_COMMENT);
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
  commentId = sentId(commentId, NO_COMMENT);

  const stored = aboutComment(commentId);
  const { about, viewer } = allow(CommunityIssuesAction.Comment, stored, NO_COMMENT);
  const { comment, issue } = issueOfComment(commentId, viewer);

  if (viewer.userId === null || viewer.userId !== comment.authorUserId) {
    authorize(CommunityIssuesAction.Triage, stored);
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
  commentId = sentId(commentId, NO_COMMENT);

  const { about, viewer } = allow(CommunityIssuesAction.Triage, aboutComment(commentId), NO_COMMENT);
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
  number = checkedNumber(number);

  const { stored, userId } = readToChange(number);
  const simple = status === IssueStatus.Closed || status === IssueStatus.Open;
  const action = simple ? ownOrTriage(number, userId, status === IssueStatus.Open) : CommunityIssuesAction.Triage;
  const { about, viewer } = allowChange(action, stored);

  setStatus(number, status, viewer, closeReason);

  return issueView(number, about);
}

/**
 * Gives an issue exactly the labels named.
 *
 * @rpc
 */
export function saveIssueLabels(number: number, labelIds: string[]): IssueView {
  number = checkedNumber(number);

  if (!Array.isArray(labelIds)) {
    throw new ValidationError();
  }

  const wanted = labelIds.map((id) => checkedId(id, "A label"));
  const { about, viewer } = allow(CommunityIssuesAction.Triage, aboutIssue(number));

  setLabels(number, wanted, viewer);

  return issueView(number, about);
}

/**
 * Assigns an issue to a user, or to nobody with an empty id.
 *
 * @rpc
 */
export function assignIssue(number: number, assigneeUserId: string): IssueView {
  number = checkedNumber(number);

  const assignee = assigneeUserId === "" || assigneeUserId === null ? null : checkedId(assigneeUserId, "An assignee");
  const { about, viewer } = allow(CommunityIssuesAction.Triage, aboutIssue(number));

  assign(number, assignee, viewer);

  return issueView(number, about);
}

/**
 * Makes an issue public or private.
 *
 * @rpc
 */
export function changeVisibility(number: number, visibility: IssueVisibility): IssueView {
  number = checkedNumber(number);

  const { about, viewer } = allow(CommunityIssuesAction.Triage, aboutIssue(number));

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
  number = checkedNumber(number);

  const { stored, userId } = readToChange(number);
  const { about, viewer } = allowChange(ownOrTriage(number, userId), stored);

  editIssue(number, { title, body }, viewer);

  return issueView(number, about);
}

/**
 * Removes an issue, so only staff can read it.
 *
 * @rpc
 */
export function removeIssueByNumber(number: number, reason: string = ""): IssueView {
  number = checkedNumber(number);

  const { about, viewer } = allow(CommunityIssuesAction.Triage, aboutIssue(number));

  removeIssue(number, reason, viewer);

  return issueView(number, about);
}

/**
 * Puts a removed issue back.
 *
 * @rpc
 */
export function restoreIssueByNumber(number: number): IssueView {
  number = checkedNumber(number);

  const { about, viewer } = allow(CommunityIssuesAction.Triage, aboutIssue(number));

  restoreIssue(number, viewer);

  return issueView(number, about);
}

/**
 * Adds a label, or with an id changes it, and returns every label.
 *
 * @rpc
 */
export function saveLabelRow(input: NewLabel): LabelWithCount[] {
  if (input?.id !== undefined) {
    sentId(input.id, NO_LABEL);
  }

  authorize(CommunityIssuesAction.Triage);
  saveLabel(input);

  return listLabels();
}

/**
 * Deletes a label and returns the labels that are left.
 *
 * @rpc
 */
export function deleteLabelRow(labelId: string): LabelWithCount[] {
  labelId = sentId(labelId, NO_LABEL);

  authorize(CommunityIssuesAction.Triage);
  deleteLabel(labelId);

  return listLabels();
}
