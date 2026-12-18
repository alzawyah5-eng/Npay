import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/services.dart' show AssetManifest, rootBundle;
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import 'core/api.dart';
import 'core/agent_theme.dart';
import 'core/appearance.dart';
import 'features/accounts/bloc/session_bloc.dart';
import 'features/accounts/data/account_repository.dart';
import 'features/accounts/presentation/account_home.dart';
import 'features/accounts/presentation/account_policy.dart';
import 'features/agent_workspace/bloc/workspace_cubit.dart';
import 'shared/npay_loader.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  // Image.asset uses this cached manifest to resolve the sign-in branding.
  final startup = AssetManifest.loadFromAssetBundle(rootBundle);
  runApp(NpayApp(startup: startup));
}

class NpayApp extends StatefulWidget {
  const NpayApp({super.key, this.api, this.apiBase, this.startup});
  final NpayApi? api;
  final String? apiBase;
  final Future<void>? startup;
  @override
  State<NpayApp> createState() => _NpayAppState();
}

class _NpayAppState extends State<NpayApp> {
  final nav = GlobalKey<NavigatorState>();
  Map<String, String> get welcomePreferences =>
      kIsWeb && Uri.base.queryParameters['entry'] == 'sign-in'
      ? Uri.base.queryParameters
      : const {};
  @override
  Widget build(BuildContext context) => RepositoryProvider(
    create: (_) =>
        AccountRepository(widget.api ?? NpayApi(base: widget.apiBase)),
    dispose: (repo) {
      if (widget.api == null) repo.api.close();
    },
    child: MultiBlocProvider(
      providers: [
        BlocProvider(create: (c) => SessionBloc(c.read<AccountRepository>())),
        BlocProvider(
          create: (_) =>
              LanguageCubit()
                ..select(welcomePreferences['lang'] == 'ar' ? 'ar' : 'en'),
        ),
        BlocProvider(
          create: (_) {
            final appearance = AppearanceCubit();
            switch (welcomePreferences['theme']) {
              case 'light':
                appearance.select(ThemeMode.light);
              case 'dark':
                appearance.select(ThemeMode.dark);
              default:
                appearance.restore();
            }
            return appearance;
          },
        ),
      ],
      child: BlocListener<SessionBloc, SessionState>(
        listenWhen: (old, next) => old.account != null && next.account == null,
        listener: (c, s) {
          nav.currentState?.popUntil((route) => route.isFirst);
          c.read<LanguageCubit>().select('en');
        },
        child: BlocBuilder<LanguageCubit, String>(
          builder: (c, lang) => MaterialApp(
            navigatorKey: nav,
            title: 'Npay',
            routes: {
              for (final policy in AccountPolicy.values)
                policy.path: (_) => AccountPolicyPage(policy),
            },
            debugShowCheckedModeBanner: false,
            theme: agentTheme(),
            darkTheme: agentTheme(brightness: Brightness.dark),
            themeMode: c.watch<AppearanceCubit>().state,
            locale: Locale(lang),
            supportedLocales: const [Locale('en'), Locale('ar')],
            localizationsDelegates: GlobalMaterialLocalizations.delegates,
            home: widget.startup == null
                ? const AccountHome()
                : FutureBuilder<void>(
                    future: widget.startup,
                    builder: (context, snapshot) =>
                        snapshot.connectionState == ConnectionState.waiting
                        ? const NpayLoader.startup()
                        : const AccountHome(),
                  ),
          ),
        ),
      ),
    ),
  );
}
