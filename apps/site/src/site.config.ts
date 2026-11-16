// Addresses the website links to.
export const APP = 'https://sitee-eeac7.web.app'; // the app (sign in, Try the demo) until it moves to its own address
export const EMAIL = 'info@sitestreak.app';
export const SITE_NAME = 'Site Streak';

// Prices aren't shown anywhere on the website: they depend on the company's region and team, so
// people ask for a custom price (decided 16 Nov 2026, docs/PLAN.md item 19).
export const PRICE_MAIL = `mailto:${EMAIL}?subject=${encodeURIComponent('A price for Site Streak')}&body=${encodeURIComponent('Company:\nCountry or region:\nHow many people and projects:\nAdd-ons you’re interested in:\n')}`;

// Pages not built yet stay out of the nav and footer until they exist (ready: false). The sitemap reads this list too.
export const PAGES = [
  { href: '/', label: 'For companies', ready: true },
  { href: '/crews', label: 'For crews', ready: true },
  { href: '/integrations', label: 'Integrations', ready: true },
  { href: '/leaderboards', label: 'Leaderboards', ready: true },
  { href: '/shop', label: 'Shop', ready: true },
  { href: '/pricing', label: 'Pricing', ready: true },
];
