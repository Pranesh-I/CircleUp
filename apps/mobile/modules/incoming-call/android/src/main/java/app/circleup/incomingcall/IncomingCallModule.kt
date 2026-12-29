package app.circleup.incomingcall

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class IncomingCallModule : Module() {
  private val context: Context get() = checkNotNull(appContext.reactContext)

  override fun definition() = ModuleDefinition {
    Name("CircleUpCalls")
    Events("onAnswer")

    Function("prepare") { Ringing.prepareChannel(context) }
    Function("stop") { callId: String -> Ringing.stop(context, callId) }

    /** The call that the person answered to open the app. Each one is given out once. */
    Function("takeAnswer") { appContext.currentActivity?.intent?.let(::take) }
    OnNewIntent { intent -> take(intent)?.let { sendEvent("onAnswer", it) } }

    /** Android 14 and later let the person switch this off. */
    Function("mayFillScreen") {
      Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE ||
        context.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()
    }
    Function("openScreenSettings") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        context.startActivity(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${context.packageName}"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
    }
  }

  private fun take(intent: Intent): Map<String, String>? {
    val action = intent.getStringExtra(Ringing.ACTION) ?: return null
    intent.removeExtra(Ringing.ACTION)
    val call = IncomingCall.of(intent) ?: return null
    Ringing.stop(context, call.callId)
    return mapOf("groupId" to call.groupId, "callId" to call.callId, "action" to action)
  }
}
