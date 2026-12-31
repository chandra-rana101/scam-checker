// The public address, is-this-a-scam.pages.dev. It passes every visit to the
// scam-checker app, so there is only one copy of the app to look after.
// To close the site, set SITE to "off" in ../wrangler.jsonc and publish this folder.
const CLOSED = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Closed for now</title><h1>This site is closed for now</h1><p>Please try again later.</p>
<p lang="ne">यो साइट अहिले बन्द छ। कृपया पछि फेरि प्रयास गर्नुहोस्।</p></html>`;

export default {
  fetch(request, env) {
    if (env.SITE !== "off") return env.APP.fetch(request);
    return new Response(CLOSED, {
      status: 503,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'" },
    });
  },
};
