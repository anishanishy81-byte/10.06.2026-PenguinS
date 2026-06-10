namespace GrossingDesktop.Client.Models;

public enum VoiceCommandType
{
    None,
    Confirm,
    CreateSession,
    OpenSession,
    StartRecording,
    PauseRecording,
    SaveDraft,
    CompleteSession,
}

public sealed class VoiceCommand
{
    public VoiceCommandType Type { get; init; } = VoiceCommandType.None;
    public string RawTranscript { get; init; } = string.Empty;
    public string CommandText { get; init; } = string.Empty;
    public string? SessionName { get; init; }
}

public sealed class VoiceCommandParseResult
{
    public bool HasWakePhrase { get; init; }
    public VoiceCommand Command { get; init; } = new();
    public string? ErrorMessage { get; init; }
}

public sealed class VoiceCommandExecutionResult
{
    public bool IsHandled { get; init; }
    public bool IsSuccess { get; init; }
    public string Message { get; init; } = string.Empty;
}
