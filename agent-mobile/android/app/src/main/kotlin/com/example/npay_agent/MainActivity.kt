package com.example.npay_agent

import android.app.Activity
import android.content.Intent
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private var review: MethodChannel.Result? = null

    override fun configureFlutterEngine(engine: FlutterEngine) {
        super.configureFlutterEngine(engine)
        MethodChannel(engine.dartExecutor.binaryMessenger, "npay/receipt").setMethodCallHandler { call, result ->
            val text = call.argument<String>("text")
            if (call.method != "share") {
                result.notImplemented()
            } else if (text == null || text.length > 500 || !text.startsWith("Npay · Payout receipt\n")) {
                result.error("RECEIPT_INVALID", "Receipt unavailable.", null)
            } else {
                try {
                    val share = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
                    startActivity(Intent.createChooser(share, null))
                    result.success(null)
                } catch (e: android.content.ActivityNotFoundException) {
                    result.error("SHARE_UNAVAILABLE", "No share target available.", null)
                }
            }
        }
        MethodChannel(engine.dartExecutor.binaryMessenger, "npay/identity-review").setMethodCallHandler { call, result ->
            val side = call.argument<String>("side")
            if (call.method != "reviewSide" || side !in listOf("front", "back")) {
                result.notImplemented()
            } else if (review != null) {
                result.error("BUSY", "Camera review already open.", null)
            } else {
                review = result
                try {
                    startActivityForResult(Intent(this, IdentityReviewActivity::class.java)
                        .putExtra("side", side).putExtra("arabic", call.argument<Boolean>("arabic") == true), 7400)
                } catch (e: RuntimeException) {
                    review = null
                    result.error("CAMERA_UNAVAILABLE", "Camera review unavailable.", null)
                }
            }
        }
    }
    @Deprecated("Flutter activity result compatibility")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == 7400) {
            review?.success(resultCode == Activity.RESULT_OK)
            review = null
        }
    }
}
