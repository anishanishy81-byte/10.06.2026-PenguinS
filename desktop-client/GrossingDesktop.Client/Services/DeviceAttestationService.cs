using System.Security.Cryptography;
using System.Text;
using GrossingDesktop.Client.Models;

namespace GrossingDesktop.Client.Services;

public static class DeviceAttestationService
{
    public static void EnsureDeviceKeyPair(MachineActivationState state)
    {
        if (!string.IsNullOrWhiteSpace(state.DevicePrivateKeyPem) && !string.IsNullOrWhiteSpace(state.DevicePublicKeyPem))
        {
            return;
        }

        using var ecdsa = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        state.DevicePrivateKeyPem = ecdsa.ExportECPrivateKeyPem();
        state.DevicePublicKeyPem = ecdsa.ExportSubjectPublicKeyInfoPem();
    }

    public static string SignChallenge(MachineActivationState state, string challenge)
    {
        if (string.IsNullOrWhiteSpace(state.DevicePrivateKeyPem))
        {
            throw new InvalidOperationException("Device private key is not initialized.");
        }

        using var ecdsa = ECDsa.Create();
        ecdsa.ImportFromPem(state.DevicePrivateKeyPem);

        var payloadBytes = Encoding.UTF8.GetBytes(challenge);
        var signature = ecdsa.SignData(
            payloadBytes,
            HashAlgorithmName.SHA256,
            DSASignatureFormat.Rfc3279DerSequence
        );
        return Convert.ToBase64String(signature);
    }

    public static DesktopChallengeRequest CreateChallengeRequest(MachineActivationState state)
    {
        return new DesktopChallengeRequest
        {
            MachineCode = state.MachineCode,
            FingerprintHash = state.FingerprintHash,
            DesktopVersion = "0.1.0",
        };
    }
}
