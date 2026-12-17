import 'package:material_ui/material_ui.dart';
import '../../../shared/date_wheel_picker.dart';
import 'workspace_widgets.dart';

class TransferFilters extends StatefulWidget {
  const TransferFilters(this.initial, {super.key});
  final Map<String, String> initial;

  @override
  State<TransferFilters> createState() => _FiltersState();
}

class _FiltersState extends State<TransferFilters> {
  late final fields = Map<String, String>.of(widget.initial);
  final customerField = GlobalKey<FormFieldState<String>>();
  static final _uuid = RegExp(
    r'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$',
    caseSensitive: false,
  );
  static const _decoration = InputDecoration(
    isDense: true,
    contentPadding: EdgeInsets.symmetric(horizontal: 14, vertical: 13),
    errorMaxLines: 3,
  );

  void _set(String key, String value) {
    if (value.isEmpty) {
      fields.remove(key);
    } else {
      fields[key] = value;
    }
  }

  void _apply() {
    if (!customerField.currentState!.validate()) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) Scrollable.ensureVisible(customerField.currentContext!);
      });
      return;
    }
    Navigator.pop(context, fields);
  }

  Future<void> _chooseDate() async {
    FocusScope.of(context).unfocus();
    final date = await showNpayDateWheel(
      context,
      title: tr(context, 'From date (UTC)', 'من تاريخ (UTC)'),
      firstDate: DateTime(2000),
      lastDate: DateTime.now(),
      initialDate: DateTime.tryParse(fields['since'] ?? '') ?? DateTime.now(),
      cancelLabel: tr(context, 'Cancel', 'إلغاء'),
      doneLabel: tr(context, 'Done', 'تم'),
    );
    if (date != null && mounted) {
      setState(
        () => _set(
          'since',
          '${date.toIso8601String().substring(0, 10)}T00:00:00Z',
        ),
      );
    }
  }

  Widget _field(String label, Widget control) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      ExcludeSemantics(
        child: Text(label, style: Theme.of(context).textTheme.labelLarge),
      ),
      const SizedBox(height: 6),
      Semantics(label: label, child: control),
    ],
  );

  Widget _value(String text, IconData icon) => InputDecorator(
    decoration: _decoration,
    child: Row(
      children: [
        Expanded(
          child: Text(text, style: Theme.of(context).textTheme.bodyLarge),
        ),
        const SizedBox(width: 8),
        Icon(icon, size: 22, color: Theme.of(context).colorScheme.primary),
      ],
    ),
  );

  Widget _menu(String key, String label, Map<String, String> options) {
    final selected = fields[key] ?? '';
    final colors = Theme.of(context).colorScheme;
    return _field(
      label,
      LayoutBuilder(
        builder: (context, constraints) => PopupMenuButton<String>(
          tooltip: label,
          position: PopupMenuPosition.under,
          color: colors.surface,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
          ),
          constraints: BoxConstraints.tightFor(width: constraints.maxWidth),
          onSelected: (value) => setState(() => _set(key, value)),
          itemBuilder: (_) => [
            for (final entry in options.entries)
              PopupMenuItem(
                value: entry.key,
                child: Row(
                  children: [
                    Expanded(child: Text(entry.value)),
                    if (selected == entry.key)
                      Icon(
                        Icons.check_rounded,
                        color: colors.primary,
                        size: 20,
                      ),
                  ],
                ),
              ),
          ],
          child: _value(
            options[selected] ?? selected,
            Icons.keyboard_arrow_down_rounded,
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext c) {
    final theme = Theme.of(c);
    final all = tr(c, 'All', 'الكل');
    return Dialog(
      insetPadding: const EdgeInsets.all(16),
      backgroundColor: theme.scaffoldBackgroundColor,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
      clipBehavior: Clip.antiAlias,
      child: SizedBox(
        width: 440,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Flexible(
              child: SingleChildScrollView(
                keyboardDismissBehavior:
                    ScrollViewKeyboardDismissBehavior.onDrag,
                padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            tr(c, 'Transfer filters', 'تصفية التحويلات'),
                            style: theme.textTheme.titleLarge,
                          ),
                        ),
                        const CloseButton(),
                      ],
                    ),
                    const SizedBox(height: 12),
                    _menu('status', tr(c, 'Status', 'الحالة'), {
                      '': all,
                      'PAYMENT_VERIFIED': tr(
                        c,
                        'Payment verified',
                        'تم التحقق من الدفع',
                      ),
                      'RESERVED': tr(c, 'Reserved', 'محجوز'),
                      'SUBMITTING': tr(c, 'Submitting', 'جارٍ الإرسال'),
                      'PROVIDER_PENDING': tr(
                        c,
                        'Provider pending',
                        'بانتظار المزود',
                      ),
                      'OUTCOME_UNKNOWN': tr(
                        c,
                        'Status uncertain',
                        'الحالة غير مؤكدة',
                      ),
                      'COMPLETED': tr(c, 'Completed', 'مكتمل'),
                      'DEFINITELY_FAILED': tr(
                        c,
                        'Definitely failed',
                        'فشل نهائي',
                      ),
                      'RETURNED': tr(c, 'Returned', 'مرتجع'),
                      'REFUNDED': tr(c, 'Refunded', 'تم رد المبلغ'),
                    }),
                    const SizedBox(height: 16),
                    _menu(
                      'currency',
                      tr(c, 'Destination route', 'مسار الوجهة'),
                      {
                        '': all,
                        'BDT': tr(c, 'Bangladesh · bKash', 'بنغلاديش · bKash'),
                        'PHP': tr(c, 'Philippines · GCash', 'الفلبين · GCash'),
                        'PKR': tr(
                          c,
                          'Pakistan · Bank transfer',
                          'باكستان · تحويل بنكي',
                        ),
                        'INR': tr(
                          c,
                          'India · Bank transfer / UPI',
                          'الهند · تحويل بنكي / UPI',
                        ),
                      },
                    ),
                    const SizedBox(height: 16),
                    _field(
                      tr(c, 'Customer reference', 'مرجع العميل'),
                      TextFormField(
                        key: customerField,
                        initialValue: fields['customer'],
                        autocorrect: false,
                        enableSuggestions: false,
                        decoration: _decoration.copyWith(
                          hintText: tr(c, 'Customer UUID', 'معرّف العميل'),
                        ),
                        autovalidateMode:
                            AutovalidateMode.onUserInteractionIfError,
                        validator: (value) {
                          final ref = value?.trim() ?? '';
                          return ref.isEmpty || _uuid.hasMatch(ref)
                              ? null
                              : tr(
                                  c,
                                  'Enter the Npay customer UUID',
                                  'أدخل مرجع العميل الصحيح',
                                );
                        },
                        onChanged: (v) => _set('customer', v.trim()),
                      ),
                    ),
                    const SizedBox(height: 16),
                    _field(
                      tr(c, 'From date (UTC)', 'من تاريخ (UTC)'),
                      InkWell(
                        borderRadius: BorderRadius.circular(14),
                        onTap: _chooseDate,
                        child: _value(
                          fields['since']?.split('T').first ??
                              tr(c, 'Choose date', 'اختر التاريخ'),
                          Icons.calendar_today_outlined,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const Divider(height: 1),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
              child: Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        minimumSize: const Size(48, 48),
                        padding: const EdgeInsets.symmetric(horizontal: 8),
                      ),
                      onPressed: () => Navigator.pop(c, <String, String>{}),
                      child: Text(tr(c, 'Clear', 'مسح')),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: FilledButton(
                      style: FilledButton.styleFrom(
                        padding: const EdgeInsets.symmetric(horizontal: 8),
                      ),
                      onPressed: _apply,
                      child: Text(tr(c, 'Apply', 'تطبيق')),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
