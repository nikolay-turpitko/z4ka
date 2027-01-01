// z4ka for Android: a thin shell around the web bundle (../web).
// Plugin and library versions are pinned here and in app/build.gradle.kts;
// Gradle, JDK and the Android SDK come from the build environment (README.md).
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
    plugins {
        id("com.android.application") version "9.5.3"
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "z4ka-android"
include(":app")
