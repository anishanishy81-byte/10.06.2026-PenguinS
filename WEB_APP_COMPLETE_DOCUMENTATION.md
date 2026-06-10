# Penguin Scribe — Complete Web App Documentation

## 1) Product Overview
Penguin Scribe is a multi-tenant SaaS web application for secure audio recording, transcription, collaboration, and governance.

It is designed for organizations that need to:
- Record and upload audio quickly
- Transcribe and format content with AI-assisted workflows
- Share recordings/transcriptions within company boundaries
- Enforce role-based access and admin governance
- Maintain audit trails and operational visibility

---

## 2) Core Value Proposition
- **Faster turnaround:** Convert audio to structured text quickly
- **Enterprise control:** Tenant isolation, role checks, and guarded APIs
- **Operational trust:** Audit logs, notifications, and support workflows
- **Scalability-ready:** API hardening, fallback strategies, pagination patterns

---

## 3) User Roles & Access Model
The app uses role-based access control with tenant scoping:

### SUPERADMIN
- Platform-wide management
- Company (tenant) lifecycle management
- Superadmin management
- Superadmin audit and support oversight

### ADMIN
- Tenant-level operations and team management
- User/account management within assigned company
- Access based on tenant policy + role permissions

### USER
- Operational workflows (record/transcribe/review) based on granted permissions
- Restricted to own tenant scope

### Permission System
- Access is evaluated by role and permission objects
- Tenant policy can constrain effective permissions
- UI and APIs are both permission-aware

---

## 4) Main Functional Modules

## 4.1 Authentication & Session Security
- Firebase Authentication based sign-in
- Session registration endpoint issues server-tracked session token cookie
- **Single-device enforcement**: new login replaces previous active session
- Session conflicts return controlled responses and trigger sign-out handling

## 4.2 Login Branding
- Optional email-based company branding lookup
- Returns tenant name/logo for better login personalization
- Includes timing controls and middleware protections to reduce abuse risk

## 4.3 Dashboard (Admin/User Workspace)
- Upload audio and transcribe
- Select saved recordings for transcription
- View latest transcription + history list
- Permission-gated quick actions (page visibility based on access)
- Admin-only user-management block when allowed

## 4.4 Record Page
- Browser-based audio capture
- Live state management for recording flow
- Save recording metadata and media to storage through API
- Preview and post-save handling

## 4.5 Recordings Page
- Tenant-scoped recordings library
- Metadata display (recorder, size, duration, timestamps)
- Playback support
- Visibility based on role/permission + tenant boundaries

## 4.6 Transcriptions Page
- List and review transcribed outputs
- Edit and content operations where permitted
- History/audit-linked workflows

## 4.7 Formating Page
- Text post-processing and formatting workflows
- AI-assisted refinement path for transcription output

## 4.8 Notifications
- User-specific notifications feed
- Read/update/task lifecycle actions
- Pagination-friendly API patterns and bounded fallback behavior

## 4.9 Support
- User/admin support messaging workflows
- Superadmin-side support views and actions

## 4.10 Audit Logs
- Tenant/user audit view
- Superadmin audit stream
- Index-aware query logic with bounded fallbacks to keep UI resilient

## 4.11 Superadmin Console
- Platform dashboard stats
- Company listing and management
- Company detail and controls
- Superadmin creation policy with root-controller rules
- Superadmin support and mail utilities

---

## 5) Current Route Surface (High-Level)

### App Pages
- `/`
- `/login`
- `/dashboard`
- `/record`
- `/recordings`
- `/transcriptions`
- `/formating`
- `/notifications`
- `/profile`
- `/support`
- `/audit`
- `/admin/users`
- `/superadmin` and subpages (`companies`, `users`, `support`, `audit`, `mails`, `profile`, `superadmins`)

### API Endpoints (Representative)
- `/api/auth/profile`
- `/api/auth/session`
- `/api/auth/branding`
- `/api/transcribe`
- `/api/transcribe/[transcriptionId]`
- `/api/recordings`
- `/api/formating`
- `/api/notifications`
- `/api/support`
- `/api/support/[messageId]`
- `/api/audit`
- `/api/tenants`
- `/api/tenants/[tenantId]`
- `/api/tenants/admins`
- `/api/tenants/users`
- `/api/tenants/users/[userId]`
- `/api/superadmin/*`

---

## 6) Data & Storage Model (Conceptual)

### Firestore Collections (Core)
- `users` — identity profile, role, tenant binding, permissions, active session token
- `tenants` — company profile, limits, access policy, usage aggregates
- `transcriptions` — transcript text, metadata, ownership/tenant context
- `recordings` — stored audio metadata, storage path, ownership/tenant context, transcription linkage
- `notifications` — user-targeted notifications and task states
- `auditLogs` — immutable-ish action records with actor/target/metadata

### Storage
- Firebase Storage used for audio and logo/media assets
- Signed URL patterns and metadata-based access workflows used in APIs

---

## 7) Security Implementation Summary

## 7.1 Auth & Session
- ID token verification on protected APIs
- Session token validation against user record
- Session conflict handling for concurrent logins

## 7.2 Middleware Protections
- Request rate limiting tiers
- CSRF-like checks for state-changing requests (origin/fetch-site validation)
- Security headers including CSP and related browser protections

## 7.3 Authorization
- Role and permission checks for page/API access
- Tenant boundary checks for resource access (recordings/transcriptions/users)

## 7.4 Firestore Rules
- Deny-by-default fallback
- Explicit scoped read access for selected client-read collections
- Tenant usage listener read allowances for authorized roles

## 7.5 Error Handling
- Sensitive internals avoided in public error responses where possible
- Session conflict surfaced with controlled error contract

---

## 8) Performance & Reliability Patterns
- Cursor and limit patterns for list APIs where relevant
- Bounded fallback query behavior when indexes are missing
- Removed or reduced expensive broad fallback scans in key routes
- Build-verified TypeScript stability after feature/hardening waves
- Usage/count consistency improvements in superadmin tenant stats

---

## 9) Notable Product Behaviors Implemented
- Tenant-shared recordings: saved recordings visible to tenant members according to access
- Dashboard quick actions: shown only if user has page access
- CSP updates to support audio/media + required external script origins
- Superadmin audit and notifications: resilient behavior with missing-index fallbacks
- Root controller governance via environment-configured root superadmin email

---

## 10) Deployment Architecture (Recommended)
- **Frontend + Next APIs:** Vercel
- **Auth/DB/Storage:** Firebase (Auth, Firestore, Storage)
- **Optional Python service:** Cloud Run (or equivalent)

This architecture supports production scaling with environment-managed secrets and managed runtime services.

---

## 11) Configuration & Environment (Operational)
Typical configuration groups:
- Firebase client variables (`NEXT_PUBLIC_FIREBASE_*`)
- Firebase Admin credentials (`FIREBASE_SERVICE_ACCOUNT_KEY` or split credentials)
- AI provider keys and model configuration
- SMTP/support mail settings
- Root controller email (`ROOT_SUPERADMIN_EMAIL`)
- Rate-limit tuning values
- Feature toggles (e.g., public email branding)

**Operational best practice:** keep all sensitive credentials in hosted secret managers and rotate keys periodically.

---

## 12) UI/UX State
- Authentication, dashboard, recording, transcription, admin, and superadmin surfaces are implemented
- Login supports tenant-aware branding lookup
- Layouts and controls are responsive and role-aware

---

## 13) Testing & Build State
- Application builds successfully in production mode
- Recent iterations validated after major fixes and UI changes

---

## 14) SEO/Landing Readiness (Next Phase)
The product foundation is in place for marketing pages.
Recommended next deliverables:
- Public landing page architecture
- SEO metadata strategy (titles, descriptions, OG/Twitter)
- Product feature pages and use-case pages
- Pricing / FAQ / security page
- Conversion paths (demo request, CTA funnels)

---

## 15) Known Operational Recommendations
- Ensure all exposed/dev credentials are rotated before production
- Add/maintain Firestore composite indexes for long-term performance
- If Python recorder service is externally reachable, enforce token validation there as strictly as in Next APIs
- Keep rate-limit and CSP settings environment-tuned per deployment stage

---

## 16) Product Summary
Penguin Scribe has evolved into a robust multi-tenant SaaS platform with:
- secure authentication and session controls,
- practical audio-to-transcript workflows,
- admin/superadmin governance tooling,
- resilient API behavior,
- and production-oriented hardening.

It is in a solid state to move into SEO, landing pages, and go-to-market presentation work.
