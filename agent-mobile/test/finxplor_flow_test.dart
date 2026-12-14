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
        'customerId': 'customer-id',
        'source': {'currency': 'USD', 'amountMinor': '100'},
        'receive': {'currency': currency, 'amountMinor': '12000'},
        'institution': 'Test institution',
        'deliveryMethod': method,
        'exchangeRate': '120',
        'agentPrice': {
          'source': 'MANUAL',
          'rate': '120',
          'receive': {'currency': currency, 'amountMinor': '12000'},
        },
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
          if (path.endsWith('/workspace/home')) {
            result = {
              'wallet': {
                'restricted': false,
                'availableMinor': '50000',
                'reservedMinor': '0',
              },
            };
          } else if (path.endsWith('/finxplor/estimates')) {
            result = draft;
          } else if (path.endsWith('/finxplor/drafts') &&
              request.method == 'GET' &&
              request.url.query.isEmpty) {
            result = {'drafts': []};
          } else if (path.endsWith('/workspace/customers')) {
            result = {
              'items': [
                {
                  'id': 'customer-id',
                  'uinSuffix': '98765432',
                  'phoneVerified': true,
                  'status': 'APPROVED',
                  'hasConsent': true,
                },
              ],
            };
          } else if (path.endsWith('/finxplor/routes')) {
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
          } else if (path.endsWith('/finxplor/pricing')) {
            result = {
              'rates': [
                {
                  'id': 'published-id',
                  'source': 'MANUAL',
                  'currency': currency,
                  'rate': '120',
                  'expiresAt': '2099-01-01T00:00:00Z',
                },
              ],
            };
          } else if (path.endsWith('/finxplor/delivery-requests') &&
              request.method == 'POST') {
            expect(jsonDecode(request.body), {
              'optionId': id,
              'amountMinor': '100',
              'currency': currency,
              'agentRateId': 'published-id',
              'customerId': 'customer-id',
              'recipient': {
                'legalName': 'Test Recipient',
                'reference': method == 'UPI' ? 'demo@upi' : '1234567890',
                'purpose': 'Family support',
                'deliveryMethod': method,
                'receiveMinor': '12000',
              },
            });
            submitted.add(request.headers['Idempotency-Key']!);
            result = draft;
          } else if (path.endsWith('/test-id/readiness')) {
            result = {
              'submittable': false,
              'blockers': ['CUSTOMER_PAYOUT_UNAVAILABLE'],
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
        if (target.evaluate().isEmpty) {
          await tester.scrollUntilVisible(
            target,
            180,
            scrollable: find.byType(Scrollable).first,
          );
        }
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
      await tap(method == 'BankAccount' ? 'Bank account' : method);
      await tap('UIN ending 98765432');
      await tap('Beneficiaries');
      final fields = find.byType(TextFormField);
      await tester.enterText(fields.at(0), 'Test Recipient');
      await tester.enterText(
        fields.at(1),
        method == 'UPI' ? 'demo@upi' : '1234567890',
      );
      await tester.enterText(fields.at(2), 'Family support');
      await tap('Continue to amount');
      expect(find.text('1 USD = 120 $currency'), findsOneWidget);
      await tester.enterText(find.byType(TextField).first, '1.00');
      await tap('Get estimate');
      await tap('Save for admin review');
      expect(find.text('$currency 120.00'), findsOneWidget);
      expect(find.text('Draft saved'), findsOneWidget);
      await tap('Check submission requirements');
      expect(
        find.text(
          'This sandbox route can estimate pricing. Customer payout terms and execution are unavailable.',
        ),
        findsOneWidget,
      );
      expect(find.text('Submit for checker approval'), findsNothing);
      expect(submitted, hasLength(1));
    });
  }
}
