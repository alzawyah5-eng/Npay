import 'dart:convert';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/agent_theme.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/features/practice/presentation/agent_guide.dart';
import 'package:npay_agent/features/practice/presentation/practice_topics.dart';
import 'package:npay_agent/features/support/presentation/support_page.dart';
import 'package:npay_agent/features/transfers/presentation/customer_wallet_transfer.dart';
import 'package:npay_agent/features/transfers/presentation/country_page.dart';
import 'package:npay_agent/features/transfers/bloc/transfer_cubit.dart';
import 'package:npay_agent/features/agent_workspace/data/agent_workspace_repository.dart';
import 'package:npay_agent/features/accounts/data/account_repository.dart';

class _LoadedGuide extends CachingAssetBundle {
  _LoadedGuide(this.manifest);
  final String manifest;
  @override
  Future<String> loadString(String key, {bool cache = true}) async => manifest;
  @override
  Future<ByteData> load(String key) => rootBundle.load(key);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late String manifest;
  setUpAll(() async {
    manifest = await rootBundle.loadString('assets/design/agent_practice.json');
  });
  test('Manrope and every prototype destination are bundled offline', () async {
    expect(agentTheme().textTheme.bodyMedium!.fontFamily, 'Manrope');
    expect(
      (await rootBundle.load(
        'assets/fonts/Manrope-Variable.ttf',
      )).lengthInBytes,
      greaterThan(50000),
    );
    final screens =
        jsonDecode(
              await rootBundle.loadString('assets/design/agent_practice.json'),
            )
            as Map;
    expect(screens.length, 88);
    for (final page in screens.values) {
      for (final part in page['content']) {
        if (part['kind'] == 'action') {
          expect(screens.containsKey(part['to']), isTrue, reason: part['to']);
        }
      }
    }
  });
  testWidgets(
    'opening a saved GCash draft checks its exact quote without sending a transfer',
    (tester) async {
      const customer = 'test-customer', recipient = 'test-beneficiary';
      var reads = 0;
      final api = NpayApi(
        client: MockClient((req) async {
          expect(req.url.path, endsWith('/agent-requests/quote-review'));
          expect(jsonDecode(req.body), {
            'customerId': customer,
            'beneficiaryId': recipient,
            'amountMinor': '125',
            'revision': 2,
          });
          reads++;
          return http.Response(
            jsonEncode({
              'route': 'PHP_GCASH',
              'revision': 3,
              'restricted': false,
              'customerEligible': true,
              'quote': null,
            }),
            200,
          );
        }),
      );
      addTearDown(api.close);
      await tester.pumpWidget(
        MaterialApp(
          theme: agentTheme(),
          home: CustomerWalletTransfer(
            AgentWorkspaceRepository(api),
            saved: {
              'id': 'original-draft',
              'customerId': customer,
              'beneficiaryId': recipient,
              'revision': 2,
              'route': 'PHP_GCASH',
              'amountMinor': '125',
            },
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Amount & quote'), findsOneWidget);
      expect(find.text('Recipient changed'), findsOneWidget);
      expect(find.text('Save transfer draft'), findsNothing);
      expect(reads, 1);
    },
  );
  testWidgets(
    'country picker shows flags and currency-specific delivery methods',
    (tester) async {
      final api = NpayApi(
        client: MockClient((request) async {
          if (request.url.path.endsWith('/workspace/customers')) {
            return http.Response(
              jsonEncode({
                'items': [
                  {
                    'id': 'registered-customer',
                    'uinSuffix': '1234abcd',
                    'status': 'APPROVED',
                    'phoneVerified': false,
                    'transferPhoneVerificationRequired': false,
                    'hasConsent': true,
                  },
                ],
                'next': null,
              }),
              200,
            );
          }
          if (request.url.path.endsWith('/beneficiaries')) {
            if (request.method == 'GET') {
              return http.Response(
                '{"customerId":"registered-customer","items":[]}',
                200,
              );
            }
            expect(request.method, 'POST');
            expect(jsonDecode(request.body)['purpose'], 'Family support');
            return http.Response(
              jsonEncode({
                'customerId': 'registered-customer',
                'id': 'bd-beneficiary',
                'version': 1,
              }),
              200,
            );
          }
          if (request.url.path.endsWith('/mobile/finxplor/routes')) {
            return http.Response(
              jsonEncode({
                'options': [
                  {
                    'optionId': 'a' * 64,
                    'currency': 'BDT',
                    'deliveryMethod': 'COTC',
                    'label': 'Cash pickup',
                    'branch': '',
                  },
                  {
                    'optionId': 'b' * 64,
                    'currency': 'PKR',
                    'deliveryMethod': 'BankAccount',
                    'label': 'Test bank',
                    'branch': '',
                  },
                ],
                'estimateOptions': [],
              }),
              200,
            );
          }
          return http.Response('{}', 200);
        }),
      );
      addTearDown(api.close);
      await tester.pumpWidget(
        MaterialApp(
          theme: agentTheme(),
          home: RepositoryProvider<AccountRepository>.value(
            value: AccountRepository(api),
            child: BlocProvider(
              create: (_) => TransferCubit(),
              child: const CountryPage(),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      for (final country in [
        'Bangladesh',
        'Pakistan',
        'India',
        'Philippines',
      ]) {
        expect(find.text(country), findsOneWidget);
      }
      expect(find.text('Send for a registered customer'), findsNothing);
      expect(find.text('GCash'), findsNothing);
      await tester.tap(find.text('Pakistan'));
      await tester.pumpAndSettle();
      expect(find.text('Test bank'), findsOneWidget);
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tester.tap(find.text('Bangladesh'));
      await tester.pumpAndSettle();
      expect(find.text('bKash'), findsOneWidget);
      expect(find.text('Cash pickup'), findsOneWidget);
      expect(
        tester.getTopLeft(find.text('bKash')).dx,
        tester.getTopLeft(find.text('Cash pickup')).dx,
      );
      await tester.tap(find.text('bKash'));
      await tester.pumpAndSettle();
      await tester.tap(find.textContaining('1234abcd'));
      await tester.pumpAndSettle();
      expect(find.text('New beneficiary'), findsNothing);
      await tester.tap(find.text('Beneficiaries'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Add beneficiary'));
      await tester.pumpAndSettle();
      expect(find.text('Beneficiary details'), findsOneWidget);
      final fields = find.byType(TextField);
      for (final (index, value) in [
        'Test recipient',
        '01700000000',
        'Family',
        'Family support',
      ].indexed) {
        await tester.enterText(fields.at(index), value);
      }
      final next = find.text('Continue to amount');
      await tester.ensureVisible(next);
      await tester.tap(next);
      await tester.pumpAndSettle();
      expect(find.text('Bangladesh · bKash'), findsOneWidget);
      expect(find.text('Amount & quote'), findsOneWidget);
    },
  );
  testWidgets(
    'selected customer opens transfer readiness and blocks pending KYC',
    (tester) async {
      final paths = <String>[];
      final api = NpayApi(
        client: MockClient((request) async {
          paths.add(request.url.path);
          expect(request.url.path, endsWith('/workspace/customers/case'));
          return http.Response(
            jsonEncode({
              'status': 'COMPLIANCE_REVIEW',
              'documentSides': ['front', 'back'],
              'passedChecks': [],
            }),
            200,
          );
        }),
      );
      addTearDown(api.close);
      await tester.pumpWidget(
        MaterialApp(
          theme: agentTheme(),
          home: CustomerWalletTransfer(
            AgentWorkspaceRepository(api),
            customer: {
              'id': 'customer-ref',
              'caseId': 'case',
              'uinSuffix': '4049d897',
              'status': 'COMPLIANCE_REVIEW',
              'phoneVerified': false,
              'hasConsent': true,
            },
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Transfer readiness'), findsOneWidget);
      expect(
        find.text(
          'Compliance review must be approved by Npay before a transfer.',
        ),
        findsOneWidget,
      );
      expect(
        find.text('The customer phone number has not been verified.'),
        findsOneWidget,
      );
      expect(find.text('ID images received'), findsNothing);
      expect(paths, isEmpty);
    },
  );
  testWidgets(
    'saved GCash selection opens amount and reviews the same revision',
    (tester) async {
      const recipient = '00000000-0000-4000-8000-000000000001';
      final writes = <String>[];
      final api = NpayApi(
        client: MockClient((request) async {
          final path = request.url.path;
          if (path.endsWith('/mobile/finxplor/pricing')) {
            expect(request.url.queryParameters['baseCurrency'], 'AED');
            return http.Response(
              jsonEncode({
                'rates': [
                  {
                    'id': 'fixture-rate',
                    'baseCurrency': 'AED',
                    'currency': 'PHP',
                    'rate': '17.45',
                    'source': 'MANUAL',
                    'expiresAt': DateTime.now()
                        .toUtc()
                        .add(const Duration(hours: 1))
                        .toIso8601String(),
                  },
                ],
              }),
              200,
            );
          }
          if (request.method == 'POST') {
            writes.add(path);
            final stage = path.endsWith('/steps')
                ? jsonDecode(request.body)['stage']
                : 'QUOTED';
            if (stage == 'QUOTED') {
              expect(jsonDecode(request.body), {
                'customerId': 'fixture',
                'beneficiaryId': recipient,
                'amountMinor': '125',
                'revision': 4,
              });
            }
            return http.Response(
              jsonEncode({
                'revision': 4,
                'customerEligible': true,
                'restricted': false,
                'route': 'PHP_GCASH',
                'quote': {
                  'synthetic': true,
                  'stage': stage,
                  'reference': 'fixture-quote',
                  'currency': 'PHP',
                  'sendMinor': '125',
                  'feeMinor': '10',
                  'totalMinor': '135',
                  'receiveMinor': '6250',
                  'rate': '50',
                  'expired': false,
                  'expiresAt': DateTime.now()
                      .toUtc()
                      .add(const Duration(minutes: 2))
                      .toIso8601String(),
                  'hasConsent': writes.length >= 2,
                  'paymentVerified': writes.length >= 3,
                },
              }),
              200,
            );
          }
          if (path.endsWith('/home')) {
            return http.Response(
              jsonEncode({
                'wallet': {'availableMinor': '10000'},
              }),
              200,
            );
          }
          final beneficiaryList = path.endsWith('/beneficiaries');
          return http.Response(
            jsonEncode({
              if (beneficiaryList) 'customerId': 'fixture',
              'items': [
                if (beneficiaryList)
                  {
                    'customerId': 'fixture',
                    'id': recipient,
                    'legalName': 'Test GCash Recipient',
                    'route': 'PHP_GCASH',
                    'version': 4,
                    'editable': true,
                  }
                else
                  {
                    'id': 'fixture',
                    'uinSuffix': 'abcd',
                    'status': 'APPROVED',
                    'phoneVerified': true,
                    'hasConsent': true,
                  },
              ],
            }),
            200,
          );
        }),
      );
      addTearDown(api.close);
      await tester.pumpWidget(
        MaterialApp(
          home: CustomerWalletTransfer(
            AgentWorkspaceRepository(api),
            route: 'PHP_GCASH',
            directToRecipient: true,
          ),
        ),
      );
      await tester.pumpAndSettle();
      for (final text in ['abcd', 'Beneficiaries', 'Test GCash Recipient']) {
        await tester.tap(find.textContaining(text).first);
        await tester.pumpAndSettle();
      }
      expect(find.text('Amount & quote'), findsOneWidget);
      expect(find.text('AED 5.00'), findsOneWidget);
      await tester.enterText(find.byType(TextField), '100');
      await tester.pump();
      expect(find.text('PHP'), findsOneWidget);
      expect(find.text('1745.00'), findsOneWidget);
      expect(
        find.bySemanticsLabel('United Arab Emirates flag'),
        findsOneWidget,
      );
      expect(find.bySemanticsLabel('Philippines flag'), findsOneWidget);
      expect(find.text('1 AED = 17.45 PHP'), findsOneWidget);
      expect(find.text('AED 105.00'), findsOneWidget);
      expect(find.text('Recipient gets · Estimate'), findsOneWidget);
      expect(find.textContaining('Estimated receipt'), findsNothing);
      expect(find.textContaining('Indicative rate'), findsNothing);
      expect(find.text('Philippines · GCash'), findsOneWidget);
      expect(find.text('Review quote'), findsNothing);
      await tester.enterText(find.byType(TextField), '1.25');
      await tester.tap(find.text('Get transfer quote'));
      await tester.pumpAndSettle();
      expect(find.text('Recipient gets · Estimate'), findsNothing);
      expect(find.text('AED 0.10'), findsOneWidget);
      expect(find.text('AED 1.35'), findsOneWidget);
      expect(find.text('PHP 62.50'), findsOneWidget);
      for (final action in [
        'Simulate consent',
        'Simulate payment',
        'Confirm synthetic transfer',
      ]) {
        expect(find.text('Philippines · GCash'), findsOneWidget);
        await tester.tap(find.text(action));
        await tester.pumpAndSettle();
      }
      expect(find.text('Confirm transfer'), findsOneWidget);
      expect(find.text('Philippines · GCash'), findsOneWidget);
      expect(find.text('Available capacity'), findsNothing);
      expect(find.text('AED 1.35'), findsOneWidget);
      expect(find.text('Done'), findsOneWidget);
      expect(writes, [
        '/v1/mobile/agent-requests/wallet-quotes',
        ...List.filled(
          3,
          '/v1/mobile/agent-requests/wallet-quotes/fixture-quote/steps',
        ),
      ]);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );
  testWidgets('GCash saves all four recipient fields and continues to amount', (
    tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(390, 844);
    tester.view.viewPadding = const FakeViewPadding(bottom: 48);
    tester.view.padding = const FakeViewPadding(bottom: 48);
    addTearDown(tester.view.reset);
    var saved = 0;
    final api = NpayApi(
      client: MockClient((request) async {
        if (request.url.path.endsWith('/customers')) {
          return http.Response(
            jsonEncode({
              'items': [
                {
                  'id': 'fixture',
                  'uinSuffix': 'abc456',
                  'status': 'APPROVED',
                  'phoneVerified': true,
                  'hasConsent': true,
                },
              ],
            }),
            200,
          );
        }
        expect(request.url.path, endsWith('/fixture/beneficiaries'));
        if (request.method == 'GET') return http.Response('{"items":[]}', 200);
        expect(jsonDecode(request.body), {
          'walletRef': '+639000000000',
          'route': 'PHP_GCASH',
          'version': 0,
          'legalName': 'Test recipient',
          'relationship': 'Family',
          'purpose': 'Family support',
        });
        saved++;
        return http.Response(
          '{"customerId":"fixture","id":"fixture-beneficiary","version":1}',
          200,
        );
      }),
    );
    addTearDown(api.close);
    await tester.pumpWidget(
      MaterialApp(
        home: CustomerWalletTransfer(
          AgentWorkspaceRepository(api),
          route: 'PHP_GCASH',
          directToRecipient: true,
        ),
      ),
    );
    await tester.pumpAndSettle();
    for (final label in ['abc456', 'Beneficiaries', 'Add beneficiary']) {
      await tester.tap(find.textContaining(label).first);
      await tester.pumpAndSettle();
    }
    final next = find.widgetWithText(FilledButton, 'Continue to amount');
    final fieldEdges = tester.getRect(find.byType(TextField).first);
    final button = tester.getRect(next);
    expect(button.left, fieldEdges.left);
    expect(button.right, fieldEdges.right);
    expect(844 - 48 - button.bottom, 12);
    tester.view.viewInsets = const FakeViewPadding(bottom: 300);
    tester.view.padding = const FakeViewPadding();
    await tester.pumpAndSettle();
    expect(844 - 300 - tester.getRect(next).bottom, 12);
    for (final (label, value) in [
      ('Beneficiary legal name', 'Test recipient'),
      ('GCash registered mobile', '880000000'),
      ('Relationship', 'Family'),
      ('Purpose of transfer', 'Family support'),
    ]) {
      final input = find.widgetWithText(TextField, label);
      await tester.ensureVisible(input);
      await tester.enterText(input, value);
    }
    await tester.tap(next);
    await tester.pumpAndSettle();
    final mobileError = find.textContaining('Enter the GCash mobile as');
    expect(mobileError, findsOneWidget);
    expect(saved, 0);
    final mobileField = find.widgetWithText(
      TextField,
      'GCash registered mobile',
    );
    await tester.ensureVisible(mobileField);
    await tester.enterText(mobileField, '+63 900 000 0000');
    await tester.pumpAndSettle();
    expect(mobileError, findsNothing);
    await tester.tap(find.text('Continue to amount'));
    await tester.pumpAndSettle();
    expect(saved, 1);
    expect(find.text('Amount & quote'), findsOneWidget);
  });
  testWidgets('approved customer details continue to recipient selection', (
    tester,
  ) async {
    final requested = <String>[];
    final api = NpayApi(
      client: MockClient((request) async {
        requested.add(request.url.path);
        if (request.url.path.endsWith('/workspace/transfers')) {
          expect(request.url.queryParameters['customer'], 'customer-ref');
          return http.Response(jsonEncode({'items': []}), 200);
        }
        if (request.url.path.endsWith('/finxplor/customers/customer-ref/recipients')) {
          return http.Response(jsonEncode({'customerId': 'customer-ref', 'items': [
            {'id': 'delivery-ref', 'customerId': 'customer-ref', 'optionId': 'upi',
             'legalName': 'Saved UPI recipient', 'maskedReference': '1234'},
          ]}), 200);
        }
        if (request.url.path.endsWith('/routes')) {
          return http.Response(jsonEncode({'options': [
            {'optionId': 'upi', 'currency': 'INR', 'label': 'UPI', 'deliveryMethod': 'UPI'},
          ]}), 200);
        }
        expect(
          request.url.path,
          endsWith('/workspace/customers/customer-ref/beneficiaries'),
        );
        return http.Response(
          jsonEncode({
            'customerId': 'customer-ref',
            'items': [
              {
                'customerId': 'customer-ref',
                'id': 'beneficiary-ref',
                'route': 'BDT_BKASH',
                'version': 1,
                'editable': true,
              },
            ],
          }),
          200,
        );
      }),
    );
    addTearDown(api.close);
    await tester.pumpWidget(
      MaterialApp(
        theme: agentTheme(),
        home: CustomerWalletTransfer(
          AgentWorkspaceRepository(api),
          customer: {
            'id': 'customer-ref',
            'caseId': 'case',
            'uinSuffix': '4049d897',
            'status': 'APPROVED',
            'phoneVerified': true,
            'hasConsent': true,
          },
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Customer details'), findsOneWidget);
    expect(find.text('APPROVED'), findsOneWidget);
    expect(find.text('Refresh customer status'), findsNothing);
    expect(find.text('Identity status'), findsNothing);
    expect(find.text('Beneficiaries'), findsOneWidget);
    expect(find.text('Transfer history'), findsOneWidget);
    expect(requested, isEmpty);
    await tester.tap(find.text('Transfer history'));
    await tester.pumpAndSettle();
    expect(find.text('No transfers recorded for this customer.'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    await tester.tap(find.text('Beneficiaries'));
    await tester.pumpAndSettle();
    expect(find.text('Saved beneficiaries'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    await tester.tap(find.text('Send money'));
    await tester.pumpAndSettle();
    expect(find.text('Select beneficiary'), findsOneWidget);
    expect(find.text('Manage beneficiaries'), findsNothing);
    expect(find.text('Choose a beneficiary'), findsNothing);
    expect(find.text('Saved UPI recipient'), findsOneWidget);
    expect(find.textContaining('bKash'), findsOneWidget);
    expect(
      requested,
      contains('/v1/mobile/workspace/customers/customer-ref/beneficiaries'),
    );
    await tester.tap(find.textContaining('bKash').first);
    await tester.pumpAndSettle();
    expect(find.text('Amount & quote'), findsOneWidget);
  });
  test('practice topics cover each bundled scenario exactly once', () {
    final ids = <String>[];
    for (final topic in practiceTopics) {
      final lessons = topic.sections.values.expand((list) => list);
      expect(lessons, contains(topic.start));
      ids.addAll(lessons);
    }
    expect(ids, unorderedEquals((jsonDecode(manifest) as Map).keys));
  });

  Future<void> openGuide(WidgetTester tester, {bool large = false}) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = large
        ? const Size(320, 600)
        : const Size(360, 800);
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      MaterialApp(
        theme: agentTheme(
          brightness: large ? Brightness.dark : Brightness.light,
        ),
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(
            context,
          ).copyWith(textScaler: TextScaler.linear(large ? 1.5 : 1)),
          child: child!,
        ),
        home: DefaultAssetBundle(
          bundle: _LoadedGuide(manifest),
          child: const AgentGuide(),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  Future<void> follow(WidgetTester tester, String label) async {
    final target = find.text(label);
    await tester.scrollUntilVisible(
      target,
      180,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();
    await tester.tap(target);
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  }

  testWidgets(
    'compact guide opens a transfer and follows it to a sample receipt',
    (tester) async {
      await openGuide(tester);
      expect(find.text('Help & troubleshooting').hitTestable(), findsOneWidget);
      expect(find.text('Recipient details'), findsNothing);
      await follow(tester, 'Practice a transfer');
      expect(find.text('Step 1 of 6'), findsOneWidget);
      for (final step in [
        'Demo Customer A',
        'Philippines',
        'Continue to amount',
        'Review quote',
        'Record consent & continue',
        'Review submission',
        'Submit demo transfer',
        'View demo provider response',
        'View simulated completion',
        'View receipt',
      ]) {
        await follow(tester, step);
      }
      expect(find.text('Transfer receipt'), findsOneWidget);
      expect(find.text('Practice · Sample data'), findsOneWidget);
    },
  );

  testWidgets(
    'topic sections and route search support back and large text in dark mode',
    (tester) async {
      await openGuide(tester, large: true);
      await follow(tester, 'Send money');
      await follow(tester, 'Bangladesh · bKash');
      await follow(tester, 'Amount & quote');
      expect(find.text('Step 3 of 6'), findsOneWidget);
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.text('Amount & quote'), findsOneWidget);
      await tester.tap(find.byTooltip('All practice scenarios'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'gcash recipient');
      await tester.pumpAndSettle();
      expect(find.text('Bangladesh · bKash'), findsNothing);
      await follow(tester, 'Recipient details');
      expect(find.text('Philippines · GCash'), findsOneWidget);
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.text('gcash recipient'), findsOneWidget);
      await tester.tap(find.byTooltip('Clear search'));
      await tester.pumpAndSettle();
      expect(find.text('Browse by topic'), findsOneWidget);
    },
  );

  testWidgets('bKash example proceeds from amount through consent to payment', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: agentTheme(),
        home: DefaultAssetBundle(
          bundle: _LoadedGuide(manifest),
          child: const AgentGuide(start: 'bd-amount'),
        ),
      ),
    );
    await tester.pumpAndSettle();
    for (final step in ['Review quote', 'Record consent & continue']) {
      await follow(tester, step);
    }
    expect(
      find.textContaining('Payment evidence', findRichText: true).evaluate(),
      isNotEmpty,
    );
    await tester.tap(find.byTooltip('All practice scenarios'));
    await tester.pumpAndSettle();
    expect(find.text('Find a scenario'), findsOneWidget);
  });
  testWidgets(
    'account deletion asks for confirmation and returns the support reference',
    (tester) async {
      var requests = 0;
      final api = NpayApi(
        client: MockClient((request) async {
          requests++;
          expect(request.url.path, endsWith('/mobile/agent-requests/support'));
          expect(jsonDecode(request.body), {
            'category': 'account',
            'description':
                'Please delete my Npay Agent account and associated personal data.',
          });
          return http.Response('{"id":"fixture-deletion-reference"}', 200);
        }),
      );
      addTearDown(api.close);
      await tester.pumpWidget(
        MaterialApp(home: SupportPage(api, deletion: true)),
      );
      expect(requests, 0);
      await tester.tap(find.text('Submit deletion request'));
      await tester.pumpAndSettle();
      expect(requests, 1);
      expect(find.text('fixture-deletion-reference'), findsOneWidget);
      expect(find.text('Submit deletion request'), findsNothing);
    },
  );
  testWidgets(
    'support retries identical content under its original reference',
    (tester) async {
      final keys = <String>[];
      final api = NpayApi(
        client: MockClient((r) async {
          expect(r.url.path, endsWith('/mobile/agent-requests/support'));
          expect(
            jsonDecode(r.body)['description'],
            'Check my synthetic wallet request',
          );
          keys.add(
            r.headers['Idempotency-Key'] ?? r.headers['idempotency-key']!,
          );
          return keys.length == 1
              ? http.Response('{}', 503)
              : http.Response('{"id":"private-test-ticket"}', 200);
        }),
      );
      addTearDown(api.close);
      await tester.pumpWidget(
        MaterialApp(theme: agentTheme(), home: SupportPage(api)),
      );
      await tester.enterText(
        find.byType(TextField).last,
        'Check my synthetic wallet request',
      );
      for (var i = 0; i < 2; i++) {
        final send = find.text('Send to Npay support');
        await tester.ensureVisible(send);
        await tester.tap(send);
        await tester.pumpAndSettle();
      }
      expect(keys.length, 2);
      expect(keys.first, keys.last);
      expect(find.text('Request received'), findsOneWidget);
    },
  );
}
