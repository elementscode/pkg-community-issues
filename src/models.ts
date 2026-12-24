/* The types and enums of the issue tracker, and the small functions that
   turn a stored value into the words a page shows. Browser code imports
   this file too, so nothing here reads the database. */

import { AppError } from "@elements/app";

/** What a person can do in the issue tracker. The app's authorize hook is given one. */
export enum CommunityIssuesAction {
  /** Open the list of issues, one issue, and the list of a person's own issues. */
  Read,

  /** Submit a new issue, from the page or through the JSON routes. */
  Create,

  /** Reply on an issue, edit a reply of one's own, and close or reopen an issue of one's own. */
  Comment,

  /** Act as staff: read private issues, change status, labels and assignee, remove issues and replies, manage labels. */
  Triage,

  /**
   * File an issue or a comment through the JSON routes with no signed-in
   * user, under the name and the email address in the request's body. The
   * package cannot check that the address is the caller's, so a hook allows
   * this only for a caller it has identified from the request, such as
   * another system that sends the app's token.
   */
  SubmitForOthers,
}

/**
 * Where an issue stands. The values are the ones the check constraint
 * issuesStatusCheck allows in communityIssues.issues.status, and
 * eventsFromStatusCheck and eventsToStatusCheck in an event's two statuses,
 * and a test compares the lists.
 */
export enum IssueStatus {
  /** Waiting for staff. */
  Open = "open",

  /** Being worked on. */
  InProgress = "inProgress",

  /** Waiting for an answer from the submitter. */
  WaitingOnCustomer = "waitingOnCustomer",

  /** Answered or fixed. */
  Resolved = "resolved",

  /** Finished, with a close reason. */
  Closed = "closed",
}

export const ISSUE_STATUSES: IssueStatus[] = [
  IssueStatus.Open,
  IssueStatus.InProgress,
  IssueStatus.WaitingOnCustomer,
  IssueStatus.Resolved,
  IssueStatus.Closed,
];

/**
 * Why an issue was closed. The values are the ones the check constraints
 * issuesCloseReasonCheck and eventsCloseReasonCheck allow in closeReason of
 * communityIssues.issues and communityIssues.events, and a test compares
 * the lists.
 */
export enum CloseReason {
  Completed = "completed",
  NotPlanned = "notPlanned",
  Duplicate = "duplicate",
}

export const CLOSE_REASONS: CloseReason[] = [
  CloseReason.Completed,
  CloseReason.NotPlanned,
  CloseReason.Duplicate,
];

/**
 * Who can read an issue. The values are the ones the check constraint
 * issuesVisibilityCheck allows in communityIssues.issues.visibility, and a
 * test compares the two lists.
 */
export enum IssueVisibility {
  /** Everyone the app lets read issues. */
  Public = "public",

  /** The submitter and staff only. */
  Private = "private",
}

export const ISSUE_VISIBILITIES: IssueVisibility[] = [IssueVisibility.Public, IssueVisibility.Private];

/**
 * How an issue or a comment arrived. The values are the ones the check
 * constraints issuesSourceCheck and commentsSourceCheck allow in source of
 * communityIssues.issues and communityIssues.comments, and a test compares
 * the lists.
 */
export enum IssueSource {
  Web = "web",
  Api = "api",
  Email = "email",
  Agent = "agent",
}

export const ISSUE_SOURCES: IssueSource[] = [
  IssueSource.Web,
  IssueSource.Api,
  IssueSource.Email,
  IssueSource.Agent,
];

/**
 * The color of a label. Each value is the name of an @elements/ui badge
 * variant, so a label takes its color from the app's theme. The values are
 * the ones the check constraint labelsColorCheck allows in
 * communityIssues.labels.color, and a test compares the two lists.
 */
export enum LabelColor {
  Neutral = "neutral",
  Info = "info",
  Success = "success",
  Warning = "warning",
  Danger = "danger",
  Accent = "accent",
}

export const LABEL_COLORS: LabelColor[] = [
  LabelColor.Neutral,
  LabelColor.Info,
  LabelColor.Success,
  LabelColor.Warning,
  LabelColor.Danger,
  LabelColor.Accent,
];

/**
 * What an event records. The values are the ones the check constraint
 * eventsKindCheck allows in communityIssues.events.kind, and a test compares
 * the two lists.
 */
export enum EventKind {
  StatusChanged = "statusChanged",
  LabelAdded = "labelAdded",
  LabelRemoved = "labelRemoved",
  Assigned = "assigned",
  Unassigned = "unassigned",
  MentionedIn = "mentionedIn",
}

export const EVENT_KINDS: EventKind[] = [
  EventKind.StatusChanged,
  EventKind.LabelAdded,
  EventKind.LabelRemoved,
  EventKind.Assigned,
  EventKind.Unassigned,
  EventKind.MentionedIn,
];

/**
 * Who is asking. Every function that reads or changes an issue by its
 * number is given one, and a private issue is found only for its submitter
 * and for staff. The functions never work out who the current user is: the
 * caller says.
 */
export interface Viewer {
  /** The id of the user, or null for nobody signed in. */
  userId: string | null;

  /** Whether the viewer is staff, who read every issue. */
  staff: boolean;

  /**
   * The id of the one issue the viewer reads as its submitter does, because
   * the request carried that issue's tracking key. It is set only after the
   * key was checked against the issue.
   */
  keyIssueId?: string;
}

/** A row of communityIssues.issues. */
export interface Issue {
  id: string;
  createdAt: Date;
  updatedAt: Date;
  number: number;
  title: string;
  body: string;
  status: IssueStatus;
  closeReason: CloseReason | null;
  closedAt: Date | null;
  closedByUserId: string | null;
  visibility: IssueVisibility;
  source: IssueSource;
  submitterUserId: string | null;
  submitterName: string | null;
  submitterEmail: string | null;
  assigneeUserId: string | null;
  clientKey: string | null;
  editedAt: Date | null;
  removedAt: Date | null;
  removedByUserId: string | null;
  removedReason: string | null;
  lastActivityAt: Date;
}

/** An issue with its labels and the number of its comments that are not removed. */
export interface IssueWithLabels extends Issue {
  labels: Label[];
  commentCount: number;
}

/** What a new issue is made from. */
export interface NewIssue {
  title: string;
  body?: string;

  /** The signed-in submitter. Without one, submitterEmail is required. */
  submitterUserId?: string | null;
  submitterName?: string | null;
  submitterEmail?: string | null;

  /** Left out, the issue takes the defaultVisibility option. */
  visibility?: IssueVisibility;

  /** Left out, the issue's source is web. */
  source?: IssueSource;

  /** A key the caller chose. submitIssue returns the first issue filed with it. */
  clientKey?: string | null;
  labelIds?: string[];
}

/**
 * Thrown when an issue is submitted with a clientKey that another
 * submitter's issue has. Its status code is 409, and it says nothing of the
 * issue that has the key.
 */
export class ClientKeyTakenError extends AppError {
  readonly safe = true;
  readonly statusCode = 409;

  constructor() {
    super();
    this.name = "ClientKeyTakenError";
  }
}

/** What submitIssue returns. */
export interface SubmittedIssue {
  number: number;

  /**
   * The issue's tracking key, or "" when the submitter is a signed-in user
   * or the app set no trackingSecret. The address of the issue's page with
   * `?key=<key>` after it shows the issue to its submitter.
   */
  key: string;
  status: IssueStatus;

  /** False when the clientKey had been used and the first issue is returned. */
  created: boolean;
}

/** What issueStatus returns: where an issue stands. */
export interface IssueStatusReport {
  number: number;
  title: string;
  status: IssueStatus;

  /** The status in words, such as "In progress". */
  statusName: string;
  closeReason: CloseReason | null;
  createdAt: Date;

  /** When the issue was last commented on or changed. */
  lastActivityAt: Date;
  commentCount: number;
}

/**
 * What the email to the submitter of a new issue says, from
 * `issueReceivedData`. The app sends its own email template with
 * `<IssueReceivedBody>` in it.
 */
export interface IssueReceivedData {
  /**
   * The address the submitter gave, or null when the submitter is a
   * signed-in user. The app then reads the address of `submitterUserId`
   * from its own users.
   */
  to: string | null;
  submitterUserId: string | null;

  /** The name stored with a signed-in submitter's issue, or null. It is null when `to` is set. */
  name: string | null;

  /** The issue's number and, for a signed-in submitter, its title. */
  subject: string;
  number: number;

  /** The issue's title, or "" when `to` is set: an address a submitter typed gets no words they chose. */
  title: string;

  /**
   * The full address of the issue's page, where its status is shown. The
   * app builds it and gives it to issueReceivedData.
   */
  url: string;
}

/**
 * What the email to the submitter of an issue whose status changed says,
 * from `issueStatusChangedData`. The app sends its own email template with
 * `<IssueStatusChangedBody>` in it.
 */
export interface IssueStatusChangedData {
  /** As in IssueReceivedData. */
  to: string | null;
  submitterUserId: string | null;
  name: string | null;
  subject: string;
  number: number;
  title: string;
  url: string;
  status: IssueStatus;

  /** The status in words, such as "In progress". */
  statusName: string;

  /** The status the issue had, in words. */
  fromStatusName: string;

  /** The close reason in words, such as "Not planned", or null for an issue that is not closed. */
  closeReasonName: string | null;
}

/** Which issues a list holds. Every field left out is no filter. */
export interface IssueFilter {
  /** True is open, in progress and waiting on customer. False is resolved and closed. */
  open?: boolean;
  status?: IssueStatus;
  labelId?: string;
  assigneeUserId?: string;
  submitterUserId?: string;

  /** Words to find in the title and the body. */
  text?: string;
  limit?: number;
  offset?: number;
}

/** How many issues a viewer can read that are open, and that are resolved or closed. */
export interface IssueCounts {
  open: number;
  closed: number;
}

/** A row of communityIssues.labels. */
export interface Label {
  id: string;
  createdAt: Date;
  updatedAt: Date;
  name: string;
  color: LabelColor;
  description: string | null;
}

/** A label with the number of issues that have it. */
export interface LabelWithCount extends Label {
  issueCount: number;
}

/** What a label is saved from. With an id the label is changed. */
export interface NewLabel {
  id?: string;
  name: string;
  color?: LabelColor;
  description?: string | null;
}

/** A row of communityIssues.comments. A removed comment has an empty body: its text never leaves the server. */
export interface Comment {
  id: string;
  createdAt: Date;
  updatedAt: Date;
  issueId: string;
  authorUserId: string | null;
  authorName: string | null;
  authorEmail: string | null;
  body: string;
  source: IssueSource;
  editedAt: Date | null;
  removedAt: Date | null;
  removedByUserId: string | null;
  removedReason: string | null;
}

/** Who wrote a comment that no signed-in user wrote, and how it arrived. */
export interface CommentBy {
  name?: string | null;
  email?: string | null;
  source?: IssueSource;
}

/** A row of communityIssues.events, with the name and color of its label. */
export interface IssueEvent {
  id: string;
  createdAt: Date;
  issueId: string;
  kind: EventKind;
  actorUserId: string | null;
  fromStatus: IssueStatus | null;
  toStatus: IssueStatus | null;
  closeReason: CloseReason | null;
  labelId: string | null;
  labelName: string | null;
  labelColor: LabelColor | null;
  assigneeUserId: string | null;
  mentionTitle: string | null;
  mentionUrl: string | null;
}

/** A page that mentions an issue, as noteMention is given it. */
export interface Mention {
  /** The title of the page, such as a thread's title. */
  title: string;

  /** The address of the page. An issue records one mention for each address. */
  url: string;

  /** The user who wrote the mention, or null. */
  byUserId: string | null;
}

/**
 * An issue as another package's page shows a mention of it. referenceFor
 * returns one. An app adds the address of the issue's page to it and
 * passes it on, for example from the references hook of a discussion
 * package.
 */
export interface Reference {
  /** The text that names the issue, such as "#12". */
  token: string;
  number: number;
  title: string;

  /** The status in words, such as "In progress". */
  state: string;

  /** The @elements/ui badge variant of the status. */
  variant: BadgeTone;
}

/** The @elements/ui badge variants the package uses. */
export type BadgeTone = "neutral" | "info" | "success" | "warning" | "danger" | "accent";

/** What the app's user hook returns for a user id. */
export interface Person {
  name: string;
  avatarUrl?: string | null;

  /** A word shown beside the name, such as "Staff". */
  badge?: string | null;
}

/** A user a person can assign an issue to, from the app's assignees hook. */
export interface Assignee {
  id: string;
  name: string;
}

/** The status in words. */
export function statusName(status: IssueStatus): string {
  switch (status) {
    case IssueStatus.Open:
      return "Open";

    case IssueStatus.InProgress:
      return "In progress";

    case IssueStatus.WaitingOnCustomer:
      return "Waiting on customer";

    case IssueStatus.Resolved:
      return "Resolved";

    default:
      return "Closed";
  }
}

/** The badge variant of a status. */
export function statusTone(status: IssueStatus): BadgeTone {
  switch (status) {
    case IssueStatus.Open:
      return "success";

    case IssueStatus.InProgress:
      return "info";

    case IssueStatus.WaitingOnCustomer:
      return "warning";

    case IssueStatus.Resolved:
      return "accent";

    default:
      return "neutral";
  }
}

/** The close reason in words. */
export function closeReasonName(reason: CloseReason): string {
  switch (reason) {
    case CloseReason.Completed:
      return "Completed";

    case CloseReason.NotPlanned:
      return "Not planned";

    default:
      return "Duplicate";
  }
}

/** The source in words. */
export function sourceName(source: IssueSource): string {
  switch (source) {
    case IssueSource.Web:
      return "Website";

    case IssueSource.Api:
      return "API";

    case IssueSource.Email:
      return "Email";

    default:
      return "Agent";
  }
}

/** The label color in words. */
export function labelColorName(color: LabelColor): string {
  return color.charAt(0).toUpperCase() + color.slice(1);
}

/** Whether a status counts as open in the lists: not resolved and not closed. */
export function isOpen(status: IssueStatus): boolean {
  return status !== IssueStatus.Resolved && status !== IssueStatus.Closed;
}

/** One step of the status display at the top of an issue. */
export interface StatusStep {
  label: string;

  /** done is behind the issue, current is where it stands, todo is ahead. */
  state: "done" | "current" | "todo";

  /** The badge variant the current step is colored with. */
  tone: BadgeTone;
}

/**
 * The four steps an issue goes through, with where it stands now. Waiting
 * on customer is the second step under another name, and a closed issue
 * names its reason in the last step.
 */
export function statusSteps(status: IssueStatus, closeReason: CloseReason | null): StatusStep[] {
  const position: Record<IssueStatus, number> = {
    [IssueStatus.Open]: 0,
    [IssueStatus.InProgress]: 1,
    [IssueStatus.WaitingOnCustomer]: 1,
    [IssueStatus.Resolved]: 2,
    [IssueStatus.Closed]: 3,
  };

  const labels = [
    "Open",
    status === IssueStatus.WaitingOnCustomer ? "Waiting on customer" : "In progress",
    "Resolved",
    closeReason !== null && closeReason !== CloseReason.Completed
      ? `Closed: ${closeReasonName(closeReason).toLowerCase()}`
      : "Closed",
  ];

  const at = position[status];

  return labels.map((label, index) => {
    let state: StatusStep["state"] = "todo";

    if (index < at) {
      state = "done";
    }

    if (index === at) {
      state = "current";
    }

    return { label, state, tone: statusTone(status) };
  });
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * How long ago an instant was, in a few characters: "just now", "5m ago",
 * "3h ago", "4d ago", then the day, "Dec 4", with the year when it is not
 * this year. The page's load function calls it, so the page shows the same
 * words on the server and in the browser.
 */
export function ago(at: Date, now: Date = new Date()): string {
  const seconds = Math.floor((now.getTime() - at.getTime()) / 1000);

  if (seconds < 60) {
    return "just now";
  }

  if (seconds < 3600) {
    return `${Math.floor(seconds / 60)}m ago`;
  }

  if (seconds < 86400) {
    return `${Math.floor(seconds / 3600)}h ago`;
  }

  if (seconds < 86400 * 7) {
    return `${Math.floor(seconds / 86400)}d ago`;
  }

  const day = `${MONTHS[at.getUTCMonth()]} ${at.getUTCDate()}`;

  return at.getUTCFullYear() === now.getUTCFullYear() ? day : `${day}, ${at.getUTCFullYear()}`;
}

/**
 * The Markdown of an issue or a comment with each image written as a link:
 * `![a chart](https://example.com/chart.png)` becomes
 * `[a chart](https://example.com/chart.png)`. A page that shows what a
 * person wrote then loads no image from an address the person chose, and a
 * reader opens the address only by following the link. Text inside a code
 * span or a fenced code block is left as it was written. The words of an
 * image are 300 characters at most, and each line is read once.
 */
export function imagesAsLinks(markdown: string): string {
  let fenced = false;

  return markdown.split("\n").map((line) => {
    const start = line.trimStart();

    if (start.startsWith("```") || start.startsWith("~~~")) {
      fenced = !fenced;

      return line;
    }

    if (fenced || !line.includes("![")) {
      return line;
    }

    // The parts with an odd index are inside a code span.
    return line.split("`").map((part, index) => {
      return index % 2 === 1 ? part : part.replace(/!\[([^\]]{1,300})\]\(/g, "[$1](");
    }).join("`");
  }).join("\n");
}

/** The issue numbers a text names, as "#12". Each number is listed once. */
export function issueNumbersIn(text: string): number[] {
  const found: number[] = [];

  for (const match of text.matchAll(/(^|[^\w&#])#(\d{1,9})\b/g)) {
    const number = Number(match[2]);

    if (!found.includes(number)) {
      found.push(number);
    }
  }

  return found;
}
