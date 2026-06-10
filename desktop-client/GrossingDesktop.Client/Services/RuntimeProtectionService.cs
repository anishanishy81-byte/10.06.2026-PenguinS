using System.Diagnostics;

namespace GrossingDesktop.Client.Services;

public static class RuntimeProtectionService
{
    private static readonly string[] SuspiciousProcessNames =
    new[]
    {
        "dnspy",
        "x64dbg",
        "x32dbg",
        "ollydbg",
        "ida",
        "ida64",
        "processhacker",
        "procmon",
        "fiddler",
        "httpdebugger",
        "wireshark"
    };

    public static bool IsEnvironmentSafe()
    {
        if (Debugger.IsAttached)
        {
            return false;
        }

        foreach (var process in Process.GetProcesses())
        {
            try
            {
                var name = process.ProcessName;
                if (string.IsNullOrWhiteSpace(name))
                {
                    continue;
                }

                foreach (var suspicious in SuspiciousProcessNames)
                {
                    if (name.Contains(suspicious, StringComparison.OrdinalIgnoreCase))
                    {
                        return false;
                    }
                }
            }
            catch
            {
                // Ignore inaccessible process metadata.
            }
            finally
            {
                process.Dispose();
            }
        }

        return true;
    }
}
