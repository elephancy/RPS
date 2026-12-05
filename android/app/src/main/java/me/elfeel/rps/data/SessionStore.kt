package me.elfeel.rps.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class SessionStore(context: Context) {
    private val preferences = context.applicationContext.getSharedPreferences("rps_session", Context.MODE_PRIVATE)
    private val endpoint = normalizeBaseUrl(preferences.getString("server", null) ?: PRODUCTION_URL) ?: PRODUCTION_URL
    private val _serverUrl = MutableStateFlow(endpoint)
    val serverUrl = _serverUrl.asStateFlow()
    private val _muted = MutableStateFlow(preferences.getBoolean("muted", false))
    val muted = _muted.asStateFlow()

    internal fun readToken(): String? {
        val stored = preferences.getString("session", null) ?: return null
        return try {
            val encoded = Base64.decode(stored, Base64.NO_WRAP)
            require(encoded.size > IV_BYTES)
            val cipher = Cipher.getInstance(CIPHER)
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, encoded, 0, IV_BYTES))
            cipher.updateAAD(serverUrl.value.toByteArray())
            cipher.doFinal(encoded, IV_BYTES, encoded.size - IV_BYTES).decodeToString()
        } catch (_: Exception) {
            clearToken()
            null
        }
    }

    internal fun writeToken(token: String) {
        val cipher = Cipher.getInstance(CIPHER)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        cipher.updateAAD(serverUrl.value.toByteArray())
        val encoded = cipher.iv + cipher.doFinal(token.encodeToByteArray())
        preferences.edit().putString("session", Base64.encodeToString(encoded, Base64.NO_WRAP)).apply()
    }

    internal fun clearToken() {
        preferences.edit().remove("session").apply()
    }

    internal fun setServerUrl(url: String) {
        val normalized = requireNotNull(normalizeBaseUrl(url)) {
            "Enter an HTTPS server URL or a local emulator HTTP URL."
        }
        if (normalized == serverUrl.value) return
        preferences.edit().putString("server", normalized).remove("session").apply()
        _serverUrl.value = normalized
    }

    fun setMuted(muted: Boolean) {
        preferences.edit().putBoolean("muted", muted).apply()
        _muted.value = muted
    }

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        return (store.getKey(KEY_ALIAS, null) as? SecretKey)
            ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
                init(
                    KeyGenParameterSpec.Builder(
                        KEY_ALIAS,
                        KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
                    )
                        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                        .setKeySize(256)
                        .build()
                )
                generateKey()
            }
    }

    companion object {
        const val PRODUCTION_URL = "https://rps.elfeel.me"
        const val EMULATOR_URL = "http://10.0.2.2:5000"
        private const val KEY_ALIAS = "rps-session-token"
        private const val CIPHER = "AES/GCM/NoPadding"
        private const val IV_BYTES = 12

        internal fun allowsUrl(url: HttpUrl): Boolean =
            url.username.isEmpty() && url.password.isEmpty() &&
                (url.isHttps || url.host == "10.0.2.2" || url.host == "localhost")

        fun normalizeBaseUrl(value: String): String? {
            val url = value.trim().toHttpUrlOrNull() ?: return null
            if (!allowsUrl(url) || url.query != null || url.fragment != null) return null
            if (url.encodedPath.trimEnd('/') !in setOf("", "/api")) return null
            return url.newBuilder().encodedPath("/").build().toString().removeSuffix("/")
        }
    }
}
