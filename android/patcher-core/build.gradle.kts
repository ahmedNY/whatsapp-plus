plugins {
    id("org.jetbrains.kotlin.jvm")
    application
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    jvmToolchain(17)
}

application {
    mainClass.set("com.whatsappplus.patcher.cli.PatcherCliKt")
}

dependencies {
    implementation("com.android.tools.smali:smali-dexlib2:3.0.9")
    implementation("com.android.tools.build:apksig:8.7.3")
    implementation("org.json:json:20240303")

    testImplementation(kotlin("test"))
    testImplementation("junit:junit:4.13.2")
}
