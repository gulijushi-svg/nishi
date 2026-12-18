# kotlinx.serialization
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** { *** Companion; }
-keepclasseswithmembers class kotlinx.serialization.json.** { kotlinx.serialization.KSerializer serializer(...); }
-keep,includedescriptorclasses class com.fengkao.timetable.**$$serializer { *; }
-keepclassmembers class com.fengkao.timetable.** { *** Companion; }
-keepclasseswithmembers class com.fengkao.timetable.** { kotlinx.serialization.KSerializer serializer(...); }

# OkHttp
-dontwarn okhttp3.**
-dontwarn okio.**


# Retrofit / Gson model retention
-keepattributes Signature, InnerClasses, EnclosingMethod, RuntimeVisibleAnnotations, RuntimeVisibleParameterAnnotations
# 只有洗衣服务（Retrofit + Gson 反射）需要保留字段名；其余 data 层用 kotlinx.serialization / org.json，
# 不依赖反射，交给 R8 正常混淆与裁剪（原来整个 data.** 原样保留，包体更大、也更容易被逆向）。
-keep,allowobfuscation interface com.fengkao.timetable.data.wash.** { *; }
-keepclassmembers,allowobfuscation class * {
    @retrofit2.http.* <methods>;
}
-keep class com.fengkao.timetable.data.wash.** { *; }
-keepclassmembers class com.fengkao.timetable.data.wash.** { *; }
-dontwarn retrofit2.**
-dontwarn okhttp3.**
-dontwarn javax.annotation.**
-keepclassmembers class com.fengkao.timetable.ui.pocket.WebActivity$Bridge {
    @android.webkit.JavascriptInterface <methods>;
}

# 快递取件：EncryptedSharedPreferences 依赖 Tink，远程密钥下载用不到。
-dontwarn com.google.errorprone.annotations.**
-dontwarn javax.annotation.**
-dontwarn com.google.api.client.http.**
-dontwarn org.joda.time.**
-keep class com.google.crypto.tink.** { *; }
-keep class com.fengkao.timetable.data.pickup.** { *; }
-keepclassmembers class com.fengkao.timetable.ui.pickup.** {
    @android.webkit.JavascriptInterface <methods>;
}
