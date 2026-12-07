import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../core/api.dart';
import 'practice_transfer_cubit.dart';

enum WalletRoute {
  bangladesh('Bangladesh', 'bKash', 'BDT', '+880', '01XXXXXXXXX', '1'),
  philippines('Philippines', 'GCash', 'PHP', '+63', '09XXXXXXXXX', '9');

  const WalletRoute(
    this.country,
    this.wallet,
    this.currency,
    this.dialCode,
    this.localExample,
    this.mobilePrefix,
  );
  final String country, wallet, currency, dialCode, localExample, mobilePrefix;

  String? walletNumber(String input) {
    var digits = input.trim().replaceAll(RegExp(r'[ ()-]'), '');
    if (digits.startsWith(dialCode)) {
      digits = digits.substring(dialCode.length);
    } else if (digits.startsWith('0')) {
      digits = digits.substring(1);
    }
    if (!RegExp(r'^[0-9]{10}$').hasMatch(digits) ||
        !digits.startsWith(mobilePrefix)) {
      return null;
    }
    return dialCode + digits;
  }
}

enum TransferStep { country, sender, recipient, amount, review, status }

class TransferDraft {
  const TransferDraft({
    this.step = TransferStep.country,
    this.route,
    this.sender = '',
    this.customerId = '',
    this.recipient = '',
    this.wallet = '',
    this.amount = '',
    this.paymentRef = '',
  });
  final TransferStep step;
  final WalletRoute? route;
  final String sender, customerId, recipient, wallet, amount, paymentRef;

  String get formattedAmount {
    final minor = BigInt.parse(aedMinorUnits(amount)!);
    final hundred = BigInt.from(100);
    return 'AED ${minor ~/ hundred}.${(minor % hundred).toString().padLeft(2, '0')}';
  }

  TransferDraft copyWith({
    TransferStep? step,
    WalletRoute? route,
    String? sender,
    String? customerId,
    String? recipient,
    String? wallet,
    String? amount,
    String? paymentRef,
  }) => TransferDraft(
    step: step ?? this.step,
    route: route ?? this.route,
    sender: sender ?? this.sender,
    customerId: customerId ?? this.customerId,
    recipient: recipient ?? this.recipient,
    wallet: wallet ?? this.wallet,
    amount: amount ?? this.amount,
    paymentRef: paymentRef ?? this.paymentRef,
  );
}

class TransferCubit extends Cubit<TransferDraft> {
  TransferCubit() : super(const TransferDraft());
  final practiceWallet = PracticeWallet();

  void choose(WalletRoute route) {
    final changed = route != state.route;
    emit(
      state.copyWith(
        route: route,
        step: TransferStep.sender,
        recipient: changed ? '' : null,
        wallet: changed ? '' : null,
        paymentRef: changed ? '' : null,
      ),
    );
  }

  void sender({String? name, String? id}) =>
      emit(state.copyWith(sender: name, customerId: id));
  void recipient({String? name, String? wallet}) =>
      emit(state.copyWith(recipient: name, wallet: wallet));
  void amount({String? value, String? paymentRef}) =>
      emit(state.copyWith(amount: value, paymentRef: paymentRef));

  void next() {
    switch (state.step) {
      case TransferStep.sender:
        if (state.sender.trim().isEmpty || state.customerId.trim().isEmpty) {
          return;
        }
        emit(state.copyWith(step: TransferStep.recipient));
      case TransferStep.recipient:
        final number = state.route?.walletNumber(state.wallet);
        if (state.recipient.trim().isEmpty || number == null) return;
        emit(state.copyWith(step: TransferStep.amount, wallet: number));
      case TransferStep.amount:
        if (aedMinorUnits(state.amount) == null) return;
        emit(state.copyWith(step: TransferStep.review));
      case TransferStep.review:
        emit(state.copyWith(step: TransferStep.status));
      case TransferStep.country:
      case TransferStep.status:
        return;
    }
  }

  void back() {
    if (state.step == TransferStep.country) return;
    emit(state.copyWith(step: TransferStep.values[state.step.index - 1]));
  }

  void startNew() => emit(const TransferDraft());
}
