# GrossingDesktop.Client

Initial Windows desktop interface for Penguin Scribe with this startup flow:

1. Activation screen
2. Login screen
3. Placeholder home screen

## What is implemented

- Activation call to `POST /api/desktop/activation`
- Activation validation call to `POST /api/desktop/activation/validate`
- Local activation-state persistence in `%APPDATA%/PenguinScribeDesktop/activation-state.json`
	encrypted with Windows DPAPI (`CurrentUser` scope)
- Firebase email/password sign-in via Identity Toolkit REST API
- TLS certificate pinning support for API and Firebase HTTP calls
- Device attestation challenge/signature flow before desktop login authorization
- Short-lived server-issued desktop session token validated on heartbeat checks
- Navigation flow: Activation -> Login -> Home

## Prerequisites

- .NET 8 SDK (Windows Desktop workload)

## Configure

Edit `appsettings.json`:

- `ApiBaseUrl`: URL where the Next.js API is running, example `http://localhost:3000`
- `FirebaseApiKey`: same value as `NEXT_PUBLIC_FIREBASE_API_KEY`
- `PinnedCertThumbprints`: certificate thumbprint allowlist for production pinning
- `AllowUnpinnedLocalhost`: keep `true` for local dev, set `false` for strict pinning

## Production TLS Pinning Setup

1. Get your production certificate thumbprint(s).
2. Add them to `PinnedCertThumbprints` as uppercase hex values.
3. Set `AllowUnpinnedLocalhost` to `false` before release.

PowerShell (Windows) examples:

```powershell
# From a local .cer file
(Get-PfxCertificate .\prod-cert.cer).Thumbprint

# From live HTTPS endpoint (replace host)
$tcp = [System.Net.Sockets.TcpClient]::new("api.yourdomain.com", 443)
$ssl = [System.Net.Security.SslStream]::new($tcp.GetStream(), $false, ({$true}))
$ssl.AuthenticateAsClient("api.yourdomain.com")
([System.Security.Cryptography.X509Certificates.X509Certificate2]::new($ssl.RemoteCertificate)).Thumbprint
$ssl.Dispose(); $tcp.Dispose()
```

Example `appsettings.json` production values:

```json
{
	"ApiBaseUrl": "https://api.yourdomain.com",
	"FirebaseApiKey": "YOUR_FIREBASE_API_KEY",
	"PinnedCertThumbprints": [
		"A1B2C3D4E5F60718293A4B5C6D7E8F9012345678",
		"9ABCDEFF00112233445566778899AABBCCDDEEFF"
	],
	"AllowUnpinnedLocalhost": false
}
```

## Run

```powershell
cd desktop-client/GrossingDesktop.Client
dotnet restore
dotnet run
```

## Notes

- This is an initial interface and intentionally keeps architecture simple.
- Activation state now auto-migrates from old plaintext format to encrypted format on first read.
- Next iteration should add secure credential/token handling, richer hardware fingerprinting strategy, and route tabs for recording/sessions/transcription.
