import 'package:flutter_bloc/flutter_bloc.dart';
import '../data/agent_workspace_repository.dart';
import '../../accounts/bloc/session_bloc.dart';

class WorkspaceState {
  const WorkspaceState({this.summary, this.loading = false, this.error});
  final WorkspaceRow? summary;
  final bool loading;
  final String? error;
  bool get current => summary != null && !loading && error == null;
}

class WorkspaceCubit extends Cubit<WorkspaceState> {
  WorkspaceCubit(this.repo) : super(const WorkspaceState());
  final AgentWorkspaceRepository repo;
  Future<void> refresh() async {
    if (state.loading || isClosed) return;
    final previous = state.summary;
    emit(WorkspaceState(summary: previous, loading: true));
    try {
      final data = await repo.home();
      if (!isClosed) emit(WorkspaceState(summary: data));
    } catch (e) {
      if (!isClosed) {
        emit(WorkspaceState(summary: previous, error: errorText(e)));
      }
    }
  }
}

class LanguageCubit extends Cubit<String> {
  LanguageCubit() : super('en');
  void select(String language) {
    if (!isClosed && ['ar', 'en'].contains(language)) emit(language);
  }
}
