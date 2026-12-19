import java.io.File

plugins {
    id("com.android.library")
}

android {
    namespace = "com.whatsappplus.ext"
    compileSdk = 35

    defaultConfig {
        minSdk = 23
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}

val buildExtensionDex by tasks.registering(Exec::class) {
    dependsOn("compileReleaseJavaWithJavac")
    val outDir = layout.buildDirectory.dir("outputs/extension").get().asFile
    val classesDir = layout.buildDirectory.dir("intermediates/javac/release/compileReleaseJavaWithJavac/classes").get().asFile
    val sdkDir = android.sdkDirectory
    val buildToolsDir = File(sdkDir, "build-tools")
    val latestBuildTools = buildToolsDir.listFiles()
        ?.filter { it.isDirectory }
        ?.maxByOrNull { it.name }
        ?: error("No Android build-tools found in $buildToolsDir")
    val d8Name = if (System.getProperty("os.name").lowercase().contains("win")) "d8.bat" else "d8"
    val d8Bin = File(latestBuildTools, d8Name)
    val androidJar = File(sdkDir, "platforms/android-${android.compileSdk}/android.jar")

    inputs.dir(classesDir)
    outputs.file(File(outDir, "extension.dex"))

    doFirst {
        outDir.mkdirs()
        val classFiles = classesDir.walkTopDown().filter { it.isFile && it.extension == "class" }.map { it.absolutePath }.toList()
        if (classFiles.isEmpty()) error("No compiled .class files found in $classesDir")
        val cmd = mutableListOf(
            d8Bin.absolutePath,
            "--release",
            "--min-api", "23",
            "--lib", androidJar.absolutePath,
            "--output", outDir.absolutePath
        )
        cmd.addAll(classFiles)
        commandLine(cmd)
    }

    doLast {
        val produced = File(outDir, "classes.dex")
        val target = File(outDir, "extension.dex")
        if (produced.exists()) {
            produced.copyTo(target, overwrite = true)
            produced.delete()
        }
        val coreRes = rootProject.file("patcher-core/src/main/resources/extension.dex")
        coreRes.parentFile.mkdirs()
        target.copyTo(coreRes, overwrite = true)

        val appAssets = rootProject.file("app/src/main/assets/extension.dex")
        appAssets.parentFile.mkdirs()
        target.copyTo(appAssets, overwrite = true)
    }
}
