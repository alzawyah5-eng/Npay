import 'package:material_ui/material_ui.dart';

enum NpayArt {
  addCustomer('add_customer'),
  agentWallet('agent_wallet'),
  bankTransfer('bank_transfer'),
  beneficiary('beneficiary'),
  cashPayout('cash_payout'),
  customerSupport('customer_support'),
  emiratesId('emirates_id'),
  exchangeRate('exchange_rate'),
  failedTransfer('failed_transfer'),
  kycVerification('kyc_verification'),
  mobileWallet('mobile_wallet'),
  notifications('notifications'),
  pendingTransfer('pending_transfer'),
  receiveMoney('receive_money'),
  security('security'),
  sendMoney('send_money'),
  successfulTransfer('successful_transfer'),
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
