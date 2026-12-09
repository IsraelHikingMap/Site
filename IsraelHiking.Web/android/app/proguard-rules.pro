# Stack traces from play console are only readable through the mapping file that is built
# alongside the bundle, and only if the line numbers survive to be mapped back. The source file
# names are renamed rather than kept, so they carry nothing but the line number.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# R8 merges this helper into one class with WorkManager's, which a BOOT_COMPLETED receiver reaches,
# and play console then reports the dataSync foreground service it starts as started on boot.
-keep class androidx.core.app.ServiceCompat$Api34Impl { *; }
