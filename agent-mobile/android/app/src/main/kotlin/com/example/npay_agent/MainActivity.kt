package com.example.npay_agent

import android.os.Build
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "npay/local_network")
            .setMethodCallHandler { call, result ->
                if (call.method == "isAndroidEmulator") {
                    result.success(Build.HARDWARE in setOf("goldfish", "ranchu") ||
                        Build.PRODUCT.startsWith("sdk_gphone") || Build.MODEL.startsWith("sdk_gphone"))
                } else {
                    result.notImplemented()
                }
            }
    }
}
