package app.circleup.incomingcall

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.util.Log
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/** Declines without opening the app. The ringing stops at once, also if the server cannot be told. */
fun decline(context: Context, call: IncomingCall) {
  Ringing.stop(context, call.callId)
  try {
    context.startService(call.putInto(Intent(context, DeclineService::class.java)))
    HeadlessJsTaskService.acquireWakeLockNow(context)
  } catch (error: IllegalStateException) { // Android did not allow the service. The call then ends as not answered.
    Log.w("CircleUpCalls", "The decline could not be sent")
  }
}

class DeclineReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    IncomingCall.of(intent)?.let { decline(context, it) }
  }
}

/** Runs the task CircleUpDecline of src/calls/decline.ts, which has the person's session. */
class DeclineService : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? = IncomingCall.of(intent)?.let {
    val data = Bundle().apply { putString("groupId", it.groupId); putString("callId", it.callId) }
    HeadlessJsTaskConfig("CircleUpDecline", Arguments.fromBundle(data), 25_000, true)
  }
}
