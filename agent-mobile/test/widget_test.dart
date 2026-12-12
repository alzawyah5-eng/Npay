import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/main.dart';

void main() {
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
      await tester.enterText(
        find.byType(TextField).first,
        'test@example.invalid',
      );
      await tester.enterText(find.byType(TextField).last, 'mobile test');
      await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
      await tester.pumpAndSettle();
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
        await tester.tap(find.text('Send money'));
        await tester.pumpAndSettle();
        expect(find.text('Bangladesh'), findsOneWidget);
        expect(find.text('Philippines'), findsOneWidget);
        await tester.ensureVisible(find.text('Philippines'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Philippines'));
        await tester.pumpAndSettle();
        expect(find.text('Sender details'), findsOneWidget);
        expect(find.textContaining('Philippines · GCash'), findsOneWidget);
        await tester.enterText(find.byType(TextFormField).first, 'Test Sender');
        await tester.enterText(find.byType(TextFormField).last, 'UIN-123');
        Future<void> press(String label) async {
          final button = find.text(label);
          if (button.evaluate().isEmpty) {
            await tester.scrollUntilVisible(
              button,
              180,
              scrollable: find.byType(Scrollable).first,
            );
          }
          await Scrollable.ensureVisible(
            tester.element(button),
            alignment: 0.5,
          );
          await tester.pumpAndSettle();
          await tester.tap(button);
          await tester.pumpAndSettle();
        }

        await press('Continue');
        await tester.enterText(
          find.byType(TextFormField).first,
          'Test Recipient',
        );
        await tester.enterText(find.byType(TextFormField).last, '09123456789');
        await press('Continue');
        await tester.enterText(find.byType(TextFormField).first, '20.05');
        await press('Review details');
        expect(find.text('Review transfer'), findsOneWidget);
        expect(find.text('AED 20.05'), findsOneWidget);
        await press('Keep draft');
        expect(find.text('Draft · not submitted'), findsOneWidget);
        await press('Back to home');
        await press('Send money');
        expect(find.text('Draft · not submitted'), findsOneWidget);
        await press('Start a new transfer');
        await press('Bangladesh');
        expect(find.text('Bangladesh · sandbox'), findsOneWidget);
        expect(find.text('Test Sender'), findsNothing);
      }
      api.close();
    });
  }
}
