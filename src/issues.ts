import { ForbiddenError, NotFoundError, Sql, ValidationError, db, sql } from "@elements/app";
import {
  SEARCH_MAX,
  checkedClientKey,
  checkedEmail,
  checkedId,
  checkedName,
  checkedNumber,
  checkedReason,
  checkedTitle,
  checkedViewer,
  isId,
  typed,
} from "./checks";
import {
  IssuesRequest,
  aboutOf,
  allowed,
  authorize,
  currentUser,
  issuesOptions,
  reportOpened,
  reportStatusChanged,
} from "./configure";
import { KeyedIssue, isTrackingKey, trackingKey } from "./key";
import {
  CLOSE_REASONS,
  ClientKeyTakenError,
  CloseReason,
  CommunityIssuesAction,
  EventKind,
  ISSUE_SOURCES,
  ISSUE_STATUSES,
  ISSUE_VISIBILITIES,
  Issue,
  IssueCounts,
  IssueEvent,
  IssueFilter,
  IssueSource,
  IssueStatus,
  IssueStatusReport,
  IssueVisibility,
  IssueWithLabels,
  Label,
  Mention,
  NewIssue,
  Reference,
  SubmittedIssue,
  Viewer,
  statusName,
  statusTone,
} from "./models";

const NOT_FOUND = "No issue has that number.";

/**
 * The columns of an issue, for a query that reads communityIssues.issues
 * as `i`. The search column is left out: only the database reads it.
 *
 * @server
 */
export function issueColumns(): Sql {
  return sql`
    i.id,
    i.createdAt,
    i.updatedAt,
    i.number::int as number,
    i.title,
    i.body,
    i.status,
    i.closeReason,
    i.closedAt,
    i.closedByUserId,
    i.visibility,
    i.source,
    i.submitterUserId,
    i.submitterName,
    i.submitterEmail,
    i.assigneeUserId,
    i.clientKey,
    i.editedAt,
    i.removedAt,
    i.removedByUserId,
    i.removedReason,
    i.lastActivityAt
  `;
}

/**
 * The condition that holds for the issues a viewer can read, for a query
 * that reads communityIssues.issues as `i`. Staff read every issue. Anyone
 * else reads the public issues, the ones they submitted and the one whose
 * tracking key they hold, and none that was removed. Every query that
 * reads an issue uses this one condition.
 *
 * @server
 */
export function readableBy(viewer: Viewer): Sql {
  const who = checkedViewer(viewer);

  if (who.staff) {
    return sql`true`;
  }

  const theirs: Sql[] = [sql`i.visibility = 'public'`];

  if (who.userId !== null) {
    theirs.push(sql`i.submitterUserId = ${who.userId}`);
  }

  if (who.keyIssueId !== undefined) {
    theirs.push(sql`i.id = ${who.keyIssueId}`);
  }

  return sql`((${sql.join(theirs, sql` or `)}) and i.removedAt is null)`;
}

/**
 * The id of the issue with a number when `key` is that issue's tracking
 * key, and undefined for any other key, for no key, and while the app has
 * set no trackingSecret. The caller puts the id in the viewer's
 * keyIssueId, and readableBy then lets the viewer read that one issue.
 *
 * @server
 */
export function issueIdForKey(number: unknown, key: unknown): string | undefined {
  if (typeof key !== "string" || key === "" || issuesOptions().trackingSecret === "") {
    return undefined;
  }

  const issue = db.query<KeyedIssue>`
    select
      i.id,
      i.number::int as number,
      i.submitterUserId
    from communityIssues.issues i
    where i.number = ${checkedNumber(number)}
  `.first();

  return issue && isTrackingKey(issue, key) ? issue.id : undefined;
}

/**
 * What the authorize hook is told of the issue with a number: the stored
 * row's number, submitter, source and visibility, whoever is asking. The
 * hook is the only reader, and nothing of the row is returned to a page.
 * It is empty for a number no issue has, so the hook is then told of no
 * issue.
 *
 * @server
 */
export function aboutIssue(number: unknown, key?: unknown): Partial<IssuesRequest> {
  let checked: number;

  try {
    checked = checkedNumber(number);
  } catch (err) {
    if (err instanceof NotFoundError) {
      return {};
    }

    throw err;
  }

  const stored = db.query<Pick<Issue, "number" | "submitterUserId" | "source" | "visibility">>`
    select
      i.number::int as number,
      i.submitterUserId,
      i.source,
      i.visibility
    from communityIssues.issues i
    where i.number = ${checked}
  `.first();

  if (!stored) {
    return {};
  }

  const keyIssueId = issueIdForKey(checked, key);

  return keyIssueId === undefined ? aboutOf(stored) : { ...aboutOf(stored), keyIssueId };
}

/* What the hook is told when it is asked about no issue: the request and
   its source, and nothing of a row. */
function aboutNoRow(stored: Partial<IssuesRequest>): Partial<IssuesRequest> {
  const { issueNumber, issue, comment, keyIssueId, ...rest } = stored;

  return rest;
}

/* Whether the issue the hook was told of is one the person can read. The
   hook is asked about Triage only for an issue the person cannot read as
   somebody who is not staff, because staff read every issue. */
function isReadable(about: IssuesRequest): boolean {
  const viewer: Viewer = { userId: about.userId, staff: false };

  if (about.keyIssueId !== undefined) {
    viewer.keyIssueId = about.keyIssueId;
  }

  const readable = !db.query`
    select 1
    from communityIssues.issues i
    where
      i.number = ${about.issueNumber}
      and ${readableBy(viewer)}
  `.empty();

  return readable || allowed(CommunityIssuesAction.Triage, about);
}

/* Asks the hook about each action on a stored issue, in order, and returns
   what it was told last. It returns undefined, and asks no more, when the
   person may not read the issue: the hook refuses them Read of it, or the
   issue is private or removed and they are neither its submitter, the
   holder of its tracking key nor staff. A refusal to a person who can read
   the issue is thrown. */
function authorizeReadable(
  actions: CommunityIssuesAction[],
  stored: Partial<IssuesRequest>,
): IssuesRequest | undefined {
  let about: IssuesRequest | undefined;

  for (const action of actions) {
    try {
      const told = authorize(action, stored);

      if (about === undefined && !isReadable(told)) {
        return undefined;
      }

      about = told;
    } catch (err) {
      if (!(err instanceof ForbiddenError) || about !== undefined) {
        throw err;
      }

      if (action === CommunityIssuesAction.Read) {
        return undefined;
      }

      // The function asks no Read. The refusal is thrown to a person the
      // hook would let read the issue, who can read it.
      const asker: IssuesRequest = { source: IssueSource.Web, probe: false, ...stored, userId: currentUser() };

      if (allowed(CommunityIssuesAction.Read, stored) && isReadable(asker)) {
        throw err;
      }

      return undefined;
    }
  }

  return about;
}

/**
 * Authorizes the actions of a function that was given the number of an
 * issue or the id of a comment, and returns what the hook was told of the
 * last one. `stored` is what aboutIssue or aboutComment read.
 *
 * A person who may not read the issue is answered exactly as for a number
 * no issue has: the hook is asked about each of `whenMissing` with no row,
 * so a person it refuses the action gets its ForbiddenError for every
 * number, and anyone else gets a NotFoundError with the text `missing`. A
 * person who can read the issue and is refused an action gets the
 * ForbiddenError.
 *
 * @server
 */
export function authorizeIssue(
  actions: CommunityIssuesAction[],
  stored: Partial<IssuesRequest>,
  missing: string = NOT_FOUND,
  whenMissing: CommunityIssuesAction[] = actions,
): IssuesRequest {
  if (stored.issue !== undefined) {
    const about = authorizeReadable(actions, stored);

    if (about !== undefined) {
      return about;
    }
  }

  const noRow = aboutNoRow(stored);

  for (const action of whenMissing) {
    authorize(action, noRow);
  }

  throw new NotFoundError(missing);
}

/* The number of an issue's comments that are not removed. */
function commentCountSql(): Sql {
  return sql`(
    select count(*)
    from communityIssues.comments c
    where
      c.issueId = i.id
      and c.removedAt is null
  )::int`;
}

/* The labels of each issue, by the issue's id, in name order. */
function labelsOf(issueIds: string[]): Map<string, Label[]> {
  const byIssue = new Map<string, Label[]>();

  if (issueIds.length === 0) {
    return byIssue;
  }

  const rows = db.query<Label & { issueId: string }>`
    select
      il.issueId,
      l.id,
      l.createdAt,
      l.updatedAt,
      l.name,
      l.color,
      l.description
    from communityIssues.issueLabels il
    join communityIssues.labels l on l.id = il.labelId
    where il.issueId = any(${issueIds}::uuid[])
    order by lower(l.name)
  `.all();

  for (const row of rows) {
    const { issueId, ...label } = row;

    byIssue.set(issueId, [...(byIssue.get(issueId) ?? []), label]);
  }

  return byIssue;
}

function withLabels(rows: Array<Issue & { commentCount: number }>): IssueWithLabels[] {
  const labels = labelsOf(rows.map((row) => row.id));

  return rows.map((row) => ({ ...row, labels: labels.get(row.id) ?? [] }));
}

/* The issue with a number, when the viewer can read it. `lock` holds the
   row until the transaction ends, so two changes to one issue run one
   after the other. */
function readIssue(number: unknown, viewer: Viewer, lock: boolean = false): Issue {
  const checked = checkedNumber(number);

  return db.query<Issue>`
    select ${issueColumns()}
    from communityIssues.issues i
    where
      i.number = ${checked}
      and ${readableBy(viewer)}
    ${lock ? sql`for update` : sql``}
  `.firstOrThrow(NOT_FOUND);
}

/**
 * The issue with a number, with its labels and the count of its comments.
 * It throws a NotFoundError when no issue has the number, and when the
 * issue is private or removed and the viewer cannot read it.
 *
 * @server
 */
export function findIssue(number: number | string, viewer: Viewer): IssueWithLabels {
  const checked = checkedNumber(number);

  const rows = db.query<Issue & { commentCount: number }>`
    select
      ${issueColumns()},
      ${commentCountSql()} as commentCount
    from communityIssues.issues i
    where
      i.number = ${checked}
      and ${readableBy(viewer)}
  `.all();

  if (rows.length === 0) {
    throw new NotFoundError(NOT_FOUND);
  }

  return withLabels(rows)[0];
}

/* The where clause of an issue filter, without the open and status parts. */
function filterSql(filter: IssueFilter, viewer: Viewer): Sql {
  const filters: Sql[] = [readableBy(viewer)];

  if (filter.labelId !== undefined) {
    filters.push(sql`exists (
      select 1
      from communityIssues.issueLabels il
      where
        il.issueId = i.id
        and il.labelId = ${checkedId(filter.labelId, "A label")}
    )`);
  }

  if (filter.assigneeUserId !== undefined) {
    filters.push(sql`i.assigneeUserId = ${checkedId(filter.assigneeUserId, "An assignee")}`);
  }

  if (filter.submitterUserId !== undefined) {
    filters.push(sql`i.submitterUserId = ${checkedId(filter.submitterUserId, "A submitter")}`);
  }

  // The words searched for are the first SEARCH_MAX characters typed.
  const text = typed(typeof filter.text === "string" ? filter.text.slice(0, SEARCH_MAX) : null);

  if (text !== null) {
    filters.push(sql`i.search @@ websearch_to_tsquery('english', ${text})`);
  }

  return sql.join(filters, sql` and `);
}

/* The open and status parts of an issue filter. */
function stateSql(filter: IssueFilter): Sql {
  const filters: Sql[] = [sql`true`];

  if (filter.open === true) {
    filters.push(sql`i.status not in ('resolved', 'closed')`);
  }

  if (filter.open === false) {
    filters.push(sql`i.status in ('resolved', 'closed')`);
  }

  if (filter.status !== undefined) {
    if (!ISSUE_STATUSES.includes(filter.status)) {
      throw new ValidationError("That is not a status of an issue.");
    }

    filters.push(sql`i.status = ${filter.status}`);
  }

  return sql.join(filters, sql` and `);
}

/**
 * The issues that pass a filter and that the viewer can read, the last
 * active first, each with its labels and the count of its comments.
 *
 * @server
 */
export function listIssues(filter: IssueFilter, viewer: Viewer): IssueWithLabels[] {
  const limit = Math.min(Math.max(Math.floor(filter.limit ?? issuesOptions().pageSize), 1), 200);
  const offset = Math.max(Math.floor(filter.offset ?? 0), 0);

  const rows = db.query<Issue & { commentCount: number }>`
    select
      ${issueColumns()},
      ${commentCountSql()} as commentCount
    from communityIssues.issues i
    where
      ${filterSql(filter, viewer)}
      and ${stateSql(filter)}
    order by
      i.lastActivityAt desc,
      i.number desc
    limit ${limit}::int
    offset ${offset}::int
  `.all();

  return withLabels(rows);
}

/**
 * How many issues pass a filter, counted apart as open and as resolved or
 * closed. The filter's own open and status fields are not applied, so a
 * list page shows both counts beside its two tabs.
 *
 * @server
 */
export function countIssues(filter: IssueFilter, viewer: Viewer): IssueCounts {
  return db.query<IssueCounts>`
    select
      (count(*) filter (where i.status not in ('resolved', 'closed')))::int as open,
      (count(*) filter (where i.status in ('resolved', 'closed')))::int as closed
    from communityIssues.issues i
    where ${filterSql(filter, viewer)}
  `.firstOrThrow();
}

/* What a new issue will hold: the input, checked. */
function checkedIssue(input: NewIssue) {
  const title = checkedTitle(input.title);
  const body = typeof input.body === "string" ? input.body.trim() : "";
  const visibility = input.visibility ?? issuesOptions().defaultVisibility;
  const source = input.source ?? IssueSource.Web;
  const submitterUserId = input.submitterUserId ?? null;
  const submitterEmail = checkedEmail(input.submitterEmail);
  const clientKey = checkedClientKey(input.clientKey);

  if (body.length > 100000) {
    throw new ValidationError("An issue is 100,000 characters at most.");
  }

  if (!ISSUE_VISIBILITIES.includes(visibility)) {
    throw new ValidationError("An issue is public or private.");
  }

  if (!ISSUE_SOURCES.includes(source)) {
    throw new ValidationError("An issue's source is web, api, email or agent.");
  }

  if (submitterUserId !== null && !isId(submitterUserId)) {
    throw new ValidationError("A submitter needs an id, a UUID.");
  }

  if (submitterUserId === null && submitterEmail === null) {
    throw new ValidationError("An issue needs a signed-in submitter or an email address.");
  }

  return {
    title,
    body,
    visibility,
    source,
    submitterUserId,
    submitterName: checkedName(input.submitterName),
    submitterEmail,
    clientKey,
    labelIds: (input.labelIds ?? []).map((id) => checkedId(id, "A label")),
  };
}

/**
 * Submits an issue and returns its row. It checks no access: the caller has
 * decided the submitter may file it. The app's onOpened hook is called in
 * the same transaction, so a throw in the hook leaves no issue.
 *
 * @server
 */
export function openIssue(input: NewIssue): Issue {
  const added = checkedIssue(input);

  return db.tx(() => {
    const issue = db.query<Issue>`
      insert into communityIssues.issues as i (
        title,
        body,
        visibility,
        source,
        submitterUserId,
        submitterName,
        submitterEmail,
        clientKey
      ) values (
        ${added.title},
        ${added.body},
        ${added.visibility},
        ${added.source},
        ${added.submitterUserId},
        ${added.submitterName},
        ${added.submitterEmail},
        ${added.clientKey}
      )
      returning ${issueColumns()}
    `.firstOrThrow();

    for (const labelId of new Set(added.labelIds)) {
      db.query`
        insert into communityIssues.issueLabels (
          issueId,
          labelId
        ) values (
          ${issue.id},
          ${labelId}
        )
      `;
    }

    reportOpened(issue);

    return issue;
  });
}

/**
 * Submits an issue for a program or an agent, and returns its number, its
 * status and its tracking key, which is "" for an issue that has none. With
 * a clientKey, a second call with the same key returns the first issue and
 * files nothing, so a caller that sends a submission again after a timeout
 * never files a duplicate. It checks no access.
 *
 * @server
 */
export function submitIssue(input: NewIssue): SubmittedIssue {
  const filed = fileIssue(input);

  return submitted(filed.issue, filed.created);
}

/** The row submitIssue filed or found, and whether it was filed by this call. */
export interface FiledIssue {
  issue: Issue;
  created: boolean;
}

/**
 * Files the issue submitIssue is given, or finds the first issue filed
 * with the same clientKey, and returns the row. The first issue is returned
 * only to the caller that filed it:
 *
 * - a user's issue, to the same user id;
 * - an issue filed with no user, to a caller with no user that repeats its
 *   own request: the same source and the same submitter address it gave
 *   when it filed the issue. An address alone names nobody, so an issue
 *   filed another way, such as from the form or with another source, is
 *   not returned for its address.
 *
 * Any other caller gets ClientKeyTakenError, which says nothing of the
 * issue that has the key.
 *
 * @server
 */
export function fileIssue(input: NewIssue): FiledIssue {
  const clientKey = checkedClientKey(input.clientKey);
  const userId = input.submitterUserId ?? null;
  const email = userId === null ? checkedEmail(input.submitterEmail) : null;
  const source = input.source ?? IssueSource.Web;

  return db.tx(() => {
    if (clientKey !== null) {
      // Two submissions with one key wait for each other here, so the
      // second one finds the issue the first one filed.
      db.query`select pg_advisory_xact_lock(hashtext(${`communityIssues:${clientKey}`}))`;

      const filed = db.query<Issue>`
        select ${issueColumns()}
        from communityIssues.issues i
        where i.clientKey = ${clientKey}
      `.first();

      if (filed) {
        const same = filed.submitterUserId !== null
          ? filed.submitterUserId === userId
          : userId === null && email !== null && filed.submitterEmail === email && filed.source === source;

        if (!same) {
          throw new ClientKeyTakenError();
        }

        return { issue: filed, created: false };
      }
    }

    return { issue: openIssue(input), created: true };
  });
}

/**
 * What submitIssue returns for an issue.
 *
 * @server
 */
export function submitted(issue: Issue, created: boolean): SubmittedIssue {
  return {
    number: issue.number,
    key: trackingKey(issue),
    status: issue.status,
    created,
  };
}

/**
 * Where an issue stands: its status, when it was opened, when it last
 * changed and how many comments it has. It throws a NotFoundError for an
 * issue the viewer cannot read.
 *
 * @server
 */
export function issueStatus(number: number | string, viewer: Viewer): IssueStatusReport {
  const issue = findIssue(number, viewer);

  return {
    number: issue.number,
    title: issue.title,
    status: issue.status,
    statusName: statusName(issue.status),
    closeReason: issue.closeReason,
    createdAt: issue.createdAt,
    lastActivityAt: issue.lastActivityAt,
    commentCount: issue.commentCount,
  };
}

/** The fields of an event that its kind fills. */
interface EventFields {
  fromStatus?: IssueStatus;
  toStatus?: IssueStatus;
  closeReason?: CloseReason | null;
  labelId?: string;
  assigneeUserId?: string;
  mentionTitle?: string;
  mentionUrl?: string;
}

/**
 * Adds an event to an issue and moves the issue's lastActivityAt to now.
 * The caller is inside a `db.tx()`, so the two writes commit together.
 *
 * @server
 */
export function addEvent(issueId: string, kind: EventKind, actorUserId: string | null, fields: EventFields): void {
  db.query`
    insert into communityIssues.events (
      issueId,
      kind,
      actorUserId,
      fromStatus,
      toStatus,
      closeReason,
      labelId,
      assigneeUserId,
      mentionTitle,
      mentionUrl
    ) values (
      ${issueId},
      ${kind},
      ${actorUserId},
      ${fields.fromStatus ?? null},
      ${fields.toStatus ?? null},
      ${fields.closeReason ?? null},
      ${fields.labelId ?? null},
      ${fields.assigneeUserId ?? null},
      ${fields.mentionTitle ?? null},
      ${fields.mentionUrl ?? null}
    )
  `;

  touchActivity(issueId);
}

/**
 * Sets an issue's lastActivityAt to the time on the clock. The lists sort
 * by the column, so every function that adds a comment or an event calls
 * this in the same transaction. It reads the clock and not now(), which is
 * the time the transaction began, so two changes in one transaction keep
 * their order.
 *
 * @server
 */
export function touchActivity(issueId: string): void {
  db.query`
    update communityIssues.issues
    set lastActivityAt = clock_timestamp()
    where id = ${issueId}
  `;
}

/**
 * Moves an issue to a status and records the change as an event with who
 * made it. A status of closed takes a close reason, completed when none is
 * given. Setting the status an issue already has changes nothing. The
 * app's onStatusChanged hook, and onClosed for a close, are called in the
 * same transaction. The actor is the viewer's user.
 *
 * @server
 */
export function setStatus(
  number: number | string,
  status: IssueStatus,
  viewer: Viewer,
  closeReason: CloseReason | null = null,
): Issue {
  if (!ISSUE_STATUSES.includes(status)) {
    throw new ValidationError("That is not a status of an issue.");
  }

  if (closeReason !== null && !CLOSE_REASONS.includes(closeReason)) {
    throw new ValidationError("That is not a reason to close an issue.");
  }

  const who = checkedViewer(viewer);
  const closing = status === IssueStatus.Closed;
  const reason = closing ? closeReason ?? CloseReason.Completed : null;

  return db.tx(() => {
    const stored = readIssue(number, who, true);

    if (stored.status === status) {
      return stored;
    }

    db.query`
      update communityIssues.issues
      set
        status = ${status},
        closeReason = ${reason},
        closedAt = ${closing ? sql`now()` : sql`null`},
        closedByUserId = ${closing ? who.userId : null}
      where id = ${stored.id}
    `;

    addEvent(stored.id, EventKind.StatusChanged, who.userId, {
      fromStatus: stored.status,
      toStatus: status,
      closeReason: reason,
    });

    const issue = readIssue(stored.number, { userId: null, staff: true });

    reportStatusChanged(issue, stored.status, who.userId);

    return issue;
  });
}

/**
 * Closes an issue with a reason. See setStatus.
 *
 * @server
 */
export function closeIssue(number: number | string, reason: CloseReason, viewer: Viewer): Issue {
  return setStatus(number, IssueStatus.Closed, viewer, reason);
}

/**
 * Moves a resolved or closed issue back to open. See setStatus.
 *
 * @server
 */
export function reopenIssue(number: number | string, viewer: Viewer): Issue {
  return setStatus(number, IssueStatus.Open, viewer);
}

/**
 * Gives an issue exactly the labels named, and records each label added
 * and each label removed as an event. It returns the issue's labels.
 *
 * @server
 */
export function setLabels(number: number | string, labelIds: string[], viewer: Viewer): Label[] {
  const who = checkedViewer(viewer);
  const wanted = [...new Set(labelIds.map((id) => checkedId(id, "A label")))];

  return db.tx(() => {
    const issue = readIssue(number, who, true);

    const had = db.query<{ labelId: string }>`
      select il.labelId
      from communityIssues.issueLabels il
      where il.issueId = ${issue.id}
    `.all().map((row) => row.labelId);

    for (const labelId of had.filter((id) => !wanted.includes(id))) {
      db.query`
        delete from communityIssues.issueLabels
        where
          issueId = ${issue.id}
          and labelId = ${labelId}
      `;

      addEvent(issue.id, EventKind.LabelRemoved, who.userId, { labelId });
    }

    for (const labelId of wanted.filter((id) => !had.includes(id))) {
      const label = db.query<{ id: string }>`
        select l.id
        from communityIssues.labels l
        where l.id = ${labelId}
      `.first();

      if (!label) {
        throw new ValidationError("No label has that id.");
      }

      db.query`
        insert into communityIssues.issueLabels (
          issueId,
          labelId
        ) values (
          ${issue.id},
          ${labelId}
        )
      `;

      addEvent(issue.id, EventKind.LabelAdded, who.userId, { labelId });
    }

    return labelsOf([issue.id]).get(issue.id) ?? [];
  });
}

/**
 * Assigns an issue to a user, or to nobody with null, and records the
 * change as events: unassigned for the user it was taken from, assigned
 * for the user it was given to.
 *
 * @server
 */
export function assign(number: number | string, assigneeUserId: string | null, viewer: Viewer): Issue {
  const who = checkedViewer(viewer);
  const next = assigneeUserId === null || assigneeUserId === "" ? null : checkedId(assigneeUserId, "An assignee");

  return db.tx(() => {
    const stored = readIssue(number, who, true);

    if (stored.assigneeUserId === next) {
      return stored;
    }

    db.query`
      update communityIssues.issues
      set assigneeUserId = ${next}
      where id = ${stored.id}
    `;

    if (stored.assigneeUserId !== null) {
      addEvent(stored.id, EventKind.Unassigned, who.userId, { assigneeUserId: stored.assigneeUserId });
    }

    if (next !== null) {
      addEvent(stored.id, EventKind.Assigned, who.userId, { assigneeUserId: next });
    }

    return readIssue(stored.number, { userId: null, staff: true });
  });
}

/**
 * Makes an issue public or private.
 *
 * @server
 */
export function setVisibility(number: number | string, visibility: IssueVisibility, viewer: Viewer): Issue {
  if (!ISSUE_VISIBILITIES.includes(visibility)) {
    throw new ValidationError("An issue is public or private.");
  }

  return db.tx(() => {
    const stored = readIssue(number, viewer, true);

    db.query`
      update communityIssues.issues
      set visibility = ${visibility}
      where id = ${stored.id}
    `;

    return readIssue(stored.number, { userId: null, staff: true });
  });
}

/**
 * Changes the title and the body of an issue and sets its editedAt.
 *
 * @server
 */
export function editIssue(number: number | string, input: { title: string; body: string }, viewer: Viewer): Issue {
  const title = checkedTitle(input?.title);
  const body = typeof input?.body === "string" ? input.body.trim() : "";

  if (body.length > 100000) {
    throw new ValidationError("An issue is 100,000 characters at most.");
  }

  return db.tx(() => {
    const stored = readIssue(number, viewer, true);

    db.query`
      update communityIssues.issues
      set
        title = ${title},
        body = ${body},
        editedAt = now()
      where id = ${stored.id}
    `;

    return readIssue(stored.number, { userId: null, staff: true });
  });
}

/**
 * Removes an issue: it stays in the database and only staff can read it.
 * The viewer's user is recorded as the one who removed it, with the reason.
 *
 * @server
 */
export function removeIssue(number: number | string, reason: string | null, viewer: Viewer): Issue {
  const who = checkedViewer(viewer);

  return db.tx(() => {
    const stored = readIssue(number, who, true);

    db.query`
      update communityIssues.issues
      set
        removedAt = now(),
        removedByUserId = ${who.userId},
        removedReason = ${checkedReason(reason)}
      where id = ${stored.id}
    `;

    return readIssue(stored.number, { userId: null, staff: true });
  });
}

/**
 * Puts a removed issue back.
 *
 * @server
 */
export function restoreIssue(number: number | string, viewer: Viewer): Issue {
  return db.tx(() => {
    const stored = readIssue(number, viewer, true);

    db.query`
      update communityIssues.issues
      set
        removedAt = null,
        removedByUserId = null,
        removedReason = null
      where id = ${stored.id}
    `;

    return readIssue(stored.number, { userId: null, staff: true });
  });
}

/**
 * The events of an issue, the oldest first: every change of status, label
 * and assignee, and every mention, with who made it and when.
 *
 * @server
 */
export function listEvents(number: number | string, viewer: Viewer): IssueEvent[] {
  const issue = readIssue(number, viewer);

  return db.query<IssueEvent>`
    select
      e.id,
      e.createdAt,
      e.issueId,
      e.kind,
      e.actorUserId,
      e.fromStatus,
      e.toStatus,
      e.closeReason,
      e.labelId,
      l.name as labelName,
      l.color as labelColor,
      e.assigneeUserId,
      e.mentionTitle,
      e.mentionUrl
    from communityIssues.events e
    left join communityIssues.labels l on l.id = e.labelId
    where e.issueId = ${issue.id}
    order by
      e.createdAt,
      e.id
  `.all();
}

/**
 * An issue as another package's page shows a mention of it: its number,
 * its title and its status in words. The app adds the address of the
 * issue's page from its own route. It returns null for a
 * number no issue has, and for a private or removed issue the viewer
 * cannot read, so the title of a private issue is never shown to someone
 * who could not open it.
 *
 * @server
 */
export function referenceFor(number: number | string, viewer: Viewer): Reference | null {
  let issue: Issue;

  try {
    issue = readIssue(number, viewer);
  } catch (err) {
    if (err instanceof NotFoundError) {
      return null;
    }

    throw err;
  }

  return {
    token: `#${issue.number}`,
    number: issue.number,
    title: issue.title,
    state: statusName(issue.status),
    variant: statusTone(issue.status),
  };
}

/**
 * Records on an issue's timeline that a page mentions it, such as a
 * discussion thread whose text has "#12". An issue records one mention for
 * each address, so calling it again for the same page adds nothing. It
 * returns whether a mention was added, and false when no issue has the
 * number. It reads the issue as staff do: the mention is shown only to
 * people who can read the issue. The address must be a path of the app
 * or an http or https address.
 *
 * @server
 */
export function noteMention(number: number | string, mention: Mention): boolean {
  const title = typed(mention.title);
  const url = typed(mention.url);
  const byUserId = isId(mention.byUserId) ? mention.byUserId : null;

  if (title === null || url === null) {
    throw new ValidationError("A mention needs a title and an address.");
  }

  // The address becomes a link on the issue's page, so it is a path of the
  // app or a web address and nothing a browser would run. A browser reads
  // a backslash as a slash and drops a tab or a line break, so a path
  // with one could open another site, and no address holds one.
  if (!/^(https?:\/\/|\/(?![\/\\]))[^\s\\\u0000-\u001f\u007f]*$/i.test(url)) {
    throw new ValidationError("A mention's address starts with / or with https://.");
  }

  return db.tx(() => {
    let issue: Issue;

    try {
      issue = readIssue(number, { userId: null, staff: true }, true);
    } catch (err) {
      if (err instanceof NotFoundError) {
        return false;
      }

      throw err;
    }

    const noted = db.query<{ id: string }>`
      select e.id
      from communityIssues.events e
      where
        e.issueId = ${issue.id}
        and e.kind = 'mentionedIn'
        and e.mentionUrl = ${url}
    `.first();

    if (noted) {
      return false;
    }

    addEvent(issue.id, EventKind.MentionedIn, byUserId, { mentionTitle: title, mentionUrl: url });

    return true;
  });
}
