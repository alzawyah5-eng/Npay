import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import '../../../core/api.dart';
import '../../../shared/form_body.dart';
import '../bloc/finxplor_cubit.dart';
import '../data/finxplor_repository.dart';
import '../bloc/practice_transfer_cubit.dart';
import 'practice_transfer_page.dart';

class FinxplorPage extends StatefulWidget {
  const FinxplorPage({super.key, required this.practiceWallet});
  final PracticeWallet practiceWallet;
  @override
  State<FinxplorPage> createState() => _FinxplorPageState();
}

class _FinxplorPageState extends State<FinxplorPage> {
  final amount = TextEditingController(),
      sender = TextEditingController(),
      recipient = TextEditingController();
  String? selected, problem;
  @override
  void dispose() {
    amount.dispose();
    sender.dispose();
    recipient.dispose();
    super.dispose();
  }

  void quote(FinxplorCubit cubit, bool estimateOnly) {
    final minor = twoDecimalMinorUnits(amount.text),
        s = sender.text.trim(),
        r = recipient.text.trim();
    final pattern = RegExp(r'^TEST-[A-Z0-9][A-Z0-9_-]{0,39}$');
    setState(
      () => problem = selected == null
          ? 'Choose a delivery option.'
          : minor == null
          ? 'Enter a positive USD amount with up to two decimal places.'
          : !estimateOnly &&
                (s.isNotEmpty || r.isNotEmpty) &&
                (!pattern.hasMatch(s) || !pattern.hasMatch(r))
          ? 'Enter both TEST- references or leave both blank.'
          : null,
    );
    if (problem == null) cubit.price(selected!, minor!, s, r);
  }

  @override
  Widget build(BuildContext context) {
    final cubit = context.read<FinxplorCubit>();
    final practice = PracticeButton(switch (cubit.country) {
      TransferCountry.bangladesh => PracticeRoute.bangladesh,
      TransferCountry.pakistan => PracticeRoute.pakistan,
      TransferCountry.india => PracticeRoute.india,
    }, widget.practiceWallet);
    return Scaffold(
      appBar: AppBar(title: Text('${cubit.country.name} · sandbox')),
      body: BlocBuilder<FinxplorCubit, FinxplorState>(
        builder: (context, state) {
          if (state.draft case final draft?) {
            return FormBody(
              children: [
                DraftSummary(draft),
                ReadinessButton(cubit.repo, draft),
                practice,
                FilledButton(
                  onPressed: () => Navigator.pop(context),
                  child: const Text('Done'),
                ),
              ],
            );
          }
          if (state.estimate case final estimate?) {
            return FormBody(
              children: [
                Text(
                  'Finxplor estimate',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                Text(
                  estimate.receive,
                  style: Theme.of(context).textTheme.headlineMedium,
                ),
                Text(
                  '${estimate.source} · 1 USD = ${estimate.rate} ${cubit.country.currency}',
                ),
                const Text(
                  'Finxplor lists this method. Destination permission is unverified. The fee and total debit are unknown.',
                ),
                practice,
                OutlinedButton(
                  onPressed: cubit.editEstimate,
                  child: const Text('Change estimate'),
                ),
              ],
            );
          }
          final chosen = state.options
              .where((o) => o.id == selected)
              .firstOrNull;
          final estimateOnly =
              chosen?.estimateOnly ??
              (state.options.isNotEmpty &&
                  state.options.every((o) => o.estimateOnly));
          return FormBody(
            children: [
              Text(
                'Delivery option',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              for (final option in state.options)
                ListTile(
                  selected: selected == option.id,
                  title: Text(option.label),
                  subtitle: option.estimateOnly
                      ? const Text('Estimate only')
                      : null,
                  trailing: Icon(
                    selected == option.id
                        ? Icons.radio_button_checked
                        : Icons.radio_button_off,
                  ),
                  onTap: state.loading
                      ? null
                      : () => setState(() {
                          selected = option.id;
                          problem = null;
                        }),
                ),
              if (state.loading) const LinearProgressIndicator(),
              if (state.options.isEmpty && !state.loading) ...[
                Text(
                  state.error ??
                      'Finxplor returned no usable delivery options for this country.',
                ),
                OutlinedButton(
                  onPressed: cubit.load,
                  child: const Text('Refresh options'),
                ),
              ],
              if (state.options.isNotEmpty) ...[
                TextField(
                  controller: amount,
                  enabled: !state.loading,
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                  decoration: const InputDecoration(
                    labelText: 'Send amount in USD',
                  ),
                ),
                if (estimateOnly)
                  const Text(
                    'You can check the estimated receiving amount. Permission to send to this destination is unverified.',
                  )
                else
                  ExpansionTile(
                    title: const Text('Sandbox fixture references (optional)'),
                    children: [
                      TextField(
                        controller: sender,
                        enabled: !state.loading,
                        decoration: const InputDecoration(
                          labelText: 'Sender TEST- reference',
                        ),
                      ),
                      TextField(
                        controller: recipient,
                        enabled: !state.loading,
                        decoration: const InputDecoration(
                          labelText: 'Recipient TEST- reference',
                        ),
                      ),
                    ],
                  ),
                if (problem != null || state.error != null)
                  Text(problem ?? state.error!),
                FilledButton(
                  onPressed: state.loading
                      ? null
                      : () => quote(cubit, estimateOnly),
                  child: Text(
                    estimateOnly
                        ? 'Get estimate'
                        : 'Get estimate and save draft',
                  ),
                ),
              ],
              practice,
              TextButton(
                onPressed: () => Navigator.push(
                  context,
                  MaterialPageRoute<void>(
                    builder: (_) => DraftHistory(cubit.repo, cubit.country),
                  ),
                ),
                child: const Text('Saved drafts'),
              ),
            ],
          );
        },
      ),
    );
  }
}

class DraftSummary extends StatelessWidget {
  const DraftSummary(this.draft, {super.key});
  final SandboxDraft draft;
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text('Estimated receipt', style: Theme.of(context).textTheme.titleMedium),
      Text(draft.receive, style: Theme.of(context).textTheme.headlineMedium),
      Text('${draft.source} · ${draft.method} · ${draft.institution}'),
      Text('1 USD = ${draft.rate} ${draft.currency}'),
      Text('Quoted ${draft.observedAt}'),
      const Divider(),
      Text(
        draft.review == 'DECLINED'
            ? 'Draft declined'
            : draft.review == 'REVIEWED'
            ? 'Reviewed · awaiting firm pricing'
            : 'Draft saved · awaiting firm pricing',
      ),
      const Text(
        'Finxplor has not supplied the fee or final debit. No transfer has been sent.',
      ),
      SelectableText('Npay reference ${draft.id}'),
    ],
  );
}

class ReadinessButton extends StatefulWidget {
  const ReadinessButton(this.repo, this.draft, {super.key});
  final FinxplorRepository repo;
  final SandboxDraft draft;
  @override
  State<ReadinessButton> createState() => _ReadinessButtonState();
}

class _ReadinessButtonState extends State<ReadinessButton> {
  bool busy = false;
  List<String> reasons = [];
  Future<void> check() async {
    setState(() => busy = true);
    try {
      final result = await widget.repo.readiness(widget.draft.id);
      if (mounted) setState(() => reasons = result);
    } catch (_) {
      if (mounted) setState(() => reasons = ['Readiness check unavailable.']);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      OutlinedButton(
        onPressed: busy ? null : check,
        child: const Text('Check submission requirements'),
      ),
      for (final reason in reasons) Text(reason),
    ],
  );
}

class DraftHistory extends StatefulWidget {
  const DraftHistory(this.repo, this.country, {super.key});
  final FinxplorRepository repo;
  final TransferCountry country;
  @override
  State<DraftHistory> createState() => _DraftHistoryState();
}

class _DraftHistoryState extends State<DraftHistory> {
  late Future<List<SandboxDraft>> rows = widget.repo.history(widget.country);
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Text('${widget.country.name} drafts'),
      actions: [
        IconButton(
          tooltip: 'Refresh drafts',
          icon: const Icon(Icons.refresh),
          onPressed: () =>
              setState(() => rows = widget.repo.history(widget.country)),
        ),
      ],
    ),
    body: FutureBuilder<List<SandboxDraft>>(
      future: rows,
      builder: (_, snapshot) => FormBody(
        children: [
          if (snapshot.connectionState != ConnectionState.done)
            const LinearProgressIndicator()
          else if (snapshot.hasError)
            const Text('Could not load saved drafts.')
          else if (snapshot.data!.isEmpty)
            const Text('No saved drafts.')
          else
            for (final draft in snapshot.data!)
              Card(
                key: ValueKey(draft.id),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      DraftSummary(draft),
                      ReadinessButton(widget.repo, draft),
                    ],
                  ),
                ),
              ),
        ],
      ),
    ),
  );
}
