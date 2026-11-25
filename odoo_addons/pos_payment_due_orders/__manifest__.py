{
    'name': 'POS Payment Due Orders',
    'version': '18.0.1.0.0',
    'category': 'Point of Sale',
    'summary': 'MObile App Link account payments to POS due orders/invoices',
    'author': 'CygnusOne',
    'depends': ['account', 'point_of_sale'],
    'data': [
        'security/ir.model.access.csv',
        'views/account_payment_views.xml',
    ],
    'installable': True,
    'application': False,
    'auto_install': False,
    'license': 'LGPL-3',
}
