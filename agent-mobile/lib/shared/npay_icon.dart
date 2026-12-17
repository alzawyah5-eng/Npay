import 'package:material_ui/material_ui.dart';

enum NpayArt {
  accountDetails('account_details'),
  addCustomer('add_customer'),
  agentWallet('agent_wallet'),
  attachment('attachments'),
  bankTransfer('bank_transfer'),
  beneficiary('beneficiary'),
  cashPayout('cash_payout'),
  commission('commission'),
  customer('customer'),
  customerSupport('customer_support'),
  customers('customers'),
  deleteAccount('delete_account'),
  emiratesId('emirates_id'),
  exchangeRate('exchange_rate'),
  failedTransfer('failed_transfer'),
  filter('filter'),
  gallery('gallery'),
  guidedPractice('guide_practice'),
  home('home'),
  idBack('emirates_id_back'),
  idFront('emirates_id_front'),
  kycVerification('kyc_verification'),
  language('language'),
  mobileWallet('mobile_wallet'),
  notifications('notifications'),
  pendingTransfer('pending_transfer'),
  privacy('privacy_policy'),
  profile('profile'),
  receiveMoney('receive_money'),
  reconciliation('reconciliation'),
  report('report'),
  scanAgain('scan_again'),
  security('security'),
  sendMoney('send_money'),
  successfulTransfer('successful_transfer'),
  terms('terms_conditions'),
  transactions('transactions');

  const NpayArt(this.file);
  final String file;
}

class NpayIcon extends StatelessWidget {
  const NpayIcon(this.art, {super.key, this.size = 32});

  final NpayArt art;
  final double size;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context).brightness == Brightness.dark
        ? 'dark_theme'
        : 'light_theme';
    return Image.asset(
      'assets/branding/operations/$theme/${art.file}.webp',
      width: size,
      height: size,
      fit: BoxFit.contain,
      excludeFromSemantics: true,
    );
  }
}
