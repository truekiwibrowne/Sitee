// The public website for sitestreak.app (docs/PLAN.md item 12). Plain static pages, no client JavaScript
// unless a page really needs it. Until it goes public it is only deployed to a hidden preview channel
// (`npm run preview:site`); sitestreak.app itself still serves apps/site/coming-soon.
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://sitestreak.app',
  trailingSlash: 'never',
  build: { format: 'file' }, // /crews -> crews.html, served at /crews by Hosting's cleanUrls
});
