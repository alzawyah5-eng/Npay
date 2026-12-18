import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/main.dart';
import 'package:npay_agent/shared/npay_icon.dart';

void main() {
  testWidgets(
    'Agent sees ledger capacity, masked case, pending decision, Arabic preference and expired-session sign-in',
    (tester) async {
      tester.platformDispatcher.accessibilityFeaturesTestValue =
          const FakeAccessibilityFeatures(disableAnimations: true);
      addTearDown(
        tester.platformDispatcher.clearAccessibilityFeaturesTestValue,
      );
      bool expire = false;
      String language = 'en';
      final api = NpayApi(
        client: MockClient((request) async {
          final path = request.url.path;
          if (path.endsWith('/login')) {
            return http.Response(
              jsonEncode({
                'token': 'test-session',
                'principal': {
                  'role': 'agent',
                  'email': 'agent@example.invalid',
                  'name': 'Test Agent',
                },
              }),
              200,
            );
          }
          expect(request.headers['Authorization'], 'Bearer test-session');
          if (expire) return http.Response('{"message":"Sign in again."}', 401);
          final dynamic result;
          if (path.endsWith('/workspace/home')) {
            result = {
              'wallet': {
                'availableMinor': '123456',
                'reservedMinor': '45',
                'restricted': false,
                'pendingCustomers': 1,
              },
              'pendingTopups': 0,
              'language': language,
            };
          } else if (path.endsWith('/workspace/customers')) {
            result = {
              'items': [
                {
                  'id': 'cust',
                  'caseId': 'case',
                  'uinSuffix': 'abcd1234',
                  'status': 'SUBMITTED',
                  'phoneVerified': false,
                  'hasConsent': true,
                },
              ],
            };
          } else if (path.endsWith('/customers/case')) {
            result = {
              'status': 'SUBMITTED',
              'documentSides': ['back', 'front'],
              'passedChecks': [],
            };
          } else if (path.endsWith('/workspace/language')) {
            language = jsonDecode(request.body)['language'];
            result = {'language': language};
          } else if (path.endsWith('/finxplor/drafts')) {
            result = {'drafts': []};
          } else {
            result = {'items': []};
          }
          return http.Response(jsonEncode(result), 200);
        }),
      );
      await tester.pumpWidget(NpayApp(api: api));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('welcome-sign-in')));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byType(TextField).first,
        'agent@example.invalid',
      );
      await tester.enterText(find.byType(TextField).last, 'fixture-only');
      await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
      await tester.pumpAndSettle();
      expect(find.text('AED 1234.56'), findsOneWidget);
      expect(find.textContaining('AED 0.45'), findsNothing);
      for (final art in [NpayArt.home, NpayArt.customers, NpayArt.profile]) {
        expect(
          find.byWidgetPredicate((w) => w is NpayIcon && w.art == art),
          findsWidgets,
        );
      }
      await tester.tap(find.text('Customers').last);
      await tester.pumpAndSettle();
      await tester.tap(find.text('UIN ending abcd1234'));
      await tester.pumpAndSettle();
      expect(find.text('Transfer readiness'), findsOneWidget);
      expect(
        find.text(
          'Compliance review must be approved by Npay before a transfer.',
        ),
        findsOneWidget,
      );
      expect(find.text('ID images received'), findsNothing);
      expect(find.text('The customer phone number has not been verified.'), findsOneWidget);
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Profile and support'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Language'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('العربية').last);
      await tester.pumpAndSettle();
      expect(language, 'ar');
      expect(find.text('الملف والدعم'), findsOneWidget);
      expect(
        Directionality.of(tester.element(find.text('الملف والدعم'))),
        TextDirection.rtl,
      );
      expire = true;
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.widgetWithText(FilledButton, 'Sign in'), findsOneWidget);
      expect(find.text('Test Agent'), findsNothing);
      api.close();
    },
  );
  testWidgets(
    'Unenrolled account has unavailable balance and spending disabled',
    (tester) async {
      tester.platformDispatcher.accessibilityFeaturesTestValue =
          const FakeAccessibilityFeatures(disableAnimations: true);
      addTearDown(
        tester.platformDispatcher.clearAccessibilityFeaturesTestValue,
      );
      final api = NpayApi(
        client: MockClient(
          (r) async => http.Response(
            jsonEncode(
              r.url.path.endsWith('/login')
                  ? {
                      'token': 'test-token',
                      'principal': {
                        'role': 'agent',
                        'email': 'test@example.invalid',
                        'name': 'Unenrolled',
                      },
                    }
                  : {'wallet': null, 'items': [], 'drafts': []},
            ),
            200,
          ),
        ),
      );
      await tester.pumpWidget(NpayApp(api: api));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('welcome-sign-in')));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byType(TextField).first,
        'test@example.invalid',
      );
      await tester.enterText(find.byType(TextField).last, 'fixture-only');
      await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<FilledButton>(
              find.widgetWithText(FilledButton, 'Send money'),
            )
            .onPressed,
        isNull,
      );
      expect(find.textContaining('AED 0.00'), findsNothing);
      api.close();
    },
  );
}
