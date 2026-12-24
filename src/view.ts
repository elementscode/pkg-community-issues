import { listComments } from "./comments";
import { IssuesRequest, aboutOf, allowed, assigneeOptions, peopleOf, viewerOf } from "./configure";
import { findIssue, listEvents } from "./issues";
import {
  Assignee,
  BadgeTone,
  CloseReason,
  Comment,
  EventKind,
  IssueEvent,
  IssueStatus,
  IssueVisibility,
  IssueWithLabels,
  CommunityIssuesAction,
  Label,
  LabelColor,
  Person,
  StatusStep,
  Viewer,
  ago,
  closeReasonName,
  sourceName,
  statusName,
  statusSteps,
  statusTone,
} from "./models";

/* What the pages show of an issue. Every value is worked out on the server
   and sent as plain data: names from the app's user hook, times as words,
   and what the viewer may do. */

/** A person as a page shows one. */
export interface PersonView {
  name: string;

  /** The address of the person's picture, or "" for none. */
  avatarUrl: string;

  /** A word beside the name, such as "Staff", or "". */
  badge: string;
}

/** A label as a page shows one. */
export interface LabelView {
  id: string;
  name: string;
  color: LabelColor;
}

/** One line of an issue list. */
export interface IssueRowView {
  number: number;
  title: string;
  statusName: string;
  statusTone: BadgeTone;
  isPrivate: boolean;
  isRemoved: boolean;
  submitterName: string;

  /** When it was opened, as "3h ago". */
  openedAgo: string;

  /** When it was last commented on or changed, as "3h ago". */
  updatedAgo: string;
  commentCount: number;
  labels: LabelView[];
}

/** A comment or an event in an issue's timeline. */
export interface TimelineItem {
  id: string;
  kind: "comment" | "event";
  at: Date;
  ago: string;

  /** Who wrote the comment or made the change. */
  person: PersonView;

  /** A comment's Markdown. Empty for an event and for a removed comment. */
  body: string;
  isEdited: boolean;
  isRemoved: boolean;

  /** Why staff removed the comment. Only staff are sent it. */
  removedReason: string;
  canEdit: boolean;
  canRemove: boolean;
  canRestore: boolean;

  /** An event in words, after the person's name: "changed the status to". */
  text: string;

  /** What the event's words end with, shown as a badge: a status or a label. */
  badge: string;
  badgeTone: BadgeTone;

  /** The page a mentionedIn event names. */
  linkTitle: string;
  linkUrl: string;
}

/** Everything the issue page shows, as its load function and its rpc functions return it. */
export interface IssueView {
  number: number;
  title: string;
  body: string;
  status: IssueStatus;
  statusName: string;
  statusTone: BadgeTone;
  closeReason: CloseReason | null;
  steps: StatusStep[];
  visibility: IssueVisibility;
  sourceName: string;
  submitter: PersonView;
  assigneeUserId: string;
  assignee: PersonView | null;
  labels: LabelView[];
  openedAgo: string;
  updatedAgo: string;
  isEdited: boolean;
  isRemoved: boolean;
  removedReason: string;
  commentCount: number;
  timeline: TimelineItem[];

  /** Whether the viewer may add a comment. */
  canComment: boolean;

  /** Whether the viewer is staff: status, labels, assignee, visibility and removal. */
  canTriage: boolean;

  /** Whether the viewer may change the title and the body: the submitter and staff. */
  canEdit: boolean;

  /** Whether the viewer may close and reopen the issue: the submitter and staff. */
  canClose: boolean;
}

const NOBODY: PersonView = { name: "Member", avatarUrl: "", badge: "" };

/** A person from the app's user hook as a page shows one. */
export function personView(person: Person | undefined): PersonView {
  if (!person) {
    return NOBODY;
  }

  return {
    name: person.name,
    avatarUrl: person.avatarUrl ?? "",
    badge: person.badge ?? "",
  };
}

/* Who submitted or wrote something: the user, or the name given with an
   email address. An email address is never shown. */
function writer(people: Map<string, Person>, userId: string | null, name: string | null): PersonView {
  if (userId !== null) {
    return personView(people.get(userId));
  }

  return { name: name ?? "Guest", avatarUrl: "", badge: "" };
}

function labelView(label: Label): LabelView {
  return { id: label.id, name: label.name, color: label.color };
}

/**
 * The lines of an issue list, with each submitter's name from the app's
 * user hook.
 *
 * @server
 */
export function issueRows(issues: IssueWithLabels[], now: Date = new Date()): IssueRowView[] {
  const people = peopleOf(issues.map((issue) => issue.submitterUserId));

  return issues.map((issue) => ({
    number: issue.number,
    title: issue.title,
    statusName: statusName(issue.status),
    statusTone: statusTone(issue.status),
    isPrivate: issue.visibility === IssueVisibility.Private,
    isRemoved: issue.removedAt !== null,
    submitterName: writer(people, issue.submitterUserId, issue.submitterName).name,
    openedAgo: ago(issue.createdAt, now),
    updatedAgo: ago(issue.lastActivityAt, now),
    commentCount: issue.commentCount,
    labels: issue.labels.map(labelView),
  }));
}

function commentItem(
  comment: Comment,
  people: Map<string, Person>,
  viewer: Viewer,
  canComment: boolean,
  now: Date,
): TimelineItem {
  const own = viewer.userId !== null && viewer.userId === comment.authorUserId;
  const removed = comment.removedAt !== null;

  return {
    id: comment.id,
    kind: "comment",
    at: comment.createdAt,
    ago: ago(comment.createdAt, now),
    person: writer(people, comment.authorUserId, comment.authorName),
    body: comment.body,
    isEdited: comment.editedAt !== null,
    isRemoved: removed,
    removedReason: viewer.staff ? comment.removedReason ?? "" : "",
    canEdit: !removed && (viewer.staff || (own && canComment)),
    canRemove: !removed && (viewer.staff || (own && canComment)),
    canRestore: removed && viewer.staff,
    text: "",
    badge: "",
    badgeTone: "neutral",
    linkTitle: "",
    linkUrl: "",
  };
}

function eventItem(event: IssueEvent, people: Map<string, Person>, now: Date): TimelineItem {
  const item: TimelineItem = {
    id: event.id,
    kind: "event",
    at: event.createdAt,
    ago: ago(event.createdAt, now),
    person: event.actorUserId === null
      ? { name: "System", avatarUrl: "", badge: "" }
      : personView(people.get(event.actorUserId)),
    body: "",
    isEdited: false,
    isRemoved: false,
    removedReason: "",
    canEdit: false,
    canRemove: false,
    canRestore: false,
    text: "",
    badge: "",
    badgeTone: "neutral",
    linkTitle: "",
    linkUrl: "",
  };

  switch (event.kind) {
    case EventKind.StatusChanged:
      item.text = "changed the status to";
      item.badge = statusName(event.toStatus!);
      item.badgeTone = statusTone(event.toStatus!);

      if (event.closeReason !== null) {
        item.text = `closed this as ${closeReasonName(event.closeReason).toLowerCase()}:`;
      }

      break;

    case EventKind.LabelAdded:
      item.text = "added the label";
      item.badge = event.labelName ?? "";
      item.badgeTone = event.labelColor ?? "neutral";
      break;

    case EventKind.LabelRemoved:
      item.text = "removed the label";
      item.badge = event.labelName ?? "";
      item.badgeTone = event.labelColor ?? "neutral";
      break;

    case EventKind.Assigned:
      item.text = `assigned this to ${personView(people.get(event.assigneeUserId!)).name}`;
      break;

    case EventKind.Unassigned:
      item.text = `unassigned ${personView(people.get(event.assigneeUserId!)).name}`;
      break;

    default:
      item.text = "mentioned this in";
      item.linkTitle = event.mentionTitle ?? "";
      item.linkUrl = event.mentionUrl ?? "";
  }

  return item;
}

/**
 * Everything the issue page shows for the issue with a number: the issue,
 * its status steps, and its comments and events in one timeline, the
 * oldest first. `about` is what the authorize hook was told, and decides
 * what the viewer may do. It throws a NotFoundError for an issue the
 * viewer cannot read.
 *
 * @server
 */
export function issueView(number: number | string, about: IssuesRequest, now: Date = new Date()): IssueView {
  const viewer = viewerOf(about);
  const issue = findIssue(number, viewer);
  const comments = listComments(issue.number, viewer);
  const events = listEvents(issue.number, viewer);

  // The page asks about the issue it shows, as the row holds it, and about
  // no comment: an rpc function that changed one comment passes what its
  // own hook call was told.
  const asked: Partial<IssuesRequest> = { ...about, ...aboutOf(issue) };

  delete asked.comment;

  const canComment = allowed(CommunityIssuesAction.Comment, asked);
  const own = viewer.userId !== null && viewer.userId === issue.submitterUserId;

  const people = peopleOf([
    issue.submitterUserId,
    issue.assigneeUserId,
    ...comments.map((comment) => comment.authorUserId),
    ...events.map((event) => event.actorUserId),
    ...events.map((event) => event.assigneeUserId),
  ]);

  const timeline = [
    ...comments.map((comment) => commentItem(comment, people, viewer, canComment, now)),
    ...events.map((event) => eventItem(event, people, now)),
  ].sort((a, b) => a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id));

  return {
    number: issue.number,
    title: issue.title,
    body: issue.body,
    status: issue.status,
    statusName: statusName(issue.status),
    statusTone: statusTone(issue.status),
    closeReason: issue.closeReason,
    steps: statusSteps(issue.status, issue.closeReason),
    visibility: issue.visibility,
    sourceName: sourceName(issue.source),
    submitter: writer(people, issue.submitterUserId, issue.submitterName),
    assigneeUserId: viewer.staff ? issue.assigneeUserId ?? "" : "",
    assignee: issue.assigneeUserId === null ? null : personView(people.get(issue.assigneeUserId)),
    labels: issue.labels.map(labelView),
    openedAgo: ago(issue.createdAt, now),
    updatedAgo: ago(issue.lastActivityAt, now),
    isEdited: issue.editedAt !== null,
    isRemoved: issue.removedAt !== null,
    removedReason: viewer.staff ? issue.removedReason ?? "" : "",
    commentCount: issue.commentCount,
    timeline,
    canComment,
    canTriage: viewer.staff,
    canEdit: viewer.staff || (own && canComment),
    canClose: viewer.staff || (own && canComment),
  };
}

/**
 * The users an issue can be assigned to, from the app's hook. Only staff
 * are sent the list.
 *
 * @server
 */
export function assigneesFor(viewer: Viewer): Assignee[] {
  return viewer.staff ? assigneeOptions() : [];
}
