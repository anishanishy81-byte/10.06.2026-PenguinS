# Penguin Scribe — Enterprise Transcription Platform Page Content

---

## PAGE SEO METADATA

**Primary Keyword:** Enterprise Transcription Platform
**Secondary Keywords:** enterprise transcription software, AI transcription for enterprises, secure enterprise transcription, multi-tenant transcription platform, enterprise audio transcription, business transcription software, enterprise dictation platform, team transcription software, enterprise speech-to-text, governed transcription platform

**Page Title (SEO):**
`Enterprise Transcription Platform | Penguin Scribe`

**Meta Description:**
`Penguin Scribe is an enterprise transcription platform built for the security, governance, and scale demands of large organisations. Tenant-isolated storage, role-based access, full audit logging, and AI transcription — in one governed workspace.`

**Page URL:** `/enterprise`

**Canonical URL:** `https://penguinscribe.com/enterprise`

**OG Title:** `Enterprise Transcription Platform — Secure, Governed, and Built to Scale`

**OG Description:** `Penguin Scribe's enterprise transcription platform gives large organisations accurate AI transcription, complete audit trails, tenant-isolated data governance, and role-based access controls — deployable across departments without IT overhead.`

---

## HERO SECTION

### Headline (H1)
**An Enterprise Transcription Platform Built for Organisations That Cannot Afford to Get Governance Wrong**

### Sub-headline
Accurate AI transcription. Tenant-isolated data. Role-based access. Full audit logging. No third-party exposure of your recorded content.

### Supporting Copy
Enterprise organisations generate audio at scale — clinical dictations, legal proceedings, research interviews, compliance briefings, board recordings, operational reviews. Getting that audio into accurate, structured, governed text is a workflow problem that most transcription tools were not architectured to solve at the enterprise level.

Penguin Scribe is a purpose-built enterprise transcription platform: multi-tenant isolated, role-governed, audit-complete, and deployed without hardware procurement or IT infrastructure projects.

### Primary CTA
**Contact Sales**

### Secondary CTA
**Request a Demo**

### Trust Indicators
> Built for multi-department clinical, legal, and research teams. Deployed in production. 50%+ documentation turnaround reduction in live enterprise workflows.

---

## THE ENTERPRISE TRANSCRIPTION PROBLEM

### Section Title (H2)
**Why Consumer and SMB Transcription Tools Fail at Enterprise Scale**

### Body Copy
Transcription tools built for individual professionals or small teams share a common set of assumptions: single user, single device, no governance requirement, acceptable risk tolerance for data handling.

At enterprise scale, every one of those assumptions breaks down.

---

### The Four Failure Points of Consumer Transcription at Enterprise Scale

**1. Data Governance and Isolation**
Consumer transcription tools store audio and transcripts in shared cloud environments. There is no tenant isolation — your organisation's recordings co-exist with other customers' data on the same infrastructure. For a clinical organisation managing patient audio, a law firm handling client-privileged recordings, or a corporate team managing confidential strategic content, this is not an acceptable architecture.

Enterprise deployments require true tenant isolation: your data is yours, firewalled at the data layer, inaccessible to other tenants, inaccessible to the platform vendor's other customers.

Penguin Scribe enforces tenant isolation at the Firestore data layer and API layer — not just the UI level. Your workspace is architecturally separated from every other organisation on the platform.

**2. Access Control and Permission Management**
Consumer tools offer basic account access: you log in, you can access everything. Enterprise operations require granular role assignment: a junior team member can record and submit for transcription, but cannot delete files; a department head can manage team permissions but cannot access another department's workspace; a compliance officer can review audit logs but cannot alter content.

Penguin Scribe implements role-based access control (RBAC) with configurable permission sets across three role tiers — SUPERADMIN, ADMIN, and USER — with the ability to configure exactly what each role can see and do within the workspace.

**3. Audit and Traceability**
Regulated industries — healthcare, legal, financial services — require demonstrable audit trails for every document. Who created this recording? Who submitted it for transcription? Who reviewed it? Who edited it? When did each action occur?

Consumer transcription tools provide no audit logging. Penguin Scribe logs every platform action — creation, submission, delivery, review, edit, formatting, access — in a complete, tamper-evident audit trail accessible to administrators and compliance officers.

**4. Scale Without Hardware Procurement**
Traditional enterprise transcription approaches — dedicated dictation hardware, proprietary software licences, department-level infrastructure deployments — require procurement cycles, IT projects, and ongoing hardware management. They take months to deploy and require specialist IT support to maintain.

Penguin Scribe is entirely browser-based. Deploying it to a new department means creating user accounts. No hardware. No software installation. No infrastructure project.

---

## SECURITY AND COMPLIANCE SECTION

### Section Title (H2)
**Enterprise-Grade Security and Compliance — From the Ground Up**

### Body Copy
For enterprise organisations, the question is not just "does this tool transcribe accurately?" It is: "Can we deploy this tool and remain compliant with our data governance obligations?"

Penguin Scribe is built to answer that question affirmatively — with a security architecture designed for organisations that operate in regulated or high-governance environments.

---

### Tenant Isolation

Every organisation on Penguin Scribe operates within its own fully isolated tenant workspace. Tenant isolation is enforced at the Firestore database rules layer and at the API layer — not as a UI restriction that could be bypassed, but as a structural data boundary.

Your organisation's recordings, transcripts, user accounts, and configuration data are not accessible to any other organisation. Co-mingling of tenant data is architecturally prevented.

---

### Role-Based Access Control (RBAC)

Three role tiers — SUPERADMIN, ADMIN, and USER — with configurable permissions at the action level. Administrators control who can:

- Create and manage recordings
- Submit recordings for transcription
- View, review, and edit transcripts
- Apply AI formatting
- Manage other users and permissions
- Access audit logs
- Manage tenant configuration

Each permission is independently configurable. Enterprise deployments can model complex organisational hierarchies — department leads, team supervisors, individual contributors, administrative staff — within the same RBAC framework.

---

### Single-Device Session Enforcement

Penguin Scribe enforces active sessions on a single device at a time. Logging in on a new device invalidates the previous session. This prevents credential sharing, enforces individual accountability, and significantly reduces the attack surface for account-level security incidents.

Session tokens are tracked server-side — not solely in the browser. Session invalidation is immediate and propagated across the platform.

---

### CSRF Protection

All state-changing operations in Penguin Scribe are protected against Cross-Site Request Forgery (CSRF) attacks. CSRF tokens are validated server-side for every operation — creating recordings, submitting transcriptions, managing users, modifying permissions.

---

### API Rate Limiting

All API endpoints are rate-limited to prevent abuse, credential stuffing, and denial-of-service patterns. Rate limiting is applied per endpoint and per authenticated user — not just at the perimeter.

---

### Firestore Deny-by-Default Security Rules

Firestore database access is configured with a deny-by-default rule set. No data is accessible unless explicitly permitted by a validated rule. Every data access path is individually permissioned — there are no open or permissive wildcard rules that could expose data beyond the intended access boundary.

---

### Audit Trail

Every platform action is logged with:

- Actor identity (user account)
- Action type (create, read, update, delete, submit, review, edit)
- Timestamp
- Resource identifier (recording ID, transcript ID, document ID)
- Outcome

The audit trail is accessible to Administrators and is retained for the duration defined in the platform's data retention policy. It is available for internal governance reviews, regulatory audits, and compliance evidence.

---

### Content Security Policy (CSP) Headers

Penguin Scribe implements Content Security Policy headers to restrict the sources from which scripts, styles, and other resources can be loaded — reducing the attack surface for cross-site scripting (XSS) and injection attacks.

---

### Data Residency and Sub-Processors

Penguin Scribe uses Firebase (Google Cloud) for data storage and authentication, with AI transcription processed via a third-party AI provider under data processing agreements. Full sub-processor disclosure is available in the [Privacy Policy](/privacy-policy).

Organisations with specific data residency requirements should engage the enterprise sales team to discuss deployment configuration options.

---

### Regulatory Alignment

Penguin Scribe's architecture is designed to support compliance with:

- **India DPDP Act 2023** — Data Principal rights, consent and notice obligations, cross-border transfer restrictions
- **GDPR and UK GDPR** — Lawful basis for processing, data subject rights, data processor obligations
- **CCPA** — California Consumer Privacy Act data rights

Compliance responsibility is shared: Penguin Scribe provides the technical controls and governance infrastructure; the deploying organisation is responsible for ensuring its use of the platform aligns with applicable law and their own compliance obligations.

---

## HOW PENGUIN SCRIBE ENTERPRISE WORKS

### Section Title (H2)
**How Enterprise Deployment Works**

---

### Step 1 — Tenant Setup

Your organisation is provisioned as an isolated tenant on the Penguin Scribe platform. Your workspace is configured with your organisation name, branding parameters, user seats, and transcription allowance — according to your enterprise agreement.

Setup requires no hardware, no software installation, and no IT infrastructure work. Deployment to a new department means creating user accounts.

---

### Step 2 — User and Role Configuration

Your administrator assigns roles and permissions for every team member:

- **ADMIN users** — manage team members, permissions, recordings, and workspace configuration
- **USER users** — record, submit for transcription, review transcripts, and apply formatting, according to their configured permission set

User onboarding is immediate. New team members are activated and operational within minutes of account creation.

---

### Step 3 — Recording and Transcription

Team members record using standard or hands-free mode — in any browser, on any device. Recordings are saved automatically to the organisational workspace. Authorised team members submit recordings for AI transcription from the recordings library or dashboard.

The AI transcription engine processes submissions and returns clean transcript text, calibrated for the domain vocabulary of the submitting team (clinical, legal, research, operational).

---

### Step 4 — Review, Formatting, and Distribution

Transcripts are reviewed and edited within the platform. The AI formatting module structures reviewed transcripts into professional documents. Formatted documents are accessible within the workspace to all authorised team members — ready to be copied to downstream systems, filed in practice management platforms, or distributed by administrative staff.

---

### Step 5 — Ongoing Governance

The administrator has continuous visibility of the team workspace:

- All recordings in the workspace, with attribution and timestamps
- All transcriptions submitted, delivered, and reviewed
- Full audit trail for every document action
- User account and permission management
- Workspace-level usage monitoring

---

## BUYER PERSONA SECTIONS

### Section Title (H2)
**What Penguin Scribe Means for Every Stakeholder**

---

### For the CTO and IT Security Team

**What You Need to Know:**
You need to know that deploying Penguin Scribe will not create a governance liability. That the data architecture is sound. That access controls are meaningful. That audit obligations can be met.

**What Penguin Scribe Delivers:**
- Tenant isolation enforced at the data layer — not the UI layer
- Firestore deny-by-default rules — no open data paths
- CSRF protection on all state-changing operations
- Single-device session enforcement with server-side token tracking
- API rate limiting across all endpoints
- Full audit log exportable for SIEM integration
- CSP headers and XSS mitigation
- No hardware procurement, no infrastructure project — browser-based deployment only
- Sub-processor disclosure and data processing documentation available

**The Outcome:**
Penguin Scribe deploys without a hardware or infrastructure project. The security architecture is documentable for your governance review. The audit trail meets the evidence requirements of your compliance function.

---

### For Operations and Procurement

**What You Need to Know:**
Enterprise transcription has traditionally been expensive — per-minute outsourcing fees, hardware procurement cycles, ongoing maintenance costs, and the hidden cost of human transcription errors that require correction.

**What Penguin Scribe Delivers:**
- Subscription pricing with custom enterprise allowances — no per-minute outsourcing fees
- Browser-based deployment — no hardware procurement, no software licences to manage
- Immediate deployment to new team members — no IT project overhead
- Reduction in outsourced transcription service costs
- Reduction in paralegal and administrative time spent on manual transcription
- Scalable to new departments without new infrastructure

**ROI Illustration:**
A team using an external transcription service at a standard per-audio-minute rate for 20 hours of monthly dictation spends significantly more per month than a Penguin Scribe Enterprise subscription covering the same volume — without the queue delay, without the third-party data exposure, and without the correction overhead that external transcription services routinely generate.

**The Outcome:**
Lower per-document cost. Faster document turnaround. Reduced administrative overhead. Measurable ROI within the first billing cycle.

---

### For C-Suite and Organisational Leadership

**What You Need to Know:**
Your teams are spending time on documentation that AI should be handling. That time has a cost: slower patient throughput, delayed client correspondence, backlogged research outputs, missed billable hours.

**What Penguin Scribe Delivers:**
- 50%+ reduction in documentation turnaround time — validated in production clinical environments
- Consistent documentation output across the organisation — not dependent on individual typing speed or availability
- Governance infrastructure that supports rather than burdens compliance obligations
- Scalable across every department that generates voice-to-text content: clinical, legal, research, operations, HR, compliance

**The Outcome:**
Penguin Scribe is a productivity infrastructure investment. The return is measured in hours recovered per team member per week — and the compounding benefit of documentation being produced faster, more accurately, and in a governed, auditable system.

---

### For Department Heads — Clinical, Legal, Research, and Operations

**What You Need to Know:**
Your team needs a transcription tool that works in the way your team works — not a generic tool that requires your team to adapt around its limitations.

**What Penguin Scribe Delivers:**
- Domain-specific AI transcription calibrated for clinical, legal, and research vocabulary
- Hands-free recording for clinical environments — gross examination, surgical dictation, procedural documentation
- Standard browser-based recording for desk-based or mobile documentation workflows
- Role-based access that maps to your team hierarchy — seniors, supervisors, juniors, administrative support
- Centralised workspace so the whole team's recordings and transcripts are governed in one place

**The Outcome:**
Your team produces documentation faster, more accurately, and without the operational overhead of managing a separate dictation system, transcription service, and storage location for every document type.

---

## ENTERPRISE FEATURE SET

### Section Title (H2)
**What the Enterprise Platform Includes**

---

**Custom Transcription Allowance**
Enterprise plans are configured with a monthly transcription allowance tailored to your organisation's volume requirements. No per-minute fees within the agreed allowance. No transcription cap constraints that don't fit your workflow.

**Custom User Seats**
Enterprise plans include a custom combination of ADMIN and USER seats — sized to your team. Multi-department organisations can have separate workspace configurations for each functional area, or a unified workspace with department-level role segmentation.

**Tenant-Isolated Workspace**
Your organisation's data is structurally isolated from every other organisation on the platform — at the Firestore data layer and API layer. Not a UI-level separation: an architectural data boundary.

**Role-Based Access Control (RBAC)**
ADMIN and USER roles with configurable permission sets. Map to your organisational hierarchy. Configure independently for every team member.

**Full Audit Trail**
Every recording, transcription, and document action logged with actor identity, timestamp, action type, and resource identifier. Accessible to administrators. Available for compliance evidence.

**Single-Device Session Enforcement**
Server-side session token tracking. Logging in on a new device invalidates the previous session. No credential sharing. Individual accountability enforced at the platform level.

**AI Transcription — Domain Calibrated**
The transcription engine handles medical, legal, research, and operational vocabulary. Structured dictation patterns, domain-specific terminology, and professional speech — not just conversational audio.

**Hands-Free Recording**
Voice command recording (Start / Stop / Finish) for clinical and procedural environments. No device interaction required. Available to every user in the workspace.

**AI Document Formatting**
The formatting module converts reviewed transcript text into structured professional documents. One workflow: dictate → transcribe → review → format → distribute.

**In-Platform Review and Editing**
All transcripts reviewed and edited within the platform. No downloading, no external tools, no file transfers. All edits tracked in the audit trail.

**Recordings Library and Dashboard**
Centralised view of all recordings in the workspace — attributed, timestamped, linked to transcripts. Accessible to authorised team members according to their role.

**Browser-Based, No Hardware Required**
Runs in any modern browser on any device — desktop, laptop, tablet, mobile. No hardware procurement, no software installation, no IT infrastructure project.

**Enterprise Onboarding Support**
Enterprise customers receive dedicated onboarding support — workspace configuration, user setup, role mapping, and workflow integration guidance from the Penguin Scribe team.

**Dedicated Account Management**
Enterprise plans include a dedicated account contact for ongoing support, usage reviews, and plan configuration adjustments as your organisation scales.

---

## INDUSTRY SECTIONS

### Section Title (H2)
**Penguin Scribe Enterprise — Across Every Regulated Industry**

---

### Healthcare and Clinical Organisations

**The Application:**
Hospitals, pathology departments, clinical practices, and specialist centres generate high volumes of clinical dictation across multiple specialties. Governance requirements are stringent: patient data protection, clinical audit trails, access controls that prevent unauthorised access to patient-linked audio.

**Enterprise Fit:**
Tenant isolation ensures patient-linked clinical audio is never exposed to other organisations. Role-based access ensures only credentialled clinical staff and authorised administrators can access recordings and transcripts. The audit trail provides the traceability required for clinical governance and accreditation. Hands-free recording enables dictation in procedural and gross examination environments.

**Documented Outcome:**
50%+ reduction in pathology report turnaround time in production clinical deployment at Phoenix Oncopathology — Penguin Scribe's founding use case.

---

### Legal and Professional Services

**The Application:**
Law firms, chambers, in-house legal departments, and legal service providers generate privileged and confidential audio at scale. Data sovereignty is a professional duty, not a preference. Audit trails support professional indemnity and regulatory compliance.

**Enterprise Fit:**
Tenant isolation ensures client-privileged audio is architecturally separated from all other organisations' data. The audit trail provides SRA-relevant traceability of every document action. Role-based access ensures partners, associates, paralegals, and administrative staff have differentiated access. The no-AI-training clause protects client confidentiality at the contractual level.

---

### Research Institutions and Universities

**The Application:**
Research institutions, university departments, and public sector research organisations generate significant audio from interviews, field observations, focus groups, and academic dictation. Data handling requirements include ethical approval conditions, participant confidentiality obligations, and institutional data governance policies.

**Enterprise Fit:**
Tenant isolation ensures research participant data does not co-mingle with other organisations' data. Role-based access supports research team hierarchies — PIs, co-investigators, research assistants, administrative support. The audit trail supports research integrity obligations and institutional review.

---

### Corporate Enterprises — Operations, Compliance, and HR

**The Application:**
Large corporate organisations generate documentation from meetings, compliance briefings, operational reviews, HR interviews, and strategic planning sessions. The challenge is volume, consistency, and governance — ensuring that documentation is produced uniformly across teams and stored in accessible, governed, auditable records.

**Enterprise Fit:**
The Penguin Scribe enterprise platform provides a consistent documentation infrastructure across every department that generates audio content. Centralised workspace governance, configurable access controls, and the full audit trail meet the documentation governance requirements of compliance, HR, legal, and operations functions simultaneously.

---

## COMPARISON SECTION

### Section Title (H2)
**Enterprise Transcription Platform — How Penguin Scribe Compares**

| | Outsourced Transcription Service | Dedicated Enterprise Dictation System | Generic Cloud AI Tool | **Penguin Scribe Enterprise** |
|---|:---:|:---:|:---:|:---:|
| **True tenant data isolation** | ❌ | ⚠️ On-premise only | ❌ | ✅ |
| **Role-based access control** | ❌ | ⚠️ Limited | ❌ | ✅ |
| **Full audit trail** | ❌ | ⚠️ Some | ❌ | ✅ |
| **Immediate transcription (no queue)** | ❌ | ✅ | ✅ | ✅ |
| **Accurate domain vocabulary** | ⚠️ Typist-dependent | ⚠️ Varies | ❌ | ✅ |
| **Hands-free recording** | ❌ | ⚠️ Foot pedal only | ❌ | ✅ |
| **No hardware procurement** | ❌ | ❌ | ✅ | ✅ |
| **Browser-based, any device** | ❌ | ❌ | ✅ | ✅ |
| **AI formatting post-transcription** | ❌ | ❌ | ❌ | ✅ |
| **Content not used for AI training** | ⚠️ Unclear | N/A | ❌ | ✅ |
| **Single-device session enforcement** | N/A | ❌ | ❌ | ✅ |
| **CSRF protection on all operations** | N/A | ❌ | ❌ | ✅ |
| **Custom transcription allowance** | ✅ (at cost) | ⚠️ Licence-dependent | ❌ | ✅ |
| **Dedicated enterprise onboarding** | ⚠️ Account manager | ✅ | ❌ | ✅ |

---

## FAQ SECTION

### Section Title (H2)
**Frequently Asked Questions — Enterprise Transcription Platform**

---

**How is Penguin Scribe's tenant isolation different from standard cloud multi-tenancy?**
Most cloud SaaS applications implement multi-tenancy at the application layer — your data is logically separated in the UI, but may reside on shared database infrastructure with permissive access rules. Penguin Scribe enforces tenant isolation at the Firestore database rules layer: access to any data requires validation of both authentication and tenant membership at the rule level. There are no wildcard rules that could expose cross-tenant data. The boundary is structural, not presentational.

---

**Can we configure different permission levels for different team members?**
Yes. Penguin Scribe implements role-based access control with three tiers: SUPERADMIN (platform-level), ADMIN (workspace management), and USER (operational access). Within each tier, specific permissions can be configured independently — controlling who can create recordings, submit transcriptions, view or edit transcripts, manage users, and access audit logs.

---

**Does the enterprise plan support multiple departments within one organisation?**
Yes. An Enterprise workspace can be configured with multiple admin accounts — allowing different department heads or team leads to manage their respective teams within the same organisational tenant. Alternatively, organisations requiring strong departmental separation can be provisioned with separate tenant workspaces. Contact the enterprise team to discuss the configuration that fits your structure.

---

**How is the audit trail structured, and can it be exported?**
The audit trail logs every platform action with actor identity, action type, timestamp, and resource identifier. It is accessible within the platform to administrators. For organisations that need to integrate audit data with SIEM systems or export for regulatory evidence, contact the enterprise team to discuss export options.

---

**What happens to recordings after transcription is complete?**
Recordings are retained in the workspace alongside their associated transcripts. They are not deleted post-transcription. Retention policy and deletion management is configurable within the Enterprise plan. Contact the enterprise team to discuss retention requirements specific to your organisation.

---

**Is there a per-minute charge for transcription on the enterprise plan?**
No. Enterprise plans are configured with a monthly transcription allowance agreed at the time of contract. There is no additional per-minute charge within the agreed allowance. Overage terms, if applicable, are specified in the enterprise agreement.

---

**Can recordings and transcripts be exported from the platform?**
Transcript content can be copied or exported from the platform for filing in downstream systems. Contact the enterprise team to discuss bulk export options or integration requirements with practice management, EMR, or document management systems.

---

**Is Penguin Scribe suitable for HIPAA-regulated environments?**
Penguin Scribe is built with enterprise-grade security and data governance. However, Penguin Scribe does not currently offer a specific BAA (Business Associate Agreement) as part of a standard enterprise plan. Organisations operating under HIPAA obligations should engage the enterprise team to discuss data handling requirements and available contractual provisions.

---

**What onboarding support is included with the Enterprise plan?**
Enterprise customers receive dedicated onboarding support: workspace configuration, user account setup, role and permission mapping, and workflow integration guidance. A dedicated account contact is assigned for ongoing support and plan configuration adjustments as your organisation grows.

---

**How quickly can Penguin Scribe be deployed to a new department?**
Browser-based deployment means a new department can be operational within hours of contract completion — no hardware procurement, no software installation, no IT infrastructure work. User accounts are created by the administrator and are immediately active.

---

**What is Penguin Scribe's approach to data used for AI model training?**
Penguin Scribe's Terms of Service explicitly prohibit the use of any user-generated content — recordings, transcripts, or any other data — for AI training purposes. This prohibition is contractual and applies to all plans, including Enterprise. Enterprise customers may request explicit contractual confirmation of this provision as part of the enterprise agreement.

---

**Who do we contact to start the enterprise evaluation process?**
Contact the Penguin Scribe team via the enterprise enquiry form or by emailing hello@penguinscribe.com. A member of the enterprise team will respond within one business day to schedule an initial discovery call and demo tailored to your organisation's use case, team size, and governance requirements.

---

## CLOSING CTA SECTION

### Section Title (H2)
**Ready to Deploy a Governed Transcription Platform Across Your Organisation?**

### Body Copy
Enterprise transcription is not a small-team problem solved at scale — it is a governance problem, a security problem, a productivity problem, and an accuracy problem, all at once. Penguin Scribe is built to solve all four.

Talk to the enterprise team. We will understand your organisation's workflow, governance requirements, and team structure — and show you exactly how Penguin Scribe maps to your deployment.

### Primary CTA Button
**Contact Sales**

### Secondary CTA Button
**Request a Demo**

### Secondary CTA Button 2
**View Pricing**

### Supporting Information
> Enterprise enquiries receive a response within one business day. All initial conversations are confidential and carry no commitment.

### Contact Details for Enterprise Enquiries
- **Email:** hello@penguinscribe.com
- **Alternative:** penguinbiotechteam@gmail.com

---

## INTERNAL LINKING SUGGESTIONS (For Developer / SEO)

| Anchor Text | Target Page |
|---|---|
| "hands-free recording" | `/features/hands-free-voice-recording` |
| "AI transcription" | `/features/ai-transcription` |
| "AI formatting module" | `/features` |
| "audit trail" | `/features#audit-logs` |
| "role-based access control" | `/features#admin-controls` |
| "Transcription for Doctors" | `/solutions/transcription-software-for-doctors` |
| "Transcription for Lawyers" | `/solutions/transcription-for-lawyers` |
| "Pricing page" | `/pricing` |
| "Privacy Policy" | `/privacy-policy` |
| "Terms of Service" | `/terms-of-service` |
| "Contact Sales" | `/contact` |
| "Request a Demo" | `/contact` |

---

## SCHEMA MARKUP SUGGESTIONS (For Developer)

```json
{
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  "name": "Penguin Scribe — Enterprise Transcription Platform",
  "applicationCategory": "BusinessApplication",
  "description": "Enterprise transcription platform with tenant-isolated data governance, role-based access control, full audit logging, AI transcription, hands-free recording, and AI document formatting. Built for healthcare, legal, research, and corporate enterprise organisations.",
  "operatingSystem": "Web Browser",
  "offers": {
    "@type": "Offer",
    "url": "https://penguinscribe.com/pricing",
    "eligibleCustomerType": "http://purl.org/goodrelations/v1#Business"
  },
  "featureList": [
    "Tenant-isolated data architecture",
    "Role-based access control (RBAC)",
    "Full audit trail with actor identity and timestamps",
    "Single-device session enforcement",
    "CSRF protection on all operations",
    "Firestore deny-by-default security rules",
    "AI transcription for domain-specific vocabulary",
    "Hands-free voice recording",
    "AI document formatting",
    "Custom transcription allowance",
    "Custom user seats",
    "Enterprise onboarding support",
    "No content used for AI training"
  ],
  "audience": {
    "@type": "Audience",
    "audienceType": "Enterprise Organisations, Healthcare Systems, Law Firms, Research Institutions, Corporate Legal and Compliance Teams"
  },
  "publisher": {
    "@type": "Organization",
    "name": "Penguin Biotechnologies PVT LTD",
    "url": "https://penguinscribe.com",
    "contactPoint": {
      "@type": "ContactPoint",
      "email": "hello@penguinscribe.com",
      "contactType": "sales"
    }
  }
}
```

---

*— End of Enterprise Transcription Platform Page Content —*
