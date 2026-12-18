// The privacy policy and terms of use, shown at /privacy and /terms (docs/LEGAL.md).
// DRAFT, not yet reviewed by a lawyer. Values in [brackets] must be filled in before launch.
// Keep every claim true to what the app actually does: change this when the app changes.

/** A paragraph, or a bulleted list. */
export type Block = string | string[];
export type Section = { heading: string; blocks: Block[] };
export type LegalDoc = { title: string; updated: string; intro: Block[]; sections: Section[] };

export const OWNER = 'Caleb Brown, trading as Site Streak';
/** Privacy questions, data requests and account deletion. */
export const PRIVACY_CONTACT = 'privacy@sitestreak.app';
/** Everything else: help, the terms, closing a company. */
export const SUPPORT_CONTACT = 'support@sitestreak.app';
const LAW = 'New Zealand';
const UPDATED = '18 December 2026';

export const PRIVACY: LegalDoc = {
  title: 'Privacy policy',
  updated: UPDATED,
  intro: [
    `Site Streak is an app that turns daily site reports, checks, reviews and training into a game, with streaks, XP and leaderboards. It is run by ${OWNER} ("Site Streak", "we", "us"). This policy explains what we collect when you use Site Streak, why, who can see it, and the choices you have.`,
    `It covers the Site Streak app (in a browser or installed on a phone or computer), the company dashboard, office TV screens and the demo. If anything here is unclear, email us at ${PRIVACY_CONTACT}.`,
  ],
  sections: [
    {
      heading: 'Your company and us',
      blocks: [
        'Most people use Site Streak because their employer (we call it "your company") has set it up. Your company decides who joins, which projects and tasks they get, and who reviews their work. For the work you record in Site Streak, such as reports, photos and checks, we act on your company’s behalf: your company decides what is recorded and what happens to it, and we look after it for them.',
        'For your account itself, and for how the app is used and kept working, we decide how that information is handled, and this policy explains how.',
        'You can also use Site Streak on your own, without your company: a personal site diary. Then the diary is yours alone. Nobody else can see your reports and photos, and we look after them for you.',
      ],
    },
    {
      heading: 'What we collect',
      blocks: [
        'Your account:',
        [
          'your name and email address, from the sign-in you choose (Google, or an email and password);',
          'your company, your role (for example foreman or site manager), and the projects and zones you work on;',
          'if your company invites you: the name, email address, role, projects and zones your admin entered, which we use to email you the invite (with your admin’s first name and the company’s name);',
          'the character, costume and settings you pick, including your date format, which is first set from the country you open the app in, which email reminders you want, and whether you’ve seen the welcome tour.',
        ],
        'The work you do in the app:',
        [
          'daily reports, form answers, checks, inspections and the notes you write;',
          'photos you take or add. Photos taken with the in-app camera record the time and, if you allow it, the location (GPS) where they were taken. Reports can record location too;',
          'tasks given to you or by you, reviews of your work and the stars given, lessons, quiz answers and training sign-offs;',
          'when each task was opened, finished and reviewed, which is used to work out XP;',
          'project plans, if your company uses earned value: each project’s work packages with their budgets and planned dates, and the % complete reported each week and by whom. Only your company’s admins, construction managers and that project’s project managers can see the money. The company dashboard and its office TVs show progress as percentages only.',
        ],
        'Your company’s logo, if its admin adds one to go at the top of exported PDFs.',
        'Game progress: XP, streaks and rain days, lunchboxes and what was in them, characters and costumes you have won, and your place in leagues.',
        'When you ask for help: what you write in "Report a problem", a screenshot if you add one, and details the app adds so we can find the problem: the app version, the type of device and browser, the screen you were on, your language and time zone, and the last few errors the app hit. A short note of each request (your name, company and role, what you wrote and how serious it is) is emailed to our support inbox so we see it quickly. Our replies are stored with your ticket and are also sent to your email address.',
        'Visits to our website (sitestreak.app): we count them with Cloudflare Web Analytics, which uses no cookies and does not follow you across other sites. It records the page you opened, the site you came from, your type of device and browser, and your country (worked out from your IP address, which is not kept). We see only totals, not who you are.',
        'Device check-ins: about once a day, the app records which version it is, the type of device (for example an Android phone or a computer), whether it is installed or which browser it runs in, its time zone and language, and your country (worked out from your IP address, which is not kept), together with your account, company and role. We use this to find bugs and to know which versions are still in use. Each record is deleted 90 days after the device was last seen.',
        'The demo: "Try the demo" signs you in without a name or email. Everything you do in the demo is kept in a private sample company that is deleted after 24 hours.',
        'Office TVs: a TV showing your company’s dashboard is linked with a short code by your company’s admin. It has no personal account of its own.',
        'Connections to other tools: if your company connects Site Streak to Procore, we keep which Procore company and projects it is linked to, and a record of each report sent. When your company’s admin brings a project’s budget in from Procore for its earned value plan, we read that project’s budget (cost codes, amounts and any forecast dates) and keep what they save, as part of the project plan described above. We never see or keep your Procore password, and we don’t keep your Procore sign-in after the connection is made.',
        'What we don’t collect: we don’t ask for phone numbers, we don’t track you across other apps or websites, we don’t use advertising or analytics trackers, and we don’t look up your location from your internet address. Our hosting provider’s servers do see your internet (IP) address when your device connects, and may keep it briefly in their logs for security.',
      ],
    },
    {
      heading: 'How we use it',
      blocks: [
        [
          'To run Site Streak: sign you in, show you your tasks, save your reports and photos, and send them to the people who review them.',
          'To run the game: work out XP, streaks, lunchboxes and leagues. These are calculated on our servers from when and how your tasks were done.',
          'To show progress to your company: leaderboards, the company dashboard and office TV screens.',
          'To send your company’s reports to the tools it has connected, such as Procore, when your company asks us to.',
          'To email you reminders about your work: in the morning, the tasks on your path that day and any new ones from your manager; before knock-off, a warning if tasks are left and your streak would end; and a note when a task for that day is added later. They go to your sign-in email, at most a few a day, and you can turn each one off on Me → Email reminders. We keep a record of which reminders were sent, so none is sent twice.',
          'To help you when you report a problem, and to reply to you in the app and by email.',
          'To keep Site Streak working and safe: find and fix bugs, see which app versions are in use, stop misuse, and protect accounts.',
          'To meet our legal obligations, and to protect our rights if there is a dispute.',
        ],
        'We don’t sell your information, we don’t use it for advertising, and we don’t use your company’s data to train artificial intelligence.',
      ],
    },
    {
      heading: 'Who can see it',
      blocks: [
        [
          'People in your company: depending on their role, your managers and your company’s admin can see your tasks, reports, photos, reviews and game progress. Colleagues see leaderboards, which show your name, character, XP and streak.',
          'Exports: if your company has the exporting add-on, its admins (every project) and its project and construction managers (their own projects) can download reports to Excel, CSV and PDF. These files show your name and role, when and where each report was sent, your answers and photos (with the time and place each was taken), and the reviews and stars. Once downloaded, the files are your company’s and are no longer in Site Streak; spreadsheets include links that open the photos for anyone who has the file.',
          'Anyone who can see your company’s dashboard or office TV screens: these show names, characters, XP, streaks, leaderboards and recent activity.',
          'Other companies: only if your company switches on open leagues. Then people in other companies can see your first name, your character and costume, and your league standing. Nothing else.',
          'If you keep a personal site diary: the same, on the open leaderboards, once you have done everything due on 3 days. Nobody else sees your diary.',
          'The Site Streak team: to give support and keep the app working, a small number of our staff can see support tickets, device check-ins and usage counts. Every time a staff member opens a company’s details, it is logged.',
          'Our service providers, who handle data only on our instructions: Google (Firebase and Google Cloud), which hosts the app, the database, photos and sign-in, and whose Gmail holds our support inbox; Resend, which delivers our support emails, company invites, email reminders and the emails that confirm your email address or set a new password; and Cloudflare, which runs our sitestreak.app addresses, passes emails sent to them on to our inbox, and counts visits to our website.',
          'Tools your company connects: if your company connects Procore, copies of reports, including answers, photos and headcounts, are sent to your company’s own Procore account. From then on, Procore’s own terms and privacy notice apply to those copies.',
          'If the law requires it, for example a valid order from a court or regulator, or if needed to protect someone’s safety.',
          'If Site Streak is sold or merges with another business, your information may pass to the new owner, who must keep to this policy.',
        ],
        'Site Streak is not part of Procore. We, not Procore, are responsible for the privacy, security and integrity of the information Site Streak handles, including anything we receive through a Procore connection.',
      ],
    },
    {
      heading: 'Where it is stored',
      blocks: [
        'Site Streak’s data is stored on Google Cloud in the United States. If you use Site Streak from another country, your information is sent to and kept in the United States. We rely on Google’s security and on contract terms with our providers to protect it there.',
      ],
    },
    {
      heading: 'How long we keep it',
      blocks: [
        [
          'Your account and work: for as long as you are part of your company in Site Streak. When your company removes you, you can no longer sign in to it, and your company keeps the reports and records you made as part of its work records.',
          'A company’s data: until the company asks us to delete it, or stops using Site Streak and asks us to remove it.',
          'A personal site diary: until you delete your account.',
          'Demo sandboxes: deleted after 24 hours.',
          'Device check-ins: deleted 90 days after the device was last seen.',
          'Support tickets and our replies: kept so we can see past problems, and deleted on request.',
        ],
        'You can delete your account yourself in the app: Me → Delete my account (company admins without a work role: Settings → Your account). We then delete your sign-in and email, your character, XP, streak, lunchboxes and trophies, your places on the company and open leaderboards, your tasks still to do, your device check-ins and your help requests with their screenshots. Your company keeps the reports, photos and reviews you sent, with your name and role on them, as its work records; ask your company if you want those removed too. If you are the only person in your company, the whole company is deleted with your account. You can also email us at the address below, or see sitee-eeac7.web.app/delete-account.',
      ],
    },
    {
      heading: 'Keeping it safe',
      blocks: [
        'Data is encrypted on its way between your device and our servers and while it is stored. Access rules check every request, so people can only see what their role allows, and only our servers can change XP, streaks and leagues. Staff access is limited to what is needed and is logged. No system is perfectly secure, but if we learn of a breach that affects you, we will tell you and your company without undue delay, and the authorities where the law requires.',
      ],
    },
    {
      heading: 'Your rights',
      blocks: [
        'Depending on where you live, you may have the right to:',
        [
          'ask for a copy of the information we hold about you;',
          'ask us to correct it;',
          'ask us to delete it;',
          'object to, or ask us to limit, how we use it;',
          'get your information in a format you can take elsewhere;',
          'complain to your local data protection authority.',
        ],
        `Laws that give these rights include Uganda’s Data Protection and Privacy Act, Kenya’s Data Protection Act, South Africa’s Protection of Personal Information Act, New Zealand’s Privacy Act, Thailand’s Personal Data Protection Act, and the GDPR in the European Union and United Kingdom. For work records your company controls, we may pass your request to your company. To use any of these rights, email us at ${PRIVACY_CONTACT}. We will reply within 30 days.`,
      ],
    },
    {
      heading: 'Children',
      blocks: ['Site Streak is a work tool. It is not meant for anyone under 16, and we don’t knowingly collect information from children under 16.'],
    },
    {
      heading: 'Changes to this policy',
      blocks: ['We will update this policy when Site Streak changes, and change the date at the top. If a change matters, we will tell you in the app before it takes effect.'],
    },
    {
      heading: 'Contact us',
      blocks: [`${OWNER}. Email: ${PRIVACY_CONTACT}.`],
    },
  ],
};

export const TERMS: LegalDoc = {
  title: 'Terms of use',
  updated: UPDATED,
  intro: [
    `These terms are an agreement between you and ${OWNER} ("Site Streak", "we", "us") about using Site Streak. By signing in or using the app, you agree to them. If you set up Site Streak for a company, you also agree to them on the company’s behalf, and confirm you are allowed to do so.`,
    'Please also read our privacy policy, which explains how we handle information.',
  ],
  sections: [
    {
      heading: 'Who can use Site Streak',
      blocks: [
        [
          'You must be 16 or over.',
          'You use Site Streak as part of your work: your company has invited you, you are setting it up for your company, or you keep a personal site diary about your own work.',
          'If you keep a personal site diary, make sure your employer is happy for you to record site details and photos in it.',
          'You must give true details when you sign up and keep them up to date.',
        ],
      ],
    },
    {
      heading: 'Your account',
      blocks: [
        'Keep your sign-in safe and don’t share it. You are responsible for what happens in your account. Tell us straight away if you think someone else has used it.',
        'Your company’s admin controls your company in Site Streak: who joins, their roles, projects and tasks, and whether people stay. If your company removes you, you lose access to its information in Site Streak.',
      ],
    },
    {
      heading: 'Using Site Streak properly',
      blocks: [
        'When you use Site Streak, you agree not to:',
        [
          'record false reports, checks or sign-offs, or claim work you didn’t do;',
          'try to change XP, streaks, leagues or results other than by doing the work;',
          'look at, copy or change information you are not allowed to see, or try to get around the app’s security;',
          'upload anything unlawful, harmful, offensive, or anything you don’t have the right to share;',
          'overload, attack, copy or take apart the app, or use automated tools to pull data from it;',
          'use Site Streak to break any law, including health and safety and privacy laws.',
        ],
        'We may suspend or remove an account that breaks these terms.',
      ],
    },
    {
      heading: 'Safety comes first',
      blocks: [
        'Site Streak helps you keep up with reports, checks and training. It does not replace your company’s safety procedures, your legal duties, proper supervision or professional judgement. Never put speed, a streak or XP ahead of doing work safely. Site Streak is not an emergency service: in an emergency, call your local emergency number.',
        'Your company is responsible for its own safety and quality systems, and for checking that the forms and lessons it uses in Site Streak are right for its sites and meet the law where it works.',
      ],
    },
    {
      heading: 'The game',
      blocks: [
        'XP, streaks, rain days, lunchboxes, characters, costumes, trophies and league places only exist inside Site Streak. They have no money value, can’t be bought, sold or swapped for anything outside the app, and belong to Site Streak, not to you. We may change how the game works, balance it, or reset it, for example to fix a bug or stop cheating.',
        'If your company offers real rewards based on Site Streak, that is between you and your company. We don’t run or guarantee them.',
      ],
    },
    {
      heading: 'Your content',
      blocks: [
        'You and your company own the reports, photos and other content you put into Site Streak. You give us permission to store, copy, process and show that content, only as needed to run Site Streak for you and your company: for example, to show it to your reviewers, include it on the dashboard, or send it to a tool your company has connected.',
        'Work you record for your company is part of your company’s records, and your company may keep it after you leave.',
        'Companies with the exporting add-on can download their reports and photos. Files taken out of Site Streak are the company’s responsibility: who it shares them with, and how long it keeps them.',
      ],
    },
    {
      heading: 'Our app and characters',
      blocks: [
        'Site Streak, including its design, software, the Brix character and the other characters, costumes and artwork, belongs to us and is protected by law. We give you a personal, non-transferable right to use the app for its intended purpose while these terms apply. You may not copy, sell or reuse any part of it.',
        'If you send us ideas or feedback, we may use them freely, without owing you anything.',
      ],
    },
    {
      heading: 'Other services',
      blocks: [
        'Site Streak works with other companies’ services, such as Google sign-in and Procore. Their own terms apply when you use them, and we are not responsible for them. Procore does not run, endorse or support Site Streak.',
      ],
    },
    {
      heading: 'The demo',
      blocks: ['The demo uses sample data and is deleted after 24 hours. Don’t put real or confidential information into it.'],
    },
    {
      heading: 'Price',
      blocks: [
        'Site Streak is free to use at the moment. If we introduce paid plans, we will tell companies in advance, and nobody will be charged without agreeing to it first.',
      ],
    },
    {
      heading: 'Keeping Site Streak running',
      blocks: [
        'We work to keep Site Streak available and your information safe, but we can’t promise it will always be available or free of errors. When you are offline, the app saves your work on your device and sends it when you are back online; if a device is lost or reset before then, unsent work may be lost. Where the law requires you or your company to keep records, keep your own copies as well.',
        'We may change, add or remove features. If we plan to stop running Site Streak, we will give companies reasonable notice and a chance to get a copy of their information.',
      ],
    },
    {
      heading: 'Our responsibility to you',
      blocks: [
        'We provide Site Streak "as is". As far as the law allows, we don’t give any promises about it beyond those in these terms.',
        'As far as the law allows, we are not responsible for indirect losses, such as lost profits, lost data, project delays, or penalties, and our total responsibility to you for anything to do with Site Streak is limited to the greater of the amount your company paid us in the 12 months before the claim and 100 US dollars.',
        'Nothing in these terms takes away rights you have under consumer protection laws that can’t be excluded, or limits our responsibility where that would be unlawful.',
      ],
    },
    {
      heading: 'If a company misuses Site Streak',
      blocks: [
        'If you use Site Streak for a company and the company or its people break these terms or the law, and a claim is made against us because of that, the company agrees to cover our reasonable costs of dealing with it.',
      ],
    },
    {
      heading: 'Ending',
      blocks: [
        `You can stop using Site Streak at any time. You can delete your account in the app (Me → Delete my account); to close your company’s, or if you can’t use the app, email us at ${SUPPORT_CONTACT}. We may suspend or close an account if it breaks these terms, if the law requires it, or if continuing would put other users or Site Streak at risk. Where it is fair to do so, we will warn you first.`,
      ],
    },
    {
      heading: 'Changes to these terms',
      blocks: ['We may update these terms. If a change matters, we will tell you in the app before it takes effect. If you keep using Site Streak after that, the new terms apply.'],
    },
    {
      heading: 'The law that applies',
      blocks: [
        `These terms are governed by the law of ${LAW}, and its courts can settle any dispute about them. If you live somewhere whose laws give you the right to bring a claim in your own country’s courts, you keep that right.`,
      ],
    },
    {
      heading: 'Contact us',
      blocks: [`${OWNER}. Email: ${SUPPORT_CONTACT}.`],
    },
  ],
};

/** How to delete an account, for people without the app (Google Play asks for a web page). */
export const DELETE_ACCOUNT: LegalDoc = {
  title: 'Delete your Site Streak account',
  updated: UPDATED,
  intro: [`Site Streak is run by ${OWNER}. You can delete your account at any time.`],
  sections: [
    {
      heading: 'In the app',
      blocks: [
        [
          'Open Site Streak and sign in.',
          'Go to Me (company admins without a work role: Settings), then press Delete my account at the bottom.',
          'Read what is deleted and what is kept, type DELETE and press the button. It happens straight away.',
        ],
      ],
    },
    {
      heading: 'Without the app',
      blocks: [`Email us at ${PRIVACY_CONTACT} from the email address you sign in with, and ask us to delete your account. We will do it within 30 days and tell you when it is done.`],
    },
    {
      heading: 'What is deleted, and what is kept',
      blocks: [
        'Deleted: your sign-in and email, your character, XP, streak, lunchboxes and trophies, your places on the leaderboards, your tasks still to do, your device check-ins and your help requests.',
        'Kept by your company as its work records: the reports, photos and reviews you sent, with your name and role on them. Ask your company if you want those removed too. If you are the only person in your company, the whole company is deleted with your account.',
        'For more, see the privacy policy at /privacy.',
      ],
    },
  ],
};
