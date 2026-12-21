# Chrome Web Store listing (DRAFT - fill the bracketed values before submission)

Companion to PRD Section 8.3 and the privacy policy draft. Nothing here is submitted yet.

## Basics

- **Name:** JobSafe Tracker
- **Category:** Productivity / Tools
- **Language:** English
- **Privacy policy URL:** [deployed privacy policy URL - required]
- **Support / home page:** [domain or GitHub repo URL]

## Short description (max 132 characters)

> Check a job post for scam warning signs with quoted evidence, and track your applications privately.

## Detailed description

> JobSafe Tracker helps Filipino job seekers spot warning signs in job posts before applying.
>
> Paste a job post (or read screenshots with on-device OCR) and get:
>
> - a risk level built from 10 deterministic checks (fees, chat-only contact, free email, unrealistic pay, urgency, ID/bank requests, and more)
> - an AI explanation that may only quote evidence that actually appears in the post
> - official verification links (SEC, DMW, platform safety guides)
>
> Every saved job lands in your private dashboard: application status, notes, history, exports, deletion.
>
> This tool gives warning signs, not guarantees. It cannot confirm an employer is real, and it never calls a company a scammer. Never pay a fee to apply.
>
> The extension reads no job-site pages, requests no access to JobStreet or Indeed, and runs OCR locally on your device.

## Permission justifications (requested at review)

| Permission                 | Why                                                                                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `storage`                  | Keep the signed-in session tokens, settings, and the recent-captures list in the extension.                                                      |
| `sidePanel`                | The entire UI lives in Chrome's side panel (opened by the toolbar button).                                                                       |
| `alarms`                   | A one-minute poll finishes a saved check in the background so the badge updates even when the panel is closed. Stops when no checks are pending. |
| `notifications` (optional) | Requested only when the user ticks "Notify me when a check raises the risk level". Generic wording; no company or post content.                  |
| Host permissions           | **None.** The extension never reads job-site pages.                                                                                              |

## Data use answers (for the privacy practices form)

- Collects user data? **Yes**: the job posts the user chooses to save, their account email, and application notes. No browsing history, no page content, no keystrokes.
- Sold to third parties? **No.** Used for advertising? **No.**
- Used for creditworthiness or lending? **No.**
- AI: pasted post text is sent to the product's server and Groq only after explicit consent; the user's name/email are not sent.
- All data can be exported and deleted in the app (account deletion cascades).
- Limited Use: the data is used only to provide the user-facing features.

## Assets

- [ ] Icon 128×128 (generated `static/icons/icon-128.png` - upgrade before submission if a designer is available)
- [ ] Screenshots 1280×800 or 640×400: side panel with a paste + verdict, dashboard job list, dashboard detail with evidence.
- [ ] Small promo tile 440×280 (optional)

## Submission checklist

- [ ] Privacy policy deployed at the URL above
- [ ] Support mailbox monitored
- [ ] Production API origin in `EXTERNALLY_CONNECTABLE_ORIGINS` and the default server URL
- [ ] Manual QA pass on real screenshots (OCR accuracy) and both supported input paths
- [ ] Store review of the "warning signs, not guarantees" wording
