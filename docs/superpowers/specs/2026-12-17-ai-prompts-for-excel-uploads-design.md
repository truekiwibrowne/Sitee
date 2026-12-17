# AI prompts for the Excel uploads, and many forms in one file

17 December 2026. Agreed with Caleb in conversation; the calls marked "my call" are Claude's and open to change.

## Why

Companies already have their checklists, inspection sheets, budgets and staff lists, in their own Word, PDF and Excel formats. Retyping them into the Site Streak templates is the slow part of setting up a company. Most admins already have an AI chat (ChatGPT, Claude, Copilot, Gemini) that can read their files and fill in a spreadsheet. We give them the prompt and the template; the AI does the copying; the admin checks the file and uploads it. Setup goes from hours to minutes, with no AI inside Site Streak, so no running cost and no new library.

This also covers most of the "Later" item "importing a company's existing forms (PDF/Word) into the builder".

## Goals

- Next to every "Download the Excel template" link, a **Copy the AI prompt** button and three short steps.
- One Excel file can hold **many forms**, so a company's whole forms folder goes in with one AI run and one upload.
- The prompts can't drift from the templates: they're built from the same column lists, answer types and choices.

## Non-goals

- No AI calls from the app or the server; no API keys; nothing sent anywhere by Site Streak.
- No Excel upload for projects and zones (it doesn't exist yet; a separate piece of work if wanted).
- No change to the people, Assign or work-package (earned value) templates themselves, only a prompt beside them.

## Anti-goals

- An AI's guess going into the app unseen. Every upload is still checked by the person before it's saved, and the file is rejected with row-by-row problems if anything doesn't fit.
- Names and emails going to an AI company without the admin knowing. The people and Assign prompts say so plainly.

## Approaches considered (for many forms in one file)

1. **Two flat sheets (picked, my call).** A **Forms** sheet with one row per form (name, type, standard reference, XP, checked by, can be done early, switched on) and a **Questions** sheet with one row per question and a **Form name** column first saying which form it belongs to. The AI only adds rows to two fixed tables, which it does reliably, and the drop-downs and text formats from the template stay in place.
2. One sheet per form. Reads naturally, but the AI has to create and name sheets (31-character limit, no drop-downs on new sheets), and it's the layout most likely to come back broken.
3. A Form and Questions pair of sheets per form. The same problems as 2, twice over.

## Design

### Forms workbook (packages/shared/src/formSheet.ts, apps/web/src/admin/formExcel.ts)

- Sheets: Help, **Forms**, **Questions**.
  - Forms: header row of the setting labels (Form name, Type, Standard reference, XP, Checked by, Can be done early, Switched on), one form per row, drop-downs on Type, Checked by and the Yes/No columns. Room for 50 forms.
  - Questions: **Form name**, then today's question columns. Room for 2,000 rows. The Form name column has a drop-down of the names typed on the Forms sheet (a list validation pointing at that column), so a person editing by hand can't mistype one (my call).
- Downloading one existing form (the form builder's "Download as Excel") uses the same layout with one row.
- Reading:
  - The new layout gives a list of forms. Questions are matched to forms by name (ignoring case and spaces at the ends), in sheet order.
  - The old layout (a Form sheet with settings down column A) is still read, as one form, so files people already saved keep working.
  - Problems, all listed with sheet and row, and nothing is kept if there are any (my call, same as the other uploads):
    - two forms with the same name in the file;
    - a question whose Form name isn't on the Forms sheet;
    - a form with no questions;
    - everything today's single-form check catches (choices, XP range, lists needing two choices, numbers…).
  - Up to 50 forms per file (my call), and up to 60 questions per form (the form builder's own limit).
  - Lessons stay app-only, as today.
- A name that matches a form the company already has is not a problem: uploads are always saved as new forms, as today. The check list marks it "Same name as an existing form" so they notice (my call).

### Checking an upload with several forms (apps/web/src/admin/FormsScreen.tsx)

- One form in the file: opens in the form builder, exactly as today.
- Several: a **Check these forms** list in place of the picker. Each row: name, type, number of questions, and **Check**, which opens it in the form builder. Saving it there saves that form and takes it off the list; Back returns to the list without saving.
- **Save all N as new forms** saves the rest in one go (a Firestore batch, with the same fields the form builder writes), then returns to the Tasks list. **Cancel** drops the upload.

### The AI prompts (new packages/shared/src/aiPrompts.ts)

- One function per upload: forms, work packages (earned value plan), people, Assign. Each builds the prompt text from that template's constants (sheet names, columns, answer types, choices, date format), so a template change updates its prompt.
- What every prompt tells the AI:
  - I've attached my own files and the Site Streak template. Copy what's in my files into the template.
  - Keep the sheet names, headers and column order exactly; don't add, rename or delete sheets or columns.
  - Use only the values in each column's drop-down list.
  - Write dates as 2026-11-30.
  - If something isn't in my files, leave the cell blank. Don't make anything up.
  - Give me back the filled-in .xlsx file. If you can't make files, give me each sheet as a table I can paste into the template.
  - At the end, list anything from my files you couldn't fit, and any cells you left blank that I should fill in.
- Per template:
  - **Forms:** one row per form on Forms; one row per question on Questions with its Form name; how to choose the answer type (tick boxes and yes/no become Pick from a list with their choices; measurements become Number with the unit; "photo of…" becomes Photos); default XP and Checked by when the source says nothing.
  - **Work packages:** one package per row, the budget as a number in the project's currency, codes taken from the BoQ or schedule.
  - **People** and **Assign:** use only the projects, zones and roles in the template's drop-downs.
- The people and Assign prompts carry a warning in the app (not in the prompt): "This sends names and emails to the AI company. Check your company allows that first."

### In the app (new small component, e.g. apps/web/src/components/AiPromptHelp.tsx)

- Under each "Download the Excel template" link (Tasks → New form, the project's earned value plan, People, Assign): a **Copy the AI prompt** button and three steps:
  1. Download the template.
  2. Open your AI chat, attach your own file and the template, and paste the prompt.
  3. Check the file it gives back, then upload it here.
- After copying, the button says "Copied" for a moment. If the browser won't copy, the prompt shows in a box to select by hand (my call).
- Plain, small, the app's normal look; it sits with the Excel links, which admins use on a computer.

### Same change, per CLAUDE.md

- The app map (apps/ops/src/mapScreens.ts): the new button on the four screens, and the Check these forms list.
- Privacy policy and terms: no change. Site Streak doesn't send anything to an AI; the admin does, with their own account. (Worth a line in docs/LEGAL.md's notes to say why nothing changed.)
- The Help sheet in the forms template is rewritten for the new layout.

## Steps (stop after each)

1. Many forms in one workbook: shared read and write, tests (new layout, old layout, every problem), the web download and upload, the Check these forms list. Checked in the browser on the emulators.
2. The AI prompts: shared builders with tests (each prompt names every column and choice of its template), the copy button in the four places, the app map. Checked in the browser, and one real run of the forms prompt through an AI chat with a sample Word checklist, to see the file come back and upload cleanly.

## Left to the builder

The exact prompt wording within the rules above, the help text on the Help sheet, and the layout of the Check these forms list.
