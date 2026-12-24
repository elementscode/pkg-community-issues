import { AuthError, ForbiddenError, Request } from "@elements/app";
import {
  Assignee,
  Comment,
  CommunityIssuesAction,
  Issue,
  IssueSource,
  IssueStatus,
  IssueVisibility,
  Person,
  Viewer,
} from "./models";

/**
 * Plain values from the app's config.jsoc, passed as `config.communityIssues`.
 */
export interface IssuesOptions {
  /** How many issues a list page shows. */
  pageSize?: number;

  /**
   * Who can read an issue whose submitter did not say. A support desk that
   * receives private details sets it to "private".
   */
  defaultVisibility?: IssueVisibility;

  /**
   * The secret that signs tracking keys. With one set, an issue whose
   * submitter is a name and an email address has a tracking key, and the
   * issue page shows the issue to whoever opens it with `?key=<key>` in the
   * address. Left empty, there are no keys.
   */
  trackingSecret?: string;
}

/**
 * The stored issue an action reads or changes, as the authorize hook is
 * told of it. Each value is read from the issue's row, never from what the
 * browser or a caller sent.
 */
export interface IssueAbout {
  number: number;

  /** The user who submitted the issue, or null for a submitter with no account. */
  submitterUserId: string | null;

  /** How the issue arrived. */
  source: IssueSource;
  visibility: IssueVisibility;
}

/** The stored comment an action changes, as the authorize hook is told of it. */
export interface CommentAbout {
  id: string;

  /** The user who wrote the comment, or null for an author with no account. */
  authorUserId: string | null;
}

/** What the authorize hook is told about the action, so it can refuse by person, by issue or by rate. */
export interface IssuesRequest {
  /** The current user from the currentUserId hook, or null for nobody signed in. */
  userId: string | null;

  /** How the action arrived: web for a page or a page's button, api for the JSON routes. */
  source: IssueSource;

  /**
   * The number of the issue acted on, when the action is on one issue. It
   * is the stored issue's number, and is left out when no issue has the
   * number that was sent.
   */
  issueNumber?: number;

  /**
   * The stored issue acted on, when the action reads or changes one issue
   * or one comment: so `about.issue.submitterUserId === about.userId` is
   * "their own issue". It is left out when no such issue is stored.
   */
  issue?: IssueAbout;

  /**
   * The stored comment acted on, when the action changes, removes or puts
   * back one comment. `about.issue` is then the comment's issue.
   */
  comment?: CommentAbout;

  /** The request of a JSON route, so the hook can read a key from its headers. */
  request?: Request;

  /**
   * The id of the issue acted on, when the person opened the issue's page
   * with its tracking key and the key was checked. It is left out
   * otherwise. A hook allows Comment with a null userId only when it is
   * set, so a submitter with no account answers on their own issue.
   */
  keyIssueId?: string;

  /**
   * True when nothing is being done: the package only asks whether the
   * person may take the action, to decide which buttons a page shows and
   * whether the person is staff. A hook that counts actions for a rate
   * limit counts only the calls where this is false.
   */
  probe: boolean;
}

/**
 * Functions the app passes to the package. A plain verb is a function the
 * app supplies, and a name that starts with `on` is an event the package
 * reports. Each may return a promise, as a function that reads the app's
 * database does, and the package waits for every one.
 */
export interface IssuesHooks {
  /**
   * Decides whether the action is allowed. It returns true to allow. Any
   * other answer refuses: false, nothing, or a throw. Every page's load
   * function, every `@rpc` function and every JSON route calls it first.
   * With no `authorize` passed, they all refuse. The package allows nothing
   * on its own: a visitor who is not signed in reads a public issue only
   * when this hook returns true for Read with a null userId. Rate limits
   * and spam checks belong in this hook: it is given who is acting, the
   * stored issue and the stored comment acted on, and the request of a
   * JSON route.
   */
  authorize?: (action: CommunityIssuesAction, about: IssuesRequest) => boolean | Promise<boolean>;

  /** The id of the current user. Null, or no hook, is nobody signed in. */
  currentUserId?: () => string | null | Promise<string | null>;

  /**
   * The name, picture and badge of a user, for the pages. The package has
   * no users table and reads every name from this hook. Null, or no hook,
   * shows the person as "Member".
   */
  user?: (userId: string) => Person | null | Promise<Person | null>;

  /** The users an issue can be assigned to. With no hook the issue page offers no assignee. */
  assignees?: () => Assignee[] | Promise<Assignee[]>;

  /**
   * Called when an issue is submitted, in the same `db.tx()`. A throw undoes
   * the issue. An app emails the submitter from it, with issueReceivedData.
   */
  onOpened?: (issue: Issue) => unknown;

  /** Called when a comment is added, in the same `db.tx()`. */
  onCommented?: (issue: Issue, comment: Comment) => unknown;

  /**
   * Called when an issue's status changes, in the same `db.tx()`, with the
   * status it had. An app emails the submitter from it, with
   * issueStatusChangedData.
   */
  onStatusChanged?: (issue: Issue, from: IssueStatus, byUserId: string | null) => unknown;

  /** Called when an issue is closed, after onStatusChanged, in the same `db.tx()`. */
  onClosed?: (issue: Issue, byUserId: string | null) => unknown;

  /**
   * The full address of an issue's page for its submitter, which the app
   * builds from `getAppUrl()`, its own route and `trackingQuery(issue)`.
   * The JSON route `POST /issues` answers with it as `trackingUrl`, so a
   * caller outside the app can give the submitter a link. With no hook the
   * route answers with the number and the key and no address.
   */
  trackingUrl?: (issue: Issue) => string | Promise<string>;
}

const DEFAULTS: Required<IssuesOptions> = {
  pageSize: 25,
  defaultVisibility: IssueVisibility.Public,
  trackingSecret: "",
};

let options: Required<IssuesOptions> = DEFAULTS;

let hooks: IssuesHooks = {};

/**
 * Sets the options and hooks. Call it in the app's setup/packages.ts, which
 * the web server, the job worker and tests all run.
 *
 * @server
 */
export function configure(opts?: IssuesOptions, fns?: IssuesHooks): void {
  options = { ...DEFAULTS, ...opts };
  hooks = { ...fns };
}

/** @server */
export function issuesOptions(): Required<IssuesOptions> {
  return options;
}

/* The error a function throws when it is called by the name that has the
   `@redirect` build tag and the build did not redirect the call. */
function notRedirected(name: string): Error {
  return new Error(`@elements/community-issues: ${name}() is called through ${name}Async().`);
}

/**
 * The id of the current user from the app's hook, or null with no hook.
 *
 * @server
 * @redirect to=currentUserAsync
 */
export function currentUser(): string | null {
  throw notRedirected("currentUser");
}

/** @server */
export async function currentUserAsync(): Promise<string | null> {
  if (!hooks.currentUserId) {
    return null;
  }

  return (await hooks.currentUserId()) ?? null;
}

/*
 * The actions the hook is asked about when nobody is signed in. With nobody
 * signed in every other action is refused before the hook is called, so a
 * hook that answers true for everything still lets no visitor triage, edit
 * or remove.
 *
 * Read: an app may show its public issues to visitors.
 * Create: the new issue form takes a name and an email address from a
 * visitor.
 * SubmitForOthers: it is asked only of a JSON route's caller with no user.
 */
const PUBLIC_ACTIONS: CommunityIssuesAction[] = [
  CommunityIssuesAction.Read,
  CommunityIssuesAction.Create,
  CommunityIssuesAction.SubmitForOthers,
];

/*
 * Whether the hook is asked about an action when nobody is signed in: a
 * public action, and Comment by the holder of an issue's tracking key. The
 * caller sets keyIssueId only after it checked the key against the issue,
 * and the submitter with no account answers on that one issue with it.
 */
function askedForNobody(action: CommunityIssuesAction, about: IssuesRequest): boolean {
  if (PUBLIC_ACTIONS.includes(action)) {
    return true;
  }

  return action === CommunityIssuesAction.Comment && about.keyIssueId !== undefined;
}

/**
 * Throws unless the app's `authorize` hook allows the action. The hook's
 * answer is waited for, so a hook that reads the database refuses before
 * anything is read or written. With nobody signed in, an action that is not
 * public is refused with AuthError and the hook is not asked. It returns
 * what the hook was told, with the current user in it.
 *
 * @server
 * @redirect to=authorizeAsync
 */
export function authorize(action: CommunityIssuesAction, about: Partial<IssuesRequest> = {}): IssuesRequest {
  throw notRedirected("authorize");
}

/** @server */
export async function authorizeAsync(
  action: CommunityIssuesAction,
  about: Partial<IssuesRequest> = {},
): Promise<IssuesRequest> {
  if (!hooks.authorize) {
    throw new ForbiddenError(
      "@elements/community-issues: pass an authorize function to communityIssues.configure() to allow access.",
    );
  }

  const told: IssuesRequest = {
    source: IssueSource.Web,
    probe: false,
    ...about,
    userId: about.userId === undefined ? await currentUserAsync() : about.userId,
  };

  // Nobody is signed in and the action needs a person: the error is the
  // one a missing sign-in gives everywhere, so an app sends the visitor to
  // sign in. ForbiddenError is for a signed-in person who may not.
  if (told.userId === null && !askedForNobody(action, told)) {
    throw new AuthError();
  }

  // Only true allows. A hook that returns nothing, false or any other value
  // refuses, so a hook that forgets to answer never opens a page. An error
  // the hook throws, such as an AuthError that sends a signed-out person to
  // sign in, passes through unchanged.
  if ((await hooks.authorize(action, told)) !== true) {
    throw new ForbiddenError();
  }

  return told;
}

/**
 * What the authorize hook is told of a stored issue: its number, and its
 * submitter, source and visibility as the row holds them.
 *
 * @server
 */
export function aboutOf(issue: Pick<Issue, "number" | "submitterUserId" | "source" | "visibility">): Partial<IssuesRequest> {
  return {
    issueNumber: issue.number,
    issue: {
      number: issue.number,
      submitterUserId: issue.submitterUserId,
      source: issue.source,
      visibility: issue.visibility,
    },
  };
}

/**
 * Whether the app's `authorize` hook allows the action. A page asks it to
 * decide which controls to show, after its own action was authorized. The
 * hook is told the call is a probe. Only a hook that returns true is a
 * yes: a refusal, and an AuthError for a person who is not signed in, are
 * both a no here, because a probe only hides a button.
 *
 * @server
 */
export function allowed(action: CommunityIssuesAction, about: Partial<IssuesRequest> = {}): boolean {
  try {
    authorize(action, { ...about, probe: true });

    return true;
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof AuthError) {
      return false;
    }

    throw err;
  }
}

/**
 * The viewer of a request the hook has already allowed: the current user,
 * who is staff when the hook also allows Triage, and the issue whose
 * tracking key the request carried.
 *
 * @server
 */
export function viewerOf(about: IssuesRequest): Viewer {
  const viewer: Viewer = {
    userId: about.userId,
    staff: allowed(CommunityIssuesAction.Triage, about),
  };

  if (about.keyIssueId !== undefined) {
    viewer.keyIssueId = about.keyIssueId;
  }

  return viewer;
}

/**
 * The users an issue can be assigned to, from the app's hook, or none.
 *
 * @server
 * @redirect to=assigneeOptionsAsync
 */
export function assigneeOptions(): Assignee[] {
  throw notRedirected("assigneeOptions");
}

/** @server */
export async function assigneeOptionsAsync(): Promise<Assignee[]> {
  if (!hooks.assignees) {
    return [];
  }

  return await hooks.assignees();
}

/**
 * The name, picture and badge of each user id, from the app's user hook.
 * The hook is called once for each different id.
 *
 * @server
 * @redirect to=peopleOfAsync
 */
export function peopleOf(userIds: Array<string | null>): Map<string, Person> {
  throw notRedirected("peopleOf");
}

/** @server */
export async function peopleOfAsync(userIds: Array<string | null>): Promise<Map<string, Person>> {
  const people = new Map<string, Person>();

  for (const userId of userIds) {
    if (userId === null || people.has(userId)) {
      continue;
    }

    const person = hooks.user ? await hooks.user(userId) : null;

    people.set(userId, person ?? { name: "Member" });
  }

  return people;
}

/**
 * Calls the app's `onOpened` hook, when one was passed. The caller is
 * inside a `db.tx()`, so a throw in the hook undoes the issue.
 *
 * @server
 * @redirect to=reportOpenedAsync
 */
export function reportOpened(issue: Issue): void {
  throw notRedirected("reportOpened");
}

/** @server */
export async function reportOpenedAsync(issue: Issue): Promise<void> {
  if (hooks.onOpened) {
    await hooks.onOpened(issue);
  }
}

/**
 * Whether the app passed an `onCommented` hook. commentOn reads the issue
 * again for the hook only when there is one.
 *
 * @server
 */
export function reportsComments(): boolean {
  return hooks.onCommented !== undefined;
}

/**
 * Calls the app's `onCommented` hook, when one was passed, inside the
 * caller's `db.tx()`.
 *
 * @server
 * @redirect to=reportCommentedAsync
 */
export function reportCommented(issue: Issue, comment: Comment): void {
  throw notRedirected("reportCommented");
}

/** @server */
export async function reportCommentedAsync(issue: Issue, comment: Comment): Promise<void> {
  if (hooks.onCommented) {
    await hooks.onCommented(issue, comment);
  }
}

/**
 * Calls the app's `onStatusChanged` hook and, for a close, its `onClosed`
 * hook after it, inside the caller's `db.tx()`.
 *
 * @server
 * @redirect to=reportStatusChangedAsync
 */
export function reportStatusChanged(issue: Issue, from: IssueStatus, byUserId: string | null): void {
  throw notRedirected("reportStatusChanged");
}

/** @server */
export async function reportStatusChangedAsync(
  issue: Issue,
  from: IssueStatus,
  byUserId: string | null,
): Promise<void> {
  if (hooks.onStatusChanged) {
    await hooks.onStatusChanged(issue, from, byUserId);
  }

  if (issue.status === IssueStatus.Closed && hooks.onClosed) {
    await hooks.onClosed(issue, byUserId);
  }
}

/**
 * The address of an issue's page from the app's `trackingUrl` hook, or
 * undefined when the app passed no hook.
 *
 * @server
 * @redirect to=trackingUrlOfAsync
 */
export function trackingUrlOf(issue: Issue): string | undefined {
  throw notRedirected("trackingUrlOf");
}

/** @server */
export async function trackingUrlOfAsync(issue: Issue): Promise<string | undefined> {
  if (!hooks.trackingUrl) {
    return undefined;
  }

  return await hooks.trackingUrl(issue);
}
