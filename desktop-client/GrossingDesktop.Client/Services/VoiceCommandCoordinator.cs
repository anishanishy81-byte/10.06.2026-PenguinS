using GrossingDesktop.Client.Models;

namespace GrossingDesktop.Client.Services;

public interface IVoiceCommandExecutor
{
    Task<VoiceCommandExecutionResult> ExecuteVoiceCommandAsync(VoiceCommand command, CancellationToken cancellationToken = default);
}

public static class VoiceCommandCoordinator
{
    private static readonly object Sync = new();
    private static IVoiceCommandExecutor? _executor;
    private static VoiceCommand? _pendingConfirmation;
    private static VoiceCommand? _deferredCommand;

    public static void RegisterExecutor(IVoiceCommandExecutor executor)
    {
        VoiceCommand? deferred;
        lock (Sync)
        {
            _executor = executor;
            deferred = _deferredCommand;
            _deferredCommand = null;
        }

        if (deferred is not null)
        {
            _ = executor.ExecuteVoiceCommandAsync(deferred);
        }
    }

    public static void UnregisterExecutor(IVoiceCommandExecutor executor)
    {
        lock (Sync)
        {
            if (ReferenceEquals(_executor, executor))
            {
                _executor = null;
            }
        }
    }

    public static async Task<VoiceCommandExecutionResult> HandleTranscriptAsync(
        string transcript,
        CancellationToken cancellationToken = default)
    {
        var parsed = VoiceCommandParser.Parse(transcript);
        VoiceCommandTelemetry.Track(
            "parse",
            parsed.Command,
            source: "wake-phrase",
            message: parsed.ErrorMessage ?? string.Empty);

        if (!parsed.HasWakePhrase)
        {
            return new VoiceCommandExecutionResult
            {
                IsHandled = false,
                IsSuccess = true,
                Message = string.Empty,
            };
        }

        if (!string.IsNullOrWhiteSpace(parsed.ErrorMessage))
        {
            return new VoiceCommandExecutionResult
            {
                IsHandled = true,
                IsSuccess = false,
                Message = parsed.ErrorMessage,
            };
        }

        return await HandleParsedCommandAsync(parsed.Command, "wake-phrase", cancellationToken);
    }

    public static async Task<VoiceCommandExecutionResult> HandlePostWakeTranscriptAsync(
        string transcript,
        CancellationToken cancellationToken = default)
    {
        var parsed = VoiceCommandParser.ParseAfterWake(transcript);
        VoiceCommandTelemetry.Track(
            "parse",
            parsed.Command,
            source: "post-wake",
            message: parsed.ErrorMessage ?? string.Empty);

        if (!parsed.HasWakePhrase)
        {
            return new VoiceCommandExecutionResult
            {
                IsHandled = false,
                IsSuccess = true,
                Message = string.Empty,
            };
        }

        if (!string.IsNullOrWhiteSpace(parsed.ErrorMessage))
        {
            return new VoiceCommandExecutionResult
            {
                IsHandled = true,
                IsSuccess = false,
                Message = parsed.ErrorMessage,
            };
        }

        return await HandleParsedCommandAsync(parsed.Command, "post-wake", cancellationToken);
    }

    public static void DeferForNextExecutor(VoiceCommand command)
    {
        lock (Sync)
        {
            _deferredCommand = command;
        }

        VoiceCommandTelemetry.Track(
            "deferred",
            command,
            source: "coordinator",
            message: "Deferred until next executor registration.");
    }

    public static void ResetStateForTesting()
    {
        lock (Sync)
        {
            _executor = null;
            _pendingConfirmation = null;
            _deferredCommand = null;
        }
    }

    private static bool RequiresConfirmation(VoiceCommandType type)
    {
        return type is VoiceCommandType.CreateSession or VoiceCommandType.SaveDraft or VoiceCommandType.CompleteSession;
    }

    private static string DescribeCommand(VoiceCommand command)
    {
        return command.Type switch
        {
            VoiceCommandType.CreateSession when !string.IsNullOrWhiteSpace(command.SessionName)
                => $"create session {command.SessionName}",
            VoiceCommandType.CreateSession => "create a new session",
            VoiceCommandType.SaveDraft => "save draft",
            VoiceCommandType.CompleteSession => "complete session",
            _ => "continue",
        };
    }

    private static async Task<VoiceCommandExecutionResult> ExecuteWithExecutorAsync(
        VoiceCommand command,
        CancellationToken cancellationToken)
    {
        IVoiceCommandExecutor? executor;
        lock (Sync)
        {
            executor = _executor;
        }

        if (executor is null)
        {
            VoiceCommandTelemetry.Track(
                "execution-blocked",
                command,
                isSuccess: false,
                source: "coordinator",
                message: "No active executor.");

            return new VoiceCommandExecutionResult
            {
                IsHandled = true,
                IsSuccess = false,
                Message = "Sessions controls are not ready. Open the sessions screen and try again.",
            };
        }

        var result = await executor.ExecuteVoiceCommandAsync(command, cancellationToken);
        VoiceCommandTelemetry.Track(
            "execution-result",
            command,
            isSuccess: result.IsSuccess,
            source: "coordinator",
            message: result.Message);
        return result;
    }

    private static async Task<VoiceCommandExecutionResult> HandleParsedCommandAsync(
        VoiceCommand command,
        string source,
        CancellationToken cancellationToken)
    {
        if (command.Type == VoiceCommandType.Confirm)
        {
            VoiceCommand? pending;
            lock (Sync)
            {
                pending = _pendingConfirmation;
                _pendingConfirmation = null;
            }

            if (pending is null)
            {
                var noPending = new VoiceCommandExecutionResult
                {
                    IsHandled = true,
                    IsSuccess = false,
                    Message = "There is no pending action to confirm.",
                };

                VoiceCommandTelemetry.Track(
                    "confirmation-missing",
                    command,
                    isSuccess: false,
                    source: source,
                    message: noPending.Message);
                return noPending;
            }

            VoiceCommandTelemetry.Track(
                "confirmation-accepted",
                pending,
                isSuccess: true,
                source: source,
                message: "Pending command confirmed.");
            return await ExecuteWithExecutorAsync(pending, cancellationToken);
        }

        if (RequiresConfirmation(command.Type))
        {
            lock (Sync)
            {
                _pendingConfirmation = command;
            }

            var requested = new VoiceCommandExecutionResult
            {
                IsHandled = true,
                IsSuccess = true,
                Message = $"Confirm requested. Say hey penguin confirm to {DescribeCommand(command)}.",
            };

            VoiceCommandTelemetry.Track(
                "confirmation-requested",
                command,
                isSuccess: true,
                source: source,
                message: requested.Message,
                requiresConfirmation: true);
            return requested;
        }

        return await ExecuteWithExecutorAsync(command, cancellationToken);
    }
}
