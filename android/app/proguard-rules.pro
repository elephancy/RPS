# Retrofit suspend signatures retain their generic response types.
-keepattributes Signature,InnerClasses,EnclosingMethod,RuntimeVisibleAnnotations,AnnotationDefault

# Keep Retrofit API interfaces and all kotlinx.serialization data models intact under R8.
-keep interface me.elfeel.rps.data.RpsApi { *; }
-keep class me.elfeel.rps.data.** { *; }
-keepclassmembers class me.elfeel.rps.data.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
