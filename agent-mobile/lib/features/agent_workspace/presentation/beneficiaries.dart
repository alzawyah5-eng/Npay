import '../../transfers/presentation/saved_beneficiary_tile.dart';
import '../../transfers/data/finxplor_repository.dart';
import '../../transfers/presentation/beneficiary_provider_picker.dart';
import '../../transfers/presentation/delivery_beneficiaries.dart';
import '../../../shared/npay_icon.dart';
import '../../transfers/presentation/delivery_logo.dart';
import 'package:material_ui/material_ui.dart';
import '../../../shared/beneficiary_route_header.dart';
import '../../../shared/npay_loader.dart';
import '../../../shared/transfer_action_bar.dart';
import '../data/agent_workspace_repository.dart';
import '../../accounts/bloc/session_bloc.dart';
import 'workspace_widgets.dart';

typedef _DeliveryRow = ({WorkspaceRow row, DeliveryEntry? entry});
typedef _Directory = ({
  List<WorkspaceRow> wallets,
  List<_DeliveryRow> deliveries,
  bool failed,
});

class BeneficiariesPage extends StatefulWidget {
  const BeneficiariesPage(
    this.repo,
    this.customer, {
    super.key,
    this.route,
    this.customerTitle,
    this.selectForTransfer = false,
    this.manage = false,
    this.onDeliverySelected,
    this.onWalletSelected,
    this.onPrevious,
  });
  final AgentWorkspaceRepository repo;
  final String customer;
  final String? customerTitle;
  final bool selectForTransfer;
  final bool manage;
  final ValueChanged<WorkspaceRow>? onWalletSelected;
  final VoidCallback? onPrevious;
  final Future<void> Function(DeliveryEntry, DeliveryBeneficiary)?
  onDeliverySelected;
  final String? route;
  @override
  State<BeneficiariesPage> createState() => _BeneficiariesState();
}

class _BeneficiariesState extends State<BeneficiariesPage> {
  String get path =>
      'mobile/workspace/customers/${widget.customer}/beneficiaries';
  String get deliveryPath =>
      'mobile/finxplor/customers/${widget.customer}/recipients';
  late Future<_Directory> data = loadDirectory();

  Future<_Directory> loadDirectory() async {
    final owner = widget.customer, filter = widget.route;
    final api = widget.repo.api;
    final walletRequest = api.request(path);
    final deliveryPathForOwner = deliveryPath;
    Future<({List<_DeliveryRow> rows, bool failed})> deliveryRows() async {
      if (filter != null) return (rows: <_DeliveryRow>[], failed: false);
      final rows = ownedBeneficiaries(
        await api.request(deliveryPathForOwner),
        owner,
      );
      if (rows.isEmpty) return (rows: <_DeliveryRow>[], failed: false);
      List<DeliveryEntry> options;
      try {
        options = await FinxplorRepository(api).deliveryOptions();
      } catch (_) {
        return (
          rows: [for (final row in rows) (row: row, entry: null)],
          failed: true,
        );
      }
      final byId = {for (final e in options) e.option.id: e};
      return (
        rows: [
          for (final row in rows) (row: row, entry: byId[row['optionId']]),
        ],
        failed: false,
      );
    }

    final deliveries = deliveryRows().catchError(
      (Object _) => (rows: <_DeliveryRow>[], failed: true),
    );
    final wallets = await walletRequest.then(
      (v) => (rows: ownedBeneficiaries(v, owner, route: filter), failed: false),
      onError: (Object _) => (rows: <WorkspaceRow>[], failed: true),
    );
    final saved = await deliveries;
    return (
      wallets: wallets.rows,
      deliveries: saved.rows,
      failed: wallets.failed || saved.failed,
    );
  }

  @override
  void didUpdateWidget(BeneficiariesPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.customer != widget.customer ||
        oldWidget.repo != widget.repo ||
        oldWidget.route != widget.route) {
      data = loadDirectory();
    }
  }

  void reload() {
    final request = loadDirectory();
    setState(() {
      data = request;
    });
  }

  void selectWallet(WorkspaceRow row) {
    final select = widget.onWalletSelected;
    if (select != null) {
      select(row);
    } else {
      Navigator.pop(context, row);
    }
  }

  bool loadingDetails = false;

  Future<void> edit([WorkspaceRow? row]) async {
    if (loadingDetails) return;
    String? walletRoute = row?['route'] ?? widget.route;
    final owner = widget.customer;
    if (walletRoute == null) {
      final picked = await Navigator.push<BeneficiaryProvider>(
        context,
        MaterialPageRoute(
          builder: (_) =>
              BeneficiaryProviderPicker(FinxplorRepository(widget.repo.api)),
        ),
      );
      if (!mounted || picked == null || owner != widget.customer) return;
      final entry = picked.delivery;
      if (entry != null) {
        final key = widget.repo.api.key();
        final endpoint = deliveryPath;
        final saved = await Navigator.push<DeliveryBeneficiary>(
          context,
          MaterialPageRoute(
            builder: (_) => DeliveryBeneficiaryForm(
              entry.option,
              continueToAmount:
                  widget.selectForTransfer && widget.onDeliverySelected != null,
              save: (name, reference) async {
                final result = await widget.repo.api.request(endpoint, {
                  'legalName': name,
                  'reference': reference,
                  'optionId': entry.option.id,
                }, key);
                if (result['customerId'] != owner ||
                    result['optionId'] != entry.option.id ||
                    result['id'] is! String) {
                  throw StateError('Could not verify the saved beneficiary.');
                }
                return DeliveryBeneficiary(
                  entry.option,
                  result['legalName'],
                  result['maskedReference'],
                  savedId: result['id'],
                );
              },
            ),
          ),
        );
        if (!mounted || saved == null || owner != widget.customer) return;
        reload();
        if (widget.selectForTransfer)
          await widget.onDeliverySelected?.call(entry, saved);
        return;
      }
      walletRoute = picked.wallet;
    }
    WorkspaceRow? details;
    if (row != null) {
      setState(() => loadingDetails = true);
      try {
        final response = await widget.repo.api.request(
          '$path?editId=${Uri.encodeQueryComponent(row['id'] as String)}',
        );
        final matches = ownedBeneficiaries(
          response,
          owner,
          route: walletRoute,
        ).where((item) => item['id'] == row['id'] && item['editable'] == true);
        if (matches.length != 1) {
          throw StateError(
            tr(
              context,
              'This beneficiary is no longer available to edit.',
              'لم يعد تعديل هذا المستفيد متاحاً.',
            ),
          );
        }
        details = matches.single;
        if (details['walletRef'] is! String || details['version'] is! int) {
          throw StateError(
            tr(
              context,
              'The API did not return editable wallet details. Check that the current Npay backend is running.',
              'لم تُرجع الخدمة بيانات المحفظة للتعديل. تحقق من تشغيل الإصدار الحالي للخدمة.',
            ),
          );
        }
      } catch (error) {
        if (mounted && owner == widget.customer) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(
                error is StateError
                    ? error.message
                    : tr(
                        context,
                        'Could not load saved recipient details. Refresh and try again.',
                        'تعذر تحميل بيانات المستفيد. حدّث الصفحة وحاول مجدداً.',
                      ),
              ),
            ),
          );
        }
        return;
      } finally {
        if (mounted) setState(() => loadingDetails = false);
      }
      if (!mounted ||
          owner != widget.customer ||
          ModalRoute.of(context)?.isCurrent != true)
        return;
    }
    final saved = await Navigator.push<WorkspaceRow>(
      context,
      MaterialPageRoute(
        builder: (_) => _BeneficiaryForm(
          widget.repo,
          path,
          details,
          route: walletRoute,
          useForTransfer: widget.selectForTransfer,
        ),
      ),
    );
    if (saved != null && mounted && saved['customerId'] == widget.customer) {
      if (widget.selectForTransfer) {
        selectWallet(saved);
        return;
      }
      reload();
    }
  }

  @override
  Widget build(BuildContext c) => Scaffold(
    appBar: AppBar(
      leading: widget.onPrevious == null
          ? null
          : BackButton(onPressed: widget.onPrevious),
      title: Text(
        widget.onPrevious != null
            ? tr(c, 'Select beneficiary', 'اختر المستفيد')
            : widget.manage
            ? tr(c, 'Manage beneficiary', 'إدارة المستفيد')
            : tr(c, 'Beneficiaries', 'المستفيدون'),
      ),
    ),
    body: SafeArea(
      top: false,
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          if (widget.customerTitle != null) ...[
            Text(widget.customerTitle!),
            const SizedBox(height: 12),
          ],
          if (!widget.manage) ...[
            FilledButton.icon(
              onPressed: edit,
              icon: const NpayIcon(NpayArt.beneficiary, size: 26),
              label: Text(tr(c, 'Add beneficiary', 'إضافة مستفيد')),
            ),
            const SizedBox(height: 8),
            OutlinedButton(
              child: Text(tr(c, 'Manage beneficiary', 'إدارة المستفيد')),
              onPressed: () async {
                await Navigator.push<void>(
                  c,
                  MaterialPageRoute(
                    builder: (_) => BeneficiariesPage(
                      widget.repo,
                      widget.customer,
                      route: widget.route,
                      customerTitle: widget.customerTitle,
                      manage: true,
                    ),
                  ),
                );
                if (mounted) reload();
              },
            ),
          ],
          SectionHeading(tr(c, 'Saved beneficiaries', 'المستفيدون المسجلون')),
          if (loadingDetails) const LinearProgressIndicator(),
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
              final directory = s.requireData;
              final rows = directory.wallets;
              final deliveries = directory.deliveries;
              if (rows.isEmpty && deliveries.isEmpty && !directory.failed) {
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
                  if (directory.failed)
                    RecordPanel(
                      icon: Icons.refresh,
                      title: tr(
                        c,
                        'Retry loading beneficiaries',
                        'إعادة تحميل المستفيدين',
                      ),
                      action: reload,
                    ),
                  SavedBeneficiaryPages(
                    key: ValueKey((widget.customer, widget.route)),
                    tiles: [
                      for (final item in deliveries)
                        SavedBeneficiaryTile(
                          item.row,
                          compact: widget.onPrevious != null,
                          option: item.entry?.option,
                          onEdit: !widget.manage || item.entry == null
                              ? null
                              : () async {
                                  if (await editDeliveryRecipient(
                                        context,
                                        widget.repo.api,
                                        widget.customer,
                                        item.entry!.option,
                                        item.row,
                                      ) &&
                                      mounted)
                                    reload();
                                },
                          onTap:
                              widget.selectForTransfer &&
                                  widget.onDeliverySelected != null &&
                                  item.entry != null
                              ? () => widget.onDeliverySelected!(
                                  item.entry!,
                                  DeliveryBeneficiary(
                                    item.entry!.option,
                                    item.row['legalName'],
                                    item.row['maskedReference'],
                                    savedId: item.row['id'],
                                  ),
                                )
                              : null,
                        ),
                      for (final r in rows)
                        SavedBeneficiaryTile(
                          r,
                          compact: widget.onPrevious != null,
                          onTap: widget.selectForTransfer
                              ? () => selectWallet(r)
                              : null,
                          onEdit: widget.manage && r['editable'] == true
                              ? () => edit(r)
                              : null,
                        ),
                    ],
                  ),
                ],
              );
            },
          ),
        ],
      ),
    ),
  );
}

class _BeneficiaryForm extends StatefulWidget {
  const _BeneficiaryForm(
    this.repo,
    this.path,
    this.row, {
    this.route,
    required this.useForTransfer,
  });
  final AgentWorkspaceRepository repo;
  final String path;
  final WorkspaceRow? row;
  final bool useForTransfer;
  final String? route;
  @override
  State<_BeneficiaryForm> createState() => _BeneficiaryFormState();
}

class _BeneficiaryFormState extends State<_BeneficiaryForm> {
  final recipientForm = GlobalKey<FormState>();
  late final id = widget.row?['id'] ?? widget.repo.api.key();
  late String route = widget.row?['route'] ?? widget.route ?? 'BDT_BKASH';
  late final ref = TextEditingController(
    text: widget.row?['walletRef'] as String?,
  );
  late final name = TextEditingController(
    text: widget.row?['legalName'] as String?,
  );
  late final relationship = TextEditingController(
    text: widget.row?['relationship'] as String?,
  );
  late final purpose = TextEditingController(
    text: widget.row?['purpose'] as String?,
  );
  String? error;
  bool busy = false;
  @override
  void dispose() {
    name.dispose();
    relationship.dispose();
    purpose.dispose();
    ref.dispose();
    super.dispose();
  }

  Future<void> save() async {
    if (busy || !RecipientDetailsFields.validate(recipientForm)) return;
    final mobile = normalizeRecipientMobile(ref.text);
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final result = await widget.repo.api.request(widget.path, {
        'route': route,
        'walletRef': mobile,
        'legalName': name.text.trim(),
        'relationship': relationship.text.trim(),
        'purpose': purpose.text.trim(),
        'version': widget.row?['version'] ?? 0,
      }, id);
      if (widget.path !=
          "mobile/workspace/customers/${result['customerId']}/beneficiaries") {
        throw const FormatException(
          'Recipient ownership could not be verified.',
        );
      }
      if (mounted) {
        Navigator.pop(context, <String, dynamic>{
          'customerId': result['customerId'],
          'id': result['id'],
          'version': result['version'],
          'route': route,
          'legalName': name.text.trim(),
          'maskedWallet': '•••• ${mobile.substring(mobile.length - 4)}',
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = errorText(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext c) => Scaffold(
    appBar: AppBar(
      title: Text(tr(c, 'Beneficiary details', 'بيانات المستفيد')),
    ),
    bottomNavigationBar: TransferActionBar(
      child: FilledButton(
        onPressed: busy ? null : save,
        child: Text(
          widget.useForTransfer
              ? tr(c, 'Continue to amount', 'المتابعة إلى المبلغ')
              : tr(c, 'Save beneficiary', 'حفظ المستفيد'),
        ),
      ),
    ),
    body: ListView(
      padding: const EdgeInsets.all(20),
      children: [
        BeneficiaryRouteHeader(
          name: walletRouteLabel(route),
          logo: walletDeliveryLogo(c, route == 'PHP_GCASH' ? 'GCash' : 'bKash'),
        ),
        if (widget.useForTransfer) ...[
          const SizedBox(height: 8),
          Text(tr(c, 'Step 2 of 6', 'الخطوة ٢ من ٦')),
          const LinearProgressIndicator(value: 2 / 6),
        ],
        const SizedBox(height: 16),
        RecipientDetailsFields(
          formKey: recipientForm,
          route: route,
          name: name,
          mobile: ref,
          relationship: relationship,
          purpose: purpose,
          enabled: !busy,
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
      ],
    ),
  );
}

String normalizeRecipientMobile(String input) =>
    input.trim().replaceAll(RegExp(r'[ -]'), '');

bool validRecipientMobile(String route, String mobile) => switch (route) {
  'PHP_GCASH' => RegExp(r'^(?:\+?63|0)9[0-9]{9}$').hasMatch(mobile),
  'BDT_BKASH' => RegExp(r'^(?:\+?880|0)1[0-9]{9}$').hasMatch(mobile),
  _ => false,
};

class RecipientDetailsFields extends StatelessWidget {
  const RecipientDetailsFields({
    super.key,
    required this.formKey,
    required this.route,
    required this.name,
    required this.mobile,
    required this.relationship,
    required this.purpose,
    required this.enabled,
  });
  final String route;
  final GlobalKey<FormState> formKey;
  final TextEditingController name, mobile, relationship, purpose;
  final bool enabled;
  static bool validate(GlobalKey<FormState> key) {
    final form = key.currentState;
    if (form == null) return false;
    final invalid = form.validateGranularly();
    if (invalid.isEmpty) return true;
    final field = invalid.first;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (field.mounted) {
        Scrollable.ensureVisible(field.context, alignment: 0.2);
      }
    });
    return false;
  }

  @override
  Widget build(BuildContext c) {
    final wallet = route == 'PHP_GCASH' ? 'GCash' : 'bKash';
    final format = route == 'PHP_GCASH'
        ? '09XX XXX XXXX / +63 9XX XXX XXXX'
        : '01XX XXX XXXX / +880 1XX XXX XXXX';
    return Form(
      key: formKey,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final (label, controller) in [
            (tr(c, 'Beneficiary legal name', 'الاسم القانوني للمستفيد'), name),
            (
              tr(c, '$wallet registered mobile', 'الهاتف المسجل لدى $wallet'),
              mobile,
            ),
            (tr(c, 'Relationship', 'صلة القرابة'), relationship),
            (tr(c, 'Purpose of transfer', 'الغرض من التحويل'), purpose),
          ])
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: TextFormField(
                controller: controller,
                enabled: enabled,
                autocorrect: false,
                maxLength: controller == mobile ? 24 : 120,
                keyboardType: controller == mobile
                    ? TextInputType.phone
                    : TextInputType.text,
                autovalidateMode: AutovalidateMode.onUserInteraction,
                validator: (input) {
                  final value = input?.trim() ?? '';
                  if (controller == mobile) {
                    if (validRecipientMobile(
                      route,
                      normalizeRecipientMobile(value),
                    )) {
                      return null;
                    }
                    return tr(
                      c,
                      'Enter the $wallet mobile as $format.',
                      'أدخل رقم $wallet بالصيغة $format.',
                    );
                  }
                  return value.isEmpty ? tr(c, 'Required', 'مطلوب') : null;
                },
                decoration: InputDecoration(
                  labelText: label,
                  hintText: controller == mobile ? format : null,
                  errorMaxLines: 3,
                  counterText: '',
                ),
              ),
            ),
        ],
      ),
    );
  }
}
