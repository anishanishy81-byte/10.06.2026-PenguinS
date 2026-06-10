using System.Security.Cryptography;
using System.Text;
using System.Management;
using GrossingDesktop.Client.Models;

namespace GrossingDesktop.Client.Services;

public static class MachineFingerprintService
{
    public static (string Hash, string Summary, FingerprintComponents Components) BuildFingerprint()
    {
        var motherboardSerial = ReadWmiValue("Win32_BaseBoard", "SerialNumber");
        var cpuId = ReadWmiValue("Win32_Processor", "ProcessorId");
        var diskSerial = ReadWmiValue("Win32_LogicalDisk", "VolumeSerialNumber", "DeviceID='C:'");

        var components = new FingerprintComponents
        {
            MotherboardHash = HashIfPresent(motherboardSerial),
            CpuHash = HashIfPresent(cpuId),
            DiskHash = HashIfPresent(diskSerial),
        };

        // Canonical hash combines all available component hashes.
        var canonicalRaw = $"mb:{components.MotherboardHash}|cpu:{components.CpuHash}|disk:{components.DiskHash}";
        var hash = ToSha256(canonicalRaw);
        var summary = BuildSummary(components);

        return (hash, summary, components);
    }

    private static string BuildSummary(FingerprintComponents components)
    {
        var mb = Abbreviate(components.MotherboardHash);
        var cpu = Abbreviate(components.CpuHash);
        var disk = Abbreviate(components.DiskHash);
        return $"MB:{mb} CPU:{cpu} DISK:{disk}";
    }

    private static string Abbreviate(string value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return "N/A";
        }

        return value.Length <= 12 ? value : value[..12];
    }

    private static string HashIfPresent(string raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return string.Empty;
        }

        return ToSha256(raw.Trim().ToLowerInvariant());
    }

    private static string ReadWmiValue(string className, string propertyName, string? condition = null)
    {
        try
        {
            var query = string.IsNullOrWhiteSpace(condition)
                ? $"SELECT {propertyName} FROM {className}"
                : $"SELECT {propertyName} FROM {className} WHERE {condition}";

            using var searcher = new ManagementObjectSearcher(query);
            foreach (ManagementObject item in searcher.Get())
            {
                var value = item[propertyName]?.ToString()?.Trim();
                if (!string.IsNullOrWhiteSpace(value))
                {
                    return value;
                }
            }
        }
        catch
        {
            // Best-effort only. Missing WMI values are handled by tolerance rules server-side.
        }

        return string.Empty;
    }

    private static string ToSha256(string input)
    {
        using var sha = SHA256.Create();
        var bytes = sha.ComputeHash(Encoding.UTF8.GetBytes(input));
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }
}
