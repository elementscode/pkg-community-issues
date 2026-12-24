import { ForbiddenError, test, assert, equal } from "@elements/app";
import issueLoad from "./pages/issue";
import { Issue } from "./pages/issue/template";
import issuesLoad from "./pages/issues";
import { Issues } from "./pages/issues/template";
import myIssuesLoad from "./pages/my-issues";
import { MyIssues } from "./pages/my-issues/template";
import {
  ISSUE_LINKS,
  ISSUES_LINKS,
  MY_ISSUES_LINKS,
  RESPONSE,
  SAM,
  issue,
  request,
  setUp,
} from "./test-data";

/* Every href of a page. */
function links(page: string): string[] {
  return [...page.matchAll(/href=['"]([^'"]*)['"]/g)].map((match) => match[1].replace(/&amp;/g, "&"));
}

/* A page without the comments the renderer leaves between pieces of text. */
function clean(page: string): string {
  return page.replace(/<!--.*?-->/g, "");
}

/* Configures the package for a visitor who is not signed in and may only read. */
function setUpSignedOut(): void {
  setUp(null, {
    authorize: (action) => {
      if (action !== 0) {
        throw new ForbiddenError();
      }

      return true;
    },
  });
}

/*
 * A link member that is null is a page the app does not have. Each test
 * renders one page twice with the same data: once with the address, and
 * once with null in its place.
 */
test("links an app does not have", () => {
  test("the issues page draws My issues and Labels only for an address", () => {
    setUp(SAM);
    issue();

    const data = issuesLoad(request(), RESPONSE);
    const withBoth = clean(new Issues({ data, links: ISSUES_LINKS }).toHtml());
    const withNeither = clean(new Issues({ data, links: { ...ISSUES_LINKS, myIssues: null, labels: null } }).toHtml());

    assert(links(withBoth).includes("/desk/own"), "an address draws the My issues link");
    assert(links(withBoth).includes("/desk/tags"), "an address draws the Labels link");
    assert(withBoth.includes("My issues") && withBoth.includes("Labels"), "both links have their text");

    assert(!links(withNeither).includes("/desk/own"), "null draws no My issues link");
    assert(!links(withNeither).includes("/desk/tags"), "null draws no Labels link");
    assert(!withNeither.includes(">My issues<"), "null draws no My issues button");
    assert(links(withNeither).includes("/desk/file"), "the New issue link is still drawn");
    assert(!withNeither.includes("href=''") && !withNeither.includes("href=\"\""), "no link is empty");
  });

  test("the issues page sends a visitor who may not submit to the app's sign-in page, when it has one", () => {
    setUp(SAM);
    issue();

    const data = { ...issuesLoad(request(), RESPONSE), signedIn: false, canCreate: false };
    const asked = clean(new Issues({ data, links: ISSUES_LINKS }).toHtml());
    const silent = clean(new Issues({ data, links: { ...ISSUES_LINKS, signIn: null } }).toHtml());
    const member = clean(new Issues({ data: { ...data, signedIn: true }, links: ISSUES_LINKS }).toHtml());

    assert(links(asked).includes("/desk/enter"), "a visitor is shown the sign-in page");
    assert(asked.includes("Sign in to report an issue"), "the button says what signing in is for");
    assert(!links(asked).includes("/desk/file"), "a visitor who may not submit has no New issue link");
    assert(!silent.includes("Sign in to report an issue"), "null draws no sign-in button");
    assert(!links(member).includes("/desk/enter"), "a signed-in person is not asked to sign in");
  });

  test("the issue page draws Manage labels only for an address", () => {
    setUp(SAM);

    const filed = issue();
    const data = issueLoad(request({ number: String(filed.number) }), RESPONSE);
    const withLabels = clean(new Issue({ data, links: ISSUE_LINKS }).toHtml());
    const without = clean(new Issue({ data, links: { ...ISSUE_LINKS, labels: null } }).toHtml());

    equal(links(withLabels), ["/desk/all", "/desk/tags"]);
    assert(withLabels.includes("Manage labels"), "an address draws Manage labels");

    equal(links(without), ["/desk/all"]);
    assert(!without.includes("Manage labels"), "null draws no Manage labels");
  });

  test("the issue page shows Sign in as text when the app has no sign-in page", () => {
    setUpSignedOut();

    const filed = issue();
    const data = issueLoad(request({ number: String(filed.number) }), RESPONSE);
    const withSignIn = clean(new Issue({ data, links: ISSUE_LINKS }).toHtml());
    const without = clean(new Issue({ data, links: { ...ISSUE_LINKS, signIn: null } }).toHtml());

    equal(links(withSignIn), ["/desk/all", "/enter"]);
    assert(withSignIn.includes("Sign in</a>"), "an address draws Sign in as a link");

    equal(links(without), ["/desk/all"]);
    assert(without.includes("<span>Sign in</span>"), "null draws Sign in as text");
    assert(without.includes("to add a comment."), "the sentence is whole");
  });

  test("the My issues page shows Sign in as text when the app has no sign-in page", () => {
    setUp(null);

    const data = myIssuesLoad(request(), RESPONSE);
    const withSignIn = clean(new MyIssues({ data, links: MY_ISSUES_LINKS }).toHtml());
    const without = clean(new MyIssues({ data, links: { ...MY_ISSUES_LINKS, signIn: null } }).toHtml());

    assert(links(withSignIn).includes("/enter"), "an address draws Sign in as a link");
    assert(withSignIn.includes("Sign in</a>"), "the link has its text");

    assert(!links(without).includes("/enter"), "null draws no link");
    assert(without.includes("<span>Sign in</span>"), "null draws Sign in as text");
    assert(without.includes("to see the issues you submitted."), "the sentence is whole");
  });
});
