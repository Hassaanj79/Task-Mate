// Central app config. Override APP_URL via env at launch.
// Dev:  APP_URL=http://localhost:3000 npm start
// Prod: set PROD_URL to your deployed Next.js site.
const PROD_URL = "https://app.taskmate.com"; // TODO: replace with your real deployed URL

const APP_URL = process.env.APP_URL || PROD_URL;

module.exports = {
  APP_URL,
  PROD_URL,
  // Custom protocol for OAuth deep-link callback (taskmate://auth/callback)
  PROTOCOL: "taskmate",
  // Only these origins open inside the app window; everything else -> system browser.
  isInternalUrl(urlStr) {
    try {
      const u = new URL(urlStr);
      const app = new URL(APP_URL);
      // Supabase auth + your app origin stay in-app.
      return u.origin === app.origin || u.hostname.endsWith(".supabase.co");
    } catch {
      return false;
    }
  },
};
