# Moss V2.2 ProGuard / R8 Rules
# Preserve Capacitor JS <-> Java reflection, annotations, and WebView interfaces under R8 minification.

-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,SourceFile,LineNumberTable

# Keep all Moss companion classes (Activities, Plugins, WidgetProvider, inner listeners)
-keep class ai.moss.companion.** { *; }

# Keep Capacitor core runtime, Bridge, Plugins, and reflection targets
-keep class com.getcapacitor.** { *; }
-keep interface com.getcapacitor.** { *; }
-dontwarn com.getcapacitor.**

# Keep all Capacitor plugins, plugin methods, and permission/activity callbacks
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclasseswithmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
}
-keepclasseswithmembers class * {
    @com.getcapacitor.annotation.PermissionCallback <methods>;
}
-keepclasseswithmembers class * {
    @com.getcapacitor.annotation.ActivityCallback <methods>;
}

# Keep WebView @JavascriptInterface methods intact under R8
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep Android AppWidgetProvider implementations
-keep public class * extends android.appwidget.AppWidgetProvider { *; }
