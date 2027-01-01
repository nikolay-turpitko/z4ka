plugins {
    id("com.android.application")
}

// The web bundle (../web, `go-task build` there) is packed into the APK's
// assets as it is: -Pz4ka.web=<web/dist>. Default: the sibling project's dist/.
val webDir = providers.gradleProperty("z4ka.web")
    .orElse(rootDir.resolve("../web/dist").canonicalPath).get()
val versionCodeProp = providers.gradleProperty("z4ka.versionCode").orElse("1").get().toInt()

android {
    namespace = "z4ka.app"
    compileSdk = 37
    buildToolsVersion = "37.0.0"

    defaultConfig {
        applicationId = "io.github.nikolay_turpitko.z4ka"
        minSdk = 26
        targetSdk = 37
        versionCode = versionCodeProp
        versionName = "0.$versionCodeProp"
    }

    // The debug build is an app of its own: it stands beside the released one
    // and never touches its data. The release APK comes out unsigned; whoever
    // publishes it signs it.
    buildTypes {
        getByName("debug") {
            applicationIdSuffix = ".debug"
        }
    }

    buildFeatures {
        buildConfig = true
    }

    sourceSets {
        getByName("main") {
            assets.directories.add(webDir)
        }
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.18.0")
}
