pluginManagement {
    // Kotlin 2.4 requires R8 >= 9.1.29 (Android's Kotlin compatibility table).
    buildscript {
        repositories {
            google()
            mavenCentral()
        }
        dependencies { classpath("com.android.tools:r8:9.1.56") }
    }
    repositories {
        maven("https://maven.aliyun.com/repository/google")
        maven("https://maven.aliyun.com/repository/public")
        maven("https://maven.aliyun.com/repository/gradle-plugin")
        google {
            content {
                includeGroupByRegex("com\\.android.*")
                includeGroupByRegex("com\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        maven("https://maven.aliyun.com/repository/google")
        maven("https://maven.aliyun.com/repository/public")
        google()
        mavenCentral()
        // JitPack 只用于 QuickieExtended（扫码），限定 group，避免其它依赖被 JitPack 上的同名包劫持。
        maven("https://jitpack.io") {
            content { includeGroupByRegex("com\\.github\\.T8RIN.*") }
        }
    }
}

rootProject.name = "Nishi"
include(":app")
