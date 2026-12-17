import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/features/accounts/presentation/agent_access.dart';

void main() {
  testWidgets('agent can cancel, disable and enroll again in account security', (
    tester,
  ) async {
    var enrolled = true;
    var disables = 0;
    final api = NpayApi(
      client: MockClient((request) async {
        final path = request.url.pathSegments.last;
        if (path == 'disable') {
          disables++;
          expect(jsonDecode(request.body), {
            'password': 'current password',
            'code': '123456',
          });
          enrolled = false;
        } else if (path == 'enrollment') {
          return http.Response(
            jsonEncode({
              'otpauthUri':
                  'otpauth://totp/test?secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
            }),
            200,
          );
        } else if (path == 'confirm') {
          enrolled = true;
        } else {
          expect(path, 'security');
        }
        return http.Response(
          jsonEncode({'enrolled': enrolled, 'sessions': 1}),
          200,
        );
      }),
    );
    addTearDown(api.close);
    await tester.pumpWidget(
      MaterialApp(home: AgentAccessPage(api, mode: 'security')),
    );
    await tester.pumpAndSettle();
    Future<void> press(String label) async {
      FocusManager.instance.primaryFocus?.unfocus();
      await tester.pumpAndSettle();
      final button = find.text(label);
      await tester.ensureVisible(button);
      await tester.pumpAndSettle();
      await tester.tap(button);
      await tester.pumpAndSettle();
    }

    await press('Turn off MFA');
    await press('Cancel');
    expect(disables, 0);
    await press('Turn off MFA');
    await press('Confirm and turn off MFA');
    expect(disables, 0);
    await tester.enterText(find.byType(TextField).first, 'current password');
    await tester.enterText(find.byType(TextField).last, '123456');
    await press('Confirm and turn off MFA');
    expect(disables, 1);
    expect(find.text('Continue setup'), findsOneWidget);
    await tester.enterText(find.byType(TextField), 'current password');
    await press('Continue setup');
    await tester.enterText(find.byType(TextField), '234567');
    await press('Verify and enable');
    expect(find.text('Turn off MFA'), findsOneWidget);
  });
}
