import 'dart:convert';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/features/accounts/data/account_repository.dart';
import 'package:npay_agent/features/transfers/bloc/practice_transfer_cubit.dart';
import 'package:npay_agent/features/transfers/bloc/transfer_cubit.dart';
import 'package:npay_agent/features/transfers/presentation/country_page.dart';

void main() {
  for (final route in PracticeRoute.values) {
    for (final method in route.methods) {
      testWidgets(
        '${route.country} $method from country selection to practice receipt',
        (tester) async {
          final cubit = TransferCubit();
          addTearDown(cubit.close);
          final calls = <String>[];
          final providerMethod = method == 'Bank account'
              ? 'BankAccount'
              : method == 'UPI'
              ? 'UPI'
              : 'COTC';
          final api = NpayApi(
            client: MockClient((req) async {
              calls.add(req.url.path);
              final Object reply;
              if (req.url.path.endsWith('/routes')) {
                reply = {
                  'options': [],
                  'estimateOptions': [
                    {
                      'currency': route.destination,
                      'optionId': 'fixture',
                      'deliveryMethod': providerMethod,
                      'label': 'Fixture institution',
                      'branch': '',
                    },
                  ],
                };
              } else if (req.url.path.endsWith('/pricing')) {
                reply = {'rates': []};
              } else if (req.url.path.endsWith('/estimates')) {
                expect(jsonDecode(req.body), {
                  'currency': route.destination,
                  'optionId': 'fixture',
                  'amountMinor': '100',
                  'agentRateId': null,
                });
                reply = {
                  'source': {'currency': 'USD', 'amountMinor': '100'},
                  'receive': {
                    'currency': route.destination,
                    'amountMinor': '3210',
                  },
                  'exchangeRate': '32.10',
                };
              } else {
                fail('Unexpected request ${req.url.path}');
              }
              return http.Response(jsonEncode(reply), 200);
            }),
          );
          addTearDown(api.close);
          await tester.pumpWidget(
            RepositoryProvider.value(
              value: AccountRepository(api),
              child: MaterialApp(
                home: BlocProvider.value(
                  value: cubit,
                  child: const CountryPage(),
                ),
              ),
            ),
          );
          Future<void> tap(String label) async {
            if (find.text(label).evaluate().isEmpty) {
              await tester.scrollUntilVisible(
                find.text(label),
                200,
                scrollable: find.byType(Scrollable).first,
              );
            }
            final target = find.text(label).last;
            await tester.ensureVisible(target);
            await tester.pumpAndSettle();
            await tester.tap(target);
            await tester.pumpAndSettle();
          }

          await tap(
            route == PracticeRoute.bkash ? 'Bangladesh · bKash' : route.country,
          );
          final walletRoute =
              route == PracticeRoute.philippines ||
              route == PracticeRoute.bkash;
          if (!walletRoute) {
            expect(find.text('Estimate only'), findsOneWidget);
            await tap(
              '${providerMethod == 'BankAccount' ? 'Bank account' : providerMethod} · Fixture institution',
            );
            await tester.enterText(find.byType(TextField).first, '1.00');
            await tap('Get estimate');
            expect(find.text('${route.destination} 32.10'), findsOneWidget);
            expect(find.text('Get estimate and save draft'), findsNothing);
          }
          await tap('Practice a transfer');
          await tap(method);
          await tap('Test recipient A');
          await tap('Test recipient B');
          await tester.enterText(find.byType(TextField), '100');
          await tap('Review practice transfer');
          expect(
            find.text('The amount and fee exceed your practice balance.'),
            findsOneWidget,
          );
          await tester.enterText(find.byType(TextField), '1.01');
          await tap('Review practice transfer');
          expect(
            find.text('Total practice debit: ${route.source} 1.26'),
            findsOneWidget,
          );
          await tap('Edit details');
          expect(find.text('1.01'), findsOneWidget);
          await tap('Review practice transfer');
          if (walletRoute) {
            await tap('Record sample sender consent');
            await tap('Attach sample payment evidence');
          }
          await tap('Confirm practice transfer');
          expect(find.text('Practice receipt'), findsOneWidget);
          expect(
            cubit.practiceWallet.last(route)!.quote.beneficiary,
            PracticeRecipient.b,
          );
          expect(find.text('DEMO-${route.destination}-1'), findsOneWidget);
          expect(cubit.practiceWallet.available(route), BigInt.from(9874));
          await tap('Done');
          await tap('Practice a transfer');
          expect(
            find.textContaining('Last practice receipt: DEMO-'),
            findsOneWidget,
          );
          expect(calls.length, walletRoute ? 0 : 3);
        },
      );
    }
  }
  test('wallet practice requires both evidence and a current quote', () async {
    final wallet = PracticeWallet();
    var time = DateTime.utc(2026);
    final cubit = PracticeTransferCubit(
      PracticeRoute.bkash,
      wallet,
      now: () => time,
    );
    cubit.review('bKash', '1.00', PracticeRecipient.a);
    cubit.confirm();
    expect(wallet.last(PracticeRoute.bkash), isNull);
    cubit.evidence(consent: true, payment: true);
    time = time.add(const Duration(minutes: 2));
    cubit.confirm();
    expect(wallet.last(PracticeRoute.bkash), isNull);
    expect((cubit.state as PracticeEntry).error, contains('expired'));
    await cubit.close();
  });
  test(
    'confirmation can debit once and practice wallets belong to a single agent session',
    () async {
      final wallet = PracticeWallet(), route = PracticeRoute.india;
      final cubit = PracticeTransferCubit(route, wallet);
      cubit.review('UPI', '0.01', PracticeRecipient.b);
      cubit.confirm();
      cubit.confirm();
      expect(wallet.last(route)!.quote.receive, BigInt.from(80));
      expect(wallet.available(route), BigInt.from(9974));
      expect(PracticeWallet().last(route), isNull);
      await cubit.close();
    },
  );
}
