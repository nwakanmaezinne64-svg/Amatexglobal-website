// Exact Pages API functions and configured Worker routes take priority.
// Return an honest JSON error instead of serving the site's HTML for unknown APIs.
export const onRequest = ({request}) => {
  const path = new URL(request.url).pathname;
  const missingWorker = /^\/api\/(?:auth|market|dropship)\//.test(path) || path === "/api/staff/roles";
  return new Response(JSON.stringify({error: missingWorker ? "The service route is not connected. Please try again later." : "API endpoint not found."}), {
    status: missingWorker ? 503 : 404,
    headers: {"content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff"}
  });
};
