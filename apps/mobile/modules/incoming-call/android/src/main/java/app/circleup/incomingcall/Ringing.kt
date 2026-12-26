package app.circleup.incomingcall

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import androidx.core.content.ContextCompat

/** Rings with Android's own call notification: at the top while the phone is used, over the whole screen while it is locked. */
object Ringing {
  /** A channel cannot be changed after it was created. Another sound needs another ID. */
  private const val CHANNEL = "calls"
  private const val ID = 1
  const val ACTION = "circleup.action"
  const val OPEN = "open"
  const val JOIN = "join"

  /** The page over the lock screen closes when its call stops ringing. */
  internal var onStop: ((callId: String) -> Unit)? = null

  fun prepareChannel(context: Context) {
    val manager = context.getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || manager.getNotificationChannel(CHANNEL) != null) return
    manager.createNotificationChannel(NotificationChannel(CHANNEL, "Incoming calls", NotificationManager.IMPORTANCE_HIGH).apply {
      setSound(
        Uri.parse("android.resource://${context.packageName}/raw/ring"),
        AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
      )
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 900, 1100, 900, 1100)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    })
  }

  fun start(context: Context, call: IncomingCall) {
    val left = call.endsAt - System.currentTimeMillis()
    if (left <= 0) return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
    prepareChannel(context)
    val group = Person.Builder().setName("CircleUp group").setImportant(true).build()
    val decline = PendingIntent.getBroadcast(context, call.callId.hashCode(), call.putInto(Intent(context, DeclineReceiver::class.java)), FLAGS)
    val page = PendingIntent.getActivity(
      context, call.callId.hashCode(),
      call.putInto(Intent(context, IncomingCallActivity::class.java)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), FLAGS
    )
    val notification = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(context.resources.getIdentifier("notification_icon", "drawable", context.packageName).takeIf { it != 0 } ?: context.applicationInfo.icon)
      .setColor(COLOUR)
      .setContentTitle("Incoming call")
      .setContentText("A group is calling you.")
      .setStyle(NotificationCompat.CallStyle.forIncomingCall(group, decline, opening(context, call, JOIN)).setIsVideo(call.isVideo))
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setContentIntent(opening(context, call, OPEN))
      .setFullScreenIntent(page, true)
      .setOngoing(true)
      .setOnlyAlertOnce(true) // The same message can arrive twice.
      .setTimeoutAfter(left)
      .build()
    notification.flags = notification.flags or Notification.FLAG_INSISTENT // The ringtone repeats.
    NotificationManagerCompat.from(context).notify(call.callId, ID, notification)
  }

  fun stop(context: Context, callId: String) {
    NotificationManagerCompat.from(context).cancel(callId, ID)
    Handler(Looper.getMainLooper()).post { onStop?.invoke(callId) }
  }

  /** Opens the app, which takes the call over in IncomingCallModule. */
  fun appIntent(context: Context, call: IncomingCall, action: String): Intent =
    call.putInto(checkNotNull(context.packageManager.getLaunchIntentForPackage(context.packageName)))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra(ACTION, action)

  private fun opening(context: Context, call: IncomingCall, action: String): PendingIntent =
    PendingIntent.getActivity(context, "$action ${call.callId}".hashCode(), appIntent(context, call, action), FLAGS)

  private const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
  internal const val COLOUR = 0xFF0A5A66.toInt()
}
