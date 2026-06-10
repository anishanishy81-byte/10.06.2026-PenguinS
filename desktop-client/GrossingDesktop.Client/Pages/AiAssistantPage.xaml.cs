using System.IO;
using System.Speech.Synthesis;
using System.Diagnostics;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Threading;
using GrossingDesktop.Client.Models;
using GrossingDesktop.Client.Services;
using NAudio.Wave;

namespace GrossingDesktop.Client.Pages;

public partial class AiAssistantPage : Page, IVoiceCommandExecutor
{
    private const float SpeechThresholdFloor = 0.010f;
    private const int EndSilenceMs = 350;
    private const int MinSegmentMs = 250;

    private readonly MachineActivationState _activationState;
    private readonly string _signedInEmail;
    private readonly string _idToken;
    private readonly ApiClient _apiClient = new();
    private readonly SpeechSynthesizer _speechSynthesizer = new();
    private readonly string _workingDirectory;
    private readonly DispatcherTimer _waveTimer;
    private readonly object _segmentLock = new();

    private WaveInEvent? _micCapture;
    private WaveFileWriter? _segmentWriter;
    private string? _segmentPath;
    private long _segmentBytesWritten;
    private DateTime _lastVoiceDetectedUtc;

    private double _smoothedMicLevel;
    private double _noiseFloor = 0.004;
    private double _displayLevel;
    private double _assistantPhase;
    private DateTime _lastTelemetryUpdateUtc = DateTime.MinValue;

    private bool _isInitialized;
    private bool _isShuttingDown;
    private bool _isTurnProcessing;
    private bool _isAssistantSpeaking;

    public AiAssistantPage(MachineActivationState activationState, string signedInEmail, string idToken)
    {
        _activationState = activationState;
        _signedInEmail = signedInEmail;
        _idToken = idToken;
        InitializeComponent();

        _workingDirectory = Path.Combine(Path.GetTempPath(), "PenguinScribe", "ai-realtime", _activationState.MachineCode);
        Directory.CreateDirectory(_workingDirectory);

        HeaderInfoText.Text =
            $"{_signedInEmail} on {_activationState.MachineName ?? _activationState.MachineCode} | " +
            "Local voice mode: speak naturally, assistant replies automatically.";

        _waveTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromMilliseconds(40),
        };
        _waveTimer.Tick += WaveTimer_OnTick;

        Loaded += AiAssistantPage_OnLoaded;
        Unloaded += AiAssistantPage_OnUnloaded;
    }

    private void AiAssistantPage_OnLoaded(object sender, RoutedEventArgs e)
    {
        if (_isInitialized)
        {
            return;
        }

        _isInitialized = true;
        Focus();
        Keyboard.Focus(this);
        PreviewKeyDown += AiAssistantPage_OnPreviewKeyDown;

        _speechSynthesizer.Rate = 0;
        _speechSynthesizer.Volume = 95;
        _waveTimer.Start();

        VoiceCommandCoordinator.RegisterExecutor(this);

        SetState("Starting");
        SetStatus("Starting local voice assistant...");

        var captureStarted = StartMicrophoneListener();
        if (!captureStarted)
        {
            SetState("Mic Unavailable");
            SetStatus("No active microphone available for realtime chat.");
            return;
        }

        SetState("Listening");
        SetStatus("Voice chat active. Speak naturally.");
    }

    private void AiAssistantPage_OnUnloaded(object sender, RoutedEventArgs e)
    {
        _isShuttingDown = true;
        VoiceCommandCoordinator.UnregisterExecutor(this);
        PreviewKeyDown -= AiAssistantPage_OnPreviewKeyDown;
        _waveTimer.Stop();
        CleanupCapture();
        _speechSynthesizer.SpeakAsyncCancelAll();
        _speechSynthesizer.Dispose();
    }

    private void AiAssistantPage_OnPreviewKeyDown(object sender, KeyEventArgs e)
    {
        if (e.Key == Key.Escape)
        {
            e.Handled = true;
            NavigationService?.Navigate(new SessionsPage(_activationState, _signedInEmail, _idToken));
        }
    }

    private bool StartMicrophoneListener()
    {
        try
        {
            if (WaveInEvent.DeviceCount <= 0)
            {
                return false;
            }

            _micCapture = new WaveInEvent
            {
                DeviceNumber = 0,
                WaveFormat = new WaveFormat(16000, 16, 1),
                BufferMilliseconds = 40,
                NumberOfBuffers = 3,
            };
            _micCapture.DataAvailable += MicCapture_OnDataAvailable;
            _micCapture.RecordingStopped += MicCapture_OnRecordingStopped;
            _micCapture.StartRecording();
            return true;
        }
        catch
        {
            CleanupCapture();
            return false;
        }
    }

    private void MicCapture_OnRecordingStopped(object? sender, StoppedEventArgs e)
    {
        if (_isShuttingDown)
        {
            return;
        }

        if (e.Exception is not null)
        {
            Dispatcher.Invoke(() =>
            {
                SetState("Capture Error");
                SetStatus($"Microphone capture stopped: {e.Exception.Message}");
            });
        }
    }

    private void MicCapture_OnDataAvailable(object? sender, WaveInEventArgs e)
    {
        if (_isShuttingDown || _micCapture is null)
        {
            return;
        }

        var rms = ComputeRmsLevel(e.Buffer, e.BytesRecorded, _micCapture.WaveFormat);
        _smoothedMicLevel = (_smoothedMicLevel * 0.78) + (rms * 0.22);

        var canListen = !_isAssistantSpeaking && !_isTurnProcessing;
        if (!canListen)
        {
            return;
        }

        if (_segmentWriter is null)
        {
            _noiseFloor = (_noiseFloor * 0.995) + (_smoothedMicLevel * 0.005);
        }

        var now = DateTime.UtcNow;
        var adaptiveThreshold = Math.Max(SpeechThresholdFloor, _noiseFloor * 3.2);
        var isSpeech = _smoothedMicLevel >= adaptiveThreshold;

        if (!_isAssistantSpeaking && !_isTurnProcessing && (now - _lastTelemetryUpdateUtc).TotalMilliseconds >= 450)
        {
            _lastTelemetryUpdateUtc = now;
            Dispatcher.Invoke(() =>
            {
                if (VoiceStateText.Text == "Listening")
                {
                    StatusText.Text = $"Listening... mic {Math.Round(_smoothedMicLevel, 4)} | threshold {Math.Round(adaptiveThreshold, 4)}";
                }
            });
        }

        lock (_segmentLock)
        {
            if (isSpeech)
            {
                if (_segmentWriter is null)
                {
                    StartSegmentLocked(_micCapture.WaveFormat, now);
                }

                _lastVoiceDetectedUtc = now;
                WriteSegmentLocked(e.Buffer, e.BytesRecorded);
                return;
            }

            if (_segmentWriter is null)
            {
                return;
            }

            var silenceDuration = now - _lastVoiceDetectedUtc;
            if (silenceDuration.TotalMilliseconds <= EndSilenceMs)
            {
                WriteSegmentLocked(e.Buffer, e.BytesRecorded);
                return;
            }

            var (path, durationMs) = FinishSegmentLocked();
            if (string.IsNullOrWhiteSpace(path))
            {
                return;
            }

            if (durationMs < MinSegmentMs)
            {
                SafeDelete(path);
                return;
            }

            _ = Dispatcher.InvokeAsync(async () => await ProcessTurnAsync(path));
        }
    }

    private void StartSegmentLocked(WaveFormat sourceFormat, DateTime now)
    {
        _segmentPath = Path.Combine(_workingDirectory, $"segment-{now:yyyyMMddHHmmssfff}.wav");
        _segmentWriter = new WaveFileWriter(_segmentPath, sourceFormat);
        _segmentBytesWritten = 0;
        _lastVoiceDetectedUtc = now;
    }

    private void WriteSegmentLocked(byte[] buffer, int bytesRecorded)
    {
        _segmentWriter?.Write(buffer, 0, bytesRecorded);
        _segmentWriter?.Flush();
        _segmentBytesWritten += bytesRecorded;
    }

    private (string? Path, int DurationMs) FinishSegmentLocked()
    {
        if (_segmentWriter is null || string.IsNullOrWhiteSpace(_segmentPath))
        {
            return (null, 0);
        }

        var bytes = _segmentBytesWritten;
        var format = _segmentWriter.WaveFormat;
        _segmentWriter.Dispose();
        _segmentWriter = null;

        var outputPath = _segmentPath;
        _segmentPath = null;
        _segmentBytesWritten = 0;

        var bytesPerSecond = Math.Max(format.AverageBytesPerSecond, 1);
        var durationMs = (int)Math.Round((bytes / (double)bytesPerSecond) * 1000.0);
        return (outputPath, durationMs);
    }

    private async Task ProcessTurnAsync(string rawSegmentPath)
    {
        if (_isTurnProcessing || _isShuttingDown)
        {
            SafeDelete(rawSegmentPath);
            return;
        }

        _isTurnProcessing = true;
        try
        {
            SetState("Transcribing");
            SetStatus("Sending voice to OpenAI...");

            var response = await _apiClient.AskDesktopAiVoiceTurnAsync(
                _idToken,
                rawSegmentPath,
                new DesktopAiChatRequest
                {
                    MachineCode = _activationState.MachineCode,
                    FingerprintHash = _activationState.FingerprintHash,
                    DesktopSessionToken = DesktopSessionStore.GetActiveToken() ?? string.Empty,
                    DesktopVersion = "0.1.0",
                });

            SafeDelete(rawSegmentPath);

            if (!response.IsSuccess || response.Data is null)
            {
                var error = string.IsNullOrWhiteSpace(response.Error)
                    ? "Voice turn failed."
                    : response.Error;
                AnswerText.Text = $"Assistant: {error}";
                SetState("Listening");
                SetStatus("Listening again...");
                return;
            }

            var transcript = (response.Data.Transcript ?? string.Empty).Trim();
            var answer = (response.Data.Answer ?? string.Empty).Trim();

            HeardText.Text = string.IsNullOrWhiteSpace(transcript)
                ? "Heard: -"
                : $"Heard: {transcript}";

            var commandResult = await VoiceCommandCoordinator.HandleTranscriptAsync(transcript);
            if (commandResult.IsHandled)
            {
                var message = string.IsNullOrWhiteSpace(commandResult.Message)
                    ? "Command processed."
                    : commandResult.Message;

                AnswerText.Text = $"Assistant: {message}";
                SetState("Speaking");
                SetStatus("Assistant is speaking...");
                _isTurnProcessing = false;
                await SpeakTextAsync(message);

                if (!_isTurnProcessing && !_isShuttingDown)
                {
                    SetState("Listening");
                    SetStatus("Voice chat active. Speak naturally.");
                }

                return;
            }

            if (string.IsNullOrWhiteSpace(answer))
            {
                SetState("Listening");
                SetStatus("No answer generated. Speak again.");
                return;
            }

            AnswerText.Text = $"Assistant: {answer}";

            SetState("Speaking");
            SetStatus("Assistant is speaking...");
            _isTurnProcessing = false;
            await SpeakTextAsync(answer);

            if (!_isTurnProcessing && !_isShuttingDown)
            {
                SetState("Listening");
                SetStatus("Voice chat active. Speak naturally.");
            }
        }
        catch (Exception ex)
        {
            SetState("Error");
            SetStatus($"Realtime voice loop error: {ex.Message}");
        }
        finally
        {
            _isTurnProcessing = false;
        }
    }

    private async Task SpeakTextAsync(string text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return;
        }

        _isAssistantSpeaking = true;
        try
        {
            if (await TrySpeakWithEdgeTtsAsync(text))
            {
                return;
            }

            if (await TrySpeakWithPiperAsync(text))
            {
                return;
            }

            await SpeakWithSystemVoiceAsync(text);
        }
        finally
        {
            _isAssistantSpeaking = false;
        }
    }

    private async Task<bool> TrySpeakWithEdgeTtsAsync(string text)
    {
        var engine = (AppEnvironment.Config.LocalTtsEngine ?? string.Empty).Trim();
        if (!engine.Equals("edge", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        var exePath = (AppEnvironment.Config.EdgeTtsExePath ?? string.Empty).Trim();
        var voice = (AppEnvironment.Config.EdgeTtsVoice ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(exePath) || string.IsNullOrWhiteSpace(voice))
        {
            return false;
        }

        var outputPath = Path.Combine(_workingDirectory, $"edge-{DateTime.UtcNow:yyyyMMddHHmmssfff}.mp3");
        var escapedText = text.Replace("\"", "\\\"");
        var escapedVoice = voice.Replace("\"", "\\\"");
        var escapedOut = outputPath.Replace("\"", "\\\"");
        var arguments =
            $"--voice \"{escapedVoice}\" --text \"{escapedText}\" --write-media \"{escapedOut}\"";

        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = exePath,
                Arguments = arguments,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
            };

            using var process = Process.Start(psi);
            if (process is null)
            {
                return false;
            }

            using var timeoutCts = new CancellationTokenSource(TimeSpan.FromSeconds(25));
            await process.WaitForExitAsync(timeoutCts.Token);

            if (process.ExitCode != 0 || !File.Exists(outputPath))
            {
                SafeDelete(outputPath);
                return false;
            }

            await PlayAudioFileAsync(outputPath);
            SafeDelete(outputPath);
            return true;
        }
        catch
        {
            SafeDelete(outputPath);
            return false;
        }
    }

    private async Task<bool> TrySpeakWithPiperAsync(string text)
    {
        var engine = (AppEnvironment.Config.LocalTtsEngine ?? string.Empty).Trim();
        var piperExePath = (AppEnvironment.Config.PiperExePath ?? string.Empty).Trim();
        var piperModelPath = (AppEnvironment.Config.PiperModelPath ?? string.Empty).Trim();

        if (!engine.Equals("piper", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        if (string.IsNullOrWhiteSpace(piperExePath) ||
            string.IsNullOrWhiteSpace(piperModelPath) ||
            !File.Exists(piperExePath) ||
            !File.Exists(piperModelPath))
        {
            return false;
        }

        var outputPath = Path.Combine(_workingDirectory, $"piper-{DateTime.UtcNow:yyyyMMddHHmmssfff}.wav");
        var speakerId = Math.Max(0, AppEnvironment.Config.PiperSpeakerId);
        var arguments =
            $"--model \"{piperModelPath}\" --speaker {speakerId} --output_file \"{outputPath}\"";

        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = piperExePath,
                Arguments = arguments,
                RedirectStandardInput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
            };

            using var process = Process.Start(psi);
            if (process is null)
            {
                return false;
            }

            await process.StandardInput.WriteAsync(text);
            process.StandardInput.Close();

            using var timeoutCts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            await process.WaitForExitAsync(timeoutCts.Token);

            if (process.ExitCode != 0 || !File.Exists(outputPath))
            {
                SafeDelete(outputPath);
                return false;
            }

            await PlayAudioFileAsync(outputPath);
            SafeDelete(outputPath);
            return true;
        }
        catch
        {
            SafeDelete(outputPath);
            return false;
        }
    }

    private static async Task PlayAudioFileAsync(string path)
    {
        using var reader = new AudioFileReader(path);
        using var output = new WaveOutEvent();
        var completion = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);

        output.PlaybackStopped += (_, _) => completion.TrySetResult(true);
        output.Init(reader);
        output.Play();

        await completion.Task;
    }

    private async Task SpeakWithSystemVoiceAsync(string text)
    {
        var completion = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        EventHandler<SpeakCompletedEventArgs>? handler = null;
        handler = (_, _) =>
        {
            _speechSynthesizer.SpeakCompleted -= handler;
            completion.TrySetResult(true);
        };

        _speechSynthesizer.SpeakCompleted += handler;
        _speechSynthesizer.SpeakAsync(text);

        await completion.Task;
    }

    private void WaveTimer_OnTick(object? sender, EventArgs e)
    {
        var target = _isAssistantSpeaking
            ? 0.35 + (Math.Sin(_assistantPhase) * 0.22)
            : Math.Min(1.0, _smoothedMicLevel * 14.0);

        _assistantPhase += 0.32;
        _displayLevel = (_displayLevel * 0.72) + (target * 0.28);

        var coreScale = 1.0 + (_displayLevel * 0.30);
        var midScale = 1.0 + (_displayLevel * 0.42);
        var outerScale = 1.0 + (_displayLevel * 0.56);

        CoreWaveScale.ScaleX = coreScale;
        CoreWaveScale.ScaleY = coreScale;
        MidWaveScale.ScaleX = midScale;
        MidWaveScale.ScaleY = midScale;
        OuterWaveScale.ScaleX = outerScale;
        OuterWaveScale.ScaleY = outerScale;

        CoreWave.Opacity = 0.72 + (_displayLevel * 0.22);
        MidWave.Opacity = 0.18 + (_displayLevel * 0.28);
        OuterWave.Opacity = 0.10 + (_displayLevel * 0.23);
    }

    private static float ComputeRmsLevel(byte[] buffer, int bytesRecorded, WaveFormat waveFormat)
    {
        if (bytesRecorded <= 0)
        {
            return 0f;
        }

        if (waveFormat.Encoding == WaveFormatEncoding.IeeeFloat && waveFormat.BitsPerSample == 32)
        {
            double sumSquaresFloat = 0;
            var sampleCountFloat = bytesRecorded / 4;
            if (sampleCountFloat <= 0)
            {
                return 0f;
            }

            for (var i = 0; i + 3 < bytesRecorded; i += 4)
            {
                var sample = BitConverter.ToSingle(buffer, i);
                var clamped = Math.Max(-1.0f, Math.Min(1.0f, sample));
                sumSquaresFloat += clamped * clamped;
            }

            return (float)Math.Sqrt(sumSquaresFloat / sampleCountFloat);
        }

        if (waveFormat.Encoding == WaveFormatEncoding.Pcm && waveFormat.BitsPerSample == 16)
        {
            double sumSquaresPcm16 = 0;
            var sampleCountPcm16 = bytesRecorded / 2;
            if (sampleCountPcm16 <= 0)
            {
                return 0f;
            }

            for (var i = 0; i + 1 < bytesRecorded; i += 2)
            {
                var sample = BitConverter.ToInt16(buffer, i) / 32768.0;
                sumSquaresPcm16 += sample * sample;
            }

            return (float)Math.Sqrt(sumSquaresPcm16 / sampleCountPcm16);
        }

        // Fallback for uncommon capture formats: estimate relative energy from bytes.
        double fallbackEnergy = 0;
        for (var i = 0; i < bytesRecorded; i++)
        {
            var centered = (buffer[i] - 128.0) / 128.0;
            fallbackEnergy += centered * centered;
        }

        return (float)Math.Sqrt(fallbackEnergy / bytesRecorded);
    }

    private void CleanupCapture()
    {
        try
        {
            _micCapture?.StopRecording();
        }
        catch
        {
            // Ignore teardown stop failures.
        }

        _micCapture?.Dispose();
        _micCapture = null;

        lock (_segmentLock)
        {
            _segmentWriter?.Dispose();
            _segmentWriter = null;

            if (!string.IsNullOrWhiteSpace(_segmentPath))
            {
                SafeDelete(_segmentPath);
                _segmentPath = null;
            }

            _segmentBytesWritten = 0;
        }
    }

    private void SetStatus(string text)
    {
        StatusText.Text = text;
    }

    private void SetState(string state)
    {
        VoiceStateText.Text = state;
    }

    private static void SafeDelete(string? path)
    {
        if (string.IsNullOrWhiteSpace(path))
        {
            return;
        }

        try
        {
            if (File.Exists(path))
            {
                File.Delete(path);
            }
        }
        catch
        {
            // Ignore file cleanup errors.
        }
    }

    public Task<VoiceCommandExecutionResult> ExecuteVoiceCommandAsync(
        VoiceCommand command,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        if (command.Type is VoiceCommandType.None or VoiceCommandType.Confirm)
        {
            return Task.FromResult(new VoiceCommandExecutionResult
            {
                IsHandled = true,
                IsSuccess = false,
                Message = "Command is not available in this context.",
            });
        }

        VoiceCommandCoordinator.DeferForNextExecutor(command);
        NavigationService?.Navigate(new SessionsPage(_activationState, _signedInEmail, _idToken));

        return Task.FromResult(new VoiceCommandExecutionResult
        {
            IsHandled = true,
            IsSuccess = true,
            Message = "Opening sessions to execute your command.",
        });
    }
}