{
    'name': 'POS Order Refund Type',
    'version': '18.0.1.0.0',
    'category': 'Point of Sale',
    'summary': 'Track refund category (Cash Refund / Item Refund) on POS orders, lines, and related customer invoices',
    'author': 'Richi / CygnusOne',
    'depends': ['point_of_sale', 'account'],
    'data': [
        'views/pos_order_views.xml',
        'views/account_move_views.xml',
    ],
    'installable': True,
    'application': False,
    'auto_install': False,
    'license': 'LGPL-3',
}
