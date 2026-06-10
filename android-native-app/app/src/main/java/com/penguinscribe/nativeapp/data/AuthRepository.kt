package com.penguinscribe.nativeapp.data

import com.penguinscribe.nativeapp.BuildConfig
import com.google.android.gms.tasks.Tasks
import com.google.firebase.auth.FirebaseAuth
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.File

class AuthRepository {

    private val firebaseAuth: FirebaseAuth = FirebaseAuth.getInstance()
    private val client = OkHttpClient.Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        .build()
    private val jsonType = "application/json; charset=utf-8".toMediaType()
    private val originHeader = BuildConfig.BACKEND_BASE_URL.trimEnd('/')

    fun signInWithFirebase(email: String, password: String): Result<LoginResult> {
        return runCatching {
            val authResult = Tasks.await(
                firebaseAuth.signInWithEmailAndPassword(email, password)
            )
            val user = authResult.user
                ?: throw IllegalStateException("Login succeeded but user is missing")

            val tokenResult = Tasks.await(user.getIdToken(true))
            val idToken = tokenResult.token
                ?: throw IllegalStateException("Failed to retrieve Firebase ID token")

            LoginResult(
                idToken = idToken,
                refreshToken = null,
                localId = user.uid,
                email = user.email
            )
        }
    }

    fun registerBackendSession(idToken: String): Result<String> {
        return runCatching {
            val request = Request.Builder()
                .url("${BuildConfig.BACKEND_BASE_URL.trimEnd('/')}/api/auth/session")
                .addHeader("Authorization", "Bearer $idToken")
                .addHeader("Origin", originHeader)
                .post("{}".toRequestBody(jsonType))
                .build()

            client.newCall(request).execute().use { response ->
                val rawBody = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    val location = response.header("Location")
                    if (response.code in 300..399 && !location.isNullOrBlank()) {
                        throw IllegalStateException("Backend session registration redirected (${response.code}) to $location. Check PENGUIN_BACKEND_BASE_URL.")
                    }
                    throw IllegalStateException("Backend session registration failed (${response.code}): ${extractErrorMessage(rawBody)}")
                }

                val json = JSONObject(rawBody)
                json.optString("sessionToken").ifBlank {
                    throw IllegalStateException("Backend session token missing in response")
                }
            }
        }
    }

    fun saveRecording(
        idToken: String,
        sessionToken: String?,
        audioFile: File,
        recordingName: String,
        durationSeconds: Double
    ): Result<Unit> {
        return runCatching {
            if (!audioFile.exists() || audioFile.length() <= 0L) {
                throw IllegalStateException("Recorded audio file is missing")
            }

            val body = MultipartBody.Builder()
                .setType(MultipartBody.FORM)
                .addFormDataPart("name", recordingName)
                .addFormDataPart("duration", durationSeconds.toString())
                .addFormDataPart(
                    "audio",
                    audioFile.name,
                    audioFile.asRequestBody("audio/mp4".toMediaTypeOrNull())
                )
                .build()

            val request = Request.Builder()
                .url("${BuildConfig.BACKEND_BASE_URL.trimEnd('/')}/api/recordings")
                .addHeader("Authorization", "Bearer $idToken")
                .addHeader("Origin", originHeader)
                .post(body)
                .apply {
                    if (!sessionToken.isNullOrBlank()) {
                        addHeader("X-Session-Token", sessionToken)
                    }
                }
                .build()

            client.newCall(request).execute().use { response ->
                val rawBody = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    val location = response.header("Location")
                    if (response.code in 300..399 && !location.isNullOrBlank()) {
                        throw IllegalStateException("Save recording redirected (${response.code}) to $location. Check PENGUIN_BACKEND_BASE_URL.")
                    }
                    val error = try {
                        JSONObject(rawBody).optString("error")
                    } catch (_: Exception) {
                        ""
                    }
                    throw IllegalStateException(error.ifBlank {
                        "Failed to save recording (${response.code})"
                    })
                }
            }
        }
    }

    fun fetchProfile(idToken: String, sessionToken: String? = null): Result<UserProfile> {
        return runCatching {
            val request = Request.Builder()
                .url("${BuildConfig.BACKEND_BASE_URL.trimEnd('/')}/api/auth/profile")
                .addHeader("Authorization", "Bearer $idToken")
                .apply {
                    if (!sessionToken.isNullOrBlank()) {
                        addHeader("X-Session-Token", sessionToken)
                    }
                }
                .get()
                .build()

            client.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    val location = response.header("Location")
                    if (response.code in 300..399 && !location.isNullOrBlank()) {
                        throw IllegalStateException("Profile fetch redirected (${response.code}) to $location. Check PENGUIN_BACKEND_BASE_URL.")
                    }
                    throw IllegalStateException("Profile fetch failed (${response.code}): ${extractErrorMessage(body)}")
                }

                val json = JSONObject(body)
                val profile = json.optJSONObject("profile")
                    ?: throw IllegalStateException("Invalid profile response")

                val role = profile.optString("role").ifBlank { "USER" }
                val pages = profile.optJSONObject("permissions")
                    ?.optJSONObject("pages")
                val canAccessRecord =
                    role == "SUPERADMIN" || (pages?.optBoolean("record", true) ?: true)

                UserProfile(
                    uid = profile.optString("uid"),
                    email = profile.optString("email").ifBlank { null },
                    name = profile.optString("name").ifBlank { null },
                    role = role,
                    tenantId = profile.optString("tenantId").ifBlank { null },
                    tenantName = profile.optString("tenantName").ifBlank { null },
                    tenantLogo = profile.optString("tenantLogo").ifBlank { null },
                    canAccessRecordPage = canAccessRecord
                )
            }
        }
    }

    private fun extractErrorMessage(rawBody: String): String {
        return try {
            val json = JSONObject(rawBody)
            json.optString("error").ifBlank {
                json.optString("message").ifBlank { "Request failed" }
            }
        } catch (_: Exception) {
            if (rawBody.isBlank()) "Request failed" else rawBody.take(180)
        }
    }

}
