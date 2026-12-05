package me.elfeel.rps

import android.app.Application
import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.lifecycle.AndroidViewModel
import me.elfeel.rps.data.RpsRepository
import me.elfeel.rps.data.SessionStore
import me.elfeel.rps.ui.audio.SoundHaptics

class MainActivity : ComponentActivity() {
    private val appState by viewModels<RpsAppState>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT)
        )
        setContent { RpsApp(appState.repository, appState.sound) }
    }
}

class RpsAppState(application: Application) : AndroidViewModel(application) {
    private val sessions = SessionStore(application)
    val repository = RpsRepository(sessions)
    val sound = SoundHaptics(application, sessions)

    override fun onCleared() {
        sound.close()
        super.onCleared()
    }
}
