import 'account_policy.dart';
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
          title: account == null ? null : const NpayBrand(),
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
    padding: const EdgeInsets.all(16),
    children: [
      _AgentLoginBanner(),
      Container(
        padding: const EdgeInsets.all(18),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: edge),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              tr(context, 'Agent sign in', 'تسجيل دخول الوكيل'),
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
              style: const TextStyle(fontSize: 13, color: muted),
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
                  child: Text(tr(context, 'Activate account', 'تفعيل الحساب')),
                ),
                TextButton(
                  onPressed: () => openAccess('recovery'),
                  child: Text(tr(context, 'Recover access', 'استعادة الوصول')),
                ),
              ],
            ),
            Center(
              child: TextButton.icon(
                icon: const Icon(Icons.school_outlined, size: 18),
                label: Text(tr(context, 'Guided practice', 'تدريب إرشادي')),
                onPressed: () => Navigator.push(
                  context,
                  MaterialPageRoute<void>(builder: (_) => const AgentGuide()),
                ),
              ),
            ),
            const AccountPolicyLinks(),
          ],
        ),
      ),
    ],
  );
}

class _AgentLoginBanner extends StatelessWidget {
  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.circular(20),
    child: Container(
      padding: const EdgeInsets.fromLTRB(18, 16, 18, 18),
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Color(0xffe7f2d9), Color(0xffd5e8c8)],
        ),
      ),
      child: Stack(
        children: [
          const Positioned.fill(
            child: IgnorePointer(
              child: CustomPaint(painter: _BannerLinesPainter()),
            ),
          ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const NpayBrand(width: 105),
                  Container(
                    height: 20,
                    width: 1,
                    margin: const EdgeInsets.symmetric(horizontal: 11),
                    color: Color(0xff8ea78a),
                  ),
                  Text(
                    tr(context, 'AGENT', 'وكيل'),
                    style: const TextStyle(
                      color: forest,
                      fontSize: 9,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 1.2,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 20),
              Text(
                tr(context, 'Operations workspace', 'مساحة العمليات'),
                style: const TextStyle(
                  color: Color(0xff153924),
                  fontSize: 25,
                  height: 1.05,
                  fontWeight: FontWeight.w800,
                  letterSpacing: -1,
                ),
              ),
              const SizedBox(height: 7),
              Text(
                tr(
                  context,
                  'Manage customers, submit onboarding and track transfers in one place.',
                  'أدر العملاء وطلبات التسجيل وتابع التحويلات من مكان واحد.',
                ),
                style: const TextStyle(
                  color: Color(0xff36543e),
                  fontSize: 12,
                  height: 1.45,
                ),
              ),
            ],
          ),
        ],
      ),
    ),
  );
}

class _BannerLinesPainter extends CustomPainter {
  const _BannerLinesPainter();

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = const Color(0x26718e68)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 0.65;
    for (var i = 0; i < 12; i++) {
      final offset = i * 8.0;
      final path = Path()
        ..moveTo(size.width * 0.48 + offset, size.height + 10)
        ..cubicTo(
          size.width * 0.7 + offset,
          size.height * 0.78,
          size.width * 0.58 + offset,
          size.height * 0.62,
          size.width + 18,
          size.height * 0.42 - offset,
        );
      canvas.drawPath(path, paint);
    }
  }

  @override
  bool shouldRepaint(covariant _BannerLinesPainter oldDelegate) => false;
}
