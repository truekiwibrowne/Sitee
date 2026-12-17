# Many forms in one Excel file: implementation plan (step 1 of the AI prompts design)

> For agentic workers: use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** one forms workbook holds many forms (Forms + Questions sheets), uploads list them for checking, and "Save all" saves them as new forms.

**Architecture:** the rows ↔ forms logic stays in `packages/shared/src/formSheet.ts` (pure, unit-tested); `apps/web/src/admin/formExcel.ts` only reads and writes .xlsx; `FormsScreen.tsx` shows the check list; the Firestore write moves from `FormEditor.tsx` into a small shared helper so the editor and Save all write the same document.

**Tech stack:** TypeScript, zod 4, ExcelJS (already used), Firestore web SDK, vitest.

**Spec:** docs/superpowers/specs/2026-12-17-ai-prompts-for-excel-uploads-design.md

## Global constraints

- Sheet names exactly `Forms` and `Questions`; the Help sheet stays `How to use`.
- Forms header = the FORM_SETTINGS labels in order: Form name, Type, Standard reference, XP, Checked by, Can be done early, Switched on.
- Questions header = `Form name` + today's QUESTION_COLUMNS.
- Up to 50 forms per file; up to 60 questions per form (the form schema's own limit, not the spec's 100).
- Nothing is returned if there's any problem; every problem names its sheet and row.
- Old single-form files (a `Form` sheet) still upload.
- No new libraries. No Cloud Function changes (admins write taskTemplates directly; rules already allow it).

## Review focus

1. AI-filled files where Form name has stray spaces or different capitals: matched ignoring case and end spaces.
2. Only one form on the Forms sheet and the Questions' Form name left blank: those questions belong to it.
3. Blank rows anywhere (between forms or questions): skipped, row numbers in messages still match Excel.
4. A file with both the old `Form` sheet and the new `Forms` sheet: the new layout wins.
5. Save all with 50 forms: one batch, unique ids even within the same millisecond.

## Task 1: shared rows ↔ many forms

**Files:** modify `packages/shared/src/formSheet.ts`, `packages/shared/src/formSheet.test.ts`

**Produces:**
- `FORMS_COLUMNS: string[]` (the Forms header), `FORM_QUESTION_COLUMNS: string[]` (the Questions header), `MAX_FORMS_PER_FILE = 50`.
- `formsToSheets(forms: TemplateBody[]): { forms: Cell[][]; questions: Cell[][] }`
- `formsFromSheets(formRows: string[][], questionRows: string[][]): { forms: TemplateBody[]; problems: string[] }` (row i is Excel row i + 2, as `rowsOf` gives them)
- `formFromSheets` (old layout) unchanged in behaviour and messages; both share one internal builder.

Tests (vitest), new `describe('many forms in one file')`:
- every starter form round-trips through `formsToSheets` → `formsFromSheets` in one file (same comparison as the existing round-trip test);
- Form name matched ignoring case and end spaces;
- one form + blank Form name on its questions → reads fine;
- problems, exact strings:
  - `Forms sheet, row 3: “Toolbox talk” is already on row 2. Give each form its own name.`
  - `Questions sheet, row 5: there’s no form called “Scafold check” on the Forms sheet.`
  - `Questions sheet, row 4: say which form this question is for, in the Form name column.` (only when there are 2+ forms)
  - `Forms sheet, row 2 (Daily diary): “Checked by”: “The client” isn’t one of the choices.`
  - `Questions sheet: “Daily diary” has no questions.`
  - `Forms sheet, row 2: give the form a name.` (a row with settings but no name)
  - `Forms sheet: up to 50 forms in one file. Split them into two files.`
  - per-question problems keep today's wording with the Questions sheet row.
- blank rows skipped with row numbers still right.

Run `npx vitest run src/formSheet.test.ts` in packages/shared: fail, implement, pass. Then the whole shared suite and `npm run build -w packages/shared`.

## Task 2: the workbook and the save helper

**Files:** modify `apps/web/src/admin/formExcel.ts`, `apps/web/src/admin/FormEditor.tsx`; create `apps/web/src/admin/saveForms.ts`

**Produces:**
- `downloadFormsExcel(forms: TemplateBody[], fileName: string): Promise<void>`; `downloadFormExcel(form)` calls it with `[form]`.
- `readFormsExcel(file: File): Promise<{ forms: TemplateBody[]; problems: string[] }>` (Forms sheet → new layout; else Form sheet → old; else a problem). Replaces `readFormExcel`.
- `newFormId(name: string): string` (slug + time + a counter, unique within one session).
- `saveNewForms(orgId: string, forms: TemplateBody[]): Promise<void>` (one writeBatch, same fields as the editor's create: body, `deleted: false`, `createdAt`, no undefined standardRef).
- `FormEditor`'s `onDone` becomes `onDone(saved: boolean)`.

Workbook: Forms sheet 50 formatted rows with drop-downs on Type, Checked by and the Yes/No columns; Questions sheet 2,000 rows with text format, the answer type and Yes/No drop-downs, and a Form name drop-down from `Forms!$A$2:$A$51`. Help sheet rewritten for the two sheets.

Check: `npx tsc --noEmit -p apps/web`, eslint on the changed files.

## Task 3: Check these forms

**Files:** modify `apps/web/src/admin/FormsScreen.tsx`, `apps/ops/src/mapScreens.ts`

- Upload with one form → the form builder, as today. Several → a "Check these forms" list replacing the picker: name, type, "N questions", "Same name as an existing form" where it applies, and Check (opens the builder; saved → off the list; Back → the list). Buttons: "Save all N as new forms", "Cancel". When the list empties, back to Tasks.
- App map: the Tasks entry gets the Check these forms list and its buttons.

Check in the browser on the emulators (seeded, signed in as an admin): download the template, fill two forms with a small script, upload, check one, save it, Save all the rest, see both in the list. Also upload a file with problems and an old single-form file.

## Then

Stop, summarise, wait. Commit only when Caleb says.
