package expo.modules.devicehealth

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import android.os.Debug
import android.os.PowerManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.security.MessageDigest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class DeviceHealthModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("DeviceHealth")

    AsyncFunction("getMemoryAsync") {
      val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      val info = ActivityManager.MemoryInfo().also(manager::getMemoryInfo)
      mapOf(
        "totalBytes" to info.totalMem.toDouble(),
        "availableBytes" to info.availMem.toDouble(),
        // PSS kilobayt cinsindendir; mmap edilen model sayfalarını da içerir.
        "processBytes" to Debug.getPss().toDouble() * 1024.0,
        "low" to info.lowMemory
      )
    }

    AsyncFunction("getThermalStateAsync") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
        "unknown"
      } else {
        val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        when (power.currentThermalStatus) {
          PowerManager.THERMAL_STATUS_NONE -> "nominal"
          PowerManager.THERMAL_STATUS_LIGHT, PowerManager.THERMAL_STATUS_MODERATE -> "fair"
          PowerManager.THERMAL_STATUS_SEVERE -> "serious"
          else -> "critical"
        }
      }
    }

    AsyncFunction("sha256Async") Coroutine { path: String ->
      withContext(Dispatchers.IO) {
        val digest = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(1 shl 20)
        File(path).inputStream().use { input ->
          while (true) {
            val read = input.read(buffer)
            if (read < 0) break
            digest.update(buffer, 0, read)
          }
        }
        digest.digest().joinToString("") { "%02x".format(it) }
      }
    }

    // Android'de yedekleme app.json içindeki allowBackup=false ile kapatılır.
    AsyncFunction("excludeFromBackupAsync") { _: String -> }
  }
}
