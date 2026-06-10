using System.Windows;
using System.ComponentModel;
using GrossingDesktop.Client.Pages;

namespace GrossingDesktop.Client;

public partial class MainWindow : Window
{
    private bool _allowClose;

    public MainWindow()
    {
        InitializeComponent();
        Closing += MainWindowOnClosing;
        RootFrame.Navigate(new ActivationPage());
    }

    private async void MainWindowOnClosing(object? sender, CancelEventArgs e)
    {
        if (_allowClose)
        {
            return;
        }

        if (RootFrame.Content is not SessionsPage sessionsPage)
        {
            return;
        }

        e.Cancel = true;
        var canClose = await sessionsPage.PrepareForApplicationCloseAsync();
        if (!canClose)
        {
            return;
        }

        _allowClose = true;
        Application.Current.Shutdown();
    }
}
