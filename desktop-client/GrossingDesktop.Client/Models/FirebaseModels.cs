namespace GrossingDesktop.Client.Models;

public sealed class FirebaseSignInResponse
{
    public string? LocalId { get; set; }
    public string? Email { get; set; }
    public string? DisplayName { get; set; }
    public string? IdToken { get; set; }
    public string? RefreshToken { get; set; }
    public string? ExpiresIn { get; set; }
}

public sealed class FirebaseSignInErrorEnvelope
{
    public FirebaseErrorBody? Error { get; set; }
}

public sealed class FirebaseErrorBody
{
    public string? Message { get; set; }
}
