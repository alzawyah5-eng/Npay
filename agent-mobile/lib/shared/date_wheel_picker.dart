import 'dart:math' as math;

import 'package:cupertino_ui/cupertino_ui.dart'
    show CupertinoLocalizations, CupertinoPicker;
import 'package:material_ui/material_ui.dart';

Future<DateTime?> showNpayDateWheel(
  BuildContext context, {
  required DateTime initialDate,
  required DateTime firstDate,
  required DateTime lastDate,
  String? title,
  String? cancelLabel,
  String? doneLabel,
}) {
  final first = DateUtils.dateOnly(firstDate);
  final last = DateUtils.dateOnly(lastDate);
  DateTime bound(DateTime date) => date.isBefore(first)
      ? first
      : date.isAfter(last)
      ? last
      : date;
  var selected = bound(DateUtils.dateOnly(initialDate));
  final arabic = Localizations.localeOf(context).languageCode == 'ar';
  final heading = title ?? (arabic ? 'اختر التاريخ' : 'Choose date');
  return showDialog<DateTime>(
    context: context,
    barrierColor: Theme.of(context).brightness == Brightness.dark
        ? Colors.black54
        : const Color(0x8870808D),
    builder: (context) => StatefulBuilder(
      builder: (context, setState) {
        final colors = Theme.of(context).colorScheme;
        final months = CupertinoLocalizations.of(context);
        final firstMonth = selected.year == first.year ? first.month : 1;
        final lastMonth = selected.year == last.year ? last.month : 12;
        final firstDay = DateUtils.isSameMonth(selected, first) ? first.day : 1;
        final lastDay = DateUtils.isSameMonth(selected, last)
            ? last.day
            : DateUtils.getDaysInMonth(selected.year, selected.month);
        void change(int year, int month, int day) {
          final validDay = math.min(day, DateUtils.getDaysInMonth(year, month));
          final next = bound(DateTime(year, month, validDay));
          if (next != selected) setState(() => selected = next);
        }

        final labels = arabic
            ? ['اليوم', 'الشهر', 'السنة']
            : ['Day', 'Month', 'Year'];
        final rowHeight = math.max(
          40.0,
          MediaQuery.textScalerOf(context).scale(18) + 12,
        );
        Widget wheel(
          int column,
          int low,
          int high,
          int value,
          void Function(int) select,
        ) => Expanded(
          flex: column == 1 ? 16 : 11,
          child: _DateColumn(
            key: ValueKey((column, low, high)),
            label: labels[column],
            low: low,
            high: high,
            value: value,
            loop: column != 2 && high > low,
            rowHeight: rowHeight,
            format: column == 1
                ? months.datePickerMonth
                : (n) => column == 2
                      ? months.datePickerYear(n)
                      : months.datePickerDayOfMonth(n),
            select: select,
          ),
        );
        return Dialog(
          insetPadding: const EdgeInsets.symmetric(
            horizontal: 20,
            vertical: 12,
          ),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(20),
          ),
          backgroundColor: colors.surface,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 360),
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(20),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Semantics(
                    header: true,
                    child: Text(
                      heading,
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                  ),
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      for (var i = 0; i < labels.length; i++)
                        Expanded(
                          flex: i == 1 ? 16 : 11,
                          child: Text(
                            labels[i],
                            textAlign: TextAlign.center,
                            style: Theme.of(context).textTheme.labelSmall,
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  SizedBox(
                    height: rowHeight * 5,
                    child: Stack(
                      alignment: Alignment.center,
                      children: [
                        Container(
                          height: rowHeight,
                          color: colors.primary.withValues(alpha: 0.10),
                        ),
                        Row(
                          children: [
                            wheel(
                              0,
                              firstDay,
                              lastDay,
                              selected.day,
                              (d) => change(selected.year, selected.month, d),
                            ),
                            wheel(
                              1,
                              firstMonth,
                              lastMonth,
                              selected.month,
                              (m) => change(selected.year, m, selected.day),
                            ),
                            wheel(
                              2,
                              first.year,
                              last.year,
                              selected.year,
                              (y) => change(y, selected.month, selected.day),
                            ),
                          ],
                        ),
                        Positioned.fill(
                          child: IgnorePointer(
                            child: DecoratedBox(
                              decoration: BoxDecoration(
                                gradient: LinearGradient(
                                  begin: Alignment.topCenter,
                                  end: Alignment.bottomCenter,
                                  stops: const [0, 0.38, 0.62, 1],
                                  colors: [
                                    colors.surface.withValues(alpha: 0.82),
                                    colors.surface.withValues(alpha: 0),
                                    colors.surface.withValues(alpha: 0),
                                    colors.surface.withValues(alpha: 0.82),
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton(
                          onPressed: () => Navigator.pop(context),
                          child: Text(
                            cancelLabel ?? (arabic ? 'إلغاء' : 'Cancel'),
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: FilledButton(
                          onPressed: () => Navigator.pop(context, selected),
                          child: Text(doneLabel ?? (arabic ? 'تم' : 'Done')),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        );
      },
    ),
  );
}

class _DateColumn extends StatefulWidget {
  const _DateColumn({
    super.key,
    required this.label,
    required this.low,
    required this.high,
    required this.value,
    required this.loop,
    required this.rowHeight,
    required this.format,
    required this.select,
  });
  final String label;
  final int low, high, value;
  final bool loop;
  final double rowHeight;
  final String Function(int) format;
  final ValueChanged<int> select;
  @override
  State<_DateColumn> createState() => _DateColumnState();
}

class _DateColumnState extends State<_DateColumn> {
  late final controller = FixedExtentScrollController(
    initialItem: widget.value - widget.low,
  );
  @override
  void didUpdateWidget(_DateColumn oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.value == widget.value || !controller.hasClients) return;
    final index = controller.selectedItem;
    final shown = widget.low + index % (widget.high - widget.low + 1);
    if (shown != widget.value) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && controller.hasClients) {
          controller.jumpToItem(widget.value - widget.low);
        }
      });
    }
  }

  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Semantics(
      label: widget.label,
      child: CupertinoPicker(
        scrollController: controller,
        itemExtent: widget.rowHeight,
        diameterRatio: 8,
        selectionOverlay: null,
        looping: widget.loop,
        onSelectedItemChanged: (index) => widget.select(widget.low + index),
        children: [
          for (int i = widget.low; i <= widget.high; i++)
            Center(
              child: Text(
                widget.format(i),
                style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  color: i == widget.value
                      ? colors.onSurface
                      : colors.onSurfaceVariant,
                  fontWeight: i == widget.value
                      ? FontWeight.w600
                      : FontWeight.normal,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Calendar shortcut for fields that also accept a manually entered ISO date.
class NpayDateFieldButton extends StatelessWidget {
  const NpayDateFieldButton({
    super.key,
    required this.controller,
    required this.title,
  });
  final TextEditingController controller;
  final String title;
  @override
  Widget build(BuildContext context) => IconButton(
    icon: const Icon(Icons.calendar_month_outlined),
    tooltip: title,
    onPressed: () async {
      final date = await showNpayDateWheel(
        context,
        title: title,
        initialDate: DateTime.tryParse(controller.text) ?? DateTime.now(),
        firstDate: DateTime(1900),
        lastDate: DateTime(2100, 12, 31),
      );
      if (context.mounted && date != null) {
        controller.text = date.toIso8601String().split('T').first;
      }
    },
  );
}
