import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/features/transfers/bloc/transfer_cubit.dart';
import 'package:npay_agent/features/transfers/presentation/country_page.dart';

void main() {
  testWidgets('country selection always starts without a retained demo draft', (
    tester,
  ) async {
    await tester.pumpWidget(const MaterialApp(home: CountryPage()));
    expect(find.text('Choose a country'), findsOneWidget);
    expect(find.text('Review draft'), findsNothing);
    expect(find.text('Keep draft'), findsNothing);
  });

  test(
    'switching countries clears the previous recipient and payment reference',
    () {
      final cubit = TransferCubit();
      addTearDown(cubit.close);
      cubit.choose(WalletRoute.philippines);
      cubit.sender(name: 'Sender', id: 'UIN-10');
      cubit.next();
      cubit.recipient(name: 'Recipient', wallet: '09123456789');
      cubit.next();
      cubit.amount(value: '15', paymentRef: 'TEST');
      cubit.back();
      cubit.back();
      cubit.back();
      cubit.choose(WalletRoute.bangladesh);
      expect(cubit.state.sender, 'Sender');
      expect(cubit.state.wallet, isEmpty);
      expect(cubit.state.recipient, isEmpty);
      expect(cubit.state.paymentRef, isEmpty);
      expect(cubit.state.route, WalletRoute.bangladesh);
    },
  );
}
