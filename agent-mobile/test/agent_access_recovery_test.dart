import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/main.dart';

void main() {
  for (final mode in ['recovery', 'activation']) {
    testWidgets(
      'Agent completes $mode and returns to sign in with registered email',
      (tester) async {
        const email = 'fixture@example.invalid',
            password = 'new-fixture-passphrase';
        final reference = 'a' * 43;
        int requests = 0, redemptions = 0;
        final api = NpayApi(
          client: MockClient((request) async {
            final body = jsonDecode(request.body);
            if (request.url.path.endsWith('/request-recovery')) {
              expect(body, {'email': email});
              requests++;
              return http.Response('{"accepted":true}', 200);
            }
            expect(request.url.path, endsWith('/redeem'));
            expect(body, {
              'email': email,
              'purpose': mode,
              'reference': reference,
              'password': password,
            });
            redemptions++;
            return http.Response(
              jsonEncode({
                'updated': true,
                if (mode == 'activation') 'walletStatus': 'ACTIVE',
              }),
              200,
            );
          }),
        );
        await tester.pumpWidget(NpayApp(api: api));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('welcome-sign-in')));
        await tester.pumpAndSettle();
        await tester.enterText(find.byType(TextField).first, email);
        Future<void> press(String text) async {
          final button = find.text(text).last;
          await tester.ensureVisible(button);
          await tester.pumpAndSettle();
          await tester.tap(button);
          await tester.pumpAndSettle();
        }

        await press(mode == 'recovery' ? 'Recover access' : 'Activate account');
        expect(
          tester
              .widget<TextField>(find.byType(TextField).first)
              .controller!
              .text,
          email,
        );
        if (mode == 'recovery') await press('Request recovery');
        expect(requests, mode == 'recovery' ? 1 : 0);
        final fields = find.byType(TextField);
        await tester.enterText(fields.at(1), 'incomplete');
        await press('Save password');
        expect(
          find.text(
            'Enter the complete private reference from your administrator.',
          ),
          findsOneWidget,
        );
        expect(redemptions, 0);
        await tester.enterText(fields.at(1), reference);
        await tester.enterText(fields.at(2), password);
        await tester.enterText(fields.at(3), password);
        await press('Save password');
        expect(redemptions, 1);
        expect(
          find.text(
            mode == 'activation'
                ? 'Account activated. Sign in to view your AED wallet.'
                : 'Password saved. Sign in with your new credentials.',
          ),
          findsOneWidget,
        );
        await press('Back to sign in');
        expect(
          tester
              .widget<TextField>(find.byType(TextField).first)
              .controller!
              .text,
          email,
        );
        expect(
          tester
              .widget<TextField>(find.byType(TextField).last)
              .controller!
              .text,
          isEmpty,
        );
      },
    );
  }
}
