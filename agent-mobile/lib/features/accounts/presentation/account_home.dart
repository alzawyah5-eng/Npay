import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import '../../../shared/form_body.dart';
import '../bloc/session_bloc.dart';
import '../data/account_repository.dart';
import '../../onboarding/bloc/onboarding_cubit.dart';
import '../../onboarding/presentation/onboarding_page.dart';
import '../../transfers/presentation/country_page.dart';
import '../../transfers/bloc/transfer_cubit.dart';
import '../../wallet/bloc/top_up_cubit.dart';
import '../../wallet/presentation/top_up_page.dart';

class AccountHome extends StatelessWidget {
  const AccountHome({super.key});
  @override
  Widget build(BuildContext context) => BlocBuilder<SessionBloc, SessionState>(
    builder: (context, state) {
      final account = state.account, repo = context.read<AccountRepository>();
      return Scaffold(
        appBar: AppBar(
          title: const Text('Npay'),
          actions: [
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
            : account.role == 'admin'
            ? BlocProvider(
                create: (_) => OnboardingCubit(repo)..load(),
                child: const OnboardingPage(),
              )
            : BlocProvider(
                key: ValueKey(account.email),
                create: (_) => TransferCubit(),
                child: Builder(
                  builder: (agentContext) => FormBody(
                    children: [
                      Text(
                        account.name,
                        style: Theme.of(context).textTheme.headlineMedium,
                      ),
                      FilledButton.icon(
                        icon: const Icon(Icons.send),
                        label: const Text('Send money'),
                        onPressed: () => Navigator.push(
                          context,
                          MaterialPageRoute<void>(
                            builder: (_) => BlocProvider.value(
                              value: agentContext.read<TransferCubit>(),
                              child: const CountryPage(),
                            ),
                          ),
                        ),
                      ),
                      OutlinedButton.icon(
                        icon: const Icon(Icons.account_balance_wallet),
                        label: const Text('Wallet top-up'),
                        onPressed: () => Navigator.push(
                          context,
                          MaterialPageRoute<void>(
                            builder: (_) => BlocProvider(
                              create: (_) => TopUpCubit(repo),
                              child: const TopUpPage(),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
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
  @override
  void dispose() {
    email.dispose();
    password.dispose();
    super.dispose();
  }

  void signIn() =>
      context.read<SessionBloc>().add(SignIn(email.text, password.text));
  @override
  Widget build(BuildContext context) => FormBody(
    children: [
      Text('Sign in', style: Theme.of(context).textTheme.headlineMedium),
      TextField(
        controller: email,
        keyboardType: TextInputType.emailAddress,
        autocorrect: false,
        decoration: const InputDecoration(labelText: 'Email'),
      ),
      TextField(
        controller: password,
        obscureText: true,
        autocorrect: false,
        decoration: const InputDecoration(labelText: 'Password'),
        onSubmitted: widget.state.busy ? null : (_) => signIn(),
      ),
      FilledButton(
        onPressed: widget.state.busy ? null : signIn,
        child: const Text('Sign in'),
      ),
      if (widget.state.error != null) Text(widget.state.error!),
    ],
  );
}
