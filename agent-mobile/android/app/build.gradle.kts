import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "com.nukhba.npay"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "com.nukhba.npay"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        create("release") {
            val configFile = file(providers.environmentVariable("NPAY_ANDROID_SIGNING_PROPERTIES")
                .getOrElse(System.getProperty("user.home") + "/.npay/android-signing/upload.properties"))
            val config = Properties()
            if (configFile.isFile) {
                configFile.inputStream().use { config.load(it) }
            }
            // An absent keystore fails release signing while debug builds use their own configuration.
            storeFile = configFile.parentFile.toPath()
                .resolve(config.getProperty("storeFile", "npay-upload.p12")).toFile()
            storePassword = config.getProperty("storePassword")
            keyAlias = config.getProperty("keyAlias", "npay-upload")
            keyPassword = config.getProperty("keyPassword", storePassword)
        }
    }

    buildTypes {
        release {
            proguardFiles("proguard-rules.pro")
            signingConfig = signingConfigs.getByName("release")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
