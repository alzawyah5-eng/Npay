import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/agent_theme.dart';
import 'package:npay_agent/main.dart';

void main() {
  testWidgets('appearance follows the device and remembers a manual choice', (
    tester,
  ) async {
    FlutterSecureStorage.setMockInitialValues({});
    final dispatcher = tester.platformDispatcher;
    dispatcher.platformBrightnessTestValue = Brightness.dark;
    addTearDown(dispatcher.clearPlatformBrightnessTestValue);
    Brightness brightness() =>
        Theme.of(tester.element(find.text('Agent sign in'))).brightness;

    await tester.pumpWidget(const NpayApp());
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('welcome-sign-in')));
    await tester.pumpAndSettle();
    expect(brightness(), Brightness.dark);
    dispatcher.platformBrightnessTestValue = Brightness.light;
    await tester.pumpAndSettle();
    expect(brightness(), Brightness.light);
    dispatcher.platformBrightnessTestValue = Brightness.dark;
    await tester.pumpAndSettle();
    expect(brightness(), Brightness.dark);
    final sun = tester.getCenter(find.byTooltip('Light'));
    final moon = tester.getCenter(find.byTooltip('Dark'));
    await tester.dragFrom(moon, sun - moon);
    await tester.pumpAndSettle();
    expect(brightness(), Brightness.light);
    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pumpAndSettle();
    await tester.pumpWidget(const NpayApp());
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('welcome-sign-in')));
    await tester.pumpAndSettle();
    expect(brightness(), Brightness.light);
    expect(find.byTooltip('Use device setting'), findsNothing);
    dispatcher.platformBrightnessTestValue = Brightness.light;
    await tester.pumpAndSettle();
    expect(brightness(), Brightness.light);
    await tester.dragFrom(sun, moon - sun);
    await tester.pumpAndSettle();
    expect(brightness(), Brightness.dark);
    await tester.tap(find.text('العربية'));
    await tester.pumpAndSettle();
    final rtlSun = tester.getCenter(find.byTooltip('فاتح'));
    final rtlMoon = tester.getCenter(find.byTooltip('داكن'));
    expect(rtlSun.dx, greaterThan(rtlMoon.dx));
    await tester.dragFrom(rtlMoon, rtlSun - rtlMoon);
    await tester.pumpAndSettle();
    expect(
      Theme.of(tester.element(find.byTooltip('فاتح'))).brightness,
      Brightness.light,
    );
  });

  test('dark text, actions and status colours have readable contrast', () {
    final scheme = agentTheme(brightness: Brightness.dark).colorScheme;
    for (final (text, background) in [
      (scheme.onSurface, scheme.surface),
      (scheme.onSurfaceVariant, scheme.surface),
      (scheme.onPrimary, scheme.primary),
      (scheme.primary, scheme.surfaceContainerHighest),
      (scheme.onTertiaryContainer, scheme.tertiaryContainer),
      (scheme.onErrorContainer, scheme.errorContainer),
    ]) {
      final luminances = [
        text.computeLuminance(),
        background.computeLuminance(),
      ]..sort();
      expect(
        (luminances.last + .05) / (luminances.first + .05),
        greaterThanOrEqualTo(4.5),
      );
    }
  });
}
