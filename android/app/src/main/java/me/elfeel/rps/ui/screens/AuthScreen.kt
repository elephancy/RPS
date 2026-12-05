package me.elfeel.rps.ui.screens

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import me.elfeel.rps.R
import me.elfeel.rps.data.EmailRequest
import me.elfeel.rps.data.LoginRequest
import me.elfeel.rps.data.RegisterRequest
import me.elfeel.rps.data.ResetPasswordRequest
import me.elfeel.rps.data.RpsApiException
import me.elfeel.rps.data.RpsRepository
import me.elfeel.rps.data.SessionStore
import me.elfeel.rps.data.VerifyEmailRequest
import me.elfeel.rps.ui.theme.NeonEmerald

private enum class AuthMode(val heading: String, val action: String) {
    Login("Sign in", "Sign in"),
    Register("Create an account", "Register"),
    Verify("Verify email", "Verify email"),
    Forgot("Forgot password", "Send reset code"),
    Reset("Reset password", "Set new password")
}

@Composable
fun AuthScreen(repository: RpsRepository, modifier: Modifier = Modifier) {
    var mode by rememberSaveable { mutableStateOf(AuthMode.Login) }
    var username by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    var status by rememberSaveable { mutableStateOf<String?>(null) }
    var showServer by rememberSaveable { mutableStateOf(false) }
    val server by repository.serverUrl.collectAsState()
    var serverInput by rememberSaveable(server) { mutableStateOf(server) }
    val scope = rememberCoroutineScope()

    fun changeMode(next: AuthMode) {
        mode = next
        password = ""
        code = ""
        status = null
        error = null
    }

    fun submit(action: suspend () -> Unit) {
        if (busy) return
        busy = true
        error = null
        status = null
        scope.launch {
            try {
                action()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: RpsApiException) {
                if (failure.details?.code == "EMAIL_NOT_VERIFIED") changeMode(AuthMode.Verify)
                error = failure.message
            } catch (_: Exception) {
                error = "Could not complete the request. Check the server and try again."
            } finally {
                busy = false
            }
        }
    }

    Column(
        modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 28.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Column(Modifier.widthIn(max = 440.dp).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                RpsMark(Modifier.size(48.dp))
                Text("RPS", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Black)
            }
            Spacer(Modifier.size(8.dp))
            Text(mode.heading, style = MaterialTheme.typography.headlineSmall)

            if (mode == AuthMode.Login || mode == AuthMode.Register) {
                AuthField(username, { username = it }, "Username", !busy)
            }
            if (mode != AuthMode.Login) {
                AuthField(email, { email = it }, "Email", !busy, KeyboardType.Email)
            }
            if (mode == AuthMode.Verify || mode == AuthMode.Reset) {
                AuthField(code, { code = it }, "Email code or token", !busy)
            }
            if (mode == AuthMode.Login || mode == AuthMode.Register || mode == AuthMode.Reset) {
                AuthField(password, { password = it }, "Password", !busy, KeyboardType.Password)
            }

            val trimmedEmail = email.trim()
            val trimmedCode = code.trim()
            val codeIsNumeric = trimmedCode.length == 6 && trimmedCode.all { it in '0'..'9' }
            val valid = when (mode) {
                AuthMode.Login -> username.isNotBlank() && password.isNotEmpty()
                AuthMode.Register -> username.isNotBlank() && trimmedEmail.isNotEmpty() && password.isNotEmpty()
                AuthMode.Verify -> trimmedEmail.isNotEmpty() && trimmedCode.isNotEmpty()
                AuthMode.Forgot -> trimmedEmail.isNotEmpty()
                AuthMode.Reset -> trimmedEmail.isNotEmpty() && trimmedCode.isNotEmpty() && password.isNotEmpty()
            }
            Button(
                modifier = Modifier.fillMaxWidth(),
                enabled = valid && !busy,
                onClick = {
                    submit {
                        when (mode) {
                            AuthMode.Login -> repository.login(LoginRequest(username.trim(), password))
                            AuthMode.Register -> {
                                val response = repository.register(RegisterRequest(username.trim(), trimmedEmail, password))
                                changeMode(AuthMode.Verify)
                                email = response.email
                                status = response.message
                            }
                            AuthMode.Verify -> {
                                val response = repository.verifyEmail(VerifyEmailRequest(
                                    trimmedEmail, trimmedCode.takeIf { codeIsNumeric }, trimmedCode.takeUnless { codeIsNumeric }
                                ))
                                if (response.token == null) changeMode(AuthMode.Login)
                                status = response.message
                            }
                            AuthMode.Forgot -> {
                                val response = repository.forgotPassword(EmailRequest(trimmedEmail))
                                changeMode(AuthMode.Reset)
                                status = response.message
                            }
                            AuthMode.Reset -> {
                                repository.resetPassword(ResetPasswordRequest(
                                    trimmedEmail, password, trimmedCode.takeIf { codeIsNumeric },
                                    trimmedCode.takeUnless { codeIsNumeric }
                                ))
                            }
                        }
                    }
                }
            ) { Text(if (busy) "Please wait…" else mode.action) }

            error?.let { AuthFeedback(it, true) }
            status?.let { AuthFeedback(it, false) }

            AuthLinks(mode, busy, trimmedEmail.isNotEmpty(), ::changeMode) {
                submit {
                    val response = repository.resendVerification(EmailRequest(trimmedEmail))
                    status = response.message
                }
            }

            HorizontalDivider()
            TextButton(onClick = { showServer = !showServer }, enabled = !busy) {
                Text("Server URL", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (showServer) {
                AuthField(serverInput, { serverInput = it }, "API server", !busy, KeyboardType.Uri)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(onClick = {
                        repository.setServerUrl(SessionStore.PRODUCTION_URL)
                        serverInput = SessionStore.PRODUCTION_URL
                        error = null
                        status = null
                    }, enabled = !busy) { Text("Production") }
                    TextButton(onClick = {
                        repository.setServerUrl(SessionStore.EMULATOR_URL)
                        serverInput = SessionStore.EMULATOR_URL
                        error = null
                        status = null
                    }, enabled = !busy) { Text("Emulator") }
                    TextButton(onClick = {
                        repository.setServerUrl(serverInput)
                        serverInput = repository.serverUrl.value
                        error = null
                        status = null
                    }, enabled = !busy && SessionStore.normalizeBaseUrl(serverInput) != null) { Text("Apply") }
                }
                if (SessionStore.normalizeBaseUrl(serverInput) == null) {
                    AuthFeedback("Use HTTPS, or HTTP on localhost or 10.0.2.2.", true)
                }
                Text("Active server  $server", style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@Composable
private fun AuthLinks(
    mode: AuthMode,
    busy: Boolean,
    hasEmail: Boolean,
    navigate: (AuthMode) -> Unit,
    resendVerification: () -> Unit
) {
    if (mode == AuthMode.Login) {
        TextButton(onClick = { navigate(AuthMode.Register) }, enabled = !busy) { Text("Create an account") }
        TextButton(onClick = { navigate(AuthMode.Verify) }, enabled = !busy) { Text("Verify email") }
        TextButton(onClick = { navigate(AuthMode.Forgot) }, enabled = !busy) { Text("Forgot password?") }
    } else {
        if (mode == AuthMode.Verify) {
            TextButton(onClick = resendVerification, enabled = !busy && hasEmail) { Text("Resend verification") }
        }
        if (mode == AuthMode.Forgot) {
            TextButton(onClick = { navigate(AuthMode.Reset) }, enabled = !busy) { Text("I have a reset code") }
        }
        TextButton(onClick = { navigate(AuthMode.Login) }, enabled = !busy) { Text("Back to sign in") }
    }
}

@Composable
private fun AuthField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    enabled: Boolean,
    keyboardType: KeyboardType = KeyboardType.Text
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        label = { Text(label) },
        modifier = Modifier.fillMaxWidth(),
        enabled = enabled,
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = keyboardType, autoCorrectEnabled = false),
        visualTransformation = if (keyboardType == KeyboardType.Password) PasswordVisualTransformation()
            else VisualTransformation.None
    )
}

@Composable
private fun AuthFeedback(message: String, isError: Boolean) {
    Text(message, Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        color = if (isError) MaterialTheme.colorScheme.error else NeonEmerald,
        style = MaterialTheme.typography.bodyMedium)
}

@Composable
internal fun RpsMark(modifier: Modifier = Modifier) {
    Image(
        painter = painterResource(id = R.drawable.rps_elephant_logo),
        contentDescription = "RPS",
        contentScale = ContentScale.Fit,
        modifier = modifier
    )
}
