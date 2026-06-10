# Penguin Scribe — Pricing Page Content

---

## PAGE HERO

### Headline
**Simple, Transparent Pricing Built for Organizations**

### Sub-headline
No hidden fees. No per-transcription surprises. Pick the plan that fits your team — and scale when you are ready.

### Billing Toggle (UI Element)
`Monthly` | `Annual` ← *Save up to 20% with annual billing*

---

## PRICING TIERS

---

### PLAN 1 — STARTER

**Badge:** None

**Tagline:**
*For small teams getting started with structured transcription workflows.*

**Target Audience:** Small teams and startups that need a governed, professional transcription setup without the complexity of a full enterprise deployment.

**Price:**
- Monthly: **[£/$ XX /month]**
- Annual: **[£/$ XX /month]** *(billed annually — save ~20%)*

**CTA Button:** Get Started

---

#### What's Included

**Users & Access**
- 1 User account
- 1 Admin account
- Role-based access control (User + Admin roles)
- Tenant workspace with full isolation

**Recording**
- In-browser audio recording
- Unlimited recording sessions
- Audio playback and preview before saving
- Company recordings library access (shared within tenant)

**Transcription**
- **1.5 hours of transcription per month** (~90 minutes of processed audio)
- AI-powered transcription pipeline
- Transcription history and copy tools
- Transcription management (view, edit where permitted)

**Formatting**
- **Up to 15,000 words formatted per month**
- *(Calculated from average Starter transcription volume)*
- AI-assisted post-transcription text refinement
- Structured output formatting

**Platform Features**
- Dashboard with quick actions
- Notifications (in-app)
- Basic support messaging (user-to-platform)
- Audit log access (user-scoped activity)
- Profile management

**Security**
- Firebase Authentication
- Server-tracked single-device session enforcement
- CSRF protection and API rate limiting
- CSP headers and Firestore security rules

**Support**
- Standard in-app support messaging
- Community / documentation resources

---

### PLAN 2 — PRO

**Badge:** ⭐ Most Popular *(visually highlighted — recommended plan)*

**Tagline:**
*For growing companies that need more capacity, more admins, and more governance.*

**Target Audience:** Mid-size organizations and growing teams that need higher transcription volumes, multi-admin management, and deeper operational controls.

**Price:**
- Monthly: **[£/$ XX /month]**
- Annual: **[£/$ XX /month]** *(billed annually — save ~20%)*

**CTA Button:** Get Started

---

#### What's Included — Everything in Starter, plus:

**Users & Access**
- **2 User accounts**
- **2 Admin accounts**
- Full role and permission management per user
- Granular per-module permission configuration
- Tenant access policy controls

**Recording**
- Everything in Starter

**Transcription**
- **5 hours of transcription per month** (~300 minutes of processed audio)
- All Starter transcription features
- Full transcription management with edit history

**Formatting**
- **Up to 50,000 words formatted per month**
- *(Calculated from average Pro transcription volume)*
- All Starter formatting features

**Platform Features**
- Full dashboard with admin user management block
- Admin user management panel (`/admin/users`)
- Full audit log access (tenant-scoped with admin visibility)
- Notifications (in-app, full lifecycle management)
- Full support messaging with admin-level visibility

**Security**
- All Starter security features
- Full audit trail for admin actions and account changes
- Session conflict logging and governance controls

**Support**
- Priority in-app support messaging
- Faster response SLA *(see SLA terms)*

---

### PLAN 3 — ENTERPRISE

**Badge:** Enterprise

**Tagline:**
*For large organizations that need custom scale, dedicated governance, and platform-level control.*

**Target Audience:** Large enterprises, managed service providers, and organizations deploying Penguin Scribe across multiple business units or client accounts.

**Price:**
- **Custom pricing** — tailored to your organization's size, usage, and requirements.

**CTA Button:** Get a Custom Quote *(links to custom quote form)*

---

#### What's Included — Everything in Pro, plus:

**Users & Access**
- **Custom number of users and admins** — configured to your organization
- Multi-tenant deployment support (multiple company workspaces)
- Superadmin Console access (optional — for managed deployments)

**Recording**
- Unlimited recording sessions and storage *(subject to negotiated limits)*

**Transcription**
- **Custom transcription volume** — negotiated based on organizational need
- Priority processing pipeline allocation

**Formatting**
- **Custom formatting volume** — matched to transcription allocation
- Advanced formatting workflow configuration

**Platform Features**
- Full platform access: all modules, all pages, all governance tooling
- Superadmin Console (for multi-tenant governance deployments)
- Company (tenant) creation and lifecycle management
- Platform-wide audit stream
- Superadmin account management with root-controller policy
- Custom mail and communication utilities
- Platform usage dashboard and statistics

**Deployment & Integration**
- Dedicated deployment guidance (Vercel + Firebase architecture)
- Environment and secrets management consultation
- Firebase Firestore index setup and performance optimization
- Optional Python recorder API setup support
- Custom onboarding mail flows for tenant provisioning

**Security**
- All Pro security features
- Security configuration review and hardening guidance
- Rate-limit and CSP tuning per environment (dev / staging / production)
- Firestore composite index setup for long-term query performance
- Credential rotation guidance and environment variable audit

**Support**
- Dedicated support channel
- Agreed response SLA
- Onboarding and setup assistance
- Ongoing platform governance consultation

---

## PLAN COMPARISON TABLE

*Full side-by-side feature matrix for the pricing page.*

| Feature | Starter | Pro | Enterprise |
|---|:---:|:---:|:---:|
| **Users** | 1 | 2 | Custom |
| **Admins** | 1 | 2 | Custom |
| **Transcription/month** | 1.5 hrs | 5 hrs | Custom |
| **Formatting words/month** | 15,000 | 50,000 | Custom |
| **In-browser recording** | ✅ | ✅ | ✅ |
| **Company recordings library** | ✅ | ✅ | ✅ |
| **AI transcription pipeline** | ✅ | ✅ | ✅ |
| **Transcription management** | ✅ | ✅ | ✅ |
| **Post-transcription formatting** | ✅ | ✅ | ✅ |
| **Dashboard** | ✅ | ✅ | ✅ |
| **Notifications** | ✅ | ✅ | ✅ |
| **Audit logs (user-scoped)** | ✅ | ✅ | ✅ |
| **Audit logs (admin-scoped)** | ❌ | ✅ | ✅ |
| **Audit logs (platform-wide)** | ❌ | ❌ | ✅ |
| **Admin user management** | ❌ | ✅ | ✅ |
| **Granular permission controls** | ❌ | ✅ | ✅ |
| **Tenant access policy** | ❌ | ✅ | ✅ |
| **Support messaging** | Standard | Priority | Dedicated |
| **Superadmin Console** | ❌ | ❌ | ✅ |
| **Multi-tenant management** | ❌ | ❌ | ✅ |
| **Custom onboarding** | ❌ | ❌ | ✅ |
| **Deployment support** | ❌ | ❌ | ✅ |
| **Custom quote form** | ❌ | ❌ | ✅ |
| **Agreed SLA** | ❌ | ❌ | ✅ |

---

## BILLING SECTION

### Annual Billing Note
> Choose annual billing and save up to **20%** compared to monthly pricing. Billed once per year. Cancel before renewal to avoid next billing cycle.

### Monthly Billing Note
> Pay monthly with full flexibility. Cancel any time — no lock-in contracts on Starter or Pro plans.

### Enterprise Billing Note
> Enterprise agreements are structured to your organization's requirements — annual contracts, volume pricing, and multi-tenant licensing available. [Get a Custom Quote] to start the conversation.

---

## LIMIT CALCULATION TRANSPARENCY SECTION

### Section Title
**How Are Limits Calculated?**

### Body Copy
Transcription limits are measured in **audio processing time** — the length of audio submitted for transcription per calendar month.

Formatting limits are measured in **words** — the total volume of transcription text submitted for AI-assisted formatting per calendar month.

| | Starter | Pro | Enterprise |
|---|---|---|---|
| Transcription limit | 1.5 hrs/month (≈ 90 mins audio) | 5 hrs/month (≈ 300 mins audio) | Custom |
| Estimated word output | ~13,500 words transcribed | ~45,000 words transcribed | Custom |
| Formatting limit | 15,000 words/month | 50,000 words/month | Custom |

> Limits reset at the start of each calendar month. Unused allowance does not roll over.

---

## ENTERPRISE CUSTOM QUOTE FORM

### Section Title
**Talk to Us About Enterprise**

### Intro Copy
Every large organization has different requirements. Tell us about yours and we will come back to you with a pricing proposal shaped around your team size, usage volume, and deployment needs.

### Form Fields
- **Full Name** *(required)*
- **Work Email** *(required)*
- **Organization Name** *(required)*
- **Job Title / Role** *(optional)*
- **Team Size** — dropdown: 1–10 / 11–50 / 51–200 / 200+ *(required)*
- **Expected Monthly Transcription Volume** — dropdown: < 5 hrs / 5–20 hrs / 20–100 hrs / 100+ hrs *(required)*
- **Number of Company Tenants Needed** — dropdown: 1 / 2–5 / 6–20 / 20+ *(optional)*
- **Anything specific you need?** — free text *(optional)*
- **How did you hear about Penguin Scribe?** *(optional)*

### Submit Button
**Send My Quote Request**

### Post-Submit Message
> Thank you — we will review your request and get back to you within **1 business day** with a tailored proposal.

---

## FAQ SECTION

### Section Title
**Pricing Questions, Answered**

---

**Can I change plans after signing up?**
Yes. You can upgrade from Starter to Pro at any time. Upgrades take effect immediately and you are billed the pro-rated difference. Downgrades take effect at the end of the current billing cycle.

---

**What happens if I hit my transcription limit?**
You will be notified when you are approaching your monthly limit. Once the limit is reached, transcription submissions are paused until the next billing cycle. You can upgrade your plan at any time to increase your allowance.

---

**What happens if I hit my formatting limit?**
Formatting submissions are paused once the monthly word limit is reached. Your existing transcriptions and formatted outputs remain fully accessible. Upgrade to Pro or contact us if you need higher formatting volume.

---

**Are admin accounts counted as users?**
No. Admin accounts and user accounts are separately counted. A Starter plan includes 1 user and 1 admin — these are separate seats.

---

**Can I add more users or admins beyond the plan limit?**
Additional seats beyond plan limits are available on Enterprise plans. If you are on Starter or Pro and need more seats, consider upgrading to the next tier or requesting a custom Enterprise quote.

---

**Is my data isolated from other organizations?**
Yes. Penguin Scribe is a true multi-tenant platform. Your organization's recordings, transcriptions, users, and settings are fully isolated from every other company on the platform. No data crosses tenant boundaries.

---

**Do you offer discounts for non-profits or educational institutions?**
We consider discounted pricing for qualifying non-profit and educational organizations. [Contact us] to discuss your situation.

---

**What payment methods are accepted?**
[Add your accepted payment methods here — e.g. major credit/debit cards, bank transfer for annual Enterprise contracts.]

---

**Is there a contract or minimum commitment?**
Starter and Pro plans are flexible — month-to-month with no long-term contract. Annual plans require a 12-month commitment but offer a significant discount. Enterprise agreements are structured individually.

---

**Can I get a demo before committing to a plan?**
Yes. [Request a Demo] to see Penguin Scribe in action before choosing a plan. No credit card required.

---

## TRUST / SECURITY REASSURANCE BLOCK

### Headline
**Your data is safe. Your sessions are protected. Your organization is isolated.**

### Points
- 🔒 **Server-tracked sessions** — single-device enforcement, active conflict detection
- 🛡️ **CSRF + rate-limit protection** on every API endpoint
- 📋 **Audit logs** — full action traceability on every plan
- 🏢 **Tenant isolation** — complete data separation between organizations
- 🔐 **Firebase Security Rules** — deny-by-default with explicit allow-lists
- ✅ **Production-grade** — CSP headers, error-safe API responses, bounded query behavior

---

## CLOSING CTA SECTION

### Headline
**Ready to Get Started?**

### Body Copy
Choose the plan that fits your team today. Upgrade when you are ready to scale. Or talk to us directly if your organization needs something built around your specific requirements.

### CTA Buttons
- **Get Started — Starter** → [Starter CTA]
- **Get Started — Pro** *(highlighted)* → [Pro CTA]
- **Get a Custom Quote — Enterprise** → [Enterprise Quote Form]

---

*— End of Pricing Page Content —*
