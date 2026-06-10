using GrossingDesktop.Client.Models;
using Microsoft.Extensions.Configuration;

namespace GrossingDesktop.Client.Services;

public static class AppEnvironment
{
    private static readonly Lazy<DesktopConfig> ConfigLazy = new(LoadConfig);

    public static DesktopConfig Config => ConfigLazy.Value;

    private static DesktopConfig LoadConfig()
    {
        var configRoot = new ConfigurationBuilder()
            .SetBasePath(AppContext.BaseDirectory)
            .AddJsonFile("appsettings.json", optional: false, reloadOnChange: false)
            .Build();

        var config = configRoot.Get<DesktopConfig>() ?? new DesktopConfig();
        config.ApiBaseUrl = NormalizeApiBaseUrl(config.ApiBaseUrl);
        return config;
    }

    private static string NormalizeApiBaseUrl(string? raw)
    {
        var value = (raw ?? string.Empty).Trim().TrimEnd('/');
        if (string.IsNullOrWhiteSpace(value))
        {
            return "https://www.penguinscribe.com";
        }

        if (!Uri.TryCreate(value, UriKind.Absolute, out var parsed))
        {
            if (Uri.TryCreate($"https://{value}", UriKind.Absolute, out parsed))
            {
                value = parsed.ToString().TrimEnd('/');
            }
            else
            {
                return "https://www.penguinscribe.com";
            }
        }

        var host = parsed.Host.ToLowerInvariant();
        if (host == "penguinscribe.com")
        {
            return "https://www.penguinscribe.com";
        }

        if (host == "www.penguinscribe.com" && parsed.Scheme != Uri.UriSchemeHttps)
        {
            return "https://www.penguinscribe.com";
        }

        return parsed.ToString().TrimEnd('/');
    }
}
