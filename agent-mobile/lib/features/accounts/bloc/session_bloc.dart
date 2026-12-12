import 'package:flutter_bloc/flutter_bloc.dart';
import '../data/account_repository.dart';

sealed class SessionEvent {}

class SignIn extends SessionEvent {
  SignIn(this.email, this.password, [this.code]);
  final String? code;
  final String email, password;
}

class SignOut extends SessionEvent {}

class SessionExpired extends SessionEvent {}

class CredentialsUpdated extends SessionEvent {}

class SessionState {
  const SessionState({this.account, this.busy = false, this.error});
  final Account? account;
  final bool busy;
  final String? error;
}

String errorText(Object e) => e is StateError
    ? e.message.toString()
    : 'Could not reach Npay. Check your connection and try again.';

class SessionBloc extends Bloc<SessionEvent, SessionState> {
  final AccountRepository repository;
  @override
  Future<void> close() {
    repository.api.onSessionExpired = null;
    return super.close();
  }

  SessionBloc(this.repository) : super(const SessionState()) {
    repository.api.onSessionExpired = () {
      if (!isClosed) add(SessionExpired());
    };
    on<SessionExpired>(
      (event, emit) {
        if (state.account != null) {
          emit(SessionState(
            account: state.account,
            error: 'Your server session expired. Sign out and sign in again.',
          ));
        }
      },
    );
    on<CredentialsUpdated>((event, emit) {
      if (!state.busy && state.account == null) emit(const SessionState());
    });
    on<SignIn>((event, emit) async {
      if (state.busy || state.account != null) return;
      emit(const SessionState(busy: true));
      try {
        emit(
          SessionState(
            account: await repository.login(
              event.email,
              event.password,
              event.code,
            ),
          ),
        );
      } catch (e) {
        emit(SessionState(error: errorText(e)));
      }
    });
    on<SignOut>((event, emit) async {
      if (state.busy) return;
      emit(SessionState(account: state.account, busy: true));
      try {
        await repository.logout();
        emit(const SessionState());
      } catch (e) {
        // Explicit sign-out always clears the local session, even offline.
        repository.api.token = null;
        emit(SessionState(error: errorText(e)));
      }
    });
  }
}
