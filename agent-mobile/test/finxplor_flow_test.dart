import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/main.dart';

void main() {
  for (final (country, currency, method, institution) in [
    ('Bangladesh', 'BDT', 'COTC', 'Janata Bank'),
    ('Pakistan', 'PKR', 'BankAccount', 'JazzCash'),
    ('Pakistan', 'PKR', 'BankAccount', 'Easypaisa'),
    ('India', 'INR', 'BankAccount', 'SBI'),
    ('India', 'INR', 'UPI', 'UPI Transfer'),
  ]) {
    testWidgets(
      '$country $institution quote, consent, payment evidence and confirmation',
      (tester) async {
        tester.platformDispatcher.accessibilityFeaturesTestValue =
            const FakeAccessibilityFeatures(disableAnimations: true);
        addTearDown(
          tester.platformDispatcher.clearAccessibilityFeaturesTestValue,
        );
        final useSaved = institution == 'SBI';
        final id = 'abc', submitted = <String>[];
        final draft = {
          'id': 'test-id',
          'customerId': 'customer-id',
          'source': {'currency': 'AED', 'amountMinor': '100'},
          'fee': {'currency': 'AED', 'amountMinor': '500'},
          'totalDebit': {'currency': 'AED', 'amountMinor': '600'},
          'receive': {'currency': currency, 'amountMinor': '12000'},
          'institution': institution,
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
        final simulation = <String, dynamic>{
          'stage': 'QUOTED',
          'expiresAt': DateTime.now()
              .toUtc()
              .add(const Duration(minutes: 5))
              .toIso8601String(),
          'fee': {'currency': 'AED', 'amountMinor': '500'},
          'total': {'currency': 'AED', 'amountMinor': '600'},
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
            } else if (path.endsWith('/recipients')) {
              expect(
                request.url.queryParameters['optionId'],
                isIn([id, 'second-branch']),
              );
              result = {
                'customerId': 'customer-id',
                'optionId': request.url.queryParameters['optionId'],
                'items': [
                  if (useSaved &&
                      request.url.queryParameters['optionId'] ==
                          'second-branch')
                    {
                      'id': 'saved-id',
                      'customerId': 'customer-id',
                      'optionId': 'second-branch',
                      'legalName': 'Saved beneficiary',
                      'maskedReference': '****1234',
                    },
                ],
              };
            } else if (path.endsWith('/finxplor/routes')) {
              result = {
                'options': [
                  {
                    'currency': currency,
                    'optionId': id,
                    'label': institution,
                    'branch': '',
                    'deliveryMethod': method,
                  },
                  if (useSaved)
                    {
                      'currency': currency,
                      'optionId': 'second-branch',
                      'label': institution,
                      'branch': 'Second branch',
                      'deliveryMethod': method,
                    },
                ],
              };
            } else if (path.endsWith('/finxplor/pricing')) {
              result = {
                'rates': [
                  {
                    'id': 'published-id',
                    'baseCurrency': 'AED',
                    'source': 'MANUAL',
                    'currency': currency,
                    'rate': '120',
                    'expiresAt': '2099-01-01T00:00:00Z',
                  },
                ],
              };
            } else if (path.endsWith('/finxplor/simulation-quotes') &&
                request.method == 'POST') {
              expect(jsonDecode(request.body), {
                'optionId': useSaved ? 'second-branch' : id,
                'amountMinor': '100',
                'currency': currency,
                'agentRateId': 'published-id',
                'sourceCurrency': 'AED',
                'customerId': 'customer-id',
                'recipient': {
                  if (useSaved)
                    'savedRecipient': 'saved-id'
                  else ...{
                    'legalName': 'Test Recipient',
                    'reference': method == 'UPI' ? 'demo@upi' : '1234567890',
                  },
                  'purpose': 'Family support',
                  'deliveryMethod': method,
                  'receiveMinor': '12000',
                },
              });
              submitted.add(request.headers['Idempotency-Key']!);
              if (useSaved && submitted.length == 1) {
                return http.Response(
                  '{"message":"Quote response interrupted."}',
                  503,
                );
              }
              result = {...draft, 'simulation': simulation};
            } else if (path.endsWith('/simulation-quotes/test-id/steps')) {
              final next = jsonDecode(request.body)['stage'];
              final (expected, field) = switch (simulation['stage']) {
                'QUOTED' => ('CONSENT_SIMULATED', 'consentAt'),
                'CONSENT_SIMULATED' => ('PAYMENT_SIMULATED', 'evidenceAt'),
                _ => ('SIMULATION_COMPLETE', 'confirmedAt'),
              };
              expect(next, expected);
              simulation['stage'] = next;
              simulation[field] = DateTime.now().toIso8601String();
              result = {...draft, 'simulation': simulation};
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
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('welcome-sign-in')));
        await tester.pumpAndSettle();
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
        final routeLabel =
            '$country · ${switch (institution) {
              'SBI' => 'SBI Bank',
              'UPI Transfer' => 'UPI',
              _ => institution,
            }}';
        await tap(routeLabel.split(' · ').last);
        expect(find.text(routeLabel), findsOneWidget);
        await tap('UIN ending 98765432');
        await tap('Beneficiaries');
        expect(find.text(routeLabel), findsNothing);
        expect(
          tester.getTopLeft(find.text('Manage beneficiary')).dy,
          greaterThan(tester.getTopLeft(find.text('Add beneficiary')).dy),
        );
        expect(find.text('Saved beneficiaries'), findsOneWidget);
        if (useSaved) {
          expect(find.text('Saved beneficiary'), findsNothing);
          await tester.tap(find.byType(DropdownButtonFormField<String>));
          await tester.pumpAndSettle();
          await tester.tap(find.textContaining('Second branch').last);
          await tester.pumpAndSettle();
          await tap('Saved beneficiary');
        } else {
          await tap('Add beneficiary');
          expect(find.text('Beneficiary details'), findsOneWidget);
          final referenceLabel = switch (institution) {
            'UPI Transfer' => 'Beneficiary UPI ID',
            'Janata Bank' => 'Cash pickup contact number',
            'JazzCash' || 'Easypaisa' => 'Beneficiary wallet mobile number',
            _ => 'Beneficiary bank account number',
          };
          expect(find.text(referenceLabel), findsOneWidget);
          final fields = find.byType(TextFormField);
          await tester.enterText(fields.at(0), 'Test Recipient');
          if (method == 'UPI') {
            await tester.enterText(fields.at(1), 'missing-bank');
            await tap('Continue to amount');
            expect(
              find.text('Enter a UPI ID in name@bank format.'),
              findsOneWidget,
            );
          }
          await tester.enterText(
            fields.at(1),
            method == 'UPI' ? 'demo@upi' : '1234567890',
          );
          await tap('Continue to amount');
        }
        expect(find.text('1 AED = 120 $currency'), findsOneWidget);
        expect(
          find.bySemanticsLabel('United Arab Emirates flag'),
          findsOneWidget,
        );
        final flag = {
          'INR': 'India',
          'BDT': 'Bangladesh',
          'PKR': 'Pakistan',
        }[currency];
        expect(find.bySemanticsLabel('$flag flag'), findsOneWidget);
        expect(find.text(routeLabel), findsOneWidget);
        await tester.enterText(find.byType(TextField).first, '1.00');
        await tester.enterText(
          find.widgetWithText(TextField, 'Transfer purpose'),
          'Family support',
        );
        await tap('Get estimate');
        if (useSaved) {
          await tap('Retry quote');
        }
        expect(find.text('AED 5.00'), findsOneWidget);
        expect(find.text('AED 6.00'), findsOneWidget);
        expect(find.text(routeLabel), findsOneWidget);
        expect(find.text('Review & consent'), findsOneWidget);
        await tap('Simulate consent');
        expect(find.text(routeLabel), findsOneWidget);
        expect(find.text('Payment evidence'), findsWidgets);
        expect(find.text('Total payable'), findsOneWidget);
        expect(find.text('AED 6.00'), findsOneWidget);
        await tap('Simulate payment');
        expect(find.text(routeLabel), findsOneWidget);
        expect(find.text('Confirm transfer'), findsOneWidget);
        expect(find.text('Total wallet debit'), findsOneWidget);
        expect(find.text('$currency 120.00'), findsOneWidget);
        await tap('Confirm synthetic transfer');
        expect(find.text(routeLabel), findsOneWidget);
        expect(find.text('Simulation complete'), findsOneWidget);
        expect(submitted, hasLength(useSaved ? 2 : 1));
        expect(submitted.toSet(), hasLength(1));
      },
    );
  }
}
