# Android API Guide For Gemini (Penguin Scribe)

Use this file as the source of truth for Android networking.

Base URL:
- `https://penguinscribe.com`

Auth headers:
- `Authorization: Bearer <FIREBASE_ID_TOKEN>`
- `X-Session-Token: <SESSION_TOKEN>` (for session-aware endpoints)

Session conflict payload:
```json
{
  "error": "session-conflict",
  "message": "Session replaced — account is active on another device."
}
```

---

## Exact API Examples (Method + Full URL + Body)

### 1) Register backend session
POST `https://penguinscribe.com/api/auth/session`

Headers:
```http
Authorization: Bearer <FIREBASE_ID_TOKEN>
Content-Type: application/json
Origin: https://penguinscribe.com
```

Body:
```json
{}
```

Success:
```json
{
  "ok": true,
  "sessionToken": "abc123..."
}
```

---

### 2) Get user profile
GET `https://penguinscribe.com/api/auth/profile`

Headers:
```http
Authorization: Bearer <FIREBASE_ID_TOKEN>
X-Session-Token: <SESSION_TOKEN>
```

Body:
```json
{}
```

Success:
```json
{
  "profile": {
    "uid": "uid123",
    "email": "doctor@hospital.com",
    "name": "Dr. John",
    "role": "USER",
    "tenantId": "tenant_001",
    "tenantName": "City Hospital",
    "tenantLogo": "https://...",
    "permissions": {
      "pages": {
        "record": true
      }
    }
  }
}
```

---

### 3) Save recording (same as web app flow)
POST `https://penguinscribe.com/api/recordings`

Headers:
```http
Authorization: Bearer <FIREBASE_ID_TOKEN>
X-Session-Token: <SESSION_TOKEN>
Origin: https://penguinscribe.com
Content-Type: multipart/form-data
```

Body (`multipart/form-data` fields):
- `audio` -> binary file
- `name` -> string
- `duration` -> number/string (seconds)

Example body representation:
```json
{
  "audio": "<binary_file.m4a>",
  "name": "Consultation Rahul 2026-03-05 (Saved from Android App)",
  "duration": "43.2"
}
```

Success:
```json
{
  "message": "Recording saved successfully",
  "recording": {
    "id": "5dbf9a3b-...",
    "fileName": "Consultation Rahul 2026-03-05 (Saved from Android App)",
    "storagePath": "recordings/tenant_001/uid123/2f6c...mp4",
    "downloadUrl": "https://...",
    "mimeType": "audio/mp4",
    "fileSize": 183920,
    "duration": 43.2,
    "userId": "uid123",
    "userEmail": "doctor@hospital.com",
    "userName": "Dr. John",
    "tenantId": "tenant_001",
    "transcribed": false,
    "transcribedAt": null,
    "transcriptionId": null,
    "createdAt": "2026-03-05T12:45:33.102Z"
  }
}
```

---

### 4) List recordings
GET `https://penguinscribe.com/api/recordings`

Headers:
```http
Authorization: Bearer <FIREBASE_ID_TOKEN>
X-Session-Token: <SESSION_TOKEN>
```

Optional URL with query:
- `https://penguinscribe.com/api/recordings?availableOnly=true`

---

### 5) Transcribe audio
POST `https://penguinscribe.com/api/transcribe`

Headers:
```http
Authorization: Bearer <FIREBASE_ID_TOKEN>
X-Session-Token: <SESSION_TOKEN>
Content-Type: multipart/form-data
```

Option A body (upload new audio):
```json
{
  "audio": "<binary_file>",
  "customName": "OPD Audio Rahul"
}
```

Option B body (from saved recording):
```json
{
  "recordingId": "5dbf9a3b-...",
  "customName": "OPD Audio Rahul"
}
```

---

### 6) List transcriptions
GET `https://penguinscribe.com/api/transcribe?limit=20&cursor=<CURSOR>`

Headers:
```http
Authorization: Bearer <FIREBASE_ID_TOKEN>
X-Session-Token: <SESSION_TOKEN>
```

---

### 7) Logout session
DELETE `https://penguinscribe.com/api/auth/session`

Headers:
```http
Authorization: Bearer <FIREBASE_ID_TOKEN>
```

Body:
```json
{}
```

Success:
```json
{
  "ok": true
}
```

---

## Field Names Android Must Use Exactly
- Session response key: `sessionToken`
- Session header: `X-Session-Token`
- Recording upload multipart keys: `audio`, `name`, `duration`
- Profile response wrapper: `profile`

---

## Error Handling Rules
1. If `409` with `error = "session-conflict"`:
- clear local session
- force logout
- show message and navigate to login
2. If `401`:
- re-authenticate
3. If `413`:
- show file-too-large error
4. If `5xx`:
- retry once, then show user-friendly error

