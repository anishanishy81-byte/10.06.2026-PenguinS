using GrossingDesktop.Client.Models;
using GrossingDesktop.Client.Services;
using Xunit;

namespace GrossingDesktop.Client.Tests;

public sealed class VoiceCommandConfirmationFlowTests
{
    [Fact]
    public async Task CreateSession_ShouldRequireConfirmation_ThenExecuteOnConfirm()
    {
        VoiceCommandCoordinator.ResetStateForTesting();
        var executor = new FakeExecutor();
        VoiceCommandCoordinator.RegisterExecutor(executor);

        var first = await VoiceCommandCoordinator.HandlePostWakeTranscriptAsync(
            "create a new session and name it H156 by 26");

        Assert.True(first.IsHandled);
        Assert.True(first.IsSuccess);
        Assert.Contains("Confirm requested", first.Message);
        Assert.Empty(executor.Executed);

        var confirm = await VoiceCommandCoordinator.HandlePostWakeTranscriptAsync("confirm");

        Assert.True(confirm.IsHandled);
        Assert.True(confirm.IsSuccess);
        Assert.Single(executor.Executed);
        Assert.Equal(VoiceCommandType.CreateSession, executor.Executed[0].Type);
        Assert.Equal("H-156/26", executor.Executed[0].SessionName);

        VoiceCommandCoordinator.UnregisterExecutor(executor);
        VoiceCommandCoordinator.ResetStateForTesting();
    }

    [Fact]
    public async Task ConfirmWithoutPendingCommand_ShouldReturnError()
    {
        VoiceCommandCoordinator.ResetStateForTesting();
        var executor = new FakeExecutor();
        VoiceCommandCoordinator.RegisterExecutor(executor);

        var result = await VoiceCommandCoordinator.HandlePostWakeTranscriptAsync("confirm");

        Assert.True(result.IsHandled);
        Assert.False(result.IsSuccess);
        Assert.Contains("no pending action", result.Message, System.StringComparison.OrdinalIgnoreCase);
        Assert.Empty(executor.Executed);

        VoiceCommandCoordinator.UnregisterExecutor(executor);
        VoiceCommandCoordinator.ResetStateForTesting();
    }

    [Fact]
    public async Task StartRecording_ShouldExecuteImmediatelyWithoutConfirmation()
    {
        VoiceCommandCoordinator.ResetStateForTesting();
        var executor = new FakeExecutor();
        VoiceCommandCoordinator.RegisterExecutor(executor);

        var result = await VoiceCommandCoordinator.HandlePostWakeTranscriptAsync("start recording");

        Assert.True(result.IsHandled);
        Assert.True(result.IsSuccess);
        Assert.Single(executor.Executed);
        Assert.Equal(VoiceCommandType.StartRecording, executor.Executed[0].Type);

        VoiceCommandCoordinator.UnregisterExecutor(executor);
        VoiceCommandCoordinator.ResetStateForTesting();
    }

    private sealed class FakeExecutor : IVoiceCommandExecutor
    {
        public List<VoiceCommand> Executed { get; } = new();

        public Task<VoiceCommandExecutionResult> ExecuteVoiceCommandAsync(
            VoiceCommand command,
            CancellationToken cancellationToken = default)
        {
            Executed.Add(command);
            return Task.FromResult(new VoiceCommandExecutionResult
            {
                IsHandled = true,
                IsSuccess = true,
                Message = "executed",
            });
        }
    }
}
