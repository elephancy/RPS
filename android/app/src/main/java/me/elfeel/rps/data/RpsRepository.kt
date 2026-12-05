package me.elfeel.rps.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.SerializationException
import okhttp3.ConnectionPool
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.HttpUrl.Companion.toHttpUrl
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.io.IOException
import java.util.concurrent.TimeUnit

class RpsApiException(val status: Int, val details: ApiError?, message: String) : IOException(message)

class RpsRepository(private val store: SessionStore) {
    private val client = OkHttpClient.Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        .retryOnConnectionFailure(false)
        .callTimeout(20, TimeUnit.SECONDS)
        .build()
    // Drop idle loopback sockets before Express closes its HTTP/1.1 connections.
    private val loopbackPool = ConnectionPool(5, 4, TimeUnit.SECONDS)
    private val actions = Mutex()
    private val stateLock = Any()
    @Volatile private var session = newSession(store.serverUrl.value, store.readToken())

    private class Session(val server: String, val token: String?, val api: RpsApi)

    private val _isAuthenticated = MutableStateFlow(session.token != null)
    val isAuthenticated = _isAuthenticated.asStateFlow()
    private val _userStats = MutableStateFlow<UserStats?>(null)
    val userStats = _userStats.asStateFlow()
    private val _feedState = MutableStateFlow<FeedResponse?>(null)
    val feedState = _feedState.asStateFlow()
    private val _updateAvailable = MutableStateFlow<AppVersion?>(null)
    val updateAvailable = _updateAvailable.asStateFlow()
    val serverUrl = store.serverUrl

    // Feature screens can use read/mutate for session guards and shared balance updates.
    val api: RpsApi get() = session.api

    fun setServerUrl(url: String) {
        synchronized(stateLock) {
            store.setServerUrl(url)
            val current = store.serverUrl.value
            if (current != session.server) {
                _updateAvailable.value = null
                changeSession(newSession(current, null))
            }
        }
    }

    fun signOut() {
        synchronized(stateLock) {
            store.clearToken()
            changeSession(newSession(session.server, null))
        }
    }

    private fun changeSession(next: Session, stats: UserStats? = null) {
        session = next
        _userStats.value = stats
        _feedState.value = null
        _isAuthenticated.value = next.token != null
    }

    suspend fun login(request: LoginRequest): AuthResponse = authenticate { login(request) }
    suspend fun register(request: RegisterRequest): RegisterResponse = read { register(request) }
    suspend fun verifyEmail(request: VerifyEmailRequest): AuthResponse = authenticate { verifyEmail(request) }
    suspend fun resendVerification(request: EmailRequest): MessageResponse = read { resendVerification(request) }
    suspend fun forgotPassword(request: EmailRequest): MessageResponse = read { forgotPassword(request) }
    suspend fun resetPassword(request: ResetPasswordRequest): AuthResponse = authenticate { resetPassword(request) }

    private suspend fun authenticate(call: suspend RpsApi.() -> AuthResponse): AuthResponse {
        val current = session
        val response = request(current, call)
        val token = response.token
        val user = response.user
        if (!token.isNullOrBlank() && user != null) {
            synchronized(stateLock) {
                checkCurrent(current)
                store.writeToken(token)
                changeSession(
                    newSession(current.server, token),
                    UserStats(user.id, user.username, user.balance, user.role, user.profileImage)
                )
            }
        }
        return response
    }

    suspend fun <T> read(call: suspend RpsApi.() -> T): T = request(session, call)

    suspend fun <T : BalancePayload> mutate(
        refreshBalanceWhenMissing: Boolean = false,
        call: suspend RpsApi.() -> T
    ): T {
        val current = session
        return actions.withLock {
            checkCurrent(current)
            val result = request(current, call)
            val balance = when {
                result is RpsPlayResponse && result.userPick == null -> null // Sending an invite does not debit coins.
                result.balance != null -> result.balance
                refreshBalanceWhenMissing -> readBalanceAfterAction(current)
                else -> null
            }
            synchronized(stateLock) {
                checkCurrent(current)
                _userStats.value = _userStats.value?.let { stats ->
                    val streak = result.winStreak
                    val settled = stats.copy(balance = balance?.takeIf { it.isFinite() } ?: stats.balance,
                        winStreak = streak ?: stats.winStreak,
                        bestWinStreak = maxOf(stats.bestWinStreak, streak ?: stats.winStreak))
                    when (result) {
                        is OnboardingCompleteResponse -> settled.copy(onboardingCompleted = result.onboardingCompleted)
                        is OpenPackResponse -> if (result.pack == "starter-stock") {
                            settled.copy(starterPackClaimed = true)
                        } else settled
                        is VisualPuzzleSolveResponse -> result.streak?.let { streak ->
                            settled.copy(puzzleStreak = streak, bestPuzzleStreak = maxOf(settled.bestPuzzleStreak, streak),
                                puzzleSolves = settled.puzzleSolves + 1)
                        } ?: settled
                        else -> settled
                    }
                }
            }
            result
        }
    }

    suspend fun placePrediction(request: PredictionRequest): BetActionResponse =
        mutate(refreshBalanceWhenMissing = true) { predict(request) }

    suspend fun placeParlay(request: ParlayRequest): BetActionResponse =
        mutate(refreshBalanceWhenMissing = true) { placeParlay(request) }

    suspend fun completeOnboarding(): OnboardingCompleteResponse = mutate { completeOnboarding() }

    suspend fun claimStarterPack(): OpenPackResponse = mutate { claimStarterPack() }

    private suspend fun readBalanceAfterAction(current: Session): Double? {
        return try {
            request(current, requireCurrent = true, invalidateOnUnauthorized = false) { getMe() }.balance
        } catch (_: IOException) {
            // Includes RpsApiException. The mutation already succeeded.
            null
        } catch (_: SerializationException) {
            null
        }
    }

    suspend fun updateProfile(parts: List<MultipartBody.Part>): AccountUpdateResponse {
        val current = session
        return actions.withLock {
            checkCurrent(current)
            val response = request(current) { updateProfile(parts) }
            synchronized(stateLock) {
                checkCurrent(current)
                response.token?.let { token ->
                    store.writeToken(token)
                    session = newSession(current.server, token)
                }
                _userStats.value = _userStats.value?.copy(
                    username = response.user.username,
                    profileImage = response.user.profileImage,
                    balance = response.user.balance
                )
            }
            response
        }
    }

    suspend fun refreshUserStats(): UserStats {
        val current = session
        return actions.withLock {
            checkCurrent(current)
            val stats = request(current) { getUserStats() }
            synchronized(stateLock) {
                checkCurrent(current)
                _userStats.value = stats
            }
            stats
        }
    }

    fun syncBalance(newBalance: Number) {
        val balance = newBalance.toDouble()
        synchronized(stateLock) {
            if (balance.isFinite()) _userStats.value = _userStats.value?.copy(balance = balance)
        }
    }

    suspend fun refreshFeed(): FeedResponse {
        val current = session
        val response = request(current) { getFeed() }
        synchronized(stateLock) {
            checkCurrent(current)
            _feedState.value = response
        }
        return response
    }

    suspend fun claimBailout(): BailoutResponse {
        val current = session
        return mutate { claimBailout() }.also {
            synchronized(stateLock) {
                checkCurrent(current)
                _feedState.value = _feedState.value?.let { feed ->
                    feed.copy(badges = feed.badges?.copy(canBailout = false))
                }
            }
        }
    }

    suspend fun checkForUpdate(installedVersionCode: Int): AppVersion? {
        val server = session.server
        val version = request(newSession(server, null), requireCurrent = false) { getAppVersion() }
        val update = version.takeIf {
            it.platform == "android" && maxOf(it.versionCode, it.minSupportedVersionCode) > installedVersionCode
        }
        synchronized(stateLock) {
            if (server != session.server) throw CancellationException("Server changed")
            _updateAvailable.value = update
        }
        return update
    }

    fun resolveUpdateUrl(version: AppVersion): String? =
        session.server.toHttpUrl().resolve(version.downloadUrl)
            ?.takeIf { version.downloadUrl.isNotBlank() && SessionStore.allowsUrl(it) }
            ?.toString()

    private fun checkCurrent(current: Session) {
        if (current !== session) throw CancellationException("Session changed")
    }

    private suspend fun <T> request(
        current: Session,
        call: suspend RpsApi.() -> T
    ): T = request(current, requireCurrent = true, call = call)

    private suspend fun <T> request(
        current: Session,
        requireCurrent: Boolean,
        invalidateOnUnauthorized: Boolean = true,
        call: suspend RpsApi.() -> T
    ): T {
        try {
            val result = current.api.call()
            if (requireCurrent) checkCurrent(current)
            return result
        } catch (error: HttpException) {
            if (invalidateOnUnauthorized && error.code() == 401 && current.token != null) {
                synchronized(stateLock) { if (current === session) signOut() }
            }
            val response = try {
                error.response()?.errorBody()?.use { RpsJson.decodeFromString<ApiError>(it.string()) }
            } catch (_: SerializationException) {
                null
            } catch (_: IOException) {
                null
            }
            throw RpsApiException(error.code(), response, response?.message ?: response?.error
                ?: "The server returned HTTP ${error.code()}.")
        }
    }

    private fun newSession(server: String, token: String?): Session {
        val base = server.toHttpUrl().newBuilder().encodedPath("/api/").build()
        val scopedClient = client.newBuilder().apply {
            if (!base.isHttps) connectionPool(loopbackPool)
        }.addInterceptor { chain ->
            val request = chain.request()
            val url = request.url
            check(url.scheme == base.scheme && url.host == base.host && url.port == base.port &&
                url.encodedPath.startsWith(base.encodedPath)) { "Request left the configured RPS API" }
            val authorized = if (token == null) request else request.newBuilder()
                .header("Authorization", "Bearer $token").build()
            chain.proceed(authorized)
        }.build()
        val readClient = scopedClient.newBuilder().retryOnConnectionFailure(true).build()
        val api = Retrofit.Builder()
            .baseUrl(base)
            .callFactory { request ->
                val transport = if (request.method == "GET") readClient else scopedClient
                transport.newCall(request)
            }
            .addConverterFactory(RpsJson.asConverterFactory("application/json".toMediaType()))
            .build().create(RpsApi::class.java)
        return Session(server, token, api)
    }
}
