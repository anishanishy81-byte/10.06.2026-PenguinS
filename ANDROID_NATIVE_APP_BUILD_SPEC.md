# PenguinScribe Native Android Build Spec (Backend-Compatible)

## 1) Primary Goal
Build a fully native Android app (no WebView) that preserves the exact same product behavior as the current web app:
- Same backend APIs
- Same database
- Same roles/permissions logic
- Same feature set and page-level behavior
- Better Android recording experience (hands-free, low latency, stable, command-safe)

## 2) Non-Negotiable Constraints
- Do not change backend API contracts unless explicitly required for mobile-only support.
- Do not change existing database schema unless strictly necessary.
- Keep route-level and action-level permissions identical to web logic.
- Keep entity names and status values identical (notifications, tasks, recordings, transcriptions, audit, users, tenants).
- Use same auth provider and token verification flow as web app.

## 3) Tech Stack
- Language: Kotlin
- UI: Jetpack Compose + Material 3
- Navigation: Navigation Compose
- Networking: Retrofit + OkHttp + Kotlinx Serialization (or Moshi)
- Auth: Firebase Auth client, ID token to backend
- Local storage: DataStore (session + lightweight app prefs)
- Background/realtime: WorkManager + Firebase Cloud Messaging (FCM)
- Audio/recording: AudioRecord + SpeechRecognizer (with resilient restart), Foreground Service for long recording

## 4) Architecture
Use Clean-ish modular layers:
- presentation: Compose screens, view models, UI state
- domain: use-cases (record, transcribe, notify, support, profile)
- data: repositories + API services + DTO mappers
- core: auth/session manager, permissions manager, notification manager, logging, error mapper

Recommended package layout:
- app
- core/auth
- core/permissions
- core/notifications
- core/network
- feature/landing
- feature/login
- feature/dashboard
- feature/record
- feature/recordings
- feature/transcriptions
- feature/formatting
- feature/notifications
- feature/audit
- feature/support
- feature/profile

## 5) Navigation and Screen Parity (Must Match Web Features)
Logged-out flow:
1. Landing
2. Login

Logged-in flow:
1. Dashboard
2. Record
3. Recordings
4. Transcriptions
5. Formatting
6. Notifications
7. Audit
8. Support
9. Profile

Add bottom navigation for core frequent pages:
- Dashboard
- Record
- Recordings
- Transcriptions
- Notifications
- More

More screen should open:
- Formatting
- Audit
- Support
- Profile
- Logout

## 6) Authentication and Session Behavior
- Login via same auth provider as web (Firebase Auth email/password unless existing backend custom login is used).
- On successful login, obtain Firebase ID token and pass as Bearer token to backend.
- Session persistence: user stays logged in until explicit logout.
- On app start:
  - restore session
  - refresh token silently
  - if token invalid -> redirect to login
- Logout clears local session data and cached sensitive feature state.

## 7) Permissions Behavior
Prompt only when needed, but support all required capabilities:
- RECORD_AUDIO (record page)
- POST_NOTIFICATIONS (Android 13+)
- FOREGROUND_SERVICE + FOREGROUND_SERVICE_MICROPHONE (long recording)
- Optional media permissions only if file picker/upload is used

If permission denied:
- show clear reason
- show retry action
- provide "Open Settings" deep link

## 8) API Integration Rules (Same as Web)
Use the same endpoints currently used by web app:
- /api/auth/session
- /api/auth/profile
- /api/recordings
- /api/transcribe
- /api/notifications
- /api/audit
- /api/support
- /api/formating
(and other tenant/admin routes as needed by role)

For every endpoint:
- Keep request/response structure identical
- Preserve enums/status values
- Preserve server-side pagination/filtering semantics
- Preserve date/time formatting expectations

## 9) Roles and Permissions Parity
Mirror web authorization checks:
- SUPERADMIN
- ADMIN
- USER

Implement page guard matrix exactly as web:
- route visible only when page access permission exists
- action buttons hidden/disabled if permission missing
- backend remains source of truth (403/401 handling mandatory)

## 10) Realtime Notifications (Device Notification Center)
Required behavior:
- In-app notification list screen (same semantics as web)
- Native push to Android notification center for new notifications/tasks

Implementation:
1. Integrate FCM
2. Register and refresh FCM token
3. Send token to backend (user-device mapping)
4. Backend sends push when notification/task is created
5. On push received:
   - show system notification
   - deep link into Notifications screen
   - optionally mark delivered in backend audit trail

Fallback if push unavailable:
- foreground polling every 30-60s on Notifications screen only
- background periodic sync using WorkManager (battery-safe cadence)

## 11) Recording Feature (Critical Upgrade)
This feature must be better than mobile Chrome and preserve prior words when commands are spoken.

### 11.1 Recording Pipeline
- Use native audio capture (AudioRecord, 16kHz mono PCM or backend-required format)
- Keep microphone active in foreground service for long sessions
- Use buffering/chunking to avoid dropped audio
- Handle Bluetooth and wired headset transitions safely

### 11.2 Speech + Commands
Use two-stage handling:
1. Dictation transcript stream
2. Command detector stream

Supported voice commands:
- start
- stop
- save
- clear
- new line

Command parser rules:
- If phrase ends with command token, remove only command token
- Never remove words before command token
- Deduplicate repeated partial outputs (time-window de-dupe)
- Auto-restart recognizer quickly after end-of-speech/errors

### 11.3 Stop-Word Safety Requirement
For input like:
- "patient is stable stop"
output must keep:
- "patient is stable"
and only consume "stop" as command.

### 11.4 Reliability Targets
- start-to-listening latency < 500ms on typical device
- recognizer restart < 400ms after recoverable errors
- no full-session drops for 30+ minute recording under stable conditions

## 12) Data Models (Align with Web)
At minimum keep parity for:
- user profile
- recordings
- transcriptions
- notifications (including task attachment object)
- audit entries
- support messages

Use strict typed models; avoid loose maps where possible.

## 13) Error Handling and UX
- Uniform network error mapper:
  - 401 -> force reauth
  - 403 -> show permission denied
  - 429 -> show retry delay message
  - 5xx -> retry option + non-destructive fallback
- Keep optimistic UI only where web does same.
- No silent failures on record, save, task actions.

## 14) Offline and Sync Strategy
- Cache last successful screen payload for each major list screen.
- Queue retryable actions (non-destructive) when offline.
- On reconnect, sync in order and refresh UI states.

## 15) Security Requirements
- Store only minimal sensitive data locally.
- Never store raw password.
- Use encrypted storage for critical tokens if available.
- Pin trusted domains for API calls if security posture requires it.
- Ensure logs do not leak PHI/PII content.

## 16) QA Acceptance Checklist
Functional parity:
- Landing/Login/Dashboard + all 8 feature pages open and function
- Role-based visibility/actions match web app
- API responses match web behavior

Recording:
- Voice commands work repeatedly without long Chrome-like timeout behavior
- "stop" does not delete prior words
- 15-minute and 30-minute recording stability test passes

Notifications:
- New backend notification appears in in-app list and Android notification center
- Tap notification deep-links to relevant app screen

Session:
- User remains logged in across app restarts until logout

## 17) Delivery Plan
Phase 1: Foundation
- project setup, auth/session, nav shell, shared design system

Phase 2: Core features
- dashboard, record, recordings, transcriptions, formatting

Phase 3: Operational features
- notifications + FCM, audit, support, profile

Phase 4: Hardening
- performance tuning, crash fixes, battery/network optimization, release build checks

## 18) Prompt You Can Paste Into Gemini
Build a fully native Android app in Kotlin + Jetpack Compose for PenguinScribe, with no WebView, preserving exact backend and database contracts from the existing web app. Implement Landing, Login, Dashboard, Record, Recordings, Transcriptions, Formatting, Notifications, Audit, Support, and Profile with role/permission behavior matching web logic. Use Firebase Auth ID tokens for backend calls, persist session until logout, and implement FCM push notifications so new backend notifications appear in Android notification center and in-app notifications list. Implement an Android-first recording engine using AudioRecord plus command-aware speech handling where commands are start, stop, save, clear, new line, and command stripping never removes prior spoken words. Include robust error handling for 401/403/429/5xx, strict typed models, and production-ready architecture with presentation/domain/data/core layers.
