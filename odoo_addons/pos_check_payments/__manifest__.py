{
    'name': 'POS App check Payments',
    'version': '18.0.1.0.0',
    'category': 'Point of Sale',
    'summary': 'Add App check Payments field to POS Payments with duplicate prevention',
    'author': 'CygnusOne',
    'depends': ['point_of_sale', 'account'],
    'data': [
        'views/pos_payment_views.xml',
    ],
    'installable': True,
    'application': False,
    'auto_install': False,
    'license': 'LGPL-3',
}

