{
    'name': 'POS Refund Auto Reconcile',
    'version': '18.0.1.0.0',
    'category': 'Point of Sale',
    'summary': 'Auto-reconcile POS refund credit notes with selected customer invoices from mobile app',
    'description': """
        Exposes a single RPC method on pos.order:
            auto_reconcile_refund_with_invoices(pos_order_id, invoice_move_ids)

        Called by the mobile POS app after syncing a cash-refund order.
        It locates the credit note that Odoo created for the refund and
        reconciles its receivable lines against the specified invoice(s),
        exactly as clicking the "Add" button in the outstanding-debits widget.
    """,
    'author': 'Richi Dairies Lanka',
    'depends': ['point_of_sale', 'account'],
    'data': [],
    'installable': True,
    'auto_install': False,
    'license': 'LGPL-3',
}
