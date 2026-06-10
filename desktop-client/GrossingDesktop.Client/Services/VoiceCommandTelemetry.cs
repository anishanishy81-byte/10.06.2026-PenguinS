using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.Json;
using GrossingDesktop.Client.Models;

namespace GrossingDesktop.Client.Services;

public static class VoiceCommandTelemetry
{
    private static readonly object Sync = new();

    public static void Track(
        string eventName,
        VoiceCommand command,
        bool? isSuccess = null,
        string? message = null,
        string? source = null,
        bool? requiresConfirmation = null)
    {
        try
        {
            var payload = new VoiceCommandTelemetryEvent
            {
                TimestampUtc = DateTime.UtcNow,
                EventName = eventName,
                Source = source ?? string.Empty,
                CommandType = command.Type.ToString(),
                SessionName = command.SessionName ?? string.Empty,
                CommandText = command.CommandText ?? string.Empty,
                IsSuccess = isSuccess,
                RequiresConfirmation = requiresConfirmation,
                Message = message ?? string.Empty,
            };

            var line = JsonSerializer.Serialize(payload);
            Debug.WriteLine($"[VoiceCommand] {line}");

            var path = GetLogPath();
            lock (Sync)
            {
                File.AppendAllText(path, line + Environment.NewLine, Encoding.UTF8);
            }
        }
        catch
        {
            // Telemetry must never break user command flow.
        }
    }

    public static string GetLogPath()
    {
        var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        var folder = Path.Combine(appData, "PenguinScribeDesktop", "logs");
        Directory.CreateDirectory(folder);
        return Path.Combine(folder, "voice-commands.log");
    }

    private sealed class VoiceCommandTelemetryEvent
    {
        public DateTime TimestampUtc { get; set; }
        public string EventName { get; set; } = string.Empty;
        public string Source { get; set; } = string.Empty;
        public string CommandType { get; set; } = string.Empty;
        public string SessionName { get; set; } = string.Empty;
        public string CommandText { get; set; } = string.Empty;
        public bool? IsSuccess { get; set; }
        public bool? RequiresConfirmation { get; set; }
        public string Message { get; set; } = string.Empty;
    }
}
