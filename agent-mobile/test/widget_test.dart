import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/features/accounts/presentation/agent_welcome.dart';
import 'package:npay_agent/main.dart';

// The balance card continuously animates while Home is visible.
Future<void> pumpHome(WidgetTester tester) async {
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 500));
  await tester.pump(const Duration(milliseconds: 500));
}

void main() {
  testWidgets('the launch marker stays put while the dotted loop grows', (tester) async {
    await tester.pumpWidget(MaterialApp(home: AgentWelcome(onSignIn: () {})));
    final trail = find.descendant(
      of: find.byType(AgentWelcome),
      matching: find.byWidgetPredicate((w) => w is CustomPaint && w.painter != null),
    ).first;
    List<Offset> dots() {
      final canvas = TestRecordingCanvas();
      tester.widget<CustomPaint>(trail).painter!.paint(canvas, const Size(390, 380));
      return [for (final call in canvas.invocations)
        if (call.invocation.memberName == #drawCircle)
          call.invocation.positionalArguments.first as Offset];
    }
    final launch = dots();
    expect(launch, [const Offset(42, 292), const Offset(42, 292)]);
    await tester.pump(const Duration(seconds: 3));
    final midway = dots();
    expect(midway.length, greaterThan(launch.length));
    await tester.pump(const Duration(seconds: 3));
    final landed = dots();
    expect(landed.take(midway.length), orderedEquals(midway));
    expect(landed.length, greaterThan(midway.length));
  });

  testWidgets('welcome uses themed rockets and the tour returns to real sign-in', (tester) async {
    await tester.pumpWidget(const NpayApp());
    await tester.pumpAndSettle();
    Finder rocket(String mode) => find.image(AssetImage('assets/branding/welcome/rocket-$mode.png'));
    expect(rocket('light'), findsOneWidget);
    final light = tester.getSize(rocket('light'));
    expect(find.byType(IconButton), findsNothing);
    expect(find.byTooltip('Dark mode'), findsNothing);
    tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
    addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
    await tester.pumpAndSettle();
    expect(rocket('dark'), findsOneWidget);
    final dark = tester.getSize(rocket('dark'));
    expect(dark.width * 1721 / 1754, closeTo(light.width * 1717 / 1752, .01));
    expect(dark.height * 859 / 897, closeTo(light.height * 852 / 897, .01));
    await tester.tap(find.text('How it works'));
    await tester.pumpAndSettle();
    for (final title in ['Verify a customer', 'Prepare a transfer', 'Track the transfer']) {
      expect(find.text(title), findsOneWidget);
      await tester.tap(find.text(title == 'Track the transfer' ? 'Done' : 'Next'));
      await tester.pumpAndSettle();
    }
    await tester.tap(find.byKey(const ValueKey('welcome-sign-in')));
    await tester.pumpAndSettle();
    expect(find.text('Agent sign in'), findsOneWidget);
    expect(find.byType(TextField), findsNWidgets(2));
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(find.text('Welcome to Npay.'), findsOneWidget);
  });

  testWidgets('agent sign-in is centered and scrolls above the keyboard', (
    tester,
  ) async {
    final view = tester.view;
    view.devicePixelRatio = 1;
    view.physicalSize = const Size(390, 844);
    addTearDown(view.reset);
    await tester.pumpWidget(const NpayApp());
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('welcome-sign-in')));
    await tester.pumpAndSettle();

    final form = find
        .ancestor(
          of: find.text('Agent sign in'),
          matching: find.byType(Container),
        )
        .first;
    final viewport = find
        .ancestor(
          of: find.byType(SingleChildScrollView),
          matching: find.byType(Center),
        )
        .first;
    expect(tester.getCenter(form), tester.getCenter(viewport));

    view.viewInsets = const FakeViewPadding(bottom: 340);
    await tester.showKeyboard(find.byType(TextField).last);
    await tester.pumpAndSettle();
    final recover = find.text('Recover access');
    await tester.ensureVisible(recover);
    await tester.pumpAndSettle();
    expect(recover.hitTestable(), findsOneWidget);
    expect(tester.getRect(recover).bottom, lessThanOrEqualTo(504));
    expect(tester.takeException(), isNull);
  });

  testWidgets('sign-in shows account access actions without profile links', (
    tester,
  ) async {
    await tester.pumpWidget(const NpayApp());
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('welcome-sign-in')));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Recover access'));
    expect(find.text('Activate account'), findsOneWidget);
    for (final title in [
      'Guided practice',
      'Privacy policy',
      'Terms and conditions',
      'Delete account',
    ]) {
      expect(find.text(title), findsNothing);
    }
  });
  for (final role in ['admin', 'agent']) {
    testWidgets('$role mobile home', (tester) async {
      final api = NpayApi(
        client: MockClient(
          (r) async => http.Response(
            jsonEncode(
              r.url.path.endsWith('login')
                  ? {
                      'principal': {
                        'role': role,
                        'name': 'Operator',
                        'email': 'test@example.invalid',
                      },
                      'token': 'session',
                    }
                  : r.url.path.endsWith('/workspace/home')
                  ? {
                      'wallet': {
                        'restricted': false,
                        'availableMinor': '20000',
                        'reservedMinor': '0',
                      },
                    }
                  : {'agent': null, 'drafts': []},
            ),
            200,
          ),
        ),
      );
      await tester.pumpWidget(NpayApp(api: api));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('welcome-sign-in')));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byType(TextField).first,
        'test@example.invalid',
      );
      await tester.enterText(find.byType(TextField).last, 'mobile test');
      await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
      if (role == 'agent') {
        await pumpHome(tester);
      } else {
        await tester.pumpAndSettle();
      }
      if (role == 'admin') {
        expect(find.text('Personal information'), findsNothing);
        await tester.tap(find.widgetWithText(FilledButton, 'Add agent'));
        await tester.pumpAndSettle();
        expect(find.text('Step 1 of 4'), findsOneWidget);
        expect(find.text('Personal information'), findsOneWidget);
        final next = find.widgetWithText(FilledButton, 'Continue');
        await tester.ensureVisible(next);
        await tester.tap(next);
        await tester.pumpAndSettle();
        expect(find.text('This field is required.'), findsWidgets);
        const values = {
          'name': 'Test Agent',
          'email': 'test@example.invalid',
          'mobile': '+971500000001',
          'nationality': 'Test',
          'emiratesId': '784200000000001',
          'idExpiry': '2030-01-01',
          'address': 'Test address',
        };
        for (final entry in values.entries) {
          final field = find.byKey(ValueKey(entry.key));
          await tester.ensureVisible(field);
          await tester.enterText(field, entry.value);
        }
        await tester.ensureVisible(next);
        await tester.tap(next);
        await tester.pumpAndSettle();
        expect(find.text('Step 2 of 4'), findsOneWidget);
        final back = find.widgetWithText(TextButton, 'Back');
        await tester.ensureVisible(back);
        await tester.tap(back);
        await tester.pumpAndSettle();
        expect(find.text('Test Agent'), findsOneWidget);
        await tester.tap(find.widgetWithText(TextButton, 'Cancel'));
        await tester.pumpAndSettle();
        expect(find.widgetWithText(FilledButton, 'Add agent'), findsOneWidget);
        expect(find.text('Send money'), findsNothing);
      } else {
        expect(find.text('Request top-up'), findsOneWidget);
        await tester.tap(find.byTooltip('Profile and support'));
        await tester.pumpAndSettle();
        final signOut = find.text('Sign out');
        expect(find.text('Account security').hitTestable(), findsOneWidget);
        expect(signOut.hitTestable(), findsOneWidget);
        final footer = tester.getCenter(signOut);
        await tester.drag(find.byTooltip('Light'), const Offset(56, 0));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        await tester.tap(find.byTooltip('Dark'));
        await tester.pumpAndSettle();
        expect(
          Theme.of(tester.element(find.text('Profile & support'))).brightness,
          Brightness.dark,
        );
        for (final title in [
          'Privacy policy',
          'Terms and conditions',
          'Delete account',
        ]) {
          final tile = find.widgetWithText(ListTile, title);
          await tester.dragUntilVisible(
            tile.hitTestable(),
            find.byType(ListView).first,
            const Offset(0, -220),
          );
          await tester.pumpAndSettle();
          expect(tester.getCenter(signOut), footer);
          await tester.tap(tile);
          await tester.pumpAndSettle();
          expect(find.widgetWithText(AppBar, title), findsOneWidget);
          await tester.pageBack();
          await tester.pumpAndSettle();
        }
        await tester.tap(signOut);
        await tester.pumpAndSettle();
        expect(find.text('Sign out of Npay?'), findsOneWidget);
        await tester.tap(find.text('Cancel'));
        await tester.pumpAndSettle();
        await tester.pageBack();
        await pumpHome(tester);
        await tester.tap(find.text('Send money'));
        await tester.pumpAndSettle();
        expect(find.text('Bangladesh'), findsOneWidget);
        expect(find.text('Philippines'), findsOneWidget);
        await tester.ensureVisible(find.text('Philippines'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Philippines'));
        await tester.pumpAndSettle();
        expect(find.text('Payment gateway'), findsOneWidget);
        await tester.pageBack();
        await tester.pumpAndSettle();
        await tester.pageBack();
        await pumpHome(tester);
        await tester.tap(find.text('Transfers').last);
        await tester.pumpAndSettle();
        final start = find.text('New transfer');
        await tester.ensureVisible(start);
        await tester.tap(start);
        await tester.pumpAndSettle();
        for (final country in [
          'India',
          'Pakistan',
          'Philippines',
          'Bangladesh',
        ]) {
          expect(find.text(country), findsOneWidget);
        }
      }
      api.close();
    });
  }
}
