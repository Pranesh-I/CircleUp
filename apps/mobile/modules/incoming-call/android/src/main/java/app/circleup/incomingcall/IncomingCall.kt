package app.circleup.incomingcall

import android.content.Intent
import com.google.firebase.messaging.RemoteMessage

/** A ringing call. The names are missing if the person hides them in Settings, or if the server did not know them in time. */
data class IncomingCall(
  val groupId: String, val callId: String, val isVideo: Boolean, val endsAt: Long, val groupName: String?, val callerName: String?
) {
  val title: String get() = groupName ?: if (isVideo) "Incoming video call" else "Incoming call"
  val text: String get() = (callerName ?: "A group").let { who ->
    when {
      groupName != null && callerName == null -> if (isVideo) "Incoming video call" else "Incoming call"
      isVideo -> "$who is calling you with video."
      else -> "$who is calling you."
    }
  }

  fun putInto(intent: Intent): Intent = intent
    .putExtra(GROUP, groupId).putExtra(CALL, callId).putExtra(VIDEO, isVideo).putExtra(ENDS, endsAt)
    .putExtra(GROUP_NAME, groupName).putExtra(CALLER_NAME, callerName)

  companion object {
    private const val GROUP = "circleup.groupId"
    private const val CALL = "circleup.callId"
    private const val VIDEO = "circleup.isVideo"
    private const val ENDS = "circleup.endsAt"
    private const val GROUP_NAME = "circleup.groupName"
    private const val CALLER_NAME = "circleup.callerName"
    private const val NAME_LENGTH = 100
    private val ID = Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")

    fun of(message: RemoteMessage): IncomingCall? {
      // The message lives as long as the call rings.
      val seconds = message.ttl.coerceIn(0, 120)
      return create(
        message.data["group_id"], message.data["call_id"], message.data["call_kind"] == "VIDEO",
        minOf(message.sentTime, System.currentTimeMillis()) + seconds * 1000L,
        message.data["group_name"], message.data["caller_name"]
      )
    }

    fun of(intent: Intent?): IncomingCall? = intent?.run {
      create(
        getStringExtra(GROUP), getStringExtra(CALL), getBooleanExtra(VIDEO, false), getLongExtra(ENDS, 0),
        getStringExtra(GROUP_NAME), getStringExtra(CALLER_NAME)
      )
    }

    private fun create(
      groupId: String?, callId: String?, isVideo: Boolean, endsAt: Long, groupName: String?, callerName: String?
    ): IncomingCall? =
      if (groupId != null && callId != null && ID.matches(groupId) && ID.matches(callId)) {
        IncomingCall(groupId, callId, isVideo, endsAt, name(groupName), name(callerName))
      } else null

    private fun name(value: String?): String? = value?.trim()?.take(NAME_LENGTH)?.ifEmpty { null }
  }
}
