using System.IO;
using System.Text.Json;
using GrossingDesktop.Client.Models;

namespace GrossingDesktop.Client.Services;

public static class DesktopAuthStateStore
{
    private const string AppFolderName = "PenguinScribeDesktop";
    private const string AuthStateFileName = "desktop-auth-state.json";

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true,
    };

    public static string GetAuthStateFilePath()
    {
        var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        var folder = Path.Combine(appData, AppFolderName);
        Directory.CreateDirectory(folder);
        return Path.Combine(folder, AuthStateFileName);
    }

    public static async Task SaveAsync(DesktopAuthState state, CancellationToken cancellationToken = default)
    {
        if (state is null)
        {
            return;
        }

        state.IdToken = (state.IdToken ?? string.Empty).Trim();
        state.RefreshToken = (state.RefreshToken ?? string.Empty).Trim();
        state.Email = (state.Email ?? string.Empty).Trim();
        state.MachineCode = (state.MachineCode ?? string.Empty).Trim();
        state.SavedAtUtc = DateTimeOffset.UtcNow;

        if (string.IsNullOrWhiteSpace(state.IdToken) && string.IsNullOrWhiteSpace(state.RefreshToken))
        {
            await ClearAsync(cancellationToken);
            return;
        }

        var json = JsonSerializer.Serialize(state, JsonOptions);
        var filePath = GetAuthStateFilePath();
        await File.WriteAllTextAsync(filePath, json, cancellationToken);
    }

    public static async Task<DesktopAuthState?> LoadAsync(CancellationToken cancellationToken = default)
    {
        var filePath = GetAuthStateFilePath();
        if (!File.Exists(filePath))
        {
            return null;
        }

        try
        {
            var json = await File.ReadAllTextAsync(filePath, cancellationToken);
            if (string.IsNullOrWhiteSpace(json))
            {
                return null;
            }

            var state = JsonSerializer.Deserialize<DesktopAuthState>(json, JsonOptions);
            if (state is null)
            {
                return null;
            }

            state.MachineCode = (state.MachineCode ?? string.Empty).Trim();
            state.Email = (state.Email ?? string.Empty).Trim();
            state.IdToken = (state.IdToken ?? string.Empty).Trim();
            state.RefreshToken = (state.RefreshToken ?? string.Empty).Trim();

            if (string.IsNullOrWhiteSpace(state.IdToken) && string.IsNullOrWhiteSpace(state.RefreshToken))
            {
                return null;
            }

            return state;
        }
        catch
        {
            return null;
        }
    }

    public static Task ClearAsync(CancellationToken cancellationToken = default)
    {
        var filePath = GetAuthStateFilePath();
        try
        {
            if (File.Exists(filePath))
            {
                File.Delete(filePath);
            }
        }
        catch
        {
            // Best-effort cleanup only.
        }

        return Task.CompletedTask;
    }
}
