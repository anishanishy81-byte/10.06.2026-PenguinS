using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;
using GrossingDesktop.Client.Models;
using GrossingDesktop.Client.Services;

namespace GrossingDesktop.Client.Pages;

public partial class HomePage : Page
{
    private readonly MachineActivationState _activationState;
    private readonly ApiClient _apiClient = new();
    private readonly DispatcherTimer _machineValidationTimer;
    private bool _isCheckingMachine;

    public HomePage(MachineActivationState activationState, string signedInEmail)
    {
        _activationState = activationState;
        InitializeComponent();

        WelcomeText.Text =
            $"Signed in as: {signedInEmail}\n" +
            $"Machine: {activationState.MachineName ?? activationState.MachineCode}\n" +
            $"Tenant: {activationState.TenantName ?? "N/A"}";

        _machineValidationTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromSeconds(20),
        };
        _machineValidationTimer.Tick += MachineValidationTimerOnTick;

        Loaded += HomePageLoaded;
        Unloaded += HomePageUnloaded;
    }

    private async void HomePageLoaded(object sender, RoutedEventArgs e)
    {
        _machineValidationTimer.Start();
        await ValidateMachineStillActiveAsync();
    }

    private void HomePageUnloaded(object sender, RoutedEventArgs e)
    {
        _machineValidationTimer.Stop();
    }

    private async void MachineValidationTimerOnTick(object? sender, EventArgs e)
    {
        await ValidateMachineStillActiveAsync();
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
            catch
            {
                // Keep current page active during transient offline/network failures.
                return;
            }

            if (result.IsSuccess)
            {
                return;
            }

            var errorText = (result.Error ?? string.Empty).ToLowerInvariant();
            var shouldForceLogout =
                errorText.Contains("deactivated")
                || errorText.Contains("invalid machine code")
                || errorText.Contains("invalid machine code or license")
                || errorText.Contains("already bound to another device")
                || errorText.Contains("desktop session revoked")
                || errorText.Contains("desktop session not found");

            if (!shouldForceLogout)
            {
                return;
            }

            _machineValidationTimer.Stop();
            MessageBox.Show(
                $"Machine session ended: {result.Error}\n\nYou have been logged out.",
                "Machine Access Revoked",
                MessageBoxButton.OK,
                MessageBoxImage.Warning
            );

            DesktopSessionStore.Clear();
            NavigationService?.Navigate(new ActivationPage());
        }
        finally
        {
            _isCheckingMachine = false;
        }
    }
}
