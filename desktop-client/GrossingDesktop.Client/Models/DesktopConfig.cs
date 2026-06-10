namespace GrossingDesktop.Client.Models;

public sealed class DesktopConfig
{
    public string ApiBaseUrl { get; set; } = "https://www.penguinscribe.com";
    public string FirebaseApiKey { get; set; } = string.Empty;
    public string[] PinnedCertThumbprints { get; set; } = Array.Empty<string>();
    public bool AllowUnpinnedLocalhost { get; set; } = true;
    public string LocalTtsEngine { get; set; } = "edge";
    public string EdgeTtsExePath { get; set; } = "edge-tts";
    public string EdgeTtsVoice { get; set; } = "en-US-AvaMultilingualNeural";
    public string PiperExePath { get; set; } = string.Empty;
    public string PiperModelPath { get; set; } = string.Empty;
    public int PiperSpeakerId { get; set; } = 0;
}
