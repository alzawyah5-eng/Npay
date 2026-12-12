import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_loader.dart';
import '../data/agent_workspace_repository.dart';
import '../../accounts/bloc/session_bloc.dart';
import 'workspace_widgets.dart';

class BeneficiariesPage extends StatefulWidget {
  const BeneficiariesPage(this.repo, this.customer, {super.key, this.route});
  final AgentWorkspaceRepository repo;
  final String customer;
  final String? route;
  @override
  State<BeneficiariesPage> createState() => _BeneficiariesState();
}

class _BeneficiariesState extends State<BeneficiariesPage> {
  String get path =>
      'mobile/workspace/customers/${widget.customer}/beneficiaries';
  late Future<dynamic> data = widget.repo.api.request(path);

  void reload() {
    final request = widget.repo.api.request(path);
    setState(() {
      data = request;
    });
  }

  Future<void> edit([WorkspaceRow? row]) async {
    final saved = await Navigator.push<bool>(
      context,
      MaterialPageRoute(
        builder: (_) => _BeneficiaryForm(widget.repo, path, row, route: widget.route),
      ),
    );
    if (saved == true && mounted) {
      reload();
    }
  }

  @override
  Widget build(BuildContext c) => Scaffold(
    appBar: AppBar(title: Text(tr(c, 'Beneficiaries', 'المستفيدون'))),
    body: ListView(
      padding: const EdgeInsets.all(20),
      children: [
        FilledButton.icon(
          onPressed: edit,
          icon: const Icon(Icons.person_add_alt),
          label: Text(tr(c, 'Add beneficiary', 'إضافة مستفيد تجريبي')),
        ),
        SectionHeading(tr(c, 'Saved beneficiaries', 'المستفيدون المسجلون')),
        FutureBuilder(
          future: data,
          builder: (c, s) {
            if (s.connectionState == ConnectionState.waiting) {
              return const NpayLoader();
            }
            if (s.hasError || !s.hasData) {
              return RecordPanel(
                icon: Icons.refresh,
                title: tr(
                  c,
                  'Retry loading beneficiaries',
                  'إعادة تحميل المستفيدين',
                ),
                action: reload,
              );
            }
            final rows = List<WorkspaceRow>.from(s.data['items'])
                .where((row) => widget.route == null || row['route'] == widget.route)
                .toList();
            if (rows.isEmpty) {
              return Text(
                tr(
                  c,
                  'No beneficiaries for this customer.',
                  'لا يوجد مستفيدون لهذا العميل.',
                ),
              );
            }
            return Column(
              children: [
                for (final r in rows)
                  RecordPanel(
                    icon: Icons.account_balance_wallet_outlined,
                    title: r['route'] == 'BDT_BKASH'
                        ? 'Bangladesh · bKash'
                        : 'Philippines · GCash',
                    subtitle:
                        '•••• ${r['id'].toString().substring(28)} · ${tr(c, 'Revision', 'الإصدار')} ${r['version']}',
                    action: r['editable'] == true ? () => edit(r) : null,
                  ),
              ],
            );
          },
        ),
      ],
    ),
  );
}

class _BeneficiaryForm extends StatefulWidget {
  const _BeneficiaryForm(this.repo, this.path, this.row, {this.route});
  final AgentWorkspaceRepository repo;
  final String path;
  final WorkspaceRow? row;
  final String? route;
  @override
  State<_BeneficiaryForm> createState() => _BeneficiaryFormState();
}

class _BeneficiaryFormState extends State<_BeneficiaryForm> {
  late final id = widget.row?['id'] ?? widget.repo.api.key();
  late String route = widget.row?['route'] ?? widget.route ?? 'BDT_BKASH';
  final ref = TextEditingController();
  String? error;
  bool busy = false;
  @override
  void dispose() {
    ref.dispose();
    super.dispose();
  }

  Future<void> save() async {
    if (busy) return;
    if (!RegExp(r'^\+?[0-9][0-9 -]{5,30}$').hasMatch(ref.text)) {
      setState(() => error = 'Enter a valid customer wallet number.');
      return;
    }
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await widget.repo.api.request(widget.path, {
        'route': route,
        'walletRef': ref.text,
        'version': widget.row?['version'] ?? 0,
      }, id);
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) setState(() => error = errorText(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext c) => Scaffold(
    appBar: AppBar(title: Text(tr(c, 'Beneficiary wallet', 'مستفيد تجريبي'))),
    body: ListView(
      padding: const EdgeInsets.all(20),
      children: [
        DropdownButtonFormField<String>(
          initialValue: route,
          decoration: InputDecoration(
            labelText: tr(c, 'Destination wallet', 'محفظة الوجهة'),
          ),
          items: const [
            DropdownMenuItem(
              value: 'BDT_BKASH',
              child: Text('Bangladesh · bKash'),
            ),
            DropdownMenuItem(
              value: 'PHP_GCASH',
              child: Text('Philippines · GCash'),
            ),
          ],
          onChanged: busy || widget.route != null
              ? null
              : (v) => setState(() => route = v!),
        ),
        const SizedBox(height: 16),
        TextField(
          controller: ref,
          readOnly: busy,
          autocorrect: false,
          decoration: InputDecoration(
            labelText: tr(c, 'Recipient wallet number', 'مرجع محفظة الاختبار'),
            hintText: '+880 1XXXXXXXXX',
          ),
        ),
        const SizedBox(height: 12),
        Text(
          tr(
            c,
            'A saved beneficiary still requires independent provider validation before payout.',
            'يتطلب الصرف التحقق المستقل من المستفيد لدى المزود.',
          ),
        ),
        if (busy) const NpayLoader(),
        if (error != null) Text(error!),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: busy ? null : save,
          child: Text(tr(c, 'Save beneficiary', 'حفظ المستفيد')),
        ),
      ],
    ),
  );
}
