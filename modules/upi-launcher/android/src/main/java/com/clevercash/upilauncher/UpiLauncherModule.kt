package com.clevercash.upilauncher

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.core.net.toUri
import androidx.core.os.bundleOf
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val UPI_REQUEST_CODE = 8421

class UpiLauncherModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private var pendingPromise: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("CleverCashUpiLauncher")

    Function("isPackageInstalled") { packageName: String ->
      return@Function try {
        val pm = context.packageManager
        val intent = Intent(Intent.ACTION_VIEW, "upi://pay".toUri()).apply {
          setPackage(packageName)
        }
        val handlers = pm.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
        if (handlers.isNotEmpty()) {
          true
        } else {
          pm.getLaunchIntentForPackage(packageName) != null
        }
      } catch (_: Throwable) {
        false
      }
    }

    Function("openApplication") { packageName: String ->
      return@Function try {
        val launchIntent = context.packageManager.getLaunchIntentForPackage(packageName)
          ?: return@Function false
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val activity = appContext.currentActivity
        if (activity != null) {
          activity.startActivity(launchIntent)
        } else {
          context.startActivity(launchIntent)
        }
        true
      } catch (_: Throwable) {
        false
      }
    }

    AsyncFunction("launchUpiIntent") { upiUrl: String, packageName: String?, promise: Promise ->
      // Never get permanently stuck if user previously left via system Home without returning via back.
      pendingPromise?.let { stale ->
        try {
          stale.resolve(
            bundleOf(
              "launched" to true,
              "resultCode" to Activity.RESULT_CANCELED,
              "status" to "SUPERSEDED",
              "response" to null
            )
          )
        } catch (_: Throwable) {
        }
        pendingPromise = null
      }

      val intent = Intent(Intent.ACTION_VIEW, upiUrl.toUri()).apply {
        if (!packageName.isNullOrBlank()) {
          setPackage(packageName)
        }
      }

      val pm = context.packageManager
      val handlers = pm.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
      val hasPayableHandler = if (!packageName.isNullOrBlank()) {
        handlers.isNotEmpty() || intent.resolveActivity(pm) != null
      } else {
        handlers.any { info ->
          val pkg = info.activityInfo?.packageName
          pkg != null && pkg != "android"
        } || intent.resolveActivity(pm) != null
      }

      if (!hasPayableHandler) {
        promise.resolve(
          bundleOf(
            "launched" to false,
            "resultCode" to Activity.RESULT_CANCELED,
            "status" to "APP_NOT_FOUND",
            "response" to null
          )
        )
        return@AsyncFunction
      }

      val activity = appContext.currentActivity
      if (activity == null) {
        promise.resolve(
          bundleOf(
            "launched" to false,
            "resultCode" to Activity.RESULT_CANCELED,
            "status" to "NO_ACTIVITY",
            "response" to null
          )
        )
        return@AsyncFunction
      }

      try {
        // Launch with startActivityForResult (NO FLAG_ACTIVITY_NEW_TASK) so callingActivity is preserved
        // for bank/NPCI verification in GPay, PayZapp, PhonePe, Paytm, and BHIM.
        pendingPromise = promise
        activity.startActivityForResult(intent, UPI_REQUEST_CODE)
      } catch (e: Throwable) {
        pendingPromise = null
        promise.resolve(
          bundleOf(
            "launched" to false,
            "resultCode" to Activity.RESULT_CANCELED,
            "status" to "ERROR",
            "response" to null,
            "error" to (e.message ?: "Failed to start UPI activity")
          )
        )
      }
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode != UPI_REQUEST_CODE) {
        return@OnActivityResult
      }

      val extras = payload.data?.extras
      val directResponse = payload.data?.getStringExtra("response")
      val serializedExtras = extras?.let { bundle ->
        bundle.keySet()
          .mapNotNull { key ->
            val v = bundle.get(key)?.toString()?.trim()
            if (v.isNullOrEmpty()) null else "$key=$v"
          }
          .joinToString("&")
          .takeIf { it.isNotEmpty() }
      }
      val responseStr = directResponse?.takeIf { it.isNotBlank() } ?: serializedExtras

      val parsedStatus = parseUpiStatus(payload.resultCode, responseStr)

      val result: Bundle = bundleOf(
        "launched" to true,
        "resultCode" to payload.resultCode,
        "status" to parsedStatus,
        "response" to responseStr
      )

      pendingPromise?.resolve(result)
      pendingPromise = null
    }
  }

  private fun parseUpiStatus(resultCode: Int, response: String?): String {
    var statusValue: String? = null
    var responseCodeValue: String? = null

    if (!response.isNullOrBlank()) {
      val pairs = response.split("&")
      for (pair in pairs) {
        val parts = pair.split("=", limit = 2)
        if (parts.size == 2) {
          val key = parts[0].trim()
          val rawVal = parts[1].trim()
          when {
            key.equals("Status", ignoreCase = true) -> statusValue = rawVal.uppercase()
            key.equals("responseCode", ignoreCase = true) -> responseCodeValue = rawVal.uppercase()
          }
        }
      }
    }

    if (!statusValue.isNullOrBlank()) {
      return when {
        statusValue == "SUCCESS" || statusValue == "COMPLETED" || statusValue == "APPROVED" -> "SUCCESS"
        statusValue.contains("FAIL") ||
          statusValue.contains("DECLIN") ||
          statusValue.contains("REJECT") ||
          statusValue.contains("ERROR") ||
          statusValue.contains("DENIED") ||
          statusValue.contains("INVALID") ||
          statusValue.contains("BLOCK") ||
          statusValue.contains("EXCEED") ||
          statusValue.contains("TIMEOUT") ||
          statusValue.contains("EXPIRED") -> "FAILURE"
        statusValue.contains("SUBMIT") ||
          statusValue.contains("PEND") ||
          statusValue.contains("PROCESS") ||
          statusValue == "IN_PROGRESS" -> "SUBMITTED"
        statusValue.contains("CANCEL") || statusValue.contains("ABORT") -> "CANCELLED"
        else -> statusValue
      }
    }

    if (!responseCodeValue.isNullOrBlank()) {
      if (responseCodeValue != "00" && responseCodeValue != "0" && responseCodeValue != "SUCCESS" && responseCodeValue != "OK") {
        return "FAILURE"
      }
    }

    return if (resultCode == Activity.RESULT_OK) {
      "OK"
    } else {
      "CANCELLED"
    }
  }
}
