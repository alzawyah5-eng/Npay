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
      var qualified = false, trialRequests = 0;
      final terms = {
        'digest': 'signed-test-digest',
        'feeMinor': '10',
        'debitMinor': '110',
        'maxDebitMinor': '110',
        'currency': currency,
        'receiveMinor': '12000',
        'expiresAt': '2031-01-01T00:00:00Z',
      };
      final draft = {
        'id': 'test-id',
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
          } else if (path.endsWith('/finxplor/drafts') &&
              request.method == 'GET' &&
              request.url.query.isEmpty) {
            result = {'drafts': []};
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
          } else if (path.endsWith('/finxplor/drafts') &&
              request.method == 'POST') {
            expect(jsonDecode(request.body), {
              'optionId': id,
              'amountMinor': '100',
              'currency': currency,
              'agentRateId': 'published-id',
            });
            submitted.add(request.headers['Idempotency-Key']!);
            result = draft;
          } else if (path.endsWith('/test-id/readiness')) {
            result = {
              'submittable': qualified && trialRequests == 0,
              'blockers': qualified ? [] : ['FIRM_PRICING_REQUIRED'],
              if (qualified && trialRequests == 0) 'terms': terms,
              if (trialRequests > 0)
                'trial': {
                  ...terms,
                  'state': 'COMPLETED',
                  'providerReference': 'SYNTHETIC-REF',
                  'actual': {
                    'fee': {'currency': 'USD', 'amountMinor': '10'},
                    'totalDebit': {'currency': 'USD', 'amountMinor': '110'},
                    'walletDebit': {'currency': 'USD', 'amountMinor': '110'},
                    'receive': {'currency': currency, 'amountMinor': '12000'},
                  },
                },
            };
          } else if (path.endsWith('/test-id/submit')) {
            expect(request.headers['Idempotency-Key'], 'test-id');
            expect(jsonDecode(request.body), {
              'termsDigest': 'signed-test-digest',
            });
            trialRequests++;
            result = {...terms, 'state': 'AWAITING_CHECKER'};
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
      expect(find.text('1 USD = 120 $currency'), findsOneWidget);
      await tap(
        '${method == 'BankAccount' ? 'Bank account' : method} · Test institution',
      );
      await tester.enterText(find.byType(TextField).first, '1.00');
      await tap('Get estimate and save draft');
      expect(find.text('$currency 120.00'), findsOneWidget);
      expect(find.text('Draft saved'), findsOneWidget);
      await tap('Check submission requirements');
      expect(
        find.text('A binding fee and final USD debit are required.'),
        findsOneWidget,
      );
      qualified = true;
      await tap('Check submission requirements');
      await tap('Submit for checker approval');
      expect(find.text('Transfer status · AWAITING_CHECKER'), findsOneWidget);
      await tap('Refresh transfer status');
      expect(find.text('Finxplor reference SYNTHETIC-REF'), findsOneWidget);
      expect(find.text('Wallet debit · USD 1.10'), findsOneWidget);
      expect(trialRequests, 1);
      await tap('Done');
      await tap(country);
      await tap('Saved drafts');
      expect(find.text('Npay reference test-id'), findsOneWidget);
      expect(submitted, hasLength(1));
    });
  }
}
