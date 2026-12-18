// The app map (docs/BACK_OF_HOUSE.md): every screen in the Site Streak app, who sees it, and
// what each button does. Shown at /map. Keep it true to the app: when a screen or button is
// added, moved or removed, update this list in the same change (CLAUDE.md).

export type Button = { label: string; /** The screen it opens. */ to?: string; /** What happens, when it isn't just opening a screen. */ does?: string };
export type Area = { id: string; name: string; about: string };
export type Screen = { id: string; area: string; name: string; who: Who[]; what: string; buttons: Button[]; /** Not built yet: where it's planned. */ planned?: string };

/** When this list was last checked against the app. */
export const MAP_UPDATED = '17 Dec 2026';

// Who can see a screen. Workers are everyone who does the work; managers assign it.
export const ROLES = {
  anyone: 'Anyone, signed in or not',
  newcomer: 'Signed in, not in a company yet',
  foreman: 'Foreman',
  siteManager: 'Site manager',
  projectManager: 'Project manager',
  constructionManager: 'Construction manager',
  admin: 'Company admin',
  visitor: 'Demo visitor (any role, 24 hours)',
  tv: 'Office TV',
  staff: 'Site Streak team (back of house)',
} as const;
export type Who = keyof typeof ROLES;

const WORKERS: Who[] = ['foreman', 'siteManager', 'projectManager', 'constructionManager', 'visitor'];
const ASSIGNERS: Who[] = ['siteManager', 'projectManager', 'constructionManager', 'visitor'];
const SIGNED_IN: Who[] = [...WORKERS, 'admin'];

export const AREAS: Area[] = [
  { id: 'start', name: 'Getting in', about: 'Everyone starts here: sign in, try the demo, or set up a company.' },
  { id: 'worker', name: 'The app for people doing the work', about: 'Foremen, site managers, project and construction managers. Tabs: Today, Assign (not foremen), Leaderboard, Me. Kept to tasks, XP and streak: earned value is on the admin’s project page.' },
  { id: 'admin', name: 'The admin app', about: 'The company admin. A menu down the left on a computer, tabs on a phone: Company, Tasks, Assign, People, Settings.' },
  { id: 'dashboard', name: 'Company dashboard and office TVs', about: 'The admin’s wide-screen dashboard (/dashboard), and TVs paired to show it (/tv).' },
  { id: 'everywhere', name: 'Everywhere in the app', about: 'Small things on every main screen.' },
  { id: 'ops', name: 'Back of house', about: 'sitee-ops.web.app: the Site Streak team only. Plain on purpose.' },
];

// Each screen: id, area, name, who sees it, what it's for, and its buttons.
// A button's `to` is the screen it opens; `does` says what happens instead.
export const SCREENS: Screen[] = [
  // Getting in
  { id: 'splash', area: 'start', name: 'Splash', who: ['anyone'], what: 'Brix doing flips with a loading bar, at least 4 seconds, only on a cold start.',
    buttons: [{ label: '(nothing to tap)', to: 'signin', does: 'Moves on by itself: to Sign in, or straight into the app if already signed in.' }] },
  { id: 'signin', area: 'start', name: 'Sign in', who: ['anyone'], what: 'Sign in with Google (website only, not in the iPhone and Android apps for now), or with an email and password.',
    buttons: [
      { label: 'Continue with Google (website only)', to: 'welcome', does: 'Signs in. Someone already in a company goes straight to their app.' },
      { label: 'Use email instead', does: 'Shows the email and password form (sign in, or create an account). Creating an account emails a link to confirm the email, from Site Streak’s own address. Forgot password? emails a link to set a new one (opens Email links).' },
      { label: 'Just looking? Try the demo', to: 'today', does: 'Pick a role; a private copy of the demo company is made for you and deleted after 24 hours.' },
      { label: 'Terms of use / privacy policy', to: 'legal' },
    ] },
  { id: 'welcome', area: 'start', name: 'Welcome', who: ['newcomer'], what: 'For someone signed in who isn’t in a company yet.',
    buttons: [
      { label: 'Create my company', to: 'company', does: 'Company name and your name; you become its admin.' },
      { label: 'Joining your team? (after being invited)', to: 'today', does: 'Joins the company that invited this email, with the role and sites the admin chose. An email-and-password account must confirm its email first: the box says we emailed a link at sign-up (check junk), with Send the email again (once a minute, a few a day).' },
      { label: 'Company not on Site Streak? Just me', to: 'today', does: 'First name, role and “I’m 16 or over”: starts a personal site diary (a company of one, docs/SOLO_PLAY.md) with a site called My site and the basic forms for that role, checked by nobody. They also get the admin side, trimmed to My site, Tasks and Settings, and only the open leaderboard (joined after 3 full days).' },
    ] },
  { id: 'emailLinks', area: 'start', name: 'Email links (confirm email, new password)', who: ['anyone'], what: '/account-action, where the links in our account emails open. Confirm email: confirms it straight away (“Email confirmed!”, then Check for my invite). New password: type it twice and save. An old or used link says so and what to do.',
    buttons: [{ label: 'Open Site Streak', to: 'welcome' }, { label: 'Save my new password', to: 'signin', does: 'Sets the new password, then says to sign in with it.' }] },
  { id: 'legal', area: 'start', name: 'Privacy policy and terms', who: ['anyone'], what: '/privacy and /terms. Drafts: privacy@sitestreak.app on the privacy policy and /delete-account, support@sitestreak.app on the terms; the governing law is still a placeholder.',
    buttons: [{ label: '← Site Streak', to: 'signin' }] },
  { id: 'agree', area: 'start', name: 'Before you start (agree)', who: ['newcomer', 'visitor'], planned: 'Backlog item 7',
    what: 'An “I agree” screen with the privacy policy and terms, before creating or joining a company or starting the demo. Records who agreed to which version.',
    buttons: [{ label: 'I agree', to: 'welcome' }] },

  // Worker app
  { id: 'tour', area: 'worker', name: 'First-time tour', who: WORKERS,
    what: 'The screen dims and their character explains one part of Today at a time: the path, sending a report, reviews (site managers and up), XP, lunchboxes, streak, leaderboard, the Assign tab (those who assign), the My work / Admin switch (company admins), and the ? button. Solo diaries skip the company parts. Shown once (saved on the user doc); again from Me.',
    buttons: [
      { label: 'Show me / Next / Back', does: 'Moves through the steps; the part being explained stays lit.' },
      { label: 'Skip (or Escape)', to: 'today', does: 'Ends it; not shown again.' },
      { label: 'Let’s go!', to: 'today', does: 'Ends it; not shown again.' },
    ] },
  { id: 'today', area: 'worker', name: 'Today (the path)', who: WORKERS,
    what: 'One path for the whole month. Each stop is a task, lesson or review; two lunchboxes a day. Brix says what’s next. Top bar: streak, XP, league. Someone on no project yet sees a note instead (the path starts the day after they’re added).',
    buttons: [
      { label: 'First-time tour', to: 'tour', does: 'Opens by itself the first time someone new (no XP yet) or a demo visitor opens the app.' },
      { label: 'A task: Start', to: 'report' },
      { label: 'A lesson: Start', to: 'lesson' },
      { label: 'A review stop', to: 'review' },
      { label: 'A finished task', to: 'submission' },
      { label: 'A lunchbox (when earned)', to: 'lunchbox' },
      { label: 'Streak (flame)', to: 'streak' },
      { label: 'XP (gem)', to: 'xp' },
      { label: 'League badge', to: 'league' },
    ] },
  { id: 'report', area: 'worker', name: 'Report form', who: WORKERS,
    what: 'The form’s questions, and photos from the in-app camera (time and GPS). Works offline: it sends when there’s signal.',
    buttons: [{ label: 'Send', to: 'today', does: 'Confetti; the reviewer gets a review stop. XP comes once it’s checked (or straight away if nobody checks it).' }, { label: 'Back', to: 'today', does: 'The draft is kept on the phone.' }] },
  { id: 'lesson', area: 'worker', name: 'Lesson', who: WORKERS,
    what: 'A short lesson and a quiz.',
    buttons: [{ label: 'Check my answers', does: 'Pass: XP and the stop is done. Fail: try again another day, or buy a retry with XP.' }, { label: 'Back to today', to: 'today' }] },
  { id: 'review', area: 'worker', name: 'Review', who: ['siteManager', 'projectManager', 'constructionManager', 'visitor'],
    what: 'Check a report from the level below: do the photos match the work? Give 1–3 stars, which set their XP.',
    buttons: [{ label: 'Stars and send', to: 'today', does: 'They get their XP; you get XP for checking.' }, { label: 'Reject', to: 'today', does: 'Sent back to be done again.' }] },
  { id: 'submission', area: 'worker', name: 'A past report', who: SIGNED_IN, what: 'A report as sent: answers, photos with time and place, and its review.',
    buttons: [{ label: 'Back', to: 'today' }] },
  { id: 'lunchbox', area: 'worker', name: 'Lunchbox', who: WORKERS, what: 'Gold, silver or bronze by how soon after lunch or knock-off the half-day was done. Prizes: characters, costumes, rain days, XP.',
    buttons: [{ label: 'Open it', to: 'today' }] },
  { id: 'streak', area: 'worker', name: 'Streak', who: WORKERS, what: 'Your streak, milestones at 7, 30 and 100 days (each a gold lunchbox), and rain days (streak freezes).',
    buttons: [{ label: 'Buy a rain day (XP)', does: 'From the XP shop, at the price the admin set.' }, { label: 'Back', to: 'today' }] },
  { id: 'xp', area: 'worker', name: 'XP', who: WORKERS, what: 'How XP works, and everything earned and spent this month.',
    buttons: [{ label: 'Back', to: 'today' }] },
  { id: 'assign', area: 'worker', name: 'Assign', who: ASSIGNERS,
    what: 'The one place work is handed out. Who (someone below you), what (any form or lesson), where, how often (once, every day, work days, chosen weekdays, a date each month, e.g. the 2nd Tuesday, or yearly), from and until (blank = until stopped), due by. Also the jobs you’ve set, and Excel for lots at once.',
    buttons: [
      { label: 'Assign', does: 'Today’s (if not yet due) and the rest of the month’s tasks appear on their path straight away; later months by the hourly job.' },
      { label: 'Repeating jobs: Cancel this job', does: 'Stops it and takes its tasks still to do off people’s paths.' },
      { label: 'Lots of tasks? Use Excel', does: 'Download the sheet, fill it in, upload it.' },
      { label: 'Your own templates? Let AI fill this in', does: 'Steps and a Copy the AI prompt button: paste it into your own AI chat with your files and the template. Site Streak sends nothing to any AI. Warns that names and emails go to the AI company.' },
      { label: 'Your lessons (construction managers)', to: 'lessonEditor' },
    ] },
  { id: 'lessonEditor', area: 'worker', name: 'Lesson editor', who: ['constructionManager', 'admin'], what: 'Write a lesson and its quiz (who takes it and how often is set in Assign).',
    buttons: [{ label: 'Save', to: 'assign' }] },
  { id: 'progress', area: 'admin', name: 'A project: Earned value', who: ['admin'],
    what: 'On Company → a project (company admins only, including a work role with the admin tick, in Admin): % done against the plan, schedule (SPI), earned value, a rough forecast finish, the plan line against each weekly report, every work package with its bar and planned mark, and the recent reports.',
    buttons: [
      { label: 'Most behind first / Plan order', does: 'Sorts the work packages.' },
      { label: 'Edit the plan', to: 'evPlan' },
    ] },
  { id: 'evPlan', area: 'admin', name: 'Earned value plan', who: ['admin'],
    what: 'The project’s work packages: code, name, budget, planned start and finish, optional zone. Each change saves straight away.',
    buttons: [
      { label: 'A package / + Add a work package', does: 'Edit, remove or add one (saved on Done or Remove).' },
      { label: 'Import from Procore / Update from Procore', does: 'Only when the project is matched to a Procore project. Brings in its Budget: one package per cost code, revised budget, forecast dates if any. A draft listing what changed; packages without dates need them before saving.' },
      { label: 'Download as Excel / the template', does: 'The plan as a spreadsheet.' },
      { label: 'Upload from Excel', does: 'Reads the Plan sheet as a draft; lists any problems by row.' },
      { label: 'Your own templates? Let AI fill this in', does: 'Steps and a Copy the AI prompt button: paste it into your own AI chat with your files and the template. Site Streak sends nothing to any AI. Budgets in the plan’s currency.' },
      { label: 'Save the plan', does: 'For an Excel or Procore draft: checked and saved by the server.' },
      { label: 'Undo changes' },
      { label: 'Back to the project', to: 'progress' },
    ] },
  { id: 'league', area: 'worker', name: 'Leaderboard', who: WORKERS,
    what: 'This week’s table and your points; the open leaderboard against other companies, if the admin switched it on (first name, character and standing only); trophies and the monthly Diamond final.',
    buttons: [{ label: 'My company / Open', does: 'Switches table.' }, { label: 'Open it (a trophy’s lunchbox)', to: 'lunchbox' }] },
  { id: 'me', area: 'worker', name: 'Me', who: SIGNED_IN,
    what: 'Your name and role, Help, your character and costumes, your past reports, sign out. A coral dot on the Me tab means a reply from the Site Streak team.',
    buttons: [
      { label: 'Report a problem', to: 'reportProblem' },
      { label: 'Your tickets and our replies', does: 'Moves to the top while there’s a new reply; opening clears the dot.' },
      { label: 'Pick a character / costume', does: 'Shown on leaderboards and the dashboard. The picked one (and your own at the top) shows its own move; each character has one.' },
      { label: 'My reports', to: 'submission' },
      { label: 'Export reports (project and construction managers)', to: 'export' },
      { label: 'Show me around again', to: 'tour' },
      { label: 'Email reminders: Today’s tasks / Streak about to end / New tasks for today', does: 'Tick boxes, all on until turned off. Emails from the hourly job in your first project’s time: 6 am list of today’s tasks (plus new ones from your manager), a warning two hours before knock-off if tasks are left and you have a streak, and one email when a task for today is added later. Not in the demo.' },
      { label: 'Dates: Day first / Month first', does: 'How every date in the app is written (14/12/2026 or 12/14/2026), and the order of the date pickers. Set the first time from the country you open the app in.' },
      { label: 'Demo: Create a real account', to: 'signin' },
      { label: 'Delete my account', to: 'deleteAccount' },
      { label: 'Sign out', to: 'signin' },
      { label: 'Privacy policy / Terms of use', to: 'legal' },
    ] },
  { id: 'deleteAccount', area: 'worker', name: 'Delete my account', who: SIGNED_IN,
    what: 'At the bottom of Me (admin-only accounts: Settings → Your account). Says what is deleted (sign-in, character, XP, streak, leaderboard places, tasks to do, help requests) and what the company keeps (reports, photos and reviews, under their name); type DELETE to confirm. The company’s only admin must make someone else admin first; someone alone in their company is warned that the whole company goes too. A demo visitor’s sandbox goes with them. Public page for people without the app: /delete-account.',
    buttons: [{ label: 'Delete my account', to: 'signin', does: 'Waiting reviews go to the next person up; signs out.' }, { label: 'Cancel', to: 'me' }] },

  // Admin app
  { id: 'company', area: 'admin', name: 'Company', who: ['admin'],
    what: 'The company’s name (fixed once made), projects and zones, settings, and connections. A new company also has the “Get set up” list at the top (not solo diaries or demos).',
    buttons: [
      { label: 'Get set up: Add a project and its zones', does: 'Opens a project with no zones yet, else the add-project form. Ticks once a project has a zone.' },
      { label: 'Get set up: Check your forms', to: 'tasks', does: 'Ticks when the Tasks tab is opened.' },
      { label: 'Get set up: Invite your team', to: 'people', does: 'Ticks once anyone is invited or has joined.' },
      { label: 'Get set up: Assign the first job', to: 'adminAssign', does: 'Ticks once any task is handed out. The list goes away when all four are done.' },
      { label: 'Get set up: Hide this list', does: 'Puts it away for the whole company.' },
      { label: 'Ask to change the name', to: 'reportProblem', does: 'Opens Report a problem, filled in.' },
      { label: 'Add a project / zone', does: 'Name, address and time zone; zones are areas inside it.' },
      { label: 'Lots of projects? Use Excel', does: 'Download (current projects and zones filled in), add rows, upload; a summary of what’s new, then Add them. Only adds: what’s already there is left as it is. Problems listed by sheet and row.' },
      { label: 'Lots of projects? Your own templates? Let AI fill this in', does: 'Steps and a Copy the AI prompt button for the projects and zones template. Site Streak sends nothing to any AI.' },
      { label: 'A project: Earned value', to: 'progress' },
      { label: 'Lunch and knock-off times', does: 'When the two lunchboxes are judged.' },
      { label: 'XP shop prices', does: 'Quiz retry and rain day, in XP.' },
      { label: 'Open leaderboards on/off', does: 'Lets your people play against other companies.' },
      { label: 'Connections: Procore', to: 'procore', does: 'Hidden on the live site until Site Streak passes Procore’s sandbox checks (shown in local development, or once a company is connected).' },
      { label: 'Company dashboard', to: 'dashboard' },
      { label: 'Export reports', to: 'export' },
    ] },
  { id: 'export', area: 'admin', name: 'Export reports', who: ['admin', 'projectManager', 'constructionManager', 'visitor'],
    what: 'The exporting add-on (docs/PLAN.md item 13). Tick projects (managers: only their own) and forms, any mix (nothing ticked: all of them), pick the days, then Find reports. Locked, with "Ask us about it" (admins) or "Ask your company admin", for companies without the add-on; the back-of-house tool switches it on; demo sandboxes have it. Built on the phone or computer; nothing is stored.',
    buttons: [
      { label: 'Projects / Forms tick boxes', does: 'Pick any mix; "All projects" / "All forms" clears the ticks.' },
      { label: 'This month / Last month / Last 7 days', does: 'Sets the days.' },
      { label: 'Find reports', does: 'Lists the reports (day, zone, who, stars).' },
      { label: 'Excel', does: 'A sheet per form, one row per report: who, when, where, every answer, the review and stars, and links to the photos.' },
      { label: 'CSV', does: 'The same rows, when just one form is ticked.' },
      { label: 'PDF of all', does: 'One file with the company logo: a cover listing the reports, then each report with its photos (time and GPS under each) and review. Up to 150 reports.' },
      { label: 'PDF (one report)', does: 'Just that report.' },
      { label: '← Back', to: 'company' },
    ] },
  { id: 'procore', area: 'admin', name: 'Procore connection', who: ['admin'],
    what: 'Send reports to the company’s Procore daily log. Not for demo visitors. Hidden on the live site for now, with the form editor’s “Send to other programs”, until Site Streak passes Procore’s sandbox checks (Connections.tsx PROCORE_ON).',
    buttons: [
      { label: 'Connect', does: 'Signs in with Procore, then back here; pick the company if there are several. Procore’s admin must have installed Site Streak.' },
      { label: 'Match / import projects', does: 'Links each Site Streak project to a Procore one, or brings them in.' },
      { label: 'Per form: Send it', does: 'When the report arrives, or once it’s reviewed.' },
      { label: 'Retry a failed send', does: 'From the send log.' },
      { label: 'Disconnect' },
    ] },
  { id: 'tasks', area: 'admin', name: 'Tasks (forms and lessons)', who: ['admin'],
    what: 'Every form (task template) and lesson: what the work is, its XP, who checks it, and how many jobs in Assign give it out.',
    buttons: [
      { label: 'New form', to: 'formEditor', does: 'Start from the library (ISO-aligned starters) or blank.' },
      { label: 'New form → From an Excel file', to: 'checkUploadedForms', does: 'One form opens in the form editor; several go to Check these forms. Problems are listed by sheet and row.' },
      { label: 'New form → Download the Excel template', does: 'The forms template: one form per row on Forms, one question per row on Questions (up to 50 forms).' },
      { label: 'New form → Your own templates? Let AI fill this in', does: 'Steps and a Copy the AI prompt button: paste it into your own AI chat with your files and the template. Site Streak sends nothing to any AI.' },
      { label: 'New lesson', to: 'lessonEditor' },
      { label: 'A form', to: 'formEditor' },
    ] },
  { id: 'checkUploadedForms', area: 'admin', name: 'Check these forms (Excel upload)', who: ['admin'],
    what: 'The forms from an uploaded Excel file with several in it, not saved yet: type, number of questions, XP, and a note when a name matches a form already there.',
    buttons: [
      { label: 'A form (Check)', to: 'formEditor', does: 'Saving it there adds it and takes it off this list; Back returns here.' },
      { label: 'Save all as new forms', to: 'tasks', does: 'Saves the rest in one go.' },
      { label: 'Cancel / ← Tasks', to: 'tasks', does: 'Drops the forms not yet saved.' },
    ] },
  { id: 'formEditor', area: 'admin', name: 'Form editor', who: ['admin'],
    what: 'What the work is: type, ISO reference, XP, who checks it, can it be done early, questions, unlock rules, Procore sending. Who, where and how often is in Assign.',
    buttons: [
      { label: 'Save', to: 'tasks', does: 'From Check these forms: back to that list.' },
      { label: 'Download as Excel', does: 'This form in the forms template.' },
      { label: 'Delete', to: 'tasks', does: 'Hidden and off; past reports keep their questions.' },
    ] },
  { id: 'adminAssign', area: 'admin', name: 'Assign (admin)', who: ['admin'], what: 'The same Assign screen, for anyone in the company, and for everyone in a role (on every project or one), including people who join later. Forms’ own schedules from before 9 Nov 2026 show here as jobs “set by the company”.',
    buttons: [{ label: 'Assign / Use Excel', does: 'As on the workers’ Assign.' }] },
  { id: 'people', area: 'admin', name: 'People', who: ['admin'],
    what: 'The team, people invited but not joined yet, and Excel for lots of people.',
    buttons: [
      { label: 'Invite someone', does: 'Name, email, role, projects and zones; emails them the invite (up to 60 a day) and says if it couldn’t; they join from Welcome. The People sheet invites many at once and emails each.' },
      { label: 'A person: change role, sites or remove', does: 'Removing ends their access; their reports stay with the company.' },
      { label: 'Waiting to join: Send invite', does: 'Shows a ready-made message (the app’s address, sign up with this email, confirm it, Check for my invite) to send by the phone’s share sheet, WhatsApp, text or copy, plus Email to email it again. Under each invite: Emailed (date), Not emailed, or Email didn’t send.' },
      { label: 'Waiting to join: cancel', does: 'Withdraws the invite.' },
      { label: 'Lots of people? Use Excel', does: 'Download the sheet, fill it in, upload it.' },
      { label: 'Your own templates? Let AI fill this in', does: 'Steps and a Copy the AI prompt button: paste it into your own AI chat with your files and the template. Site Streak sends nothing to any AI. Warns that names and emails go to the AI company.' },
    ] },
  { id: 'adminMe', area: 'admin', name: 'Settings (admin)', who: ['admin'], what: 'The admin’s Settings tab: the company name, logo on PDFs, open leaderboards, XP shop prices, connections, the dashboard and TVs, help, and their own account. Like Me for workers, without past reports.',
    buttons: [
      { label: 'Report a problem', to: 'reportProblem' },
      { label: 'Easier on a computer: Copy the link', does: 'Under the admin’s name on the Settings tab, on a phone or tablet only (not in the demo): set-up, tasks, assigning and people are quicker on a computer, at the app’s web address with the same account. Copies the address.' },
      { label: 'Logo on PDFs: add, change or remove', does: 'Settings tab. A PNG or JPEG, shrunk on the phone; shown at the top of exported PDFs. Not in the demo.' },
      { label: 'Dates: Day first / Month first', does: 'Settings tab, Your account. As on Me.' },
      { label: 'Sign out', to: 'signin' },
    ] },

  // Dashboard and TVs
  { id: 'dashboard', area: 'dashboard', name: 'Company dashboard', who: ['admin'],
    what: 'Live on a computer: leaderboard and podium, today’s progress, safety, streaks, a project spotlight, earned value per project (plan line against the weekly reports, % done, schedule, forecast finish; % only, no money), the “just now” feed. Cheer cards pop up for streak milestones and cup winners.',
    buttons: [
      { label: 'Layout: All tiles / Grid + rotating / Slides' },
      { label: 'Full screen', does: 'Press Escape to leave.' },
      { label: 'Your charts', to: 'charts' },
      { label: 'TVs', to: 'tvs' },
    ] },
  { id: 'charts', area: 'dashboard', name: 'Your charts', who: ['admin'], what: 'The admin’s own charts from their forms: pick a form, a question and an answer, a chart type, a colour and projects.',
    buttons: [{ label: 'Add / remove a chart', to: 'dashboard' }] },
  { id: 'tvs', area: 'dashboard', name: 'TVs', who: ['admin'], what: 'Pair office TVs and choose what each shows. Help for a TV stick, the TV’s browser, casting or a computer.',
    buttons: [{ label: 'Add a TV', to: 'tv', does: 'Type the code the TV is showing.' }, { label: 'Layout / show or hide tiles', does: 'Per TV.' }, { label: 'Unpair' }] },
  { id: 'tv', area: 'dashboard', name: 'Office TV', who: ['tv'], what: '/tv on the TV’s browser: shows a pairing code; once paired, the dashboard full screen, updating live. No personal account.',
    buttons: [{ label: '(nothing to tap)', does: 'Waits to be paired, then shows the dashboard.' }] },

  // Everywhere
  { id: 'helpButton', area: 'everywhere', name: 'The “?” help button', who: SIGNED_IN, what: 'A small see-through button above the tab bar on main screens.',
    buttons: [{ label: '?', to: 'reportProblem' }] },
  { id: 'installPrompt', area: 'everywhere', name: 'Put Site Streak on your home screen', who: ['anyone'],
    what: 'A box from the bottom on the website on a phone or tablet, from Sign in onwards, until the app is opened from the home screen. Steps for that phone and browser (iPhone/iPad: Safari, Chrome, Edge, Firefox; Android: Chrome, Samsung Internet, Edge, Firefox, Opera; another app’s built-in browser: open it in Safari or Chrome first). Never in the iPhone and Android store apps, on a computer, or on the dashboard and TV pages.',
    buttons: [
      { label: 'Install Site Streak (Android, when the browser offers it)', does: 'Opens the browser’s own install box.' },
      { label: 'Copy the link (another app’s browser, or an unknown browser)', does: 'To paste into Safari or Chrome.' },
      { label: 'Not now', does: 'Hides it until the app is next loaded; then it comes back.' },
    ] },
  { id: 'reportProblem', area: 'everywhere', name: 'Report a problem', who: SIGNED_IN,
    what: 'What happened, how bad, an optional screenshot. The app adds the version, device, screen and recent errors. Works offline.',
    buttons: [{ label: 'Send', to: 'opsTickets', does: 'Becomes a support ticket in the back of house. Replies come back on Me → Help.' }] },

  // Back of house
  { id: 'opsSignIn', area: 'ops', name: 'Back-of-house sign-in', who: ['staff'], what: 'Google sign-in; only addresses on the staff list get in.',
    buttons: [{ label: 'Sign in with Google', to: 'opsTickets' }] },
  { id: 'opsTickets', area: 'ops', name: 'Support tickets', who: ['staff'],
    what: 'Every ticket: filter by status, how bad and company; link the same problem; set status; reply to one or the whole group (in the app; by email once there’s a domain).',
    buttons: [{ label: 'Reply', to: 'me', does: 'They see it on Me → Help, with a dot on Me.' }, { label: 'Link as the same problem' }, { label: 'Status' }] },
  { id: 'opsUsage', area: 'ops', name: 'Usage', who: ['staff'], what: 'People and companies seen, reports, lessons, sign-ups and retention, counted daily; 12-week charts; storage warnings; emails sent each day by kind (reminders, account, invites, ticket alerts) against Resend’s free 100 a day.', buttons: [] },
  { id: 'opsDevices', area: 'ops', name: 'Versions & devices', who: ['staff'], what: 'Which app versions are in use and how many are behind; phones, browsers, countries, time zones.', buttons: [] },
  { id: 'opsCompanies', area: 'ops', name: 'Companies', who: ['staff'], what: 'Every company, read-only. Opening one is logged for everyone to see; reports show only form, date, zone and author.',
    buttons: [
      { label: 'Open a company', does: 'Logs the look, then shows projects, people, forms and recent reports.' },
      { label: 'Add-ons: Exporting on/off', does: 'Switches the paid add-on for that company (not demo sandboxes); logged with the looks.' },
    ] },
  { id: 'opsMap', area: 'ops', name: 'App map (this page)', who: ['staff'], what: 'This map: every screen, who sees it, and what each button does. Kept up to date as screens change.', buttons: [] },
];
