import 'package:flutter_bloc/flutter_bloc.dart';
import '../../accounts/data/account_repository.dart';
import '../../accounts/bloc/session_bloc.dart';

class OnboardingState {
  const OnboardingState({
    this.busy = false,
    this.loaded = false,
    this.agent,
    this.error,
  });
  final bool busy, loaded;
  final Account? agent;
  final String? error;
}

class OnboardingCubit extends Cubit<OnboardingState> {
  OnboardingCubit(this.repository) : super(const OnboardingState());
  final AccountRepository repository;
  Future<void> load() async {
    emit(const OnboardingState(busy: true));
    try {
      final agent = await repository.agent();
      if (!isClosed) emit(OnboardingState(loaded: true, agent: agent));
    } catch (e) {
      if (!isClosed) emit(OnboardingState(error: errorText(e)));
    }
  }

  Future<void> submit(Map<String, dynamic> fields) async {
    if (state.busy || state.agent != null) return;
    emit(const OnboardingState(busy: true, loaded: true));
    try {
      final agent = await repository.onboard(fields);
      if (!isClosed) emit(OnboardingState(loaded: true, agent: agent));
    } catch (e) {
      if (!isClosed) emit(OnboardingState(loaded: true, error: errorText(e)));
    }
  }
}
