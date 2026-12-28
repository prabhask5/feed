import { api, ApiError } from "@/lib/server/http";

/** What is not a route is answered like everything else here: in words a program can read. */
const nothing = api(() => {
  throw new ApiError("not_found", "There is no such route. /api/v1/openapi.json has all of them.");
});
export { nothing as DELETE, nothing as GET, nothing as PATCH, nothing as POST, nothing as PUT };
