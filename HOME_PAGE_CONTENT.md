# Penguin Scribe — Home Page Content

---

## HERO SECTION

### Headline
**Record. Transcribe. Collaborate. Securely.**

### Sub-headline
Penguin Scribe is the enterprise-ready audio transcription platform built for teams that move fast and organizations that demand control.

### Supporting Copy
Turn raw audio into searchable, formatted text — in-browser, on your terms, with the security and governance your organization requires.

### Primary CTA
**Get Started** → [Request a Demo]

### Secondary CTA
**See How It Works** → [Scroll to Features]

---

## SOCIAL PROOF BAR (Below Hero)

> Trusted by healthcare teams, legal departments, ops teams, and research organizations.

*Icons / logos of trusted industries or integration partners here*

---

## VALUE PROPOSITION SECTION

### Section Title
**Why Penguin Scribe?**

### Three Pillars

#### Speed
Stop wasting time on manual notes and slow transcription tools. Penguin Scribe captures audio directly in your browser and converts it to structured, formatted text — fast.

#### Control
Your organization isn't one-size-fits-all. Penguin Scribe gives admins granular, role-based control over who sees what, who can edit, and who governs the whole platform.

#### Trust
Every action is logged. Every session is tracked. Every API is hardened. Penguin Scribe is built with the security posture that enterprise teams actually need.

---

## HOW IT WORKS SECTION

### Section Title
**From Audio to Action in Three Steps**

### Step 1 — Record
Use the built-in browser recorder to capture audio instantly — no extra software required. Preview recordings before saving, then store them directly in your company's secure workspace.

### Step 2 — Transcribe
Upload or select a saved recording from your company library. Penguin Scribe processes the audio through its AI-assisted transcription pipeline, delivering clean, readable text output in seconds.

### Step 3 — Collaborate
Share transcriptions within your team, format the content for downstream use, edit where permitted, and maintain a full audit trail — all within your organization's permission boundaries.

---

## FEATURES SECTION

### Section Title
**Everything Your Team Needs. Nothing You Don't.**

---

### In-Browser Audio Recording
Capture voice and audio directly from any modern browser. No plugins, no downloads, no friction. Preview before saving and store recordings into your company's shared library.

---

### AI-Powered Transcription
Upload audio or select a saved recording and get accurate, formatted text output through a configurable transcription pipeline. Optional FFmpeg preprocessing and silence-trimming support for cleaner results.

---

### Team Recordings Library
Every saved recording is available to your tenants team — organized, searchable, and permission-controlled. See recorder name, duration, file size, and timestamps at a glance.

---

### Role-Based Access Control
Three-tier role architecture: **Superadmin**, **Admin**, and **User**. Every page, every API, every action is permission-gated. Admins configure access at the tenant level; the platform enforces it everywhere.

---

### Transcription Management
Review, edit, and organize all transcription outputs from a single view. History-linked workflows let you track changes over time, with audit context built in.

---

### Post-Transcription Formatting
A dedicated formatting workflow lets teams refine transcription output for reports, documentation, or downstream tools — with AI-assisted refinement support.

---

### Audit Logs
Immutable action records for everything that matters: edits, logins, account activity, admin actions. Role-aware visibility means users and admins only see what is relevant to them.

---

### Notifications
Stay informed in real time. Penguin Scribe delivers in-app notifications for key workflow events, with read/update lifecycle management built into the platform.

---

### Built-In Support
Users and admins can submit support messages from within the app. Superadmins manage and respond from the support console — no external ticketing system required.

---

### Superadmin Console
Complete platform governance from a single panel. Manage companies (tenants), superadmin accounts, platform-wide statistics, audit streams, and custom communications — all under one roof.

---

## MULTI-TENANT ARCHITECTURE SECTION

### Section Title
**Built for Organizations, Not Just Individuals**

### Body Copy
Penguin Scribe is a true multi-tenant SaaS platform. Each company operates within its own isolated workspace — separate recordings, separate users, separate access policies, and separate data boundaries.

Whether you are managing a single team or deploying to dozens of organizations, Penguin Scribe scales with your structure.

### Key Points
- **Tenant isolation**: each company's data and access is strictly scoped
- **Flexible provisioning**: superadmins create and manage company tenants from the platform console
- **Policy-driven access**: tenant admins configure permissions within their company; superadmins govern the platform
- **Usage tracking**: recording and transcription limits, counters, and aggregate stats per tenant

---

## SECURITY SECTION

### Section Title
**Security That Matches Your Standards**

### Body Copy
Penguin Scribe is built with a security-first posture throughout — not bolted on after the fact.

### Security Highlights

**Session Protection**
Every login issues a server-tracked session token. If the same account signs in from another device, the previous session is invalidated immediately — no shared sessions, no silent takeovers.

**CSRF & Origin Hardening**
All state-changing API calls are protected by origin and fetch-site validation. Unauthorized cross-origin mutation attempts are rejected at the middleware layer.

**Content Security Policy**
Browser-enforced CSP headers restrict script execution, media sources, and resource origins — minimizing the attack surface for injection-based attacks.

**API Rate Limiting**
Configurable rate-limit tiers protect all endpoints from abuse, brute-force attempts, and runaway request patterns.

**Firestore Rules**
Deny-by-default Firestore security rules with explicit, scoped allow-lists. No implicit data exposure.

**Server-Side Auth Verification**
Firebase ID tokens are verified server-side on every protected API request. Client-side claims alone are never trusted.

**Audit Trails**
Every consequential action is logged with actor, target, timestamp, and contextual metadata. Full operational traceability.

---

## USE CASES SECTION

### Section Title
**Purpose-Built for Teams That Depend on Audio**

---

### Healthcare Teams
Transcribe patient consultations, team briefings, and clinical notes with accuracy. Keep records organized, access-controlled, and auditable in compliance with operational standards.

---

### Legal & Compliance Teams
Convert depositions, interviews, and internal call recordings into structured text. Role-based permissions ensure only authorized personnel can view or edit sensitive transcripts.

---

### Operations & Support Teams
Capture team calls, support sessions, and operational briefings. Share recordings across the team, track actions, and maintain governance visibility through audit logs.

---

### Research & Interview-Driven Organizations
Record interviews and focus groups and transcribe them instantly. Format outputs for analysis, share within project teams, and keep everything in one governed workspace.

---

### Any Organization With Recurring Audio-to-Text Workflows
If your team regularly converts audio to text and needs more than a basic transcription tool — Penguin Scribe gives you the structure, control, and reliability to do it at scale.

---

## TECH & INTEGRATION SECTION

### Section Title
**Modern Stack. Production-Ready Architecture.**

### Body Copy
Penguin Scribe is built on a proven, scalable technology foundation with a deployment model designed for real production environments.

### Stack Overview

| Layer | Technology |
|---|---|
| Frontend & Framework | Next.js (App Router), React, TypeScript |
| Styling | Tailwind CSS |
| Authentication | Firebase Authentication |
| Database | Firestore (Firebase) |
| File Storage | Firebase Storage |
| API Layer | Next.js API Routes |
| Transcription Pipeline | AI provider integration (configurable) |
| Optional Recorder API | Python (FastAPI / Flask) |
| Recommended Hosting | Vercel + Firebase + Cloud Run |

### Deployment Model
- **Frontend + API**: Vercel (zero-config, production-grade)
- **Auth / Database / Storage**: Firebase managed services
- **Optional Python service**: Cloud Run or equivalent containerized hosting
- **Secrets management**: environment-driven, rotation-friendly

---

## PRICING SECTION (PLACEHOLDER)

### Section Title
**Simple, Scalable Pricing**

### Intro Copy
Penguin Scribe is designed to fit teams of all sizes — from small organizations getting started to large enterprises deploying across multiple business units.

> Pricing plans coming soon. [Request a Demo] or [Contact Us] to discuss your organization's needs.

---

## TESTIMONIALS / SOCIAL PROOF SECTION (PLACEHOLDER)

### Section Title
**What Teams Are Saying**

> *"Penguin Scribe cut our transcription turnaround time significantly and gave our compliance team the audit trail they always needed."*
> — [Role], [Organization Type]

> *"Finally a transcription platform built for teams, not individuals. The role-based controls and tenant isolation are exactly what we needed."*
> — [Role], [Organization Type]

> *"The in-browser recording and instant transcription workflow changed how our research team operates."*
> — [Role], [Organization Type]

---

## FAQ SECTION

### Section Title
**Frequently Asked Questions**

---

**What is Penguin Scribe?**
Penguin Scribe is a secure, multi-tenant SaaS platform for audio recording, transcription, team collaboration, and governance. It is designed for organizations that need fast transcription workflows with strong access controls and audit capabilities.

---

**Who is Penguin Scribe for?**
Penguin Scribe is built for teams and organizations — healthcare, legal, operations, research, and any business that handles recurring audio-to-text work. It is not a consumer tool; it is built for organizational use with admin governance at its core.

---

**How does the transcription work?**
Users record audio directly in the browser or upload audio files. The platform processes the audio through a configurable AI-assisted transcription pipeline and delivers formatted text output. Optional preprocessing (silence trimming, FFmpeg-based cleanup) is also supported.

---

**Is my data secure?**
Yes. Penguin Scribe implements server-side session validation, CSRF protections, CSP headers, API rate limiting, Firestore security rules, and full audit logging. Each company's data is tenant-isolated — other organizations cannot access your recordings or transcriptions.

---

**Can multiple companies use the platform independently?**
Yes. Penguin Scribe is built as a true multi-tenant platform. Each company operates in a fully isolated workspace. A superadmin console enables platform-level governance across all tenants.

---

**What roles does the platform support?**
Three roles: **Superadmin** (platform-wide governance), **Admin** (company/tenant management), and **User** (operational workflows based on granted permissions). Permission checks apply to both the UI and the API layer.

---

**Can I try Penguin Scribe before committing?**
Yes — [Request a Demo] to see the platform in action and discuss whether it fits your organization's requirements.

---

**What do I need to get started?**
Contact the Penguin Scribe team to set up your tenant and onboard your team. Deployment is Vercel + Firebase, with environment-managed configuration.

---

## FINAL CTA SECTION

### Section Title
**Ready to Modernize Your Organization's Audio Workflow?**

### Body Copy
Deploy Penguin Scribe and give your teams a secure, scalable transcription platform built for real organizational needs — not just individual use.

From recording to searchable, formatted text — faster, safer, and more governed than anything you are using today.

### Primary CTA Button
**Request a Demo**

### Secondary CTA Button
**Contact Us**

### Supporting Line
> No credit card required to discuss your needs. We will get back to you within one business day.

---

## FOOTER CONTENT

### Tagline
*Turn company audio into searchable, actionable text.*

### Navigation Links
- Product
- Features
- Security
- Use Cases
- Pricing
- Documentation

### Company Links
- About
- Contact
- Support
- Privacy Policy
- Terms of Service

### Contact
- Product Team: [your email]
- Demo Requests: [your link]
- Website: [your domain]

### Legal Line
© 2026 Penguin Scribe. All rights reserved. Built for organizations that take audio seriously.

---

*— End of Home Page Content —*
