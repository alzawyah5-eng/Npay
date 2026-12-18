import 'package:flutter/foundation.dart' show kIsWeb;
import 'agent_welcome.dart';
import '../../../shared/npay_icon.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_loader.dart';
import '../../../shared/npay_engraving.dart';
import '../../../shared/npay_brand.dart';
import '../../../core/appearance.dart';
import 'agent_access.dart';
import '../../agent_workspace/bloc/workspace_cubit.dart';
import '../../agent_workspace/presentation/workspace_widgets.dart' show tr;
import '../bloc/session_bloc.dart';
import '../data/account_repository.dart';
import '../../onboarding/bloc/onboarding_cubit.dart';
import '../../onboarding/presentation/onboarding_page.dart';
import '../../agent_workspace/presentation/agent_shell.dart';

class AccountHome extends StatelessWidget {
  const AccountHome({super.key});
  @override
  Widget build(BuildContext context) => BlocBuilder<SessionBloc, SessionState>(
    builder: (context, state) {
      if (state.restoring) {
        if (state.error == null) return const NpayLoader.startup();
        return Scaffold(
          body: SafeArea(
            child: Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const NpayBrand(),
                    const SizedBox(height: 16),
                    Text(state.error!, textAlign: TextAlign.center),
                    const SizedBox(height: 12),
                    FilledButton(
                      onPressed: () =>
                          context.read<SessionBloc>().add(RestoreSession()),
                      child: Text(tr(context, 'Retry connection', 'إعادة محاولة الاتصال')),
                    ),
                    TextButton(
                      onPressed: () => context.read<SessionBloc>().add(SignOut()),
                      child: Text(tr(context, 'Sign out', 'تسجيل الخروج')),
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
      }
      final account = state.account, repo = context.read<AccountRepository>();
      if (account != null && account.role == "agent") {
        return AgentShell(account, key: ValueKey(account.email));
      }
      if (account == null) {
        return _AgentEntry(state);
      }
      return Scaffold(
        appBar: AppBar(
          centerTitle: true,
          title: const NpayBrand(),
          actions: [
            IconButton(
              tooltip: 'Sign out',
              onPressed: state.busy ? null : () => context.read<SessionBloc>().add(SignOut()),
              icon: const Icon(Icons.logout),
            ),
          ],
        ),
        body: BlocProvider(
          create: (_) => OnboardingCubit(repo)..load(),
          child: const OnboardingPage(),
        ),
      );
    },
  );
}

class _AgentEntry extends StatefulWidget {
  const _AgentEntry(this.session);
  final SessionState session;
  @override
  State<_AgentEntry> createState() => _AgentEntryState();
}

class _AgentEntryState extends State<_AgentEntry> {
  late final bool direct = kIsWeb && Uri.base.queryParameters['entry'] == 'sign-in';
  late bool signingIn = direct || widget.session.error != null;

  @override
  Widget build(BuildContext context) {
    if (!signingIn) {
      return AgentWelcome(onSignIn: () => setState(() => signingIn = true));
    }
    void back() => setState(() => signingIn = false);
    return PopScope(
      canPop: direct,
      onPopInvokedWithResult: (popped, _) { if (!popped && !direct) back(); },
      child: Scaffold(
        extendBodyBehindAppBar: true,
        appBar: AppBar(
          backgroundColor: Colors.transparent,
          leading: direct ? null : BackButton(onPressed: back),
          title: const AppearanceSelector(),
          centerTitle: true,
          actions: [
            TextButton.icon(
              icon: const NpayIcon(NpayArt.language, size: 26),
              onPressed: () {
                final lang = context.read<LanguageCubit>();
                lang.select(lang.state == 'en' ? 'ar' : 'en');
              },
              label: Text(tr(context, 'العربية', 'English')),
            ),
          ],
        ),
        body: LoginForm(state: widget.session),
      ),
    );
  }
}

class LoginForm extends StatefulWidget {
  const LoginForm({super.key, required this.state});
  final SessionState state;
  @override
  State<LoginForm> createState() => _LoginFormState();
}

class _LoginFormState extends State<LoginForm> {
  final email = TextEditingController(), password = TextEditingController();
  final code = TextEditingController();
  bool hidden = true, factorRequested = false;
  @override
  void didUpdateWidget(LoginForm old) {
    super.didUpdateWidget(old);
    if (widget.state.error?.contains('authenticator code') == true) {
      factorRequested = true;
    }
  }

  Future<void> openAccess(String mode) async {
    final api = context.read<AccountRepository>().api;
    final updated = await Navigator.push<String>(
      context,
      MaterialPageRoute<String>(
        builder: (_) =>
            AgentAccessPage(api, mode: mode, initialEmail: email.text.trim()),
      ),
    );
    if (!mounted || updated == null) return;
    email.text = updated;
    password.clear();
    code.clear();
    setState(() => factorRequested = false);
    context.read<SessionBloc>().add(CredentialsUpdated());
  }

  @override
  void dispose() {
    email.dispose();
    password.dispose();
    code.dispose();
    super.dispose();
  }

  void signIn() => context.read<SessionBloc>().add(
    SignIn(
      email.text,
      password.text,
      factorRequested ? code.text.trim() : null,
    ),
  );
  @override
  Widget build(BuildContext context) => CustomPaint(
    painter: NpayEngraving.login(night: Theme.of(context).brightness == Brightness.dark),
    child: SafeArea(
      child: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
          child: Container(
            constraints: const BoxConstraints(maxWidth: 420),
            padding: const EdgeInsets.all(24),
            decoration: BoxDecoration(
              color: Theme.of(context).colorScheme.surface,
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: Theme.of(context).colorScheme.outlineVariant),
              boxShadow: const [
                BoxShadow(
                  color: Color(0x16173d31),
                  blurRadius: 24,
                  offset: Offset(0, 8),
                ),
              ],
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Center(child: NpayBrand(width: 100)),
                const SizedBox(height: 16),
                Text(
                  tr(context, 'Agent sign in', 'تسجيل دخول الوكيل'),
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.titleLarge?.copyWith(
                    fontSize: 22,
                    letterSpacing: -0.5,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  tr(
                    context,
                    'Sign in to manage your customers and transfers.',
                    'سجّل الدخول لإدارة عملائك وتحويلاتك.',
                  ),
                  style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurfaceVariant),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 16),
                TextField(
                  controller: email,
                  style: const TextStyle(fontSize: 14),
                  keyboardType: TextInputType.emailAddress,
                  autocorrect: false,
                  autofillHints: const [AutofillHints.username],
                  textInputAction: TextInputAction.next,
                  decoration: InputDecoration(
                    labelText: tr(context, 'Email', 'البريد الإلكتروني'),
                    labelStyle: const TextStyle(fontSize: 13),
                    isDense: true,
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: password,
                  style: const TextStyle(fontSize: 14),
                  obscureText: hidden,
                  enableSuggestions: false,
                  autofillHints: const [AutofillHints.password],
                  autocorrect: false,
                  decoration: InputDecoration(
                    labelText: tr(context, 'Password', 'كلمة المرور'),
                    labelStyle: const TextStyle(fontSize: 13),
                    isDense: true,
                    suffixIcon: IconButton(
                      tooltip: hidden
                          ? tr(context, 'Show password', 'إظهار كلمة المرور')
                          : tr(context, 'Hide password', 'إخفاء كلمة المرور'),
                      onPressed: () => setState(() => hidden = !hidden),
                      icon: Icon(
                        hidden
                            ? Icons.visibility_outlined
                            : Icons.visibility_off_outlined,
                      ),
                    ),
                  ),
                  onSubmitted: widget.state.busy ? null : (_) => signIn(),
                ),
                if (factorRequested) ...[
                  const SizedBox(height: 12),
                  TextField(
                    controller: code,
                    style: const TextStyle(fontSize: 14),
                    keyboardType: TextInputType.number,
                    maxLength: 6,
                    autofillHints: const [AutofillHints.oneTimeCode],
                    decoration: const InputDecoration(
                      labelText: 'Authenticator code',
                      labelStyle: TextStyle(fontSize: 13),
                      isDense: true,
                    ),
                  ),
                ],
                const SizedBox(height: 14),
                FilledButton(
                  onPressed: widget.state.busy ? null : signIn,
                  child: Text(tr(context, 'Sign in', 'تسجيل الدخول')),
                ),
                if (widget.state.busy) const NpayLoader(),
                if (widget.state.error != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    widget.state.error!,
                    style: TextStyle(
                      color: Theme.of(context).colorScheme.error,
                      fontSize: 13,
                    ),
                  ),
                ],
                const SizedBox(height: 6),
                Wrap(
                  alignment: WrapAlignment.center,
                  children: [
                    TextButton(
                      onPressed: () => openAccess('activation'),
                      child: Text(
                        tr(context, 'Activate account', 'تفعيل الحساب'),
                      ),
                    ),
                    TextButton(
                      onPressed: () => openAccess('recovery'),
                      child: Text(
                        tr(context, 'Recover access', 'استعادة الوصول'),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    ),
  );
}
