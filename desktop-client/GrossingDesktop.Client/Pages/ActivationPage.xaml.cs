using System.Windows;
using System.Windows.Controls;
using System.Net.Http;
using GrossingDesktop.Client.Models;
using GrossingDesktop.Client.Services;

namespace GrossingDesktop.Client.Pages;

public partial class ActivationPage : Page
{
    private readonly ApiClient _apiClient = new();
    private readonly FirebaseAuthService _firebaseAuthService = new();

    public ActivationPage()
    {
        InitializeComponent();

        var (fingerprintHash, fingerprintSummary, _) = MachineFingerprintService.BuildFingerprint();
        DeviceSummaryText.Text = $"{Environment.MachineName}\n{fingerprintSummary}\nFP: {fingerprintHash[..12]}...";

        _ = TryAutoContinueAsync();
    }

    private async Task TryAutoContinueAsync()
    {
        var state = await ActivationStateStore.LoadAsync();
        if (state is null)
        {
            return;
        }

        var updatedState = false;
        var normalizedMachineCode = (state.MachineCode ?? string.Empty).Trim();
        var normalizedLicenseKey = (state.LicenseKey ?? string.Empty).Trim();
        var normalizedFingerprintHash = (state.FingerprintHash ?? string.Empty).Trim();
        if (!string.Equals(state.MachineCode, normalizedMachineCode, StringComparison.Ordinal)
            || !string.Equals(state.LicenseKey, normalizedLicenseKey, StringComparison.Ordinal)
            || !string.Equals(state.FingerprintHash, normalizedFingerprintHash, StringComparison.Ordinal))
        {
            state.MachineCode = normalizedMachineCode;
            state.LicenseKey = normalizedLicenseKey;
            state.FingerprintHash = normalizedFingerprintHash;
            updatedState = true;
        }

        if (string.IsNullOrWhiteSpace(state.DevicePublicKeyPem) || string.IsNullOrWhiteSpace(state.DevicePrivateKeyPem))
        {
            DeviceAttestationService.EnsureDeviceKeyPair(state);
            updatedState = true;
        }

        if (updatedState)
        {
            try
            {
                await ActivationStateStore.SaveAsync(state);
            }
            catch (Exception persistEx)
            {
                StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FBBF24"));
                StatusText.Text = $"Activation state persistence warning: {persistEx.Message}";
            }
        }

        StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#93C5FD"));
        StatusText.Text = "Existing activation state found. Verifying...";

        var request = new ActivationValidateRequest
        {
            MachineCode = state.MachineCode ?? string.Empty,
            LicenseKey = state.LicenseKey ?? string.Empty,
            FingerprintHash = state.FingerprintHash ?? string.Empty,
            FingerprintComponents = state.FingerprintComponents,
            DesktopSessionToken = DesktopSessionStore.GetActiveToken() ?? string.Empty,
            DesktopVersion = "0.1.0",
        };

        var result = await _apiClient.ValidateActivationAsync(request);
        if (result.IsSuccess)
        {
            var authState = await DesktopAuthStateStore.LoadAsync();
            if (authState is not null &&
                !string.IsNullOrWhiteSpace(authState.MachineCode) &&
                string.Equals(authState.MachineCode, state.MachineCode, StringComparison.OrdinalIgnoreCase))
            {
                var idToken = (authState.IdToken ?? string.Empty).Trim();
                var refreshToken = (authState.RefreshToken ?? string.Empty).Trim();

                if (!string.IsNullOrWhiteSpace(refreshToken))
                {
                    var refresh = await _firebaseAuthService.RefreshIdTokenAsync(refreshToken);
                    if (refresh.IsSuccess && refresh.Data is not null)
                    {
                        idToken = (refresh.Data.IdToken ?? string.Empty).Trim();
                        authState.IdToken = idToken;
                        authState.RefreshToken = string.IsNullOrWhiteSpace(refresh.Data.RefreshToken)
                            ? refreshToken
                            : refresh.Data.RefreshToken.Trim();
                        authState.SavedAtUtc = DateTimeOffset.UtcNow;

                        try
                        {
                            await DesktopAuthStateStore.SaveAsync(authState);
                        }
                        catch
                        {
                            // Non-fatal: user can still continue with in-memory tokens.
                        }
                    }
                }

                if (!string.IsNullOrWhiteSpace(idToken))
                {
                    var signedInEmail = string.IsNullOrWhiteSpace(authState.Email)
                        ? "Desktop user"
                        : authState.Email;
                    NavigationService?.Navigate(new SessionsPage(state, signedInEmail, idToken));
                    return;
                }
            }

            NavigationService?.Navigate(new LoginPage(state));
            return;
        }

        if (ShouldClearStoredActivation(result.Error))
        {
            await ClearStoredActivationStateAsync();
            StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FBBF24"));
            StatusText.Text = "Stored activation is no longer valid and has been cleared. Please activate this machine again.";
            return;
        }

        StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
        StatusText.Text = $"Stored activation invalid: {result.Error}";
    }

    private static bool ShouldClearStoredActivation(string? error)
    {
        if (string.IsNullOrWhiteSpace(error))
        {
            return false;
        }

        return error.Contains("Invalid machine code or license", StringComparison.OrdinalIgnoreCase)
            || error.Contains("Machine is not activated yet", StringComparison.OrdinalIgnoreCase)
            || error.Contains("Machine is deactivated", StringComparison.OrdinalIgnoreCase)
            || error.Contains("already bound to another device", StringComparison.OrdinalIgnoreCase)
            || error.Contains("Request failed with status 404", StringComparison.OrdinalIgnoreCase)
            || error.Contains("Not Found", StringComparison.OrdinalIgnoreCase)
            || error.Contains("Cannot POST /api/desktop/activation/validate", StringComparison.OrdinalIgnoreCase);
    }

    private static async Task ClearStoredActivationStateAsync()
    {
        await ActivationStateStore.ClearAsync();
        DesktopSessionStore.Clear();
        await DesktopAuthStateStore.ClearAsync();
    }

    private async void ActivateButton_OnClick(object sender, RoutedEventArgs e)
    {
        var machineCode = MachineCodeBox.Text.Trim();
        var licenseKey = LicenseKeyBox.Text.Trim();

        if (string.IsNullOrWhiteSpace(machineCode) || string.IsNullOrWhiteSpace(licenseKey))
        {
            StatusText.Text = "Machine code and license key are required.";
            return;
        }

        try
        {
            ActivateButton.IsEnabled = false;
            StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#93C5FD"));
            StatusText.Text = "Activating machine...";

            var (fingerprintHash, fingerprintSummary, fingerprintComponents) = MachineFingerprintService.BuildFingerprint();
            var pendingState = new MachineActivationState
            {
                MachineCode = machineCode,
                LicenseKey = licenseKey,
                FingerprintHash = fingerprintHash,
                FingerprintSummary = fingerprintSummary,
                FingerprintComponents = fingerprintComponents,
                DeviceName = Environment.MachineName,
            };
            DeviceAttestationService.EnsureDeviceKeyPair(pendingState);

            var request = new ActivationRequest
            {
                MachineCode = machineCode,
                LicenseKey = licenseKey,
                FingerprintHash = fingerprintHash,
                FingerprintSummary = fingerprintSummary,
                FingerprintComponents = fingerprintComponents,
                DevicePublicKeyPem = pendingState.DevicePublicKeyPem,
                DeviceName = Environment.MachineName,
                DesktopVersion = "0.1.0",
            };

            var result = await _apiClient.ActivateAsync(request);
            if (!result.IsSuccess)
            {
                StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
                StatusText.Text = result.Error;
                return;
            }

            var state = new MachineActivationState
            {
                MachineCode = machineCode,
                LicenseKey = licenseKey,
                FingerprintHash = fingerprintHash,
                FingerprintSummary = fingerprintSummary,
                FingerprintComponents = fingerprintComponents,
                DevicePublicKeyPem = pendingState.DevicePublicKeyPem,
                DevicePrivateKeyPem = pendingState.DevicePrivateKeyPem,
                DeviceName = Environment.MachineName,
                TenantName = result.Data?.Machine?.TenantName,
                MachineName = result.Data?.Machine?.MachineName,
            };

            try
            {
                await ActivationStateStore.SaveAsync(state);
            }
            catch (Exception persistEx)
            {
                // Allow login continuation even if local persistence is unavailable on this profile.
                System.Diagnostics.Debug.WriteLine($"Activation state persistence warning: {persistEx.Message}");
            }

            StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#86EFAC"));
            StatusText.Text = "Activation successful. Redirecting to login...";

            NavigationService?.Navigate(new LoginPage(state));
        }
        catch (Exception ex)
        {
            StatusText.Foreground = new System.Windows.Media.SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString("#FCA5A5"));
            StatusText.Text = BuildActivationErrorMessage(ex);
        }
        finally
        {
            ActivateButton.IsEnabled = true;
        }
    }

    private static string BuildActivationErrorMessage(Exception ex)
    {
        var baseMessage = ex.Message?.Trim();
        var innerMessage = ex.InnerException?.Message?.Trim();

        if (ex is HttpRequestException httpEx
            && !string.IsNullOrWhiteSpace(baseMessage)
            && baseMessage.Contains("ssl connection could not be established", StringComparison.OrdinalIgnoreCase))
        {
            var detail = !string.IsNullOrWhiteSpace(innerMessage) ? $" ({innerMessage})" : string.Empty;
            return "Activation failed: Secure connection to the server could not be established"
                + detail
                + ". Install the latest desktop build, verify system date/time, and check whether antivirus/proxy SSL inspection is enabled.";
        }

        if (!string.IsNullOrWhiteSpace(innerMessage) && !string.Equals(baseMessage, innerMessage, StringComparison.OrdinalIgnoreCase))
        {
            return $"Activation failed: {baseMessage} ({innerMessage})";
        }

        return $"Activation failed: {baseMessage}";
    }
}
