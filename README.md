# Hirelane

A Windows app that applies to jobs for you. Paste a job link and Hirelane tailors your resume to it, fills in the form in a live browser while you watch, asks you a short question when it needs one, submits, and then follows your inbox for replies.

Built with Electron, React, TypeScript and the Claude API.

## What it does

- **Apply.** Paste one or more links. You see every click and keystroke in the built-in browser and can pause or stop at any time. Add more API keys in Settings to apply to several jobs at once, one tab per key.
- **Find jobs.** Entry-level software, data and IT jobs from company careers pages, the U of T Startup board, Simplify, Zapply and Job Bank, ranked against your profile and filtered by age, role and city. One click applies on the company's own site. LinkedIn, Indeed and SimplyHired open in your browser with the search filled in, because they don't allow apps to search them. Searching does not use Claude.
- **Asks only what it must.** Questions come together on one short form, mostly one-tap. Answers can be remembered for the next application.
- **Tailored documents.** A one-page, ATS-friendly PDF resume for each job, and a cover letter whenever the form has a place for one.
- **Pending.** Everything queued, waiting for you, paused or failed, with the reason.
- **Applied.** Date, and the exact resume and cover letter that were sent. Search and sort. Replies are tracked in Updates.
- **Updates.** Reads your inbox (read-only), sorts replies into Important, Interviews, No response and Rejected, updates the application, and links each email to it.

## Set up

You need Windows 10 or 11, [Node.js](https://nodejs.org) 24 or later, and a [Claude API key](https://platform.claude.com/settings/keys). API usage is billed by Anthropic separately from a Claude subscription.

```
npm install
npm run dev
```

Then, in the app:

1. **Settings:** paste your Claude API key and press Test.
2. **Profile:** fill in your details. To import them instead, save a `profile/profile.json` shaped like [`profile/example.json`](profile/example.json) before the first start.
3. **Settings, email (optional):** add your Gmail address and an [app password](https://myaccount.google.com/apppasswords). This needs 2-Step Verification on your Google account.

To build an installer, run `npm run dist`. It is written to `release/`.

## What it will not do

These rules are enforced in code, not only asked of the model:

- **No guessed personal answers.** Work authorization, sponsorship, salary, demographics, address and years of experience can only be filled from an answer you gave.
- **No government ID, bank or card numbers.**
- **No invented resume facts.** Projects, employers, dates and numbers come from your profile. A reworded bullet with a new number or technology is thrown away. If you turn on "List skills the job asks for", skills named in the posting are added to the skills section only, and shown to you.
- **No false "applied".** An application counts as sent only if the confirmation text is really on the page, or you say so.
- **No silent repeats.** If a run stops after the submit button was pressed, it is marked "may already be sent".
- **No captcha solving.** It hands the browser to you.

Turn on **Review before submitting** in Settings to approve each application yourself.

Some job boards, including LinkedIn and Indeed, forbid automated applications in their terms and may restrict accounts. Use links to the employer's own careers page.

## Your data

Everything is stored on your computer in `%APPDATA%\Hirelane`. The API key, the email app password and passwords for job sites are encrypted with Windows DPAPI. What leaves your computer:

- To the employer's site: the application.
- To Claude: your profile and saved answers, the job page, and emails that look like replies to an application. Other emails are not sent.

Each run also writes a detailed log, with pictures before and after submitting, to `%APPDATA%\Hirelane\logs`. Logs contain your answers, so read one before you share it. Passwords, the API key and emailed codes are left out, and logs older than 90 days are deleted.

## How it works

```
src/main/browser     live browser view, and the script that reads and fills forms
src/main/agent       Claude tool loop, prompt, and the rules above
src/main/engine.ts   queue, pause, stop, questions
src/main/documents   tailoring, fact checks, PDF output
src/main/email       IMAP reader, classification, status updates
src/main/store.ts    SQLite storage
src/main/logs.ts     detailed log files
src/renderer         React interface
src/shared           types and the API between the two sides
```

Claude never sees raw HTML. Each page becomes a short list of labelled fields with ids, and Claude answers with actions such as `fill_form` or `click`. Page text is treated as untrusted: the tools cannot reach your files, your saved passwords or your home network.

## Tests

```
npm test            # unit tests
npm run typecheck
npm run test:e2e    # real app, fake job site, scripted stand-in for Claude
```

The end-to-end test checks what the employer's server receives from a form with a cross-origin iframe, a custom dropdown, hidden inputs and server-side validation.

## License

MIT
