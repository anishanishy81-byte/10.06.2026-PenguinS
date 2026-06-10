namespace GrossingDesktop.Client.Models;

public sealed class ActivationRequest
{
    public string MachineCode { get; set; } = string.Empty;
    public string LicenseKey { get; set; } = string.Empty;
    public string FingerprintHash { get; set; } = string.Empty;
    public string FingerprintSummary { get; set; } = string.Empty;
    public FingerprintComponents FingerprintComponents { get; set; } = new();
    public string DevicePublicKeyPem { get; set; } = string.Empty;
    public string DeviceName { get; set; } = string.Empty;
    public string DesktopVersion { get; set; } = "0.1.0";
}

public sealed class ActivationValidateRequest
{
    public string MachineCode { get; set; } = string.Empty;
    public string LicenseKey { get; set; } = string.Empty;
    public string FingerprintHash { get; set; } = string.Empty;
    public FingerprintComponents FingerprintComponents { get; set; } = new();
    public string DesktopSessionToken { get; set; } = string.Empty;
    public string DesktopVersion { get; set; } = "0.1.0";
}

public sealed class ActivationResponse
{
    public string? Message { get; set; }
    public MachineInfo? Machine { get; set; }
}

public sealed class MachineInfo
{
    public string? Id { get; set; }
    public string? MachineCode { get; set; }
    public string? MachineName { get; set; }
    public string? TenantId { get; set; }
    public string? TenantName { get; set; }
    public string? ActivationStatus { get; set; }
    public string? LastSeenAt { get; set; }
}

public sealed class ApiError
{
    public string? Error { get; set; }
    public string? OpenedBy { get; set; }
}

public sealed class DesktopServerLoginRequest
{
    public string MachineCode { get; set; } = string.Empty;
    public string LicenseKey { get; set; } = string.Empty;
    public string FingerprintHash { get; set; } = string.Empty;
    public FingerprintComponents FingerprintComponents { get; set; } = new();
    public string IdToken { get; set; } = string.Empty;
    public string ChallengeId { get; set; } = string.Empty;
    public string ChallengeSignature { get; set; } = string.Empty;
    public string DesktopVersion { get; set; } = "0.1.0";
}

public sealed class DesktopChallengeRequest
{
    public string MachineCode { get; set; } = string.Empty;
    public string FingerprintHash { get; set; } = string.Empty;
    public string DesktopVersion { get; set; } = "0.1.0";
}

public sealed class DesktopChallengeResponse
{
    public string? Message { get; set; }
    public string? ChallengeId { get; set; }
    public string? Challenge { get; set; }
    public string? ExpiresAt { get; set; }
}

public sealed class FingerprintComponents
{
    public string MotherboardHash { get; set; } = string.Empty;
    public string CpuHash { get; set; } = string.Empty;
    public string DiskHash { get; set; } = string.Empty;
}

public sealed class DesktopServerLoginResponse
{
    public string? Message { get; set; }
    public DesktopSessionInfo? DesktopSession { get; set; }
    public DesktopProfile? Profile { get; set; }
}

public sealed class DesktopLogoutRequest
{
    public string MachineCode { get; set; } = string.Empty;
    public string FingerprintHash { get; set; } = string.Empty;
    public string DesktopSessionToken { get; set; } = string.Empty;
    public string DesktopVersion { get; set; } = "0.1.0";
    public string Reason { get; set; } = "desktop_logout";
}

public sealed class DesktopSessionInfo
{
    public string? Token { get; set; }
    public string? ExpiresAt { get; set; }
}

public sealed class DesktopProfile
{
    public string? Uid { get; set; }
    public string? Email { get; set; }
    public string? Name { get; set; }
    public string? Role { get; set; }
    public string? TenantId { get; set; }
    public string? MachineId { get; set; }
    public string? AccountType { get; set; }
    public DesktopFeatureAccess? DesktopAccess { get; set; }
}

public sealed class DesktopFeatureAccess
{
    public bool Sessions { get; set; } = true;
    public bool AiAssistant { get; set; } = true;
}

public sealed class RecordingSession
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Status { get; set; } = "draft";
    public int Duration { get; set; }
    public string? DraftDownloadUrl { get; set; }
    public string? DraftMimeType { get; set; }
    public string? UpdatedAt { get; set; }
    public string? CreatedAt { get; set; }
    public string? LockOwnerId { get; set; }
    public string? LockOwnerName { get; set; }
    public string? LockOwnerEmail { get; set; }
    public string? LockPlatform { get; set; }
    public string? LockExpiresAt { get; set; }
    public bool LocalOnly { get; set; }

    public string LockBadgeLabel { get; set; } = "Available";
    public bool IsLockedByAnotherUser { get; set; }
}

public sealed class SessionsListResponse
{
    public List<RecordingSession> Sessions { get; set; } = new();
}

public sealed class SessionResponse
{
    public RecordingSession? Session { get; set; }
}

public sealed class RecordingCreateResponse
{
    public RecordingCreateItem? Recording { get; set; }
}

public sealed class RecordingCreateItem
{
    public string? Id { get; set; }
}

public sealed class SessionLockInfo
{
    public string? OwnerId { get; set; }
    public string? OwnerName { get; set; }
    public string? OwnerEmail { get; set; }
    public string? Platform { get; set; }
    public string? LockedAt { get; set; }
    public string? ExpiresAt { get; set; }
    public bool IsLocked { get; set; }
    public bool IsLockedByCurrentUser { get; set; }
}

public sealed class SessionLockResponse
{
    public string? Message { get; set; }
    public SessionLockInfo? Lock { get; set; }
}

public sealed class DesktopAiChatRequest
{
    public string Message { get; set; } = string.Empty;
    public string MachineCode { get; set; } = string.Empty;
    public string FingerprintHash { get; set; } = string.Empty;
    public string DesktopSessionToken { get; set; } = string.Empty;
    public string DesktopVersion { get; set; } = "0.1.0";
}

public sealed class DesktopAiChatResponse
{
    public string? Answer { get; set; }
    public string? Model { get; set; }
}

public sealed class DesktopAiVoiceTurnResponse
{
    public string? Transcript { get; set; }
    public string? Answer { get; set; }
    public string? Model { get; set; }
    public string? PromptId { get; set; }
}
