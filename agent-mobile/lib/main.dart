import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import 'core/api.dart';
import 'features/accounts/bloc/session_bloc.dart';
import 'features/accounts/data/account_repository.dart';
import 'features/accounts/presentation/account_home.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(NpayApp(apiBase: await NpayApi.deviceBase()));
}

class NpayApp extends StatelessWidget {
  const NpayApp({super.key, this.api, this.apiBase = NpayApi.localBase});
  final NpayApi? api;
  final String apiBase;
  @override
  Widget build(BuildContext context) => RepositoryProvider(
    create: (_) => AccountRepository(api ?? NpayApi(base: apiBase)),
    dispose: (repository) {
      if (api == null) repository.api.close();
    },
    child: BlocProvider(
      create: (context) => SessionBloc(context.read<AccountRepository>()),
      child: MaterialApp(
        title: 'Npay',
        theme: ThemeData(
          colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xff13624f)),
          useMaterial3: true,
        ),
        home: const AccountHome(),
      ),
    ),
  );
}
