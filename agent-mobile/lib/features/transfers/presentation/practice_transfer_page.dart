import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import '../../../shared/form_body.dart';
import '../bloc/practice_transfer_cubit.dart';

class PracticeButton extends StatelessWidget {
  const PracticeButton(this.route, this.wallet, {super.key});
  final PracticeRoute route;
  final PracticeWallet wallet;

  @override
  Widget build(BuildContext context) => OutlinedButton(
    child: const Text('Practice a transfer'),
    onPressed: () => Navigator.push(
      context,
      MaterialPageRoute<void>(
        builder: (_) => BlocProvider(
          create: (_) => PracticeTransferCubit(route, wallet),
          child: const _PracticePage(),
        ),
      ),
    ),
  );
}

class _PracticePage extends StatefulWidget {
  const _PracticePage();
  @override
  State<_PracticePage> createState() => _PracticePageState();
}

class _PracticePageState extends State<_PracticePage> {
  final amount = TextEditingController();
  String? method;
  PracticeRecipient beneficiary = PracticeRecipient.a;
  @override
  void dispose() {
    amount.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final cubit = context.read<PracticeTransferCubit>(), route = cubit.route;
    final last = cubit.wallet.last(route);
    return Scaffold(
      appBar: AppBar(title: Text('${route.country} · practice')),
      body: BlocBuilder<PracticeTransferCubit, PracticeState>(
        builder: (context, state) {
          final quote = switch (state) {
            PracticeReview(:final quote) => quote,
            PracticeComplete(:final receipt) => receipt.quote,
            _ => null,
          };
          return FormBody(
            children: [
              const Text(
                'On-device practice uses a test recipient, sample prices and a simulated wallet.',
              ),
              if (state is PracticeEntry) ...[
                Text(
                  'Delivery method',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                for (final option in route.methods)
                  ListTile(
                    title: Text(option),
                    trailing: Icon(
                      (method ?? route.methods.first) == option
                          ? Icons.radio_button_checked
                          : Icons.radio_button_off,
                    ),
                    onTap: () => setState(() => method = option),
                  ),
                DropdownButtonFormField<PracticeRecipient>(
                  isExpanded: true,
                  initialValue: beneficiary,
                  decoration: const InputDecoration(
                    labelText: 'Test recipient',
                  ),
                  items: [
                    for (final item in PracticeRecipient.values)
                      DropdownMenuItem(
                        value: item,
                        child: Text(
                          'Test recipient ${item.name.toUpperCase()}',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                  ],
                  onChanged: (item) {
                    if (item != null) setState(() => beneficiary = item);
                  },
                ),
                Text(
                  'Practice balance: ${practiceMoney(route.source, cubit.wallet.available(route))}',
                ),
                TextField(
                  controller: amount,
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                  decoration: InputDecoration(
                    labelText: 'Practice amount in ${route.source}',
                  ),
                ),
                if (state.error != null) Text(state.error!),
                FilledButton(
                  onPressed: () {
                    FocusScope.of(context).unfocus();
                    cubit.review(
                      method ?? route.methods.first,
                      amount.text,
                      beneficiary,
                    );
                  },
                  child: const Text('Review practice transfer'),
                ),
                if (last != null)
                  Text(
                    'Last practice receipt: ${last.reference} · ${practiceMoney(route.destination, last.quote.receive)}',
                  ),
              ],
              if (quote != null) ...[
                Text(
                  state is PracticeReview
                      ? 'Review practice transfer'
                      : 'Practice receipt',
                  style: Theme.of(context).textTheme.headlineSmall,
                ),
                Text(
                  'Sender: Npay test sender\nRecipient: ${quote.recipient}\nDelivery: ${quote.method}',
                ),
                Text('Send: ${practiceMoney(route.source, quote.principal)}'),
                Text('Sample fee: ${practiceMoney(route.source, quote.fee)}'),
                Text(
                  'Total practice debit: ${practiceMoney(route.source, quote.debit)}',
                ),
                Text(
                  'Sample rate: 1 ${route.source} = ${route.rate} ${route.destination}',
                ),
                Text(
                  'Recipient amount: ${practiceMoney(route.destination, quote.receive)}',
                ),
                if (state is PracticeReview) ...[
                  if (cubit.walletDelivery) ...[
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      value: state.consent,
                      onChanged: (v) => cubit.evidence(consent: v),
                      title: const Text('Record sample sender consent'),
                    ),
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      value: state.payment,
                      onChanged: (v) => cubit.evidence(payment: v),
                      title: const Text('Attach sample payment evidence'),
                    ),
                  ],
                  FilledButton(
                    onPressed:
                        !cubit.walletDelivery ||
                            (state.consent && state.payment)
                        ? cubit.confirm
                        : null,
                    child: const Text('Confirm practice transfer'),
                  ),
                  TextButton(
                    onPressed: cubit.edit,
                    child: const Text('Edit details'),
                  ),
                ],
                if (state case PracticeComplete(:final receipt)) ...[
                  SelectableText(receipt.reference),
                  Text(
                    'Remaining practice balance: ${practiceMoney(route.source, receipt.remaining)}',
                  ),
                  const Text('Practice complete. No money moved.'),
                  FilledButton(
                    onPressed: () => Navigator.pop(context),
                    child: const Text('Done'),
                  ),
                ],
              ],
            ],
          );
        },
      ),
    );
  }
}
