using System.Net.Http;
using System.Net.Http.Json;
using System.Net.Http.Headers;
using System.IO;
using System.Text.Json;
using System.Net;
using GrossingDesktop.Client.Models;

namespace GrossingDesktop.Client.Services;

public sealed class ApiClient
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
    };

    private readonly HttpClient _httpClient;

    public ApiClient(HttpClient? httpClient = null)
    {
        _httpClient = httpClient ?? DesktopHttpClientFactory.Create();
        if (_httpClient.BaseAddress is null)
        {
            _httpClient.BaseAddress = new Uri(AppEnvironment.Config.ApiBaseUrl);
        }
    }

    public async Task<(bool IsSuccess, ActivationResponse? Data, string Error)> ActivateAsync(
        ActivationRequest request,
        CancellationToken cancellationToken = default)
    {
        using var response = await _httpClient.PostAsJsonAsync(
            "/api/desktop/activation",
            request,
            cancellationToken
        );
        return await ReadActivationResponseAsync(response, cancellationToken);
    }

    public async Task<(bool IsSuccess, ActivationResponse? Data, string Error)> ValidateActivationAsync(
        ActivationValidateRequest request,
        CancellationToken cancellationToken = default)
    {
        using var response = await _httpClient.PostAsJsonAsync(
            "/api/desktop/activation/validate",
            request,
            cancellationToken
        );
        return await ReadActivationResponseAsync(response, cancellationToken);
    }

    public async Task<(bool IsSuccess, DesktopServerLoginResponse? Data, string Error)> AuthorizeDesktopLoginAsync(
        DesktopServerLoginRequest request,
        CancellationToken cancellationToken = default)
    {
        using var response = await _httpClient.PostAsJsonAsync(
            "/api/desktop/auth/login",
            request,
            cancellationToken
        );

        if (response.IsSuccessStatusCode)
        {
            var (payload, readError) = await ReadJsonPayloadAsync<DesktopServerLoginResponse>(response, cancellationToken);
            if (!string.IsNullOrWhiteSpace(readError))
            {
                return (false, null, readError);
            }

            return (true, payload, string.Empty);
        }

        var (apiError, fallbackError) = await ReadApiErrorAsync(response, cancellationToken);
        var error = apiError?.Error;
        if (string.IsNullOrWhiteSpace(error))
        {
            error = fallbackError;
        }

        if (response.StatusCode == HttpStatusCode.NotFound)
        {
            if (string.IsNullOrWhiteSpace(error)
                || error.Contains("not found", StringComparison.OrdinalIgnoreCase)
                || error.Contains("status 404", StringComparison.OrdinalIgnoreCase)
                || error.Contains("Cannot POST", StringComparison.OrdinalIgnoreCase))
            {
                error = "Invalid machine code or license";
            }
        }

        return (false, null, error);
    }

    public async Task<(bool IsSuccess, string Error)> LogoutDesktopSessionAsync(
        DesktopLogoutRequest request,
        CancellationToken cancellationToken = default)
    {
        using var response = await _httpClient.PostAsJsonAsync(
            "/api/desktop/auth/logout",
            request,
            cancellationToken
        );

        if (response.IsSuccessStatusCode)
        {
            return (true, string.Empty);
        }

        var (apiError, fallbackError) = await ReadApiErrorAsync(response, cancellationToken);
        var error = apiError?.Error;
        if (string.IsNullOrWhiteSpace(error))
        {
            error = fallbackError;
        }

        return (false, error);
    }

    public async Task<(bool IsSuccess, DesktopChallengeResponse? Data, string Error)> RequestLoginChallengeAsync(
        DesktopChallengeRequest request,
        CancellationToken cancellationToken = default)
    {
        using var response = await _httpClient.PostAsJsonAsync(
            "/api/desktop/auth/challenge",
            request,
            cancellationToken
        );

        if (response.IsSuccessStatusCode)
        {
            var (payload, readError) = await ReadJsonPayloadAsync<DesktopChallengeResponse>(response, cancellationToken);
            if (!string.IsNullOrWhiteSpace(readError))
            {
                return (false, null, readError);
            }

            return (true, payload, string.Empty);
        }

        var (apiError, fallbackError) = await ReadApiErrorAsync(response, cancellationToken);
        var error = apiError?.Error;
        if (string.IsNullOrWhiteSpace(error))
        {
            error = fallbackError;
        }

        return (false, null, error);
    }

    public async Task<(bool IsSuccess, List<RecordingSession> Data, string Error)> GetSessionsAsync(
        string idToken,
        CancellationToken cancellationToken = default)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/sessions");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", idToken);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        if (response.IsSuccessStatusCode)
        {
            var (payload, readError) = await ReadJsonPayloadAsync<SessionsListResponse>(response, cancellationToken);
            if (!string.IsNullOrWhiteSpace(readError))
            {
                return (false, new List<RecordingSession>(), readError);
            }

            return (true, payload?.Sessions ?? new List<RecordingSession>(), string.Empty);
        }

        var (apiError, fallbackError) = await ReadApiErrorAsync(response, cancellationToken);
        return (false, new List<RecordingSession>(), apiError?.Error ?? fallbackError);
    }

    public async Task<(bool IsSuccess, RecordingSession? Data, string Error)> CreateSessionAsync(
        string idToken,
        CancellationToken cancellationToken = default)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/sessions")
        {
            Content = JsonContent.Create(new { }),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", idToken);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        return await ReadSessionResponseAsync(response, cancellationToken);
    }

    public async Task<(bool IsSuccess, RecordingSession? Data, string Error)> RenameSessionAsync(
        string idToken,
        string sessionId,
        string name,
        CancellationToken cancellationToken = default)
    {
        using var request = new HttpRequestMessage(HttpMethod.Patch, $"/api/sessions/{Uri.EscapeDataString(sessionId)}")
        {
            Content = JsonContent.Create(new { name }),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", idToken);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        return await ReadSessionResponseAsync(response, cancellationToken);
    }

    public async Task<(bool IsSuccess, string Error)> DeleteSessionAsync(
        string idToken,
        string sessionId,
        CancellationToken cancellationToken = default)
    {
        using var request = new HttpRequestMessage(HttpMethod.Delete, $"/api/sessions/{Uri.EscapeDataString(sessionId)}");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", idToken);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        if (response.IsSuccessStatusCode)
        {
            return (true, string.Empty);
        }

        var (apiError, fallbackError) = await ReadApiErrorAsync(response, cancellationToken);
        return (false, apiError?.Error ?? fallbackError);
    }

    public async Task<(bool IsSuccess, SessionLockInfo? Data, string Error)> AcquireSessionLockAsync(
        string idToken,
        string sessionId,
        string platform = "desktop",
        CancellationToken cancellationToken = default)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, $"/api/sessions/{Uri.EscapeDataString(sessionId)}/lock")
        {
            Content = JsonContent.Create(new { platform }),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", idToken);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        if (response.IsSuccessStatusCode)
        {
            var (payload, readError) = await ReadJsonPayloadAsync<SessionLockResponse>(response, cancellationToken);
            if (!string.IsNullOrWhiteSpace(readError))
            {
                return (false, null, readError);
            }

            return (true, payload?.Lock, string.Empty);
        }

        var (apiError, fallbackError) = await ReadApiErrorAsync(response, cancellationToken);
        var holder = apiError?.OpenedBy;
        var error = apiError?.Error;
        if (response.StatusCode == HttpStatusCode.Conflict && !string.IsNullOrWhiteSpace(holder))
        {
            error = $"This session is currently open by {holder}.";
        }

        if (string.IsNullOrWhiteSpace(error))
        {
            error = fallbackError;
        }

        return (false, null, error);
    }

    public async Task<(bool IsSuccess, string Error)> ReleaseSessionLockAsync(
        string idToken,
        string sessionId,
        CancellationToken cancellationToken = default)
    {
        using var request = new HttpRequestMessage(HttpMethod.Delete, $"/api/sessions/{Uri.EscapeDataString(sessionId)}/lock");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", idToken);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        if (response.IsSuccessStatusCode)
        {
            return (true, string.Empty);
        }

        var (apiError, fallbackError) = await ReadApiErrorAsync(response, cancellationToken);
        return (false, apiError?.Error ?? fallbackError);
    }

    public async Task<(bool IsSuccess, string Error)> SaveSessionDraftAudioAsync(
        string idToken,
        string sessionId,
        string wavPath,
        int durationSeconds,
        CancellationToken cancellationToken = default)
    {
        var streamAttempt = await SaveSessionDraftAudioStreamingAsync(
            idToken,
            sessionId,
            wavPath,
            durationSeconds,
            cancellationToken);

        if (streamAttempt.IsSuccess)
        {
            return streamAttempt;
        }

        var directAttempt = await SaveSessionDraftAudioDirectAsync(
            idToken,
            sessionId,
            wavPath,
            durationSeconds,
            cancellationToken);
        if (directAttempt.IsSuccess)
        {
            return directAttempt;
        }

        if (!ShouldFallbackToMultipart(streamAttempt.Error)
            && !ShouldFallbackToMultipart(directAttempt.Error))
        {
            return directAttempt;
        }

        var multipartAttempt = await SaveSessionDraftAudioMultipartAsync(
            idToken,
            sessionId,
            wavPath,
            durationSeconds,
            cancellationToken);
        if (multipartAttempt.IsSuccess)
        {
            return multipartAttempt;
        }

        return (false, $"{streamAttempt.Error}; {directAttempt.Error}; {multipartAttempt.Error}");
    }

    // Fast path: prefer direct (pre-signed) upload first so desktop clients
    // upload directly to cloud storage when available. Falls back to streaming
    // and multipart as needed.
    public async Task<(bool IsSuccess, string Error)> SaveSessionDraftAudioFastAsync(
        string idToken,
        string sessionId,
        string wavPath,
        int durationSeconds,
        CancellationToken cancellationToken = default)
    {
        var directAttempt = await SaveSessionDraftAudioDirectAsync(
            idToken,
            sessionId,
            wavPath,
            durationSeconds,
            cancellationToken);

        if (directAttempt.IsSuccess)
        {
            return directAttempt;
        }

        var streamAttempt = await SaveSessionDraftAudioStreamingAsync(
            idToken,
            sessionId,
            wavPath,
            durationSeconds,
            cancellationToken);

        if (streamAttempt.IsSuccess)
        {
            return streamAttempt;
        }

        if (!ShouldFallbackToMultipart(streamAttempt.Error)
            && !ShouldFallbackToMultipart(directAttempt.Error))
        {
            return streamAttempt;
        }

        var multipartAttempt = await SaveSessionDraftAudioMultipartAsync(
            idToken,
            sessionId,
            wavPath,
            durationSeconds,
            cancellationToken);
        if (multipartAttempt.IsSuccess)
        {
            return multipartAttempt;
        }

        return (false, $"{directAttempt.Error}; {streamAttempt.Error}; {multipartAttempt.Error}");
    }

    private async Task<(bool IsSuccess, string Error)> SaveSessionDraftAudioStreamingAsync(
        string idToken,
        string sessionId,
        string filePath,
        int durationSeconds,
        CancellationToken cancellationToken)
    {
        using var fileStream = File.OpenRead(filePath);
        using var fileContent = new StreamContent(fileStream);
        var mimeType = GuessAudioMimeType(filePath);
        fileContent.Headers.ContentType = new MediaTypeHeaderValue(mimeType);

        using var request = new HttpRequestMessage(
            HttpMethod.Post,
            $"/api/sessions/{Uri.EscapeDataString(sessionId)}/audio?transport=stream")
        {
            Content = fileContent,
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", idToken);
        request.Headers.ExpectContinue = false;
        request.Headers.Add("X-Audio-Duration", durationSeconds.ToString());

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        if (response.IsSuccessStatusCode)
        {
            return (true, string.Empty);
        }

        var (apiError, fallbackError) = await ReadApiErrorAsync(response, cancellationToken);
        var detail = apiError?.Error ?? fallbackError;
        if (string.IsNullOrWhiteSpace(detail))
        {
            detail = $"Request failed with status {(int)response.StatusCode}";
        }

        return (false, $"stream upload failed ({(int)response.StatusCode}): {detail}");
    }

    private async Task<(bool IsSuccess, string Error)> SaveSessionDraftAudioMultipartAsync(
        string idToken,
        string sessionId,
        string filePath,
        int durationSeconds,
        CancellationToken cancellationToken)
    {
        using var fileStream = File.OpenRead(filePath);
        using var form = new MultipartFormDataContent();
        using var fileContent = new StreamContent(fileStream);
        fileContent.Headers.ContentType = new MediaTypeHeaderValue(GuessAudioMimeType(filePath));
        form.Add(fileContent, "audio", Path.GetFileName(filePath));
        form.Add(new StringContent(durationSeconds.ToString()), "duration");

        using var request = new HttpRequestMessage(HttpMethod.Post, $"/api/sessions/{Uri.EscapeDataString(sessionId)}/audio")
        {
            Content = form,
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", idToken);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        if (response.IsSuccessStatusCode)
        {
            return (true, string.Empty);
        }

        var (apiError, fallbackError) = await ReadApiErrorAsync(response, cancellationToken);
        var detail = apiError?.Error ?? fallbackError;
        if (string.IsNullOrWhiteSpace(detail))
        {
            detail = $"Request failed with status {(int)response.StatusCode}";
        }

        return (false, $"multipart upload failed ({(int)response.StatusCode}): {detail}");
    }

    private async Task<(bool IsSuccess, string Error)> SaveSessionDraftAudioDirectAsync(
        string idToken,
        string sessionId,
        string filePath,
        int durationSeconds,
        CancellationToken cancellationToken)
    {
        var mimeType = GuessAudioMimeType(filePath);

        using var initRequest = new HttpRequestMessage(
            HttpMethod.Post,
            $"/api/sessions/{Uri.EscapeDataString(sessionId)}/audio?transport=direct-init")
        {
            Content = JsonContent.Create(new
            {
                mimeType,
                duration = durationSeconds,
            }),
        };
        initRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", idToken);

        using var initResponse = await _httpClient.SendAsync(initRequest, cancellationToken);
        if (!initResponse.IsSuccessStatusCode)
        {
            var (apiError, fallbackError) = await ReadApiErrorAsync(initResponse, cancellationToken);
            var detail = apiError?.Error ?? fallbackError;
            if (string.IsNullOrWhiteSpace(detail))
            {
                detail = $"Request failed with status {(int)initResponse.StatusCode}";
            }

            return (false, $"direct-init failed ({(int)initResponse.StatusCode}): {detail}");
        }

        var (initPayload, initReadError) = await ReadJsonPayloadAsync<DirectDraftUploadInitResponse>(initResponse, cancellationToken);
        if (!string.IsNullOrWhiteSpace(initReadError))
        {
            return (false, $"direct-init failed: {initReadError}");
        }

        var uploadUrl = initPayload?.UploadUrl;
        var storagePath = initPayload?.StoragePath;
        if (string.IsNullOrWhiteSpace(uploadUrl) || string.IsNullOrWhiteSpace(storagePath))
        {
            return (false, "direct-init failed: missing upload URL or storage path");
        }

        using (var fileStream = File.OpenRead(filePath))
        using (var uploadContent = new StreamContent(fileStream))
        using (var uploadRequest = new HttpRequestMessage(HttpMethod.Put, uploadUrl)
        {
            Content = uploadContent,
        })
        {
            uploadContent.Headers.ContentType = new MediaTypeHeaderValue(mimeType);
            uploadRequest.Headers.ExpectContinue = false;

            using var uploadResponse = await _httpClient.SendAsync(uploadRequest, cancellationToken);
            if (!uploadResponse.IsSuccessStatusCode)
            {
                var raw = await uploadResponse.Content.ReadAsStringAsync(cancellationToken);
                var detail = string.IsNullOrWhiteSpace(raw)
                    ? $"Request failed with status {(int)uploadResponse.StatusCode}"
                    : BuildSnippet(raw);
                return (false, $"direct-upload failed ({(int)uploadResponse.StatusCode}): {detail}");
            }
        }

        using var completeRequest = new HttpRequestMessage(
            HttpMethod.Post,
            $"/api/sessions/{Uri.EscapeDataString(sessionId)}/audio?transport=direct-complete")
        {
            Content = JsonContent.Create(new
            {
                storagePath,
                mimeType,
                duration = durationSeconds,
            }),
        };
        completeRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", idToken);

        using var completeResponse = await _httpClient.SendAsync(completeRequest, cancellationToken);
        if (completeResponse.IsSuccessStatusCode)
        {
            return (true, string.Empty);
        }

        var (completeError, completeFallback) = await ReadApiErrorAsync(completeResponse, cancellationToken);
        var completeDetail = completeError?.Error ?? completeFallback;
        if (string.IsNullOrWhiteSpace(completeDetail))
        {
            completeDetail = $"Request failed with status {(int)completeResponse.StatusCode}";
        }

        return (false, $"direct-complete failed ({(int)completeResponse.StatusCode}): {completeDetail}");
    }

    private static bool ShouldFallbackToMultipart(string? streamError)
    {
        if (string.IsNullOrWhiteSpace(streamError))
        {
            return false;
        }

        var text = streamError.ToLowerInvariant();
        return text.Contains("invalid form data")
            || text.Contains("status 404")
            || text.Contains("status 405")
            || text.Contains("status 408")
            || text.Contains("status 413")
            || text.Contains("status 429")
            || text.Contains("status 500")
            || text.Contains("status 502")
            || text.Contains("status 503")
            || text.Contains("status 504")
            || text.Contains("unsupported audio content type")
            || text.Contains("no audio stream provided")
            || text.Contains("connection")
            || text.Contains("timeout");
    }

    private static string GuessAudioMimeType(string filePath)
    {
        var ext = Path.GetExtension(filePath).ToLowerInvariant();
        return ext switch
        {
            ".wav" => "audio/wav",
            ".mp3" => "audio/mpeg",
            ".m4a" => "audio/mp4",
            ".mp4" => "audio/mp4",
            ".ogg" => "audio/ogg",
            ".flac" => "audio/flac",
            _ => "audio/wav",
        };
    }

    public async Task<(bool IsSuccess, string RecordingId, string Error)> PublishRecordingAsync(
        string idToken,
        string wavPath,
        string name,
        int durationSeconds,
        CancellationToken cancellationToken = default)
    {
        using var fileStream = File.OpenRead(wavPath);
        using var form = new MultipartFormDataContent();
        using var fileContent = new StreamContent(fileStream);
        fileContent.Headers.ContentType = new MediaTypeHeaderValue("audio/wav");
        form.Add(fileContent, "audio", Path.GetFileName(wavPath));
        form.Add(new StringContent(name), "name");
        form.Add(new StringContent(durationSeconds.ToString()), "duration");

        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/recordings")
        {
            Content = form,
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", idToken);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        if (response.IsSuccessStatusCode)
        {
            var (payload, readError) = await ReadJsonPayloadAsync<RecordingCreateResponse>(response, cancellationToken);
            if (!string.IsNullOrWhiteSpace(readError))
            {
                return (false, string.Empty, readError);
            }

            var recordingId = payload?.Recording?.Id ?? string.Empty;
            if (!string.IsNullOrWhiteSpace(recordingId))
            {
                return (true, recordingId, string.Empty);
            }

            return (false, string.Empty, "Recording published but ID missing.");
        }

        var (apiError, fallbackError) = await ReadApiErrorAsync(response, cancellationToken);
        return (false, string.Empty, apiError?.Error ?? fallbackError);
    }

    public async Task<(bool IsSuccess, string Error)> CompleteSessionAsync(
        string idToken,
        string sessionId,
        string recordingId,
        CancellationToken cancellationToken = default)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, $"/api/sessions/{Uri.EscapeDataString(sessionId)}/complete")
        {
            Content = JsonContent.Create(new { recordingId }),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", idToken);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        if (response.IsSuccessStatusCode)
        {
            return (true, string.Empty);
        }

        var (apiError, fallbackError) = await ReadApiErrorAsync(response, cancellationToken);
        return (false, apiError?.Error ?? fallbackError);
    }

    public async Task<(bool IsSuccess, DesktopAiChatResponse? Data, string Error)> AskDesktopAiAsync(
        string idToken,
        DesktopAiChatRequest request,
        CancellationToken cancellationToken = default)
    {
        using var httpRequest = new HttpRequestMessage(HttpMethod.Post, "/api/desktop/ai/chat")
        {
            Content = JsonContent.Create(request),
        };
        httpRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", idToken);

        using var response = await _httpClient.SendAsync(httpRequest, cancellationToken);
        if (response.IsSuccessStatusCode)
        {
            var (payload, readError) = await ReadJsonPayloadAsync<DesktopAiChatResponse>(response, cancellationToken);
            if (!string.IsNullOrWhiteSpace(readError))
            {
                return (false, null, readError);
            }

            return (true, payload, string.Empty);
        }

        var (apiError, fallbackError) = await ReadApiErrorAsync(response, cancellationToken);
        var error = apiError?.Error;
        if (string.IsNullOrWhiteSpace(error))
        {
            error = fallbackError;
        }

        return (false, null, error);
    }

    public async Task<(bool IsSuccess, DesktopAiVoiceTurnResponse? Data, string Error)> AskDesktopAiVoiceTurnAsync(
        string idToken,
        string wavPath,
        DesktopAiChatRequest request,
        CancellationToken cancellationToken = default)
    {
        await using var fileStream = File.OpenRead(wavPath);
        using var form = new MultipartFormDataContent();
        using var fileContent = new StreamContent(fileStream);
        fileContent.Headers.ContentType = new MediaTypeHeaderValue("audio/wav");
        form.Add(fileContent, "audio", Path.GetFileName(wavPath));
        form.Add(new StringContent(request.MachineCode ?? string.Empty), "machineCode");
        form.Add(new StringContent(request.FingerprintHash ?? string.Empty), "fingerprintHash");
        form.Add(new StringContent(request.DesktopSessionToken ?? string.Empty), "desktopSessionToken");
        form.Add(new StringContent(request.DesktopVersion ?? "0.1.0"), "desktopVersion");

        using var httpRequest = new HttpRequestMessage(HttpMethod.Post, "/api/desktop/ai/voice-turn")
        {
            Content = form,
        };
        httpRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", idToken);

        using var response = await _httpClient.SendAsync(httpRequest, cancellationToken);
        if (response.IsSuccessStatusCode)
        {
            var (payload, readError) = await ReadJsonPayloadAsync<DesktopAiVoiceTurnResponse>(response, cancellationToken);
            if (!string.IsNullOrWhiteSpace(readError))
            {
                return (false, null, readError);
            }

            return (true, payload, string.Empty);
        }

        var (apiError, fallbackError) = await ReadApiErrorAsync(response, cancellationToken);
        var error = apiError?.Error;
        if (string.IsNullOrWhiteSpace(error))
        {
            error = fallbackError;
        }

        return (false, null, error);
    }

    public async Task<(bool IsSuccess, string? AudioPath, string Error)> SynthesizeDesktopAiSpeechAsync(
        string idToken,
        string text,
        DesktopAiChatRequest request,
        string outputDirectory,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return (false, null, "Text is required for speech synthesis.");
        }

        Directory.CreateDirectory(outputDirectory);

        using var httpRequest = new HttpRequestMessage(HttpMethod.Post, "/api/desktop/ai/tts")
        {
            Content = JsonContent.Create(new
            {
                text,
                machineCode = request.MachineCode ?? string.Empty,
                fingerprintHash = request.FingerprintHash ?? string.Empty,
                desktopSessionToken = request.DesktopSessionToken ?? string.Empty,
                desktopVersion = request.DesktopVersion ?? "0.1.0",
            }),
        };
        httpRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", idToken);

        using var response = await _httpClient.SendAsync(httpRequest, cancellationToken);
        if (response.IsSuccessStatusCode)
        {
            var audioBytes = await response.Content.ReadAsByteArrayAsync(cancellationToken);
            if (audioBytes.Length == 0)
            {
                return (false, null, "Speech synthesis returned empty audio.");
            }

            var outputPath = Path.Combine(
                outputDirectory,
                $"tts-{DateTime.UtcNow:yyyyMMddHHmmssfff}.mp3"
            );
            await File.WriteAllBytesAsync(outputPath, audioBytes, cancellationToken);
            return (true, outputPath, string.Empty);
        }

        var (apiError, fallbackError) = await ReadApiErrorAsync(response, cancellationToken);
        var error = apiError?.Error;
        if (string.IsNullOrWhiteSpace(error))
        {
            error = fallbackError;
        }

        return (false, null, error);
    }

    public async Task<(bool IsSuccess, string Error)> DownloadToFileAsync(
        string sourceUrl,
        string outputPath,
        CancellationToken cancellationToken = default)
    {
        using var response = await _httpClient.GetAsync(sourceUrl, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            return (false, $"Download failed with status {(int)response.StatusCode}");
        }

        await using var target = File.Create(outputPath);
        await response.Content.CopyToAsync(target, cancellationToken);
        return (true, string.Empty);
    }

    private static async Task<(bool IsSuccess, ActivationResponse? Data, string Error)> ReadActivationResponseAsync(
        HttpResponseMessage response,
        CancellationToken cancellationToken)
    {
        if (response.IsSuccessStatusCode)
        {
            var (payload, readError) = await ReadJsonPayloadAsync<ActivationResponse>(response, cancellationToken);
            if (!string.IsNullOrWhiteSpace(readError))
            {
                return (false, null, readError);
            }

            return (true, payload, string.Empty);
        }

        var (apiError, fallbackError) = await ReadApiErrorAsync(response, cancellationToken);
        var error = apiError?.Error;
        if (string.IsNullOrWhiteSpace(error))
        {
            error = fallbackError;
        }

        return (false, null, error);
    }

    private static async Task<(bool IsSuccess, RecordingSession? Data, string Error)> ReadSessionResponseAsync(
        HttpResponseMessage response,
        CancellationToken cancellationToken)
    {
        if (response.IsSuccessStatusCode)
        {
            var (payload, readError) = await ReadJsonPayloadAsync<SessionResponse>(response, cancellationToken);
            if (!string.IsNullOrWhiteSpace(readError))
            {
                return (false, null, readError);
            }

            return (true, payload?.Session, string.Empty);
        }

        var (apiError, fallbackError) = await ReadApiErrorAsync(response, cancellationToken);
        var error = apiError?.Error;
        if (string.IsNullOrWhiteSpace(error))
        {
            error = fallbackError;
        }

        return (false, null, error);
    }

    private static async Task<(T? Payload, string Error)> ReadJsonPayloadAsync<T>(
        HttpResponseMessage response,
        CancellationToken cancellationToken)
    {
        var raw = await response.Content.ReadAsStringAsync(cancellationToken);
        if (string.IsNullOrWhiteSpace(raw))
        {
            return (default, string.Empty);
        }

        try
        {
            var payload = JsonSerializer.Deserialize<T>(raw, JsonOptions);
            return (payload, string.Empty);
        }
        catch (JsonException)
        {
            return (default, BuildUnexpectedContentError(response, raw));
        }
    }

    private static async Task<(ApiError? ApiError, string FallbackError)> ReadApiErrorAsync(
        HttpResponseMessage response,
        CancellationToken cancellationToken)
    {
        var raw = await response.Content.ReadAsStringAsync(cancellationToken);
        if (string.IsNullOrWhiteSpace(raw))
        {
            return (null, $"Request failed with status {(int)response.StatusCode}");
        }

        try
        {
            var apiError = JsonSerializer.Deserialize<ApiError>(raw, JsonOptions);
            if (!string.IsNullOrWhiteSpace(apiError?.Error))
            {
                return (apiError, string.Empty);
            }

            return (apiError, $"Request failed with status {(int)response.StatusCode}");
        }
        catch (JsonException)
        {
            return (null, BuildUnexpectedContentError(response, raw));
        }
    }

    private static string BuildUnexpectedContentError(HttpResponseMessage response, string raw)
    {
        var requestUri = response.RequestMessage?.RequestUri?.ToString() ?? "unknown endpoint";
        var trimmed = raw.TrimStart();

        if (trimmed.StartsWith("<", StringComparison.Ordinal))
        {
            return $"Server returned HTML instead of JSON for {requestUri}. Check ApiBaseUrl and confirm the API service is running.";
        }

        return $"Unexpected response format from {requestUri}: {BuildSnippet(raw)}";
    }

    private static string BuildSnippet(string raw)
    {
        var snippet = raw
            .Replace('\r', ' ')
            .Replace('\n', ' ')
            .Trim();

        if (snippet.Length > 180)
        {
            snippet = snippet[..180] + "...";
        }

        return string.IsNullOrWhiteSpace(snippet) ? "(empty response)" : snippet;
    }

    private sealed class DirectDraftUploadInitResponse
    {
        public string? UploadUrl { get; set; }
        public string? StoragePath { get; set; }
    }
}
