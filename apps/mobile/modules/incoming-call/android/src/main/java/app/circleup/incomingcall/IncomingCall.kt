package app.circleup.incomingcall

import android.content.Intent
import com.google.firebase.messaging.RemoteMessage

/** A ringing call. The message names no group and no person, because the lock screen shows it to everybody. */
data class IncomingCall(val groupId: String, val callId: String, val isVideo: Boolean, val endsAt: Long) {
  fun putInto(intent: Intent): Intent = intent
    .putExtra(GROUP, groupId).putExtra(CALL, callId).putExtra(VIDEO, isVideo).putExtra(ENDS, endsAt)

  companion object {
    private const val GROUP = "circleup.groupId"
    private const val CALL = "circleup.callId"
    private const val VIDEO = "circleup.isVideo"
    private const val ENDS = "circleup.endsAt"
    private val ID = Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")

    fun of(message: RemoteMessage): IncomingCall? {
      // The message lives as long as the call rings.
      val seconds = message.ttl.coerceIn(0, 120)
      return create(
        message.data["group_id"], message.data["call_id"], message.data["call_kind"] == "VIDEO",
        minOf(message.sentTime, System.currentTimeMillis()) + seconds * 1000L
      )
    }

    fun of(intent: Intent?): IncomingCall? = intent?.run {
      create(getStringExtra(GROUP), getStringExtra(CALL), getBooleanExtra(VIDEO, false), getLongExtra(ENDS, 0))
    }

    private fun create(groupId: String?, callId: String?, isVideo: Boolean, endsAt: Long): IncomingCall? =
      if (groupId != null && callId != null && ID.matches(groupId) && ID.matches(callId)) IncomingCall(groupId, callId, isVideo, endsAt) else null
  }
}
