// The one place with instance-specific values of the website.
// Set them when the repository is published (see website/README.md):
//   REPO  – "<github-owner>/<repository>"
//   BASE  – path of the GitHub Pages site: "/<repository>/" for a project site,
//           "/" for a custom domain or a <owner>.github.io repository.
// SITE_URL is derived from both and can be overridden for a custom domain.
// The operator of the site (legal notice) comes from SITE_IMPRINT_* – see IMPRINT below.
// Empty values count as unset (GitHub Actions passes unset repository variables as "").

export const REPO = process.env.SITE_REPO || 'OWNER/billjack';
export const BASE = process.env.SITE_BASE || '/billjack/';

const [owner = 'OWNER'] = REPO.split('/');

/** Absolute URL of the website root, always with a trailing slash. */
export const SITE_URL = (
  process.env.SITE_URL || `https://${owner.toLowerCase()}.github.io${BASE}`
).replace(/\/?$/, '/');

export const REPO_URL = `https://github.com/${REPO}`;

/** Where the published images live (GitHub Container Registry; names there are lower case). */
export const IMAGE_PREFIX = `ghcr.io/${owner.toLowerCase()}/billjack`;

/**
 * Who answers for this copy of the website (legal notice; a public site run from Germany needs
 * one). Personal data of the operator: set as repository variables, never written into the
 * repository, so a fork does not publish under somebody else's name.
 *   SITE_IMPRINT_NAME, SITE_IMPRINT_ADDRESS (one line), SITE_IMPRINT_EMAIL
 */
const NOT_NAMED = '–';
export const IMPRINT = {
  name: process.env.SITE_IMPRINT_NAME || NOT_NAMED,
  address: process.env.SITE_IMPRINT_ADDRESS || NOT_NAMED,
  email: process.env.SITE_IMPRINT_EMAIL || NOT_NAMED,
};

/** Placeholders that may be used in Markdown (text, links, code) and are replaced at build. */
export const PLACEHOLDERS: Record<string, string> = {
  __REPO_URL__: REPO_URL,
  __REPO__: REPO,
  __SITE_URL__: SITE_URL,
  __IMAGE_PREFIX__: IMAGE_PREFIX,
  // Written with % because they stand in running text, where Markdown reads __…__ as bold.
  '%IMPRINT_NAME%': IMPRINT.name,
  '%IMPRINT_ADDRESS%': IMPRINT.address,
  '%IMPRINT_EMAIL%': IMPRINT.email,
};
