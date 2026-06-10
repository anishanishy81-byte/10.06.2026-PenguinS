using System.IO;
using System.Text.Json;

namespace GrossingDesktop.Client.Services;

public static class DesktopSessionStore
{
    private static readonly object Sync = new();
    private const string AppFolderName = "PenguinScribeDesktop";
    private const string SessionFileName = "desktop-session.json";

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true,
    };

    private static string? _token;
    private static DateTimeOffset? _expiresAt;
    private static bool _loaded;

    private sealed class PersistedDesktopSession
    {
        public string? Token { get; set; }
        public string? ExpiresAt { get; set; }
    }

    private static string GetSessionFilePath()
    {
        var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        var folder = Path.Combine(appData, AppFolderName);
        Directory.CreateDirectory(folder);
        return Path.Combine(folder, SessionFileName);
    }

    private static void EnsureLoaded()
    {
        if (_loaded)
        {
            return;
        }

        _loaded = true;
        try
        {
            var path = GetSessionFilePath();
            if (!File.Exists(path))
            {
                return;
            }

            var json = File.ReadAllText(path);
            if (string.IsNullOrWhiteSpace(json))
            {
                return;
            }

            var persisted = JsonSerializer.Deserialize<PersistedDesktopSession>(json, JsonOptions);
            _token = string.IsNullOrWhiteSpace(persisted?.Token) ? null : persisted!.Token!.Trim();
            _expiresAt = DateTimeOffset.TryParse(persisted?.ExpiresAt, out var parsed) ? parsed : null;
        }
        catch
        {
            _token = null;
            _expiresAt = null;
        }
    }

    private static void Save()
    {
        try
        {
            var path = GetSessionFilePath();
            if (string.IsNullOrWhiteSpace(_token))
            {
                if (File.Exists(path))
                {
                    File.Delete(path);
                }

                return;
            }

            var persisted = new PersistedDesktopSession
            {
                Token = _token,
                ExpiresAt = _expiresAt?.ToString("O"),
            };

            var json = JsonSerializer.Serialize(persisted, JsonOptions);
            File.WriteAllText(path, json);
        }
        catch
        {
            // Best effort only.
        }
    }

    public static void Set(string? token, string? expiresAt)
    {
        lock (Sync)
        {
            EnsureLoaded();
            _token = string.IsNullOrWhiteSpace(token) ? null : token.Trim();
            _expiresAt = DateTimeOffset.TryParse(expiresAt, out var parsed) ? parsed : null;
            Save();
        }
    }

    public static string? GetActiveToken()
    {
        lock (Sync)
        {
            EnsureLoaded();
            if (string.IsNullOrWhiteSpace(_token))
            {
                return null;
            }

            if (_expiresAt.HasValue && _expiresAt.Value <= DateTimeOffset.UtcNow)
            {
                _token = null;
                _expiresAt = null;
                Save();
                return null;
            }

            return _token;
        }
    }

    public static void Clear()
    {
        lock (Sync)
        {
            EnsureLoaded();
            _token = null;
            _expiresAt = null;
            Save();
        }
    }
}
