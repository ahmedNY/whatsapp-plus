package com.whatsappplus.patcher.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val WhatsAppGreen = Color(0xFF25D366)
private val WhatsAppDarkGreen = Color(0xFF075E54)
private val DarkBg = Color(0xFF0B141A)
private val DarkSurface = Color(0xFF111B21)
private val DarkSurfaceVariant = Color(0xFF202C33)

private val DarkColors = darkColorScheme(
    primary = WhatsAppGreen,
    onPrimary = Color(0xFF062E18),
    primaryContainer = Color(0xFF133A2A),
    onPrimaryContainer = Color(0xFFB7F4CE),
    secondary = Color(0xFF53BDEB),
    background = DarkBg,
    surface = DarkSurface,
    surfaceVariant = DarkSurfaceVariant,
    onBackground = Color(0xFFE9EDEF),
    onSurface = Color(0xFFE9EDEF),
    onSurfaceVariant = Color(0xFF8696A0)
)

private val LightColors = lightColorScheme(
    primary = WhatsAppDarkGreen,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFD9FDD3),
    onPrimaryContainer = Color(0xFF062E18),
    secondary = Color(0xFF00A884),
    background = Color(0xFFF7F8FA),
    surface = Color.White,
    surfaceVariant = Color(0xFFECEFF1)
)

@Composable
fun WhatsAppPlusPatcherTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        content = content
    )
}
