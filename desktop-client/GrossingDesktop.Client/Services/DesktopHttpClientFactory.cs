using System.Net.Http;
using System.Security.Cryptography.X509Certificates;

namespace GrossingDesktop.Client.Services;

public static class DesktopHttpClientFactory
{
    private static readonly TimeSpan DesktopHttpTimeout = TimeSpan.FromMinutes(30);

    public static HttpClient Create()
    {
        var handler = new HttpClientHandler();
        handler.ServerCertificateCustomValidationCallback = ValidateCertificate;

        return new HttpClient(handler)
        {
            BaseAddress = new Uri(AppEnvironment.Config.ApiBaseUrl),
            Timeout = DesktopHttpTimeout,
        };
    }

    public static HttpClient CreateWithoutBaseAddress()
    {
        var handler = new HttpClientHandler();
        handler.ServerCertificateCustomValidationCallback = ValidateCertificate;
        return new HttpClient(handler)
        {
            Timeout = DesktopHttpTimeout,
        };
    }

    private static bool ValidateCertificate(
        HttpRequestMessage request,
        X509Certificate2? cert,
        X509Chain? _chain,
        System.Net.Security.SslPolicyErrors errors)
    {
        var host = request.RequestUri?.Host ?? string.Empty;
        var isLocal = host.Equals("localhost", StringComparison.OrdinalIgnoreCase)
            || host.Equals("127.0.0.1", StringComparison.OrdinalIgnoreCase);

        if (isLocal && AppEnvironment.Config.AllowUnpinnedLocalhost)
        {
            return true;
        }

        if (errors != System.Net.Security.SslPolicyErrors.None)
        {
            return false;
        }

        if (!IsApiHost(host))
        {
            // Only pin the Penguin Scribe API host; allow other HTTPS hosts (e.g. Firebase)
            // to use standard platform trust validation.
            return true;
        }

        var configuredPins = AppEnvironment.Config.PinnedCertThumbprints;
        if (configuredPins is null || configuredPins.Length == 0)
        {
            return true;
        }

        if (cert is null)
        {
            return false;
        }

        var certThumbprint = NormalizeThumbprint(cert.Thumbprint);
        foreach (var pin in configuredPins)
        {
            if (NormalizeThumbprint(pin) == certThumbprint)
            {
                return true;
            }
        }

        return false;
    }

    private static bool IsApiHost(string requestHost)
    {
        if (!Uri.TryCreate(AppEnvironment.Config.ApiBaseUrl, UriKind.Absolute, out var apiUri))
        {
            return false;
        }

        return string.Equals(
            requestHost,
            apiUri.Host,
            StringComparison.OrdinalIgnoreCase
        );
    }

    private static string NormalizeThumbprint(string? value)
    {
        return (value ?? string.Empty)
            .Replace(" ", string.Empty, StringComparison.Ordinal)
            .ToUpperInvariant();
    }
}
