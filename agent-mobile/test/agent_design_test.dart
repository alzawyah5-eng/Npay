import 'dart:convert';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/agent_theme.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/features/practice/presentation/agent_guide.dart';
import 'package:npay_agent/features/support/presentation/support_page.dart';
import 'package:npay_agent/features/transfers/presentation/customer_wallet_transfer.dart';
import 'package:npay_agent/features/agent_workspace/data/agent_workspace_repository.dart';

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
      expect(find.text('Transfer review'), findsOneWidget);
      expect(find.text('Recipient changed'), findsOneWidget);
      expect(find.text('Save transfer draft'), findsNothing);
      expect(reads, 1);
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
      expect(find.text('front, back'), findsOneWidget);
      expect(paths, ['/v1/mobile/workspace/customers/case']);
    },
  );
  testWidgets('approved selected customer continues directly to recipients', (
    tester,
  ) async {
    String? requested;
    final api = NpayApi(
      client: MockClient((request) async {
        requested = request.url.path;
        expect(
          request.url.path,
          endsWith('/workspace/customers/customer-ref/beneficiaries'),
        );
        return http.Response(
          jsonEncode({
            'items': [
              {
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
    expect(find.text('Select recipient'), findsOneWidget);
    expect(find.textContaining('bKash'), findsOneWidget);
    expect(
      requested,
      '/v1/mobile/workspace/customers/customer-ref/beneficiaries',
    );
    await tester.tap(find.textContaining('bKash').first);
    await tester.pumpAndSettle();
    expect(find.text('Amount & quote'), findsOneWidget);
  });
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
      final item = find.text(step);
      await tester.scrollUntilVisible(
        item,
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.tap(item);
      await tester.pumpAndSettle();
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
