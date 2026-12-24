import { ForbiddenError, NotFoundError, ValidationError, test, assert, equal, throws } from "@elements/app";
import { commentOn, removeComment } from "./comments";
import { assign, closeIssue, noteMention, removeIssue, setLabels, setStatus } from "./issues";
import { CloseReason, IssueStatus, IssueVisibility, LabelColor } from "./models";
import issueLoad from "./pages/issue";
import { Issue } from "./pages/issue/template";
import issuesLoad from "./pages/issues";
import { Issues, listQuery } from "./pages/issues/template";
import labelsLoad from "./pages/labels";
import { Labels } from "./pages/labels/template";
import myIssuesLoad from "./pages/my-issues";
import { MyIssues } from "./pages/my-issues/template";
import newIssueLoad from "./pages/new-issue";
import { NewIssue } from "./pages/new-issue/template";
import { Body } from "./templates/body";
import { StatusSteps } from "./templates/status-steps";
import { imagesAsLinks, issueNumbersIn, statusSteps } from "./models";
import {
  ADA,
  ADA_VIEWER,
  BEN,
  BEN_VIEWER,
  ISSUE_LINKS,
  ISSUES_LINKS,
  LABELS_LINKS,
  MY_ISSUES_LINKS,
  NEW_ISSUE_LINKS,
  RESPONSE,
  SAM,
  STAFF,
  issue,
  label,
  privateIssue,
  request,
  setUp,
} from "./test-data";

/* Every href of a page. */
function links(page: string): string[] {
  return [...page.matchAll(/href=['"]([^'"]*)['"]/g)].map((match) => match[1].replace(/&amp;/g, "&"));
}

/* Checks that every link of a page is one of the addresses the app passed
   in `links` (or one the app gave as data, such as a mention's address),
   or a query or a fragment of the page the browser is on, and that no form
   posts to a path. */
function linksComeFrom(page: string, given: string[]): void {
  const all = links(page);

  assert(all.length > 0, "the page has links");

  for (const href of all) {
    assert(given.includes(href) || href.startsWith("?") || href.startsWith("#"), `${href} is from the app's links`);
  }

  for (const tag of tags(page)) {
    for (const name of ["action", "formaction"]) {
      const target = tag.attributes[name];

      assert(target === undefined || target.startsWith("#"), `a form's ${name} is ${target}`);
    }
  }
}

/* A page as a person reads it in the source: without the comments the
   renderer leaves between pieces of text. */
function clean(page: string): string {
  return page.replace(/<!--.*?-->/g, "");
}

interface Tag {
  name: string;
  attributes: Record<string, string>;
}

/* Every tag of a page with its attributes, read the way a browser reads
   them: an attribute's value runs to its closing quote, so a "<" or an
   "onerror=" inside a quoted value is part of the value and not a tag or an
   attribute. */
function tags(page: string): Tag[] {
  const found: Tag[] = [];
  const source = page.replace(/<!--.*?-->/gs, "");
  let at = 0;

  while (at < source.length) {
    const open = source.indexOf("<", at);

    if (open < 0) {
      break;
    }

    const named = /^<([a-zA-Z][a-zA-Z0-9-]*)/.exec(source.slice(open, open + 40));

    if (!named) {
      at = open + 1;
      continue;
    }

    const tag: Tag = { name: named[1].toLowerCase(), attributes: {} };

    at = open + named[0].length;

    while (at < source.length && source[at] !== ">") {
      const attribute = /^[\s/]*([^\s=>/]+)(?:\s*=\s*(?:'([^']*)'|"([^"]*)"|([^\s>]*)))?/.exec(source.slice(at));

      if (!attribute || attribute[0].length === 0) {
        at++;
        continue;
      }

      tag.attributes[attribute[1].toLowerCase()] = attribute[2] ?? attribute[3] ?? attribute[4] ?? "";
      at += attribute[0].length;
    }

    found.push(tag);
  }

  return found;
}

/* What in a page would run a script a person typed: a script, style,
   frame or object tag, a tag with an event handler, a link or an image to a
   javascript: address. Text that only shows those words is not listed. */
function scripts(page: string): string[] {
  const found: string[] = [];

  for (const tag of tags(page)) {
    if (["script", "style", "iframe", "object", "embed", "base"].includes(tag.name)) {
      found.push(`<${tag.name}>`);
    }

    for (const [name, value] of Object.entries(tag.attributes)) {
      if (name.startsWith("on")) {
        found.push(`<${tag.name} ${name}>`);
      }

      if (["href", "src", "action", "formaction", "xlink:href"].includes(name) && /^\s*(javascript|data|vbscript):/i.test(value)) {
        found.push(`<${tag.name} ${name}=${value}>`);
      }
    }
  }

  return found;
}

function runsNoScript(page: string): void {
  equal(scripts(page), []);
}

const HOSTILE = [
  "<script>alert(1)</script>",
  "<img src=x onerror=alert(1)>",
  "<a href=\"javascript:alert(1)\" onclick=\"alert(1)\">click</a>",
  "[a link](javascript:alert(1))",
  "![an image](javascript:alert(1))",
  "<iframe src=\"https://example.com\"></iframe>",
  "<svg onload=alert(1)></svg>",
  "\"><script>alert(2)</script>",
  "<style>body{display:none}</style>",
  "<div style=\"position:fixed\" onmouseover=\"alert(1)\">hover</div>",
].join("\n\n");

test("pages", () => {
  test("the issues page loads the open issues, the counts and the filters, and every link is from the app's links", () => {
    setUp();

    const csv = issue("Export to CSV drops the last row");
    const login = issue("Cannot sign in after a password reset", { submitterUserId: BEN });
    const done = issue("Typo on the pricing page");
    const bug = label("bug");

    setLabels(csv.number, [bug.id], STAFF);
    commentOn(csv.number, "Same here.", BEN_VIEWER);
    closeIssue(done.number, CloseReason.Completed, STAFF);

    const data = issuesLoad(request(), RESPONSE);

    equal(data.title, "Issues");
    assert(!JSON.stringify(data).includes("/"), "the data holds no address");
    equal(data.filter, { state: "open", label: "", assignee: "", author: "", q: "" });
    equal(data.counts, { open: 2, closed: 1 });
    equal(data.rows.map((row) => row.number), [csv.number, login.number]);
    equal(data.rows[0].submitterName, "Ada Park");
    equal(data.rows[0].commentCount, 1);
    equal(data.rows[0].labels.map((one) => one.name), ["bug"]);
    equal(data.rows[1].submitterName, "Ben Ortiz");
    equal(data.labels.map((one) => one.name), ["bug"]);
    equal([data.signedIn, data.canCreate, data.canTriage], [true, true, false]);
    equal(data.assignees, []);
    equal([data.page, data.pageCount], [1, 1]);

    const page = clean(new Issues({ data, links: ISSUES_LINKS }).toHtml());

    assert(/<h1[^>]*>Issues<\/h1>/.test(page), "the page has its heading");
    assert(page.includes("Export to CSV drops the last row"), "a row has its title");
    assert(page.includes("by Ada Park"), "a row names its submitter");
    assert(page.includes("1 comment"), "a row counts its comments");
    assert(page.includes("New issue"), "a person who may create sees the button");
    assert(links(page).includes(`/desk/i-${csv.number}`), "a row links to its issue");
    assert(links(page).includes("?state=closed#community-issues-list"), "the Closed tab links to the closed issues");
    assert(links(page).includes("?#community-issues-list"), "the Open tab links to the page with no filter");
    assert(links(page).includes("/desk/file"), "the button links to the form");
    assert(links(page).includes("/desk/own"), "a signed-in person sees the link to their own issues");
    assert(!links(page).includes("/desk/tags"), "only staff see the link to the labels");
    assert(page.includes("action='#community-issues-list'"), "the filter form asks for the page the browser is on");
    linksComeFrom(page, [`/desk/i-${csv.number}`, `/desk/i-${login.number}`, "/desk/file", "/desk/own"]);
  });

  test("the issues page shown at a second address links its rows where that page's links say", () => {
    setUp();

    const filed = issue("Export to CSV drops the last row");
    const data = issuesLoad(request(), RESPONSE);

    const portal = clean(new Issues({
      data,
      links: {
        issue: (number: number) => `/account/help/${number}`,
        newIssue: "/account/help/ask",
        myIssues: "/account/help",
        labels: "/account/help",
        signIn: null,
      },
    }).toHtml());

    linksComeFrom(portal, [`/account/help/${filed.number}`, "/account/help/ask", "/account/help"]);
    assert(links(portal).includes(`/account/help/${filed.number}`), "the row links to the portal's page of the issue");
  });

  test("the issues page reads state, label, assignee, author, q and page from the address", () => {
    setUp(SAM, {}, { pageSize: 2 });

    const csv = issue("Export to CSV drops the last row");
    const login = issue("Cannot sign in after a password reset", { submitterUserId: BEN });
    const invoice = issue("Invoice export is slow", { submitterUserId: SAM });
    const done = issue("Typo on the pricing page");
    const bug = label("bug");

    setLabels(login.number, [bug.id], STAFF);
    assign(csv.number, SAM, STAFF);
    closeIssue(done.number, CloseReason.Completed, STAFF);

    const numbers = (query: Record<string, string>) => issuesLoad(request({}, query), RESPONSE).rows.map((row) => row.number);

    equal(numbers({ state: "closed" }), [done.number]);
    equal(numbers({ label: bug.id }), [login.number]);
    equal(numbers({ assignee: SAM }), [csv.number]);
    equal(numbers({ assignee: "me" }), [csv.number]);
    equal(numbers({ author: BEN }), [login.number]);
    equal(numbers({ author: "me" }), [invoice.number]);
    equal(numbers({ q: "export" }), [csv.number, invoice.number]);
    equal(numbers({ q: "export", author: "me" }), [invoice.number]);
    equal(numbers({}), [csv.number, login.number]);
    equal(numbers({ page: "2" }), [invoice.number]);
    equal(numbers({ page: "99" }), [invoice.number]);
    equal(numbers({ page: "x", label: "not-an-id", assignee: "nobody", state: "all" }), [csv.number, login.number]);

    const data = issuesLoad(request({}, { q: " export ", assignee: "nobody", page: "2" }), RESPONSE);

    equal(data.filter, { state: "open", label: "", assignee: "", author: "", q: "export" });
    equal(data.counts, { open: 2, closed: 0 });
    equal([data.page, data.pageCount], [1, 1]);
    equal([data.canTriage, data.assignees.length], [true, 1]);

    const paged = issuesLoad(request(), RESPONSE);
    const page = clean(new Issues({ data: paged, links: ISSUES_LINKS }).toHtml());

    equal([paged.page, paged.pageCount], [1, 2]);
    assert(links(page).includes("?page=2#community-issues-list"), "the pager links to the second page");
    assert(links(page).includes("/desk/tags"), "staff see the link to the labels");
    linksComeFrom(page, [`/desk/i-${csv.number}`, `/desk/i-${login.number}`, "/desk/file", "/desk/own", "/desk/tags"]);

    equal(listQuery({ state: "closed", label: "l", assignee: "me", author: "", q: "a b" }, 3), "?state=closed&label=l&assignee=me&q=a%20b&page=3");
    equal(listQuery({ state: "open", label: "", assignee: "", author: "", q: "" }), "?");
  });

  test("the issues page says when no issue matches", () => {
    setUp(null);

    const empty = issuesLoad(request(), RESPONSE);

    equal([empty.signedIn, empty.rows.length], [false, 0]);
    assert(new Issues({ data: empty, links: ISSUES_LINKS }).toHtml().includes("No issues are open."), "an empty list says so");

    const searched = issuesLoad(request({}, { q: "zebra", author: "me" }), RESPONSE);

    equal(searched.filter.author, "me");
    assert(new Issues({ data: searched, links: ISSUES_LINKS }).toHtml().includes("No issues match these filters."), "an empty search says so");
  });

  test("the issue page loads the issue, its steps and its timeline of comments and events in order", () => {
    setUp();

    const filed = issue("Export to CSV drops the last row", { body: "The file has **99** rows." });
    const bug = label("bug");

    commentOn(filed.number, "Same here.", BEN_VIEWER);
    setStatus(filed.number, IssueStatus.InProgress, STAFF);
    setLabels(filed.number, [bug.id], STAFF);
    assign(filed.number, SAM, STAFF);
    noteMention(filed.number, { title: "CSV tips", url: "/forum/thread", byUserId: BEN });
    commentOn(filed.number, "Fixed in the next release.", STAFF);

    const data = issueLoad(request({ number: String(filed.number) }), RESPONSE);
    const view = data.view;

    equal(data.title, `Export to CSV drops the last row · Issue #${filed.number}`);
    equal(Object.keys(data).sort(), ["assignees", "key", "labels", "signedIn", "title", "view"]);
    equal([view.number, view.title, view.statusName, view.statusTone], [filed.number, filed.title, "In progress", "info"]);
    equal(view.steps.map((step) => step.state), ["done", "current", "todo", "todo"]);
    equal(view.submitter, { name: "Ada Park", avatarUrl: "", badge: "" });
    equal(view.assignee, { name: "Sam Reyes", avatarUrl: "", badge: "Staff" });
    equal(view.labels.map((one) => one.name), ["bug"]);
    equal(view.commentCount, 2);
    equal(view.sourceName, "Website");
    equal([view.canComment, view.canTriage, view.canEdit, view.canClose], [true, false, true, true]);
    equal([data.labels, data.assignees], [[], []]);

    equal(view.timeline.map((item) => `${item.kind}: ${item.person.name} ${item.text}${item.body}${item.badge}${item.linkTitle}`), [
      "comment: Ben Ortiz Same here.",
      "event: Sam Reyes changed the status toIn progress",
      "event: Sam Reyes added the labelbug",
      "event: Sam Reyes assigned this to Sam Reyes",
      "event: Ben Ortiz mentioned this inCSV tips",
      "comment: Sam Reyes Fixed in the next release.",
    ]);
    equal(view.timeline[0].person.avatarUrl, "/avatars/ben.png");
    equal(view.timeline.map((item) => item.canEdit), [false, false, false, false, false, false]);

    const page = clean(new Issue({ data, links: ISSUE_LINKS }).toHtml());

    assert(page.includes("Export to CSV drops the last row"), "the page has the title");
    assert(page.includes(`#${filed.number}`), "the page has the number");
    assert(page.includes("<strong>99</strong>"), "the body is rendered from Markdown");
    assert(page.includes("Waiting on customer") === false, "an issue in progress does not say it waits");
    assert(page.includes("In progress"), "the steps name the status");
    assert(page.includes("aria-current='step'"), "one step is the current one");
    assert(page.includes("Fixed in the next release."), "a comment is shown");
    assert(page.includes("mentioned this in"), "a mention is shown");
    assert(links(page).includes("/forum/thread"), "a mention links to the address the app recorded");
    assert(page.includes("Add a comment"), "a person who may comment sees the box");
    assert(page.includes("Close issue"), "the submitter may close the issue");
    assert(!page.includes("Close as"), "only staff see the status control");
    assert(!page.includes("Remove issue"), "only staff may remove the issue");
    equal(links(page), ["/desk/all", "/forum/thread"]);
    linksComeFrom(page, ["/desk/all", "/forum/thread"]);
  });

  test("the issue page gives staff the controls and an author their own comment's buttons", () => {
    setUp(SAM);

    const filed = issue();
    const bens = commentOn(filed.number, "Same here.", BEN_VIEWER);

    label("bug", LabelColor.Danger);

    const staff = issueLoad(request({ number: String(filed.number) }), RESPONSE);

    equal([staff.view.canTriage, staff.view.canEdit, staff.view.canClose], [true, true, true]);
    equal(staff.view.timeline.map((item) => [item.canEdit, item.canRemove, item.canRestore]), [[true, true, false]]);
    equal(staff.labels.map((one) => one.name), ["bug"]);
    equal(staff.assignees, [{ id: SAM, name: "Sam Reyes" }]);

    const page = clean(new Issue({ data: staff, links: ISSUE_LINKS }).toHtml());

    assert(page.includes("Close as"), "staff see the status control");
    assert(page.includes("Remove issue"), "staff may remove the issue");
    assert(page.includes("Manage labels"), "staff see the link to the labels");
    equal(links(page), ["/desk/all", "/desk/tags"]);

    setUp(BEN);

    const ben = issueLoad(request({ number: String(filed.number) }), RESPONSE);

    equal([ben.view.canTriage, ben.view.canEdit, ben.view.canClose, ben.view.canComment], [false, false, false, true]);
    equal(ben.view.timeline.map((item) => [item.id, item.canEdit, item.canRemove]), [[bens.id, true, true]]);
    assert(!new Issue({ data: ben, links: ISSUE_LINKS }).toHtml().includes("Close issue"), "another customer may not close the issue");
  });

  test("the issue page shows a removed comment as removed and sends none of its text", () => {
    setUp();

    const filed = issue();
    const spam = commentOn(filed.number, "Buy cheap watches today.", BEN_VIEWER);

    commentOn(filed.number, "Thanks.", ADA_VIEWER);
    removeComment(spam.id, "Advertising", STAFF);

    const data = issueLoad(request({ number: String(filed.number) }), RESPONSE);

    equal(data.view.timeline.map((item) => [item.isRemoved, item.body, item.removedReason]), [
      [true, "", ""],
      [false, "Thanks.", ""],
    ]);
    equal(data.view.commentCount, 1);

    const page = clean(new Issue({ data, links: ISSUE_LINKS }).toHtml());

    assert(page.includes("This comment was removed."), "the removed comment keeps its place");
    assert(!page.includes("cheap watches"), "the removed text is not in the page");
    assert(!page.includes("Advertising"), "the reason is for staff");
    assert(!JSON.stringify(data).includes("cheap watches"), "the removed text is not in the data");

    setUp(SAM);

    const staff = issueLoad(request({ number: String(filed.number) }), RESPONSE);

    equal(staff.view.timeline[0].removedReason, "Advertising");
    equal(staff.view.timeline[0].canRestore, true);
    assert(!JSON.stringify(staff).includes("cheap watches"), "staff are not sent the removed text either");
    assert(clean(new Issue({ data: staff, links: ISSUE_LINKS }).toHtml()).includes("Reason: Advertising"), "staff see the reason");
  });

  test("the issue page shows a visitor who is not signed in a box in place of the comment form", () => {
    setUp(null, {
      authorize: (action) => {
        if (action !== 0) {
          throw new ForbiddenError("sign in first");
        }

        return true;
      },
    });

    const filed = issue();
    const data = issueLoad(request({ number: String(filed.number) }), RESPONSE);

    equal([data.signedIn, data.view.canComment, data.view.canClose], [false, false, false]);

    const page = clean(new Issue({ data, links: ISSUE_LINKS }).toHtml());

    assert(page.includes("to add a comment."), "the box says what signing in is for");
    equal(links(page), ["/desk/all", "/enter"], "the box links to the app's sign-in page");
    assert(!page.includes("Write a comment"), "the comment form is not shown");
  });

  test("the issue page throws a NotFoundError for a number no issue has", () => {
    setUp();

    for (const number of ["999999", "abc", "", "1.5", "-1"]) {
      assert(throws(() => issueLoad(request({ number }), RESPONSE)) instanceof NotFoundError, `${number} is not found`);
    }

    assert(throws(() => issueLoad(request(), RESPONSE)) instanceof NotFoundError);
  });

  test("a removed issue is not found for its submitter, and staff see it marked", () => {
    setUp();

    const filed = issue();

    removeIssue(filed.number, "Spam", STAFF);

    assert(throws(() => issueLoad(request({ number: String(filed.number) }), RESPONSE)) instanceof NotFoundError);
    equal(issuesLoad(request(), RESPONSE).rows, []);
    equal(myIssuesLoad(request(), RESPONSE).open.rows, []);

    setUp(SAM);

    const data = issueLoad(request({ number: String(filed.number) }), RESPONSE);
    const page = clean(new Issue({ data, links: ISSUE_LINKS }).toHtml());

    equal([data.view.isRemoved, data.view.removedReason], [true, "Spam"]);
    assert(page.includes("This issue was removed."), "staff see that it was removed");
    assert(page.includes("Put issue back"), "staff may put it back");
    assert(new Issues({ data: issuesLoad(request(), RESPONSE), links: ISSUES_LINKS }).toHtml().includes("Removed"), "the list marks it");
  });

  test("hostile text in an issue, a comment, a label and a name runs no script", () => {
    setUp(SAM, { user: () => ({ name: "<img src=x onerror=alert(3)>", badge: "<script>alert(4)</script>" }) });

    const filed = issue("<script>alert(0)</script> \"><img src=x onerror=alert(0)>", { body: HOSTILE });
    const evil = label("<b onclick=alert(5)>x</b>");

    commentOn(filed.number, HOSTILE, BEN_VIEWER);
    setLabels(filed.number, [evil.id], STAFF);
    noteMention(filed.number, { title: "<script>alert(6)</script>", url: "/t/<script>alert(6)</script>", byUserId: null });
    removeIssue(filed.number, "<script>alert(7)</script>", STAFF);

    const issuePage = new Issue({ data: issueLoad(request({ number: String(filed.number) }), RESPONSE), links: ISSUE_LINKS }).toHtml();
    const listPage = new Issues({ data: issuesLoad(request({}, { q: "<script>alert(8)</script>" }), RESPONSE), links: ISSUES_LINKS }).toHtml();
    const allPage = new Issues({ data: issuesLoad(request(), RESPONSE), links: ISSUES_LINKS }).toHtml();
    const minePage = new MyIssues({ data: myIssuesLoad(request(), RESPONSE), links: MY_ISSUES_LINKS }).toHtml();
    const labelsPage = new Labels({ data: labelsLoad(request(), RESPONSE), links: LABELS_LINKS }).toHtml();
    const body = new Body({ markdown: HOSTILE }).toHtml();

    assert(issuePage.includes("&lt;script>alert(0)&lt;/script>"), "the title is shown as text");
    assert(body.includes("alert(1)"), "the hostile text is still shown as text");
    assert(allPage.includes("&lt;script>alert(0)"), "the list shows the title as text");
    assert(tags(issuePage).length > 20, "the tags of the page are read");
    equal(tags("<a href='javascript:x' onclick=\"y\">").map((tag) => Object.keys(tag.attributes)), [["href", "onclick"]]);
    equal(scripts("<p><img src=x onerror=alert(1)></p>"), ["<img onerror>"]);
    equal(scripts("<a href=' javascript:alert(1)'>x</a>"), ["<a href= javascript:alert(1)>"]);
    equal(scripts("<p>hi</p><script>x</script>"), ["<script>"]);
    equal(scripts("<img alt='<img src=x onerror=alert(1)>'><p>&lt;script>onclick=x</p>"), []);

    for (const page of [issuePage, minePage, labelsPage, body]) {
      runsNoScript(page);
    }

    // The Open and Closed tabs of the list are @elements/ui Tabs, which
    // render one style tag of their own. A style tag a person typed would
    // be a second one.
    for (const page of [listPage, allPage]) {
      equal(scripts(page), ["<style>"]);
    }
  });

  test("a mention's address is a path of the app or a web address, so it cannot run a script", () => {
    setUp();

    const filed = issue();

    for (const url of ["javascript:alert(1)", " JavaScript:alert(1)", "data:text/html,x", "//example.com/x", "thread"]) {
      assert(throws(() => noteMention(filed.number, { title: "A thread", url, byUserId: null })) instanceof ValidationError, url);
    }

    equal(noteMention(filed.number, { title: "A thread", url: "https://example.com/t/1", byUserId: null }), true);
    equal(noteMention(filed.number, { title: "A thread", url: "/discussions/t/1", byUserId: null }), true);

    const page = new Issue({ data: issueLoad(request({ number: String(filed.number) }), RESPONSE), links: ISSUE_LINKS }).toHtml();

    runsNoScript(page);
    equal(links(page).filter((href) => href.includes("/t/1")), ["https://example.com/t/1", "/discussions/t/1"]);
  });

  test("the new issue page loads the default visibility and asks a visitor for a name and an email", () => {
    setUp(ADA, {}, { defaultVisibility: IssueVisibility.Private });

    const data = newIssueLoad(request(), RESPONSE);

    equal(data, { title: "New Issue", signedIn: true, visibility: IssueVisibility.Private });

    const page = clean(new NewIssue({ data, links: NEW_ISSUE_LINKS }).toHtml());

    assert(/<h1[^>]*>New Issue<\/h1>/.test(page), "the page has its heading");
    assert(page.includes("Submit issue"), "the form has its button");
    assert(!page.includes("Your email"), "a signed-in person is not asked for an email");
    equal(links(page), ["/desk/all", "/desk/all"], "the link back and Cancel are the app's issues page");
    linksComeFrom(page, ["/desk/all"]);

    setUp(null);

    const visitor = newIssueLoad(request(), RESPONSE);

    equal([visitor.signedIn, visitor.visibility], [false, IssueVisibility.Public]);
    assert(new NewIssue({ data: visitor, links: NEW_ISSUE_LINKS }).toHtml().includes("Your email"), "a visitor is asked for an email");
  });

  test("the My issues page lists the current user's issues, private ones too, open and closed apart", () => {
    setUp();

    const open = issue("Export to CSV drops the last row");
    const secret = privateIssue("Refund for order 1042");
    const done = issue("Typo on the pricing page");

    issue("Someone else's", { submitterUserId: BEN });
    setStatus(secret.number, IssueStatus.WaitingOnCustomer, STAFF);
    setStatus(done.number, IssueStatus.Resolved, STAFF);

    const data = myIssuesLoad(request(), RESPONSE);

    equal(data.title, "My Issues");
    equal(data.open.rows.map((row) => [row.number, row.statusName, row.isPrivate]), [
      [secret.number, "Waiting on customer", true],
      [open.number, "Open", false],
    ]);
    equal(data.closed.rows.map((row) => [row.number, row.statusName]), [[done.number, "Resolved"]]);
    equal([data.signedIn, data.canCreate], [true, true]);

    const page = clean(new MyIssues({ data, links: MY_ISSUES_LINKS }).toHtml());

    assert(/<h1[^>]*>My Issues<\/h1>/.test(page), "the page has its heading");
    assert(page.includes("Refund for order 1042"), "a private issue of one's own is listed");
    assert(page.includes("Waiting on customer"), "a row has its status");
    assert(page.includes("updated just now"), "a row says when it last changed");
    assert(!page.includes("Someone else"), "another person's issue is not listed");
    assert(page.includes("Resolved and Closed"), "the finished issues have their own list");

    equal(links(page), [
      "/desk/all",
      "/desk/file",
      `/desk/i-${secret.number}`,
      `/desk/i-${open.number}`,
      `/desk/i-${done.number}`,
    ]);

    setUp(SAM);

    equal(myIssuesLoad(request(), RESPONSE).open.rows, []);
  });

  test("the My issues page reads one page of each list, at the page its address names", () => {
    setUp(ADA, {}, { pageSize: 2 });

    const first = issue("First");
    const second = issue("Second");
    const third = issue("Third");
    const done = issue("Done");

    setStatus(done.number, IssueStatus.Resolved, STAFF);

    const one = myIssuesLoad(request(), RESPONSE);

    equal(one.open.rows.map((row) => row.number), [third.number, second.number]);
    equal([one.open.total, one.open.page, one.open.pageCount], [3, 1, 2]);
    equal([one.closed.total, one.closed.page, one.closed.pageCount], [1, 1, 1]);

    const two = myIssuesLoad(request({}, { page: "2", closedPage: "9" }), RESPONSE);

    equal(two.open.rows.map((row) => row.number), [first.number]);
    equal(two.open.page, 2);
    equal([two.closed.page, two.closed.rows.map((row) => row.number)], [1, [done.number]]);

    const page = new MyIssues({ data: one, links: MY_ISSUES_LINKS }).toHtml();

    assert(links(page).includes("?page=2#community-issues-mine-open"), "the list links to its next page");

    linksComeFrom(page, [
      "/desk/all",
      "/desk/file",
      `/desk/i-${second.number}`,
      `/desk/i-${third.number}`,
      `/desk/i-${done.number}`,
    ]);
  });

  test("the My issues page asks a visitor who is not signed in to sign in", () => {
    setUp(null);

    issue();

    const data = myIssuesLoad(request(), RESPONSE);

    equal([data.signedIn, data.open.rows, data.closed.rows], [false, [], []]);

    const page = clean(new MyIssues({ data, links: MY_ISSUES_LINKS }).toHtml());

    assert(page.includes("to see the issues you submitted."), "the page asks the visitor to sign in");
    assert(links(page).includes("/enter"), "the page links to the app's sign-in page");
    linksComeFrom(page, ["/desk/all", "/desk/file", "/enter"]);
  });

  test("the labels page loads every label with its count of issues", () => {
    setUp(SAM);

    const bug = label("bug", LabelColor.Danger);

    label("billing", LabelColor.Info);
    setLabels(issue().number, [bug.id], STAFF);

    const data = labelsLoad(request(), RESPONSE);

    equal(data.title, "Labels");
    equal(data.labels.map((one) => [one.name, one.color, one.issueCount]), [["billing", "info", 0], ["bug", "danger", 1]]);

    const page = clean(new Labels({ data, links: LABELS_LINKS }).toHtml());

    assert(/<h1[^>]*>Labels<\/h1>/.test(page), "the page has its heading");
    assert(page.includes("1 issue"), "a label counts its issues");
    assert(page.includes("Add label"), "the form has its button");
    equal(links(page).length, 3);
    assert(links(page).includes(`/desk/all?label=${bug.id}`), "a label links to the app's issues page with its filter");

    for (const href of links(page)) {
      assert(href === "/desk/all" || href.startsWith("/desk/all?label="), `${href} starts with the app's issues page`);
    }

    setUp(ADA);

    assert(throws(() => labelsLoad(request(), RESPONSE)) instanceof ForbiddenError);
  });

  test("the status steps render one current step with the status's color", () => {
    const page = clean(new StatusSteps({ steps: statusSteps(IssueStatus.WaitingOnCustomer, null) }).toHtml());

    equal((page.match(/aria-current='step'/g) ?? []).length, 1);
    assert(page.includes("is-current is-warning"), "the current step has the color of its status");
    assert(page.includes("Waiting on customer"), "the step names the status");
    assert(page.includes("is-done"), "the step behind is done");
  });

  test("a search of 200,000 characters and a text that names 100,000 issues are read once", () => {
    setUp();

    const filed = issue("Export to CSV drops the last row");
    const numbers = Array.from({ length: 100000 }, (_, index) => `#${index + 1}`).join(" ");

    equal(issueNumbersIn(numbers).length, 100000);
    equal(issueNumbersIn("#7 and #7 and __proto__ #constructor"), [7]);
    equal(issuesLoad(request({}, { q: `export${" ".repeat(200000)}nothing-has-this-word` }), RESPONSE).rows.map((row) => row.number), [filed.number]);
    equal(issuesLoad(request({}, { q: "(".repeat(200000) }), RESPONSE).rows, []);
  });

  test("the text of an issue loads no image: an image a person wrote is a link, and code is shown as written", () => {
    const written = [
      "![a chart](https://tracker.test/pixel.png)",
      "![sign out](/signout)",
      "![](https://tracker.test/empty.png)",
      "![by reference][ref]",
      "<img src=\"https://tracker.test/tag.png\">",
      "Inline `![code](https://tracker.test/code.png)` stays.",
      "```",
      "![fenced](https://tracker.test/fenced.png)",
      "```",
      "",
      "[ref]: https://tracker.test/ref.png",
    ].join("\n");

    const body = new Body({ markdown: written }).toHtml();

    assert(!/<img\b/i.test(body), "the body has no image tag");
    assert(!/\ssrc\s*=/i.test(body.replace(/&lt;img[^&]*&gt;/g, "")), "nothing in the body has a source to load");
    assert(/<a\b[^>]*href=['"]https:\/\/tracker\.test\/pixel\.png['"]/.test(body), "the image is a link to its address");
    assert(body.includes("a chart"), "the link has the image's words");
    assert(body.includes("![code](https://tracker.test/code.png)"), "a code span is shown as written");
    assert(body.includes("![fenced](https://tracker.test/fenced.png)"), "a code block is shown as written");

    equal(imagesAsLinks("![a](b) and `![c](d)`"), "[a](b) and `![c](d)`");
    equal(imagesAsLinks(`${"![".repeat(100000)}`).length, 200000);
  });

  test("the text of an issue links to a web address and to no mailto address a person wrote", () => {
    const written = [
      "[Write to support](mailto:support@tracker.test?cc=boss%40corp.test&subject=Invoice)",
      "",
      "<mailto:second@tracker.test?bcc=boss%40corp.test>",
      "",
      "[The docs](https://tracker.test/docs)",
    ].join("\n");

    const body = new Body({ markdown: written }).toHtml();
    const hrefs = [...body.matchAll(/href=['"]([^'"]*)['"]/g)].map((match) => match[1]);

    equal(hrefs, ["https://tracker.test/docs"]);
    assert(body.includes("Write to support"), "the words of the link are still shown");
  });

  test("a mention's address that a browser reads as another site's is refused", () => {
    setUp();

    const filed = issue();

    for (const url of ["/\\example.com/x", "/\\/example.com/x", "/\t/example.com/x", "https:example.com"]) {
      assert(throws(() => noteMention(filed.number, { title: "A thread", url, byUserId: null })) instanceof ValidationError, url);
    }
  });
});
