import 'dart:async';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../data/finxplor_repository.dart';

class AgentRateState {
  const AgentRateState({this.ready = false, this.rate, this.failed = false});
  final bool ready, failed;
  final PublishedRate? rate;
}

class AgentRateCubit extends Cubit<AgentRateState> {
  AgentRateCubit(this.repo, this.currency, {this.baseCurrency = 'USD'})
    : super(const AgentRateState()) {
    refresh();
  }
  final FinxplorRepository repo;
  final String currency, baseCurrency;
  Timer? timer;
  bool loading = false;
  Future<void> refresh() async {
    if (loading || isClosed) return;
    loading = true;
    timer?.cancel();
    final previous = state.rate;
    if (previous != null && !previous.expiresAt.isAfter(DateTime.now())) {
      emit(const AgentRateState(ready: true));
    }
    var delay = const Duration(seconds: 30);
    try {
      final rate = await repo.agentRate(currency, baseCurrency);
      if (isClosed) return;
      final remaining = rate?.expiresAt.difference(DateTime.now());
      final current = remaining != null && remaining > Duration.zero;
      if (current && remaining < delay) delay = remaining;
      emit(AgentRateState(ready: true, rate: current ? rate : null));
    } catch (_) {
      if (!isClosed) emit(const AgentRateState(failed: true));
    } finally {
      loading = false;
      if (!isClosed) timer = Timer(delay, refresh);
    }
  }

  @override
  Future<void> close() {
    timer?.cancel();
    return super.close();
  }
}
