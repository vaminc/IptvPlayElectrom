import java.io.FileInputStream
import java.util.Properties

plugins {
    id("com.android.application")
}

val keystorePropertiesFile = rootProject.file("keystore.properties")
val keystoreProperties = Properties()
if (keystorePropertiesFile.exists()) {
    FileInputStream(keystorePropertiesFile).use { keystoreProperties.load(it) }
}

val webDist = rootProject.projectDir.parentFile.resolve("WebPlayer/dist")
val generatedAssets = layout.buildDirectory.dir("generated/webplayerAssets")

val syncWebPlayerAssets by tasks.registering(Sync::class) {
    doFirst {
        if (!webDist.resolve("index.html").isFile) {
            throw org.gradle.api.GradleException(
                "WebPlayer/dist/index.html não encontrado. Rode 'npm run build' em WebPlayer antes de gerar o APK."
            )
        }
    }
    from(webDist) {
        include("index.html", "favicon.svg", "assets/**")
    }
    into(generatedAssets.map { it.dir("www") })
}

android {
    namespace = "com.iptvelectrom.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.iptvelectrom.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
    }

    buildFeatures {
        buildConfig = true
    }

    signingConfigs {
        if (keystorePropertiesFile.exists()) {
            create("release") {
                storeFile = rootProject.file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        getByName("debug") {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
        getByName("release") {
            isMinifyEnabled = false
            if (keystorePropertiesFile.exists()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    sourceSets["main"].assets.srcDir(generatedAssets)

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

tasks.named("preBuild") {
    dependsOn(syncWebPlayerAssets)
}
