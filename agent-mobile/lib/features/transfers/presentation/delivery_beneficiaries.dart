import 'saved_beneficiary_tile.dart';
import '../../agent_workspace/data/agent_workspace_repository.dart';
import '../../../shared/npay_icon.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import '../../../shared/beneficiary_route_header.dart';
import '../../../shared/form_body.dart';
import '../../../shared/npay_loader.dart';
import '../../../shared/transfer_action_bar.dart';
import '../../agent_workspace/presentation/workspace_widgets.dart';
import '../bloc/finxplor_cubit.dart';
import '../data/finxplor_repository.dart';
import 'delivery_logo.dart';

class DeliveryBeneficiary {
  const DeliveryBeneficiary(
    this.option,
    this.name,
    this.reference, {
    this.savedId,
  });
  final TransferOption option;
  final String name, reference;
  final String? savedId;
  String get maskedReference => savedId != null
      ? reference
      : '•••• ${reference.length > 4 ? reference.substring(reference.length - 4) : reference}';
}

class DeliveryBeneficiaries extends StatefulWidget {
  const DeliveryBeneficiaries({
    super.key,
    required this.customerId,
    this.initialOptionId,
    this.selectedOptionId,
  });
  final String customerId;
  final String? initialOptionId, selectedOptionId;
  @override
  State<DeliveryBeneficiaries> createState() => _DeliveryBeneficiariesState();
}

class _DeliveryBeneficiariesState extends State<DeliveryBeneficiaries> {
  late String? selected = widget.selectedOptionId;

  @override
  Widget build(BuildContext context) {
    final cubit = context.read<FinxplorCubit>();
    return Scaffold(
      appBar: AppBar(title: const Text('Beneficiaries')),
      body: BlocBuilder<FinxplorCubit, FinxplorState>(
        builder: (context, state) {
          if (state.loading) return const Center(child: NpayLoader());
          final initial = state.options
              .where((o) => o.id == widget.initialOptionId)
              .firstOrNull;
          final options = state.options
              .where(
                (o) =>
                    widget.initialOptionId == null ||
                    (initial != null &&
                        o.method == initial.method &&
                        o.institution.trim().toLowerCase() ==
                            initial.institution.trim().toLowerCase()),
              )
              .toList();
          final option = options.where((o) => o.id == selected).firstOrNull;
          if (options.isEmpty) {
            return FormBody(
              children: [
                Text(state.error ?? 'This delivery option is unavailable.'),
                OutlinedButton(
                  onPressed: cubit.load,
                  child: const Text('Refresh delivery options'),
                ),
              ],
            );
          }
          return FormBody(
            children: [
              if (option != null)
                BeneficiaryRouteHeader(
                  name: option.institution.isEmpty
                      ? option.method
                      : option.institution,
                  detail: [
                    cubit.country.name,
                    cubit.country.currency,
                    if (option.branch.isNotEmpty) option.branch,
                  ].join(' / '),
                  logo: deliveryMethodIcon(context, option),
                ),
              if (options.length > 1 || option == null)
                DropdownButtonFormField<String>(
                  key: ValueKey(selected),
                  initialValue: option?.id,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'Delivery branch or option',
                  ),
                  items: [
                    for (final o in options)
                      DropdownMenuItem(
                        value: o.id,
                        child: Text(o.label, overflow: TextOverflow.ellipsis),
                      ),
                  ],
                  onChanged: (id) => setState(() => selected = id),
                ),
              if (option != null) ...[
                FilledButton.icon(
                  icon: const NpayIcon(NpayArt.beneficiary, size: 26),
                  label: const Text('Add beneficiary'),
                  onPressed: () async {
                    final result = await Navigator.push<DeliveryBeneficiary>(
                      context,
                      MaterialPageRoute(
                        builder: (_) => DeliveryBeneficiaryForm(option),
                      ),
                    );
                    if (context.mounted && result != null) {
                      Navigator.pop(context, result);
                    }
                  },
                ),
                const SectionHeading('Saved beneficiaries'),
                _SavedBeneficiaries(
                  key: ValueKey((widget.customerId, option.id)),
                  customerId: widget.customerId,
                  option: option,
                ),
              ],
            ],
          );
        },
      ),
    );
  }
}

class _SavedBeneficiaries extends StatefulWidget {
  const _SavedBeneficiaries({
    super.key,
    required this.customerId,
    required this.option,
  });
  final String customerId;
  final TransferOption option;
  @override
  State<_SavedBeneficiaries> createState() => _SavedBeneficiariesState();
}

class _SavedBeneficiariesState extends State<_SavedBeneficiaries> {
  Future<dynamic> load() => context.read<FinxplorCubit>().repo.api.request(
    'mobile/finxplor/customers/${widget.customerId}/recipients?optionId=${Uri.encodeQueryComponent(widget.option.id)}',
  );
  late Future<dynamic> results = load();
  @override
  Widget build(BuildContext context) => FutureBuilder(
    future: results,
    builder: (context, snapshot) {
      if (snapshot.hasError) {
        return RecordPanel(
          icon: Icons.refresh,
          title: 'Retry loading beneficiaries',
          action: () => setState(() => results = load()),
        );
      }
      if (snapshot.connectionState != ConnectionState.done ||
          !snapshot.hasData) {
        return const NpayLoader();
      }
      final rows = ownedBeneficiaries(
        snapshot.data,
        widget.customerId,
        optionId: widget.option.id,
      );
      if (rows.isEmpty) {
        return const RecordPanel(
          art: NpayArt.beneficiary,
          title: 'No saved beneficiaries',
          subtitle: 'Add a beneficiary for this customer and delivery option.',
        );
      }
      return SavedBeneficiaryPages(
        tiles: [
          for (final row in rows)
            SavedBeneficiaryTile(
              row,
              option: widget.option,
              onTap: () => Navigator.pop(
                context,
                DeliveryBeneficiary(
                  widget.option,
                  row['legalName'],
                  row['maskedReference'],
                  savedId: row['id'],
                ),
              ),
            ),
        ],
      );
    },
  );
}

class DeliveryBeneficiaryForm extends StatefulWidget {
  const DeliveryBeneficiaryForm(
    this.option, {
    super.key,
    this.save,
    this.continueToAmount = true,
  });
  final TransferOption option;
  final Future<DeliveryBeneficiary> Function(String name, String reference)?
  save;
  final bool continueToAmount;
  @override
  State<DeliveryBeneficiaryForm> createState() => _BeneficiaryFormState();
}

class _BeneficiaryFormState extends State<DeliveryBeneficiaryForm> {
  bool busy = false;
  String? problem;
  final form = GlobalKey<FormState>();
  final name = TextEditingController(), reference = TextEditingController();
  @override
  void dispose() {
    name.dispose();
    reference.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final method = widget.option.method.toUpperCase();
    final wallet = RegExp(
      r'jazz\s*cash|easy\s*paisa|wallet',
      caseSensitive: false,
    ).hasMatch(widget.option.label);
    final phone = wallet || method == 'COTC';
    final label = method == 'UPI'
        ? 'Beneficiary UPI ID'
        : wallet
        ? 'Beneficiary wallet mobile number'
        : method == 'COTC'
        ? 'Cash pickup contact number'
        : 'Beneficiary bank account number';
    return Scaffold(
      appBar: AppBar(title: const Text('Beneficiary details')),
      body: Form(
        key: form,
        child: FormBody(
          children: [
            BeneficiaryRouteHeader(
              name:
                  deliveryBrand(widget.option)?.name ??
                  widget.option.institution,
              detail: widget.option.label,
              logo: deliveryMethodIcon(context, widget.option),
            ),
            TextFormField(
              controller: name,
              enabled: !busy,
              maxLength: 120,
              textCapitalization: TextCapitalization.words,
              textInputAction: TextInputAction.next,
              decoration: const InputDecoration(
                labelText: 'Beneficiary legal name',
              ),
              validator: (v) => (v ?? '').trim().isEmpty
                  ? 'Enter the beneficiary’s name.'
                  : null,
            ),
            TextFormField(
              controller: reference,
              enabled: !busy,
              maxLength: 100,
              autocorrect: false,
              enableSuggestions: false,
              keyboardType: phone ? TextInputType.phone : TextInputType.text,
              decoration: InputDecoration(labelText: label),
              validator: (v) {
                final value = (v ?? '').trim();
                if (value.isEmpty) return 'Enter the beneficiary details.';
                if (method == 'UPI' &&
                    !RegExp(
                      r'^[a-z0-9._+-]+@[a-z0-9.-]+$',
                      caseSensitive: false,
                    ).hasMatch(value)) {
                  return 'Enter a UPI ID in name@bank format.';
                }
                if (phone &&
                    !RegExp(r'^\+?\d(?:[ ()-]*\d){5,19}$').hasMatch(value)) {
                  return 'Enter a mobile number.';
                }
                if (!phone &&
                    method != 'UPI' &&
                    !RegExp(
                      r'^[a-z0-9][a-z0-9 -]{3,49}$',
                      caseSensitive: false,
                    ).hasMatch(value)) {
                  return 'Check the beneficiary bank account number.';
                }
                return null;
              },
            ),
            if (widget.save == null)
              const Text(
                'This beneficiary becomes available for reuse when you save the transfer for review.',
              ),
            if (problem != null)
              Text(
                problem!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
          ],
        ),
      ),
      bottomNavigationBar: TransferActionBar(
        child: FilledButton(
          child: Text(
            busy
                ? 'Saving…'
                : widget.continueToAmount
                ? 'Continue to amount'
                : 'Save beneficiary',
          ),
          onPressed: busy
              ? null
              : () async {
                  if (form.currentState!.validate()) {
                    setState(() {
                      busy = true;
                      problem = null;
                    });
                    try {
                      final result = widget.save == null
                          ? DeliveryBeneficiary(
                              widget.option,
                              name.text.trim(),
                              reference.text.trim(),
                            )
                          : await widget.save!(
                              name.text.trim(),
                              reference.text.trim(),
                            );
                      if (context.mounted) Navigator.pop(context, result);
                    } catch (e) {
                      if (mounted)
                        setState(() {
                          busy = false;
                          problem = e is StateError
                              ? e.message
                              : 'Could not save beneficiary. Try again.';
                        });
                    }
                  }
                },
        ),
      ),
    );
  }
}
