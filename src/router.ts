import { Router } from "@elements/app";
import { comment, status, submit } from "./api";

/**
 * The JSON routes another system or an agent calls. The package has no
 * HTML route: an app writes those pages itself around the package's
 * templates. Every route here is relative to the path the app mounts the
 * router at in its index.ts:
 *
 *   import { router as issuesRouter } from "@elements/community-issues/router";
 *
 *   app.route("/api/*", issuesRouter);
 *
 * @server
 */
export const router: Router = new Router();

router.route({
  method: "post",
  path: "/issues",
  handler: submit,
});

router.route({
  method: "get",
  path: "/issues/:number",
  handler: status,
});

router.route({
  method: "post",
  path: "/issues/:number/comments",
  handler: comment,
});
