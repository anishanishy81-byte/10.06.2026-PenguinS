package com.penguinscribe.nativeapp.ui

import androidx.compose.animation.core.animateFloat
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.penguinscribe.nativeapp.R

@Composable
fun AppRoot(authViewModel: AuthViewModel) {
    val screen by authViewModel.screenState.collectAsStateWithLifecycle()

    Surface(modifier = Modifier.fillMaxSize(), color = Color.White) {
        when (val state = screen) {
            AuthScreenState.Splash -> SplashScreen()
            AuthScreenState.Login -> LoginScreen(authViewModel)
            is AuthScreenState.LoggedIn -> RecordPageScreen(
                authViewModel = authViewModel,
                idToken = state.idToken,
                sessionToken = state.sessionToken,
                profile = state.profile
            )
        }
    }
}

@Composable
private fun SplashScreen() {
    val infinite = androidx.compose.animation.core.rememberInfiniteTransition(label = "logo")
    val scale by infinite.animateFloat(
        initialValue = 0.9f,
        targetValue = 1.08f,
        animationSpec = androidx.compose.animation.core.infiniteRepeatable(
            animation = androidx.compose.animation.core.tween(900),
            repeatMode = androidx.compose.animation.core.RepeatMode.Reverse
        ),
        label = "scale"
    )
    val alpha by infinite.animateFloat(
        initialValue = 0.7f,
        targetValue = 1f,
        animationSpec = androidx.compose.animation.core.infiniteRepeatable(
            animation = androidx.compose.animation.core.tween(900),
            repeatMode = androidx.compose.animation.core.RepeatMode.Reverse
        ),
        label = "alpha"
    )

    Column(
        modifier = Modifier.fillMaxSize().background(Color.White),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Image(
            painter = painterResource(id = R.drawable.penguin_logo),
            contentDescription = "PenguinScribe logo",
            modifier = Modifier.size(160.dp).scale(scale).alpha(alpha)
        )
        Spacer(modifier = Modifier.height(18.dp))
        Text("PenguinScribe", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold, color = Color.Black)
        Spacer(modifier = Modifier.height(18.dp))
        CircularProgressIndicator(color = Color.Black)
    }
}

@Composable
private fun LoginScreen(authViewModel: AuthViewModel) {
    val state by authViewModel.loginState.collectAsStateWithLifecycle()

    Column(
        modifier = Modifier.fillMaxSize().background(Color.White).padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Image(
            painter = painterResource(id = R.drawable.penguin_logo),
            contentDescription = "PenguinScribe logo",
            modifier = Modifier.size(96.dp)
        )
        Spacer(modifier = Modifier.height(24.dp))
        Text("Sign in", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold, color = Color.Black)
        Spacer(modifier = Modifier.height(32.dp))

        OutlinedTextField(
            value = state.email,
            onValueChange = authViewModel::onEmailChanged,
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Email") },
            singleLine = true,
            enabled = !state.loading,
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = Color.Black,
                unfocusedBorderColor = Color.Gray,
                focusedLabelColor = Color.Black,
                cursorColor = Color.Black
            ),
            shape = RoundedCornerShape(8.dp)
        )
        Spacer(modifier = Modifier.height(16.dp))
        OutlinedTextField(
            value = state.password,
            onValueChange = authViewModel::onPasswordChanged,
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Password") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            enabled = !state.loading,
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = Color.Black,
                unfocusedBorderColor = Color.Gray,
                focusedLabelColor = Color.Black,
                cursorColor = Color.Black
            ),
            shape = RoundedCornerShape(8.dp)
        )

        if (!state.error.isNullOrBlank()) {
            Spacer(modifier = Modifier.height(16.dp))
            Text(state.error ?: "", color = MaterialTheme.colorScheme.error)
        }

        Spacer(modifier = Modifier.height(32.dp))
        Button(
            onClick = { authViewModel.signIn() },
            modifier = Modifier.fillMaxWidth().height(50.dp),
            enabled = !state.loading,
            colors = ButtonDefaults.buttonColors(containerColor = Color.Black, contentColor = Color.White),
            shape = RoundedCornerShape(8.dp)
        ) {
            if (state.loading) {
                CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = Color.White)
                Spacer(modifier = Modifier.width(12.dp))
            }
            Text(if (state.loading) "Signing in..." else "Sign In", fontWeight = FontWeight.SemiBold)
        }
    }
}
