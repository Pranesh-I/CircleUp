package app.circleup.incomingcall

import android.app.Activity
import android.app.KeyguardManager
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/** The page over the lock screen. It is there at once, because it does not wait for JavaScript. */
class IncomingCallActivity : Activity() {
  private val clock = Handler(Looper.getMainLooper())
  private val close = Runnable { finish() }
  private var call: IncomingCall? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    }
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    show(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    show(intent)
  }

  private fun show(intent: Intent) {
    val shown = IncomingCall.of(intent)
    val left = (shown?.endsAt ?: 0) - System.currentTimeMillis()
    if (shown == null || left <= 0) return finish()
    call = shown
    clock.removeCallbacks(close)
    clock.postDelayed(close, left)
    Ringing.onStop = { if (it == call?.callId) finish() }
    setContentView(page(shown))
  }

  private fun page(call: IncomingCall): View = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL
    gravity = Gravity.CENTER_HORIZONTAL
    setBackgroundColor(Ringing.COLOUR)
    setPadding(dp(24), dp(140), dp(24), dp(72))
    addView(text("Incoming call", 34f, Typeface.BOLD).also { it.accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_ASSERTIVE })
    addView(text(if (call.isVideo) "A group is calling you with video." else "A group is calling you.", 20f, Typeface.NORMAL))
    addView(View(context), LinearLayout.LayoutParams(1, 0, 1f))
    addView(LinearLayout(context).apply {
      addView(button("Decline", 0xFFB3261E.toInt()) { decline(applicationContext, call); finish() }, half())
      addView(button("Accept", 0xFF1B7F4B.toInt()) { accept(call) }, half())
    }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
  }

  /** The app shows groups and people, so a locked phone has to be unlocked before it opens. */
  private fun accept(call: IncomingCall) {
    val open = {
      Ringing.stop(applicationContext, call.callId)
      startActivity(Ringing.appIntent(this, call, Ringing.JOIN))
      finish()
    }
    val lock = getSystemService(KeyguardManager::class.java)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || !lock.isKeyguardLocked) return open()
    lock.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
      override fun onDismissSucceeded() = open()
    })
  }

  override fun onDestroy() {
    clock.removeCallbacks(close)
    if (isFinishing) Ringing.onStop = null
    super.onDestroy()
  }

  private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()
  private fun half() = LinearLayout.LayoutParams(0, dp(72), 1f).apply { setMargins(dp(8), 0, dp(8), 0) }
  private fun text(words: String, size: Float, style: Int) = TextView(this).apply {
    text = words
    textSize = size
    setTypeface(typeface, style)
    setTextColor(Color.WHITE)
    gravity = Gravity.CENTER
    setPadding(0, dp(8), 0, dp(8))
  }

  private fun button(label: String, colour: Int, action: () -> Unit) = Button(this).apply {
    text = label
    textSize = 20f
    isAllCaps = false
    setTextColor(Color.WHITE)
    background = GradientDrawable().apply { cornerRadius = dp(36).toFloat(); setColor(colour) }
    setOnClickListener { action() }
  }
}
