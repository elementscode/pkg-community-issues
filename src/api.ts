import { Request, Response } from "@elements/app";
import { typed } from "./checks";
import { commentOn } from "./comments";
import { authorize, viewerOf } from "./configure";
import { issueStatus, submitIssue } from "./issues";
import { ISSUE_SOURCES, IssueSource, IssueStatusReport, IssueVisibility, IssuesAction, SubmittedIssue } from "./models";

/* The handlers of the JSON routes. Another system or an agent calls them.
   Each one calls the app's authorize hook first with its action and the
   request, so the app decides how the caller proves who it is, for example
   with a key in a header. The caller is the user the app's currentUserId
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
  name?: string;
  email?: string;

  /** "api", "email" or "agent". Left out, "api". */
  source?: IssueSource;
}

/** What `POST /issues/:number/comments` answers. */
export interface CommentReceipt {
  id: string;
  number: number;

  /** An ISO 8601 instant, such as "2026-12-23T17:02:11.000Z". */
  createdAt: string;
}

/**
 * What `GET /issues/:number` answers: the status report with each instant
 * as an ISO 8601 string, which a caller in any language reads.
 */
export interface StatusAnswer extends Omit<IssueStatusReport, "createdAt" | "lastActivityAt"> {
  createdAt: string;
  lastActivityAt: string;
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

/**
 * `POST /issues`: submits an issue. It answers 201 with the number and the
 * tracking URL, or 200 with the first issue when the key was used before.
 *
 * @server
 */
export function submit(req: Request, res: Response): SubmittedIssue {
  const about = authorize(IssuesAction.Create, { source: IssueSource.Api, request: req });
  const body = objectBody<SubmitBody>(req);

  const submitted = submitIssue({
    title: String(body.title ?? ""),
    body: typeof body.body === "string" ? body.body : "",
    visibility: body.visibility,
    source: sourceOf(body.source),
    submitterUserId: about.userId,
    submitterName: typed(body.name),
    submitterEmail: typed(body.email),
    clientKey: typed(body.key),
  });

  res.status(submitted.created ? 201 : 200);

  return submitted;
}

/**
 * `GET /issues/:number`: where an issue stands. A private issue answers
 * 404 unless the caller is its submitter or staff.
 *
 * @server
 */
export function status(req: Request, res: Response): StatusAnswer {
  const number = Number(req.params?.number);

  const about = authorize(IssuesAction.Read, {
    source: IssueSource.Api,
    request: req,
    issueNumber: Number.isInteger(number) ? number : undefined,
  });

  const report = issueStatus(req.params?.number, viewerOf(about));

  return {
    ...report,
    createdAt: report.createdAt.toISOString(),
    lastActivityAt: report.lastActivityAt.toISOString(),
  };
}

/**
 * `POST /issues/:number/comments`: adds a comment. It answers 201.
 *
 * @server
 */
export function comment(req: Request, res: Response): CommentReceipt {
  const number = Number(req.params?.number);

  const about = authorize(IssuesAction.Comment, {
    source: IssueSource.Api,
    request: req,
    issueNumber: Number.isInteger(number) ? number : undefined,
  });

  const body = objectBody<CommentBody>(req);

  const added = commentOn(req.params?.number, String(body.body ?? ""), viewerOf(about), {
    name: typed(body.name),
    email: typed(body.email),
    source: sourceOf(body.source),
  });

  res.status(201);

  return { id: added.id, number, createdAt: added.createdAt.toISOString() };
}
