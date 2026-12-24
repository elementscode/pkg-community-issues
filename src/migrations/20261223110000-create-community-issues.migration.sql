-- create community issues
--
-- An issue tracker in its own schema, for bugs, requests and customer
-- support. communityIssues.issues is one issue a person, a program or an
-- agent submitted. communityIssues.comments is a reply on an issue.
-- communityIssues.events is every change to an issue: its status, its
-- labels, its assignee and each mention of it elsewhere, with who made the
-- change and when. communityIssues.labels are the labels staff give issues,
-- and communityIssues.issueLabels says which issue has which label.
--
-- A column that ends in At is an instant. A column that ends in UserId is
-- the id of a row in the app's own users table. The users are not this
-- package's, so those columns are plain ids and not foreign keys. No count
-- is stored: the queries that read an issue count its comments.
--
-- Every statement can run twice without error, and names only the
-- communityIssues schema.

create schema if not exists communityIssues;

create or replace function communityIssues.touchUpdatedAt()
returns trigger
language plpgsql
as $$
begin
  new.updatedAt = now();
  return new;
end;
$$;

create table if not exists communityIssues.issues (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),

  -- The number people call an issue by: #12. It comes from the column's own
  -- sequence, so two issues never share one.
  number bigint generated always as identity,
  title text not null,

  -- Markdown, stored as typed. It is rendered when a page shows it.
  body text not null,

  -- open is waiting for staff. inProgress is being worked on.
  -- waitingOnCustomer is waiting for an answer from the submitter. resolved
  -- is answered or fixed. closed is finished, and has a closeReason. The
  -- list is the values of IssueStatus in src/models.ts.
  status text not null default 'open' constraint issuesStatusCheck check (
    status in ('open', 'inProgress', 'waitingOnCustomer', 'resolved', 'closed')
  ),

  -- Why an issue was closed. The list is the values of CloseReason in
  -- src/models.ts.
  closeReason text constraint issuesCloseReasonCheck check (
    closeReason in ('completed', 'notPlanned', 'duplicate')
  ),

  closedAt timestamptz,

  -- The user who closed it. Null when it was closed with no signed-in user,
  -- as the JSON routes can.
  closedByUserId uuid,

  -- public is readable by everyone the app lets read issues. private is
  -- readable by its submitter and by staff only. The list is the values of
  -- IssueVisibility in src/models.ts.
  visibility text not null constraint issuesVisibilityCheck check (
    visibility in ('public', 'private')
  ),

  -- How the issue arrived: typed into a page, posted to the JSON routes by
  -- another system, read from an email, or filed by an agent. The list is
  -- the values of IssueSource in src/models.ts.
  source text not null default 'web' constraint issuesSourceCheck check (
    source in ('web', 'api', 'email', 'agent')
  ),

  -- Who submitted it. A signed-in person is a userId. Anyone else is an
  -- email address, with a name when one was given.
  submitterUserId uuid,
  submitterName text,
  submitterEmail text,

  -- The user working on it. Null is nobody.
  assigneeUserId uuid,

  -- A key the submitting program chose. A second submission with the same
  -- key returns the first issue and files nothing.
  clientKey text,
  editedAt timestamptz,

  -- A removed issue is hidden from everyone but staff. Its row stays.
  removedAt timestamptz,
  removedByUserId uuid,
  removedReason text,

  -- When the issue was opened, last commented on or last changed. It is
  -- stored because the lists sort by it and show it as the last update. The
  -- function that adds a comment or an event sets it in the same
  -- transaction.
  lastActivityAt timestamptz not null default now(),

  -- The words of the title and the body, for full-text search.
  search tsvector generated always as (
    to_tsvector('english', title || ' ' || body)
  ) stored,

  constraint issuesNumber unique (number),
  constraint issuesTitleGiven check (btrim(title) <> ''),
  constraint issuesTitleLength check (char_length(title) <= 300),
  constraint issuesBodyLength check (char_length(body) <= 100000),
  constraint issuesSubmitter check (submitterUserId is not null or submitterEmail is not null),
  constraint issuesSubmitterNameGiven check (btrim(submitterName) <> ''),
  constraint issuesSubmitterEmailGiven check (submitterEmail like '%_@_%'),
  constraint issuesClientKeyGiven check (btrim(clientKey) <> ''),
  constraint issuesClosed check ((status = 'closed') = (closedAt is not null)),
  constraint issuesCloseReason check ((status = 'closed') = (closeReason is not null)),
  constraint issuesClosedBy check (closedByUserId is null or status = 'closed'),
  constraint issuesRemovedBy check (removedByUserId is null or removedAt is not null),
  constraint issuesRemovedReason check (removedReason is null or removedAt is not null),
  constraint issuesRemovedReasonGiven check (btrim(removedReason) <> '')
);

create unique index if not exists issuesClientKey
  on communityIssues.issues (clientKey)
  where clientKey is not null;

create index if not exists issuesStatus on communityIssues.issues (status);

create index if not exists issuesVisibility on communityIssues.issues (visibility);

create index if not exists issuesSubmitterUserId on communityIssues.issues (submitterUserId);

create index if not exists issuesAssigneeUserId on communityIssues.issues (assigneeUserId);

create index if not exists issuesLastActivityAt on communityIssues.issues (lastActivityAt desc);

create index if not exists issuesRemovedAt on communityIssues.issues (removedAt);

create index if not exists issuesSearch on communityIssues.issues using gin (search);

create or replace trigger issuesTouchUpdatedAt
  before update on communityIssues.issues
  for each row execute function communityIssues.touchUpdatedAt();

create table if not exists communityIssues.labels (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),

  name text not null,

  -- The color of a label, as the name of an @elements/ui badge variant. The
  -- list is the values of LabelColor in src/models.ts.
  color text not null default 'neutral' constraint labelsColorCheck check (
    color in ('neutral', 'info', 'success', 'warning', 'danger', 'accent')
  ),

  description text,

  constraint labelsNameGiven check (btrim(name) <> '' and name = btrim(name)),
  constraint labelsNameLength check (char_length(name) <= 50),
  constraint labelsDescriptionGiven check (btrim(description) <> '')
);

-- One label of a name, whatever its capitals.
create unique index if not exists labelsName on communityIssues.labels (lower(name));

create or replace trigger labelsTouchUpdatedAt
  before update on communityIssues.labels
  for each row execute function communityIssues.touchUpdatedAt();

-- Which issue has which label. A row is part of its issue and of its label,
-- so deleting either deletes the row.
create table if not exists communityIssues.issueLabels (
  issueId uuid not null references communityIssues.issues (id) on delete cascade,
  labelId uuid not null references communityIssues.labels (id) on delete cascade,
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),

  primary key (issueId, labelId)
);

create index if not exists issueLabelsLabelId on communityIssues.issueLabels (labelId);

create or replace trigger issueLabelsTouchUpdatedAt
  before update on communityIssues.issueLabels
  for each row execute function communityIssues.touchUpdatedAt();

create table if not exists communityIssues.comments (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),

  -- A comment is part of its issue.
  issueId uuid not null references communityIssues.issues (id) on delete cascade,

  -- Who wrote it, as on an issue: a userId, or an email address.
  authorUserId uuid,
  authorName text,
  authorEmail text,

  -- Markdown, stored as typed.
  body text not null,

  -- How the comment arrived, as on an issue. The list is the values of
  -- IssueSource in src/models.ts.
  source text not null default 'web' constraint commentsSourceCheck check (
    source in ('web', 'api', 'email', 'agent')
  ),

  editedAt timestamptz,

  -- A removed comment keeps its place in the issue and shows as removed.
  removedAt timestamptz,
  removedByUserId uuid,
  removedReason text,

  constraint commentsBodyGiven check (btrim(body) <> ''),
  constraint commentsBodyLength check (char_length(body) <= 50000),
  constraint commentsAuthor check (authorUserId is not null or authorEmail is not null),
  constraint commentsAuthorNameGiven check (btrim(authorName) <> ''),
  constraint commentsAuthorEmailGiven check (authorEmail like '%_@_%'),
  constraint commentsRemovedBy check (removedByUserId is null or removedAt is not null),
  constraint commentsRemovedReason check (removedReason is null or removedAt is not null),
  constraint commentsRemovedReasonGiven check (btrim(removedReason) <> '')
);

create index if not exists commentsIssueId on communityIssues.comments (issueId, createdAt);

create index if not exists commentsAuthorUserId on communityIssues.comments (authorUserId);

create or replace trigger commentsTouchUpdatedAt
  before update on communityIssues.comments
  for each row execute function communityIssues.touchUpdatedAt();

-- One change to an issue. Each kind fills its own columns and leaves the
-- others null, and the checks below hold that.
create table if not exists communityIssues.events (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),

  -- An event is part of its issue.
  issueId uuid not null references communityIssues.issues (id) on delete cascade,

  -- What the event records. The list is the values of EventKind in
  -- src/models.ts.
  kind text not null constraint eventsKindCheck check (
    kind in ('statusChanged', 'labelAdded', 'labelRemoved', 'assigned', 'unassigned', 'mentionedIn')
  ),

  -- The user who made the change. Null when no signed-in user did, as a
  -- change through the JSON routes.
  actorUserId uuid,

  -- statusChanged: the status before and after, and the reason when the new
  -- status is closed. The two lists are the values of IssueStatus and of
  -- CloseReason in src/models.ts.
  fromStatus text constraint eventsFromStatusCheck check (
    fromStatus in ('open', 'inProgress', 'waitingOnCustomer', 'resolved', 'closed')
  ),

  toStatus text constraint eventsToStatusCheck check (
    toStatus in ('open', 'inProgress', 'waitingOnCustomer', 'resolved', 'closed')
  ),

  closeReason text constraint eventsCloseReasonCheck check (
    closeReason in ('completed', 'notPlanned', 'duplicate')
  ),

  -- labelAdded and labelRemoved: the label. The event is part of the label's
  -- history, so deleting the label deletes the event.
  labelId uuid references communityIssues.labels (id) on delete cascade,

  -- assigned: the user the issue was given to. unassigned: the user it was
  -- taken from.
  assigneeUserId uuid,

  -- mentionedIn: the title and the address of the page that mentions the
  -- issue, such as a discussion thread.
  mentionTitle text,
  mentionUrl text,

  constraint eventsStatus check (
    (kind = 'statusChanged') = (fromStatus is not null and toStatus is not null)
    and (kind = 'statusChanged' or (fromStatus is null and toStatus is null))
  ),
  constraint eventsStatusDiffers check (fromStatus <> toStatus),
  constraint eventsCloseReason check ((closeReason is not null) = (toStatus is not distinct from 'closed')),
  constraint eventsLabel check (
    (kind = 'labelAdded' or kind = 'labelRemoved') = (labelId is not null)
  ),
  constraint eventsAssignee check (
    (kind = 'assigned' or kind = 'unassigned') = (assigneeUserId is not null)
  ),
  constraint eventsMention check (
    (kind = 'mentionedIn') = (mentionUrl is not null)
    and (kind = 'mentionedIn') = (mentionTitle is not null)
  ),
  constraint eventsMentionGiven check (btrim(mentionUrl) <> '' and btrim(mentionTitle) <> '')
);

create index if not exists eventsIssueId on communityIssues.events (issueId, createdAt);

create index if not exists eventsLabelId on communityIssues.events (labelId);

create or replace trigger eventsTouchUpdatedAt
  before update on communityIssues.events
  for each row execute function communityIssues.touchUpdatedAt();

-- A page mentions an issue once, however many times it is saved.
create unique index if not exists eventsMentionOnce
  on communityIssues.events (issueId, mentionUrl)
  where kind = 'mentionedIn';
