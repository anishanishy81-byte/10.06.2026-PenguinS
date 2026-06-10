# Security Secret Rotation and Emergency Revoke Runbook

## Purpose
This runbook defines how PenguinScribe handles secret lifecycle in production:
- regular rotation
- emergency revoke
- validation after rotation
- rollback strategy

## Scope
Applies to all production credentials, including:
- Firebase Admin service account credentials
- OpenAI API keys
- ElevenLabs API keys
- SMTP credentials
- Google Sheets integration credentials
- Internal endpoint shared secrets

## Policy
- Production secrets must be sourced from a managed secret backend.
- Plaintext secret files are prohibited on production servers.
- Secrets must never be returned in API responses or unredacted logs.
- Any exposed or suspected-exposed secret is treated as compromised.

## Required Environment Controls
- `SECRETS_BACKEND` must be configured to an approved backend.
- `ALLOW_PLAINTEXT_ENV_SECRETS` must not be `true` in production.

## Rotation Cadence
- High-risk keys (API, service account): every 30 days.
- Medium-risk keys (SMTP, internal shared secrets): every 60 days.
- Immediate rotation after:
  - suspected leak
  - unauthorized access alert
  - personnel offboarding with privileged access

## Standard Rotation Procedure
1. Create a new key/secret in provider console.
2. Store in secret manager as a new version.
3. Update deployment references to point to new secret version.
4. Deploy to staging, run smoke tests:
   - auth/session endpoints
   - public lead endpoints
   - transcription and formatting flows
5. Deploy to production.
6. Verify metrics and logs for 30 minutes.
7. Disable old key only after successful verification window.

## Emergency Revoke Procedure
1. Incident commander declares secret compromise.
2. Immediately revoke compromised key in provider console.
3. Generate replacement key and store in secret manager.
4. Deploy production config update immediately.
5. Force invalidate sessions/tokens if applicable.
6. Run targeted security regression tests.
7. Review logs for abuse indicators during compromise window.
8. Record incident timeline and postmortem actions.

## Validation Checklist
- No `500` errors from critical auth routes.
- No `Unauthorized` spikes caused by bad secret formatting.
- No raw internal errors leaked to clients.
- SMTP + Google Sheets integrations healthy.
- Audit logs continue to write successfully.

## Rollback Strategy
- Keep previous secret version disabled but recoverable for short window.
- If new secret fails, rollback deployment reference to prior known-good version.
- Re-open old secret only if incident commander approves and compromise risk is acceptable.

## Logging and Evidence
For every rotation/revoke event, capture:
- date/time
- operator
- secret identifier (not value)
- environment
- validation results
- final status

## Ownership
- Primary owner: Platform Security / DevOps
- Secondary owner: Application Engineering lead
- Approver for emergency revoke: Incident commander
