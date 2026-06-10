using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using GrossingDesktop.Client.Models;

namespace GrossingDesktop.Client.Services;

public sealed class FirebaseAuthService
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
    };

    private readonly HttpClient _httpClient;

    public FirebaseAuthService(HttpClient? httpClient = null)
    {
        _httpClient = httpClient ?? DesktopHttpClientFactory.CreateWithoutBaseAddress();
    }

    public async Task<(bool IsSuccess, FirebaseSignInResponse? Data, string Error)> SignInAsync(
        string email,
        string password,
        CancellationToken cancellationToken = default)
    {
        var apiKey = AppEnvironment.Config.FirebaseApiKey;
        if (string.IsNullOrWhiteSpace(apiKey) || apiKey.StartsWith("REPLACE_WITH_", StringComparison.OrdinalIgnoreCase))
        {
            return (false, null, "FirebaseApiKey is not configured in appsettings.json");
        }

        var url = $"https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key={Uri.EscapeDataString(apiKey)}";
        var body = new
        {
            email,
            password,
            returnSecureToken = true,
        };

        using var response = await _httpClient.PostAsJsonAsync(url, body, cancellationToken);
        if (response.IsSuccessStatusCode)
        {
            var raw = await response.Content.ReadAsStringAsync(cancellationToken);
            FirebaseSignInResponse? payload;
            try
            {
                payload = JsonSerializer.Deserialize<FirebaseSignInResponse>(raw, JsonOptions);
            }
            catch (JsonException)
            {
                return (false, null, BuildUnexpectedResponseError(raw, (int)response.StatusCode));
            }

            var idToken = (payload?.IdToken ?? string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(idToken))
            {
                return (false, null, "Firebase sign-in response did not include idToken.");
            }

            return (true, payload, string.Empty);
        }

        var errorRaw = await response.Content.ReadAsStringAsync(cancellationToken);
        FirebaseSignInErrorEnvelope? errorEnvelope = null;
        try
        {
            errorEnvelope = JsonSerializer.Deserialize<FirebaseSignInErrorEnvelope>(errorRaw, JsonOptions);
        }
        catch (JsonException)
        {
            // Fall back to a clearer non-JSON error message below.
        }

        var error = errorEnvelope?.Error?.Message;
        if (string.IsNullOrWhiteSpace(error))
        {
            error = BuildUnexpectedResponseError(errorRaw, (int)response.StatusCode);
        }

        return (false, null, error);
    }

    public async Task<(bool IsSuccess, FirebaseSignInResponse? Data, string Error)> RefreshIdTokenAsync(
        string refreshToken,
        CancellationToken cancellationToken = default)
    {
        refreshToken = (refreshToken ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(refreshToken))
        {
            return (false, null, "Refresh token is missing.");
        }

        var apiKey = AppEnvironment.Config.FirebaseApiKey;
        if (string.IsNullOrWhiteSpace(apiKey) || apiKey.StartsWith("REPLACE_WITH_", StringComparison.OrdinalIgnoreCase))
        {
            return (false, null, "FirebaseApiKey is not configured in appsettings.json");
        }

        var url = $"https://securetoken.googleapis.com/v1/token?key={Uri.EscapeDataString(apiKey)}";
        using var content = new FormUrlEncodedContent(new[]
        {
            new KeyValuePair<string, string>("grant_type", "refresh_token"),
            new KeyValuePair<string, string>("refresh_token", refreshToken),
        });

        using var response = await _httpClient.PostAsync(url, content, cancellationToken);
        var raw = await response.Content.ReadAsStringAsync(cancellationToken);

        if (!response.IsSuccessStatusCode)
        {
            var error = BuildUnexpectedResponseError(raw, (int)response.StatusCode);
            return (false, null, error);
        }

        try
        {
            using var doc = JsonDocument.Parse(raw);
            var root = doc.RootElement;

            var idToken = root.TryGetProperty("id_token", out var idTokenElement)
                ? (idTokenElement.GetString() ?? string.Empty).Trim()
                : string.Empty;
            var newRefreshToken = root.TryGetProperty("refresh_token", out var refreshElement)
                ? (refreshElement.GetString() ?? string.Empty).Trim()
                : refreshToken;
            var localId = root.TryGetProperty("user_id", out var userIdElement)
                ? userIdElement.GetString()
                : null;
            var expiresIn = root.TryGetProperty("expires_in", out var expiresInElement)
                ? expiresInElement.GetString()
                : null;

            if (string.IsNullOrWhiteSpace(idToken))
            {
                return (false, null, "Firebase token refresh did not include id_token.");
            }

            var payload = new FirebaseSignInResponse
            {
                LocalId = localId,
                IdToken = idToken,
                RefreshToken = string.IsNullOrWhiteSpace(newRefreshToken) ? refreshToken : newRefreshToken,
                ExpiresIn = expiresIn,
            };

            return (true, payload, string.Empty);
        }
        catch (JsonException)
        {
            return (false, null, BuildUnexpectedResponseError(raw, (int)response.StatusCode));
        }
    }

    private static string BuildUnexpectedResponseError(string raw, int statusCode)
    {
        var trimmed = raw.TrimStart();
        if (trimmed.StartsWith("<", StringComparison.Ordinal))
        {
            return "Firebase sign-in returned HTML instead of JSON. Check internet/proxy settings and system date-time.";
        }

        if (string.IsNullOrWhiteSpace(trimmed))
        {
            return $"Login failed with status {statusCode}";
        }

        var snippet = trimmed
            .Replace('\r', ' ')
            .Replace('\n', ' ')
            .Trim();

        if (snippet.Length > 180)
        {
            snippet = snippet[..180] + "...";
        }

        return $"Login failed with status {statusCode}. Unexpected response: {snippet}";
    }
}
