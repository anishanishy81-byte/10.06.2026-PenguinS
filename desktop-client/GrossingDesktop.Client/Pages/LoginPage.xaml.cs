using System.Windows;
using System.Windows.Controls;
using System.IO;
using GrossingDesktop.Client.Models;
using GrossingDesktop.Client.Services;

namespace GrossingDesktop.Client.Pages;

public partial class LoginPage : Page
{
    private readonly MachineActivationState _activationState;
    private readonly FirebaseAuthService _firebaseAuthService = new();
    private readonly ApiClient _apiClient = new();

    public LoginPage(MachineActivationState activationState)
    {
        _activationState = activationState;
        InitializeComponent();

        MachineInfoText.Text =
            $"Machine: {_activationState.MachineName ?? _activationState.MachineCode}\n" +
            $"Tenant: {_activationState.TenantName ?? "N/A"}\n" +
            $"Device: {_activationState.DeviceName}";
    }

    private async void SignInButton_OnClick(object sender, RoutedEventArgs e)
    {
        if (!RuntimeProtectionService.IsEnvironmentSafe())
        {
            MessageBox.Show(
                "Security policy violation detected. Debuggers or tampering tools are not allowed.",
                "Security Blocked",
                MessageBoxButton.OK,
                MessageBoxImage.Error
            );
            Application.Current.Shutdown();
            return;
        }

        var email = EmailBox.Text.Trim();
        var password = PasswordBox.Password;

        if (string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(password))
        {
            StatusText.Text = "Email and password are required.";
            return;
        }

        try
        {
            var activationStateReady = await EnsureActivationIdentityReadyAsync();
            if (!activationStateReady.IsSuccess)
            {
                StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
                StatusText.Text = $"Activation data is incomplete: {activationStateReady.Error}";
                return;
            }

            SignInButton.IsEnabled = false;
            StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#93C5FD"));
            StatusText.Text = "Validating machine activation...";

            var validateResult = await _apiClient.ValidateActivationAsync(new ActivationValidateRequest
            {
                MachineCode = _activationState.MachineCode,
                LicenseKey = _activationState.LicenseKey,
                FingerprintHash = _activationState.FingerprintHash,
                FingerprintComponents = _activationState.FingerprintComponents,
                DesktopSessionToken = DesktopSessionStore.GetActiveToken() ?? string.Empty,
                DesktopVersion = "0.1.0",
            });

            if (!validateResult.IsSuccess)
            {
                StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
                StatusText.Text = $"Activation validation failed: {validateResult.Error}";
                return;
            }

            StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#93C5FD"));
            StatusText.Text = "Signing in with Firebase...";

            var loginResult = await _firebaseAuthService.SignInAsync(email, password);
            if (!loginResult.IsSuccess)
            {
                StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
                StatusText.Text = $"Login failed: {loginResult.Error}";
                return;
            }

            var idToken = (loginResult.Data?.IdToken ?? string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(idToken))
            {
                StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
                StatusText.Text = "Login failed: Firebase token was missing. Please try again.";
                return;
            }

            StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#93C5FD"));
            StatusText.Text = "Requesting challenge...";

            var challengeResult = await _apiClient.RequestLoginChallengeAsync(
                DeviceAttestationService.CreateChallengeRequest(_activationState)
            );

            if (!challengeResult.IsSuccess && IsChallengeRequestMissingFieldsError(challengeResult.Error))
            {
                var repairedState = await EnsureActivationIdentityReadyAsync();
                if (repairedState.IsSuccess)
                {
                    challengeResult = await _apiClient.RequestLoginChallengeAsync(
                        DeviceAttestationService.CreateChallengeRequest(_activationState)
                    );
                }
            }

            if (!challengeResult.IsSuccess)
            {
                StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
                StatusText.Text = $"Challenge request failed: {challengeResult.Error}";
                return;
            }

            var challengeId = challengeResult.Data?.ChallengeId ?? string.Empty;
            var challenge = challengeResult.Data?.Challenge ?? string.Empty;
            if (string.IsNullOrWhiteSpace(challengeId) || string.IsNullOrWhiteSpace(challenge))
            {
                StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
                StatusText.Text = "Challenge response was invalid.";
                return;
            }

            string challengeSignature;
            try
            {
                challengeSignature = DeviceAttestationService.SignChallenge(_activationState, challenge);
            }
            catch (Exception signEx)
            {
                StatusText.Text = "Recovering secure device key...";
                var recovered = await RecoverDeviceKeyRegistrationAsync(signEx.Message);
                if (!recovered.IsSuccess)
                {
                    StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
                    StatusText.Text = $"Sign in failed: {recovered.Error}";
                    return;
                }

                var retryChallenge = await _apiClient.RequestLoginChallengeAsync(
                    DeviceAttestationService.CreateChallengeRequest(_activationState)
                );
                if (!retryChallenge.IsSuccess)
                {
                    StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
                    StatusText.Text = $"Challenge request failed after key recovery: {retryChallenge.Error}";
                    return;
                }

                challengeId = retryChallenge.Data?.ChallengeId ?? string.Empty;
                challenge = retryChallenge.Data?.Challenge ?? string.Empty;
                if (string.IsNullOrWhiteSpace(challengeId) || string.IsNullOrWhiteSpace(challenge))
                {
                    StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
                    StatusText.Text = "Challenge response was invalid after key recovery.";
                    return;
                }

                try
                {
                    challengeSignature = DeviceAttestationService.SignChallenge(_activationState, challenge);
                }
                catch (Exception retrySignEx)
                {
                    StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
                    StatusText.Text = $"Sign in failed: device signing failed after recovery: {retrySignEx.Message}";
                    return;
                }
            }

            StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#93C5FD"));
            StatusText.Text = "Authorizing desktop user...";

            if (string.IsNullOrWhiteSpace(_activationState.MachineCode)
                || string.IsNullOrWhiteSpace(_activationState.LicenseKey)
                || string.IsNullOrWhiteSpace(_activationState.FingerprintHash)
                || string.IsNullOrWhiteSpace(challengeId)
                || string.IsNullOrWhiteSpace(challengeSignature))
            {
                StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
                StatusText.Text = "Desktop access denied: required login identity fields are missing. Please reactivate this machine.";
                LogLoginFailure(
                    "authorize-missing-fields",
                    $"machineCode={MaskValue(_activationState.MachineCode)}; licenseKey={MaskValue(_activationState.LicenseKey)}; fingerprint={MaskValue(_activationState.FingerprintHash)}; challengeId={MaskValue(challengeId)}; challengeSignature={MaskValue(challengeSignature)}; idToken={MaskValue(idToken)}"
                );
                return;
            }

            var serverAuthResult = await _apiClient.AuthorizeDesktopLoginAsync(new DesktopServerLoginRequest
            {
                MachineCode = _activationState.MachineCode,
                LicenseKey = _activationState.LicenseKey,
                FingerprintHash = _activationState.FingerprintHash,
                FingerprintComponents = _activationState.FingerprintComponents,
                IdToken = idToken,
                ChallengeId = challengeId,
                ChallengeSignature = challengeSignature,
                DesktopVersion = "0.1.0",
            });

            if (!serverAuthResult.IsSuccess && IsDeviceKeyAuthorizationError(serverAuthResult.Error))
            {
                StatusText.Text = "Refreshing device registration and retrying authorization...";
                var recovered = await RecoverDeviceKeyRegistrationAsync(serverAuthResult.Error);
                if (recovered.IsSuccess)
                {
                    var retryChallenge = await _apiClient.RequestLoginChallengeAsync(
                        DeviceAttestationService.CreateChallengeRequest(_activationState)
                    );

                    if (retryChallenge.IsSuccess)
                    {
                        var retryChallengeId = retryChallenge.Data?.ChallengeId ?? string.Empty;
                        var retryChallengeValue = retryChallenge.Data?.Challenge ?? string.Empty;

                        if (!string.IsNullOrWhiteSpace(retryChallengeId) && !string.IsNullOrWhiteSpace(retryChallengeValue))
                        {
                            try
                            {
                                var retrySignature = DeviceAttestationService.SignChallenge(_activationState, retryChallengeValue);
                                serverAuthResult = await _apiClient.AuthorizeDesktopLoginAsync(new DesktopServerLoginRequest
                                {
                                    MachineCode = _activationState.MachineCode,
                                    LicenseKey = _activationState.LicenseKey,
                                    FingerprintHash = _activationState.FingerprintHash,
                                    FingerprintComponents = _activationState.FingerprintComponents,
                                    IdToken = idToken,
                                    ChallengeId = retryChallengeId,
                                    ChallengeSignature = retrySignature,
                                    DesktopVersion = "0.1.0",
                                });
                            }
                            catch (Exception retrySignEx)
                            {
                                LogLoginFailure("authorize-retry-sign-failed", retrySignEx.Message, retrySignEx);
                            }
                        }
                    }
                    else
                    {
                        LogLoginFailure("authorize-retry-challenge-failed", retryChallenge.Error);
                    }
                }
                else
                {
                    LogLoginFailure("authorize-recovery-failed", recovered.Error);
                }
            }

            if (!serverAuthResult.IsSuccess)
            {
                StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
                StatusText.Text = $"Desktop access denied: {serverAuthResult.Error}";
                return;
            }

            DesktopSessionStore.Set(
                serverAuthResult.Data?.DesktopSession?.Token,
                serverAuthResult.Data?.DesktopSession?.ExpiresAt
            );

            try
            {
                await DesktopAuthStateStore.SaveAsync(new DesktopAuthState
                {
                    MachineCode = _activationState.MachineCode,
                    Email = loginResult.Data?.Email ?? email,
                    IdToken = idToken,
                    RefreshToken = loginResult.Data?.RefreshToken ?? string.Empty,
                    SavedAtUtc = DateTimeOffset.UtcNow,
                });
            }
            catch (Exception persistEx)
            {
                LogLoginFailure("persist-auth-warning", persistEx.Message, persistEx);
            }

            var desktopAccess = serverAuthResult.Data?.Profile?.DesktopAccess;
            var canAccessSessions = desktopAccess?.Sessions ?? true;
            if (!canAccessSessions)
            {
                StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
                StatusText.Text = "Desktop access denied: sessions feature is disabled for this machine/user.";
                DesktopFeatureAccessStore.Reset();
                DesktopSessionStore.Clear();
                await DesktopAuthStateStore.ClearAsync();
                return;
            }

            DesktopFeatureAccessStore.Set(desktopAccess);

            try
            {
                NavigationService?.Navigate(new SessionsPage(_activationState, loginResult.Data?.Email ?? email, idToken));
            }
            catch (Exception sessionInitEx)
            {
                LogLoginFailure("sessions-init-failed", sessionInitEx.Message, sessionInitEx);
                StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
                StatusText.Text = $"Signed in, but failed to open desktop sessions: {sessionInitEx.Message}";
                return;
            }
        }
        catch (Exception ex)
        {
            LogLoginFailure("sign-in-catch", ex.Message, ex);
            StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
            StatusText.Text = $"Sign in failed: {ex.Message}";
        }
        finally
        {
            SignInButton.IsEnabled = true;
        }
    }

    private async Task EnsureDeviceKeyPairReadyAsync()
    {
        if (!string.IsNullOrWhiteSpace(_activationState.DevicePublicKeyPem) && !string.IsNullOrWhiteSpace(_activationState.DevicePrivateKeyPem))
        {
            return;
        }

        DeviceAttestationService.EnsureDeviceKeyPair(_activationState);
        await TryPersistActivationStateAsync();
    }

    private async Task<(bool IsSuccess, string Error)> EnsureActivationIdentityReadyAsync()
    {
        var changed = false;

        _activationState.MachineCode = (_activationState.MachineCode ?? string.Empty).Trim();
        _activationState.LicenseKey = (_activationState.LicenseKey ?? string.Empty).Trim();
        _activationState.FingerprintHash = (_activationState.FingerprintHash ?? string.Empty).Trim();
        _activationState.FingerprintSummary = (_activationState.FingerprintSummary ?? string.Empty).Trim();

        if (string.IsNullOrWhiteSpace(_activationState.MachineCode)
            || string.IsNullOrWhiteSpace(_activationState.LicenseKey)
            || string.IsNullOrWhiteSpace(_activationState.FingerprintHash))
        {
            var persisted = await ActivationStateStore.LoadAsync();
            if (persisted is not null)
            {
                if (string.IsNullOrWhiteSpace(_activationState.MachineCode) && !string.IsNullOrWhiteSpace(persisted.MachineCode))
                {
                    _activationState.MachineCode = persisted.MachineCode.Trim();
                    changed = true;
                }

                if (string.IsNullOrWhiteSpace(_activationState.LicenseKey) && !string.IsNullOrWhiteSpace(persisted.LicenseKey))
                {
                    _activationState.LicenseKey = persisted.LicenseKey.Trim();
                    changed = true;
                }

                if (string.IsNullOrWhiteSpace(_activationState.FingerprintHash) && !string.IsNullOrWhiteSpace(persisted.FingerprintHash))
                {
                    _activationState.FingerprintHash = persisted.FingerprintHash.Trim();
                    changed = true;
                }

                if (!HasFingerprintComponents(_activationState.FingerprintComponents)
                    && HasFingerprintComponents(persisted.FingerprintComponents))
                {
                    _activationState.FingerprintComponents = persisted.FingerprintComponents;
                    changed = true;
                }

                if (string.IsNullOrWhiteSpace(_activationState.FingerprintSummary) && !string.IsNullOrWhiteSpace(persisted.FingerprintSummary))
                {
                    _activationState.FingerprintSummary = persisted.FingerprintSummary.Trim();
                    changed = true;
                }

                if (string.IsNullOrWhiteSpace(_activationState.DeviceName) && !string.IsNullOrWhiteSpace(persisted.DeviceName))
                {
                    _activationState.DeviceName = persisted.DeviceName.Trim();
                    changed = true;
                }
            }
        }

        if (string.IsNullOrWhiteSpace(_activationState.DeviceName))
        {
            _activationState.DeviceName = Environment.MachineName;
            changed = true;
        }

        if (string.IsNullOrWhiteSpace(_activationState.FingerprintHash) || !HasFingerprintComponents(_activationState.FingerprintComponents))
        {
            var (fingerprintHash, fingerprintSummary, fingerprintComponents) = MachineFingerprintService.BuildFingerprint();
            _activationState.FingerprintHash = fingerprintHash;
            _activationState.FingerprintSummary = fingerprintSummary;
            _activationState.FingerprintComponents = fingerprintComponents;
            changed = true;
        }

        if (string.IsNullOrWhiteSpace(_activationState.MachineCode) || string.IsNullOrWhiteSpace(_activationState.LicenseKey))
        {
            return (false, "Machine code or license key is missing. Please reactivate this desktop machine.");
        }

        await EnsureDeviceKeyPairReadyAsync();

        if (changed)
        {
            await TryPersistActivationStateAsync();
        }

        return (true, string.Empty);
    }

    private async Task<(bool IsSuccess, string Error)> RecoverDeviceKeyRegistrationAsync(string initialError)
    {
        try
        {
            _activationState.DevicePublicKeyPem = string.Empty;
            _activationState.DevicePrivateKeyPem = string.Empty;
            DeviceAttestationService.EnsureDeviceKeyPair(_activationState);

            if (string.IsNullOrWhiteSpace(_activationState.FingerprintHash) || _activationState.FingerprintComponents is null)
            {
                var (fingerprintHash, fingerprintSummary, fingerprintComponents) = MachineFingerprintService.BuildFingerprint();
                _activationState.FingerprintHash = fingerprintHash;
                _activationState.FingerprintSummary = fingerprintSummary;
                _activationState.FingerprintComponents = fingerprintComponents;
            }

            var activationResult = await _apiClient.ActivateAsync(new ActivationRequest
            {
                MachineCode = _activationState.MachineCode,
                LicenseKey = _activationState.LicenseKey,
                FingerprintHash = _activationState.FingerprintHash,
                FingerprintSummary = string.IsNullOrWhiteSpace(_activationState.FingerprintSummary)
                    ? _activationState.FingerprintHash
                    : _activationState.FingerprintSummary,
                FingerprintComponents = _activationState.FingerprintComponents,
                DevicePublicKeyPem = _activationState.DevicePublicKeyPem,
                DeviceName = string.IsNullOrWhiteSpace(_activationState.DeviceName) ? Environment.MachineName : _activationState.DeviceName,
                DesktopVersion = "0.1.0",
            });

            if (!activationResult.IsSuccess)
            {
                LogLoginFailure("key-recovery-activation-failed", activationResult.Error);
                return (false, $"device key recovery failed ({initialError}); activation update failed: {activationResult.Error}");
            }

            _activationState.MachineName = activationResult.Data?.Machine?.MachineName ?? _activationState.MachineName;
            _activationState.TenantName = activationResult.Data?.Machine?.TenantName ?? _activationState.TenantName;
            await TryPersistActivationStateAsync();
            return (true, string.Empty);
        }
        catch (Exception ex)
        {
            LogLoginFailure("key-recovery-exception", ex.Message, ex);
            return (false, $"device key recovery failed ({initialError}); {ex.Message}");
        }
    }

    private async Task TryPersistActivationStateAsync()
    {
        try
        {
            await ActivationStateStore.SaveAsync(_activationState);
        }
        catch (Exception persistEx)
        {
            // Do not block login on local persistence limitations.
            System.Diagnostics.Debug.WriteLine($"Activation state persistence warning: {persistEx.Message}");
            LogLoginFailure("persist-warning", persistEx.Message, persistEx);
        }
    }

    private static bool IsDeviceKeyAuthorizationError(string? error)
    {
        if (string.IsNullOrWhiteSpace(error))
        {
            return false;
        }

        var text = error.ToLowerInvariant();
        return text.Contains("challenge signature")
            || text.Contains("challenge verification")
            || text.Contains("device attestation key")
            || text.Contains("challenge does not match this device");
    }

    private static bool IsChallengeRequestMissingFieldsError(string? error)
    {
        if (string.IsNullOrWhiteSpace(error))
        {
            return false;
        }

        var text = error.ToLowerInvariant();
        var mentionsMachineCode = text.Contains("machinecode") || text.Contains("machine code");
        var mentionsFingerprint = text.Contains("fingerprinthash") || text.Contains("fingerprint hash");
        return text.Contains("required") && (mentionsMachineCode || mentionsFingerprint);
    }

    private static bool HasFingerprintComponents(FingerprintComponents? components)
    {
        if (components is null)
        {
            return false;
        }

        return !string.IsNullOrWhiteSpace(components.MotherboardHash)
            && !string.IsNullOrWhiteSpace(components.CpuHash)
            && !string.IsNullOrWhiteSpace(components.DiskHash);
    }

    private static void LogLoginFailure(string stage, string message, Exception? exception = null)
    {
        try
        {
            var root = Path.Combine(Path.GetTempPath(), "PenguinScribe", "logs");
            Directory.CreateDirectory(root);
            var path = Path.Combine(root, "desktop-login.log");
            var line =
                $"{DateTime.UtcNow:O} | stage={stage} | message={message}" +
                (exception is null ? string.Empty : $" | type={exception.GetType().FullName} | stack={exception.StackTrace}");
            File.AppendAllLines(path, new[] { line });
        }
        catch
        {
            // Logging must never interfere with login flow.
        }
    }

    private static string MaskValue(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return "missing";
        }

        var trimmed = value.Trim();
        if (trimmed.Length <= 8)
        {
            return "present";
        }

        return $"present({trimmed.Length})";
    }
}
