package expo.modules.medfolknet

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject

// The app writes a small JSON snapshot (already formatted text, theme colors and dose times);
// the widget only picks the doses that are still upcoming or due at render time.
class MedfolkWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    ids.forEach { render(context, manager, it) }
  }

  companion object {
    private const val PREFS = "medfolk_widget"
    private const val KEY = "data"
    private val ROWS = listOf(
      Triple(R.id.row0, R.id.row0_title, R.id.row0_detail),
      Triple(R.id.row1, R.id.row1_title, R.id.row1_detail),
      Triple(R.id.row2, R.id.row2_title, R.id.row2_detail),
    )

    fun save(context: Context, json: String) {
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, json).apply()
      val manager = AppWidgetManager.getInstance(context)
      manager.getAppWidgetIds(ComponentName(context, MedfolkWidgetProvider::class.java))
        .forEach { render(context, manager, it) }
    }

    private fun color(value: String?, fallback: Int): Int =
      try { if (value.isNullOrEmpty()) fallback else Color.parseColor(value) } catch (_: Exception) { fallback }

    fun render(context: Context, manager: AppWidgetManager, id: Int) {
      val views = RemoteViews(context.packageName, R.layout.medfolk_widget)
      val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
      val data = try { raw?.let { JSONObject(it) } } catch (_: Exception) { null }

      val colors = data?.optJSONObject("colors")
      val bg = color(colors?.optString("background"), Color.WHITE)
      val fg = color(colors?.optString("text"), Color.BLACK)
      val muted = color(colors?.optString("muted"), Color.DKGRAY)
      val accent = color(colors?.optString("accent"), fg)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        views.setColorStateList(R.id.widget_root, "setBackgroundTintList", ColorStateList.valueOf(bg))
      } else {
        views.setInt(R.id.widget_root, "setBackgroundColor", bg)
      }
      views.setTextColor(R.id.widget_title, fg)
      views.setTextColor(R.id.widget_empty, muted)

      val now = System.currentTimeMillis()
      val shown = mutableListOf<JSONObject>()
      val doses = data?.optJSONArray("doses")
      if (doses != null) {
        for (i in 0 until doses.length()) {
          val d = doses.optJSONObject(i) ?: continue
          if (d.optLong("until") > now) shown.add(d)
          if (shown.size == ROWS.size) break
        }
      }

      data?.optString("title")?.takeIf { it.isNotEmpty() }?.let { views.setTextViewText(R.id.widget_title, it) }
      val empty = if (data == null) null else data.optString("empty")
      if (!empty.isNullOrEmpty()) views.setTextViewText(R.id.widget_empty, empty)
      views.setViewVisibility(R.id.widget_empty, if (shown.isEmpty()) View.VISIBLE else View.GONE)

      ROWS.forEachIndexed { i, (row, title, detail) ->
        val d = shown.getOrNull(i)
        if (d == null) {
          views.setViewVisibility(row, View.GONE)
        } else {
          val due = d.optLong("at") <= now
          views.setViewVisibility(row, View.VISIBLE)
          views.setTextViewText(title, if (due) d.optString("dueTitle") else d.optString("title"))
          views.setTextColor(title, if (due) accent else fg)
          views.setTextViewText(detail, d.optString("detail"))
          views.setTextColor(detail, muted)
        }
      }

      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
        data?.optString("link")?.takeIf { it.isNotEmpty() }?.let { setData(Uri.parse(it)) }
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      }
      if (launch != null) {
        val pending = PendingIntent.getActivity(
          context, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        views.setOnClickPendingIntent(R.id.widget_root, pending)
      }
      manager.updateAppWidget(id, views)
    }
  }
}
