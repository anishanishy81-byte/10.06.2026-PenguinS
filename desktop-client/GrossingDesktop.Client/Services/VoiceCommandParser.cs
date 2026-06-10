using System.Text.RegularExpressions;
using GrossingDesktop.Client.Models;

namespace GrossingDesktop.Client.Services;

public static class VoiceCommandParser
{
    private static readonly Regex CompactCaseRegex = new(
        @"\b([a-zA-Z])\s*-?\s*(\d{1,6})\s*(?:by|slash|/)\s*(\d{1,6})\b",
        RegexOptions.IgnoreCase | RegexOptions.Compiled
    );

    public static VoiceCommandParseResult Parse(string transcript)
    {
        var raw = (transcript ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(raw))
        {
            return new VoiceCommandParseResult
            {
                HasWakePhrase = false,
                Command = new VoiceCommand { RawTranscript = string.Empty },
                ErrorMessage = "I could not hear anything.",
            };
        }

        var wakeIndex = raw.IndexOf("hey penguin", StringComparison.OrdinalIgnoreCase);
        if (wakeIndex < 0)
        {
            return new VoiceCommandParseResult
            {
                HasWakePhrase = false,
                Command = new VoiceCommand
                {
                    RawTranscript = raw,
                    CommandText = raw,
                },
            };
        }

        var commandText = raw[(wakeIndex + "hey penguin".Length)..]
            .TrimStart(' ', ',', '.', ':', ';', '-', '!')
            .Trim();

        if (string.IsNullOrWhiteSpace(commandText))
        {
            return new VoiceCommandParseResult
            {
                HasWakePhrase = true,
                Command = new VoiceCommand
                {
                    RawTranscript = raw,
                    CommandText = string.Empty,
                },
                ErrorMessage = "I am listening. Please say a command after hey penguin.",
            };
        }

        return ParseCommandText(raw, commandText, hasWakePhrase: true);
    }

    public static VoiceCommandParseResult ParseAfterWake(string transcript)
    {
        var raw = (transcript ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(raw))
        {
            return new VoiceCommandParseResult
            {
                HasWakePhrase = true,
                Command = new VoiceCommand { RawTranscript = string.Empty },
                ErrorMessage = "I could not hear anything.",
            };
        }

        return ParseCommandText(raw, raw, hasWakePhrase: true);
    }

    private static VoiceCommandParseResult ParseCommandText(string raw, string commandText, bool hasWakePhrase)
    {
        var lowered = commandText.ToLowerInvariant();

        if (lowered is "confirm" or "confirm now" or "yes confirm" or "confirmed")
        {
            return Build(raw, commandText, VoiceCommandType.Confirm, hasWakePhrase);
        }

        if (lowered.Contains("start recording") || lowered.Contains("start the recording"))
        {
            return Build(raw, commandText, VoiceCommandType.StartRecording, hasWakePhrase);
        }

        if (
            lowered.Contains("pause recording") ||
            lowered.Contains("pause resording") ||
            lowered.Contains("pause the recording") ||
            lowered.Contains("stop recording") ||
            lowered.Contains("stop the recording"))
        {
            return Build(raw, commandText, VoiceCommandType.PauseRecording, hasWakePhrase);
        }

        if (lowered.Contains("save draft") || lowered.Contains("save the draft"))
        {
            return Build(raw, commandText, VoiceCommandType.SaveDraft, hasWakePhrase);
        }

        if (lowered.Contains("complete session") || lowered.Contains("complete the session"))
        {
            return Build(raw, commandText, VoiceCommandType.CompleteSession, hasWakePhrase);
        }

        var openPrefix = "open session";
        if (lowered.StartsWith(openPrefix))
        {
            var requested = commandText[openPrefix.Length..].Trim();
            var normalized = NormalizeSpokenSessionName(requested);
            return Build(raw, commandText, VoiceCommandType.OpenSession, hasWakePhrase, normalized);
        }

        var createStarts = new[]
        {
            "create a new session and name it",
            "create new session and name it",
            "create a new session named",
            "create new session named",
            "create session and name it",
            "create session named",
            "create a new session",
            "create new session",
        };

        foreach (var prefix in createStarts)
        {
            if (!lowered.StartsWith(prefix))
            {
                continue;
            }

            var requested = commandText[prefix.Length..].Trim();
            var normalized = NormalizeSpokenSessionName(requested);
            return Build(raw, commandText, VoiceCommandType.CreateSession, hasWakePhrase, normalized);
        }

        return new VoiceCommandParseResult
        {
            HasWakePhrase = hasWakePhrase,
            Command = new VoiceCommand
            {
                RawTranscript = raw,
                CommandText = commandText,
                Type = VoiceCommandType.None,
            },
            ErrorMessage = "Command not recognized. I can create or open sessions, and control recording.",
        };
    }

    public static string NormalizeSpokenSessionName(string rawName)
    {
        var value = (rawName ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(value))
        {
            return string.Empty;
        }

        var match = CompactCaseRegex.Match(value);
        if (match.Success)
        {
            var letter = match.Groups[1].Value.ToUpperInvariant();
            var left = match.Groups[2].Value;
            var right = match.Groups[3].Value;
            return $"{letter}-{left}/{right}";
        }

        return Regex.Replace(value, @"\s+", " ").Trim();
    }

    private static VoiceCommandParseResult Build(
        string raw,
        string commandText,
        VoiceCommandType type,
        bool hasWakePhrase,
        string? sessionName = null)
    {
        return new VoiceCommandParseResult
        {
            HasWakePhrase = hasWakePhrase,
            Command = new VoiceCommand
            {
                RawTranscript = raw,
                CommandText = commandText,
                Type = type,
                SessionName = sessionName,
            },
        };
    }
}
