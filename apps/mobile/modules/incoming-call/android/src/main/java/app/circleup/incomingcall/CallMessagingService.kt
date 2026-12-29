package app.circleup.incomingcall

import android.app.ActivityManager
import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService

/** Takes the messages about calls. Everything else goes on to expo-notifications. */
class CallMessagingService : ExpoFirebaseMessagingService() {
  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    when (remoteMessage.data["kind"]) {
      // In front, the app shows its own ringing page.
      "INCOMING_CALL" -> if (!isInFront()) IncomingCall.of(remoteMessage)?.let { Ringing.start(this, it) }
      "CALL_ENDED" -> remoteMessage.data["call_id"]?.let { Ringing.stop(this, it) }
      else -> super.onMessageReceived(remoteMessage)
    }
  }

  /** False while the phone is locked, also with the app on top. */
  private fun isInFront(): Boolean {
    val process = ActivityManager.RunningAppProcessInfo()
    ActivityManager.getMyMemoryState(process)
    return process.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
  }
}
