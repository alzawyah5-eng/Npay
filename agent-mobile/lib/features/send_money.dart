import 'dart:convert';
import 'package:crypto/crypto.dart';
import 'package:material_ui/material_ui.dart';
import '../shared/npay_loader.dart';
import '../core/api.dart';

class SendMoney extends StatefulWidget {
  final NpayApi api;
  const SendMoney({super.key, required this.api});
  @override
  State<SendMoney> createState() => _SendMoneyState();
}
class _SendMoneyState extends State<SendMoney> {
  String canonical(dynamic value) {
    if (value is List) return '[${value.map(canonical).join(',')}]';
    if (value is Map) { final keys = value.keys.cast<String>().toList()..sort(); return '{${keys.map((k) => '${jsonEncode(k)}:${canonical(value[k])}').join(',')}}'; }
    return jsonEncode(value);
  }
  List<dynamic> customers = [], beneficiaries = [];
  String? customerId, beneficiaryId;
  final amount = TextEditingController(), payment = TextEditingController();
  Map<String, dynamic>? quote;
  bool consent = false, busy = false;
  String message = '';
  @override
  void initState() { super.initState(); load(); }
  @override
  void dispose() { amount.dispose(); payment.dispose(); super.dispose(); }
  Future<void> load() async {
    try {
      final c = await widget.api.request('customers'), b = await widget.api.request('beneficiaries');
      if (mounted) setState(() { customers = (c as List).where((c) => c['status'] == 'APPROVED').toList(); beneficiaries = b as List; });
    } catch (e) { if (mounted) setState(() { message = e.toString(); }); }
  }
  String minor(String input) {
    if (!RegExp(r'^\d{1,9}(\.\d{1,2})?$').hasMatch(input)) throw StateError('Enter an AED amount with at most two decimals');
    final parts = input.split('.');
    return (BigInt.parse(parts[0]) * BigInt.from(100) + BigInt.parse(parts.length == 1 ? '0' : parts[1].padRight(2, '0'))).toString();
  }
  Future<void> execute(Future<void> Function() action) async {
    setState(() { busy = true; message = ''; });
    try { await action(); } catch (e) { if (mounted) setState(() { message = e.toString(); }); }
    finally { if (mounted) setState(() { busy = false; }); }
  }
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    const Text('Choose an approved customer and beneficiary. Rates, fees and spending authority come from the server.'),
    DropdownButtonFormField<String>(initialValue: customerId, decoration: const InputDecoration(labelText: 'Customer'), items: customers.map((c) => DropdownMenuItem<String>(value: c['id'] as String, child: Text(c['name'] as String))).toList(), onChanged: busy ? null : (value) => setState(() { customerId = value; beneficiaryId = null; quote = null; consent = false; })),
    DropdownButtonFormField<String>(key: ValueKey(customerId), initialValue: beneficiaryId, decoration: const InputDecoration(labelText: 'Beneficiary and payout route'), items: beneficiaries.where((b) => b['customerId'] == customerId).map((b) => DropdownMenuItem<String>(value: b['id'] as String, child: Text('${b['name']} · ${b['route']} · ${b['maskedWallet']}'))).toList(), onChanged: busy ? null : (value) => setState(() { beneficiaryId = value; quote = null; consent = false; })),
    TextField(controller: amount, decoration: const InputDecoration(labelText: 'Send amount (AED)'), keyboardType: const TextInputType.numberWithOptions(decimal: true), onChanged: (_) => setState(() { quote = null; consent = false; })),
    FilledButton(onPressed: busy ? null : () => execute(() async {
      if (customerId == null || beneficiaryId == null) throw StateError('Choose customer and beneficiary');
      final result = await widget.api.request('quotes', {'customerId': customerId, 'beneficiaryId': beneficiaryId, 'amount': minor(amount.text)});
      if (mounted) setState(() { quote = Map<String, dynamic>.from(result); consent = false; });
    }), child: const Text('Get exact quote')),
    if (quote != null) ...[
      Card(child: Padding(padding: const EdgeInsets.all(16), child: SelectableText('Quote ${quote!['id']}\nSend: ${quote!['send']} AED minor units\nFee: ${quote!['fee']} AED minor units\nTotal: ${quote!['total']} AED minor units\nRecipient: ${quote!['receive']} ${quote!['targetCurrency']} minor units\nRate: ${quote!['rateNumerator']}/${quote!['rateDenominator']}\nExpires: ${DateTime.fromMillisecondsSinceEpoch(quote!['expiresAt'] as int).toLocal()}'))),
      CheckboxListTile(value: consent, onChanged: busy ? null : (value) => setState(() { consent = value ?? false; }), title: const Text('Customer accepts this exact quote and beneficiary')),
      TextField(controller: payment, decoration: const InputDecoration(labelText: 'Independently verified synthetic payment ID', helperText: 'Finance verifies collection evidence separately. An allocation is not payment evidence.')),
      FilledButton(onPressed: busy || !consent ? null : () => execute(() async {
        final accepted = quote!;
        if (DateTime.now().millisecondsSinceEpoch >= (accepted['expiresAt'] as int)) throw StateError('Quote expired. Request a new quote.');
        final result = await widget.api.request('transfers', {'quoteId': accepted['id'], 'paymentId': payment.text, 'consent': true, 'acceptedQuoteHash': sha256.convert(utf8.encode(canonical(accepted))).toString()});
        if (mounted) setState(() { message = 'Transfer ${result['id']} · ${result['status']}. Refresh History for the authoritative result.'; quote = null; consent = false; });
      }), child: const Text('Confirm and reserve transfer')),
    ],
    if (busy) const NpayLoader(),
    if (message.isNotEmpty) Semantics(liveRegion: true, child: SelectableText(message)),
  ]);
}
