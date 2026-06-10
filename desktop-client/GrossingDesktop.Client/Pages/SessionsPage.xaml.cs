using System.Collections.ObjectModel;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Threading;
using System.Windows.Interop;
using System.Runtime.InteropServices;
using System.Management;
using HidLibrary;
using GrossingDesktop.Client.Models;
using GrossingDesktop.Client.Services;
using NAudio.CoreAudioApi;
using NAudio.Wave;

namespace GrossingDesktop.Client.Pages;
public partial class SessionsPage : Page, IVoiceCommandExecutor
{
    private readonly MachineActivationState _activationState;
    private readonly string _signedInEmail;
    private string _idToken;
    private string _refreshToken = string.Empty;
    private readonly ApiClient _apiClient = new();
    private readonly FirebaseAuthService _firebaseAuthService = new();
    private readonly SemaphoreSlim _tokenRefreshSemaphore = new(1, 1);
    private readonly DispatcherTimer _machineValidationTimer;
    private readonly DispatcherTimer _recordingUiTimer;
    private readonly DispatcherTimer _sessionLockTimer;
    private readonly DispatcherTimer _sessionsRefreshTimer;
    private readonly DispatcherTimer _authRefreshTimer;
    private readonly ObservableCollection<RecordingSession> _sessions = new();
    private readonly ObservableCollection<string> _syncDiagnostics = new();
    private readonly List<RecordingSession> _localOfflineSessions = new();
    private readonly List<string> _recordingSegmentPaths = new();
    private List<string> _lastMergedSegmentPaths = new();
    private readonly string _workingDirectory;
    private readonly string _pendingSyncFilePath;
    private readonly string _offlineSessionsFilePath;
    private readonly List<PendingSyncOperation> _pendingSyncOperations = new();

    private IWaveIn? _waveIn;
    private WaveFileWriter? _activeWriter;
    private string? _activeSegmentPath;
    private string? _activeMergedWavPath;
    private string? _selectedMicrophoneDeviceId;
    private TaskCompletionSource<bool>? _recordingStopTcs;
    private Stopwatch _recordingStopwatch = new();
    private int _baseDurationSeconds;

    private bool _isLoading;
    private bool _isCheckingMachine;
    private bool _isRefreshingSessionLock;
    private bool _isRecording;
    private bool _draftSavedClean;
    private bool _isSyncingPending;
    private bool _isOfflineModeActive;
    private bool _isApplyingSelectionFromCode;

    private RecordingSession? _selectedSession;
    private string? _lockedSessionId;
    private FootPedalSettings _footPedalSettings = new();
    private FootPedalHidMonitor? _footPedalMonitor;
    private FootPedalHidMonitor? _controllerHidMonitor;
    private RawInputKeyboardMonitor? _controllerMonitor;
    private GlobalKeyboardHook? _controllerKeyboardHook;
    private Action<string>? _wizardInputCallback;
    private DateTime _lastFootPedalActionAtUtc = DateTime.MinValue;
    private DateTime _lastControllerActionAtUtc = DateTime.MinValue;
    private CancellationTokenSource? _syncCancellation;
    private double _smoothedMicLevel;
    private string _preferencesFilePath = string.Empty;
    private DateTime _lastAutoSyncAttemptAtUtc = DateTime.MinValue;
    private DateTime _lastAuthStateReloadAtUtc = DateTime.MinValue;

    private const int MaxSyncDiagnostics = 200;

    public SessionsPage(MachineActivationState activationState, string signedInEmail, string idToken)
    {
        _activationState = activationState;
        _signedInEmail = signedInEmail;
        _idToken = (idToken ?? string.Empty).Trim();
        InitializeComponent();

        _workingDirectory = Path.Combine(Path.GetTempPath(), "PenguinScribe", "sessions", _activationState.MachineCode);
        Directory.CreateDirectory(_workingDirectory);
        _pendingSyncFilePath = Path.Combine(_workingDirectory, "pending-sync.json");
        _offlineSessionsFilePath = Path.Combine(_workingDirectory, "offline-sessions.json");
        _preferencesFilePath = Path.Combine(_workingDirectory, "preferences.json");
        LoadPendingSyncOperations();
        LoadOfflineSessions();
        SyncDiagnosticsListBox.ItemsSource = _syncDiagnostics;
        UpdateSyncDiagnosticsSummary();

        _footPedalSettings = LoadFootPedalSettings();
        RestartFootPedalMonitor();

        SessionsListBox.ItemsSource = _sessions;
        TryReloadMicrophones();

        HeaderInfoText.Text =
            $"Signed in as: {_signedInEmail}\n" +
            $"Machine: {_activationState.MachineName ?? _activationState.MachineCode}\n" +
            $"Tenant: {_activationState.TenantName ?? "N/A"}";

        _machineValidationTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromSeconds(20),
        };
        _machineValidationTimer.Tick += MachineValidationTimerOnTick;

        _recordingUiTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromSeconds(1),
        };
        _recordingUiTimer.Tick += RecordingUiTimerOnTick;

        _sessionLockTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromSeconds(15),
        };
        _sessionLockTimer.Tick += SessionLockTimerOnTick;

        _sessionsRefreshTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromSeconds(12),
        };
        _sessionsRefreshTimer.Tick += SessionsRefreshTimerOnTick;

        _authRefreshTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromMinutes(4),
        };
        _authRefreshTimer.Tick += AuthRefreshTimerOnTick;

        Loaded += SessionsPageLoaded;
        Unloaded += SessionsPageUnloaded;

        SetStatus("Ready.");
        if (_pendingSyncOperations.Count > 0)
        {
            AddSyncDiagnostic($"Loaded {_pendingSyncOperations.Count} pending operation(s) from local queue.");
        }
        UpdateRecordingButtons();
        RefreshDurationText();
        UpdateSyncButtonState();
    }

    private async void SessionsPageLoaded(object sender, RoutedEventArgs e)
    {
        try
        {
            await InitializeAuthStateAsync();
            VoiceCommandCoordinator.RegisterExecutor(this);
            NetworkChange.NetworkAvailabilityChanged += NetworkChangeOnNetworkAvailabilityChanged;
            _machineValidationTimer.Start();
            _recordingUiTimer.Start();
            _sessionLockTimer.Start();
            _sessionsRefreshTimer.Start();
            _authRefreshTimer.Start();
            Application.Current.MainWindow.PreviewKeyDown += MainWindowOnPreviewKeyDown;
            RestartControllerInputMonitor();
            await ValidateMachineStillActiveAsync();
            await LoadSessionsAsync();
            await TryStartAutoSyncIfOnlineAsync();
        }
        catch (Exception ex)
        {
            UpdateOfflineStateFromError(ex.Message, ex);
            SetError($"Initialization warning: {ex.Message}");
        }
    }

    private void SessionsPageUnloaded(object sender, RoutedEventArgs e)
    {
        VoiceCommandCoordinator.UnregisterExecutor(this);
        NetworkChange.NetworkAvailabilityChanged -= NetworkChangeOnNetworkAvailabilityChanged;
        StopRecordingInternal();
        _machineValidationTimer.Stop();
        _recordingUiTimer.Stop();
        _sessionLockTimer.Stop();
        _sessionsRefreshTimer.Stop();
        _authRefreshTimer.Stop();
        _ = ReleaseCurrentSessionLockAsync();
        Application.Current.MainWindow.PreviewKeyDown -= MainWindowOnPreviewKeyDown;
        _footPedalMonitor?.Dispose();
        _footPedalMonitor = null;
        _controllerMonitor?.Dispose();
        _controllerMonitor = null;
    }

    private async void AuthRefreshTimerOnTick(object? sender, EventArgs e)
    {
        try
        {
            await EnsureFreshIdTokenAsync();
        }
        catch
        {
            // Token refresh is best-effort. API paths still retry with forced refresh.
        }
    }

    private async void SessionLockTimerOnTick(object? sender, EventArgs e)
    {
        try
        {
            await RefreshCurrentSessionLockAsync();
        }
        catch (Exception ex)
        {
            UpdateOfflineStateFromError(ex.Message, ex);
            SetError($"Session lock refresh warning: {ex.Message}");
        }
    }

    private async void SessionsRefreshTimerOnTick(object? sender, EventArgs e)
    {
        if (!_isRecording)
        {
            try
            {
                await LoadSessionsAsync(selectNewest: false, silent: true);
            }
            catch (Exception ex)
            {
                UpdateOfflineStateFromError(ex.Message, ex);
                SetError($"Session refresh warning: {ex.Message}");
            }
        }

        try
        {
            await TryStartAutoSyncIfOnlineAsync();
        }
        catch (Exception ex)
        {
            UpdateOfflineStateFromError(ex.Message, ex);
            SetError($"Auto-sync warning: {ex.Message}");
        }
    }

    private async void NetworkChangeOnNetworkAvailabilityChanged(object? sender, NetworkAvailabilityEventArgs e)
    {
        if (!e.IsAvailable)
        {
            SetOfflineMode(true);
            return;
        }

        try
        {
            await Dispatcher.InvokeAsync(async () =>
            {
                await TryStartAutoSyncIfOnlineAsync();
            });
        }
        catch (Exception ex)
        {
            UpdateOfflineStateFromError(ex.Message, ex);
            SetError($"Connectivity sync warning: {ex.Message}");
        }
    }

    private async Task TryStartAutoSyncIfOnlineAsync()
    {
        if (_isSyncingPending)
        {
            return;
        }

        if (_pendingSyncOperations.Count == 0)
        {
            return;
        }

        if (!NetworkInterface.GetIsNetworkAvailable())
        {
            SetOfflineMode(true);
            return;
        }

        if ((DateTime.UtcNow - _lastAutoSyncAttemptAtUtc) < TimeSpan.FromSeconds(3))
        {
            return;
        }

        _lastAutoSyncAttemptAtUtc = DateTime.UtcNow;
        await SyncPendingOperationsAsync(isBackground: true);
    }

    public async Task<bool> PrepareForApplicationCloseAsync()
    {
        try
        {
            _syncCancellation?.Cancel();

            if (_isRecording)
            {
                var paused = await PauseRecordingAsync();
                if (!paused)
                {
                    return false;
                }
            }

            await ReleaseCurrentSessionLockAsync();
            return true;
        }
        catch (Exception ex)
        {
            SetError($"Could not finish shutdown cleanup: {ex.Message}");
            return false;
        }
    }

    private void SetOfflineMode(bool active)
    {
        _isOfflineModeActive = active;
    }

    private void UpdateOfflineStateFromError(string? message, Exception? ex = null)
    {
        if (!NetworkInterface.GetIsNetworkAvailable())
        {
            SetOfflineMode(true);
            return;
        }

        var text = $"{message} {ex?.Message}".ToLowerInvariant();
        if (text.Contains("timeout") || text.Contains("offline") || text.Contains("unreachable") || text.Contains("network"))
        {
            SetOfflineMode(true);
        }
    }

    private async Task InitializeAuthStateAsync(CancellationToken cancellationToken = default)
    {
        await TryReloadAuthStateAsync(cancellationToken);
        await EnsureFreshIdTokenAsync(cancellationToken: cancellationToken);
    }

    private async Task TryReloadAuthStateAsync(CancellationToken cancellationToken = default)
    {
        if ((DateTime.UtcNow - _lastAuthStateReloadAtUtc) < TimeSpan.FromMinutes(1))
        {
            return;
        }

        _lastAuthStateReloadAtUtc = DateTime.UtcNow;
        DesktopAuthState? state;
        try
        {
            state = await DesktopAuthStateStore.LoadAsync(cancellationToken);
        }
        catch
        {
            return;
        }

        if (state is null)
        {
            return;
        }

        if (!string.IsNullOrWhiteSpace(state.MachineCode)
            && !string.Equals(state.MachineCode, _activationState.MachineCode, StringComparison.OrdinalIgnoreCase))
        {
            return;
        }

        var storedRefresh = (state.RefreshToken ?? string.Empty).Trim();
        if (!string.IsNullOrWhiteSpace(storedRefresh))
        {
            _refreshToken = storedRefresh;
        }

        var storedIdToken = (state.IdToken ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(_idToken) && !string.IsNullOrWhiteSpace(storedIdToken))
        {
            _idToken = storedIdToken;
        }
    }

    private async Task<bool> EnsureFreshIdTokenAsync(
        bool forceRefresh = false,
        CancellationToken cancellationToken = default)
    {
        if (!forceRefresh && !IsTokenExpiringSoon(_idToken))
        {
            return !string.IsNullOrWhiteSpace(_idToken);
        }

        await _tokenRefreshSemaphore.WaitAsync(cancellationToken);
        try
        {
            if (!forceRefresh && !IsTokenExpiringSoon(_idToken))
            {
                return !string.IsNullOrWhiteSpace(_idToken);
            }

            if (string.IsNullOrWhiteSpace(_refreshToken))
            {
                await TryReloadAuthStateAsync(cancellationToken);
            }

            if (string.IsNullOrWhiteSpace(_refreshToken))
            {
                return !string.IsNullOrWhiteSpace(_idToken);
            }

            var refresh = await _firebaseAuthService.RefreshIdTokenAsync(_refreshToken, cancellationToken);
            if (!refresh.IsSuccess || refresh.Data is null)
            {
                return !string.IsNullOrWhiteSpace(_idToken);
            }

            var refreshedIdToken = (refresh.Data.IdToken ?? string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(refreshedIdToken))
            {
                return !string.IsNullOrWhiteSpace(_idToken);
            }

            _idToken = refreshedIdToken;
            var refreshedRefreshToken = (refresh.Data.RefreshToken ?? string.Empty).Trim();
            if (!string.IsNullOrWhiteSpace(refreshedRefreshToken))
            {
                _refreshToken = refreshedRefreshToken;
            }

            await PersistAuthStateAsync(cancellationToken);
            return true;
        }
        catch
        {
            return !string.IsNullOrWhiteSpace(_idToken);
        }
        finally
        {
            _tokenRefreshSemaphore.Release();
        }
    }

    private async Task PersistAuthStateAsync(CancellationToken cancellationToken = default)
    {
        try
        {
            var current = await DesktopAuthStateStore.LoadAsync(cancellationToken) ?? new DesktopAuthState();
            current.MachineCode = (_activationState.MachineCode ?? string.Empty).Trim();
            current.Email = _signedInEmail;
            current.IdToken = _idToken;
            current.RefreshToken = _refreshToken;
            current.SavedAtUtc = DateTimeOffset.UtcNow;
            await DesktopAuthStateStore.SaveAsync(current, cancellationToken);
        }
        catch
        {
            // Non-fatal: in-memory token continues to work for this process.
        }
    }

    private static bool IsTokenExpiringSoon(string token)
    {
        if (string.IsNullOrWhiteSpace(token))
        {
            return true;
        }

        var expiry = TryGetJwtExpiryUtc(token);
        if (expiry is null)
        {
            return false;
        }

        return expiry.Value <= DateTimeOffset.UtcNow.AddMinutes(8);
    }

    private static DateTimeOffset? TryGetJwtExpiryUtc(string token)
    {
        try
        {
            var parts = token.Split('.');
            if (parts.Length < 2)
            {
                return null;
            }

            var payload = parts[1]
                .Replace('-', '+')
                .Replace('_', '/');

            var remainder = payload.Length % 4;
            if (remainder == 2)
            {
                payload += "==";
            }
            else if (remainder == 3)
            {
                payload += "=";
            }

            var bytes = Convert.FromBase64String(payload);
            using var json = JsonDocument.Parse(bytes);
            if (!json.RootElement.TryGetProperty("exp", out var expValue)
                || !expValue.TryGetInt64(out var expUnix))
            {
                return null;
            }

            return DateTimeOffset.FromUnixTimeSeconds(expUnix);
        }
        catch
        {
            return null;
        }
    }

    private async Task<TResult> CallWithAuthRetryAsync<TResult>(
        Func<string, Task<TResult>> operation,
        Func<TResult, bool> isSuccess,
        Func<TResult, string?> errorSelector,
        CancellationToken cancellationToken = default)
    {
        await EnsureFreshIdTokenAsync(cancellationToken: cancellationToken);

        var firstResult = await operation(_idToken);
        if (isSuccess(firstResult))
        {
            return firstResult;
        }

        if (!IsAuthorizationFailure(errorSelector(firstResult)))
        {
            return firstResult;
        }

        var refreshed = await EnsureFreshIdTokenAsync(forceRefresh: true, cancellationToken: cancellationToken);
        if (!refreshed)
        {
            return firstResult;
        }

        return await operation(_idToken);
    }

    private async void MainWindowOnPreviewKeyDown(object sender, KeyEventArgs e)
    {
        try
        {
            if (_selectedSession is null)
            {
                return;
            }

            if (Keyboard.FocusedElement is TextBox || Keyboard.FocusedElement is ComboBox)
            {
                return;
            }

            var normalizedKey = NormalizePressedKey(e);
            if (normalizedKey is not null && _footPedalSettings.Enabled)
            {
                var pedalAction = ResolveFootPedalAction(normalizedKey.Value);
                if (pedalAction != FootPedalAction.None)
                {
                    e.Handled = true;
                    await ExecuteFootPedalActionAsync(pedalAction);
                    return;
                }
            }

            if (e.Key == Key.Space)
            {
                e.Handled = true;
                if (_isRecording)
                {
                    PauseButton_OnClick(this, new RoutedEventArgs());
                }
                else
                {
                    StartButton_OnClick(this, new RoutedEventArgs());
                }

                return;
            }

            if (e.Key == Key.Enter && !_isRecording)
            {
                e.Handled = true;
                await SaveDraftAsync();
            }
        }
        catch (Exception ex)
        {
            SetError($"Keyboard action warning: {ex.Message}");
        }
    }

    private async Task ExecuteFootPedalActionAsync(FootPedalAction action)
    {
        try
        {
            switch (action)
            {
                case FootPedalAction.ToggleRecord:
                    if (_isRecording)
                    {
                        await PauseRecordingAsync();
                    }
                    else
                    {
                        StartButton_OnClick(this, new RoutedEventArgs());
                    }
                    break;
                case FootPedalAction.SaveDraft:
                    // Only allowed if paused and we have recorded something.
                    if (_isRecording)
                    {
                        SetError("Pause the recording before saving draft.");
                    }
                    else if (_baseDurationSeconds > 0 || _recordingStopwatch.Elapsed.TotalSeconds > 0)
                    {
                        await SaveDraftAsync();
                    }
                    else
                    {
                        SetError("Nothing to save. Record something first.");
                    }
                    break;
                case FootPedalAction.CompleteSession:
                    await CompleteSessionAsync();
                    break;
                case FootPedalAction.NewSession:
                    // Allowed when: no session selected, OR draft was saved, OR no unsaved audio.
                    if (_selectedSession is null)
                    {
                        NewSessionButton_OnClick(this, new RoutedEventArgs());
                    }
                    else if (_isRecording)
                    {
                        SetError("Cannot start a new session while recording. Pause and save draft first.");
                    }
                    else if (_draftSavedClean)
                    {
                        // Draft was saved — allow creating new session.
                        _draftSavedClean = false;
                        NewSessionButton_OnClick(this, new RoutedEventArgs());
                    }
                    else if (_baseDurationSeconds > 0 || _recordingStopwatch.Elapsed.TotalSeconds > 0)
                    {
                        SetError("Save the current session as draft before starting a new one.");
                    }
                    else
                    {
                        NewSessionButton_OnClick(this, new RoutedEventArgs());
                    }
                    break;
                default:
                    break;
            }
        }
        catch (Exception ex)
        {
            SetError($"Foot pedal action failed: {ex.Message}");
        }
    }

    private static Key? NormalizePressedKey(KeyEventArgs e)
    {
        var key = e.Key == Key.System ? e.SystemKey : e.Key;
        if (key == Key.None)
        {
            return null;
        }

        return key;
    }

    private FootPedalAction ResolveFootPedalAction(Key key)
    {
        if (MatchesConfiguredKey(_footPedalSettings.LeftButtonKey, key))
        {
            return _footPedalSettings.LeftButtonAction;
        }

        if (MatchesConfiguredKey(_footPedalSettings.MiddleButtonKey, key))
        {
            return _footPedalSettings.MiddleButtonAction;
        }

        if (MatchesConfiguredKey(_footPedalSettings.RightButtonKey, key))
        {
            return _footPedalSettings.RightButtonAction;
        }

        return FootPedalAction.None;
    }

    private static bool MatchesConfiguredKey(string? configured, Key key)
    {
        if (string.IsNullOrWhiteSpace(configured))
        {
            return false;
        }

        return Enum.TryParse<Key>(configured, true, out var parsed) && parsed == key;
    }

    private void RestartFootPedalMonitor()
    {
        _footPedalMonitor?.Dispose();
        _footPedalMonitor = null;

        if (!_footPedalSettings.Enabled || string.IsNullOrWhiteSpace(_footPedalSettings.DevicePnpId))
        {
            return;
        }

        if (!TryParseVidPid(_footPedalSettings.DevicePnpId!, out var vid, out var pid))
        {
            return;
        }

        _footPedalMonitor = new FootPedalHidMonitor(vid, pid, _footPedalSettings.DevicePnpId, signature =>
        {
            Dispatcher.BeginInvoke(async () =>
            {
                if (!_footPedalSettings.Enabled || !IsConfiguredFootPedalConnected())
                {
                    return;
                }

                var now = DateTime.UtcNow;
                if ((now - _lastFootPedalActionAtUtc).TotalMilliseconds < 180)
                {
                    return;
                }

                var action = ResolveFootPedalActionFromSignature(signature);
                if (action == FootPedalAction.None)
                {
                    return;
                }

                _lastFootPedalActionAtUtc = now;
                await ExecuteFootPedalActionAsync(action);
            });
        });
        try
        {
            _footPedalMonitor.Start();
        }
        catch (Exception ex)
        {
            LogFootPedalDiagnostics($"runtime-hid-start-failed: {ex.Message}");
            _footPedalMonitor.Dispose();
            _footPedalMonitor = null;
        }
    }

    private FootPedalAction ResolveFootPedalActionFromSignature(string signature)
    {
        if (!string.IsNullOrWhiteSpace(_footPedalSettings.LeftButtonSignature) &&
            string.Equals(_footPedalSettings.LeftButtonSignature, signature, StringComparison.OrdinalIgnoreCase))
        {
            return _footPedalSettings.LeftButtonAction;
        }

        if (!string.IsNullOrWhiteSpace(_footPedalSettings.MiddleButtonSignature) &&
            string.Equals(_footPedalSettings.MiddleButtonSignature, signature, StringComparison.OrdinalIgnoreCase))
        {
            return _footPedalSettings.MiddleButtonAction;
        }

        if (!string.IsNullOrWhiteSpace(_footPedalSettings.RightButtonSignature) &&
            string.Equals(_footPedalSettings.RightButtonSignature, signature, StringComparison.OrdinalIgnoreCase))
        {
            return _footPedalSettings.RightButtonAction;
        }

        return FootPedalAction.None;
    }

    private bool IsConfiguredFootPedalConnected()
    {
        if (string.IsNullOrWhiteSpace(_footPedalSettings.DevicePnpId))
        {
            return false;
        }

        var devices = DetectFootPedalDevices();
        return devices.Any(x => string.Equals(x.PnpDeviceId, _footPedalSettings.DevicePnpId, StringComparison.OrdinalIgnoreCase));
    }

    private void RestartControllerInputMonitor()
    {
        _controllerMonitor?.Dispose();
        _controllerMonitor = null;
        _controllerKeyboardHook?.Stop();
        _controllerKeyboardHook = null;
        _controllerHidMonitor?.Dispose();
        _controllerHidMonitor = null;
        ApplyKnownControllerMappingDefaults(_footPedalSettings);

        if (string.IsNullOrWhiteSpace(_footPedalSettings.ControllerDevicePnpId) ||
            _footPedalSettings.ControllerButtonActions.Count == 0)
        {
            return;
        }

        var hostWindow = Window.GetWindow(this) ?? Application.Current.MainWindow;
        if (hostWindow is null)
        {
            return;
        }

        try
        {
            _controllerMonitor = new RawInputKeyboardMonitor(
                hostWindow,
                key => Dispatcher.BeginInvoke(() => HandleControllerButtonInput($"KEY:{key}")),
                signature => Dispatcher.BeginInvoke(() => HandleControllerButtonInput($"HID:{signature}")));
            _controllerMonitor.Start();

            _controllerKeyboardHook = new GlobalKeyboardHook();
            _controllerKeyboardHook.KeyDown += key => Dispatcher.BeginInvoke(() => HandleControllerButtonInput($"KEY:{key}"));
            _controllerKeyboardHook.Start();

            // Direct HID read path — bypasses all keyboard / media key infrastructure.
            // This is the most reliable way to read the VEC Infinity foot pedal.
            if (TryParseVidPid(_footPedalSettings.ControllerDevicePnpId!, out var vid, out var pid))
            {
                try
                {
                    _controllerHidMonitor = new FootPedalHidMonitor(vid, pid, _footPedalSettings.ControllerDevicePnpId, signature =>
                    {
                        Dispatcher.BeginInvoke(() =>
                        {
                            LogFootPedalDiagnostics($"controller-hid-report: {signature}");
                            HandleControllerButtonInput($"HID:{signature}");
                        });
                    });
                    _controllerHidMonitor.Start();
                    LogFootPedalDiagnostics("controller-hid-monitor-started");
                }
                catch (Exception hx)
                {
                    LogFootPedalDiagnostics($"controller-hid-monitor-failed: {hx.Message}");
                    _controllerHidMonitor?.Dispose();
                    _controllerHidMonitor = null;
                }
            }
        }
        catch (Exception ex)
        {
            LogFootPedalDiagnostics($"controller-monitor-start-failed: {ex.Message}");
            _controllerMonitor?.Dispose();
            _controllerMonitor = null;
            _controllerKeyboardHook?.Stop();
            _controllerKeyboardHook = null;
        }
    }

    private void HandleControllerButtonInput(string buttonId)
    {
        if (!string.IsNullOrWhiteSpace(buttonId))
        {
            LogFootPedalDiagnostics($"controller-input: {buttonId} wizardCallback={(_wizardInputCallback != null ? "SET" : "NULL")}");
            try { _wizardInputCallback?.Invoke(buttonId); } catch { /* wizard UI callback must not break runtime */ }
        }

        if (string.IsNullOrWhiteSpace(buttonId) || _footPedalSettings.ControllerButtonActions.Count == 0)
        {
            return;
        }

        var normalized = NormalizeControllerButtonId(buttonId);
        if (!_footPedalSettings.ControllerButtonActions.TryGetValue(normalized, out var action) || action == FootPedalAction.None)
        {
            return;
        }

        var now = DateTime.UtcNow;
        if ((now - _lastControllerActionAtUtc).TotalMilliseconds < 120)
        {
            return;
        }

        _lastControllerActionAtUtc = now;
        _ = ExecuteFootPedalActionAsync(action);
    }

    private static string NormalizeControllerButtonId(string buttonId)
    {
        return buttonId.Trim().ToUpperInvariant();
    }

    private async void MachineValidationTimerOnTick(object? sender, EventArgs e)
    {
        try
        {
            await ValidateMachineStillActiveAsync();
        }
        catch (Exception ex)
        {
            UpdateOfflineStateFromError(ex.Message, ex);
            SetError($"Machine validation warning: {ex.Message}");
        }
    }

    private async Task ValidateMachineStillActiveAsync()
    {
        if (_isCheckingMachine)
        {
            return;
        }

        _isCheckingMachine = true;
        try
        {
            (bool IsSuccess, ActivationResponse? Data, string Error) result;
            try
            {
                result = await _apiClient.ValidateActivationAsync(new ActivationValidateRequest
                {
                    MachineCode = _activationState.MachineCode,
                    LicenseKey = _activationState.LicenseKey,
                    FingerprintHash = _activationState.FingerprintHash,
                    FingerprintComponents = _activationState.FingerprintComponents,
                    DesktopSessionToken = DesktopSessionStore.GetActiveToken() ?? string.Empty,
                    DesktopVersion = "0.1.0",
                });
            }
            catch (Exception ex)
            {
                UpdateOfflineStateFromError(ex.Message, ex);
                SetError($"Machine validation check failed: {ex.Message}");
                return;
            }

            if (result.IsSuccess)
            {
                SetOfflineMode(false);
                return;
            }

            SetStatus("Machine could not be validated right now. You can keep working and sync manually later.");
            SetError($"Machine validation failed: {result.Error}");
            UpdateOfflineStateFromError(result.Error);
        }
        catch (Exception ex)
        {
            UpdateOfflineStateFromError(ex.Message, ex);
            SetError($"Machine validation check failed: {ex.Message}");
        }
        finally
        {
            _isCheckingMachine = false;
        }
    }

    private async Task LoadSessionsAsync(bool selectNewest = true, bool silent = false)
    {
        if (_isLoading)
        {
            return;
        }

        _isLoading = true;
        try
        {
            if (!silent)
            {
                SetStatus("Loading sessions...");
            }

            var result = await CallWithAuthRetryAsync(
                token => _apiClient.GetSessionsAsync(token),
                x => x.IsSuccess,
                x => x.Error);
            _sessions.Clear();

            if (!result.IsSuccess)
            {
                UpdateOfflineStateFromError(result.Error);

                foreach (var localSession in _localOfflineSessions
                             .OrderByDescending(s => ParseSessionTimestamp(s.UpdatedAt, s.CreatedAt)))
                {
                    ApplySessionLockBadge(localSession);
                    _sessions.Add(localSession);
                }

                if (_sessions.Count == 0)
                {
                    SetError(result.Error);
                    return;
                }

                if (!silent)
                {
                    SetStatus($"Offline mode: loaded {_sessions.Count} local session(s).");
                }
            }
            else
            {
                SetOfflineMode(false);

                _localOfflineSessions.RemoveAll(x => !IsLocalOnlySession(x));
                foreach (var session in result.Data)
                {
                    ApplySessionLockBadge(session);
                    _sessions.Add(session);
                    UpsertCachedSession(session);
                }

                foreach (var localSession in _localOfflineSessions.Where(IsLocalOnlySession))
                {
                    ApplySessionLockBadge(localSession);
                    _sessions.Add(localSession);
                }

                SaveOfflineSessions();
            }

            if (_sessions.Count == 0)
            {
                await ReleaseCurrentSessionLockAsync();
                _selectedSession = null;
                CurrentSessionText.Text = "None";
                SessionNameBox.Text = string.Empty;
                _baseDurationSeconds = 0;
                _activeMergedWavPath = null;
                _recordingSegmentPaths.Clear();
                _lastMergedSegmentPaths.Clear();
                RefreshDurationText();
                UpdateRecordingButtons();
                SetStatus("No draft sessions yet. Create one to start recording.");
                return;
            }

            if (selectNewest)
            {
                _isApplyingSelectionFromCode = true;
                SessionsListBox.SelectedItem = _sessions.OrderByDescending(s => ParseSessionTimestamp(s.UpdatedAt, s.CreatedAt)).First();
                _isApplyingSelectionFromCode = false;
            }
            else if (_selectedSession is not null)
            {
                _isApplyingSelectionFromCode = true;
                SessionsListBox.SelectedItem = _sessions.FirstOrDefault(x => x.Id == _selectedSession.Id) ?? _sessions[0];
                _isApplyingSelectionFromCode = false;
            }

            if (!silent)
            {
                SetStatus($"Loaded {_sessions.Count} draft sessions.");
            }
        }
        catch (Exception ex)
        {
            SetError(ex.Message);
            UpdateOfflineStateFromError(ex.Message, ex);
        }
        finally
        {
            _isLoading = false;
        }
    }

    private async Task SelectSessionAsync(RecordingSession? session)
    {
        if (session is null)
        {
            return;
        }

        if (_isRecording)
        {
            SetError("Pause recording before switching sessions.");
            return;
        }

        if (_selectedSession is not null && string.Equals(_selectedSession.Id, session.Id, StringComparison.Ordinal))
        {
            return;
        }

        var lockAcquired = await TryAcquireSessionLockAsync(session);
        if (!lockAcquired)
        {
            if (_selectedSession is not null)
            {
                SessionsListBox.SelectedItem = _selectedSession;
            }
            else
            {
                SessionsListBox.SelectedItem = null;
            }
            return;
        }

        if (_selectedSession is not null && !string.Equals(_selectedSession.Id, session.Id, StringComparison.Ordinal))
        {
            var previousSessionId = _selectedSession.Id;
            if (!IsLocalSessionId(previousSessionId) && !_isOfflineModeActive)
            {
                await CallWithAuthRetryAsync(
                    token => _apiClient.ReleaseSessionLockAsync(token, previousSessionId),
                    x => x.IsSuccess,
                    x => x.Error);
            }
        }

        _selectedSession = session;
        _lockedSessionId = session.Id;
        CurrentSessionText.Text = session.Name;
        SessionNameBox.Text = session.Name;
        _baseDurationSeconds = Math.Max(session.Duration, 0);
        _activeMergedWavPath = null;
        _recordingSegmentPaths.Clear();
        _lastMergedSegmentPaths.Clear();
        _recordingStopwatch = new Stopwatch();
        RefreshDurationText();
        ClearError();
        UpdateRecordingButtons();

        var localDraftPath = Path.Combine(_workingDirectory, $"draft-{session.Id}.wav");
        var pendingLocalAudioPath = _pendingSyncOperations
            .Where(x =>
                string.Equals(x.SessionId, session.Id, StringComparison.Ordinal) &&
                (x.Type == PendingSyncType.SaveDraft || x.Type == PendingSyncType.CompleteSession || x.Type == PendingSyncType.FinalizeCompletion) &&
                !string.IsNullOrWhiteSpace(x.WavPath) &&
                File.Exists(x.WavPath))
            .OrderByDescending(x => x.CreatedAtUtc)
            .Select(x => x.WavPath)
            .FirstOrDefault();

        // If there is local unsynced draft audio queued, always prefer it as baseline.
        if (!string.IsNullOrWhiteSpace(pendingLocalAudioPath) && File.Exists(pendingLocalAudioPath))
        {
            _activeMergedWavPath = pendingLocalAudioPath;
            SetStatus("Session selected with local pending draft audio.");
            return;
        }

        if (!string.IsNullOrWhiteSpace(session.DraftDownloadUrl))
        {
            if (_isOfflineModeActive)
            {
                if (File.Exists(localDraftPath))
                {
                    _activeMergedWavPath = localDraftPath;
                    SetStatus("Session selected with local draft audio.");
                    return;
                }

                SetStatus("Session selected. Existing draft audio is unavailable offline on this device yet.");
                return;
            }

            // Online: always refresh local cache from server so web-recorded audio is included.
            var download = await _apiClient.DownloadToFileAsync(session.DraftDownloadUrl!, localDraftPath);
            if (download.IsSuccess)
            {
                _activeMergedWavPath = localDraftPath;
                SetStatus("Draft audio synced from server.");
                return;
            }

            // Network/read failure fallback: keep existing local cache if present.
            if (File.Exists(localDraftPath))
            {
                _activeMergedWavPath = localDraftPath;
                SetStatus("Session selected with local draft audio (server sync unavailable).");
                return;
            }

            SetStatus("Session selected. Existing draft audio could not be preloaded; you can still continue recording.");
            return;
        }

        SetStatus("Session selected.");
    }

    private void ApplySessionLockBadge(RecordingSession session)
    {
        var holderName = FirstNonEmpty(session.LockOwnerName, session.LockOwnerEmail);
        var currentUserEmail = _signedInEmail.Trim();
        var isMineByEmail = !string.IsNullOrWhiteSpace(holderName) &&
                            string.Equals(session.LockOwnerEmail, currentUserEmail, StringComparison.OrdinalIgnoreCase);

        var expiresAt = TryParseIso(session.LockExpiresAt);
        var isActive = expiresAt is not null && expiresAt.Value > DateTime.UtcNow && !string.IsNullOrWhiteSpace(session.LockOwnerId);

        if (!isActive)
        {
            session.IsLockedByAnotherUser = false;
            session.LockBadgeLabel = "Available";
            return;
        }

        if (isMineByEmail)
        {
            session.IsLockedByAnotherUser = false;
            session.LockBadgeLabel = "Opened by you";
            return;
        }

        session.IsLockedByAnotherUser = true;
        session.LockBadgeLabel = $"Opened by {holderName ?? "another user"}";
    }

    private async Task<bool> TryAcquireSessionLockAsync(RecordingSession session)
    {
        if (IsLocalOnlySession(session) || _isOfflineModeActive)
        {
            return true;
        }

        (bool IsSuccess, SessionLockInfo? Data, string Error) lockResult;
        try
        {
            lockResult = await CallWithAuthRetryAsync(
                token => _apiClient.AcquireSessionLockAsync(token, session.Id, "desktop"),
                x => x.IsSuccess,
                x => x.Error);
        }
        catch (Exception ex)
        {
            UpdateOfflineStateFromError(ex.Message, ex);
            SetError($"Could not acquire session lock: {ex.Message}");
            return false;
        }

        if (lockResult.IsSuccess)
        {
            return true;
        }

        SetError(lockResult.Error);
        MessageBox.Show(
            lockResult.Error,
            "Session In Use",
            MessageBoxButton.OK,
            MessageBoxImage.Information
        );
        return false;
    }

    private async Task ReleaseCurrentSessionLockAsync()
    {
        if (string.IsNullOrWhiteSpace(_lockedSessionId))
        {
            return;
        }

        var sessionId = _lockedSessionId;
        _lockedSessionId = null;

        if (IsLocalSessionId(sessionId) || _isOfflineModeActive)
        {
            return;
        }

        try
        {
            await CallWithAuthRetryAsync(
                token => _apiClient.ReleaseSessionLockAsync(token, sessionId),
                x => x.IsSuccess,
                x => x.Error);
        }
        catch (Exception ex)
        {
            UpdateOfflineStateFromError(ex.Message, ex);
        }
    }

    private async Task RefreshCurrentSessionLockAsync()
    {
        if (_isOfflineModeActive)
        {
            return;
        }

        if (_isRefreshingSessionLock || string.IsNullOrWhiteSpace(_lockedSessionId))
        {
            return;
        }

        _isRefreshingSessionLock = true;
        try
        {
            (bool IsSuccess, SessionLockInfo? Data, string Error) refresh;
            try
            {
                refresh = await CallWithAuthRetryAsync(
                    token => _apiClient.AcquireSessionLockAsync(token, _lockedSessionId, "desktop"),
                    x => x.IsSuccess,
                    x => x.Error);
            }
            catch (Exception ex)
            {
                UpdateOfflineStateFromError(ex.Message, ex);
                SetError($"Session lock refresh warning: {ex.Message}");
                return;
            }

            if (refresh.IsSuccess)
            {
                if (_selectedSession is not null)
                {
                    _selectedSession.LockOwnerEmail = _signedInEmail;
                    _selectedSession.LockOwnerName = _signedInEmail;
                    _selectedSession.LockOwnerId = _selectedSession.LockOwnerId ?? "self";
                    _selectedSession.LockExpiresAt = refresh.Data?.ExpiresAt;
                    ApplySessionLockBadge(_selectedSession);
                    SessionsListBox.Items.Refresh();
                }
                return;
            }

            SetError(refresh.Error);
        }
        finally
        {
            _isRefreshingSessionLock = false;
        }
    }

    private static DateTime? TryParseIso(string? value)
    {
        if (DateTime.TryParse(value, out var parsed))
        {
            return parsed.ToUniversalTime();
        }

        return null;
    }

    private static string? FirstNonEmpty(params string?[] values)
    {
        foreach (var value in values)
        {
            if (!string.IsNullOrWhiteSpace(value))
            {
                return value;
            }
        }

        return null;
    }

    private async void NewSessionButton_OnClick(object sender, RoutedEventArgs e)
    {
        try
        {
            ClearError();
            SetStatus("Creating session...");

            if (_isOfflineModeActive || !NetworkInterface.GetIsNetworkAvailable())
            {
                var localSession = CreateLocalOfflineSession();
                _localOfflineSessions.Add(localSession);
                SaveOfflineSessions();
                QueuePendingSync(new PendingSyncOperation
                {
                    Type = PendingSyncType.CreateSession,
                    SessionId = localSession.Id,
                    SessionName = localSession.Name,
                });
                _sessions.Insert(0, localSession);
                await OpenSessionFromCodeAsync(localSession);
                SetStatus("Offline: local session created. It will sync automatically when internet returns.");
                UpdateSyncButtonState();
                return;
            }

            var created = await CallWithAuthRetryAsync(
                token => _apiClient.CreateSessionAsync(token),
                x => x.IsSuccess,
                x => x.Error);
            if (!created.IsSuccess || created.Data is null)
            {
                SetError(created.Error);
                return;
            }

            await LoadSessionsAsync(selectNewest: false);
            var matched = _sessions.FirstOrDefault(s => s.Id == created.Data.Id);
            if (matched is null)
            {
                matched = created.Data;
                ApplySessionLockBadge(matched);
                _sessions.Insert(0, matched);
                UpsertCachedSession(matched);
                SaveOfflineSessions();
            }

            await OpenSessionFromCodeAsync(matched);

            SetStatus("Session created.");
        }
        catch (Exception ex)
        {
            SetError(ex.Message);
        }
    }

    private async void RefreshButton_OnClick(object sender, RoutedEventArgs e)
    {
        try
        {
            await LoadSessionsAsync(selectNewest: false);
        }
        catch (Exception ex)
        {
            SetError(ex.Message);
        }
    }

    private async void SyncButton_OnClick(object sender, RoutedEventArgs e)
    {
        try
        {
            await SyncPendingOperationsAsync();
        }
        catch (Exception ex)
        {
            UpdateOfflineStateFromError(ex.Message, ex);
            SetError($"Sync failed: {ex.Message}");
        }
    }

    private void CancelSyncButton_OnClick(object sender, RoutedEventArgs e)
    {
        _syncCancellation?.Cancel();
        SetStatus("Sync cancellation requested. Finishing current operation...");
    }

    private async void LogoutButton_OnClick(object sender, RoutedEventArgs e)
    {
        var warning = _isRecording
            ? "Recording is in progress. Logging out now will stop recording and discard unsaved audio segments. Continue?"
            : "Are you sure you want to log out from this desktop app?";

        var confirm = MessageBox.Show(
            warning,
            "Confirm Logout",
            MessageBoxButton.YesNo,
            MessageBoxImage.Question
        );

        if (confirm != MessageBoxResult.Yes)
        {
            return;
        }

        LogoutButton.IsEnabled = false;
        try
        {
            StopRecordingInternal();
            await ReleaseCurrentSessionLockAsync();
            await TryRevokeDesktopSessionAsync("manual_logout", suppressErrors: false);

            DesktopSessionStore.Clear();
            DesktopFeatureAccessStore.Reset();
            await DesktopAuthStateStore.ClearAsync();

            SetStatus("Logged out.");
            NavigationService?.Navigate(new LoginPage(_activationState));
        }
        catch (Exception ex)
        {
            SetError($"Logout failed: {ex.Message}");
        }
        finally
        {
            LogoutButton.IsEnabled = true;
        }
    }

    private async Task TryRevokeDesktopSessionAsync(string reason, bool suppressErrors)
    {
        var token = DesktopSessionStore.GetActiveToken();
        if (string.IsNullOrWhiteSpace(token))
        {
            return;
        }

        try
        {
            var logout = await _apiClient.LogoutDesktopSessionAsync(new DesktopLogoutRequest
            {
                MachineCode = _activationState.MachineCode,
                FingerprintHash = _activationState.FingerprintHash,
                DesktopSessionToken = token,
                DesktopVersion = "0.1.0",
                Reason = reason,
            });

            if (!logout.IsSuccess && !suppressErrors)
            {
                SetError($"Server logout warning: {logout.Error}");
            }
        }
        catch (Exception ex)
        {
            if (!suppressErrors)
            {
                SetError($"Server logout warning: {ex.Message}");
            }
        }
    }

    private async void SessionsListBox_OnSelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_isApplyingSelectionFromCode)
        {
            return;
        }

        var selected = SessionsListBox.SelectedItem as RecordingSession;
        try
        {
            await SelectSessionAsync(selected);
        }
        catch (Exception ex)
        {
            UpdateOfflineStateFromError(ex.Message, ex);
            SetError($"Session selection failed: {ex.Message}");
        }
    }

    private async Task OpenSessionFromCodeAsync(RecordingSession? session)
    {
        if (session is null)
        {
            return;
        }

        _isApplyingSelectionFromCode = true;
        SessionsListBox.SelectedItem = session;
        _isApplyingSelectionFromCode = false;

        await SelectSessionAsync(session);
    }

    private void StartButton_OnClick(object sender, RoutedEventArgs e)
    {
        try
        {
            ClearError();
            if (_selectedSession is null)
            {
                SetError("Create or select a session first.");
                return;
            }

            if (_isRecording)
            {
                SetStatus("Recording is already running.");
                return;
            }

            if (MicrophoneComboBox.SelectedItem is not MicrophoneDevice mic)
            {
                SetError("Select a microphone device.");
                return;
            }

            _selectedMicrophoneDeviceId = mic.DeviceId;

            if (string.Equals(mic.Backend, "wavein", StringComparison.OrdinalIgnoreCase))
            {
                var waveIn = new WaveInEvent
                {
                    DeviceNumber = mic.WaveInDeviceNumber < 0 ? 0 : mic.WaveInDeviceNumber,
                    WaveFormat = new WaveFormat(16000, 16, 1),
                };
                _waveIn = waveIn;
            }
            else
            {
                MMDevice endpoint;
                try
                {
                    using var enumerator = new MMDeviceEnumerator();
                    endpoint = enumerator.GetDevice(_selectedMicrophoneDeviceId);
                }
                catch (Exception ex)
                {
                    SetError($"Selected microphone is unavailable: {ex.Message}");
                    return;
                }

                _waveIn = new WasapiCapture(endpoint);
            }

            var segmentPath = Path.Combine(_workingDirectory, $"segment-{_selectedSession.Id}-{DateTime.UtcNow:yyyyMMddHHmmssfff}.wav");

            _activeWriter = new WaveFileWriter(segmentPath, _waveIn.WaveFormat);
            _activeSegmentPath = segmentPath;

            _waveIn.DataAvailable += (_, args) =>
            {
                _activeWriter?.Write(args.Buffer, 0, args.BytesRecorded);
                _activeWriter?.Flush();
                UpdateMicLevelFromBuffer(args.Buffer, args.BytesRecorded, _waveIn.WaveFormat);
            };

            _waveIn.RecordingStopped += (_, args) =>
            {
                _activeWriter?.Dispose();
                _activeWriter = null;
                _waveIn?.Dispose();
                _waveIn = null;

                var stopTcs = _recordingStopTcs;
                if (stopTcs is not null)
                {
                    if (args.Exception is not null)
                    {
                        stopTcs.TrySetException(args.Exception);
                    }
                    else
                    {
                        stopTcs.TrySetResult(true);
                    }
                }

                if (args.Exception is not null)
                {
                    Dispatcher.Invoke(() => SetError($"Recording stopped unexpectedly: {args.Exception.Message}"));
                }

                Dispatcher.Invoke(ResetMicLevelIndicator);
            };

            _waveIn.StartRecording();
            _recordingStopwatch.Start();
            _isRecording = true;
            _draftSavedClean = false;
            UpdateRecordingButtons();
            SetStatus($"Recording with '{mic.Label}'.");
        }
        catch (Exception ex)
        {
            StopRecordingInternal();
            SetError($"Unable to start recording: {ex.Message}");
        }
    }

    private void RefreshMicrophonesButton_OnClick(object sender, RoutedEventArgs e)
    {
        TryReloadMicrophones();
    }

    private void SettingsButton_OnClick(object sender, RoutedEventArgs e)
    {
        try
        {
            var devices = EnumerateMicrophones();
            var preferredId = LoadPreferredMicrophone();

            var selector = new ComboBox
            {
                Height = 34,
                MinWidth = 360,
                DisplayMemberPath = "Label",
                SelectedValuePath = "DeviceId",
                ItemsSource = devices,
                Margin = new Thickness(0, 6, 0, 0),
            };

            if (!string.IsNullOrWhiteSpace(preferredId))
            {
                var preferred = devices.FirstOrDefault(x => string.Equals(x.DeviceId, preferredId, StringComparison.Ordinal));
                selector.SelectedItem = preferred;
            }

            var description = new TextBlock
            {
                Text = "Choose your permanent microphone. If this device is disconnected, you will see a warning to update it.",
                TextWrapping = TextWrapping.Wrap,
                Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#334155")),
                FontSize = 12,
                Width = 420,
            };

            var saveButton = new Button
            {
                Content = "Save",
                Width = 90,
                Height = 34,
                Margin = new Thickness(0, 12, 8, 0),
                Background = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#2563EB")),
                Foreground = System.Windows.Media.Brushes.White,
                BorderThickness = new Thickness(0),
            };

            var clearButton = new Button
            {
                Content = "Clear",
                Width = 90,
                Height = 34,
                Margin = new Thickness(0, 12, 8, 0),
                Background = System.Windows.Media.Brushes.White,
                Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#334155")),
                BorderBrush = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#CBD5E1")),
                BorderThickness = new Thickness(1),
            };

            var cancelButton = new Button
            {
                Content = "Cancel",
                Width = 90,
                Height = 34,
                Margin = new Thickness(0, 12, 0, 0),
                Background = System.Windows.Media.Brushes.White,
                Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#334155")),
                BorderBrush = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#CBD5E1")),
                BorderThickness = new Thickness(1),
            };

            var controllerWizardButton = new Button
            {
                Content = "Controller Setup Wizard",
                Height = 34,
                Margin = new Thickness(0, 12, 0, 0),
                Padding = new Thickness(14, 0, 14, 0),
                HorizontalAlignment = HorizontalAlignment.Left,
                Background = System.Windows.Media.Brushes.White,
                Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#1D4ED8")),
                BorderBrush = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#93C5FD")),
                BorderThickness = new Thickness(1),
            };

            var buttonRow = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                HorizontalAlignment = HorizontalAlignment.Right,
            };
            buttonRow.Children.Add(saveButton);
            buttonRow.Children.Add(clearButton);
            buttonRow.Children.Add(cancelButton);

            var panel = new StackPanel
            {
                Margin = new Thickness(16),
            };
            panel.Children.Add(description);
            panel.Children.Add(selector);
            panel.Children.Add(controllerWizardButton);
            panel.Children.Add(buttonRow);

            var dialog = new Window
            {
                Title = "Microphone Settings",
                Owner = Window.GetWindow(this),
                WindowStartupLocation = WindowStartupLocation.CenterOwner,
                ResizeMode = ResizeMode.NoResize,
                SizeToContent = SizeToContent.WidthAndHeight,
                Content = panel,
                ShowInTaskbar = false,
            };

            saveButton.Click += (_, _) =>
            {
                if (selector.SelectedItem is MicrophoneDevice selected)
                {
                    SavePreferredMicrophone(selected.DeviceId);
                    _selectedMicrophoneDeviceId = selected.DeviceId;
                }

                dialog.DialogResult = true;
                dialog.Close();
            };

            clearButton.Click += (_, _) =>
            {
                SavePreferredMicrophone(null);
                _selectedMicrophoneDeviceId = null;
                dialog.DialogResult = true;
                dialog.Close();
            };

            cancelButton.Click += (_, _) =>
            {
                dialog.DialogResult = false;
                dialog.Close();
            };

            controllerWizardButton.Click += (_, _) =>
            {
                OpenControllerSetupWizard(dialog);
            };

            var result = dialog.ShowDialog();
            if (result == true)
            {
                TryReloadMicrophones();
                SetStatus("Microphone settings updated.");
            }
        }
        catch (Exception ex)
        {
            LogFootPedalDiagnostics($"settings-open-failed: {ex}");
            SetError($"Settings failed to open: {ex.Message}");
        }
    }

    private void OpenControllerSetupWizard(Window owner)
    {
        var detectedControllers = DetectControllerDevices();
        var selectedController = detectedControllers.FirstOrDefault(x =>
            string.Equals(x.PnpDeviceId, _footPedalSettings.ControllerDevicePnpId, StringComparison.OrdinalIgnoreCase));
        var workingMappings = new Dictionary<string, FootPedalAction>(StringComparer.OrdinalIgnoreCase);
        foreach (var pair in _footPedalSettings.ControllerButtonActions)
        {
            workingMappings[NormalizeControllerButtonId(pair.Key)] = pair.Value;
        }

        var buttonDisplayNames = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var buttonAliases = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);

        void registerButtonProfile(string canonicalId, string displayName, params string[] aliases)
        {
            var normalizedCanonical = NormalizeControllerButtonId(canonicalId);
            buttonDisplayNames[normalizedCanonical] = displayName;

            if (!workingMappings.ContainsKey(normalizedCanonical))
            {
                workingMappings[normalizedCanonical] = FootPedalAction.None;
            }

            if (!buttonAliases.ContainsKey(normalizedCanonical))
            {
                buttonAliases[normalizedCanonical] = new List<string>();
            }

            buttonAliases[normalizedCanonical].Add(normalizedCanonical);
            foreach (var alias in aliases)
            {
                var normalizedAlias = NormalizeControllerButtonId(alias);
                if (!buttonAliases[normalizedCanonical].Any(x => string.Equals(x, normalizedAlias, StringComparison.OrdinalIgnoreCase)))
                {
                    buttonAliases[normalizedCanonical].Add(normalizedAlias);
                }
            }
        }

        void seedKnownControllerButtons(FootPedalHardwareDevice? controller)
        {
            if (controller is null)
            {
                return;
            }

            if (!TryParseVidPid(controller.PnpDeviceId, out var vid, out var pid))
            {
                return;
            }

            if (vid == 0x05F3 && pid == 0x00FF)
            {
                registerButtonProfile(
                    "PEDAL_LEFT_SAVEDRAFT",
                    "Left = Save Draft",
                    "KEY:F7",
                    "KEY:MEDIANEXTTRACK",
                    "HID:0100");

                registerButtonProfile(
                    "PEDAL_MIDDLE_STARTSTOP",
                    "Middle = Start/Pause",
                    "KEY:VOLUMEDOWN",
                    "KEY:MEDIAPLAYPAUSE",
                    "HID:0200");

                registerButtonProfile(
                    "PEDAL_RIGHT_NEWSESSION",
                    "Right = New Session",
                    "KEY:F9",
                    "KEY:MEDIAPREVIOUSTRACK",
                    "HID:0400");
            }
        }

        seedKnownControllerButtons(selectedController);

        var wizard = new Window
        {
            Title = "Controller Setup Wizard",
            Owner = owner,
            WindowStartupLocation = WindowStartupLocation.CenterOwner,
            ResizeMode = ResizeMode.NoResize,
            Width = 760,
            Height = 560,
            ShowInTaskbar = false,
        };

        var root = new DockPanel
        {
            LastChildFill = true,
            Margin = new Thickness(16),
        };

        var pageHost = new Grid();
        DockPanel.SetDock(pageHost, Dock.Top);

        var footer = new Grid
        {
            Margin = new Thickness(0, 12, 0, 0),
        };
        footer.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        footer.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        footer.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        footer.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var statusText = new TextBlock
        {
            VerticalAlignment = VerticalAlignment.Center,
            Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#475569")),
            Text = "Step 1 of 3",
        };
        Grid.SetColumn(statusText, 0);

        var backButton = new Button
        {
            Content = "Back",
            Width = 90,
            Height = 34,
            Margin = new Thickness(0, 0, 8, 0),
        };
        Grid.SetColumn(backButton, 1);

        var nextButton = new Button
        {
            Content = "Next",
            Width = 90,
            Height = 34,
            Margin = new Thickness(0, 0, 8, 0),
        };
        Grid.SetColumn(nextButton, 2);

        var finishButton = new Button
        {
            Content = "Save",
            Width = 90,
            Height = 34,
            Visibility = Visibility.Collapsed,
            Background = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#2563EB")),
            Foreground = System.Windows.Media.Brushes.White,
            BorderThickness = new Thickness(0),
        };
        Grid.SetColumn(finishButton, 3);

        footer.Children.Add(statusText);
        footer.Children.Add(backButton);
        footer.Children.Add(nextButton);
        footer.Children.Add(finishButton);

        root.Children.Add(footer);
        root.Children.Add(pageHost);
        wizard.Content = root;

        var step1Panel = new StackPanel();
        var step1Title = new TextBlock
        {
            Text = "Step 1: Select Plug and Play Controller",
            FontSize = 16,
            FontWeight = FontWeights.SemiBold,
            Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#0F172A")),
        };
        var controllerCombo = new ComboBox
        {
            Height = 34,
            MinWidth = 520,
            DisplayMemberPath = "DisplayLabel",
            Margin = new Thickness(0, 12, 0, 0),
            ItemsSource = detectedControllers,
        };
        controllerCombo.SelectedItem = selectedController ?? detectedControllers.FirstOrDefault();

        var refreshControllersButton = new Button
        {
            Content = "Refresh Connected Controllers",
            Height = 32,
            Margin = new Thickness(0, 10, 0, 0),
            HorizontalAlignment = HorizontalAlignment.Left,
            Padding = new Thickness(10, 0, 10, 0),
        };
        var step1Help = new TextBlock
        {
            Text = "Choose the connected controller you want to configure.",
            Margin = new Thickness(0, 10, 0, 0),
            Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#475569")),
            TextWrapping = TextWrapping.Wrap,
        };
        step1Panel.Children.Add(step1Title);
        step1Panel.Children.Add(controllerCombo);
        step1Panel.Children.Add(refreshControllersButton);
        step1Panel.Children.Add(step1Help);

        var step2Panel = new StackPanel
        {
            Visibility = Visibility.Collapsed,
        };
        var step2Title = new TextBlock
        {
            Text = "Step 2: Controller Details",
            FontSize = 16,
            FontWeight = FontWeights.SemiBold,
            Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#0F172A")),
        };

        var generalGroup = new GroupBox
        {
            Header = "General",
            Margin = new Thickness(0, 12, 0, 8),
            Padding = new Thickness(10),
        };
        var generalGrid = new Grid();
        generalGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(150) });
        generalGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        for (var i = 0; i < 4; i++)
        {
            generalGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        }

        TextBlock makePropertyLabel(string text)
        {
            return new TextBlock
            {
                Text = text,
                Margin = new Thickness(0, 0, 8, 6),
                Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#334155")),
            };
        }

        TextBlock makePropertyValue()
        {
            return new TextBlock
            {
                Margin = new Thickness(0, 0, 0, 6),
                Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#0F172A")),
            };
        }

        var companyValue = makePropertyValue();
        var modelValue = makePropertyValue();
        var interfaceValue = makePropertyValue();
        var buttonsValue = makePropertyValue();

        var companyLabel = makePropertyLabel("Company:");
        var modelLabel = makePropertyLabel("Model:");
        var interfaceLabel = makePropertyLabel("Interface:");
        var buttonsLabel = makePropertyLabel("Buttons / pedals:");

        Grid.SetRow(companyLabel, 0);
        Grid.SetColumn(companyLabel, 0);
        Grid.SetRow(companyValue, 0);
        Grid.SetColumn(companyValue, 1);

        Grid.SetRow(modelLabel, 1);
        Grid.SetColumn(modelLabel, 0);
        Grid.SetRow(modelValue, 1);
        Grid.SetColumn(modelValue, 1);

        Grid.SetRow(interfaceLabel, 2);
        Grid.SetColumn(interfaceLabel, 0);
        Grid.SetRow(interfaceValue, 2);
        Grid.SetColumn(interfaceValue, 1);

        Grid.SetRow(buttonsLabel, 3);
        Grid.SetColumn(buttonsLabel, 0);
        Grid.SetRow(buttonsValue, 3);
        Grid.SetColumn(buttonsValue, 1);

        generalGrid.Children.Add(companyLabel);
        generalGrid.Children.Add(companyValue);
        generalGrid.Children.Add(modelLabel);
        generalGrid.Children.Add(modelValue);
        generalGrid.Children.Add(interfaceLabel);
        generalGrid.Children.Add(interfaceValue);
        generalGrid.Children.Add(buttonsLabel);
        generalGrid.Children.Add(buttonsValue);
        generalGroup.Content = generalGrid;

        var usbGroup = new GroupBox
        {
            Header = "USB",
            Margin = new Thickness(0, 0, 0, 8),
            Padding = new Thickness(10),
        };
        var usbGrid = new Grid();
        usbGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(150) });
        usbGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        for (var i = 0; i < 3; i++)
        {
            usbGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        }

        var vidValue = makePropertyValue();
        var pidValue = makePropertyValue();
        var revValue = makePropertyValue();

        var vidLabel = makePropertyLabel("Vendor ID:");
        var pidLabel = makePropertyLabel("Product ID:");
        var revLabel = makePropertyLabel("Product revision:");

        Grid.SetRow(vidLabel, 0);
        Grid.SetColumn(vidLabel, 0);
        Grid.SetRow(vidValue, 0);
        Grid.SetColumn(vidValue, 1);

        Grid.SetRow(pidLabel, 1);
        Grid.SetColumn(pidLabel, 0);
        Grid.SetRow(pidValue, 1);
        Grid.SetColumn(pidValue, 1);

        Grid.SetRow(revLabel, 2);
        Grid.SetColumn(revLabel, 0);
        Grid.SetRow(revValue, 2);
        Grid.SetColumn(revValue, 1);

        usbGrid.Children.Add(vidLabel);
        usbGrid.Children.Add(vidValue);
        usbGrid.Children.Add(pidLabel);
        usbGrid.Children.Add(pidValue);
        usbGrid.Children.Add(revLabel);
        usbGrid.Children.Add(revValue);
        usbGroup.Content = usbGrid;

        var pnpLabel = new TextBlock
        {
            Margin = new Thickness(0, 4, 0, 0),
            Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#64748B")),
            TextWrapping = TextWrapping.Wrap,
        };

        step2Panel.Children.Add(step2Title);
        step2Panel.Children.Add(generalGroup);
        step2Panel.Children.Add(usbGroup);
        step2Panel.Children.Add(pnpLabel);

        var step3Panel = new DockPanel
        {
            LastChildFill = true,
            Visibility = Visibility.Collapsed,
        };
        var step3Title = new TextBlock
        {
            Text = "Step 3: Buttons, Press Status, and Commands",
            FontSize = 16,
            FontWeight = FontWeights.SemiBold,
            Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#0F172A")),
            Margin = new Thickness(0, 0, 0, 8),
        };
        DockPanel.SetDock(step3Title, Dock.Top);

        var step3Help = new TextBlock
        {
            Text = "Press controller buttons to see Yes in the Pressed column. Use Change Command to map each button.",
            TextWrapping = TextWrapping.Wrap,
            Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#475569")),
            Margin = new Thickness(0, 0, 0, 10),
        };
        DockPanel.SetDock(step3Help, Dock.Top);

        var lastSignalText = new TextBlock
        {
            Text = "Last signal seen: (none yet)",
            TextWrapping = TextWrapping.Wrap,
            Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#334155")),
            Margin = new Thickness(0, 0, 0, 10),
        };
        DockPanel.SetDock(lastSignalText, Dock.Top);

        var headerRow = new Grid
        {
            Margin = new Thickness(0, 0, 0, 6),
        };
        headerRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(220) });
        headerRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(90) });
        headerRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(180) });
        headerRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(150) });

        void addHeader(string text, int column)
        {
            var tb = new TextBlock
            {
                Text = text,
                FontWeight = FontWeights.SemiBold,
                Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#0F172A")),
            };
            Grid.SetColumn(tb, column);
            headerRow.Children.Add(tb);
        }

        addHeader("Button", 0);
        addHeader("Pressed", 1);
        addHeader("Command", 2);
        addHeader("", 3);

        DockPanel.SetDock(headerRow, Dock.Top);

        var rowsPanel = new StackPanel();
        var rowsScroll = new ScrollViewer
        {
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
            Content = rowsPanel,
        };

        step3Panel.Children.Add(step3Title);
        step3Panel.Children.Add(step3Help);
        step3Panel.Children.Add(lastSignalText);
        step3Panel.Children.Add(headerRow);
        step3Panel.Children.Add(rowsScroll);

        pageHost.Children.Add(step1Panel);
        pageHost.Children.Add(step2Panel);
        pageHost.Children.Add(step3Panel);

        var buttonStatusCells = new Dictionary<string, TextBlock>(StringComparer.OrdinalIgnoreCase);
        var buttonCommandCells = new Dictionary<string, TextBlock>(StringComparer.OrdinalIgnoreCase);
        var buttonTimers = new Dictionary<string, DispatcherTimer>(StringComparer.OrdinalIgnoreCase);
        RawInputKeyboardMonitor? wizardMonitor = null;
        GlobalKeyboardHook? wizardKeyboardHook = null;
        FootPedalHidMonitor? wizardHidMonitor = null;
        KeyEventHandler? wizardPreviewKeyDownHandler = null;
        KeyEventHandler? mainWindowPreviewKeyDownHandler = null;

        string resolveCanonicalButtonId(string observedButtonId)
        {
            var normalizedObserved = NormalizeControllerButtonId(observedButtonId);
            foreach (var pair in buttonAliases)
            {
                if (pair.Value.Any(x => string.Equals(x, normalizedObserved, StringComparison.OrdinalIgnoreCase)))
                {
                    return pair.Key;
                }
            }

            return normalizedObserved;
        }

        void ensureButtonRow(string buttonId)
        {
            var normalizedButton = resolveCanonicalButtonId(buttonId);
            if (buttonStatusCells.ContainsKey(normalizedButton))
            {
                return;
            }

            if (!workingMappings.ContainsKey(normalizedButton))
            {
                workingMappings[normalizedButton] = FootPedalAction.None;
            }

            var row = new Grid
            {
                Margin = new Thickness(0, 4, 0, 4),
            };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(220) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(90) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(180) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(150) });

            var buttonLabel = new TextBlock
            {
                Text = buttonDisplayNames.TryGetValue(normalizedButton, out var displayName)
                    ? displayName
                    : normalizedButton,
                VerticalAlignment = VerticalAlignment.Center,
                Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#0F172A")),
            };

            var pressedLabel = new TextBlock
            {
                Text = "No",
                VerticalAlignment = VerticalAlignment.Center,
                Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#475569")),
            };

            var commandLabel = new TextBlock
            {
                Text = GetFootPedalActionLabel(workingMappings[normalizedButton]),
                VerticalAlignment = VerticalAlignment.Center,
                Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#0F172A")),
            };

            var changeButton = new Button
            {
                Content = "Change Command",
                Height = 28,
                Padding = new Thickness(8, 0, 8, 0),
                HorizontalAlignment = HorizontalAlignment.Left,
            };
            changeButton.Click += (_, _) =>
            {
                var selectedAction = ShowControllerCommandPicker(wizard, normalizedButton, workingMappings[normalizedButton]);
                if (selectedAction is null)
                {
                    return;
                }

                workingMappings[normalizedButton] = selectedAction.Value;
                commandLabel.Text = GetFootPedalActionLabel(selectedAction.Value);
            };

            Grid.SetColumn(buttonLabel, 0);
            Grid.SetColumn(pressedLabel, 1);
            Grid.SetColumn(commandLabel, 2);
            Grid.SetColumn(changeButton, 3);
            row.Children.Add(buttonLabel);
            row.Children.Add(pressedLabel);
            row.Children.Add(commandLabel);
            row.Children.Add(changeButton);
            rowsPanel.Children.Add(row);

            buttonStatusCells[normalizedButton] = pressedLabel;
            buttonCommandCells[normalizedButton] = commandLabel;
        }

        void markButtonPressed(string buttonId)
        {
            var normalizedButton = resolveCanonicalButtonId(buttonId);
            lastSignalText.Text = $"Last signal seen: {normalizedButton}";
            ensureButtonRow(normalizedButton);
            if (!buttonStatusCells.TryGetValue(normalizedButton, out var pressedLabel))
            {
                return;
            }

            pressedLabel.Text = "Yes";
            pressedLabel.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#15803D"));

            if (!buttonTimers.TryGetValue(normalizedButton, out var timer))
            {
                timer = new DispatcherTimer
                {
                    Interval = TimeSpan.FromMilliseconds(700),
                };
                timer.Tick += (_, _) =>
                {
                    timer.Stop();
                    if (buttonStatusCells.TryGetValue(normalizedButton, out var cell))
                    {
                        cell.Text = "No";
                        cell.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#475569"));
                    }
                };
                buttonTimers[normalizedButton] = timer;
            }

            timer.Stop();
            timer.Start();
        }

        void stopWizardMonitor()
        {
            _wizardInputCallback = null;

            if (wizardPreviewKeyDownHandler is not null)
            {
                wizard.PreviewKeyDown -= wizardPreviewKeyDownHandler;
                wizardPreviewKeyDownHandler = null;
            }

            if (mainWindowPreviewKeyDownHandler is not null && Application.Current.MainWindow is not null)
            {
                Application.Current.MainWindow.PreviewKeyDown -= mainWindowPreviewKeyDownHandler;
                mainWindowPreviewKeyDownHandler = null;
            }

            wizardMonitor?.Dispose();
            wizardMonitor = null;
            wizardKeyboardHook?.Stop();
            wizardKeyboardHook = null;
            wizardHidMonitor?.Dispose();
            wizardHidMonitor = null;
        }

        void startWizardMonitor()
        {
            stopWizardMonitor();

            if (selectedController is null)
            {
                lastSignalText.Text = "Last signal seen: (no controller selected)";
                return;
            }

            try
            {
                var startDiag = new System.Text.StringBuilder();
                startDiag.Append("Monitor setup: ");

                // PRIMARY: Forward events from the existing runtime monitor via callback bridge.
                // The runtime raw-input monitor on the main window already works (proven by logs).
                _wizardInputCallback = id => Dispatcher.BeginInvoke(() => markButtonPressed(id));
                startDiag.Append("callback-bridge=OK; ");

                // If no runtime monitor is running yet (first-time controller setup), start one on main window.
                var hostWindow = Window.GetWindow(this) ?? Application.Current.MainWindow;
                if (_controllerMonitor == null && hostWindow is not null)
                {
                    try
                    {
                        _controllerMonitor = new RawInputKeyboardMonitor(
                            hostWindow,
                            key => Dispatcher.BeginInvoke(() => HandleControllerButtonInput($"KEY:{key}")),
                            signature => Dispatcher.BeginInvoke(() => HandleControllerButtonInput($"HID:{signature}")));
                        _controllerMonitor.Start();
                        startDiag.Append("raw-input-main=OK; ");
                    }
                    catch (Exception rix)
                    {
                        startDiag.Append($"raw-input-main=FAIL({rix.Message}); ");
                        LogFootPedalDiagnostics($"wizard-raw-input-main-failed: {rix.Message}");
                    }
                }
                else
                {
                    startDiag.Append(_controllerMonitor != null ? "raw-input-main=already-running; " : "raw-input-main=no-host-window; ");
                }

                // SECONDARY: Global low-level keyboard hook (catches media keys system-wide).
                if (_controllerKeyboardHook == null)
                {
                    try
                    {
                        _controllerKeyboardHook = new GlobalKeyboardHook();
                        _controllerKeyboardHook.KeyDown += key => Dispatcher.BeginInvoke(() => HandleControllerButtonInput($"KEY:{key}"));
                        _controllerKeyboardHook.Start();
                        startDiag.Append("hook=OK; ");
                    }
                    catch (Exception hkx)
                    {
                        startDiag.Append($"hook=FAIL({hkx.Message}); ");
                        LogFootPedalDiagnostics($"wizard-keyboard-hook-failed: {hkx.Message}");
                    }
                }
                else
                {
                    startDiag.Append("hook=already-running; ");
                }

                // TERTIARY: WPF PreviewKeyDown on wizard and main window for normal keyboard keys.
                wizardPreviewKeyDownHandler = (_, e) =>
                {
                    var key = NormalizePressedKey(e);
                    if (key is not null)
                    {
                        markButtonPressed($"KEY:{key.Value}");
                    }
                };
                wizard.PreviewKeyDown += wizardPreviewKeyDownHandler;
                startDiag.Append("wizard-preview=OK; ");

                if (Application.Current.MainWindow is not null)
                {
                    mainWindowPreviewKeyDownHandler = (_, e) =>
                    {
                        var key = NormalizePressedKey(e);
                        if (key is not null)
                        {
                            markButtonPressed($"KEY:{key.Value}");
                        }
                    };
                    Application.Current.MainWindow.PreviewKeyDown += mainWindowPreviewKeyDownHandler;
                    startDiag.Append("main-preview=OK; ");
                }

                // DIRECT HID READ: The most reliable path for VEC Infinity foot pedals.
                // Bypasses all keyboard/media key infrastructure and reads raw HID reports.
                if (TryParseVidPid(selectedController.PnpDeviceId, out var vid, out var pid))
                {
                    try
                    {
                        // Dispose old foot pedal monitor if it holds the same device (prevents sharing conflict)
                        _footPedalMonitor?.Dispose();
                        _footPedalMonitor = null;
                        _controllerHidMonitor?.Dispose();
                        _controllerHidMonitor = null;

                        wizardHidMonitor = new FootPedalHidMonitor(vid, pid, selectedController.PnpDeviceId, signature =>
                        {
                            Dispatcher.BeginInvoke(() =>
                            {
                                LogFootPedalDiagnostics($"wizard-hid-report: {signature}");
                                markButtonPressed($"HID:{signature}");
                            });
                        });
                        wizardHidMonitor.Start();
                        startDiag.Append("hid-direct=OK; ");
                    }
                    catch (Exception hx)
                    {
                        startDiag.Append($"hid-direct=FAIL({hx.Message}); ");
                        LogFootPedalDiagnostics($"wizard-hid-direct-failed: {hx.Message}");
                        wizardHidMonitor?.Dispose();
                        wizardHidMonitor = null;
                    }
                }
                else
                {
                    startDiag.Append("hid-direct=no-vid-pid; ");
                }

                var diagMessage = startDiag.ToString();
                LogFootPedalDiagnostics($"wizard-monitor-setup: {diagMessage}");
                lastSignalText.Text = $"Last signal seen: (waiting for input) [{diagMessage}]";
            }
            catch (Exception ex)
            {
                LogFootPedalDiagnostics($"wizard-monitor-start-failed: {ex.Message}");
                lastSignalText.Text = $"Last signal seen: (monitor start failed: {ex.Message})";
                stopWizardMonitor();
            }
        }

        int currentStep = 0;

        void refreshDetails()
        {
            if (selectedController is null)
            {
                companyValue.Text = "Unknown";
                modelValue.Text = "Unknown";
                interfaceValue.Text = "Unknown";
                buttonsValue.Text = "Unknown";
                vidValue.Text = "Unknown";
                pidValue.Text = "Unknown";
                revValue.Text = "Unknown";
                pnpLabel.Text = "No controller selected.";
                return;
            }

            companyValue.Text = string.IsNullOrWhiteSpace(selectedController.Manufacturer)
                ? "Unknown"
                : selectedController.Manufacturer;
            modelValue.Text = selectedController.Name;
            interfaceValue.Text = GetControllerInterfaceLabel(selectedController);

            var knownButtonCount = GetKnownControllerButtonCount(selectedController, workingMappings.Count);
            buttonsValue.Text = knownButtonCount.HasValue ? knownButtonCount.Value.ToString() : "Unknown";

            vidValue.Text = "Unknown";
            pidValue.Text = "Unknown";
            if (TryParseVidPid(selectedController.PnpDeviceId, out var vid, out var pid))
            {
                vidValue.Text = $"0x{vid:X4}";
                pidValue.Text = $"0x{pid:X4}";
            }

            revValue.Text = TryExtractUsbRevision(selectedController.PnpDeviceId, out var revision)
                ? $"0x{revision}"
                : "Unknown";

            pnpLabel.Text = $"PNP ID: {selectedController.PnpDeviceId}";
        }

        void renderStep()
        {
            step1Panel.Visibility = currentStep == 0 ? Visibility.Visible : Visibility.Collapsed;
            step2Panel.Visibility = currentStep == 1 ? Visibility.Visible : Visibility.Collapsed;
            step3Panel.Visibility = currentStep == 2 ? Visibility.Visible : Visibility.Collapsed;

            backButton.IsEnabled = currentStep > 0;
            nextButton.Visibility = currentStep < 2 ? Visibility.Visible : Visibility.Collapsed;
            finishButton.Visibility = currentStep == 2 ? Visibility.Visible : Visibility.Collapsed;
            statusText.Text = $"Step {currentStep + 1} of 3";

            if (currentStep == 1)
            {
                refreshDetails();
            }

            if (currentStep == 2)
            {
                foreach (var mapped in workingMappings.Keys.OrderBy(x => x))
                {
                    ensureButtonRow(mapped);
                }
                startWizardMonitor();
            }
            else
            {
                stopWizardMonitor();
            }
        }

        controllerCombo.SelectionChanged += (_, _) =>
        {
            selectedController = controllerCombo.SelectedItem as FootPedalHardwareDevice;
            seedKnownControllerButtons(selectedController);
            if (currentStep == 1)
            {
                refreshDetails();
            }
        };

        refreshControllersButton.Click += (_, _) =>
        {
            detectedControllers = DetectControllerDevices();
            controllerCombo.ItemsSource = detectedControllers;
            selectedController = detectedControllers.FirstOrDefault(x =>
                string.Equals(x.PnpDeviceId, _footPedalSettings.ControllerDevicePnpId, StringComparison.OrdinalIgnoreCase))
                ?? detectedControllers.FirstOrDefault();
            controllerCombo.SelectedItem = selectedController;
            seedKnownControllerButtons(selectedController);
        };

        backButton.Click += (_, _) =>
        {
            if (currentStep == 0)
            {
                return;
            }

            currentStep--;
            renderStep();
        };

        nextButton.Click += (_, _) =>
        {
            if (currentStep == 0 && selectedController is null)
            {
                statusText.Text = "Select a controller before continuing.";
                return;
            }

            if (currentStep < 2)
            {
                currentStep++;
                renderStep();
            }
        };

        finishButton.Click += (_, _) =>
        {
            if (selectedController is null)
            {
                statusText.Text = "Select a controller before saving.";
                return;
            }

            _footPedalSettings.ControllerDevicePnpId = selectedController.PnpDeviceId;
            _footPedalSettings.ControllerDeviceName = selectedController.Name;
            _footPedalSettings.ControllerButtonActions = new Dictionary<string, FootPedalAction>(StringComparer.OrdinalIgnoreCase);
            foreach (var pair in workingMappings)
            {
                var normalized = NormalizeControllerButtonId(pair.Key);
                if (buttonAliases.TryGetValue(normalized, out var aliases) && aliases.Count > 0)
                {
                    foreach (var alias in aliases)
                    {
                        _footPedalSettings.ControllerButtonActions[NormalizeControllerButtonId(alias)] = pair.Value;
                    }
                }
                else
                {
                    _footPedalSettings.ControllerButtonActions[normalized] = pair.Value;
                }
            }

            SaveFootPedalSettings(_footPedalSettings);
            RestartControllerInputMonitor();
            SetStatus("Controller setup saved.");
            wizard.DialogResult = true;
            wizard.Close();
        };

        wizard.Closed += (_, _) => stopWizardMonitor();

        renderStep();
        wizard.ShowDialog();
    }

    private FootPedalAction? ShowControllerCommandPicker(Window owner, string buttonId, FootPedalAction current)
    {
        var actionCombo = BuildFootPedalActionCombo(current);
        actionCombo.MinWidth = 260;

        var title = new TextBlock
        {
            Text = $"Select command for {buttonId}",
            FontWeight = FontWeights.SemiBold,
            Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#0F172A")),
            Margin = new Thickness(0, 0, 0, 10),
        };

        var save = new Button
        {
            Content = "Save",
            Width = 90,
            Height = 32,
            Margin = new Thickness(0, 12, 8, 0),
            Background = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#2563EB")),
            Foreground = System.Windows.Media.Brushes.White,
            BorderThickness = new Thickness(0),
        };

        var cancel = new Button
        {
            Content = "Cancel",
            Width = 90,
            Height = 32,
            Margin = new Thickness(0, 12, 0, 0),
        };

        var buttons = new StackPanel
        {
            Orientation = Orientation.Horizontal,
            HorizontalAlignment = HorizontalAlignment.Right,
        };
        buttons.Children.Add(save);
        buttons.Children.Add(cancel);

        var content = new StackPanel
        {
            Margin = new Thickness(16),
        };
        content.Children.Add(title);
        content.Children.Add(actionCombo);
        content.Children.Add(buttons);

        var picker = new Window
        {
            Title = "Change Command",
            Owner = owner,
            WindowStartupLocation = WindowStartupLocation.CenterOwner,
            ResizeMode = ResizeMode.NoResize,
            SizeToContent = SizeToContent.WidthAndHeight,
            ShowInTaskbar = false,
            Content = content,
        };

        FootPedalAction? selected = null;
        save.Click += (_, _) =>
        {
            selected = (actionCombo.SelectedItem as FootPedalActionOption)?.Value ?? FootPedalAction.None;
            picker.DialogResult = true;
            picker.Close();
        };
        cancel.Click += (_, _) =>
        {
            picker.DialogResult = false;
            picker.Close();
        };

        picker.ShowDialog();
        return selected;
    }

    private static List<FootPedalHardwareDevice> DetectControllerDevices()
    {
        var results = new Dictionary<string, FootPedalHardwareDevice>(StringComparer.OrdinalIgnoreCase);

        try
        {
            using var searcher = new ManagementObjectSearcher("SELECT Name, Manufacturer, PNPClass, PNPDeviceID FROM Win32_PnPEntity");
            using var collection = searcher.Get();
            foreach (var item in collection)
            {
                var name = Convert.ToString(item["Name"]) ?? string.Empty;
                var manufacturer = Convert.ToString(item["Manufacturer"]) ?? string.Empty;
                var pnpClass = Convert.ToString(item["PNPClass"]) ?? string.Empty;
                var pnpDeviceId = Convert.ToString(item["PNPDeviceID"]) ?? string.Empty;
                if (string.IsNullOrWhiteSpace(pnpDeviceId))
                {
                    continue;
                }

                var upperName = name.ToUpperInvariant();
                var upperClass = pnpClass.ToUpperInvariant();
                var upperPnp = pnpDeviceId.ToUpperInvariant();

                if (!IsExternalUsbDeviceId(upperPnp))
                {
                    continue;
                }

                var isKnownVecPedal = upperPnp.Contains("VID_05F3") && upperPnp.Contains("PID_00FF");
                var looksLikeController =
                    upperName.Contains("CONTROLLER") ||
                    upperName.Contains("GAMEPAD") ||
                    upperName.Contains("JOYSTICK") ||
                    upperName.Contains("FOOT") ||
                    upperName.Contains("PEDAL") ||
                    upperName.Contains("IN-USB") ||
                    upperPnp.Contains("IN-USB") ||
                    isKnownVecPedal;

                if (!looksLikeController)
                {
                    continue;
                }

                var score = 0;
                if (looksLikeController)
                {
                    score += 120;
                }

                if (isKnownVecPedal)
                {
                    score += 200;
                }

                if (upperClass is "HIDCLASS" or "KEYBOARD" or "USB")
                {
                    score += 45;
                }

                if (upperPnp.Contains("HID\\"))
                {
                    score += 25;
                }

                if (score == 0)
                {
                    continue;
                }

                if (!results.ContainsKey(pnpDeviceId) || score > results[pnpDeviceId].Score)
                {
                    var resolvedName = string.IsNullOrWhiteSpace(name) ? "Input Controller" : name;
                    if (isKnownVecPedal)
                    {
                        resolvedName = "VEC INFINITY IN-USB-1/IN-USB-2";
                    }

                    results[pnpDeviceId] = new FootPedalHardwareDevice
                    {
                        Name = resolvedName,
                        Manufacturer = manufacturer,
                        PnpClass = pnpClass,
                        PnpDeviceId = pnpDeviceId,
                        IsUsb = true,
                        Score = score,
                    };
                }
            }
        }
        catch (Exception ex)
        {
            Debug.WriteLine($"Controller detection warning: {ex.Message}");
        }

        return results.Values
            .OrderByDescending(x => x.Score)
            .ThenBy(x => x.Name)
            .ToList();
    }

    private static bool IsExternalUsbDeviceId(string upperPnp)
    {
        if (string.IsNullOrWhiteSpace(upperPnp))
        {
            return false;
        }

        if (!upperPnp.StartsWith("USB\\", StringComparison.Ordinal) ||
            !upperPnp.Contains("VID_") ||
            !upperPnp.Contains("PID_"))
        {
            return false;
        }

        if (upperPnp.StartsWith("ROOT\\", StringComparison.Ordinal) ||
            upperPnp.Contains("BTH") ||
            upperPnp.Contains("VIRTUAL"))
        {
            return false;
        }

        return true;
    }

    private static string GetControllerInterfaceLabel(FootPedalHardwareDevice controller)
    {
        var pnp = controller.PnpDeviceId.ToUpperInvariant();
        var pnpClass = controller.PnpClass.ToUpperInvariant();
        if (pnp.Contains("USB") || pnpClass.Contains("USB") || pnpClass.Contains("HID"))
        {
            return "USB";
        }

        if (pnpClass.Contains("BLUETOOTH") || pnp.Contains("BTH"))
        {
            return "Bluetooth";
        }

        return string.IsNullOrWhiteSpace(controller.PnpClass) ? "Unknown" : controller.PnpClass;
    }

    private static bool TryExtractUsbRevision(string pnpDeviceId, out string revision)
    {
        revision = string.Empty;
        if (string.IsNullOrWhiteSpace(pnpDeviceId))
        {
            return false;
        }

        var upper = pnpDeviceId.ToUpperInvariant();
        var revIndex = upper.IndexOf("REV_", StringComparison.Ordinal);
        if (revIndex < 0 || revIndex + 8 > upper.Length)
        {
            return false;
        }

        revision = upper.Substring(revIndex + 4, 4);
        return true;
    }

    private static int? GetKnownControllerButtonCount(FootPedalHardwareDevice controller, int mappedButtons)
    {
        var upper = controller.PnpDeviceId.ToUpperInvariant();
        if (upper.Contains("VID_05F3") && upper.Contains("PID_00FF"))
        {
            return 3;
        }

        if (mappedButtons > 0)
        {
            return mappedButtons;
        }

        return null;
    }

    private static string GetFootPedalActionLabel(FootPedalAction action)
    {
        return action switch
        {
            FootPedalAction.ToggleRecord => "Toggle Start/Pause",
            FootPedalAction.SaveDraft => "Save Draft",
            FootPedalAction.CompleteSession => "Complete Session",
            FootPedalAction.NewSession => "Start New Session",
            _ => "No Action",
        };
    }

    private static bool IsIgnorableCaptureKey(Key key)
    {
        return key is Key.LeftShift or Key.RightShift or Key.LeftCtrl or Key.RightCtrl or Key.LeftAlt or Key.RightAlt
            or Key.LWin or Key.RWin or Key.Tab or Key.CapsLock or Key.None;
    }

    private static void ApplyKnownFootPedalProfileDefaults(FootPedalSettings settings, string? pnpDeviceId)
    {
        if (settings is null || string.IsNullOrWhiteSpace(pnpDeviceId))
        {
            return;
        }

        var upper = pnpDeviceId.ToUpperInvariant();
        if (!upper.Contains("VID_05F3") || !upper.Contains("PID_00FF"))
        {
            return;
        }

        if (string.IsNullOrWhiteSpace(settings.LeftButtonKey))
        {
            settings.LeftButtonKey = "F7";
        }

        if (string.IsNullOrWhiteSpace(settings.MiddleButtonKey))
        {
            settings.MiddleButtonKey = "VolumeDown";
        }

        if (string.IsNullOrWhiteSpace(settings.RightButtonKey))
        {
            settings.RightButtonKey = "F9";
        }
    }

    private static bool TryAutoAssignFootPedalKey(FootPedalSettings settings, string keyName, out FootPedalButton assignedButton)
    {
        assignedButton = FootPedalButton.None;

        if (settings is null || string.IsNullOrWhiteSpace(keyName))
        {
            return false;
        }

        if (string.Equals(settings.LeftButtonKey, keyName, StringComparison.OrdinalIgnoreCase))
        {
            assignedButton = FootPedalButton.Left;
            return true;
        }

        if (string.Equals(settings.MiddleButtonKey, keyName, StringComparison.OrdinalIgnoreCase))
        {
            assignedButton = FootPedalButton.Middle;
            return true;
        }

        if (string.Equals(settings.RightButtonKey, keyName, StringComparison.OrdinalIgnoreCase))
        {
            assignedButton = FootPedalButton.Right;
            return true;
        }

        if (string.IsNullOrWhiteSpace(settings.LeftButtonKey))
        {
            settings.LeftButtonKey = keyName;
            assignedButton = FootPedalButton.Left;
            return true;
        }

        if (string.IsNullOrWhiteSpace(settings.MiddleButtonKey))
        {
            settings.MiddleButtonKey = keyName;
            assignedButton = FootPedalButton.Middle;
            return true;
        }

        if (string.IsNullOrWhiteSpace(settings.RightButtonKey))
        {
            settings.RightButtonKey = keyName;
            assignedButton = FootPedalButton.Right;
            return true;
        }

        return false;
    }

    private static void LogFootPedalDiagnostics(string message)
    {
        try
        {
            var root = Path.Combine(Path.GetTempPath(), "PenguinScribe", "logs");
            Directory.CreateDirectory(root);
            var path = Path.Combine(root, "footpedal-debug.log");
            File.AppendAllLines(path, new[] { $"{DateTime.UtcNow:O} | {message}" });
        }
        catch
        {
            // Never fail app flow due to logging.
        }
    }

    private void TryReloadMicrophones()
    {
        try
        {
            ReloadMicrophones();
        }
        catch (Exception ex)
        {
            MicrophoneComboBox.ItemsSource = new List<MicrophoneDevice>();
            MicrophoneComboBox.SelectedItem = null;
            _selectedMicrophoneDeviceId = null;
            SetStatus("Microphone service is unavailable on this system right now. You can still use sessions and retry microphone refresh later.");
            Debug.WriteLine($"Microphone initialization warning: {ex.Message}");
        }
    }

    private void MicrophoneComboBox_OnSelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (MicrophoneComboBox.SelectedItem is MicrophoneDevice mic)
        {
            _selectedMicrophoneDeviceId = mic.DeviceId;
            SavePreferredMicrophone(_selectedMicrophoneDeviceId);
            SetStatus($"Microphone selected: {mic.Label}");
        }
    }

    private async void PauseButton_OnClick(object sender, RoutedEventArgs e)
    {
        var paused = await PauseRecordingAsync();
        if (paused)
        {
            SetStatus("Recording paused.");
        }
    }

    private async Task<bool> PauseRecordingAsync()
    {
        if (!_isRecording)
        {
            SetStatus("Recording is not running.");
            return false;
        }

        try
        {
            var stopTcs = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            _recordingStopTcs = stopTcs;
            _waveIn?.StopRecording();
            _recordingStopwatch.Stop();

            var completed = await Task.WhenAny(stopTcs.Task, Task.Delay(TimeSpan.FromSeconds(4)));
            if (completed != stopTcs.Task)
            {
                SetError("Recorder stop timed out. Please try pause again.");
                return false;
            }

            await stopTcs.Task;
            if (!string.IsNullOrWhiteSpace(_activeSegmentPath) && File.Exists(_activeSegmentPath))
            {
                _recordingSegmentPaths.Add(_activeSegmentPath);
            }

            _activeSegmentPath = null;
            _isRecording = false;
            UpdateRecordingButtons();
            return true;
        }
        catch (Exception ex)
        {
            SetError($"Unable to pause recording: {ex.Message}");
            return false;
        }
        finally
        {
            _recordingStopTcs = null;
        }
    }

    private async void SaveDraftButton_OnClick(object sender, RoutedEventArgs e)
    {
        try
        {
            await SaveDraftAsync();
        }
        catch (Exception ex)
        {
            SetError(ex.Message);
        }
    }

    private async void CompleteButton_OnClick(object sender, RoutedEventArgs e)
    {
        try
        {
            await CompleteSessionAsync();
        }
        catch (Exception ex)
        {
            SetError(ex.Message);
        }
    }

    private async void ExitSessionButton_OnClick(object sender, RoutedEventArgs e)
    {
        try
        {
            await ExitCurrentSessionAsync();
        }
        catch (Exception ex)
        {
            SetError($"Could not exit session: {ex.Message}");
        }
    }

    private async void DeleteSessionButton_OnClick(object sender, RoutedEventArgs e)
    {
        try
        {
            await DeleteSelectedSessionAsync();
        }
        catch (Exception ex)
        {
            SetError($"Could not delete session: {ex.Message}");
        }
    }

    private async Task ExitCurrentSessionAsync()
    {
        ClearError();
        if (_selectedSession is null)
        {
            SetError("Select a session first.");
            return;
        }

        if (HasUnsavedAudioChanges())
        {
            var confirmExit = MessageBox.Show(
                "You have unsaved audio in this session. Exit without saving?",
                "Unsaved Audio",
                MessageBoxButton.YesNo,
                MessageBoxImage.Warning);

            if (confirmExit != MessageBoxResult.Yes)
            {
                return;
            }
        }

        var inProgressSegmentPath = _activeSegmentPath;
        if (_isRecording)
        {
            StopRecordingInternal();
        }

        TryDeleteFileIfExists(inProgressSegmentPath);
        DiscardCurrentUnsavedAudio();
        await ReleaseCurrentSessionLockAsync();
        ClearCurrentSessionSelection();
        SetStatus("Session exited.");
    }

    private async Task DeleteSelectedSessionAsync()
    {
        ClearError();
        if (_selectedSession is null)
        {
            SetError("Select a session first.");
            return;
        }

        var sessionToDelete = _selectedSession;
        var isLocalOnly = IsLocalOnlySession(sessionToDelete);
        if (!isLocalOnly && (_isOfflineModeActive || !NetworkInterface.GetIsNetworkAvailable()))
        {
            SetError("Cannot delete a cloud session while offline. Connect to the internet and try again.");
            return;
        }

        var warningMessage = HasUnsavedAudioChanges()
            ? $"Delete '{GetSessionDisplayName(sessionToDelete)}'? Unsaved audio will be lost."
            : $"Are you sure you want to delete '{GetSessionDisplayName(sessionToDelete)}'? This cannot be undone.";

        var confirmDelete = MessageBox.Show(
            warningMessage,
            "Delete Session",
            MessageBoxButton.YesNo,
            MessageBoxImage.Warning);

        if (confirmDelete != MessageBoxResult.Yes)
        {
            return;
        }

        if (_isRecording)
        {
            var paused = await PauseRecordingAsync();
            if (!paused)
            {
                return;
            }
        }

        DeleteSessionButton.IsEnabled = false;
        try
        {
            if (!isLocalOnly)
            {
                var deleted = await CallWithAuthRetryAsync(
                    token => _apiClient.DeleteSessionAsync(token, sessionToDelete.Id),
                    x => x.IsSuccess,
                    x => x.Error);
                if (!deleted.IsSuccess)
                {
                    SetError(deleted.Error);
                    return;
                }
            }

            await ReleaseCurrentSessionLockAsync();
            DiscardCurrentUnsavedAudio();
            RemoveSessionLocalState(sessionToDelete.Id);
            ClearCurrentSessionSelection();

            if (!isLocalOnly)
            {
                await LoadSessionsAsync(selectNewest: false, silent: true);
            }

            SetStatus("Session deleted.");
        }
        finally
        {
            UpdateRecordingButtons();
        }
    }

    private async Task SaveDraftAsync()
    {
        ClearError();
        if (_selectedSession is null)
        {
            SetError("Select a session first.");
            return;
        }

        if (_isRecording)
        {
            var paused = await PauseRecordingAsync();
            if (!paused)
            {
                return;
            }
        }

        var renameOk = await EnsureSessionNameSavedAsync();
        if (!renameOk)
        {
            return;
        }

        var wavPath = await EnsureSessionAudioAvailableAsync();
        if (string.IsNullOrWhiteSpace(wavPath))
        {
            SetError("No recorded audio available. Record audio first.");
            return;
        }

        var durationSeconds = Math.Max(1, GetEffectiveDurationSeconds());
        try
        {
            durationSeconds = Math.Max(1, GetDurationFromWav(wavPath));
        }
        catch
        {
            // Keep local-save pipeline alive even if WAV metadata parsing fails.
        }

        var offlinePreferred = _isOfflineModeActive || !NetworkInterface.GetIsNetworkAvailable();
        var targetSessionId = _selectedSession.Id;
        var cachedDraftPath = Path.Combine(_workingDirectory, $"draft-{_selectedSession.Id}.wav");
        var hadLocalBaseline =
            (!string.IsNullOrWhiteSpace(_activeMergedWavPath) && File.Exists(_activeMergedWavPath)) ||
            File.Exists(cachedDraftPath);
        var hasRemoteDraft = !string.IsNullOrWhiteSpace(_selectedSession.DraftDownloadUrl);
        try
        {
            File.Copy(wavPath, cachedDraftPath, overwrite: true);
            _activeMergedWavPath = cachedDraftPath;
            wavPath = cachedDraftPath;

            // Delete individual segment files that were merged into the draft.
            // This prevents them from being re-merged on the next save.
            CleanupMergedSegments();
        }
        catch
        {
            // If we cannot copy to canonical path, keep using the merged temp file.
        }

        if (offlinePreferred)
        {
            QueuePendingSync(new PendingSyncOperation
            {
                Type = PendingSyncType.SaveDraft,
            SessionId = targetSessionId,
                SessionName = GetSessionDisplayName(_selectedSession),
                WavPath = wavPath,
                DurationSeconds = durationSeconds,
                ExistingDraftDownloadUrl = _selectedSession.DraftDownloadUrl,
            MergeWithServerDraft = hasRemoteDraft && !hadLocalBaseline,
            });

            _selectedSession.Duration = durationSeconds;
            _selectedSession.UpdatedAt = DateTime.UtcNow.ToString("O");
            UpsertCachedSession(_selectedSession);
            SaveOfflineSessions();
            _draftSavedClean = true;
            UpdateRecordingStatusColor();
            SetStatus("Draft saved locally and queued for sync.");
            return;
        }

        // If offline, queue for sync. If online, start a background upload task
        // (fire-and-forget) so Save Draft feels instant but the server still
        // receives the draft while keeping the UI responsive.
        _selectedSession.Duration = durationSeconds;
        _selectedSession.UpdatedAt = DateTime.UtcNow.ToString("O");
        UpsertCachedSession(_selectedSession);
        SaveOfflineSessions();
        _draftSavedClean = true;
        UpdateRecordingStatusColor();

        if (offlinePreferred)
        {
            QueuePendingSync(new PendingSyncOperation
            {
                Type = PendingSyncType.SaveDraft,
                SessionId = targetSessionId,
                SessionName = GetSessionDisplayName(_selectedSession),
                WavPath = wavPath,
                DurationSeconds = durationSeconds,
                ExistingDraftDownloadUrl = _selectedSession.DraftDownloadUrl,
                MergeWithServerDraft = hasRemoteDraft && !hadLocalBaseline,
            });

            SetStatus("Draft saved locally and queued for sync.");
            return;
        }

        // Online: start background upload and do not block UI. If upload fails,
        // queue the operation so it will retry later.
        SetStatus("Draft saved locally; uploading in background...");
        _ = Task.Run(async () =>
        {
            try
            {
                var op = new PendingSyncOperation
                {
                    Type = PendingSyncType.SaveDraft,
                    SessionId = targetSessionId,
                    SessionName = GetSessionDisplayName(_selectedSession),
                    WavPath = wavPath,
                    DurationSeconds = durationSeconds,
                    ExistingDraftDownloadUrl = _selectedSession.DraftDownloadUrl,
                    MergeWithServerDraft = hasRemoteDraft && !hadLocalBaseline,
                };

                var remoteSessionId = await EnsureRemoteSessionForSyncAsync(op);
                if (string.IsNullOrWhiteSpace(remoteSessionId))
                {
                    // Could not create remote session now — queue for later sync.
                    QueuePendingSync(op);
                    AddSyncDiagnostic("Background upload deferred: could not create remote session.", op);
                    return;
                }

                // Attempt the upload with auth retry helper.
                var save = await CallWithAuthRetryAsync(
                    token => _apiClient.SaveSessionDraftAudioFastAsync(token, remoteSessionId, op.WavPath ?? string.Empty, Math.Max(op.DurationSeconds, 1)),
                    x => x.IsSuccess,
                    x => x.Error);

                if (!save.IsSuccess)
                {
                    // Upload failed — queue for retry.
                    op.SessionId = remoteSessionId;
                    QueuePendingSync(op);
                    AddSyncDiagnostic($"Background upload failed: {CleanSyncError(save.Error)}", op);
                    return;
                }

                // Success — refresh sessions list to show server-side draft.
                AddSyncDiagnostic("Background draft upload succeeded.", op);
                await Dispatcher.InvokeAsync(async () =>
                {
                    try { await LoadSessionsAsync(selectNewest: false, silent: true); } catch { }
                });
            }
            catch (Exception ex)
            {
                // Unexpected error — queue and record diagnostic.
                QueuePendingSync(new PendingSyncOperation
                {
                    Type = PendingSyncType.SaveDraft,
                    SessionId = targetSessionId,
                    SessionName = GetSessionDisplayName(_selectedSession),
                    WavPath = wavPath,
                    DurationSeconds = durationSeconds,
                    ExistingDraftDownloadUrl = _selectedSession.DraftDownloadUrl,
                    MergeWithServerDraft = hasRemoteDraft && !hadLocalBaseline,
                    LastError = ex.Message,
                });
                AddSyncDiagnostic($"Background upload exception: {ex.Message}");
            }
        });

        return;
    }

    private async Task CompleteSessionAsync()
    {
        ClearError();
        if (_selectedSession is null)
        {
            SetError("Select a session first.");
            return;
        }

        if (_isRecording)
        {
            var paused = await PauseRecordingAsync();
            if (!paused)
            {
                return;
            }
        }

        var renameOk = await EnsureSessionNameSavedAsync();
        if (!renameOk)
        {
            return;
        }

        var wavPath = await EnsureSessionAudioAvailableAsync();
        if (string.IsNullOrWhiteSpace(wavPath))
        {
            SetError("No recorded audio available. Record audio first.");
            return;
        }

        var durationSeconds = Math.Max(1, GetDurationFromWav(wavPath));
        var offlinePreferred = _isOfflineModeActive || !NetworkInterface.GetIsNetworkAvailable();
        if (offlinePreferred)
        {
            await SaveDraftAsync();
            SetStatus("Completion requires internet. Draft saved locally and queued for sync.");
            return;
        }

        var targetSessionId = _selectedSession.Id;
        var cachedDraftPath = Path.Combine(_workingDirectory, $"draft-{_selectedSession.Id}.wav");
        var hadLocalBaseline =
            (!string.IsNullOrWhiteSpace(_activeMergedWavPath) && File.Exists(_activeMergedWavPath)) ||
            File.Exists(cachedDraftPath);
        var hasRemoteDraft = !string.IsNullOrWhiteSpace(_selectedSession.DraftDownloadUrl);

        if (IsLocalOnlySession(_selectedSession))
        {
            var sessionMap = new PendingSyncOperation
            {
                Type = PendingSyncType.CreateSession,
                SessionId = _selectedSession.Id,
                SessionName = GetSessionDisplayName(_selectedSession),
            };
            var remoteSessionId = await EnsureRemoteSessionForSyncAsync(sessionMap);
            if (string.IsNullOrWhiteSpace(remoteSessionId))
            {
                QueuePendingSync(new PendingSyncOperation
                {
                    Type = PendingSyncType.SaveDraft,
                    SessionId = _selectedSession.Id,
                    SessionName = GetSessionDisplayName(_selectedSession),
                    WavPath = wavPath,
                    DurationSeconds = durationSeconds,
                    ExistingDraftDownloadUrl = _selectedSession.DraftDownloadUrl,
                    MergeWithServerDraft = hasRemoteDraft && !hadLocalBaseline,
                });

                SetError("Could not reach server to create the session. Draft queued locally.");
                SetStatus("Draft queued locally. Complete once online.");
                return;
            }

            targetSessionId = remoteSessionId;
        }

        SetStatus("Publishing recording...");
        var publish = await CallWithAuthRetryAsync(
            token => _apiClient.PublishRecordingAsync(token, wavPath, GetSessionDisplayName(_selectedSession), durationSeconds),
            x => x.IsSuccess,
            x => x.Error);
        if (!publish.IsSuccess)
        {
            QueuePendingSync(new PendingSyncOperation
            {
                Type = PendingSyncType.SaveDraft,
                SessionId = targetSessionId,
                SessionName = GetSessionDisplayName(_selectedSession),
                WavPath = wavPath,
                DurationSeconds = durationSeconds,
                ExistingDraftDownloadUrl = _selectedSession.DraftDownloadUrl,
                MergeWithServerDraft = hasRemoteDraft && !hadLocalBaseline,
            });

            _selectedSession.UpdatedAt = DateTime.UtcNow.ToString("O");
            UpsertCachedSession(_selectedSession);
            SaveOfflineSessions();

            SetError($"{publish.Error} Session was saved as draft locally.");
            SetStatus("Complete is online-only. Draft queued; complete again when internet is available.");
            return;
        }

        var complete = await CallWithAuthRetryAsync(
            token => _apiClient.CompleteSessionAsync(token, targetSessionId, publish.RecordingId),
            x => x.IsSuccess,
            x => x.Error);
        if (!complete.IsSuccess)
        {
            QueuePendingSync(new PendingSyncOperation
            {
                Type = PendingSyncType.SaveDraft,
                SessionId = targetSessionId,
                SessionName = GetSessionDisplayName(_selectedSession),
                WavPath = wavPath,
                DurationSeconds = durationSeconds,
                ExistingDraftDownloadUrl = _selectedSession.DraftDownloadUrl,
                MergeWithServerDraft = hasRemoteDraft && !hadLocalBaseline,
            });

            SetError($"{complete.Error} Session kept as draft.");
            SetStatus("Complete step failed. Draft queued to prevent data loss.");
            return;
        }

        await LoadSessionsAsync();
        SetStatus("Session completed and published to recordings.");
    }

    private async Task<bool> EnsureSessionNameSavedAsync()
    {
        if (_selectedSession is null)
        {
            return false;
        }

        var name = SessionNameBox.Text.Trim();
        if (string.IsNullOrWhiteSpace(name))
        {
            name = GetSessionDisplayName(_selectedSession);
            SessionNameBox.Text = name;
        }

        if (string.Equals(name, _selectedSession.Name, StringComparison.Ordinal))
        {
            return true;
        }

        if (IsLocalOnlySession(_selectedSession))
        {
            _selectedSession.Name = name;
            _selectedSession.UpdatedAt = DateTime.UtcNow.ToString("O");
            foreach (var op in _pendingSyncOperations.Where(x => string.Equals(x.SessionId, _selectedSession.Id, StringComparison.Ordinal)))
            {
                op.SessionName = name;
            }
            SavePendingSyncOperations();
            SaveOfflineSessions();
            CurrentSessionText.Text = _selectedSession.Name;
            SessionsListBox.Items.Refresh();
            return true;
        }

        SetStatus("Saving session name...");
        (bool IsSuccess, RecordingSession? Data, string Error) rename;
        try
        {
            rename = await CallWithAuthRetryAsync(
                token => _apiClient.RenameSessionAsync(token, _selectedSession.Id, name),
                x => x.IsSuccess,
                x => x.Error);
        }
        catch (Exception ex)
        {
            rename = (false, null, ex.Message);
        }

        if (!rename.IsSuccess || rename.Data is null)
        {
            // Keep the desired name locally and sync the rename later.
            _selectedSession.Name = name;
            _selectedSession.UpdatedAt = DateTime.UtcNow.ToString("O");
            CurrentSessionText.Text = _selectedSession.Name;
            SessionsListBox.Items.Refresh();

            QueuePendingSync(new PendingSyncOperation
            {
                Type = PendingSyncType.RenameSession,
                SessionId = _selectedSession.Id,
                SessionName = name,
            });

            foreach (var op in _pendingSyncOperations.Where(x => string.Equals(x.SessionId, _selectedSession.Id, StringComparison.Ordinal)))
            {
                op.SessionName = name;
            }

            SavePendingSyncOperations();
            UpsertCachedSession(_selectedSession);
            SaveOfflineSessions();
            SetStatus("Session name saved locally and queued for sync.");
            return true;
        }

        _selectedSession.Name = rename.Data.Name;
        CurrentSessionText.Text = _selectedSession.Name;
        _pendingSyncOperations.RemoveAll(x =>
            x.Type == PendingSyncType.RenameSession &&
            string.Equals(x.SessionId, _selectedSession.Id, StringComparison.Ordinal));
        SavePendingSyncOperations();
        SessionsListBox.Items.Refresh();
        return true;
    }

    private async Task<string?> EnsureSessionAudioAvailableAsync()
    {
        if (_selectedSession is null)
        {
            return null;
        }

        // Collect ALL segment files for this session from the working directory.
        // This is a safety net: even if the in-memory list lost entries (e.g. due to
        // session reload), we still find every segment on disk.
        var knownSegments = new HashSet<string>(_recordingSegmentPaths, StringComparer.OrdinalIgnoreCase);
        try
        {
            var pattern = $"segment-{_selectedSession.Id}-*.wav";
            foreach (var file in Directory.EnumerateFiles(_workingDirectory, pattern))
            {
                if (!knownSegments.Contains(file))
                {
                    _recordingSegmentPaths.Add(file);
                    knownSegments.Add(file);
                }
            }
        }
        catch
        {
            // Best effort — fall back to whatever is in the in-memory list.
        }

        if (_recordingSegmentPaths.Count > 0)
        {
            var mergeInputs = new List<string>();

            // Use the local draft file as the authoritative baseline (it contains
            // all previously-merged audio).  Fall back to _activeMergedWavPath or
            // a server download if the cached draft is not available.
            var cachedDraftPath = Path.Combine(_workingDirectory, $"draft-{_selectedSession.Id}.wav");
            if (File.Exists(cachedDraftPath))
            {
                mergeInputs.Add(cachedDraftPath);
            }
            else if (!string.IsNullOrWhiteSpace(_activeMergedWavPath) && File.Exists(_activeMergedWavPath))
            {
                mergeInputs.Add(_activeMergedWavPath);
            }
            else if (!string.IsNullOrWhiteSpace(_selectedSession.DraftDownloadUrl) && !_isOfflineModeActive)
            {
                var localDraftPath = Path.Combine(_workingDirectory, $"draft-{_selectedSession.Id}.wav");
                var download = await _apiClient.DownloadToFileAsync(_selectedSession.DraftDownloadUrl!, localDraftPath);
                if (download.IsSuccess && File.Exists(localDraftPath))
                {
                    mergeInputs.Add(localDraftPath);
                }
            }

            // Sort segments chronologically so audio plays in recording order.
            var segments = _recordingSegmentPaths
                .Where(File.Exists)
                .OrderBy(p => p, StringComparer.OrdinalIgnoreCase)
                .ToList();
            mergeInputs.AddRange(segments);

            _activeMergedWavPath = MergeSegments(_selectedSession.Id, mergeInputs);

            // Remember which segments were merged so we can clean them up after save.
            _lastMergedSegmentPaths = segments.ToList();
            _recordingSegmentPaths.Clear();
            return _activeMergedWavPath;
        }

        if (!string.IsNullOrWhiteSpace(_activeMergedWavPath) && File.Exists(_activeMergedWavPath))
        {
            return _activeMergedWavPath;
        }

        var cachedDraft = Path.Combine(_workingDirectory, $"draft-{_selectedSession.Id}.wav");
        if (File.Exists(cachedDraft))
        {
            _activeMergedWavPath = cachedDraft;
            return cachedDraft;
        }

        if (!string.IsNullOrWhiteSpace(_selectedSession.DraftDownloadUrl))
        {
            var localDraftPath = Path.Combine(_workingDirectory, $"draft-{_selectedSession.Id}.wav");
            var download = await _apiClient.DownloadToFileAsync(_selectedSession.DraftDownloadUrl!, localDraftPath);
            if (download.IsSuccess && File.Exists(localDraftPath))
            {
                _activeMergedWavPath = localDraftPath;
                return localDraftPath;
            }
        }

        return null;
    }

    private string MergeSegments(string sessionId, List<string> segmentPaths)
    {
        var existing = segmentPaths.Where(File.Exists).ToList();
        if (existing.Count == 0)
        {
            throw new InvalidOperationException("No recorded segments found.");
        }

        var outputPath = Path.Combine(_workingDirectory, $"merged-{sessionId}-{DateTime.UtcNow:yyyyMMddHHmmssfff}.wav");

        // Normalize all segments to one speech-focused target format so web and desktop segments can be merged safely.
        var targetFormat = new WaveFormat(16000, 16, 1);
        using var writer = new WaveFileWriter(outputPath, targetFormat);
        foreach (var segmentPath in existing)
        {
            AppendSegmentToWriter(segmentPath, writer);
        }

        return outputPath;
    }

    private void CleanupMergedSegments()
    {
        // Delete segment files that have been merged into the draft.
        // Also delete old merged-* temp files that are no longer needed.
        foreach (var segPath in _lastMergedSegmentPaths)
        {
            try
            {
                if (File.Exists(segPath))
                {
                    File.Delete(segPath);
                }
            }
            catch
            {
                // Best effort — file may be locked.
            }
        }

        _lastMergedSegmentPaths.Clear();

        // Clean up old merged temp files (not the current draft).
        if (_selectedSession is not null)
        {
            try
            {
                var draftName = $"draft-{_selectedSession.Id}.wav";
                foreach (var mergedFile in Directory.EnumerateFiles(_workingDirectory, $"merged-{_selectedSession.Id}-*.wav"))
                {
                    if (!string.Equals(Path.GetFileName(mergedFile), draftName, StringComparison.OrdinalIgnoreCase))
                    {
                        try { File.Delete(mergedFile); } catch { }
                    }
                }
            }
            catch
            {
                // Best effort cleanup.
            }
        }
    }

    private static void AppendSegmentToWriter(string segmentPath, WaveFileWriter writer)
    {
        using var reader = new WaveFileReader(segmentPath);

        if (AreWaveFormatsCompatible(reader.WaveFormat, writer.WaveFormat))
        {
            CopyWaveProviderToWriter(reader, writer);
            return;
        }

        using var resampler = new MediaFoundationResampler(reader, writer.WaveFormat)
        {
            ResamplerQuality = 60,
        };
        CopyWaveProviderToWriter(resampler, writer);
    }

    private static void CopyReaderToWriter(WaveFileReader reader, WaveFileWriter writer)
    {
        var buffer = new byte[8192];
        int bytesRead;
        while ((bytesRead = reader.Read(buffer, 0, buffer.Length)) > 0)
        {
            writer.Write(buffer, 0, bytesRead);
        }
    }

    private static void CopyWaveProviderToWriter(IWaveProvider provider, WaveFileWriter writer)
    {
        var buffer = new byte[8192];
        int bytesRead;
        while ((bytesRead = provider.Read(buffer, 0, buffer.Length)) > 0)
        {
            writer.Write(buffer, 0, bytesRead);
        }
    }

    private static bool AreWaveFormatsCompatible(WaveFormat a, WaveFormat b)
    {
        return a.Encoding == b.Encoding &&
               a.SampleRate == b.SampleRate &&
               a.BitsPerSample == b.BitsPerSample &&
               a.Channels == b.Channels;
    }

    private static int GetDurationFromWav(string wavPath)
    {
        using var reader = new WaveFileReader(wavPath);
        return (int)Math.Round(reader.TotalTime.TotalSeconds);
    }

    private static DateTime ParseSessionTimestamp(string? updatedAt, string? createdAt)
    {
        if (DateTime.TryParse(updatedAt, out var updated))
        {
            return updated;
        }

        if (DateTime.TryParse(createdAt, out var created))
        {
            return created;
        }

        return DateTime.MinValue;
    }

    private static string GetSessionDisplayName(RecordingSession session)
    {
        if (!string.IsNullOrWhiteSpace(session.Name))
        {
            return session.Name;
        }

        return "Untitled Session";
    }

    private bool HasUnsavedAudioChanges()
    {
        if (_isRecording)
        {
            return true;
        }

        if (!string.IsNullOrWhiteSpace(_activeSegmentPath))
        {
            return true;
        }

        return _recordingSegmentPaths.Count > 0;
    }

    private void DiscardCurrentUnsavedAudio()
    {
        var segmentPaths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (!string.IsNullOrWhiteSpace(_activeSegmentPath))
        {
            segmentPaths.Add(_activeSegmentPath);
        }

        foreach (var segmentPath in _recordingSegmentPaths)
        {
            if (!string.IsNullOrWhiteSpace(segmentPath))
            {
                segmentPaths.Add(segmentPath);
            }
        }

        foreach (var segmentPath in segmentPaths)
        {
            TryDeleteFileIfExists(segmentPath);
        }

        _activeSegmentPath = null;
        _recordingSegmentPaths.Clear();
        _lastMergedSegmentPaths.Clear();
        _recordingStopwatch = new Stopwatch();
        _draftSavedClean = true;
        RefreshDurationText();
        UpdateRecordingStatusColor();
    }

    private void ClearCurrentSessionSelection()
    {
        _selectedSession = null;
        _lockedSessionId = null;

        _isApplyingSelectionFromCode = true;
        SessionsListBox.SelectedItem = null;
        _isApplyingSelectionFromCode = false;

        CurrentSessionText.Text = "None";
        SessionNameBox.Text = string.Empty;
        _baseDurationSeconds = 0;
        _activeMergedWavPath = null;
        _recordingSegmentPaths.Clear();
        _lastMergedSegmentPaths.Clear();
        _recordingStopwatch = new Stopwatch();
        _draftSavedClean = false;
        RefreshDurationText();
        UpdateRecordingButtons();
    }

    private void RemoveSessionLocalState(string sessionId)
    {
        for (var i = _sessions.Count - 1; i >= 0; i--)
        {
            if (string.Equals(_sessions[i].Id, sessionId, StringComparison.Ordinal))
            {
                _sessions.RemoveAt(i);
            }
        }

        _localOfflineSessions.RemoveAll(x => string.Equals(x.Id, sessionId, StringComparison.Ordinal));
        _pendingSyncOperations.RemoveAll(x => string.Equals(x.SessionId, sessionId, StringComparison.Ordinal));
        SaveOfflineSessions();
        SavePendingSyncOperations();
        DeleteSessionAudioFiles(sessionId);
        UpdateSyncButtonState();
    }

    private void DeleteSessionAudioFiles(string sessionId)
    {
        TryDeleteFileIfExists(Path.Combine(_workingDirectory, $"draft-{sessionId}.wav"));
        try
        {
            foreach (var segmentPath in Directory.EnumerateFiles(_workingDirectory, $"segment-{sessionId}-*.wav"))
            {
                TryDeleteFileIfExists(segmentPath);
            }
        }
        catch
        {
            // Best-effort cleanup only.
        }
    }

    private static void TryDeleteFileIfExists(string? path)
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
            // Best-effort cleanup only.
        }
    }

    private int GetEffectiveDurationSeconds()
    {
        return _baseDurationSeconds + (int)Math.Round(_recordingStopwatch.Elapsed.TotalSeconds);
    }

    private static bool IsLocalSessionId(string? sessionId)
    {
        return !string.IsNullOrWhiteSpace(sessionId)
            && sessionId.StartsWith("local-", StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsLocalOnlySession(RecordingSession session)
    {
        return IsLocalSessionId(session.Id) || session.LocalOnly;
    }

    private static bool IsAuthorizationFailure(string? error)
    {
        if (string.IsNullOrWhiteSpace(error))
        {
            return false;
        }

        return error.Contains("unauthorized", StringComparison.OrdinalIgnoreCase)
            || error.Contains("status 401", StringComparison.OrdinalIgnoreCase)
            || error.Contains("token expired", StringComparison.OrdinalIgnoreCase)
            || error.Contains("id token has expired", StringComparison.OrdinalIgnoreCase)
            || error.Contains("session expired", StringComparison.OrdinalIgnoreCase)
            || error.Contains("desktop session expired", StringComparison.OrdinalIgnoreCase);
    }

    private RecordingSession CreateLocalOfflineSession()
    {
        var now = DateTime.UtcNow.ToString("O");
        return new RecordingSession
        {
            Id = $"local-{Guid.NewGuid():N}",
            Name = "Untitled Session",
            Status = "draft",
            Duration = 0,
            CreatedAt = now,
            UpdatedAt = now,
            LocalOnly = true,
            LockBadgeLabel = "Available",
        };
    }

    private void LoadOfflineSessions()
    {
        try
        {
            if (!File.Exists(_offlineSessionsFilePath))
            {
                return;
            }

            var json = File.ReadAllText(_offlineSessionsFilePath);
            var parsed = JsonSerializer.Deserialize<List<RecordingSession>>(json);
            if (parsed is null)
            {
                return;
            }

            _localOfflineSessions.Clear();
            _localOfflineSessions.AddRange(parsed.Where(x => !string.IsNullOrWhiteSpace(x.Id)));
        }
        catch
        {
            // Ignore malformed local session cache; user can continue and rebuild offline sessions.
        }
    }

    private void SaveOfflineSessions()
    {
        try
        {
            var allCached = _localOfflineSessions
                .Where(x => !string.IsNullOrWhiteSpace(x.Id))
                .ToList();

            if (allCached.Count == 0)
            {
                if (File.Exists(_offlineSessionsFilePath))
                {
                    File.Delete(_offlineSessionsFilePath);
                }
                return;
            }

            var json = JsonSerializer.Serialize(allCached, new JsonSerializerOptions
            {
                WriteIndented = true,
            });
            File.WriteAllText(_offlineSessionsFilePath, json);
        }
        catch
        {
            // Ignore offline cache persistence errors.
        }
    }

    private async Task<string?> EnsureRemoteSessionForSyncAsync(PendingSyncOperation operation)
    {
        if (!IsLocalSessionId(operation.SessionId))
        {
            return operation.SessionId;
        }

        var created = await CallWithAuthRetryAsync(
            token => _apiClient.CreateSessionAsync(token),
            x => x.IsSuccess,
            x => x.Error);
        if (!created.IsSuccess || created.Data is null)
        {
            return null;
        }

        var remoteId = created.Data.Id;
        if (string.IsNullOrWhiteSpace(remoteId))
        {
            return null;
        }

        var desiredName = string.IsNullOrWhiteSpace(operation.SessionName)
            ? "Untitled Session"
            : operation.SessionName;
        await CallWithAuthRetryAsync(
            token => _apiClient.RenameSessionAsync(token, remoteId, desiredName),
            x => x.IsSuccess,
            x => x.Error);

        var localId = operation.SessionId;
        var localDraftPath = Path.Combine(_workingDirectory, $"draft-{localId}.wav");
        var remoteDraftPath = Path.Combine(_workingDirectory, $"draft-{remoteId}.wav");

        try
        {
            if (File.Exists(localDraftPath) && !File.Exists(remoteDraftPath))
            {
                File.Copy(localDraftPath, remoteDraftPath, overwrite: true);
            }
        }
        catch
        {
            // Best effort path normalization for queued draft sync.
        }

        operation.SessionId = remoteId;
        if (!string.IsNullOrWhiteSpace(operation.WavPath)
            && string.Equals(operation.WavPath, localDraftPath, StringComparison.OrdinalIgnoreCase)
            && File.Exists(remoteDraftPath))
        {
            operation.WavPath = remoteDraftPath;
        }

        foreach (var pending in _pendingSyncOperations.Where(x => string.Equals(x.SessionId, localId, StringComparison.Ordinal)))
        {
            pending.SessionId = remoteId;
            if (!string.IsNullOrWhiteSpace(pending.WavPath)
                && string.Equals(pending.WavPath, localDraftPath, StringComparison.OrdinalIgnoreCase)
                && File.Exists(remoteDraftPath))
            {
                pending.WavPath = remoteDraftPath;
            }
        }

        _localOfflineSessions.RemoveAll(x => string.Equals(x.Id, localId, StringComparison.Ordinal));
        SaveOfflineSessions();

        if (_selectedSession is not null && string.Equals(_selectedSession.Id, localId, StringComparison.Ordinal))
        {
            _selectedSession.Id = remoteId;
            _selectedSession.LocalOnly = false;
        }

        foreach (var session in _sessions.Where(x => string.Equals(x.Id, localId, StringComparison.Ordinal)).ToList())
        {
            _sessions.Remove(session);
        }

        return remoteId;
    }

    private void UpsertCachedSession(RecordingSession session)
    {
        var index = _localOfflineSessions.FindIndex(x => string.Equals(x.Id, session.Id, StringComparison.Ordinal));
        var clone = new RecordingSession
        {
            Id = session.Id,
            Name = session.Name,
            Status = session.Status,
            Duration = session.Duration,
            DraftDownloadUrl = session.DraftDownloadUrl,
            DraftMimeType = session.DraftMimeType,
            UpdatedAt = session.UpdatedAt,
            CreatedAt = session.CreatedAt,
            LocalOnly = session.LocalOnly,
        };

        if (index >= 0)
        {
            _localOfflineSessions[index] = clone;
            return;
        }

        _localOfflineSessions.Add(clone);
    }

    private void LoadPendingSyncOperations()
    {
        try
        {
            if (!File.Exists(_pendingSyncFilePath))
            {
                return;
            }

            var json = File.ReadAllText(_pendingSyncFilePath);
            var parsed = JsonSerializer.Deserialize<List<PendingSyncOperation>>(json);
            if (parsed is null)
            {
                return;
            }

            _pendingSyncOperations.Clear();
            var migratedCount = 0;
            foreach (var op in parsed)
            {
                if (!NormalizePendingOperation(op))
                {
                    continue;
                }

                if (op.WasMigrated)
                {
                    migratedCount++;
                }

                _pendingSyncOperations.Add(op);
            }

            if (migratedCount > 0)
            {
                AddSyncDiagnostic($"Migrated {migratedCount} legacy pending operation(s) for compatibility.");
                SavePendingSyncOperations();
            }

            foreach (var stalled in _pendingSyncOperations
                         .Where(x => !string.IsNullOrWhiteSpace(x.LastError))
                         .OrderByDescending(x => x.LastAttemptUtc ?? DateTime.MinValue)
                         .Take(5))
            {
                AddSyncDiagnostic($"Previous sync failure: {stalled.LastError}", stalled);
            }
        }
        catch
        {
            // Ignore malformed local queue files; user can continue and rebuild queue.
        }
    }

    private void SavePendingSyncOperations()
    {
        try
        {
            if (_pendingSyncOperations.Count == 0)
            {
                if (File.Exists(_pendingSyncFilePath))
                {
                    File.Delete(_pendingSyncFilePath);
                }

                return;
            }

            var json = JsonSerializer.Serialize(_pendingSyncOperations, new JsonSerializerOptions
            {
                WriteIndented = true,
            });
            File.WriteAllText(_pendingSyncFilePath, json);
        }
        catch
        {
            // Ignore queue persistence errors; do not block recording workflow.
        }
    }

    private void QueuePendingSync(PendingSyncOperation operation)
    {
        if (operation.Type == PendingSyncType.CreateSession)
        {
            _pendingSyncOperations.RemoveAll(x =>
                x.Type == PendingSyncType.CreateSession &&
                string.Equals(x.SessionId, operation.SessionId, StringComparison.Ordinal));
        }

        if (operation.Type == PendingSyncType.SaveDraft)
        {
            _pendingSyncOperations.RemoveAll(x =>
                x.Type == PendingSyncType.SaveDraft &&
                string.Equals(x.SessionId, operation.SessionId, StringComparison.Ordinal));
        }

        if (operation.Type == PendingSyncType.RenameSession)
        {
            _pendingSyncOperations.RemoveAll(x =>
                x.Type == PendingSyncType.RenameSession &&
                string.Equals(x.SessionId, operation.SessionId, StringComparison.Ordinal));
        }

        operation.CreatedAtUtc = DateTime.UtcNow;
        operation.LastAttemptUtc = null;
        operation.LastError = null;
        operation.AttemptCount = 0;
        _pendingSyncOperations.Add(operation);
        SavePendingSyncOperations();
        UpdateSyncButtonState();
        AddSyncDiagnostic("Queued local operation for sync.", operation);
        _ = TryStartAutoSyncIfOnlineAsync();
    }

    private bool NormalizePendingOperation(PendingSyncOperation operation)
    {
        operation.SessionId = (operation.SessionId ?? string.Empty).Trim();
        operation.SessionName = (operation.SessionName ?? string.Empty).Trim();
        operation.WavPath = string.IsNullOrWhiteSpace(operation.WavPath)
            ? null
            : operation.WavPath.Trim();
        operation.ExistingRecordingId = string.IsNullOrWhiteSpace(operation.ExistingRecordingId)
            ? null
            : operation.ExistingRecordingId.Trim();
        operation.ExistingDraftDownloadUrl = string.IsNullOrWhiteSpace(operation.ExistingDraftDownloadUrl)
            ? null
            : operation.ExistingDraftDownloadUrl.Trim();
        operation.DurationSeconds = Math.Max(operation.DurationSeconds, 1);

        if (string.IsNullOrWhiteSpace(operation.SessionId))
        {
            return false;
        }

        if (Enum.IsDefined(typeof(PendingSyncType), operation.Type))
        {
            return true;
        }

        if (!string.IsNullOrWhiteSpace(operation.ExistingRecordingId))
        {
            operation.Type = PendingSyncType.FinalizeCompletion;
            operation.WasMigrated = true;
            return true;
        }

        if (!string.IsNullOrWhiteSpace(operation.WavPath))
        {
            operation.Type = PendingSyncType.SaveDraft;
            operation.WasMigrated = true;
            return true;
        }

        operation.Type = IsLocalSessionId(operation.SessionId)
            ? PendingSyncType.CreateSession
            : PendingSyncType.RenameSession;
        operation.WasMigrated = true;
        return true;
    }

    private string? ResolveQueuedWavPath(PendingSyncOperation operation)
    {
        if (!string.IsNullOrWhiteSpace(operation.WavPath) && File.Exists(operation.WavPath))
        {
            return operation.WavPath;
        }

        var canonicalDraft = Path.Combine(_workingDirectory, $"draft-{operation.SessionId}.wav");
        if (File.Exists(canonicalDraft))
        {
            operation.WavPath = canonicalDraft;
            return canonicalDraft;
        }

        if (!string.IsNullOrWhiteSpace(operation.WavPath))
        {
            try
            {
                var fileName = Path.GetFileName(operation.WavPath);
                if (!string.IsNullOrWhiteSpace(fileName))
                {
                    var fallback = Path.Combine(_workingDirectory, fileName);
                    if (File.Exists(fallback))
                    {
                        operation.WavPath = fallback;
                        return fallback;
                    }
                }
            }
            catch
            {
                // Ignore invalid paths and keep pending operation queued.
            }
        }

        try
        {
            // Recovery path: if queue metadata was normalized/migrated and only one local draft exists,
            // use it so background sync can continue instead of retrying forever on a stale path.
            var draftCandidates = Directory
                .EnumerateFiles(_workingDirectory, "draft-*.wav", SearchOption.TopDirectoryOnly)
                .OrderByDescending(path => File.GetLastWriteTimeUtc(path))
                .ToList();

            if (draftCandidates.Count == 1)
            {
                operation.WavPath = draftCandidates[0];
                return draftCandidates[0];
            }
        }
        catch
        {
            // Best-effort fallback only.
        }

        return null;
    }

    private void UpdateSyncButtonState()
    {
        if (SyncButton is null)
        {
            return;
        }

        var pendingCount = _pendingSyncOperations.Count;
        SyncButton.Content = pendingCount > 0 ? $"Sync ({pendingCount})" : "Sync";
        SyncButton.IsEnabled = !_isRecording && !_isSyncingPending && pendingCount > 0;
        UpdateSyncDiagnosticsSummary();
    }

    private async Task<bool> TryAcquireSyncLockAsync(string sessionId)
    {
        if (string.IsNullOrWhiteSpace(sessionId) || IsLocalSessionId(sessionId))
        {
            return true;
        }

        try
        {
            var lockResult = await CallWithAuthRetryAsync(
                token => _apiClient.AcquireSessionLockAsync(token, sessionId, "desktop"),
                x => x.IsSuccess,
                x => x.Error);
            return lockResult.IsSuccess;
        }
        catch
        {
            return false;
        }
    }

    private async Task TryReleaseSyncLockAsync(string sessionId)
    {
        if (string.IsNullOrWhiteSpace(sessionId) || IsLocalSessionId(sessionId))
        {
            return;
        }

        try
        {
            await CallWithAuthRetryAsync(
                token => _apiClient.ReleaseSessionLockAsync(token, sessionId),
                x => x.IsSuccess,
                x => x.Error);
        }
        catch
        {
            // Best-effort release for background sync.
        }
    }

    private static bool IsSessionLockConflictError(string? error)
    {
        if (string.IsNullOrWhiteSpace(error))
        {
            return false;
        }

        var text = error.ToLowerInvariant();
        return text.Contains("open the session first")
            || text.Contains("currently open by")
            || text.Contains("session in use")
            || text.Contains("lock");
    }

    private async Task SyncPendingOperationsAsync(bool isBackground = false)
    {
        if (_isSyncingPending)
        {
            return;
        }

        if (_pendingSyncOperations.Count == 0)
        {
            if (!isBackground)
            {
                SetStatus("No local pending operations to sync.");
            }
            UpdateSyncButtonState();
            return;
        }

        _isSyncingPending = true;
        _syncCancellation = new CancellationTokenSource();
        var cancellationToken = _syncCancellation.Token;
        CancelSyncButton.Visibility = Visibility.Visible;
        CancelSyncButton.IsEnabled = true;
        UpdateSyncButtonState();
        if (!isBackground)
        {
            SetStatus("Syncing local pending operations...");
        }
        AddSyncDiagnostic(isBackground
            ? "Background sync cycle started."
            : "Manual sync started.");

        var failures = 0;
        for (var i = _pendingSyncOperations.Count - 1; i >= 0; i--)
        {
            if (cancellationToken.IsCancellationRequested)
            {
                break;
            }

            var op = _pendingSyncOperations[i];
            NormalizePendingOperation(op);

            void RegisterFailure(string reason)
            {
                failures++;
                op.AttemptCount = Math.Max(op.AttemptCount, 0) + 1;
                op.LastAttemptUtc = DateTime.UtcNow;
                op.LastError = reason;
                AddSyncDiagnostic($"Retry scheduled: {reason}", op);
            }

            void RegisterSuccess(string message)
            {
                op.LastAttemptUtc = DateTime.UtcNow;
                op.LastError = null;
                AddSyncDiagnostic(message, op);
            }

            try
            {
                switch (op.Type)
                {
                    case PendingSyncType.CreateSession:
                    {
                        var remoteSessionId = await EnsureRemoteSessionForSyncAsync(op);
                        if (string.IsNullOrWhiteSpace(remoteSessionId))
                        {
                            RegisterFailure("Could not map this local session to a remote session yet.");
                            continue;
                        }

                        RegisterSuccess($"Remote session ready: {remoteSessionId}.");
                        _pendingSyncOperations.RemoveAt(i);
                        break;
                    }
                    case PendingSyncType.RenameSession:
                    {
                        var remoteSessionId = await EnsureRemoteSessionForSyncAsync(op);
                        if (string.IsNullOrWhiteSpace(remoteSessionId))
                        {
                            RegisterFailure("Could not map session before rename sync.");
                            continue;
                        }

                        var desiredName = string.IsNullOrWhiteSpace(op.SessionName)
                            ? "Untitled Session"
                            : op.SessionName.Trim();
                        var rename = await CallWithAuthRetryAsync(
                            token => _apiClient.RenameSessionAsync(token, remoteSessionId, desiredName, cancellationToken),
                            x => x.IsSuccess,
                            x => x.Error,
                            cancellationToken);
                        if (!rename.IsSuccess)
                        {
                            RegisterFailure($"Rename failed: {CleanSyncError(rename.Error)}");
                            continue;
                        }

                        var effectiveName = rename.Data?.Name ?? desiredName;
                        var cached = _localOfflineSessions.FirstOrDefault(x => string.Equals(x.Id, remoteSessionId, StringComparison.Ordinal));
                        if (cached is not null)
                        {
                            cached.Name = effectiveName;
                            cached.UpdatedAt = DateTime.UtcNow.ToString("O");
                        }

                        if (_selectedSession is not null && string.Equals(_selectedSession.Id, remoteSessionId, StringComparison.Ordinal))
                        {
                            _selectedSession.Name = effectiveName;
                            CurrentSessionText.Text = effectiveName;
                            SessionNameBox.Text = effectiveName;
                        }

                        RegisterSuccess("Session rename synced.");
                        _pendingSyncOperations.RemoveAt(i);
                        break;
                    }
                    case PendingSyncType.SaveDraft:
                    {
                        var remoteSessionId = await EnsureRemoteSessionForSyncAsync(op);
                        if (string.IsNullOrWhiteSpace(remoteSessionId))
                        {
                            RegisterFailure("Could not map session before draft upload.");
                            continue;
                        }

                        var lockAcquired = await TryAcquireSyncLockAsync(remoteSessionId);
                        if (!lockAcquired)
                        {
                            await TryReleaseSyncLockAsync(remoteSessionId);
                            lockAcquired = await TryAcquireSyncLockAsync(remoteSessionId);
                            if (!lockAcquired)
                            {
                                RegisterFailure("Session lock unavailable for draft upload.");
                                continue;
                            }
                        }

                        try
                        {
                            var resolvedWavPath = ResolveQueuedWavPath(op);
                            if (string.IsNullOrWhiteSpace(resolvedWavPath) || !File.Exists(resolvedWavPath))
                            {
                                RegisterFailure("Draft WAV file is missing locally.");
                                continue;
                            }

                            await MergeWithServerDraftIfNeededAsync(op, remoteSessionId);

                            resolvedWavPath = ResolveQueuedWavPath(op);
                            if (string.IsNullOrWhiteSpace(resolvedWavPath) || !File.Exists(resolvedWavPath))
                            {
                                RegisterFailure("Draft WAV could not be resolved after merge step.");
                                continue;
                            }

                            var save = await CallWithAuthRetryAsync(
                                token => _apiClient.SaveSessionDraftAudioFastAsync(token, remoteSessionId, resolvedWavPath, Math.Max(op.DurationSeconds, 1), cancellationToken),
                                x => x.IsSuccess,
                                x => x.Error,
                                cancellationToken);
                            if (!save.IsSuccess && IsSessionLockConflictError(save.Error))
                            {
                                var reacquired = await TryAcquireSyncLockAsync(remoteSessionId);
                                if (reacquired)
                                {
                                    save = await CallWithAuthRetryAsync(
                                        token => _apiClient.SaveSessionDraftAudioFastAsync(token, remoteSessionId, resolvedWavPath, Math.Max(op.DurationSeconds, 1), cancellationToken),
                                        x => x.IsSuccess,
                                        x => x.Error,
                                        cancellationToken);
                                }
                            }

                            if (!save.IsSuccess)
                            {
                                RegisterFailure($"Draft upload failed: {CleanSyncError(save.Error)}");
                                continue;
                            }

                            var cached = _localOfflineSessions.FirstOrDefault(x => string.Equals(x.Id, remoteSessionId, StringComparison.Ordinal));
                            if (cached is not null)
                            {
                                cached.Duration = Math.Max(op.DurationSeconds, 1);
                                cached.UpdatedAt = DateTime.UtcNow.ToString("O");
                                cached.LocalOnly = false;
                            }

                            RegisterSuccess("Draft audio synced to server.");
                            _pendingSyncOperations.RemoveAt(i);
                        }
                        finally
                        {
                            await TryReleaseSyncLockAsync(remoteSessionId);
                        }
                        break;
                    }
                    case PendingSyncType.CompleteSession:
                    {
                        var remoteSessionId = await EnsureRemoteSessionForSyncAsync(op);
                        if (string.IsNullOrWhiteSpace(remoteSessionId))
                        {
                            RegisterFailure("Could not map session before complete sync.");
                            continue;
                        }

                        var lockAcquired = await TryAcquireSyncLockAsync(remoteSessionId);
                        if (!lockAcquired)
                        {
                            await TryReleaseSyncLockAsync(remoteSessionId);
                            lockAcquired = await TryAcquireSyncLockAsync(remoteSessionId);
                            if (!lockAcquired)
                            {
                                RegisterFailure("Session lock unavailable for completion.");
                                continue;
                            }
                        }

                        try
                        {
                            var resolvedWavPath = ResolveQueuedWavPath(op);
                            if (string.IsNullOrWhiteSpace(resolvedWavPath) || !File.Exists(resolvedWavPath))
                            {
                                RegisterFailure("Completion WAV file is missing locally.");
                                continue;
                            }

                            await MergeWithServerDraftIfNeededAsync(op, remoteSessionId);

                            resolvedWavPath = ResolveQueuedWavPath(op);
                            if (string.IsNullOrWhiteSpace(resolvedWavPath) || !File.Exists(resolvedWavPath))
                            {
                                RegisterFailure("Completion WAV could not be resolved after merge step.");
                                continue;
                            }

                            var publish = await CallWithAuthRetryAsync(
                                token => _apiClient.PublishRecordingAsync(
                                    token,
                                    resolvedWavPath,
                                    string.IsNullOrWhiteSpace(op.SessionName) ? "Untitled Session" : op.SessionName,
                                    Math.Max(op.DurationSeconds, 1),
                                    cancellationToken),
                                x => x.IsSuccess,
                                x => x.Error,
                                cancellationToken);
                            if (!publish.IsSuccess)
                            {
                                RegisterFailure($"Publish failed: {CleanSyncError(publish.Error)}");
                                continue;
                            }

                            var complete = await CallWithAuthRetryAsync(
                                token => _apiClient.CompleteSessionAsync(token, remoteSessionId, publish.RecordingId, cancellationToken),
                                x => x.IsSuccess,
                                x => x.Error,
                                cancellationToken);
                            if (!complete.IsSuccess && IsSessionLockConflictError(complete.Error))
                            {
                                var reacquired = await TryAcquireSyncLockAsync(remoteSessionId);
                                if (reacquired)
                                {
                                    complete = await CallWithAuthRetryAsync(
                                        token => _apiClient.CompleteSessionAsync(token, remoteSessionId, publish.RecordingId, cancellationToken),
                                        x => x.IsSuccess,
                                        x => x.Error,
                                        cancellationToken);
                                }
                            }

                            if (!complete.IsSuccess)
                            {
                                op.Type = PendingSyncType.FinalizeCompletion;
                                op.SessionId = remoteSessionId;
                                op.ExistingRecordingId = publish.RecordingId;
                                RegisterFailure($"Recording published, but completion failed: {CleanSyncError(complete.Error)}");
                                continue;
                            }

                            _localOfflineSessions.RemoveAll(x => string.Equals(x.Id, remoteSessionId, StringComparison.Ordinal));

                            RegisterSuccess("Session completion synced.");
                            _pendingSyncOperations.RemoveAt(i);
                        }
                        finally
                        {
                            await TryReleaseSyncLockAsync(remoteSessionId);
                        }
                        break;
                    }
                    case PendingSyncType.FinalizeCompletion:
                    {
                        var remoteSessionId = await EnsureRemoteSessionForSyncAsync(op);
                        if (string.IsNullOrWhiteSpace(remoteSessionId))
                        {
                            RegisterFailure("Could not map session before finalize completion.");
                            continue;
                        }

                        var lockAcquired = await TryAcquireSyncLockAsync(remoteSessionId);
                        if (!lockAcquired)
                        {
                            await TryReleaseSyncLockAsync(remoteSessionId);
                            lockAcquired = await TryAcquireSyncLockAsync(remoteSessionId);
                            if (!lockAcquired)
                            {
                                RegisterFailure("Session lock unavailable for completion finalize step.");
                                continue;
                            }
                        }

                        try
                        {
                            if (string.IsNullOrWhiteSpace(op.ExistingRecordingId))
                            {
                                RegisterFailure("Missing recording ID for finalize completion.");
                                continue;
                            }

                            var complete = await CallWithAuthRetryAsync(
                                token => _apiClient.CompleteSessionAsync(token, remoteSessionId, op.ExistingRecordingId, cancellationToken),
                                x => x.IsSuccess,
                                x => x.Error,
                                cancellationToken);
                            if (!complete.IsSuccess && IsSessionLockConflictError(complete.Error))
                            {
                                var reacquired = await TryAcquireSyncLockAsync(remoteSessionId);
                                if (reacquired)
                                {
                                    complete = await CallWithAuthRetryAsync(
                                        token => _apiClient.CompleteSessionAsync(token, remoteSessionId, op.ExistingRecordingId, cancellationToken),
                                        x => x.IsSuccess,
                                        x => x.Error,
                                        cancellationToken);
                                }
                            }

                            if (!complete.IsSuccess)
                            {
                                RegisterFailure($"Finalize completion failed: {CleanSyncError(complete.Error)}");
                                continue;
                            }

                            _localOfflineSessions.RemoveAll(x => string.Equals(x.Id, remoteSessionId, StringComparison.Ordinal));

                            RegisterSuccess("Final completion step synced.");
                            _pendingSyncOperations.RemoveAt(i);
                        }
                        finally
                        {
                            await TryReleaseSyncLockAsync(remoteSessionId);
                        }
                        break;
                    }
                    default:
                    {
                        if (NormalizePendingOperation(op))
                        {
                            RegisterFailure("Pending operation type normalized; retrying on next cycle.");
                        }
                        else
                        {
                            RegisterFailure("Invalid pending operation. Missing session mapping data.");
                        }
                        break;
                    }
                }
            }
            catch (Exception ex)
            {
                RegisterFailure($"Unexpected sync exception: {ex.Message}");
            }
        }

        SavePendingSyncOperations();
        SaveOfflineSessions();
        _isSyncingPending = false;
        _syncCancellation?.Dispose();
        _syncCancellation = null;
        CancelSyncButton.Visibility = Visibility.Collapsed;
        UpdateSyncButtonState();

        if (cancellationToken.IsCancellationRequested)
        {
            SetStatus("Sync cancelled. Remaining items stay queued.");
            return;
        }

        if (failures == 0)
        {
            SetOfflineMode(false);
            SetStatus(isBackground
                ? "Connection restored. Pending operations synced automatically."
                : "All local pending operations synced successfully.");
            AddSyncDiagnostic("Sync cycle completed successfully.");
            await LoadSessionsAsync(selectNewest: false, silent: true);
            return;
        }

        UpdateOfflineStateFromError("network sync failure");
        SetStatus(isBackground
            ? $"Background sync paused: {failures} pending item(s) still local. Will retry when online."
            : $"Sync finished with {failures} pending item(s) still local.");
        AddSyncDiagnostic($"Sync cycle ended with {failures} retriable failure(s).");
        if (!isBackground)
        {
            SetError("Some items could not be synced yet. Keep local files and retry Sync later.");
        }

        if (isBackground && NetworkInterface.GetIsNetworkAvailable())
        {
            _ = Dispatcher.InvokeAsync(async () =>
            {
                try
                {
                    await Task.Delay(2000);
                    await TryStartAutoSyncIfOnlineAsync();
                }
                catch
                {
                    // Background retry scheduling should never throw.
                }
            });
        }
    }

    private static string CleanSyncError(string? error)
    {
        if (string.IsNullOrWhiteSpace(error))
        {
            return "Unknown error.";
        }

        return error.Trim();
    }

    private async Task MergeWithServerDraftIfNeededAsync(PendingSyncOperation operation, string remoteSessionId)
    {
        if (!operation.MergeWithServerDraft)
        {
            return;
        }

        if (string.IsNullOrWhiteSpace(operation.ExistingDraftDownloadUrl))
        {
            operation.MergeWithServerDraft = false;
            return;
        }

        if (string.IsNullOrWhiteSpace(operation.WavPath) || !File.Exists(operation.WavPath))
        {
            return;
        }

        var remoteDraftPath = Path.Combine(_workingDirectory, $"remote-draft-{remoteSessionId}.wav");
        var download = await _apiClient.DownloadToFileAsync(operation.ExistingDraftDownloadUrl!, remoteDraftPath);
        if (!download.IsSuccess || !File.Exists(remoteDraftPath))
        {
            return;
        }

        operation.WavPath = MergeSegments(remoteSessionId, new List<string>
        {
            remoteDraftPath,
            operation.WavPath,
        });
        operation.MergeWithServerDraft = false;
        SavePendingSyncOperations();
    }

    private void AddSyncDiagnostic(string message, PendingSyncOperation? operation = null)
    {
        var line = $"[{DateTime.Now:HH:mm:ss}] {message}";
        if (operation is not null)
        {
            line += $" ({DescribePendingOperation(operation)})";
        }

        void Append()
        {
            _syncDiagnostics.Insert(0, line);
            while (_syncDiagnostics.Count > MaxSyncDiagnostics)
            {
                _syncDiagnostics.RemoveAt(_syncDiagnostics.Count - 1);
            }

            UpdateSyncDiagnosticsSummary();
            if (SyncDiagnosticsListBox.Items.Count > 0)
            {
                SyncDiagnosticsListBox.ScrollIntoView(SyncDiagnosticsListBox.Items[0]);
            }
        }

        if (Dispatcher.CheckAccess())
        {
            Append();
            return;
        }

        _ = Dispatcher.InvokeAsync(Append);
    }

    private static string DescribePendingOperation(PendingSyncOperation operation)
    {
        var label = string.IsNullOrWhiteSpace(operation.SessionName)
            ? operation.SessionId
            : operation.SessionName;
        return $"{operation.Type} | session={label}";
    }

    private void UpdateSyncDiagnosticsSummary()
    {
        if (SyncDiagnosticsSummaryText is null)
        {
            return;
        }

        var pending = _pendingSyncOperations.Count;
        var diagnostics = _syncDiagnostics.Count;
        SyncDiagnosticsSummaryText.Text = $"Pending queue: {pending} item(s). Diagnostics: {diagnostics} entr{(diagnostics == 1 ? "y" : "ies")}.";
    }

    private void ClearSyncDiagnosticsButton_OnClick(object sender, RoutedEventArgs e)
    {
        _syncDiagnostics.Clear();
        UpdateSyncDiagnosticsSummary();
        SetStatus("Sync diagnostics cleared.");
    }

    private void RecordingUiTimerOnTick(object? sender, EventArgs e)
    {
        RefreshDurationText();
    }

    private void RefreshDurationText()
    {
        var duration = TimeSpan.FromSeconds(Math.Max(GetEffectiveDurationSeconds(), 0));
        DurationText.Text = duration.ToString(@"mm\:ss");
    }

    private void SetStatus(string message)
    {
        StatusText.Text = message;
        ErrorText.Text = string.Empty;
    }

    private void SetError(string message)
    {
        ErrorText.Text = message;
    }

    private void ClearError()
    {
        ErrorText.Text = string.Empty;
    }

    private void UpdateRecordingButtons()
    {
        StartButton.IsEnabled = !_isRecording;
        PauseButton.IsEnabled = _isRecording;
        SaveDraftButton.IsEnabled = !_isRecording;
        CompleteButton.IsEnabled = !_isRecording;
        ExitSessionButton.IsEnabled = _selectedSession is not null;
        DeleteSessionButton.IsEnabled = _selectedSession is not null && !_isSyncingPending;
        NewSessionButton.IsEnabled = !_isRecording;
        RefreshButton.IsEnabled = !_isRecording;
        SessionsListBox.IsEnabled = !_isRecording;
        UpdateSyncButtonState();
        UpdateRecordingStatusColor();
    }

    private void UpdateRecordingStatusColor()
    {
        System.Windows.Media.Color bg;
        if (_isRecording)
        {
            // Green tint while recording.
            bg = (System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#DCFCE7");
        }
        else if (!_draftSavedClean && (_baseDurationSeconds > 0 || _recordingStopwatch.Elapsed.TotalSeconds > 0))
        {
            // Red tint when paused with unsaved audio.
            bg = (System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FEE2E2");
        }
        else
        {
            // Default idle background.
            bg = (System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#F1F5F9");
        }

        var brush = new System.Windows.Media.SolidColorBrush(bg);
        RootGrid.Background = brush;

        // Also tint the main window background for a true full-screen effect.
        var win = Window.GetWindow(this);
        if (win is not null)
        {
            win.Background = brush;
        }
    }

    private void StopRecordingInternal()
    {
        try
        {
            if (_isRecording)
            {
                _waveIn?.StopRecording();
            }
        }
        catch
        {
            // Ignore cleanup exceptions on shutdown/unload.
        }

        _recordingStopwatch.Stop();
        _isRecording = false;
        _waveIn?.Dispose();
        _waveIn = null;
        _activeWriter?.Dispose();
        _activeWriter = null;
        _activeSegmentPath = null;
        _recordingStopTcs = null;
        ResetMicLevelIndicator();
        UpdateRecordingButtons();
    }

    private void ReloadMicrophones()
    {
        var preferredMicId = LoadPreferredMicrophone();
        var previouslySelectedId =
            _selectedMicrophoneDeviceId ??
            (MicrophoneComboBox.SelectedItem as MicrophoneDevice)?.DeviceId ??
            preferredMicId;
        var devices = EnumerateMicrophones();
        UpdatePreferredMicrophoneWarning(devices, preferredMicId);

        MicrophoneComboBox.ItemsSource = devices;
        if (devices.Count == 0)
        {
            MicrophoneComboBox.SelectedItem = null;
            _selectedMicrophoneDeviceId = null;
            SetStatus("No active microphones detected. Connect a microphone and refresh. You can change preferred mic from Settings.");
            return;
        }

        var matched = devices.FirstOrDefault(d => string.Equals(d.DeviceId, previouslySelectedId, StringComparison.Ordinal));
        var selected = matched ?? devices[0];
        MicrophoneComboBox.SelectedItem = selected;
        _selectedMicrophoneDeviceId = selected.DeviceId;
    }

    private void UpdatePreferredMicrophoneWarning(List<MicrophoneDevice> devices, string? preferredId)
    {
        if (MicPreferenceWarningText is null)
        {
            return;
        }

        if (string.IsNullOrWhiteSpace(preferredId))
        {
            MicPreferenceWarningText.Visibility = Visibility.Collapsed;
            return;
        }

        var found = devices.Any(x => string.Equals(x.DeviceId, preferredId, StringComparison.Ordinal));
        if (found)
        {
            MicPreferenceWarningText.Visibility = Visibility.Collapsed;
            return;
        }

        MicPreferenceWarningText.Text = "Your preferred microphone is not connected. Open Settings and choose another microphone.";
        MicPreferenceWarningText.Visibility = Visibility.Visible;
    }

    private void UpdateMicLevelFromBuffer(byte[] buffer, int bytesRecorded, WaveFormat waveFormat)
    {
        if (bytesRecorded <= 0)
        {
            return;
        }

        double peak = 0;
        if (waveFormat.Encoding == WaveFormatEncoding.IeeeFloat && waveFormat.BitsPerSample == 32)
        {
            for (var i = 0; i + 3 < bytesRecorded; i += 4)
            {
                var sample = Math.Abs(BitConverter.ToSingle(buffer, i));
                if (sample > peak)
                {
                    peak = sample;
                }
            }
        }
        else if (waveFormat.BitsPerSample == 16)
        {
            for (var i = 0; i + 1 < bytesRecorded; i += 2)
            {
                var sample = Math.Abs(BitConverter.ToInt16(buffer, i) / 32768d);
                if (sample > peak)
                {
                    peak = sample;
                }
            }
        }

        if (double.IsNaN(peak) || double.IsInfinity(peak))
        {
            peak = 0;
        }

        peak = Math.Clamp(peak, 0, 1);
        _smoothedMicLevel = Math.Max(peak, _smoothedMicLevel * 0.8);

        Dispatcher.BeginInvoke(() =>
        {
            if (MicLevelBar is null || MicLevelText is null)
            {
                return;
            }

            var percentage = Math.Clamp(_smoothedMicLevel * 100, 0, 100);
            MicLevelBar.Value = percentage;
            MicLevelText.Text = $"{percentage:0}%";
        });
    }

    private void ResetMicLevelIndicator()
    {
        _smoothedMicLevel = 0;
        if (MicLevelBar is not null)
        {
            MicLevelBar.Value = 0;
        }

        if (MicLevelText is not null)
        {
            MicLevelText.Text = "0%";
        }
    }

    private static List<MicrophoneDevice> EnumerateMicrophones()
    {
        var devices = new List<MicrophoneDevice>();

        try
        {
            using var enumerator = new MMDeviceEnumerator();
            var endpoints = enumerator.EnumerateAudioEndPoints(DataFlow.Capture, DeviceState.All)
                .OrderByDescending(x => x.State == DeviceState.Active)
                .ThenBy(x => x.FriendlyName);
            foreach (var endpoint in endpoints)
            {
                devices.Add(new MicrophoneDevice
                {
                    DeviceId = endpoint.ID,
                    Label = string.IsNullOrWhiteSpace(endpoint.FriendlyName)
                        ? endpoint.ID
                        : $"{endpoint.FriendlyName} [{endpoint.State}]",
                    Backend = "wasapi",
                });
            }
        }
        catch (COMException ex)
        {
            Debug.WriteLine($"MMDevice enumeration warning: {ex.Message}");
        }

        if (devices.Count > 0)
        {
            return devices;
        }

        try
        {
            var count = WaveIn.DeviceCount;
            for (var i = 0; i < count; i++)
            {
                var caps = WaveIn.GetCapabilities(i);
                devices.Add(new MicrophoneDevice
                {
                    DeviceId = $"wavein:{i}",
                    Label = string.IsNullOrWhiteSpace(caps.ProductName)
                        ? $"Legacy microphone {i + 1}"
                        : $"{caps.ProductName} [Legacy]",
                    Backend = "wavein",
                    WaveInDeviceNumber = i,
                });
            }
        }
        catch (Exception ex)
        {
            Debug.WriteLine($"WaveIn enumeration warning: {ex.Message}");
        }

        return devices;
    }

    private void SavePreferredMicrophone(string? microphoneId)
    {
        try
        {
            var prefs = LoadPreferences();
            prefs.DefaultMicrophoneId = microphoneId;
            SavePreferences(prefs);
        }
        catch
        {
            // Ignore preference save failures.
        }
    }

    private string? LoadPreferredMicrophone()
    {
        try
        {
            var prefs = LoadPreferences();
            return string.IsNullOrWhiteSpace(prefs?.DefaultMicrophoneId)
                ? null
                : prefs.DefaultMicrophoneId;
        }
        catch
        {
            return null;
        }
    }

    private FootPedalSettings LoadFootPedalSettings()
    {
        try
        {
            var prefs = LoadPreferences();
            var settings = prefs.FootPedal ?? new FootPedalSettings();
            settings.ControllerButtonActions = new Dictionary<string, FootPedalAction>(
                settings.ControllerButtonActions.ToDictionary(
                    x => NormalizeControllerButtonId(x.Key),
                    x => x.Value),
                StringComparer.OrdinalIgnoreCase);
            ApplyKnownControllerMappingDefaults(settings);
            return settings;
        }
        catch
        {
            return new FootPedalSettings();
        }
    }

    private void SaveFootPedalSettings(FootPedalSettings settings)
    {
        try
        {
            var prefs = LoadPreferences();
            prefs.FootPedal = settings;
            SavePreferences(prefs);
        }
        catch
        {
            // Ignore preference save failures.
        }
    }

    private static void ApplyKnownControllerMappingDefaults(FootPedalSettings settings)
    {
        if (settings is null || string.IsNullOrWhiteSpace(settings.ControllerDevicePnpId))
        {
            return;
        }

        if (!TryParseVidPid(settings.ControllerDevicePnpId, out var vid, out var pid) ||
            vid != 0x05F3 || pid != 0x00FF)
        {
            return;
        }

        if (settings.ControllerButtonActions is null)
        {
            settings.ControllerButtonActions = new Dictionary<string, FootPedalAction>(StringComparer.OrdinalIgnoreCase);
        }

        void mapAlias(string alias, FootPedalAction action)
        {
            var normalized = NormalizeControllerButtonId(alias);
            if (!settings.ControllerButtonActions.ContainsKey(normalized) || settings.ControllerButtonActions[normalized] == FootPedalAction.None)
            {
                settings.ControllerButtonActions[normalized] = action;
            }
        }

        mapAlias("KEY:MEDIANEXTTRACK", FootPedalAction.SaveDraft);
        mapAlias("KEY:MEDIAPLAYPAUSE", FootPedalAction.ToggleRecord);
        mapAlias("KEY:MEDIAPREVIOUSTRACK", FootPedalAction.NewSession);
        mapAlias("KEY:F7", FootPedalAction.SaveDraft);
        mapAlias("KEY:VOLUMEDOWN", FootPedalAction.ToggleRecord);
        mapAlias("KEY:F9", FootPedalAction.NewSession);

        // Direct HID report signatures from VEC Infinity pedal (3-button foot pedal).
        mapAlias("HID:0100", FootPedalAction.SaveDraft);          // Left pedal
        mapAlias("HID:0200", FootPedalAction.ToggleRecord);       // Center pedal
        mapAlias("HID:0400", FootPedalAction.NewSession);         // Right pedal

        // Canonical pedal IDs (resolved from aliases).
        mapAlias("PEDAL_LEFT_SAVEDRAFT", FootPedalAction.SaveDraft);
        mapAlias("PEDAL_MIDDLE_STARTSTOP", FootPedalAction.ToggleRecord);
        mapAlias("PEDAL_RIGHT_NEWSESSION", FootPedalAction.NewSession);
    }

    private DesktopPreferences LoadPreferences()
    {
        if (!File.Exists(_preferencesFilePath))
        {
            return new DesktopPreferences();
        }

        var json = File.ReadAllText(_preferencesFilePath);
        var prefs = JsonSerializer.Deserialize<DesktopPreferences>(json);
        return prefs ?? new DesktopPreferences();
    }

    private void SavePreferences(DesktopPreferences prefs)
    {
        var json = JsonSerializer.Serialize(prefs, new JsonSerializerOptions
        {
            WriteIndented = true,
        });
        File.WriteAllText(_preferencesFilePath, json);
    }

    private static List<FootPedalHardwareDevice> DetectFootPedalDevices()
    {
        var results = new Dictionary<string, FootPedalHardwareDevice>(StringComparer.OrdinalIgnoreCase);

        try
        {
            using var searcher = new ManagementObjectSearcher("SELECT Name, PNPClass, PNPDeviceID FROM Win32_PnPEntity");
            using var collection = searcher.Get();
            foreach (var item in collection)
            {
                var name = Convert.ToString(item["Name"]) ?? string.Empty;
                var pnpClass = Convert.ToString(item["PNPClass"]) ?? string.Empty;
                var pnpDeviceId = Convert.ToString(item["PNPDeviceID"]) ?? string.Empty;
                if (string.IsNullOrWhiteSpace(pnpDeviceId))
                {
                    continue;
                }

                var lowerName = name.ToLowerInvariant();
                var lowerClass = pnpClass.ToLowerInvariant();
                var lowerId = pnpDeviceId.ToLowerInvariant();

                var score = 0;
                if (lowerName.Contains("odin") || lowerName.Contains("foot pedal") || lowerName.Contains("footswitch") || lowerName.Contains("pedal"))
                {
                    score += 120;
                }

                if (lowerClass == "hidclass" || lowerClass == "keyboard")
                {
                    score += 35;
                }

                if (lowerName.Contains("usb input") || lowerName.Contains("hid-compliant"))
                {
                    score += 25;
                }

                if (lowerId.Contains("vid_05f3&pid_00ff"))
                {
                    score += 75;
                }

                if (lowerId.Contains("vid_") && lowerId.Contains("pid_") && (lowerClass == "hidclass" || lowerClass == "keyboard"))
                {
                    score += 15;
                }

                if (score < 45)
                {
                    continue;
                }

                if (!results.ContainsKey(pnpDeviceId))
                {
                    results[pnpDeviceId] = new FootPedalHardwareDevice
                    {
                        Name = string.IsNullOrWhiteSpace(name) ? "HID Input Device" : name,
                        PnpClass = pnpClass,
                        PnpDeviceId = pnpDeviceId,
                        Score = score,
                    };
                }
                else if (score > results[pnpDeviceId].Score)
                {
                    results[pnpDeviceId].Score = score;
                }
            }
        }
        catch (Exception ex)
        {
            Debug.WriteLine($"Foot pedal detection warning: {ex.Message}");
        }

        return results.Values
            .OrderByDescending(x => x.Score)
            .ThenBy(x => x.Name)
            .ToList();
    }

    private static bool TryParseVidPid(string pnpDeviceId, out int vid, out int pid)
    {
        vid = 0;
        pid = 0;

        if (string.IsNullOrWhiteSpace(pnpDeviceId))
        {
            return false;
        }

        var upper = pnpDeviceId.ToUpperInvariant();
        var vidIndex = upper.IndexOf("VID_", StringComparison.Ordinal);
        var pidIndex = upper.IndexOf("PID_", StringComparison.Ordinal);
        if (vidIndex < 0 || pidIndex < 0 || vidIndex + 8 > upper.Length || pidIndex + 8 > upper.Length)
        {
            return false;
        }

        var vidHex = upper.Substring(vidIndex + 4, 4);
        var pidHex = upper.Substring(pidIndex + 4, 4);
        return int.TryParse(vidHex, System.Globalization.NumberStyles.HexNumber, null, out vid)
            && int.TryParse(pidHex, System.Globalization.NumberStyles.HexNumber, null, out pid);
    }

    private static TextBlock BuildPedalKeyText(string? key)
    {
        return new TextBlock
        {
            Text = string.IsNullOrWhiteSpace(key) ? "Not detected" : key,
            Width = 110,
            VerticalAlignment = VerticalAlignment.Center,
            Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#0F172A")),
            FontWeight = FontWeights.SemiBold,
        };
    }

    private static TextBlock BuildPedalTestIndicator(string initialText)
    {
        return new TextBlock
        {
            Text = initialText,
            Margin = new Thickness(0, 4, 0, 0),
            Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#475569")),
            FontSize = 12,
        };
    }

    private static Grid BuildFootPedalRow(string label, TextBlock keyText, ComboBox actionCombo, Action onDetect)
    {
        var row = new Grid
        {
            Margin = new Thickness(0, 8, 0, 0),
        };
        row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(88) });
        row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(120) });
        row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(10) });
        row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(170) });

        var labelText = new TextBlock
        {
            Text = label,
            VerticalAlignment = VerticalAlignment.Center,
            Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#334155")),
            FontSize = 12,
        };

        var detectButton = new Button
        {
            Content = "Detect",
            Width = 76,
            Height = 30,
            Background = System.Windows.Media.Brushes.White,
            Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#334155")),
            BorderBrush = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#CBD5E1")),
            BorderThickness = new Thickness(1),
            Margin = new Thickness(6, 0, 0, 0),
        };
        detectButton.Click += (_, _) => onDetect();

        Grid.SetColumn(labelText, 0);
        Grid.SetColumn(keyText, 1);
        Grid.SetColumn(detectButton, 2);
        Grid.SetColumn(actionCombo, 4);

        row.Children.Add(labelText);
        row.Children.Add(keyText);
        row.Children.Add(detectButton);
        row.Children.Add(actionCombo);
        return row;
    }

    private static ComboBox BuildFootPedalActionCombo(FootPedalAction selected)
    {
        var combo = new ComboBox
        {
            Height = 30,
            DisplayMemberPath = "Label",
            SelectedValuePath = "Value",
            ItemsSource = new List<FootPedalActionOption>
            {
                new() { Label = "No Action", Value = FootPedalAction.None },
                new() { Label = "Toggle Start/Pause", Value = FootPedalAction.ToggleRecord },
                new() { Label = "Save Draft", Value = FootPedalAction.SaveDraft },
                new() { Label = "Start New Session", Value = FootPedalAction.NewSession },
            },
        };

        combo.SelectedItem = ((List<FootPedalActionOption>)combo.ItemsSource)
            .FirstOrDefault(x => x.Value == selected)
            ?? ((List<FootPedalActionOption>)combo.ItemsSource)[0];
        return combo;
    }

    private static void ShowPedalDetectedYes(TextBlock indicator, string buttonLabel)
    {
        indicator.Text = $"{buttonLabel} test: Yes";
        indicator.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#15803D"));

        var timer = new DispatcherTimer
        {
            Interval = TimeSpan.FromMilliseconds(700),
        };
        timer.Tick += (_, _) =>
        {
            timer.Stop();
            indicator.Text = $"{buttonLabel} test: No";
            indicator.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#475569"));
        };
        timer.Start();
    }

    private sealed class MicrophoneDevice
    {
        public string DeviceId { get; set; } = string.Empty;
        public string Label { get; set; } = string.Empty;
        public string Backend { get; set; } = "wasapi";
        public int WaveInDeviceNumber { get; set; } = -1;
    }

    private sealed class DesktopPreferences
    {
        public string? DefaultMicrophoneId { get; set; }
        public FootPedalSettings FootPedal { get; set; } = new();
    }

    private enum FootPedalAction
    {
        None,
        ToggleRecord,
        SaveDraft,
        CompleteSession,
        NewSession,
    }

    private enum FootPedalButton
    {
        None,
        Left,
        Middle,
        Right,
    }

    private sealed class FootPedalActionOption
    {
        public string Label { get; set; } = string.Empty;
        public FootPedalAction Value { get; set; }
    }

    private sealed class FootPedalHardwareDevice
    {
        public string Name { get; set; } = string.Empty;
        public string Manufacturer { get; set; } = string.Empty;
        public string PnpClass { get; set; } = string.Empty;
        public string PnpDeviceId { get; set; } = string.Empty;
        public bool IsUsb { get; set; }
        public int Score { get; set; }
        public string DisplayLabel => IsUsb
            ? $"{Name} (USB)"
            : (string.IsNullOrWhiteSpace(PnpClass) ? Name : $"{Name} ({PnpClass})");
    }

    private sealed class GlobalKeyboardHook
    {
        private const int WhKeyboardLl = 13;
        private const int WmKeyDown = 0x0100;
        private const int WmSysKeyDown = 0x0104;

        private HookProc? _callback;
        private IntPtr _hookHandle = IntPtr.Zero;

        public event Action<Key>? KeyDown;

        public void Start()
        {
            if (_hookHandle != IntPtr.Zero)
            {
                return;
            }

            _callback = HookCallback;

            // Low-level hooks on .NET 8+ require a valid module handle.
            // Use user32.dll as the module (standard workaround for managed LL hooks).
            var moduleHandle = GetModuleHandle("user32");
            _hookHandle = SetWindowsHookEx(WhKeyboardLl, _callback, moduleHandle, 0);

            if (_hookHandle == IntPtr.Zero)
            {
                LogFootPedalDiagnostics($"keyboard-hook-install-failed: err={Marshal.GetLastWin32Error()}");
            }
            else
            {
                LogFootPedalDiagnostics("keyboard-hook-installed-ok");
            }
        }

        public void Stop()
        {
            if (_hookHandle == IntPtr.Zero)
            {
                return;
            }

            UnhookWindowsHookEx(_hookHandle);
            _hookHandle = IntPtr.Zero;
            _callback = null;
        }

        private IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (nCode >= 0)
            {
                var message = wParam.ToInt32();
                if (message == WmKeyDown || message == WmSysKeyDown)
                {
                    var data = Marshal.PtrToStructure<KbdLlHookStruct>(lParam);
                    var key = KeyInterop.KeyFromVirtualKey((int)data.vkCode);
                    LogFootPedalDiagnostics($"keyboard-hook-key:{key}:vk={data.vkCode}:flags={data.flags}");
                    KeyDown?.Invoke(key);
                }
            }

            return CallNextHookEx(_hookHandle, nCode, wParam, lParam);
        }

        private delegate IntPtr HookProc(int nCode, IntPtr wParam, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential)]
        private struct KbdLlHookStruct
        {
            public uint vkCode;
            public uint scanCode;
            public uint flags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [DllImport("user32.dll", SetLastError = true)]
        private static extern IntPtr SetWindowsHookEx(int idHook, HookProc lpfn, IntPtr hMod, uint dwThreadId);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool UnhookWindowsHookEx(IntPtr hhk);

        [DllImport("user32.dll")]
        private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

        [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern IntPtr GetModuleHandle(string lpModuleName);
    }

    private sealed class FootPedalHidMonitor : IDisposable
    {
        private readonly int _vendorId;
        private readonly int _productId;
        private readonly string? _preferredPnpDeviceId;
        private readonly Action<string> _onPressedSignature;
        private HidDevice? _device;
        private bool _running;

        public FootPedalHidMonitor(int vendorId, int productId, string? preferredPnpDeviceId, Action<string> onPressedSignature)
        {
            _vendorId = vendorId;
            _productId = productId;
            _preferredPnpDeviceId = preferredPnpDeviceId;
            _onPressedSignature = onPressedSignature;
        }

        public void Start()
        {
            if (_running)
            {
                return;
            }

            var devices = HidDevices.Enumerate(_vendorId, _productId).ToList();
            SessionsPage.LogFootPedalDiagnostics($"hid-enumerate: vid=0x{_vendorId:X4} pid=0x{_productId:X4} count={devices.Count}");
            foreach (var d in devices)
            {
                SessionsPage.LogFootPedalDiagnostics($"hid-device-found: {d.DevicePath}");
            }

            _device = SelectPreferredHidDevice(devices);
            if (_device is null)
            {
                SessionsPage.LogFootPedalDiagnostics("hid-no-device-selected");
                return;
            }

            SessionsPage.LogFootPedalDiagnostics($"hid-opening: {_device.DevicePath}");
            _device.OpenDevice(DeviceMode.NonOverlapped, DeviceMode.NonOverlapped, ShareMode.ShareRead | ShareMode.ShareWrite);
            _running = true;
            SessionsPage.LogFootPedalDiagnostics("hid-device-opened-ok");
            BeginRead();
        }

        public void Dispose()
        {
            _running = false;
            try
            {
                _device?.CloseDevice();
            }
            catch
            {
                // Ignore device close failures.
            }
            _device = null;
        }

        private void BeginRead()
        {
            if (!_running || _device is null)
            {
                return;
            }

            // Use synchronous ReadReport on a background thread because
            // HidDevice.ReadReport(callback) uses Delegate.BeginInvoke() which
            // is NOT supported on .NET 8 ("Operation is not supported on this platform").
            var device = _device;
            System.Threading.ThreadPool.QueueUserWorkItem(_ =>
            {
                while (_running && device is not null)
                {
                    try
                    {
                        var report = device.ReadReport();
                        if (!_running) break;

                        SessionsPage.LogFootPedalDiagnostics($"hid-report: exists={report.Exists} status={report.ReadStatus} len={report.Data?.Length ?? 0} data={Convert.ToHexString(report.Data ?? Array.Empty<byte>())}");
                        if (report.Exists && report.Data is { Length: > 0 })
                        {
                            var signature = BuildPressedSignature(report.Data);
                            if (!string.IsNullOrWhiteSpace(signature))
                            {
                                SessionsPage.LogFootPedalDiagnostics($"hid-pressed-signature: {signature}");
                                _onPressedSignature(signature);
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        SessionsPage.LogFootPedalDiagnostics($"hid-read-error: {ex.Message}");
                        if (!_running) break;
                        System.Threading.Thread.Sleep(50);
                    }
                }
            });
        }

        private static string? BuildPressedSignature(byte[] data)
        {
            var nonZero = false;
            for (var i = 0; i < data.Length; i++)
            {
                if (data[i] != 0)
                {
                    nonZero = true;
                    break;
                }
            }

            if (!nonZero)
            {
                return null;
            }

            return Convert.ToHexString(data);
        }

        private HidDevice? SelectPreferredHidDevice(IEnumerable<HidDevice> devices)
        {
            var list = devices.ToList();
            if (list.Count == 0)
            {
                return null;
            }

            var preferred = NormalizePnpForPathMatch(_preferredPnpDeviceId);
            if (string.IsNullOrWhiteSpace(preferred))
            {
                return list[0];
            }

            foreach (var device in list)
            {
                var path = NormalizePnpForPathMatch(device.DevicePath);
                if (path.Contains(preferred, StringComparison.OrdinalIgnoreCase))
                {
                    return device;
                }
            }

            return list[0];
        }

        private static string NormalizePnpForPathMatch(string? value)
        {
            if (string.IsNullOrWhiteSpace(value))
            {
                return string.Empty;
            }

            return value
                .ToLowerInvariant()
                .Replace("\\\\?\\", string.Empty)
                .Replace("hid#", string.Empty)
                .Replace('\\', '#')
                .Trim('#');
        }
    }

    private sealed class RawInputKeyboardMonitor : IDisposable
    {
        private const int RidiDevicename = 0x20000007;
        private const int RidInput = 0x10000003;
        private const int RimTypekeyboard = 1;
        private const int RimTypehid = 2;
        private const int RidevInputsink = 0x00000100;
        private const int WmInput = 0x00FF;
        private const int WmAppcommand = 0x0319;
        private const int RiKeyboardBreak = 0x0001;

        private readonly Window _window;
        private readonly Action<Key> _onKeyDown;
        private readonly Action<string>? _onHidSignature;
        private HwndSource? _source;
        private string _deviceFilter = string.Empty;

        public RawInputKeyboardMonitor(Window window, Action<Key> onKeyDown, Action<string>? onHidSignature = null)
        {
            _window = window;
            _onKeyDown = onKeyDown;
            _onHidSignature = onHidSignature;
        }

        public void SetDeviceFilter(string? pnpDeviceId)
        {
            _deviceFilter = NormalizeDeviceId(pnpDeviceId);
        }

        public void Start()
        {
            var helper = new System.Windows.Interop.WindowInteropHelper(_window);
            if (helper.Handle == IntPtr.Zero)
            {
                LogFootPedalDiagnostics($"raw-input-start: hwnd=ZERO for {_window.Title}");
                return;
            }

            _source = HwndSource.FromHwnd(helper.Handle);
            if (_source is null)
            {
                LogFootPedalDiagnostics($"raw-input-start: HwndSource=NULL for {_window.Title} hwnd={helper.Handle}");
                return;
            }
            _source.AddHook(WndProc);

            var devices = new[]
            {
                new RawInputDevice
                {
                    usUsagePage = 0x01,
                    usUsage = 0x06,
                    dwFlags = RidevInputsink,
                    hwndTarget = helper.Handle,
                },
                new RawInputDevice
                {
                    usUsagePage = 0x01,
                    usUsage = 0x05,
                    dwFlags = RidevInputsink,
                    hwndTarget = helper.Handle,
                },
                new RawInputDevice
                {
                    usUsagePage = 0x01,
                    usUsage = 0x04,
                    dwFlags = RidevInputsink,
                    hwndTarget = helper.Handle,
                },
                // Consumer Control page — captures media transport keys from USB HID devices
                // like the VEC Infinity IN-USB foot pedal.
                new RawInputDevice
                {
                    usUsagePage = 0x0C,
                    usUsage = 0x01,
                    dwFlags = RidevInputsink,
                    hwndTarget = helper.Handle,
                },
            };

            var registered = RegisterRawInputDevices(devices, (uint)devices.Length, (uint)Marshal.SizeOf<RawInputDevice>());
            LogFootPedalDiagnostics($"raw-input-start: window={_window.Title} hwnd={helper.Handle} registered={registered} filter={_deviceFilter} usages=kbd+gamepad+joystick+consumer");
        }

        public void Dispose()
        {
            if (_source is not null)
            {
                _source.RemoveHook(WndProc);
                _source = null;
            }
        }

        private IntPtr WndProc(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
        {
            // Handle WM_APPCOMMAND for media transport keys from consumer control devices.
            if (msg == WmAppcommand)
            {
                var cmd = (int)((lParam.ToInt64() >> 16) & 0xFFF);
                Key? appCmdKey = cmd switch
                {
                    13 => Key.MediaNextTrack,        // APPCOMMAND_MEDIA_NEXTTRACK
                    14 => Key.MediaPreviousTrack,     // APPCOMMAND_MEDIA_PREVIOUSTRACK
                    46 => Key.MediaPlayPause,         // APPCOMMAND_MEDIA_PLAY_PAUSE
                    47 => Key.MediaStop,              // APPCOMMAND_MEDIA_STOP
                    11 => Key.MediaPlayPause,         // APPCOMMAND_MEDIA_PLAY
                    12 => Key.Pause,                  // APPCOMMAND_MEDIA_PAUSE
                    _ => null,
                };
                if (appCmdKey is not null)
                {
                    LogFootPedalDiagnostics($"raw-appcommand:{appCmdKey.Value}:cmd={cmd}");
                    _onKeyDown(appCmdKey.Value);
                    handled = true;
                }
                return IntPtr.Zero;
            }

            if (msg != WmInput)
            {
                return IntPtr.Zero;
            }

            try
            {
                var size = 0u;
                GetRawInputData(lParam, RidInput, IntPtr.Zero, ref size, (uint)Marshal.SizeOf<RawInputHeader>());
                if (size == 0)
                {
                    return IntPtr.Zero;
                }

                var buffer = Marshal.AllocHGlobal((int)size);
                try
                {
                    var result = GetRawInputData(lParam, RidInput, buffer, ref size, (uint)Marshal.SizeOf<RawInputHeader>());
                    if (result == uint.MaxValue)
                    {
                        return IntPtr.Zero;
                    }

                    var header = Marshal.PtrToStructure<RawInputHeader>(buffer);
                    if (!IsFromFilteredDevice(header.hDevice))
                    {
                        return IntPtr.Zero;
                    }

                    if (header.dwType == RimTypekeyboard)
                    {
                        var keyboardOffset = Marshal.SizeOf<RawInputHeader>();
                        var keyboardPtr = IntPtr.Add(buffer, keyboardOffset);
                        var keyboard = Marshal.PtrToStructure<RawKeyboard>(keyboardPtr);

                        if ((keyboard.Flags & RiKeyboardBreak) != 0)
                        {
                            return IntPtr.Zero;
                        }

                        var key = KeyInterop.KeyFromVirtualKey(keyboard.VKey);
                        if (key != Key.None)
                        {
                            LogFootPedalDiagnostics($"raw-input-key:{key}:vk={keyboard.VKey}:sc={keyboard.MakeCode}");
                            _onKeyDown(key);
                        }

                        return IntPtr.Zero;
                    }

                    if (header.dwType != RimTypehid)
                    {
                        return IntPtr.Zero;
                    }

                    if (_onHidSignature is null)
                    {
                        return IntPtr.Zero;
                    }

                    var hidOffset = Marshal.SizeOf<RawInputHeader>();
                    var sizeHid = Marshal.ReadInt32(buffer, hidOffset);
                    var countHid = Marshal.ReadInt32(buffer, hidOffset + 4);
                    if (sizeHid <= 0 || countHid <= 0)
                    {
                        return IntPtr.Zero;
                    }

                    var payloadSize = sizeHid * countHid;
                    var payloadOffset = hidOffset + 8;
                    var payload = new byte[payloadSize];
                    Marshal.Copy(IntPtr.Add(buffer, payloadOffset), payload, 0, payloadSize);

                    for (var reportIndex = 0; reportIndex < countHid; reportIndex++)
                    {
                        var segment = new byte[sizeHid];
                        Buffer.BlockCopy(payload, reportIndex * sizeHid, segment, 0, sizeHid);
                        var signature = BuildRawInputHidSignature(segment);
                        if (!string.IsNullOrWhiteSpace(signature))
                        {
                            LogFootPedalDiagnostics($"raw-input-signature:{signature}");
                            _onHidSignature(signature);
                        }
                    }
                }
                finally
                {
                    Marshal.FreeHGlobal(buffer);
                }
            }
            catch
            {
                // Ignore raw-input parse issues.
            }

            return IntPtr.Zero;
        }

        private bool IsFromFilteredDevice(IntPtr deviceHandle)
        {
            if (string.IsNullOrWhiteSpace(_deviceFilter))
            {
                return true;
            }

            var size = 0u;
            GetRawInputDeviceInfo(deviceHandle, RidiDevicename, IntPtr.Zero, ref size);
            if (size == 0)
            {
                LogFootPedalDiagnostics("raw-input-deviceinfo-missing");
                return true;
            }

            var ptr = Marshal.AllocHGlobal((int)(size * 2));
            try
            {
                if (GetRawInputDeviceInfo(deviceHandle, RidiDevicename, ptr, ref size) <= 0)
                {
                    LogFootPedalDiagnostics("raw-input-deviceinfo-read-failed");
                    return true;
                }

                var name = Marshal.PtrToStringUni(ptr) ?? string.Empty;
                var normalized = NormalizeDeviceId(name);
                var matchesPath = normalized.Contains(_deviceFilter, StringComparison.OrdinalIgnoreCase)
                    || _deviceFilter.Contains(normalized, StringComparison.OrdinalIgnoreCase);

                var filterVidPid = ExtractVidPidTag(_deviceFilter);
                var matchesVidPid = !string.IsNullOrWhiteSpace(filterVidPid)
                    && normalized.Contains(filterVidPid, StringComparison.OrdinalIgnoreCase);

                var matched = matchesPath || matchesVidPid;
                if (!matched)
                {
                    LogFootPedalDiagnostics($"raw-input-filter-miss: device={normalized} filter={_deviceFilter}");
                }

                return matched;
            }
            finally
            {
                Marshal.FreeHGlobal(ptr);
            }
        }

        private static string NormalizeDeviceId(string? value)
        {
            if (string.IsNullOrWhiteSpace(value))
            {
                return string.Empty;
            }

            return value
                .ToLowerInvariant()
                .Replace("\\\\?\\", string.Empty)
                .Replace("hid#", string.Empty)
                .Replace('\\', '#')
                .Trim('#');
        }

        private static string ExtractVidPidTag(string normalizedId)
        {
            if (string.IsNullOrWhiteSpace(normalizedId))
            {
                return string.Empty;
            }

            var vidIndex = normalizedId.IndexOf("vid_", StringComparison.OrdinalIgnoreCase);
            var pidIndex = normalizedId.IndexOf("pid_", StringComparison.OrdinalIgnoreCase);
            if (vidIndex < 0 || pidIndex < 0 || pidIndex + 8 > normalizedId.Length || vidIndex + 8 > normalizedId.Length)
            {
                return string.Empty;
            }

            var vid = normalizedId.Substring(vidIndex, 8);
            var pid = normalizedId.Substring(pidIndex, 8);
            return $"{vid}&{pid}";
        }

        private static string? BuildRawInputHidSignature(byte[] report)
        {
            if (report.Length == 0)
            {
                return null;
            }

            var hasNonZero = false;
            for (var i = 0; i < report.Length; i++)
            {
                if (report[i] != 0)
                {
                    hasNonZero = true;
                    break;
                }
            }

            if (!hasNonZero)
            {
                return null;
            }

            return Convert.ToHexString(report);
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct RawInputDevice
        {
            public ushort usUsagePage;
            public ushort usUsage;
            public uint dwFlags;
            public IntPtr hwndTarget;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct RawInputHeader
        {
            public uint dwType;
            public uint dwSize;
            public IntPtr hDevice;
            public IntPtr wParam;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct RawKeyboard
        {
            public ushort MakeCode;
            public ushort Flags;
            public ushort Reserved;
            public ushort VKey;
            public uint Message;
            public uint ExtraInformation;
        }

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool RegisterRawInputDevices(RawInputDevice[] pRawInputDevices, uint uiNumDevices, uint cbSize);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern uint GetRawInputData(IntPtr hRawInput, uint uiCommand, IntPtr pData, ref uint pcbSize, uint cbSizeHeader);

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern uint GetRawInputDeviceInfo(IntPtr hDevice, uint uiCommand, IntPtr pData, ref uint pcbSize);
    }

    private sealed class FootPedalSettings
    {
        public bool Enabled { get; set; }
        public string? DevicePnpId { get; set; }
        public string? DeviceName { get; set; }
        public string? ControllerDevicePnpId { get; set; }
        public string? ControllerDeviceName { get; set; }
        public Dictionary<string, FootPedalAction> ControllerButtonActions { get; set; } = new(StringComparer.OrdinalIgnoreCase);
        public string? LeftButtonKey { get; set; }
        public string? MiddleButtonKey { get; set; }
        public string? RightButtonKey { get; set; }
        public string? LeftButtonSignature { get; set; }
        public string? MiddleButtonSignature { get; set; }
        public string? RightButtonSignature { get; set; }
        public FootPedalAction LeftButtonAction { get; set; } = FootPedalAction.ToggleRecord;
        public FootPedalAction MiddleButtonAction { get; set; } = FootPedalAction.SaveDraft;
        public FootPedalAction RightButtonAction { get; set; } = FootPedalAction.CompleteSession;

        public FootPedalSettings Clone()
        {
            return new FootPedalSettings
            {
                Enabled = Enabled,
                DevicePnpId = DevicePnpId,
                DeviceName = DeviceName,
                ControllerDevicePnpId = ControllerDevicePnpId,
                ControllerDeviceName = ControllerDeviceName,
                ControllerButtonActions = new Dictionary<string, FootPedalAction>(ControllerButtonActions, StringComparer.OrdinalIgnoreCase),
                LeftButtonKey = LeftButtonKey,
                MiddleButtonKey = MiddleButtonKey,
                RightButtonKey = RightButtonKey,
                LeftButtonSignature = LeftButtonSignature,
                MiddleButtonSignature = MiddleButtonSignature,
                RightButtonSignature = RightButtonSignature,
                LeftButtonAction = LeftButtonAction,
                MiddleButtonAction = MiddleButtonAction,
                RightButtonAction = RightButtonAction,
            };
        }
    }

    private enum PendingSyncType
    {
        CreateSession,
        RenameSession,
        SaveDraft,
        CompleteSession,
        FinalizeCompletion,
    }

    private sealed class PendingSyncOperation
    {
        public PendingSyncType Type { get; set; }
        public string SessionId { get; set; } = string.Empty;
        public string SessionName { get; set; } = string.Empty;
        public string? WavPath { get; set; }
        public int DurationSeconds { get; set; }
        public string? ExistingRecordingId { get; set; }
        public string? ExistingDraftDownloadUrl { get; set; }
        public bool MergeWithServerDraft { get; set; }
        public DateTime CreatedAtUtc { get; set; }
        public int AttemptCount { get; set; }
        public DateTime? LastAttemptUtc { get; set; }
        public string? LastError { get; set; }

        [JsonIgnore]
        public bool WasMigrated { get; set; }
    }

    public async Task<VoiceCommandExecutionResult> ExecuteVoiceCommandAsync(
        VoiceCommand command,
        CancellationToken cancellationToken = default)
    {
        VoiceCommandTelemetry.Track(
            "session-command-start",
            command,
            source: "sessions-page");

        VoiceCommandExecutionResult result;
        switch (command.Type)
        {
            case VoiceCommandType.CreateSession:
                result = await ExecuteCreateSessionCommandAsync(command, cancellationToken);
                break;
            case VoiceCommandType.OpenSession:
                result = await ExecuteOpenSessionCommandAsync(command, cancellationToken);
                break;
            case VoiceCommandType.StartRecording:
                StartButton_OnClick(this, new RoutedEventArgs());
                result = new VoiceCommandExecutionResult
                {
                    IsHandled = true,
                    IsSuccess = true,
                    Message = _isRecording ? "Recording started." : "Unable to start recording.",
                };
                break;
            case VoiceCommandType.PauseRecording:
            {
                var paused = await PauseRecordingAsync();
                result = new VoiceCommandExecutionResult
                {
                    IsHandled = true,
                    IsSuccess = paused,
                    Message = paused ? "Recording paused." : "Unable to pause recording.",
                };
                break;
            }
            case VoiceCommandType.SaveDraft:
                await SaveDraftAsync();
                result = new VoiceCommandExecutionResult
                {
                    IsHandled = true,
                    IsSuccess = string.IsNullOrWhiteSpace(ErrorText.Text),
                    Message = string.IsNullOrWhiteSpace(ErrorText.Text) ? "Draft saved." : ErrorText.Text,
                };
                break;
            case VoiceCommandType.CompleteSession:
                await CompleteSessionAsync();
                result = new VoiceCommandExecutionResult
                {
                    IsHandled = true,
                    IsSuccess = string.IsNullOrWhiteSpace(ErrorText.Text),
                    Message = string.IsNullOrWhiteSpace(ErrorText.Text)
                        ? "Session completed."
                        : ErrorText.Text,
                };
                break;
            default:
                result = new VoiceCommandExecutionResult
                {
                    IsHandled = true,
                    IsSuccess = false,
                    Message = "Command is not supported here.",
                };
                break;
        }

        VoiceCommandTelemetry.Track(
            "session-command-result",
            command,
            isSuccess: result.IsSuccess,
            source: "sessions-page",
            message: result.Message);
        return result;
    }

    private async Task<VoiceCommandExecutionResult> ExecuteCreateSessionCommandAsync(
        VoiceCommand command,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();

        var created = await CallWithAuthRetryAsync(
            token => _apiClient.CreateSessionAsync(token, cancellationToken),
            x => x.IsSuccess,
            x => x.Error,
            cancellationToken);
        if (!created.IsSuccess || created.Data is null)
        {
            return new VoiceCommandExecutionResult
            {
                IsHandled = true,
                IsSuccess = false,
                Message = string.IsNullOrWhiteSpace(created.Error)
                    ? "Failed to create a session."
                    : created.Error,
            };
        }

        await LoadSessionsAsync(selectNewest: false);
        var createdSession = _sessions.FirstOrDefault(x => x.Id == created.Data.Id);
        if (createdSession is null)
        {
            createdSession = created.Data;
            ApplySessionLockBadge(createdSession);
            _sessions.Insert(0, createdSession);
            UpsertCachedSession(createdSession);
            SaveOfflineSessions();
        }

        await OpenSessionFromCodeAsync(createdSession);

        var requestedName = (command.SessionName ?? string.Empty).Trim();
        if (!string.IsNullOrWhiteSpace(requestedName) && createdSession is not null)
        {
            var rename = await CallWithAuthRetryAsync(
                token => _apiClient.RenameSessionAsync(token, createdSession.Id, requestedName, cancellationToken),
                x => x.IsSuccess,
                x => x.Error,
                cancellationToken);
            if (rename.IsSuccess && rename.Data is not null)
            {
                createdSession.Name = rename.Data.Name;
                SessionNameBox.Text = rename.Data.Name;
                CurrentSessionText.Text = rename.Data.Name;
                SessionsListBox.Items.Refresh();
            }
        }

        var finalName = !string.IsNullOrWhiteSpace(command.SessionName)
            ? command.SessionName
            : createdSession?.Name;

        return new VoiceCommandExecutionResult
        {
            IsHandled = true,
            IsSuccess = true,
            Message = string.IsNullOrWhiteSpace(finalName)
                ? "New session created."
                : $"New session created: {finalName}.",
        };
    }

    private async Task<VoiceCommandExecutionResult> ExecuteOpenSessionCommandAsync(
        VoiceCommand command,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();

        var requested = VoiceCommandParser.NormalizeSpokenSessionName(command.SessionName ?? string.Empty);
        if (string.IsNullOrWhiteSpace(requested))
        {
            return new VoiceCommandExecutionResult
            {
                IsHandled = true,
                IsSuccess = false,
                Message = "Please say the session name to open.",
            };
        }

        await LoadSessionsAsync(selectNewest: false, silent: true);

        var target = _sessions.FirstOrDefault(s =>
            string.Equals(
                VoiceCommandParser.NormalizeSpokenSessionName(s.Name),
                requested,
                StringComparison.OrdinalIgnoreCase));

        if (target is null)
        {
            return new VoiceCommandExecutionResult
            {
                IsHandled = true,
                IsSuccess = false,
                Message = $"No session named {requested} was found.",
            };
        }

        SessionsListBox.SelectedItem = target;
        await SelectSessionAsync(target);

        return new VoiceCommandExecutionResult
        {
            IsHandled = true,
            IsSuccess = true,
            Message = $"Opened session {target.Name}.",
        };
    }
}
