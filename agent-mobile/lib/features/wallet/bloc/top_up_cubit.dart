import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../core/api.dart';
import '../../accounts/data/account_repository.dart';
import '../../accounts/bloc/session_bloc.dart';

class TopUpState {
  const TopUpState({this.busy = false, this.sent = false, this.error});
  final bool busy, sent;
  final String? error;
}

class TopUpCubit extends Cubit<TopUpState> {
  TopUpCubit(this.repository) : super(const TopUpState());
  final AccountRepository repository;
  String? previous, key;
  Future<void> submit(String amount) async {
    if (state.busy || state.sent) return;
    final minor = aedMinorUnits(amount);
    if (minor == null) {
      emit(
        const TopUpState(
          error: 'Enter a positive AED amount with up to two decimal places.',
        ),
      );
      return;
    }
    if (previous != minor) {
      key = repository.api.key();
      previous = minor;
    }
    emit(const TopUpState(busy: true));
    try {
      await repository.topUp(minor, key!);
      if (!isClosed) emit(const TopUpState(sent: true));
    } catch (e) {
      if (!isClosed) emit(TopUpState(error: errorText(e)));
    }
  }
}
