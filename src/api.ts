import { Request, Response } from "@elements/app";
import { checkedNumber, typed } from "./checks";
import { commentOn } from "./comments";
import { IssuesRequest, authorize, trackingUrlOf, viewerOf } from "./configure";
import { aboutIssue, authorizeIssue, fileIssue, issueStatus, submitted } from "./issues";
import { ISSUE_SOURCES, IssueSource, IssueStatusReport, IssueVisibility, CommunityIssuesAction, SubmittedIssue } from "./models";

/* The handlers of the JSON routes. Another system or an agent calls them.
   Each one calls the app's authorize hook first with its action, the
   request and, for a route with a number, the stored issue, so the app
   decides how the caller proves who it is, for example with a key in a
   header. The caller is the user the app's currentUserId
   hook returns for the request, and is staff when the hook allows Triage. */

/** The JSON body of `POST /issues`. */
export interface SubmitBody {
  title: string;

  /** Markdown. */
  body?: string;

  /** The person the issue is for, when the caller is not a signed-in user. */
  name?: string;
  email?: string;

  /** "public" or "private". Left out, the app's default. */
  visibility?: IssueVisibility;

  /** "api", "email" or "agent". Left out, "api". */
  source?: IssueSource;

  /** A key the caller chose. Sending the same key again returns the first issue. */
  key?: string;
}

/** The JSON body of `POST /issues/:number/comments`. */
export interface CommentBody {
  /** Markdown. */
  body: string;

  /** "api", "email" or "agent". Left out, "api". */
  source?: IssueSource;

  /**
   * The issue's tracking key, for a caller with no user. The comment is
   * then the submitter's, with the name and the address the issue holds.
   */
  key?: string;
}

/** What `POST /issues/:number/comments` answers. */
export interface CommentReceipt {
  id: string;
  number: number;

  /** In the JSON a caller receives, an ISO 8601 instant such as "2026-12-23T17:02:11.000Z". */
  createdAt: Date;
}

/* The source a JSON body names. A page is the only web source, so "web"
   and anything unknown is api. */
function sourceOf(value: unknown): IssueSource {
  const source = value as IssueSource;

  return ISSUE_SOURCES.includes(source) && source !== IssueSource.Web ? source : IssueSource.Api;
}

function objectBody<T>(req: Request): Partial<T> {
  const body = req.body<Partial<T>>();

  return body !== null && typeof body === "object" ? body : {};
}

/** What `POST /issues` answers. */
export interface SubmitReceipt extends SubmittedIssue {
  /**
   * The full address of the issue's page for its submitter, from the app's
   * trackingUrl hook. It is left out when the app passed no hook.
   */
  trackingUrl?: string;
}

/**
 * `POST /issues`: submits an issue. It answers 201 with the number, the
 * status and the tracking key, or 200 with the first issue when the key
 * was used before. With a trackingUrl hook the answer also has the address
 * the hook returns. With no signed-in user the hook is also asked for
 * SubmitForOthers, and the issue is filed only when it allows that.
 *
 * @server
 */
export function submit(req: Request, res: Response): SubmitReceipt {
  const about = authorize(CommunityIssuesAction.Create, { source: IssueSource.Api, request: req });

  // With no user, the issue is filed under the email address in the body,
  // which nothing here can check. The hook says whether this caller may.
  if (about.userId === null) {
    authorize(CommunityIssuesAction.SubmitForOthers, { source: IssueSource.Api, request: req });
  }

  const body = objectBody<SubmitBody>(req);

  const filed = fileIssue({
    title: String(body.title ?? ""),
    body: typeof body.body === "string" ? body.body : "",
    visibility: body.visibility,
    source: sourceOf(body.source),
    submitterUserId: about.userId,
    submitterName: typed(body.name),
    submitterEmail: typed(body.email),
    clientKey: typed(body.key),
  });

  const receipt: SubmitReceipt = submitted(filed.issue, filed.created);
  const trackingUrl = trackingUrlOf(filed.issue);

  if (trackingUrl !== undefined) {
    receipt.trackingUrl = trackingUrl;
  }

  res.status(filed.created ? 201 : 200);

  return receipt;
}

/* What the hook is told of a request for the issue in the route: the
   stored issue, the request and, when `key` is that issue's tracking key,
   the issue's id. A key that is not the issue's changes nothing. */
function keyed(req: Request, number: number, key: unknown): Partial<IssuesRequest> {
  return { ...aboutIssue(number, key), source: IssueSource.Api, request: req };
}

/**
 * `GET /issues/:number`: where an issue stands. A private issue answers
 * 404 unless the caller is its submitter or staff, or the address has the
 * issue's tracking key as `?key=`. In the JSON a caller receives, each
 * date is an ISO 8601 instant.
 *
 * @server
 */
export function status(req: Request, res: Response): IssueStatusReport {
  // The route's text is made a number once, before the hook is asked.
  const number = checkedNumber(req.params?.number);

  // A caller who may not read the issue is answered as for a number no
  // issue has.
  const read = authorizeIssue([CommunityIssuesAction.Read], keyed(req, number, req.query?.key));

  return issueStatus(number, viewerOf(read));
}

/**
 * `POST /issues/:number/comments`: adds a comment. It answers 201. The
 * author is the user the app's currentUserId hook names for the request.
 * With no user and the issue's tracking key in the body, the author is the
 * issue's submitter. It is never a name or an address in the body.
 *
 * @server
 */
export function comment(req: Request, res: Response): CommentReceipt {
  // The route's text is made a number once, before the hook is asked.
  const number = checkedNumber(req.params?.number);
  const body = objectBody<CommentBody>(req);
  const hasKey = typeof body.key === "string" && body.key !== "";

  // With a key, Read is asked first, as the issue page asks it. A caller
  // who may not read the issue is answered as for a number no issue has,
  // before the comment's text is checked.
  const about = authorizeIssue(
    hasKey ? [CommunityIssuesAction.Read, CommunityIssuesAction.Comment] : [CommunityIssuesAction.Comment],
    keyed(req, number, body.key),
  );

  const added = commentOn(number, String(body.body ?? ""), viewerOf(about), {
    source: sourceOf(body.source),
  });

  res.status(201);

  return { id: added.id, number, createdAt: added.createdAt };
}
