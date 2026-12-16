import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import '../../agent_workspace/presentation/workspace_widgets.dart' show tr;
import '../../support/presentation/support_page.dart';
import '../bloc/session_bloc.dart';
import '../data/account_repository.dart';

enum AccountPolicy {
  privacy('/privacy', 'Privacy policy', 'سياسة الخصوصية'),
  terms('/terms', 'Terms and conditions', 'الشروط والأحكام'),
  deletion('/delete-account', 'Delete account', 'حذف الحساب');

  const AccountPolicy(this.path, this.en, this.ar);
  final String path, en, ar;
}

class AccountPolicyPage extends StatelessWidget {
  const AccountPolicyPage(this.policy, {super.key});
  final AccountPolicy policy;

  @override
  Widget build(BuildContext context) {
    final signedInAgent = context.select(
      (SessionBloc bloc) => bloc.state.account?.role == 'agent',
    );
    final paragraphs = switch (policy) {
      AccountPolicy.privacy => [
        tr(
          context,
          'Npay Agent uses account and business details to onboard agents. Customer registration uses contact details, Emirates ID information and images, and consent. On-device ID scanning suggests values for the agent to review.',
          'يستخدم Npay بيانات الحساب والنشاط لتسجيل الوكلاء، وبيانات الاتصال والهوية الإماراتية وصورها والموافقة لتسجيل العملاء. يقترح المسح على الجهاز قيماً يراجعها الوكيل.',
        ),
        tr(
          context,
          'Assigned agents and authorized reviewers use these records for onboarding, identity checks and support. Payment providers receive details needed for a transfer. Wallet, transfer and audit records support reconciliation and investigations.',
          'يستخدم الوكلاء المعينون والمراجعون المخولون هذه السجلات للتسجيل والتحقق والدعم. يتلقى مزودو الدفع التفاصيل اللازمة للتحويل. وتُستخدم سجلات المحفظة والتحويل والتدقيق للتسوية والتحقيق.',
        ),
        tr(
          context,
          'For access or corrections, contact your onboarding administrator. Financial and identity-review records may be retained for unresolved transactions or recordkeeping obligations.',
          'لطلب الاطلاع أو التصحيح تواصل مع مسؤول التسجيل. قد تُحفظ السجلات المالية وسجلات مراجعة الهوية للمعاملات المعلقة أو لالتزامات حفظ السجلات.',
        ),
      ],
      AccountPolicy.terms => [
        tr(
          context,
          'Use your assigned account within your organization’s permissions. Keep passwords, access references and verification codes private.',
          'استخدم حسابك ضمن صلاحيات مؤسستك. حافظ على سرية كلمات المرور ومراجع الدخول ورموز التحقق.',
        ),
        tr(
          context,
          'Obtain customer consent, check scanned details against the original ID, and confirm the beneficiary, rate, fee and wallet debit before submission. Estimates may change. Check the original reference if a transfer outcome is uncertain.',
          'احصل على موافقة العميل وراجع البيانات مع الهوية الأصلية. تحقق من المستفيد والسعر والرسوم وإجمالي الخصم قبل الإرسال. قد تتغير التقديرات. تحقق من المرجع الأصلي عند عدم وضوح نتيجة التحويل.',
        ),
        tr(
          context,
          'Wallet capacity is allocated by your organization. Report discrepancies or unauthorized access to your Npay administrator.',
          'تحدد مؤسستك الرصيد المتاح في المحفظة. أبلغ مسؤول Npay بأي اختلاف أو وصول غير مصرح به.',
        ),
      ],
      AccountPolicy.deletion => [
        tr(
          context,
          'Request deletion of your Npay Agent account and associated personal data. Your administrator will verify your identity and review open transfers and recordkeeping obligations.',
          'اطلب حذف حساب الوكيل وبياناته الشخصية المرتبطة. سيتحقق المسؤول من هويتك ويراجع التحويلات المفتوحة والتزامات حفظ السجلات.',
        ),
        tr(
          context,
          'You can also contact the administrator who issued your credentials using your registered email. Keep passwords, verification codes and identity documents out of the message.',
          'يمكنك أيضاً التواصل مع مسؤول التسجيل من بريدك المسجل. لا ترسل كلمات المرور أو رموز التحقق أو وثائق الهوية في الرسالة.',
        ),
      ],
    };
    return Scaffold(
      appBar: AppBar(title: Text(tr(context, policy.en, policy.ar))),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 720),
            child: ListView(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 28),
              children: [
                for (var i = 0; i < paragraphs.length; i++) ...[
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(18),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          if (policy == AccountPolicy.deletion)
                            Padding(
                              padding: const EdgeInsetsDirectional.only(
                                top: 2,
                                end: 12,
                              ),
                              child: Icon(
                                i == 0
                                    ? Icons.delete_outline_rounded
                                    : Icons.privacy_tip_outlined,
                                color: Theme.of(context).colorScheme.primary,
                                size: 21,
                              ),
                            ),
                          Expanded(
                            child: Text(
                              paragraphs[i],
                              style: Theme.of(context).textTheme.bodyLarge
                                  ?.copyWith(
                                    height: 1.5,
                                    color: Theme.of(
                                      context,
                                    ).colorScheme.onSurface,
                                  ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  if (i != paragraphs.length - 1) const SizedBox(height: 12),
                ],
                if (policy == AccountPolicy.deletion && signedInAgent) ...[
                  const SizedBox(height: 8),
                  FilledButton.icon(
                    onPressed: () => Navigator.push(
                      context,
                      MaterialPageRoute<void>(
                        builder: (_) => SupportPage(
                          context.read<AccountRepository>().api,
                          deletion: true,
                        ),
                      ),
                    ),
                    icon: const Icon(Icons.delete_outline_rounded),
                    label: Text(
                      tr(context, 'Request account deletion', 'طلب حذف الحساب'),
                    ),
                    style: FilledButton.styleFrom(
                      minimumSize: const Size.fromHeight(54),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
