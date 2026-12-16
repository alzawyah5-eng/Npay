import '../../../shared/npay_icon.dart';
import '../../../shared/npay_glyph.dart';
import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_loader.dart';
import '../data/agent_workspace_repository.dart';
import '../../accounts/bloc/session_bloc.dart';
import '../../transfers/data/finxplor_repository.dart';

String tr(BuildContext c, String en, String ar) =>
    Localizations.localeOf(c).languageCode == 'ar' ? ar : en;
String titleCase(dynamic value) => (value ?? '')
    .toString()
    .toLowerCase()
    .split('_')
    .map(
      (word) => word.isEmpty ? '' : word[0].toUpperCase() + word.substring(1),
    )
    .join(' ');
String money(dynamic amount, [String currency = 'AED']) => amount == null
    ? '—'
    : displayMoney({'amountMinor': amount, 'currency': currency});
String stamp(dynamic value) {
  final t = DateTime.tryParse(
    value?.toString() ?? '',
  )?.toUtc().add(const Duration(hours: 4));
  if (t == null) return '—';
  String two(int n) => n.toString().padLeft(2, '0');
  return '${t.year}-${two(t.month)}-${two(t.day)} · ${two(t.hour)}:${two(t.minute)} Dubai';
}

class SectionHeading extends StatelessWidget {
  const SectionHeading(this.title, {super.key, this.action});
  final String title;
  final Widget? action;
  @override
  Widget build(BuildContext c) => Padding(
    padding: const EdgeInsets.only(top: 12, bottom: 8),
    child: Row(
      children: [
        Expanded(child: Text(title, style: Theme.of(c).textTheme.titleLarge)),
        ?action,
      ],
    ),
  );
}

class RecordPanel extends StatelessWidget {
  const RecordPanel({
    super.key,
    this.icon,
    this.art,
    this.glyph,
    required this.title,
    this.subtitle,
    this.subtitleColor,
    this.action,
    this.trailing,
  }) : assert(
         (icon != null && art == null && glyph == null) ||
             (icon == null && art != null && glyph == null) ||
             (icon == null && art == null && glyph != null),
       );
  final IconData? icon;
  final NpayArt? art;
  final NpayGlyphName? glyph;
  final String title;
  final String? subtitle;
  final Color? subtitleColor;
  final VoidCallback? action;
  final Widget? trailing;
  @override
  Widget build(BuildContext c) => Padding(
    padding: const EdgeInsets.only(bottom: 8),
    child: Card(
      child: ListTile(
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 5),
        leading: CircleAvatar(
          backgroundColor: Theme.of(c).colorScheme.surfaceContainerHighest,
          foregroundColor: Theme.of(c).colorScheme.primary,
          child: art != null
              ? NpayIcon(art!)
              : glyph != null
              ? NpayGlyph(glyph!, size: 21)
              : Icon(icon, size: 21),
        ),
        title: Text(title),
        subtitle: subtitle == null
            ? null
            : Text(subtitle!, style: TextStyle(color: subtitleColor)),
        trailing:
            trailing ??
            (action == null ? null : const Icon(Icons.chevron_right)),
        onTap: action,
      ),
    ),
  );
}

Future<void> details(
  BuildContext c,
  String title,
  Map<String, String> rows, {
  Widget? action,
}) => showModalBottomSheet<void>(
  context: c,
  showDragHandle: true,
  isScrollControlled: true,
  useSafeArea: true,
  backgroundColor: Theme.of(c).colorScheme.surface,
  clipBehavior: Clip.antiAlias,
  shape: const RoundedRectangleBorder(
    borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
  ),
  builder: (ctx) => DraggableScrollableSheet(
    expand: false,
    initialChildSize: .62,
    minChildSize: .42,
    maxChildSize: .94,
    builder: (ctx, controller) => ListView(
      controller: controller,
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 28),
      children: [
        Row(
          children: [
            Container(
              width: 46,
              height: 46,
              decoration: BoxDecoration(
                color: Theme.of(ctx).colorScheme.primaryContainer,
                borderRadius: BorderRadius.circular(15),
              ),
              child: Icon(
                Icons.article_outlined,
                color: Theme.of(ctx).colorScheme.primary,
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: Theme.of(ctx).textTheme.titleLarge),
                  const SizedBox(height: 2),
                  Text(
                    tr(ctx, 'Details and activity', 'التفاصيل والنشاط'),
                    style: Theme.of(ctx).textTheme.bodySmall?.copyWith(
                      color: Theme.of(ctx).colorScheme.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 20),
        for (final e in rows.entries)
          Container(
            width: double.infinity,
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 13),
            decoration: BoxDecoration(
              color: Theme.of(ctx).colorScheme.surfaceContainerLow,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(
                color: Theme.of(ctx).colorScheme.outlineVariant,
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  e.key,
                  style: Theme.of(ctx).textTheme.labelMedium?.copyWith(
                    color: Theme.of(ctx).colorScheme.onSurfaceVariant,
                  ),
                ),
                const SizedBox(height: 5),
                SelectableText(
                  e.value,
                  style: Theme.of(ctx).textTheme.bodyLarge?.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
        if (action != null) ...[
          const SizedBox(height: 6),
          SizedBox(width: double.infinity, child: action),
        ],
      ],
    ),
  ),
);

class RecordList extends StatefulWidget {
  const RecordList(
    this.repo,
    this.section,
    this.builder, {
    super.key,
    required this.empty,
    this.search = false,
    this.filters = const {},
    this.previewLimit,
    this.searchHint,
    this.searchHeader,
  });
  final AgentWorkspaceRepository repo;
  final String section, empty;
  final bool search;
  final Map<String, String> filters;
  final int? previewLimit;
  final String? searchHint;
  final Widget? searchHeader;
  final Widget Function(BuildContext, WorkspaceRow) builder;
  @override
  State<RecordList> createState() => _RecordListState();
}

class _RecordListState extends State<RecordList> {
  final List<WorkspaceRow> rows = [];
  Map? next;
  String query = '';
  String? error;
  bool busy = false;
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load({bool append = false}) async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final page = await widget.repo.records(
        widget.section,
        append ? next : null,
        widget.filters,
      );
      if (!mounted) return;
      setState(() {
        if (!append) rows.clear();
        rows.addAll(page.items);
        next = page.next;
      });
    } catch (e) {
      if (mounted) setState(() => error = errorText(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final visible = rows
        .where(
          (row) => row.values.any(
            (v) => v.toString().toLowerCase().contains(query.toLowerCase()),
          ),
        )
        .toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (widget.search)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: TextField(
              decoration: InputDecoration(
                prefixIcon: const Icon(Icons.search),
                hintText: tr(
                  context,
                  widget.searchHint ?? 'Search loaded records',
                  'بحث في السجلات المحملة',
                ),
              ),
              onChanged: (s) => setState(() => query = s.trim()),
            ),
          ),
        ?widget.searchHeader,
        if (busy) const NpayLoader(),
        if (error != null) Text(error!, semanticsLabel: error),
        if (!busy && error == null && visible.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 16),
            child: Text(
              query.isEmpty
                  ? widget.empty
                  : tr(context, 'No matching records.', 'لا توجد نتائج.'),
            ),
          ),
        for (final row in visible.take(widget.previewLimit ?? visible.length))
          widget.builder(context, row),
        if (next != null && widget.previewLimit == null)
          Align(
            alignment: Alignment.center,
            child: TextButton(
              onPressed: busy ? null : () => load(append: true),
              child: Text(tr(context, 'Load more', 'المزيد')),
            ),
          ),
      ],
    );
  }
}
