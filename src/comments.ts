import { ForbiddenError, NotFoundError, ValidationError, db, sql } from "@elements/app";
import { checkedEmail, checkedName, checkedReason, checkedViewer, isId } from "./checks";
import { CommentAbout, IssuesRequest, aboutOf, reportCommented, reportsComments } from "./configure";
import { findIssue, issueColumns, readableBy, setStatus, touchActivity } from "./issues";
import { Comment, CommentBy, ISSUE_SOURCES, Issue, IssueSource, IssueStatus, Viewer } from "./models";

const NOT_FOUND = "No comment has that id.";

/* The columns of a comment, for a query that reads communityIssues.comments
   as `c`. The text of a removed comment is not read: it never leaves the
   server. */
function commentColumns() {
  return sql`
    c.id,
    c.createdAt,
    c.updatedAt,
    c.issueId,
    c.authorUserId,
    c.authorName,
    c.authorEmail,
    case when c.removedAt is null then c.body else '' end as body,
    c.source,
    c.editedAt,
    c.removedAt,
    c.removedByUserId,
    c.removedReason
  `;
}

function checkedBody(text: unknown): string {
  const body = typeof text === "string" ? text.trim() : "";

  if (body === "") {
    throw new ValidationError("A comment needs some text.");
  }

  if (body.length > 50000) {
    throw new ValidationError("A comment is 50,000 characters at most.");
  }

  return body;
}

/* A comment and its issue, when the viewer can read the issue. */
function readComment(commentId: unknown, viewer: Viewer): { comment: Comment; issue: Issue } {
  if (!isId(commentId)) {
    throw new NotFoundError(NOT_FOUND);
  }

  const comment = db.query<Comment>`
    select ${commentColumns()}
    from communityIssues.comments c
    join communityIssues.issues i on i.id = c.issueId
    where
      c.id = ${commentId}
      and ${readableBy(viewer)}
    for update of c
  `.firstOrThrow(NOT_FOUND);

  const issue = db.query<Issue>`
    select ${issueColumns()}
    from communityIssues.issues i
    where i.id = ${comment.issueId}
  `.firstOrThrow(NOT_FOUND);

  return { comment, issue };
}

/**
 * What the authorize hook is told of the comment with an id: the stored
 * comment's author, and the number, submitter, source and visibility of
 * the issue it is on, whoever is asking. The hook is the only reader. It
 * is empty for an id no comment has.
 *
 * @server
 */
export function aboutComment(commentId: unknown): Partial<IssuesRequest> {
  if (!isId(commentId)) {
    return {};
  }

  const stored = db.query<Pick<Issue, "number" | "submitterUserId" | "source" | "visibility"> & CommentAbout>`
    select
      c.id,
      c.authorUserId,
      i.number::int as number,
      i.submitterUserId,
      i.source,
      i.visibility
    from communityIssues.comments c
    join communityIssues.issues i on i.id = c.issueId
    where c.id = ${commentId}
  `.first();

  if (!stored) {
    return {};
  }

  return { ...aboutOf(stored), comment: { id: stored.id, authorUserId: stored.authorUserId } };
}

/**
 * The comments of an issue, the oldest first. A removed comment is in the
 * list with an empty body, so the issue keeps its shape.
 *
 * @server
 */
export function listComments(number: number | string, viewer: Viewer): Comment[] {
  const issue = findIssue(number, viewer);

  return db.query<Comment>`
    select ${commentColumns()}
    from communityIssues.comments c
    where c.issueId = ${issue.id}
    order by
      c.createdAt,
      c.id
  `.all();
}

/**
 * Adds a comment to an issue. The author is the viewer's user. With no
 * user and the issue's tracking key in the viewer, the author is the
 * issue's submitter, with the name and the email address the issue holds.
 * With neither, it is the name and the email address in `by`.
 *
 * When the submitter comments on an issue that is waiting on the customer,
 * the issue goes back to open. The submitter is the issue's user, or the
 * holder of its tracking key, and never an email address in `by`. The
 * app's onCommented hook is called in the same transaction.
 *
 * @server
 */
export function commentOn(number: number | string, body: string, viewer: Viewer, by: CommentBy = {}): Comment {
  const who = checkedViewer(viewer);
  const text = checkedBody(body);
  const source = by.source ?? IssueSource.Web;

  if (!ISSUE_SOURCES.includes(source)) {
    throw new ValidationError("A comment's source is web, api, email or agent.");
  }

  // What `by` holds is checked before anything is read, whoever the author
  // turns out to be.
  const sentEmail = checkedEmail(by.email);
  const sentName = checkedName(by.name);

  return db.tx(() => {
    const issue = findIssue(number, who);
    const keyed = who.userId === null && who.keyIssueId === issue.id;
    const email = who.userId !== null ? null : keyed ? issue.submitterEmail : sentEmail;
    const name = who.userId !== null ? null : keyed ? issue.submitterName : sentName;

    if (who.userId === null && email === null) {
      throw new ValidationError("A comment needs a signed-in author or an email address.");
    }

    const comment = db.query<Comment>`
      insert into communityIssues.comments as c (
        issueId,
        authorUserId,
        authorName,
        authorEmail,
        body,
        source
      ) values (
        ${issue.id},
        ${who.userId},
        ${name},
        ${email},
        ${text},
        ${source}
      )
      returning ${commentColumns()}
    `.firstOrThrow();

    touchActivity(issue.id);

    const fromSubmitter = who.userId !== null ? who.userId === issue.submitterUserId : keyed;

    if (fromSubmitter && issue.status === IssueStatus.WaitingOnCustomer) {
      // The submitter can read the issue, so the change is made as them.
      setStatus(issue.number, IssueStatus.Open, { userId: who.userId, staff: true });
    }

    if (reportsComments()) {
      reportCommented(findIssue(issue.number, { userId: null, staff: true }), comment);
    }

    return comment;
  });
}

/**
 * Changes the text of a comment and sets its editedAt. Only the comment's
 * author and staff can: anyone else gets a ForbiddenError. A removed
 * comment cannot be edited.
 *
 * @server
 */
export function editComment(commentId: string, body: string, viewer: Viewer): Comment {
  const who = checkedViewer(viewer);
  const text = checkedBody(body);

  return db.tx(() => {
    const { comment } = readComment(commentId, who);

    if (!who.staff && (who.userId === null || who.userId !== comment.authorUserId)) {
      throw new ForbiddenError("Only its author can edit a comment.");
    }

    if (comment.removedAt !== null) {
      throw new ValidationError("A removed comment cannot be edited.");
    }

    return db.query<Comment>`
      update communityIssues.comments as c
      set
        body = ${text},
        editedAt = now()
      where c.id = ${comment.id}
      returning ${commentColumns()}
    `.firstOrThrow();
  });
}

/**
 * Removes a comment: its row stays, with who removed it and why, and the
 * issue shows "This comment was removed." in its place. Only the comment's
 * author and staff can.
 *
 * @server
 */
export function removeComment(commentId: string, reason: string | null, viewer: Viewer): Comment {
  const who = checkedViewer(viewer);
  const why = checkedReason(reason);

  return db.tx(() => {
    const { comment } = readComment(commentId, who);

    if (!who.staff && (who.userId === null || who.userId !== comment.authorUserId)) {
      throw new ForbiddenError("Only its author and staff can remove a comment.");
    }

    // A removed comment keeps who removed it and why. Only staff write
    // those again, so an author does not replace the reason staff gave.
    if (comment.removedAt !== null && !who.staff) {
      return comment;
    }

    return db.query<Comment>`
      update communityIssues.comments as c
      set
        removedAt = coalesce(c.removedAt, now()),
        removedByUserId = ${who.userId},
        removedReason = ${why}
      where c.id = ${comment.id}
      returning ${commentColumns()}
    `.firstOrThrow();
  });
}

/**
 * Puts a removed comment back. Only staff can.
 *
 * @server
 */
export function restoreComment(commentId: string, viewer: Viewer): Comment {
  const who = checkedViewer(viewer);

  return db.tx(() => {
    const { comment } = readComment(commentId, who);

    if (!who.staff) {
      throw new ForbiddenError("Only staff can put a comment back.");
    }

    return db.query<Comment>`
      update communityIssues.comments as c
      set
        removedAt = null,
        removedByUserId = null,
        removedReason = null
      where c.id = ${comment.id}
      returning ${commentColumns()}
    `.firstOrThrow();
  });
}

/**
 * The issue a comment is on, when the viewer can read it. A function that
 * is given only a comment's id reads the issue's number from it.
 *
 * @server
 */
export function issueOfComment(commentId: string, viewer: Viewer): { comment: Comment; issue: Issue } {
  return db.tx(() => readComment(commentId, viewer));
}
