import '../../../shared/npay_brand.dart';
import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_loader.dart';
import '../../receipts/receipt_preview.dart';
import '../../practice/presentation/agent_guide.dart';
import '../../support/presentation/support_page.dart';
import '../../accounts/presentation/agent_access.dart';
import '../../transfers/presentation/customer_wallet_transfer.dart';
import 'transfer_filters.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../core/agent_theme.dart';
import '../../accounts/data/account_repository.dart';
import '../../accounts/bloc/session_bloc.dart';
import '../../wallet/bloc/top_up_cubit.dart';
import '../../wallet/presentation/top_up_page.dart';
import '../../transfers/bloc/transfer_cubit.dart';
import '../../transfers/presentation/country_page.dart';
import '../../transfers/data/finxplor_repository.dart';
import '../../transfers/presentation/finxplor_page.dart';
import '../data/agent_workspace_repository.dart';
import '../bloc/workspace_cubit.dart';
import 'workspace_widgets.dart';
import 'customer_registration.dart';

class AgentShell extends StatefulWidget {
  const AgentShell(this.account, {super.key});
  final Account account;
  @override
  State<AgentShell> createState() => _AgentShellState();
}

class _AgentShellState extends State<AgentShell> with WidgetsBindingObserver {
  int tab = 0, generation = 0;
  Map<String, String> filters = {};
  late final accounts = context.read<AccountRepository>();
  late final repo = AgentWorkspaceRepository(accounts.api);
  late final workspace = WorkspaceCubit(repo);
  late final transfers = TransferCubit();
  Future<dynamic>? walletDrafts;
  late final fx = FinxplorRepository(accounts.api);
  late Future<List<SandboxDraft>> drafts = loadDrafts();
  Future<List<SandboxDraft>> loadDrafts() async {
    final data = await accounts.api.request('mobile/finxplor/drafts');
    return [for (final r in data['drafts'] ?? []) SandboxDraft(r)];
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    workspace.refresh();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    workspace.close();
    transfers.close();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted) refresh();
  }

  Future<void> refresh() async {
    setState(() {
      generation++;
      walletDrafts = null;
      drafts = loadDrafts()..ignore();
    });
    await workspace.refresh();
  }

  Future<void> open(Widget screen) async {
    await Navigator.push(
      context,
      MaterialPageRoute<void>(builder: (_) => screen),
    );
    if (mounted) await refresh();
  }

  Future<void> send() async {
    await workspace.refresh();
    final s = workspace.state;
    if (!mounted ||
        !s.current ||
        s.summary?['wallet']?['restricted'] != false) {
      return;
    }
    await open(
      BlocProvider.value(value: transfers, child: const CountryPage()),
    );
  }

  void topup() => open(
    BlocProvider(create: (_) => TopUpCubit(accounts), child: const TopUpPage()),
  );
  void register([String? revision]) =>
      open(CustomerRegistration(repo, revision: revision));
  String t(String a, String b) => tr(context, a, b);
  String label(int i) => [
    t('Home', 'الرئيسية'),
    t('Customers', 'العملاء'),
    t('Transfers', 'التحويلات'),
    t('Wallet', 'المحفظة'),
    t('Profile', 'الملف'),
  ][i];
  @override
  Widget build(
    BuildContext context,
  ) => BlocConsumer<WorkspaceCubit, WorkspaceState>(
    bloc: workspace,
    listener: (c, s) {
      final lang = s.summary?['language'];
      if (s.current && lang is String) c.read<LanguageCubit>().select(lang);
    },
    builder: (c, s) {
      final wallet = s.summary?['wallet'] as Map?,
          current =
              s.current && wallet != null && wallet['restricted'] == false;
      return Scaffold(
        appBar: AppBar(
          title: const NpayBrand(),
          actions: [
            IconButton(
              tooltip: t('Profile and support', 'الملف الشخصي والدعم'),
              icon: const Icon(Icons.account_circle_outlined),
              onPressed: () => open(_Profile(widget.account, repo)),
            ),
          ],
        ),
        bottomNavigationBar: NavigationBar(
          selectedIndex: tab,
          onDestinationSelected: (i) => setState(() => tab = i),
          destinations: [
            for (final (i, icon) in [
              Icons.dashboard_outlined,
              Icons.people_outline,
              Icons.swap_horiz,
              Icons.account_balance_wallet_outlined,
              Icons.person_outline,
            ].indexed)
              NavigationDestination(icon: Icon(icon), label: label(i)),
          ],
        ),
        body: tab == 4
            ? _Profile(widget.account, repo, embedded: true)
            : SafeArea(
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 680),
                    child: RefreshIndicator.noSpinner(
                      onRefresh: refresh,
                      child: ListView(
                        key: PageStorageKey(tab),
                        physics: const AlwaysScrollableScrollPhysics(),
                        padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
                        children: [
                          Text(
                            tab == 0 ? widget.account.name : label(tab),
                            style: Theme.of(c).textTheme.headlineMedium,
                          ),
                          if (s.error != null)
                            RecordPanel(
                              icon: Icons.cloud_off,
                              title: t(
                                'Workspace could not refresh',
                                'تعذر تحديث مساحة العمل',
                              ),
                              subtitle: s.error,
                              action: refresh,
                            ),
                          if (s.loading) const NpayLoader(),
                          if (tab == 0 || tab == 3) ...[
                            const SizedBox(height: 12),
                            _Balance(
                              wallet,
                              s.summary?['asOf'],
                              s.error != null,
                            ),
                            if (s.current && wallet == null)
                              Text(
                                t(
                                  'Ask your administrator for a private activation reference to open your AED wallet.',
                                  'اطلب من المسؤول مرجع التفعيل الخاص لفتح محفظتك بالدرهم.',
                                ),
                              ),
                            if (wallet?['restricted'] == true)
                              Text(
                                t(
                                  'Your wallet is restricted. Contact your administrator.',
                                  'محفظتك مقيدة. تواصل مع مسؤولك.',
                                ),
                              ),
                            const SizedBox(height: 12),
                            Wrap(
                              spacing: 8,
                              runSpacing: 8,
                              children: [
                                FilledButton.icon(
                                  onPressed: current ? send : null,
                                  icon: const Icon(Icons.north_east),
                                  label: Text(t('Send money', 'إرسال أموال')),
                                ),
                                OutlinedButton.icon(
                                  onPressed:
                                      s.current && wallet?['restricted'] != true
                                      ? topup
                                      : null,
                                  icon: const Icon(Icons.add),
                                  label: Text(t('Wallet top-up', 'طلب تعبئة')),
                                ),
                              ],
                            ),
                          ],
                          if (tab == 0) ...[
                            SectionHeading(t('Pending work', 'قيد المتابعة')),
                            RecordPanel(
                              icon: Icons.badge_outlined,
                              title: t('Customer reviews', 'مراجعات العملاء'),
                              subtitle:
                                  wallet?['pendingCustomers']?.toString() ??
                                  '—',
                              action: () => setState(() => tab = 1),
                            ),
                            RecordPanel(
                              icon: Icons.account_balance_wallet_outlined,
                              title: t('Top-up requests', 'طلبات التعبئة'),
                              subtitle:
                                  s.summary?['pendingTopups']?.toString() ??
                                  '—',
                              action: () => setState(() => tab = 3),
                            ),
                            if (current)
                              OutlinedButton.icon(
                                onPressed: register,
                                icon: const Icon(Icons.person_add_alt),
                                label: Text(
                                  repo.registrationDrafts.containsKey('new')
                                      ? t(
                                          'Resume customer draft',
                                          'متابعة مسودة العميل',
                                        )
                                      : t('New customer', 'عميل جديد'),
                                ),
                              ),
                            SectionHeading(
                              t('Recent transfer drafts', 'آخر مسودات التحويل'),
                            ),
                            draftList(3),
                            SectionHeading(
                              t('Recent transfers', 'أحدث التحويلات'),
                            ),
                            RecordList(
                              repo,
                              'transfers',
                              transferTile,
                              key: ValueKey('recent-$generation'),
                              empty: t(
                                'No recorded transfers yet.',
                                'لا توجد تحويلات مسجلة.',
                              ),
                              previewLimit: 3,
                            ),
                          ],
                          if (tab == 1) ...[
                            const SizedBox(height: 12),
                            FilledButton.icon(
                              onPressed: current ? register : null,
                              icon: const Icon(Icons.person_add_alt),
                              label: Text(
                                repo.registrationDrafts.containsKey('new')
                                    ? t(
                                        'Resume customer draft',
                                        'متابعة مسودة العميل',
                                      )
                                    : t('New customer', 'عميل جديد'),
                              ),
                            ),
                            SectionHeading(
                              t('Customer directory', 'دليل العملاء'),
                            ),
                            RecordList(
                              repo,
                              'customers',
                              customerTile,
                              key: ValueKey('customers-$generation'),
                              empty: t(
                                'No customers registered yet.',
                                'لم يسجل أي عميل بعد.',
                              ),
                              search: true,
                            ),
                          ],
                          if (tab == 2) ...[
                            FilledButton.icon(
                              onPressed: current
                                  ? () => open(CustomerWalletTransfer(repo))
                                  : null,
                              icon: const Icon(Icons.person_outline),
                              label: Text(
                                t('Transfer for a customer', 'تحويل لعميل'),
                              ),
                            ),
                            SectionHeading(
                              t(
                                'Customer wallet drafts',
                                'مسودات محافظ العملاء',
                              ),
                            ),
                            FutureBuilder(
                              future: walletDrafts ??= repo.api.request(
                                'mobile/agent-requests/drafts',
                              ),
                              builder: (c, s) {
                                if (s.hasError) {
                                  return TextButton(
                                    onPressed: refresh,
                                    child: Text(
                                      t(
                                        'Retry wallet drafts',
                                        'إعادة تحميل المسودات',
                                      ),
                                    ),
                                  );
                                }
                                if (!s.hasData) {
                                  return const NpayLoader();
                                }
                                final list = List<WorkspaceRow>.from(
                                  s.data['items'] ?? [],
                                );
                                if (list.isEmpty) {
                                  return Text(
                                    t(
                                      'No saved customer wallet drafts.',
                                      'لا توجد مسودات محفوظة.',
                                    ),
                                  );
                                }
                                return Column(
                                  children: [
                                    for (final d in list)
                                      RecordPanel(
                                        icon: Icons.edit_note,
                                        title: money(d['amountMinor']),
                                        subtitle:
                                            '${d['route']} · ${stamp(d['createdAt'])}',
                                        action: () => open(
                                          CustomerWalletTransfer(
                                            repo,
                                            saved: d,
                                          ),
                                        ),
                                      ),
                                  ],
                                );
                              },
                            ),
                            SectionHeading(
                              t('Sandbox requests', 'طلبات الاختبار'),
                            ),
                            draftList(50),
                            SectionHeading(
                              t(
                                'Recorded transfers & receipts',
                                'التحويلات والإيصالات',
                              ),
                            ),
                            TextButton.icon(
                              icon: const Icon(Icons.tune),
                              label: Text(
                                '${t('Filters', 'عوامل التصفية')} (${filters.length})',
                              ),
                              onPressed: () async {
                                final selected =
                                    await showDialog<Map<String, String>>(
                                      context: c,
                                      builder: (_) => TransferFilters(filters),
                                    );
                                if (mounted && selected != null) {
                                  setState(() => filters = selected);
                                }
                              },
                            ),
                            RecordList(
                              repo,
                              'transfers',
                              transferTile,
                              filters: filters,
                              key: ValueKey(
                                'transfers-$generation-${filters.toString()}',
                              ),
                              empty: t(
                                'No recorded transfers yet.',
                                'لا توجد تحويلات مسجلة.',
                              ),
                              search: true,
                            ),
                          ],
                          if (tab == 3) ...[
                            SectionHeading(t('Top-up history', 'سجل التعبئة')),
                            RecordList(
                              repo,
                              'topups',
                              topupTile,
                              key: ValueKey('topups-$generation'),
                              empty: t(
                                'No top-up requests.',
                                'لا توجد طلبات تعبئة.',
                              ),
                            ),
                            SectionHeading(t('Ledger entries', 'قيود المحفظة')),
                            RecordList(
                              repo,
                              'entries',
                              entryTile,
                              key: ValueKey('entries-$generation'),
                              empty: t(
                                'No posted wallet entries.',
                                'لا توجد قيود مرحلة.',
                              ),
                            ),
                            SectionHeading(
                              t('Commission accruals', 'العمولات المستحقة'),
                            ),
                            RecordList(
                              repo,
                              'commissions',
                              commissionTile,
                              key: ValueKey('commissions-$generation'),
                              empty: t(
                                'No commission accruals.',
                                'لا توجد عمولات مستحقة.',
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
      );
    },
  );
  Widget draftList(int limit) => FutureBuilder<List<SandboxDraft>>(
    future: drafts,
    builder: (c, s) {
      if (s.hasError) {
        return RecordPanel(
          icon: Icons.refresh,
          title: t('Reload transfer drafts', 'إعادة تحميل المسودات'),
          action: refresh,
        );
      }
      if (!s.hasData) return const NpayLoader();
      if (s.data!.isEmpty) {
        return Text(t('No saved sandbox drafts.', 'لا توجد مسودات محفوظة.'));
      }
      return Column(
        children: [
          for (final d in s.data!.take(limit))
            RecordPanel(
              icon: Icons.swap_horiz,
              title: d.receive,
              subtitle: '${d.method} · ${titleCase(d.review ?? 'DRAFT')}',
              action: () => open(
                Scaffold(
                  appBar: AppBar(
                    title: Text(t('Transfer details', 'تفاصيل التحويل')),
                  ),
                  body: ListView(
                    padding: const EdgeInsets.all(20),
                    children: [DraftSummary(d), ReadinessButton(fx, d)],
                  ),
                ),
              ),
            ),
        ],
      );
    },
  );
  Widget customerTile(BuildContext c, RowData r) => RecordPanel(
    icon: Icons.person_outline,
    title: 'UIN ending ${r['uinSuffix']}',
    subtitle: titleCase(r['status'] ?? 'DRAFT'),
    action: () => open(CustomerWalletTransfer(repo, customer: r)),
  );
  Widget transferTile(BuildContext c, RowData r) => RecordPanel(
    icon: Icons.receipt_long,
    title: money(r['receiveMinor'], r['currency']),
    subtitle: '${titleCase(r['status'])} · ${stamp(r['createdAt'])}',
    action: () async {
      Map timeline;
      try {
        timeline = await accounts.api.request(
          'mobile/workspace/transfers/${r['id']}/timeline',
        );
      } catch (e) {
        if (c.mounted) {
          ScaffoldMessenger.of(
            c,
          ).showSnackBar(SnackBar(content: Text(errorText(e))));
        }
        return;
      }
      if (!c.mounted) return;
      await details(
        c,
        t('Transfer details', 'تفاصيل التحويل'),
        {
          'Reference': r['id'],
          'Status': titleCase(r['status']),
          'Quoted debit': money(r['debitMinor']),
          'Service fee': money(r['feeMinor']),
          if (r['receiptId'] != null) ...{
            'Receipt': r['receiptId'],
            'Recorded amount': money(r['receiptMinor'], r['receiptCurrency']),
            'Journal': r['journalId'],
          },
          for (final event in timeline['events'] ?? [])
            '${event['version']} · ${titleCase(event['state'])}': stamp(
              event['at'],
            ),
        },
        action: r['receiptId'] == null
            ? OutlinedButton.icon(
                icon: const Icon(Icons.support_agent),
                label: Text(
                  t('Ask about this transfer', 'استفسر عن هذا التحويل'),
                ),
                onPressed: () {
                  Navigator.pop(c);
                  open(SupportPage(accounts.api, reference: r['id']));
                },
              )
            : OutlinedButton.icon(
                icon: const Icon(Icons.ios_share_outlined),
                label: Text(
                  t('Preview and share receipt', 'معاينة ومشاركة الإيصال'),
                ),
                onPressed: () {
                  Navigator.pop(c);
                  open(ReceiptPreview(r));
                },
              ),
      );
    },
  );
  Widget topupTile(BuildContext c, RowData r) => RecordPanel(
    icon: Icons.add_card_outlined,
    title: money(r['amountMinor']),
    subtitle: '${titleCase(r['status'])} · ${stamp(r['createdAt'])}',
    action: () => details(c, t('Top-up request', 'طلب تعبئة'), {
      'Request': r['id'],
      'Amount': money(r['amountMinor']),
      'Status': titleCase(r['status']),
      'Submitted': stamp(r['createdAt']),
      'Payment receipt': r['hasReceipt'] == true ? 'Attached' : 'Missing',
      if (r['reason'] != null) 'Decision': r['reason'],
    }),
  );
  Widget entryTile(BuildContext c, RowData r) => RecordPanel(
    icon: Icons.book_outlined,
    title: money(r['amountMinor']),
    subtitle: titleCase(r['code']),
    action: () => details(c, t('Ledger entry', 'قيد المحفظة'), {
      'Entry': r['id'],
      'Journal': r['journalId'],
      'Posted': stamp(r['createdAt']),
      'Amount': money(r['amountMinor']),
    }),
  );
  Widget commissionTile(BuildContext c, RowData r) => RecordPanel(
    icon: Icons.percent,
    title: money(r['amountMinor']),
    subtitle: stamp(r['createdAt']),
    action: () => details(c, t('Commission accrual', 'عمولة مستحقة'), {
      'Reference': r['id'],
      'Transfer': r['transferId'],
      'Accrued': money(r['amountMinor']),
      'Reversed': money(r['reversedMinor']),
    }),
  );
}

typedef RowData = Map<String, dynamic>;

class _Balance extends StatelessWidget {
  const _Balance(this.wallet, this.asOf, this.stale);
  final Map? wallet;
  final String? asOf;
  final bool stale;
  @override
  Widget build(BuildContext c) => Container(
    padding: const EdgeInsets.all(20),
    decoration: BoxDecoration(
      color: forest,
      borderRadius: BorderRadius.circular(20),
    ),
    child: DefaultTextStyle(
      style: const TextStyle(
        fontFamily: 'Manrope',
        color: Colors.white,
        fontSize: 14,
        height: 1.45,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(
                Icons.account_balance_wallet_outlined,
                color: Colors.white,
                size: 20,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(tr(c, 'Available capacity', 'الرصيد المتاح')),
              ),
            ],
          ),
          Text(
            money(wallet?['availableMinor']),
            style: const TextStyle(
              fontSize: 32,
              fontWeight: FontWeight.w700,
              letterSpacing: -1,
            ),
          ),
          Text(
            '${tr(c, 'Reserved', 'محجوز')} · ${money(wallet?['reservedMinor'])}',
          ),
          if (asOf != null)
            Text(
              '${stale ? tr(c, 'Last known', 'آخر رصيد معروف') : tr(c, 'As of', 'حتى')} · ${stamp(asOf)}',
              style: const TextStyle(color: Color(0xffd4e8d5), fontSize: 12),
            ),
        ],
      ),
    ),
  );
}

class _Profile extends StatefulWidget {
  const _Profile(this.account, this.repo, {this.embedded = false});
  final bool embedded;
  final Account account;
  final AgentWorkspaceRepository repo;
  @override
  State<_Profile> createState() => _ProfileState();
}

class _ProfileState extends State<_Profile> {
  String? error;
  bool busy = false;
  @override
  Widget build(BuildContext c) => Scaffold(
    appBar: widget.embedded
        ? null
        : AppBar(title: Text(tr(c, 'Profile & support', 'الملف والدعم'))),
    body: ListView(
      padding: const EdgeInsets.all(20),
      children: [
        SectionHeading(widget.account.name),
        Text(widget.account.email),
        const SizedBox(height: 12),
        RecordPanel(
          icon: Icons.badge_outlined,
          title: tr(c, 'Account details', 'تفاصيل الحساب'),
          action: () => details(c, tr(c, 'Account details', 'تفاصيل الحساب'), {
            'Name': widget.account.name,
            'Email': widget.account.email,
            'Role': titleCase(widget.account.role),
          }),
        ),
        RecordPanel(
          icon: Icons.security,
          title: tr(c, 'Account security', 'أمان الحساب'),
          action: () => Navigator.push(
            c,
            MaterialPageRoute<void>(
              builder: (_) =>
                  AgentAccessPage(widget.repo.api, mode: 'security'),
            ),
          ),
        ),
        RecordPanel(
          icon: Icons.percent,
          title: tr(c, 'Commissions', 'العمولات'),
          action: () => Navigator.push(
            c,
            MaterialPageRoute<void>(
              builder: (_) => Scaffold(
                appBar: AppBar(title: Text(tr(c, 'Commissions', 'العمولات'))),
                body: ListView(
                  padding: const EdgeInsets.all(20),
                  children: [
                    RecordList(
                      widget.repo,
                      'commissions',
                      (ctx, r) => RecordPanel(
                        icon: Icons.percent,
                        title: money(r['amountMinor']),
                        subtitle: stamp(r['createdAt']),
                        action: () => details(ctx, 'Commission', {
                          'Reference': r['id'],
                          'Transfer': r['transferId'],
                          'Reversed': money(r['reversedMinor']),
                        }),
                      ),
                      empty: tr(
                        c,
                        'No commission accruals.',
                        'لا توجد عمولات مستحقة.',
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
        const SizedBox(height: 12),
        RecordPanel(
          icon: Icons.language,
          title: tr(c, 'Language', 'اللغة'),
          subtitle: tr(
            c,
            'English · Change to Arabic',
            'العربية · التغيير إلى الإنجليزية',
          ),
          action: busy
              ? null
              : () async {
                  final locale = c.read<LanguageCubit>();
                  final value = await showDialog<String>(
                    context: c,
                    builder: (d) => SimpleDialog(
                      title: Text(tr(d, 'Language', 'اللغة')),
                      children: [
                        for (final l in ['en', 'ar'])
                          SimpleDialogOption(
                            onPressed: () => Navigator.pop(d, l),
                            child: Text(l == 'en' ? 'English' : 'العربية'),
                          ),
                      ],
                    ),
                  );
                  if (value == null || !mounted) return;
                  setState(() => busy = true);
                  try {
                    await widget.repo.language(value);
                    if (mounted) locale.select(value);
                  } catch (e) {
                    if (mounted) setState(() => error = errorText(e));
                  } finally {
                    if (mounted) setState(() => busy = false);
                  }
                },
        ),
        if (error != null) Text(error!),
        RecordPanel(
          icon: Icons.support_agent,
          title: tr(c, 'Help with a request', 'مساعدة بشأن طلب'),
          action: () => details(c, tr(c, 'Support', 'الدعم'), {
            tr(c, 'Top-up or identity review', 'مراجعة التعبئة أو الهوية'): tr(
              c,
              'Share the request or case reference with your Npay administrator. They can open it in Top-up requests or KYC review.',
              'شارك رقم الطلب أو الحالة مع مسؤول Npay ليتمكن من فتحها.',
            ),
            tr(c, 'Pending transfer', 'تحويل قيد المعالجة'): tr(
              c,
              'Open Transfers and refresh the original reference. A pending or unknown outcome must be reconciled before another submission.',
              'افتح التحويلات وحدّث المرجع الأصلي لمراجعة الحالة قبل أي إرسال جديد.',
            ),
          }),
        ),
        RecordPanel(
          icon: Icons.mail_outline,
          title: tr(c, 'Contact support', 'تواصل مع الدعم'),
          action: () => Navigator.push(
            c,
            MaterialPageRoute<void>(
              builder: (_) => SupportPage(widget.repo.api),
            ),
          ),
        ),
        RecordPanel(
          icon: Icons.school_outlined,
          title: tr(c, 'Guided practice', 'تدريب إرشادي'),
          action: () => Navigator.push(
            c,
            MaterialPageRoute<void>(builder: (_) => const AgentGuide()),
          ),
        ),
        OutlinedButton.icon(
          onPressed: () async {
            final session = c.read<SessionBloc>();
            final yes = await showDialog<bool>(
              context: c,
              builder: (d) => AlertDialog(
                title: Text(
                  tr(d, 'Sign out of Npay?', 'تسجيل الخروج من Npay؟'),
                ),
                content: Text(
                  tr(
                    d,
                    'Your saved records will be available when you sign in again.',
                    'ستتوفر سجلاتك المحفوظة عند تسجيل الدخول مرة أخرى.',
                  ),
                ),
                actions: [
                  TextButton(
                    onPressed: () => Navigator.pop(d, false),
                    child: Text(tr(d, 'Cancel', 'إلغاء')),
                  ),
                  FilledButton(
                    onPressed: () => Navigator.pop(d, true),
                    child: Text(tr(d, 'Sign out', 'تسجيل الخروج')),
                  ),
                ],
              ),
            );
            if (yes == true && !session.isClosed) session.add(SignOut());
          },
          icon: const Icon(Icons.logout),
          label: Text(tr(c, 'Sign out', 'تسجيل الخروج')),
        ),
      ],
    ),
  );
}
