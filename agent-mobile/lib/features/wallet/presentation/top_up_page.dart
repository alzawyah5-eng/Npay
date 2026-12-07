import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import '../../../shared/form_body.dart';
import '../bloc/top_up_cubit.dart';

class TopUpPage extends StatefulWidget {
  const TopUpPage({super.key});
  @override
  State<TopUpPage> createState() => _TopUpPageState();
}

class _TopUpPageState extends State<TopUpPage> {
  final amount = TextEditingController();
  @override
  void dispose() {
    amount.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Wallet top-up')),
    body: BlocBuilder<TopUpCubit, TopUpState>(
      builder: (context, state) => FormBody(
        children: state.sent
            ? [
                const Text('Top-up request pending'),
                Text('AED ${amount.text.trim()}'),
                FilledButton(
                  onPressed: () => Navigator.pop(context),
                  child: const Text('Done'),
                ),
              ]
            : [
                TextField(
                  controller: amount,
                  enabled: !state.busy,
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                  decoration: const InputDecoration(labelText: 'Amount (AED)'),
                ),
                FilledButton(
                  onPressed: state.busy
                      ? null
                      : () => context.read<TopUpCubit>().submit(amount.text),
                  child: const Text('Request top-up'),
                ),
                if (state.error != null) Text(state.error!),
              ],
      ),
    ),
  );
}
