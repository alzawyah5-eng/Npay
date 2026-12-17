import 'dart:async';
import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/features/agent_workspace/data/agent_workspace_repository.dart';
import 'package:npay_agent/features/agent_workspace/presentation/beneficiaries.dart';

void main() {
  test('Saved delivery recipients need matching customer and option IDs', () {
    final data = {
      'customerId': 'two',
      'optionId': 'bank',
      'items': [
        {'customerId': 'one', 'optionId': 'bank'},
        {'customerId': 'two', 'optionId': 'bank'},
        {'customerId': 'two', 'optionId': 'other'},
        {'optionId': 'bank'},
      ],
    };
    expect(ownedBeneficiaries(data, 'one', optionId: 'bank'), isEmpty);
    expect(ownedBeneficiaries(data, 'two', optionId: 'other'), isEmpty);
    expect(ownedBeneficiaries(data, 'two', optionId: 'bank'), [
      {'customerId': 'two', 'optionId': 'bank'},
    ]);
    expect(ownedBeneficiaries({'items': data['items']}, 'two'), isEmpty);
  });

  testWidgets('Late or mixed recipient responses cannot cross customers', (
    tester,
  ) async {
    final slow = Completer<http.Response>();
    final api = NpayApi(
      client: MockClient((req) async {
        if (req.url.path.endsWith('/one/beneficiaries')) return slow.future;
        return http.Response(
          jsonEncode({
            'customerId': 'two',
            'items': [
              {
                'id': 'b',
                'customerId': 'two',
                'route': 'PHP_GCASH',
                'legalName': 'Right',
                'maskedWallet': '****1234',
              },
              {
                'id': 'a',
                'customerId': 'one',
                'route': 'PHP_GCASH',
                'legalName': 'Wrong',
              },
              {
                'id': 'c',
                'customerId': 'two',
                'route': 'BDT_BKASH',
                'legalName': 'Wrong route',
              },
            ],
          }),
          200,
        );
      }),
    );
    addTearDown(api.close);
    final repo = AgentWorkspaceRepository(api);
    Widget page(String owner) =>
        MaterialApp(home: BeneficiariesPage(repo, owner, route: 'PHP_GCASH'));
    await tester.pumpWidget(page('one'));
    await tester.pump();
    await tester.pumpWidget(page('two'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Right'), findsOneWidget);
    expect(find.textContaining('Wrong'), findsNothing);
    slow.complete(
      http.Response(
        jsonEncode({
          'customerId': 'one',
          'items': [
            {
              'id': 'a',
              'customerId': 'one',
              'route': 'PHP_GCASH',
              'legalName': 'Late',
            },
          ],
        }),
        200,
      ),
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('Right'), findsOneWidget);
    expect(find.textContaining('Late'), findsNothing);
  });
}
