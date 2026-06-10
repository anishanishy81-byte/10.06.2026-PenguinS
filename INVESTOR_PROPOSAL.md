# Penguin Scribe — Investor Proposal
### Transforming Clinical Documentation in Surgical Pathology and Healthcare

---

> *"Every minute a pathologist spends typing is a minute not spent making a diagnosis that saves a life."*

---

## Executive Summary

**Penguin Scribe** is an AI-powered, transcription and documentation platform purpose-built for surgical pathology labs and hospitals. It combines a physical grossing workstation hardware kit — a purpose-built microphone and foot pedal station — with a desktop application and cloud platform to deliver a complete, hands-free dictation and transcription workflow at the dissection table.

Where generic transcription tools fail clinicians, Penguin Scribe succeeds: domain-accurate medical AI, a hardware device designed for gloved-hands environments, a network-independent architecture that operates inside hospital networks without requiring internet connectivity, and enterprise-grade governance that satisfies NMC, NABH, CDSCO, and ISO audit requirements.

Today, Penguin Scribe runs a hybrid transcription architecture that combines our in-house medical AI layer with enterprise speech infrastructure (currently including ElevenLabs) for production reliability and faster rollout. ElevenLabs is a temporary bridge in our stack, and we do not plan to continue long-term dependency on it. As our pathology dataset grows, we will transition to our own transcription model as the primary engine and phase out external dependence.

**We are seeking investment to scale manufacturing of the Penguin Scribe Grossing Machine hardware kit, expand our cloud platform, and accelerate deployment across government medical institutions, private pathology laboratories, and hospital networks across India and globally.**

---

## The Problem

### Clinical Documentation Is Broken — and It Is Costing Lives and Money

Surgical pathology is the diagnostic backbone of medicine. Every cancer diagnosis, every biopsy result, every post-operative tissue report flows through a pathologist who must examine tissue specimens and produce a structured, accurate report. That report is the clinical record. Its accuracy is non-negotiable.

Yet the process by which pathologists produce those reports has barely evolved in 30 years.

---

### The Grossing Table Reality

When a pathologist or pathology technician performs a **gross examination** — the physical inspection, measurement, sectioning, and description of a tissue specimen at the dissection table — they must simultaneously:

- Handle the specimen with both hands (often gloved and sterile)
- Operate dissection tools
- Maintain a sterile or clean field
- Dictate or record a detailed verbal description of what they are observing during examination
- Produce a formatted, structured clinical report from that dictation

The existing approaches to capturing this dictation are all deeply flawed:

| Method | Problem |
|--------|---------|
| Typing notes after examination | Recall error; time wasted post-procedure |
| Handheld digital recorder | Requires a free hand; recordings sent to external transcription services; delays of hours to days |
| Foot-pedal + legacy dictation software | Expensive; no AI; no cloud; outdated hardware; poor transcription accuracy on medical terminology |
| General-purpose AI tools (Otter, Whisper, etc.) | Not trained on pathology vocabulary; output requires heavy correction; not NABH/NMC compliant |
| Human transcriptionists | Expensive (₹2,50,000–₹5,00,000 per FTE/year); access to sensitive clinical audio; turnaround delay |

---

### The Scale of the Problem

- **Pathologists globally spend an estimated 35–50% of their working day on documentation tasks** — not diagnosis.
- India has fewer than **20,000 practising pathologists** against an estimated requirement of over **80,000**, according to ICMR and NMC data — a shortage that makes every hour of existing pathologist time extraordinarily valuable.
- A senior consultant pathologist in India costs a hospital **₹15,00,000–₹30,00,000 per year** in salary. If 40% of their time is consumed by documentation, that is **₹6,00,000–₹12,00,000 per year per consultant** spent on a problem that technology can solve.
- The **global medical transcription market** was valued at **$6.5 billion in 2023** and is projected to reach **$10.5 billion by 2030** (CAGR ~7.2%).
- The **Indian diagnostics and pathology market** was valued at approximately **₹80,000 crore (~$10 billion) in 2024** and is growing at 15–18% CAGR, driven by increased cancer screening, expanding private hospital networks, and government health scheme enrolment under Ayushman Bharat.

---

## The Solution: Penguin Scribe

### What We Built

Penguin Scribe is a **three-layer product stack** that works together as a single, unified grossing documentation system:

---

### Layer 1 — The Penguin Scribe Grossing Machine (Hardware)

A physical workstation kit designed for the pathology grossing table. It consists of:

- **Professional-grade directional microphone** — optimised for clear capture in laboratory acoustic environments (running water, ventilation hoods, ambient lab noise)
- **3-button USB foot pedal controller** — allowing the pathologist to **start recording, pause, save a draft, complete a session, or begin a new case** without removing their hands from the specimen
- **Compact lab-ready enclosure** — splash-resistant, cleanable, designed for clinical surface compliance
- **Plug-and-play USB connectivity** — no complex IT configuration; connects directly to the workstation running the Penguin Scribe desktop application

This hardware kit is what separates Penguin Scribe from every software-only alternative. The pathologist never needs to touch a keyboard or screen during an examination.

---

### Layer 2 — The Penguin Scribe Desktop Application

A Windows desktop application installed on the pathology workstation that:

- **Captures audio from the grossing machine as the pathologist dictates**
- Manages recording sessions: start, pause, resume, save draft, complete
- Supports **network-independent operation** — the desktop app does not require an active internet connection to record and save; audio is queued and synced automatically when connectivity is restored
- Processes voice commands via **wake-word detection** (e.g., say "Penguin, start") for voice-controlled, hands-free operation
- Supports **foot pedal button mapping** — each of the three pedal buttons is configurable to any action in the recording workflow
- Provides **active session lock management** — when a session is open on the desktop, it is locked from concurrent web access, preventing record conflicts across devices
- Automatically syncs completed and draft sessions to the cloud platform

---

### Layer 3 — The Penguin Scribe Cloud Platform

A secure, multi-tenant cloud platform accessible via web browser that:

- Stores all recordings and transcriptions in **tenant-isolated, encrypted cloud storage**
- Processes audio through a **hybrid AI transcription pipeline** — combining in-house medical AI components with selected enterprise speech infrastructure, optimised for pathology vocabulary, anatomical terminology, staging language, and clinical report structure
- Provides role-based access control — pathologist, technician, admin, and superadmin roles with granular permission boundaries
- Delivers a **complete audit trail** of every recording, transcription, edit, access, and export event
- Supports **multi-user, multi-department, multi-site** deployment under a single governed organisational account
- Provides superadmin analytics dashboards for usage, cost, and throughput monitoring
- Integrates with existing hospital IT via configurable tenant provisioning and machine management

---

## Before Penguin Scribe vs. After Penguin Scribe

### The Pathologist's Day — Before

| Workflow Step | Time & Friction |
|---|---|
| Gross examination begins | Pathologist picks up handheld recorder with one hand while handling specimen with the other |
| Dictation captured | Audio recorded to proprietary handheld device; recording quality variable; no on-the-spot transcription |
| Examination complete | Recorder removed from lab; audio file exported manually to transcription service |
| Transcription turnaround | External service returns typed report in 4–24 hours |
| Report review | Pathologist reviews transcript; corrects medical terminology errors (often 15–30 min per case) |
| Report finalised | Manually entered or copy-pasted into LIS (Laboratory Information System) |
| **Total time per case (documentation only)** | **45–90 minutes** |
| **Accuracy risk** | Terminology errors in external transcription; delay between dictation and final report |
| **Cost** | Transcriptionist salary or outsourced transcription fees |
| **Data risk** | Clinical audio leaves the organisation to an external third party |

---

### The Pathologist's Day — After Penguin Scribe

| Workflow Step | Time & Friction |
|---|---|
| Grossing machine powered on | Desktop app launches automatically; case pre-loaded |
| Gross examination begins | Pathologist presses foot pedal (left button) — recording starts immediately |
| Dictation captured | AI pipeline begins processing audio as dictation proceeds; pathologist continues examination with both hands free |
| Case pause/save | Foot pedal middle button saves draft; examination can be paused and resumed |
| Examination complete | Foot pedal right button marks session complete; audio uploaded automatically |
| AI transcription | Platform delivers structured, pathology-accurate transcript — typically within **60–120 seconds** |
| Report review | Minor review only; terminology accuracy eliminates most corrections |
| Report finalised | Transcript exported to LIS or copied directly from platform |
| **Total time per case (documentation only)** | **10–20 minutes** |
| **Accuracy improvement** | Domain-tuned AI; immediate output |
| **Cost** | Fixed monthly platform subscription + one-time hardware kit |
| **Data risk** | Audio never leaves the organisation; stored in tenant-isolated encrypted cloud |

---

### The Impact, Quantified

| Metric | Before | After | Improvement |
|---|---|---|---|
| Documentation time per case | 45–90 min | 10–20 min | **~75% reduction** |
| Transcription turnaround | 4–24 hours | 60–120 seconds | **~99% faster** |
| Terminology error correction time | 15–30 min/case | < 2 min/case | **~90% reduction** |
| External transcription cost | ₹2,50,000–₹5,00,000/year (FTE) | Included in platform subscription | **Significant saving** |
| Clinical audio data leaving organisation | Yes (external service) | No (tenant-isolated cloud) | **100% data control** |
| Pathologist hands-free during examination | No | Yes | **Full compliance** |
| Internet connectivity dependency | Yes (constant connection required) | No (network-independent desktop) | **Hospital network ready** |

---

## The Product in Depth

### What Makes Penguin Scribe Different

#### 1. Network-Independent Architecture — the Critical Feature for Indian Hospitals

Most healthcare AI tools assume constant internet connectivity. Indian hospitals do not work that way. Hospital networks across tier-2 and tier-3 cities, government medical colleges, and even large private chains frequently operate on air-gapped, restricted, or unreliable connections.

Penguin Scribe's desktop application is designed to operate without internet dependency: it records, saves drafts, and manages sessions entirely on the local machine. Audio is queued and synced to the cloud automatically the moment connectivity is available — with no data loss, no interruption to the examination workflow, and no dependency on the network being active during dictation.

This is a fundamental architectural advantage over every web-only transcription tool on the market — and a direct response to the infrastructure reality of Indian healthcare.

---

#### 2. Domain-Accurate AI — Built for Medical Language

General-purpose AI transcription tools are trained on general speech. Medical dictation is not general speech. It contains:

- Latin anatomical terminology
- Oncological staging language (TNM, Gleason, Dukes, etc.)
- Tissue morphology descriptions
- Medication names, dosages, and routes
- Procedural and surgical terminology

Penguin Scribe's transcription pipeline is configured and tuned for clinical language, delivering output that requires minimal correction compared to general-purpose alternatives.

We are continuously improving the AI performance stack as we process more domain-specific medical dictation data. With every additional validated pathology case and correction cycle, the model and post-processing pipeline improve in terminology accuracy, formatting consistency, and specialty-specific confidence.

Our near-term execution model remains hybrid by design: we use external speech infrastructure where it improves reliability and throughput, while increasing the share of in-house transcription intelligence as dataset depth improves. Our long-term target is a fully proprietary pathology transcription engine, with external services limited to contingency fallback only.

---

#### 3. Complete Hands-Free Workflow

The combination of the foot pedal controller and wake-word detection creates a genuinely **zero-touch recording workflow**. From the moment the pathologist steps up to the grossing table to the moment they walk away, they need not touch any device. This is not a convenience feature — in sterile or near-sterile clinical environments, it is a hygiene and compliance requirement.

---

#### 4. Enterprise Governance from Day One

Penguin Scribe is built with the security posture that NABH, CDSCO, and hospital IT departments across India require:

- Tenant-isolated encrypted storage (clinical audio never co-mingled across organisations)
- Full audit trail on every event (recording, access, edit, export)
- Role-based access control with granular permission management
- Machine-level cryptographic authentication for desktop clients (ECDSA challenge-signature login)
- Session conflict management (distributed lock system prevents concurrent edits)
- DPAPI-based credential storage on Windows; no plaintext secrets on device
- API hardening: no raw error message leakage, rate limiting, lockout policies

### Certification Readiness Status

- We currently do not hold formal certifications, primarily due to capital constraints during the initial build and deployment phase.
- The platform and hardware architecture have been designed to be compatible with NABH, CDSCO, ISO 13485, and HIPAA-aligned implementation requirements.
- Certification execution is part of the funded scale-up plan and is budgeted in the raise allocation.

---

#### 5. Cross-Platform Reach

Penguin Scribe is not a single-device solution:

- **Windows desktop app** for the grossing workstation
- **Web platform** accessible from any browser for report review, transcription management, and administration
- **Android mobile app** (in development) for field dictation, ward rounds, and remote use cases
- **Multi-site, multi-department deployment** under a single organisational account

---

## Market Opportunity

### Target Markets

#### Primary Market — Surgical Pathology Labs

- **Government medical institutions:** ~700 government medical colleges across India (NMC data), each with pathology departments running multiple grossing workstations
- **Private pathology chains:** Apollo Diagnostics, SRL Diagnostics, Dr Lal PathLabs, Metropolis Healthcare, Thyrocare, and independent hospital-attached labs
- **Private hospital networks:** Fortis, Manipal Hospitals, Narayana Health, Max Healthcare, and Aster DM Healthcare — all running in-house pathology departments
- **Veterinary pathology:** Growing parallel market with identical workflow needs
- **International:** US (CAP-accredited labs), GCC healthcare markets, Southeast Asia

#### Secondary Market — Broader Clinical Dictation

- General Practice (GP) consultation note dictation
- Radiology report dictation
- Surgical procedure notes
- Psychiatry and psychology clinical notes
- Legal and medico-legal report dictation

---

### Market Size

| Segment | Estimated Market Size |
|---|---|
| Global medical transcription market (2024) | $7.0 billion |
| AI-assisted clinical documentation (2024) | $1.8 billion |
| AI-assisted clinical documentation (2028, projected) | $3.9 billion |
| Indian diagnostics & pathology market (2024) | ₹80,000 crore (~$10 billion) |
| Indian diagnostics market CAGR (2024–2030) | 15–18% |
| Addressable Indian grossing workstations (estimated) | 8,000–20,000 units |
| Global addressable grossing workstations | 50,000–120,000 units |

At an estimated **hardware kit price of ₹70,000–₹1,00,000 per workstation** and a **platform subscription of ₹8,000–₹25,000/month per department**, even 1% penetration of the Indian market represents a revenue opportunity exceeding **₹100 crore annually**.

---

### Competitive Landscape

| Competitor | Weakness vs. Penguin Scribe |
|---|---|
| **Augnito** | Strong general medical dictation product, but limited pathology grossing hardware workflow, no dedicated 3-button grossing pedal model, and less focus on pathology-specific deployment controls |
| **Nuance / Dragon Medical** | Expensive (₹8,00,000+/year enterprise); no pathology-specific grossing workflow; no foot pedal integration |
| **Olympus Dictation** | Legacy hardware-only; no AI transcription; no cloud platform |
| **Otter.ai / Fireflies** | Consumer-grade; no medical compliance; requires constant internet connectivity; general vocabulary |
| **AWS Transcribe Medical / Azure** | API only; no workflow; no hardware; requires significant integration effort |
| **Human transcription services** | Slow; expensive; clinical audio leaves organisation |

**Penguin Scribe is the only solution combining dedicated grossing hardware, domain-accurate AI transcription, a network-independent architecture, and enterprise governance in a single product.**

### Detailed Competitive Comparison

| Capability | Penguin Scribe | Augnito | Dragon Medical | Otter/Fireflies | AWS/Azure APIs |
|---|---|---|---|---|---|
| Purpose-built for pathology grossing workflow | Yes | Partial | Partial | No | No |
| Dedicated grossing hardware kit (mic + 3-button pedal) | Yes | No | No | No | No |
| Voice + pedal hands-free control model | Yes | Partial | Partial | No | No |
| Hospital deployment model with network-independent desktop capture | Yes | Partial | No | No | No |
| Pathology-tuned transcription and formatting pipeline | Yes | Partial | Partial | No | No |
| End-to-end product (hardware + desktop + cloud + governance) | Yes | No | No | No | No |
| Fast India-focused deployment for tier-2 and tier-3 institutions | Yes | Partial | No | No | No |

### Traction and Validation

- **Phoenix Oncopathology** has been part of our deployment and workflow validation journey.
- **Siri Diagnostics** is a paying client and a key validation point for real-world commercial adoption.
- These deployments have helped us refine audio capture quality, pathology report formatting logic, and department-level workflow controls.

---

## Scope & Roadmap

### Current State (Live in Production)

- ✅ Web platform — recording, transcription, multi-tenant admin, audit logging, superadmin console
- ✅ Windows desktop application — sessions, foot pedal, wake-word, background sync, AI assistant
- ✅ Grossing machine hardware kit — microphone + 3-button foot pedal, production-ready
- ✅ Machine-level cryptographic authentication and session management
- ✅ Android native app — initial build complete (in testing)
- ✅ Superadmin analytics dashboard — usage, cost, throughput monitoring
- ✅ Deployed in production with active validation and commercial usage including Phoenix Oncopathology and paying client Siri Diagnostics

---

### Phase 1 — Scale & Harden (0–6 Months)

- **Hardware kit manufacturing scale-up** — move from unit assembly to batch production; negotiate ODM supplier relationships with Indian electronics manufacturers for microphone and pedal components
- LIS (Laboratory Information System) integration — direct export to LIMS platforms used in India (Cerner, Meditech, and hospital-integrated pathology modules) eliminating the copy-paste step
- CDSCO Medical Device Rules 2017 compliance documentation; NABH accreditation alignment
- Expand pilot deployments: target 5 government medical college pathology departments and 3 major private hospital chains
- CDSCO registration process initiation; BIS certification for hardware components

---

### Phase 2 — Clinical Expansion (6–18 Months)

- **Radiology dictation module** — adapted workflow for radiologists (PACS integration)
- **OPD consultation module** — adapted for outpatient department consultation note capture
- **Pre-template grossing and microscopy workflow** — users fill only variable clinical fields while structured template blocks are auto-completed
- **Pre-template reporting engine** — near-instant draft report generation in seconds, so clinicians do not need to dictate every line manually
- GeM (Government e-Marketplace) listing; empanelment with MoHFW and state health department procurement programmes
- HIPAA compliance certification for US market entry; ISO 13485 medical device quality management system implementation
- Android app production release — enabling ward-round and mobile dictation use cases
- Reseller and distributor partnerships with Indian pathology and surgical equipment suppliers

---

### Phase 3 — Platform Network Effects (18–36 Months)

- Complete transition from hybrid routing to a proprietary pathology transcription core, with external providers used only for emergency fallback
- Continuous AI model and post-processing fine-tuning on Penguin Scribe's growing clinical dictation dataset (with consent), creating a defensible, proprietary medical AI asset over time
- Expand into hospital medtech development: AI-operated hardware systems for grossing, microscopy, and connected pathology workflow automation
- Build end-to-end workflow automation across capture, template completion, reporting, QA checks, and system handoff
- Reliability-first engineering program: fail-safe operation, auditability, and uptime-focused deployment standards for hospital environments
- **LIS-native plugin** — Penguin Scribe embedded directly inside major LIMS platforms
- International expansion: US (CAP-accredited labs), GCC healthcare markets, Southeast Asia (Singapore, Malaysia, UAE)
- Enterprise API — allow hospital IT to integrate Penguin Scribe transcription into existing EHR workflows
- Explore strategic partnership or OEM licensing with pathology equipment manufacturers (e.g., Sakura Finetek, Leica Biosystems)

---

## Business Model

### Revenue Streams

| Stream | Description | Pricing Model |
|---|---|---|
| **Hardware Kit (Grossing Machine)** | One-time sale of microphone + foot pedal workstation kit | ₹70,000–₹1,00,000 per kit |
| **Platform Subscription** | Monthly/annual SaaS per department or per organisation | ₹8,000–₹25,000/month |
| **Enterprise Licence** | Organisation-wide deployment with dedicated support and SLA | Custom annual contract |
| **Implementation & Training** | Onboarding, staff training, and LIS integration services | Project-based fee |

### Unit Economics (Indicative)

- A single hospital or diagnostic lab pathology department (3–5 grossing stations) represents:
  - **Hardware revenue:** ₹2,10,000–₹5,00,000 (one-time)
  - **Platform subscription:** ₹96,000–₹3,00,000/year (recurring)
  - **Total first-year value per site:** ₹3,06,000–₹8,00,000

- **Hardware kit real unit cost (COGS):** ₹60,000–₹80,000 per kit at current production scale
- **Current hardware selling price:** ₹70,000–₹1,00,000 per kit
- **Gross hardware margin range (current):** ₹10,000–₹40,000 per kit, with margin expansion expected through volume procurement and manufacturing optimization

- Annual cost saving delivered to that hospital:
  - Reduction in external transcription costs: **₹3,00,000–₹6,00,000/year**
  - Pathologist time recovered (even 20% of documentation time): **₹3,00,000–₹6,00,000/year equivalent**
  - **ROI for the hospital: 3–6x within year one**

---

## Why Now

1. **India's diagnostic backlog crisis.** India faces a severe cancer diagnosis delay problem — the Ministry of Health and Family Welfare has acknowledged diagnostic turnaround as a national health priority under the Ayushman Bharat Pradhan Mantri Jan Arogya Yojana (AB-PMJAY) framework. Every tool that helps pathologists produce reports faster directly addresses a stated government objective.

2. **AI adoption in Indian healthcare has crossed the credibility threshold.** India's Ayushman Bharat Digital Mission (ABDM) and the National Digital Health Blueprint have created institutional and policy-level appetite for AI-assisted clinical tools that was not present five years ago. The MoHFW's push for digital health records creates a natural home for AI transcription in every pathology department.

3. **Pathology workforce shortage.** India has fewer than 1 practising pathologist per 100,000 population — well below WHO-recommended norms. ICMR and NMC projections show this gap widening through 2030. Productivity tools that stretch the existing workforce are not a nice-to-have — they are a strategic necessity for every hospital administrator and government health planner in India.

4. **Regulatory window.** CDSCO's Medical Device Rules 2017 and upcoming MoHFW guidelines on AI in healthcare are raising the compliance bar for digital health tools. Early movers who achieve CDSCO registration and NABH alignment now will have a durable barrier to entry against later entrants.

5. **No credible competitor.** There is no product on the market today — in India or globally — that combines a purpose-built grossing hardware station with a connectivity-resilient, domain-accurate AI transcription platform and enterprise governance. We are building into a genuine white space at the intersection of India's diagnostics boom and its digital health transformation.

---

## The Ask

We recommend raising **₹2 crore** in this round for a focused 18-24 month execution plan to accelerate product maturity, market entry, and reliability-led differentiation. A reasonable investor-facing structure is **10% to 15% equity**, depending on strategic value-add and follow-on commitment.

### Go-To-Market Reality and Marketing Build Plan

- We currently do not have a full-time professional marketing leader, and growth has been primarily founder-led through product, pilots, and referrals.
- This round will fund the first structured marketing build-out: healthcare marketing lead, clinical content engine, digital demand generation, and hospital partnership campaigns.
- The objective is to convert strong product validation into predictable lead flow and faster enterprise conversion.

| Use of Funds | Allocation |
|---|---|
| Hardware manufacturing scale-up and inventory financing (Grossing Machine kits) | 28% |
| Sales and clinical deployment expansion (government + private hospital networks across India) | 24% |
| Product and AI engineering (LIS integration, data pipeline, model fine-tuning, mobile) | 20% |
| Marketing team build-out and growth execution | 15% |
| Regulatory and certification execution (CDSCO, NABH alignment, BIS, HIPAA readiness) | 8% |
| Operations and working capital | 5% |

### Expected Outcomes From This Ask (24 Months)

- Deploy across 25+ hospitals and pathology centers across India
- Install 120+ grossing machine kits
- Launch pre-template grossing, microscopy, and reporting workflows for seconds-level draft report generation
- Build a stronger pathology data flywheel and shift majority transcription load to our proprietary model
- Hire a dedicated healthcare marketing function and establish repeatable hospital lead generation
- Advance certification readiness and procurement preparedness for larger institutional contracts

---

## The Team

Anish Singh Rajpurohit-Founder and CEO
Vijayrajan- Data analyst
Prince SIngh Rajpurohit- Android developer

---

## Summary

Penguin Scribe is not a generic transcription tool that happens to work in hospitals. It is a purpose-built clinical documentation system designed from the ground up for the most demanding documentation environment in medicine — the pathology grossing table.

We have built the hardware. We have built the software. We have proven the workflow. We are deploying in production.

The opportunity is a multi-billion-dollar global market — with India's own diagnostics sector growing at 15–18% annually — where every competitor is either too expensive, too generic, too slow, or too disconnected from how clinicians actually work.

Our core principle is reliability over hype. Unlike AI products that remain inconsistent in live clinical settings, Penguin Scribe is being built for dependable hospital-grade performance with practical workflow automation.

Penguin Scribe is the right product, at the right time, for a market that is ready.

---
www.penguinscribe.com
hello@penguinscribe.com
---

*This document contains forward-looking statements and market estimates based on publicly available data. All financial projections are indicative and subject to due diligence.*
