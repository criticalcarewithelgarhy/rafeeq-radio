package uk.elgarhy.rafeeq.radio

import android.content.Intent
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService

/** Keeps the radio playing in the background, with the system media notification. */
@OptIn(UnstableApi::class)
class RadioService : MediaSessionService() {

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession = RadioEngine.get(this).session

    /** App swiped away: keep playing if the radio is on, otherwise shut down. */
    override fun onTaskRemoved(rootIntent: Intent?) {
        if (!RadioEngine.get(this).isActive) stopSelf()
    }

    override fun onDestroy() {
        RadioEngine.release()
        super.onDestroy()
    }
}
