import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_loader.dart';
import '../../../shared/form_body.dart';
import '../../../shared/npay_brand.dart';
import '../../../core/agent_theme.dart';
import 'agent_access.dart';
import '../../practice/presentation/agent_guide.dart';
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
      final account = state.account, repo = context.read<AccountRepository>();
      if (account != null && account.role == "agent") {
        return AgentShell(account, key: ValueKey(account.email));
      }
      return Scaffold(
        appBar: AppBar(
          title: const NpayBrand(),
          actions: [
            if (account == null)
              TextButton.icon(
                icon: const Icon(Icons.language),
                onPressed: () {
                  final lang = context.read<LanguageCubit>();
                  lang.select(lang.state == 'en' ? 'ar' : 'en');
                },
                label: Text(tr(context, 'العربية', 'English')),
              ),
            if (account != null)
              IconButton(
                tooltip: 'Sign out',
                onPressed: state.busy
                    ? null
                    : () => context.read<SessionBloc>().add(SignOut()),
                icon: const Icon(Icons.logout),
              ),
          ],
        ),
        body: account == null
            ? LoginForm(state: state)
            : BlocProvider(
                create: (_) => OnboardingCubit(repo)..load(),
                child: const OnboardingPage(),
              ),
      );
    },
  );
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
  Widget build(BuildContext context) => FormBody(
    children: [
      Container(
        padding: const EdgeInsets.all(22),
        decoration: BoxDecoration(
          color: forest,
          borderRadius: BorderRadius.circular(20),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Icon(
              Icons.account_balance_wallet_outlined,
              color: Colors.white,
              size: 32,
            ),
            const SizedBox(height: 14),
            Text(
              tr(context, 'Agent workspace', 'مساحة الوكيل'),
              style: Theme.of(
                context,
              ).textTheme.headlineMedium?.copyWith(color: Colors.white),
            ),
          ],
        ),
      ),
      Text(
        tr(context, 'Sign in', 'تسجيل الدخول'),
        style: Theme.of(context).textTheme.titleLarge,
      ),
      TextField(
        controller: email,
        keyboardType: TextInputType.emailAddress,
        autocorrect: false,
        autofillHints: const [AutofillHints.username],
        textInputAction: TextInputAction.next,
        decoration: InputDecoration(
          labelText: tr(context, 'Email', 'البريد الإلكتروني'),
        ),
      ),
      TextField(
        controller: password,
        obscureText: hidden,
        enableSuggestions: false,
        autofillHints: const [AutofillHints.password],
        autocorrect: false,
        decoration: InputDecoration(
          labelText: tr(context, 'Password', 'كلمة المرور'),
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
      if (factorRequested)
        TextField(
          controller: code,
          keyboardType: TextInputType.number,
          maxLength: 6,
          autofillHints: const [AutofillHints.oneTimeCode],
          decoration: const InputDecoration(labelText: 'Authenticator code'),
        ),
      FilledButton(
        onPressed: widget.state.busy ? null : signIn,
        child: Text(tr(context, 'Sign in', 'تسجيل الدخول')),
      ),
      if (widget.state.busy) const NpayLoader(),
      if (widget.state.error != null) Text(widget.state.error!),
      Wrap(
        alignment: WrapAlignment.center,
        children: [
          TextButton(
            onPressed: () => openAccess('activation'),
            child: Text(tr(context, 'Activate account', 'تفعيل الحساب')),
          ),
          TextButton(
            onPressed: () => openAccess('recovery'),
            child: Text(tr(context, 'Recover access', 'استعادة الوصول')),
          ),
        ],
      ),
      TextButton.icon(
        icon: const Icon(Icons.school_outlined),
        label: Text(tr(context, 'Guided practice', 'تدريب إرشادي')),
        onPressed: () => Navigator.push(
          context,
          MaterialPageRoute<void>(builder: (_) => const AgentGuide()),
        ),
      ),
    ],
  );
}
