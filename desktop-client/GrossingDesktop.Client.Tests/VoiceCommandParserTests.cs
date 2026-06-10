using GrossingDesktop.Client.Models;
using GrossingDesktop.Client.Services;
using Xunit;

namespace GrossingDesktop.Client.Tests;

public sealed class VoiceCommandParserTests
{
    [Theory]
    [InlineData("H156 by 26", "H-156/26")]
    [InlineData("h156 BY 26", "H-156/26")]
    [InlineData("H-156/26", "H-156/26")]
    [InlineData("A 999 slash 12", "A-999/12")]
    public void NormalizeSpokenSessionName_ShouldConvertCompactPattern(string input, string expected)
    {
        var normalized = VoiceCommandParser.NormalizeSpokenSessionName(input);
        Assert.Equal(expected, normalized);
    }

    [Fact]
    public void ParseAfterWake_ShouldDetectCreateSessionAndNormalizeName()
    {
        var result = VoiceCommandParser.ParseAfterWake("create a new session and name it H156 by 26");

        Assert.True(result.HasWakePhrase);
        Assert.Null(result.ErrorMessage);
        Assert.Equal(VoiceCommandType.CreateSession, result.Command.Type);
        Assert.Equal("H-156/26", result.Command.SessionName);
    }

    [Fact]
    public void Parse_ShouldIgnoreCommandsWithoutWakePhrase()
    {
        var result = VoiceCommandParser.Parse("open session H156 by 26");

        Assert.False(result.HasWakePhrase);
        Assert.Equal(VoiceCommandType.None, result.Command.Type);
    }
}
