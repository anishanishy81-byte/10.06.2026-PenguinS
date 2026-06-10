using System.Text.Json;
using System.Text;
using System.Security.Cryptography;
using GrossingDesktop.Client.Models;

namespace GrossingDesktop.Client.Services;

public static class ActivationStateStore
{
    private const string AppFolderName = "PenguinScribeDesktop";
    private const string ActivationFileName = "activation-state.json";

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true,
    };

    private sealed class EncryptedActivationEnvelope
    {
        public int Version { get; set; } = 1;
        public string ProtectedPayload { get; set; } = string.Empty;
        public bool IsPlaintextFallback { get; set; }
    }

    private static readonly byte[] OptionalEntropy = Encoding.UTF8.GetBytes("PenguinScribeDesktop.ActivationState.v1");

    public static string GetActivationFilePath()
    {
        var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        var folder = System.IO.Path.Combine(appData, AppFolderName);
        System.IO.Directory.CreateDirectory(folder);
        return System.IO.Path.Combine(folder, ActivationFileName);
    }

    public static async Task SaveAsync(MachineActivationState state, CancellationToken cancellationToken = default)
    {
        var filePath = GetActivationFilePath();
        var json = JsonSerializer.Serialize(state, JsonOptions);
        EncryptedActivationEnvelope envelope;

        try
        {
            var jsonBytes = Encoding.UTF8.GetBytes(json);
            var protectedBytes = ProtectedData.Protect(jsonBytes, OptionalEntropy, DataProtectionScope.CurrentUser);
            envelope = new EncryptedActivationEnvelope
            {
                Version = 1,
                ProtectedPayload = Convert.ToBase64String(protectedBytes),
                IsPlaintextFallback = false,
            };
        }
        catch (CryptographicException)
        {
            // Some Windows profiles fail DPAPI operations (for example 0xE000020B).
            // Fallback keeps activation/login functional on affected machines.
            envelope = new EncryptedActivationEnvelope
            {
                Version = 1,
                ProtectedPayload = Convert.ToBase64String(Encoding.UTF8.GetBytes(json)),
                IsPlaintextFallback = true,
            };
        }

        var envelopeJson = JsonSerializer.Serialize(envelope, JsonOptions);
        await System.IO.File.WriteAllTextAsync(filePath, envelopeJson, cancellationToken);
    }

    public static async Task<MachineActivationState?> LoadAsync(CancellationToken cancellationToken = default)
    {
        var filePath = GetActivationFilePath();
        if (!System.IO.File.Exists(filePath))
        {
            return null;
        }

        var fileContent = await System.IO.File.ReadAllTextAsync(filePath, cancellationToken);
        if (string.IsNullOrWhiteSpace(fileContent))
        {
            return null;
        }

        // Primary format: encrypted DPAPI envelope.
        var envelope = JsonSerializer.Deserialize<EncryptedActivationEnvelope>(fileContent, JsonOptions);
        if (!string.IsNullOrWhiteSpace(envelope?.ProtectedPayload))
        {
            try
            {
                var protectedBytes = Convert.FromBase64String(envelope.ProtectedPayload);
                var plainBytes = envelope.IsPlaintextFallback
                    ? protectedBytes
                    : ProtectedData.Unprotect(protectedBytes, OptionalEntropy, DataProtectionScope.CurrentUser);
                var plainJson = Encoding.UTF8.GetString(plainBytes);
                var decryptedState = JsonSerializer.Deserialize<MachineActivationState>(plainJson, JsonOptions);
                if (!IsValidState(decryptedState))
                {
                    TryDeleteCorruptState(filePath);
                    return null;
                }
                return decryptedState;
            }
            catch
            {
                TryDeleteCorruptState(filePath);
                return null;
            }
        }

        // Backward compatibility: migrate old plaintext files created before DPAPI hardening.
        var legacyState = JsonSerializer.Deserialize<MachineActivationState>(fileContent, JsonOptions);
        if (!IsValidState(legacyState))
        {
            TryDeleteCorruptState(filePath);
            return null;
        }

        await SaveAsync(legacyState!, cancellationToken);
        return legacyState;
    }

    public static Task ClearAsync(CancellationToken cancellationToken = default)
    {
        var filePath = GetActivationFilePath();
        try
        {
            if (System.IO.File.Exists(filePath))
            {
                System.IO.File.Delete(filePath);
            }
        }
        catch
        {
            // Best-effort cleanup only.
        }

        return Task.CompletedTask;
    }

    private static bool IsValidState(MachineActivationState? state)
    {
        if (state is null) return false;
        return !string.IsNullOrWhiteSpace(state.MachineCode)
            && !string.IsNullOrWhiteSpace(state.LicenseKey)
            && !string.IsNullOrWhiteSpace(state.FingerprintHash)
            && !string.IsNullOrWhiteSpace(state.DeviceName);
    }

    private static void TryDeleteCorruptState(string filePath)
    {
        try
        {
            if (System.IO.File.Exists(filePath))
            {
                System.IO.File.Delete(filePath);
            }
        }
        catch
        {
            // Best-effort cleanup only.
        }
    }
}
