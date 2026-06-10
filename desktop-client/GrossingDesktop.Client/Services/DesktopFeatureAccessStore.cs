using GrossingDesktop.Client.Models;

namespace GrossingDesktop.Client.Services;

public static class DesktopFeatureAccessStore
{
    private static readonly object Sync = new();
    private static DesktopFeatureAccess _access = new();

    public static void Set(DesktopFeatureAccess? access)
    {
        lock (Sync)
        {
            _access = access ?? new DesktopFeatureAccess();
        }
    }

    public static bool CanUseSessions()
    {
        lock (Sync)
        {
            return _access.Sessions;
        }
    }

    public static bool CanUseAiAssistant()
    {
        lock (Sync)
        {
            return _access.AiAssistant;
        }
    }

    public static void Reset()
    {
        lock (Sync)
        {
            _access = new DesktopFeatureAccess();
        }
    }
}
