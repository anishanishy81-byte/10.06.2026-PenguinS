package com.penguinscribe.nativeapp.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.penguinscribe.nativeapp.data.AuthRepository
import com.penguinscribe.nativeapp.data.SecureSessionStore
import com.penguinscribe.nativeapp.data.StoredSession
import com.penguinscribe.nativeapp.data.UserProfile
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

sealed interface AuthScreenState {
    data object Splash : AuthScreenState
    data object Login : AuthScreenState
    data class LoggedIn(
        val idToken: String,
        val sessionToken: String?,
        val profile: UserProfile
    ) : AuthScreenState
}

data class LoginUiState(
    val email: String = "",
    val password: String = "",
    val loading: Boolean = false,
    val error: String? = null
)

class AuthViewModel(application: Application) : AndroidViewModel(application) {

    private val repository = AuthRepository()
    private val sessionStore = SecureSessionStore(application)

    private val _screenState = MutableStateFlow<AuthScreenState>(AuthScreenState.Splash)
    val screenState: StateFlow<AuthScreenState> = _screenState.asStateFlow()

    private val _loginState = MutableStateFlow(LoginUiState())
    val loginState: StateFlow<LoginUiState> = _loginState.asStateFlow()

    init {
        bootstrap()
    }

    fun onEmailChanged(value: String) {
        _loginState.value = _loginState.value.copy(email = value, error = null)
    }

    fun onPasswordChanged(value: String) {
        _loginState.value = _loginState.value.copy(password = value, error = null)
    }

    fun signIn() {
        val email = _loginState.value.email.trim()
        val password = _loginState.value.password

        if (email.isBlank() || password.isBlank()) {
            _loginState.value = _loginState.value.copy(error = "Email and password are required")
            return
        }

        _loginState.value = _loginState.value.copy(loading = true, error = null)

        viewModelScope.launch {
            val result = withContext(Dispatchers.IO) {
                repository.signInWithFirebase(email, password)
            }

            result.onFailure { error ->
                _loginState.value = _loginState.value.copy(
                    loading = false,
                    error = error.message ?: "Login failed"
                )
            }

            result.onSuccess { login ->
                val sessionTokenResult = withContext(Dispatchers.IO) {
                    repository.registerBackendSession(login.idToken)
                }

                val sessionToken = sessionTokenResult.getOrNull()
                val profileResult = withContext(Dispatchers.IO) {
                    runCatching {
                        repository.fetchProfile(login.idToken, sessionToken).getOrThrow()
                    }
                }

                profileResult.onSuccess { profile ->
                    withContext(Dispatchers.IO) {
                        sessionStore.saveSession(
                            StoredSession(
                                idToken = login.idToken,
                                refreshToken = login.refreshToken,
                                uid = profile.uid,
                                email = profile.email,
                                sessionToken = sessionToken
                            )
                        )
                    }
                    _loginState.value = _loginState.value.copy(loading = false, error = null)
                    _screenState.value = AuthScreenState.LoggedIn(login.idToken, sessionToken, profile)
                }.onFailure { profileError ->
                    _loginState.value = _loginState.value.copy(
                        loading = false,
                        error = profileError.message
                            ?: sessionTokenResult.exceptionOrNull()?.message
                            ?: "Unable to load profile"
                    )
                }
            }
        }
    }

    fun signOut() {
        sessionStore.clear()
        _loginState.value = LoginUiState()
        _screenState.value = AuthScreenState.Login
    }

    fun saveRecording(
        idToken: String,
        sessionToken: String?,
        audioFile: File,
        recordingName: String,
        durationSeconds: Double,
        onComplete: (Result<Unit>) -> Unit
    ) {
        viewModelScope.launch {
            val result = withContext(Dispatchers.IO) {
                runCatching {
                    val method = repository::class.java.methods.firstOrNull {
                        it.name == "saveRecording" && it.parameterTypes.size == 5
                    } ?: throw IllegalStateException("saveRecording API not available")

                    @Suppress("UNCHECKED_CAST")
                    val callResult = method.invoke(
                        repository,
                        idToken,
                        sessionToken,
                        audioFile,
                        recordingName,
                        durationSeconds
                    ) as? Result<Unit>

                    callResult ?: throw IllegalStateException("Invalid saveRecording response")
                }.getOrElse { Result.failure(it) }
            }
            onComplete(result)
        }
    }

    private fun bootstrap() {
        viewModelScope.launch {
            delay(1200)
            val session = withContext(Dispatchers.IO) { sessionStore.readSession() }
            if (session == null) {
                _screenState.value = AuthScreenState.Login
                return@launch
            }

            val profileResult = withContext(Dispatchers.IO) {
                repository.fetchProfile(session.idToken, session.sessionToken)
            }

            profileResult.onSuccess { profile ->
                _screenState.value = AuthScreenState.LoggedIn(
                    idToken = session.idToken,
                    sessionToken = session.sessionToken,
                    profile = profile
                )
            }.onFailure {
                withContext(Dispatchers.IO) { sessionStore.clear() }
                _screenState.value = AuthScreenState.Login
            }
        }
    }

    companion object {
        val Factory = object : ViewModelProvider.Factory {
            @Suppress("UNCHECKED_CAST")
            override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>, extras: androidx.lifecycle.viewmodel.CreationExtras): T {
                val app = checkNotNull(extras[ViewModelProvider.AndroidViewModelFactory.APPLICATION_KEY])
                return AuthViewModel(app) as T
            }
        }
    }
}
