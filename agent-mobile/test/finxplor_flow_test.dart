import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/main.dart';

void main() {
  for (final (country, currency, method) in [
    ('Bangladesh', 'BDT', 'COTC'),
    ('Pakistan', 'PKR', 'BankAccount'),
    ('India', 'INR', 'BankAccount'),
    ('India', 'INR', 'UPI'),
  ]) {
    testWidgets('$country $method quote, saved draft and history', (
      tester,
    ) async {
      final id = 'abc', submitted = <String>[];
      final draft = {
        'id': 'test-id',
        'source': {'currency': 'USD', 'amountMinor': '100'},
        'receive': {'currency': currency, 'amountMinor': '12000'},
        'institution': 'Test institution',
        'deliveryMethod': method,
        'exchangeRate': '120',
        'review': null,
        'observedAt': '2026-12-07T10:00:00Z',
      };
      final client = MockClient((request) async {
        final path = request.url.path;
        Object result;
        if (path.endsWith('/login')) {
          result = {
            'principal': {
              'name': 'Operator',
              'email': 'test@example.invalid',
              'role': 'agent',
            },
            'token': 'test-session',
          };
        } else {
          expect(request.headers['Authorization'], 'Bearer test-session');
          if (path.endsWith('/finxplor/routes')) {
            result = {
              'options': [
                {
                  'currency': currency,
                  'optionId': id,
                  'label': 'Test institution',
                  'branch': '',
                  'deliveryMethod': method,
                },
              ],
            };
          } else if (path.endsWith('/finxplor/drafts') &&
              request.method == 'POST') {
            expect(jsonDecode(request.body), {
              'optionId': id,
              'amountMinor': '100',
              'currency': currency,
            });
            submitted.add(request.headers['Idempotency-Key']!);
            result = draft;
          } else if (path.endsWith('/test-id/readiness')) {
            result = {
              'submittable': false,
              'blockers': ['FIRM_PRICING_REQUIRED'],
            };
          } else if (path.endsWith('/finxplor/drafts')) {
            expect(request.url.queryParameters['currency'], currency);
            result = {
              'drafts': [draft],
            };
          } else {
            fail('Unexpected API path');
          }
        }
        return http.Response(
          jsonEncode(result),
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      await tester.pumpWidget(NpayApp(api: NpayApi(client: client)));
      Future<void> tap(String text) async {
        final target = text == 'Sign in'
            ? find.widgetWithText(FilledButton, text)
            : find.text(text);
        await tester.ensureVisible(target);
        await tester.pumpAndSettle();
        await tester.tap(target);
        await tester.pumpAndSettle();
      }

      await tester.enterText(
        find.byType(TextField).first,
        'agent@example.invalid',
      );
      await tester.enterText(find.byType(TextField).last, 'test-password');
      await tap('Sign in');
      await tap('Send money');
      await tap(country);
      await tap(
        '${method == 'BankAccount' ? 'Bank account' : method} · Test institution',
      );
      await tester.enterText(find.byType(TextField).first, '1.00');
      await tap('Get estimate and save draft');
      expect(find.text('$currency 120.00'), findsOneWidget);
      expect(find.text('Draft saved · awaiting firm pricing'), findsOneWidget);
      await tap('Check submission requirements');
      expect(
        find.text('A binding fee and final USD debit are required.'),
        findsOneWidget,
      );
      await tap('Done');
      await tap(country);
      await tap('Saved drafts');
      expect(find.text('Npay reference test-id'), findsOneWidget);
      expect(submitted, hasLength(1));
    });
  }
}
