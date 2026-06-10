namespace GrossingDesktop.Client.Models;

public sealed class MachineActivationState
{
    public string MachineCode { get; set; } = string.Empty;
    public string LicenseKey { get; set; } = string.Empty;
    public string FingerprintHash { get; set; } = string.Empty;
    public string FingerprintSummary { get; set; } = string.Empty;
    public FingerprintComponents FingerprintComponents { get; set; } = new();
    public string DevicePublicKeyPem { get; set; } = string.Empty;
    public string DevicePrivateKeyPem { get; set; } = string.Empty;
    public string DeviceName { get; set; } = string.Empty;
    public string? TenantName { get; set; }
    public string? MachineName { get; set; }
}
