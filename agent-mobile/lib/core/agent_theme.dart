import 'package:flutter/services.dart' show SystemUiOverlayStyle;
import 'package:material_ui/material_ui.dart';

const forest = Color(0xff173d31);
const green = Color(0xff166548);
const leaf = Color(0xffe6f2e4);
const paper = Color(0xfff5f7f2);
const edge = Color(0xffdce4d9);
const muted = Color(0xff495e51);

ThemeData agentTheme({Brightness brightness = Brightness.light}) {
  final dark = brightness == Brightness.dark;
  final canvas = dark ? const Color(0xff101a16) : paper;
  final scheme = ColorScheme.fromSeed(seedColor: green, brightness: brightness)
      .copyWith(
        primary: dark ? const Color(0xff91dbb0) : green,
        onPrimary: dark ? const Color(0xff103a29) : Colors.white,
        secondary: dark ? const Color(0xffbcd6bd) : forest,
        surface: dark ? const Color(0xff192720) : Colors.white,
        onSurface: dark ? const Color(0xffeff3e9) : forest,
        onSurfaceVariant: dark ? const Color(0xffb9cabe) : muted,
        surfaceContainerHighest: dark ? const Color(0xff294235) : leaf,
        outlineVariant: dark ? const Color(0xff42574a) : edge,
        tertiary: dark ? const Color(0xfff2c77d) : const Color(0xff805800),
        tertiaryContainer: dark
            ? const Color(0xff3e321e)
            : const Color(0xfffff2d6),
        onTertiaryContainer: dark
            ? const Color(0xfff5d99d)
            : const Color(0xff795300),
      );
  final base = ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    fontFamily: 'Manrope',
  );
  final border = OutlineInputBorder(
    borderRadius: BorderRadius.circular(14),
    borderSide: BorderSide(
      color: dark ? scheme.outline : scheme.outlineVariant,
    ),
  );
  return base.copyWith(
    scaffoldBackgroundColor: canvas,
    appBarTheme: AppBarTheme(
      backgroundColor: canvas,
      foregroundColor: scheme.onSurface,
      systemOverlayStyle:
          (dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark)
              .copyWith(
                statusBarColor: Colors.transparent,
                systemNavigationBarColor: canvas,
                systemNavigationBarIconBrightness: dark
                    ? Brightness.light
                    : Brightness.dark,
              ),
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
    ),
    cardTheme: CardThemeData(
      color: scheme.surface,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: BorderSide(color: scheme.outlineVariant),
      ),
    ),
    textTheme: base.textTheme.copyWith(
      headlineMedium: base.textTheme.headlineMedium?.copyWith(
        color: scheme.onSurface,
        fontWeight: FontWeight.w700,
        letterSpacing: -0.8,
      ),
      titleLarge: base.textTheme.titleLarge?.copyWith(
        color: scheme.onSurface,
        fontWeight: FontWeight.w700,
        letterSpacing: -0.35,
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: dark ? canvas : scheme.surface,
      border: border,
      enabledBorder: border,
      focusedBorder: border.copyWith(
        borderSide: BorderSide(color: scheme.primary, width: 2),
      ),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: scheme.surface,
      indicatorColor: scheme.surfaceContainerHighest,
      height: 72,
    ),
    dividerTheme: DividerThemeData(color: scheme.outlineVariant, thickness: 1),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(48, 48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size(48, 46),
        side: BorderSide(color: scheme.outlineVariant),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
    ),
  );
}
