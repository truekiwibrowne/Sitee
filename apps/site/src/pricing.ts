// What's included (docs/PLAN.md item 19): a company sets up and runs the basics free; features are
// paid add-ons, or bought together in packs. No prices on the website: they depend on the company's
// region and team, so people ask for a custom price (PRICE_MAIL in site.config.ts).

export const FREE: string[] = [
  'Any number of people, projects and zones',
  'Daily reports, toolbox talks and the basic form templates',
  'Photos with the time they were taken',
  'Reviews up the ladder, with stars',
  'XP, streaks, lunchboxes and your company’s leaderboard',
  'Works offline on any phone',
];

export interface AddOn { id: string; name: string; what: string }
export const ADD_ONS: AddOn[] = [
  { id: 'iso', name: 'ISO forms', what: 'Forms built to what ISO 9001, 14001 and 45001 ask you to record, each naming the clause it supports, ready to use in your certified management system.' },
  { id: 'forms', name: 'Your own forms', what: 'Build new forms and change the templates: your questions, XP, who checks them, and your own ISO references.' },
  { id: 'gps', name: 'GPS on photos and reports', what: 'Every photo and report stamped with where it was taken, as proof the work was done on site.' },
  { id: 'hires', name: 'High-resolution photos', what: 'Keep photos at full detail for defects, claims and handovers, instead of the standard size.' },
  { id: 'export', name: 'Exporting', what: 'Every report to Excel or CSV, PDFs with your logo, photos by project, and training records.' },
  { id: 'connect', name: 'Connections', what: 'Send reports on to Procore, SharePoint, Google Sheets, or anything Zapier, Make or Power Automate reaches.' },
  { id: 'tv', name: 'Office TV and company dashboard', what: 'The leaderboard and today’s reports on the site-office screen, and a dashboard across every project.' },
  { id: 'ev', name: 'Earned value', what: 'Weekly progress per work package against plan, for every project.' },
];

export interface Pack { name: string; tag?: string; includes: string[]; note: string }
export const PACKS: Pack[] = [
  { name: 'Quality pack', includes: ['iso', 'forms', 'gps'], note: 'For companies working towards ISO certification or keeping it.' },
  { name: 'Office pack', tag: 'Most teams', includes: ['iso', 'forms', 'gps', 'export', 'tv'], note: 'Everything a site office needs to run on Site Streak.' },
  { name: 'Everything', includes: ADD_ONS.map((a) => a.id), note: 'Every add-on, and we set it up with your own forms.' },
];

export const addOnName = (id: string) => ADD_ONS.find((a) => a.id === id)?.name ?? id;
